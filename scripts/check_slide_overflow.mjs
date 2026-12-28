#!/usr/bin/env node
/**
 * RevealJS Slide Overflow Checker
 *
 * Scans rendered Quarto RevealJS HTML decks in headless Chrome/Edge and reports
 * any slides where content overflows vertically or horizontally.
 *
 * Usage examples (from repository root):
 *   # Check one or more specific lectures
 *   node scripts/check_slide_overflow.mjs courses/2026/SBMS7202/introR.qmd
 *   node scripts/check_slide_overflow.mjs courses/2026/BIOF2014/1-distribution.qmd --render
 *
 *   # Check all RevealJS decks matching a course/year filter
 *   node scripts/check_slide_overflow.mjs --course SBMS7202
 *   node scripts/check_slide_overflow.mjs --course 2026
 */

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), "..");
const SITE_DIR = path.join(REPO_ROOT, "_site");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf"
};

function parseArgs(argv) {
  const opts = {
    files: [],
    course: null,
    render: false,
    width: 1280,
    height: 720,
    threshold: 4,
    includeScrollable: false,
    timeoutMs: 60000
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--course" && argv[i + 1]) {
      opts.course = argv[++i];
    } else if (arg === "--render") {
      opts.render = true;
    } else if (arg === "--width" && argv[i + 1]) {
      opts.width = Number(argv[++i]) || 1280;
    } else if (arg === "--height" && argv[i + 1]) {
      opts.height = Number(argv[++i]) || 720;
    } else if (arg === "--threshold" && argv[i + 1]) {
      opts.threshold = Number(argv[++i]) || 4;
    } else if (arg === "--include-scrollable") {
      opts.includeScrollable = true;
    } else if (arg === "--timeout" && argv[i + 1]) {
      opts.timeoutMs = Number(argv[++i]) || 60000;
    } else if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else if (!arg.startsWith("-")) {
      opts.files.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Usage:
  node scripts/check_slide_overflow.mjs [options] [lecture.qmd ...]

Options:
  --course <filter>      Check all RevealJS .qmd files under courses/ matching <filter>
  --render               Run 'quarto render <file> --to revealjs' before checking
  --width <px>           Browser viewport width (default: 1280)
  --height <px>          Browser viewport height (default: 720)
  --threshold <px>       Minimum overflow in px to report (default: 4)
  --include-scrollable   Also report slides marked with .scrollable
  --timeout <ms>         Max wait per deck in ms (default: 60000)
  -h, --help             Show this help message`);
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Could not find Chrome or Microsoft Edge. Set CHROME_PATH to your browser executable.");
}

function isRevealQmd(qmdAbs) {
  try {
    const raw = fs.readFileSync(qmdAbs, "utf-8");
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fmMatch) return false;
    return /\brevealjs\s*:/m.test(fmMatch[1]);
  } catch {
    return false;
  }
}

function walkRevealQmds(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "_extensions" || entry.name.endsWith("_files")) continue;
      walkRevealQmds(full, out);
    } else if (
      entry.isFile() &&
      entry.name.endsWith(".qmd") &&
      !/-(sketch|worksheet|notes)\.qmd$/i.test(entry.name) &&
      entry.name !== "index.qmd" &&
      isRevealQmd(full)
    ) {
      out.push(full);
    }
  }
  return out;
}

function resolveTargets(opts) {
  if (opts.files.length > 0) {
    return opts.files.map((f) => {
      const abs = path.resolve(REPO_ROOT, f);
      if (!fs.existsSync(abs)) {
        throw new Error(`Target file not found: ${abs}`);
      }
      return abs;
    });
  }

  let discovered = walkRevealQmds(path.join(REPO_ROOT, "courses")).sort();
  if (opts.course) {
    const needle = opts.course.toLowerCase().replace(/\\/g, "/");
    discovered = discovered.filter((f) =>
      path.relative(REPO_ROOT, f).replace(/\\/g, "/").toLowerCase().includes(needle)
    );
  }
  return discovered;
}

function resolveRevealOutputHtmlName(qmdAbs) {
  try {
    const raw = fs.readFileSync(qmdAbs, "utf-8");
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (fmMatch) {
      const lines = fmMatch[1].split(/\r?\n/);
      let revealIndent = null;
      for (const line of lines) {
        if (revealIndent === null) {
          const m = line.match(/^(\s*)revealjs:\s*$/);
          if (m) revealIndent = m[1].length;
        } else {
          if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;
          const curIndent = (line.match(/^(\s*)/) || ["", ""])[1].length;
          if (curIndent <= revealIndent) {
            revealIndent = null;
            continue;
          }
          const outMatch = line.match(/^\s*output-file:\s*([^\r\n#]+)/);
          if (outMatch) {
            const cleaned = outMatch[1].trim().replace(/^['"]|['"]$/g, "");
            if (cleaned) return cleaned;
          }
        }
      }
    }
  } catch {}
  return path.basename(qmdAbs).replace(/\.qmd$/i, ".html");
}

function ensureRenderedHtml(qmdAbs, forceRender) {
  const relFromRoot = path.relative(REPO_ROOT, qmdAbs);
  const relDir = path.dirname(relFromRoot);
  const outHtmlName = resolveRevealOutputHtmlName(qmdAbs);
  const htmlInSite = path.join(SITE_DIR, relDir, outHtmlName);

  if (forceRender || !fs.existsSync(htmlInSite)) {
    console.log(`Rendering with Quarto: ${relFromRoot} --to revealjs ...`);
    const res = spawnSync("quarto", ["render", relFromRoot, "--to", "revealjs"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
      shell: process.platform === "win32"
    });
    if (res.status !== 0) {
      throw new Error(`quarto render failed for ${relFromRoot}`);
    }
  }
  if (!fs.existsSync(htmlInSite)) {
    throw new Error(`Expected rendered HTML not found: ${htmlInSite}`);
  }
  return htmlInSite;
}

function startLocalSiteServer() {
  const server = http.createServer((req, res) => {
    try {
      const parsedUrl = new URL(req.url, "http://127.0.0.1");
      const pathname = decodeURIComponent(parsedUrl.pathname);
      const relClean = pathname.replace(/^\/+/, "");
      const siteCandidate = path.resolve(SITE_DIR, relClean);
      const rootCandidate = path.resolve(REPO_ROOT, relClean);

      let chosen = null;
      if (siteCandidate.startsWith(SITE_DIR) && fs.existsSync(siteCandidate) && fs.statSync(siteCandidate).isFile()) {
        chosen = siteCandidate;
      } else if (rootCandidate.startsWith(REPO_ROOT) && fs.existsSync(rootCandidate) && fs.statSync(rootCandidate).isFile()) {
        chosen = rootCandidate;
      }

      if (!chosen) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const ext = path.extname(chosen).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(chosen).pipe(res);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function launchHeadlessBrowser(browserPath, profileDir) {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${profileDir}`,
      "--remote-debugging-port=0",
      "about:blank"
    ];

    const proc = spawn(browserPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderrBuf = "";
    let resolved = false;

    const timer = setTimeout(() => {
      if (!resolved) {
        proc.kill();
        reject(new Error(`Timed out waiting for DevTools WebSocket. Stderr:\n${stderrBuf}`));
      }
    }, 15000);

    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m && !resolved) {
        resolved = true;
        clearTimeout(timer);
        resolve({ proc, debugPort: Number(m[1]) });
      }
    });

    proc.on("error", (err) => {
      if (!resolved) {
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

class CDPPageSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.eventWaiters = [];

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(typeof event.data === "string" ? event.data : event.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        for (let i = this.eventWaiters.length - 1; i >= 0; i--) {
          if (this.eventWaiters[i].method === msg.method) {
            const waiter = this.eventWaiters.splice(i, 1)[0];
            waiter.resolve(msg.params);
          }
        }
      }
    });
  }

  send(method, params = {}, timeoutMs = 45000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout on ${method} after ${timeoutMs}ms`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); }
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.eventWaiters.findIndex((w) => w.resolve === wrappedResolve);
        if (idx !== -1) this.eventWaiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);

      const wrappedResolve = (params) => {
        clearTimeout(timer);
        resolve(params);
      };
      this.eventWaiters.push({ method, resolve: wrappedResolve });
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function openFreshPageSession(debugPort, width, height) {
  const createResp = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" });
  const pageTarget = await createResp.json();
  if (!pageTarget || !pageTarget.webSocketDebuggerUrl) {
    throw new Error("Could not create new page target in headless browser.");
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  const session = new CDPPageSession(ws);
  session.targetId = pageTarget.id;
  session.debugPort = debugPort;
  await session.send("Page.enable");
  await session.send("Runtime.enable");
  await session.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  });
  return session;
}

async function closePageSession(session) {
  session.close();
  try {
    await fetch(`http://127.0.0.1:${session.debugPort}/json/close/${session.targetId}`);
  } catch {}
}

async function checkDeckOverflow(debugPort, port, htmlInSite, opts) {
  const relFromSite = path.relative(SITE_DIR, htmlInSite).replace(/\\/g, "/");
  const url = `http://127.0.0.1:${port}/${relFromSite}`;
  const session = await openFreshPageSession(debugPort, opts.width, opts.height);

  try {
    const loadPromise = session.waitForEvent("Page.loadEventFired", opts.timeoutMs);
    await session.send("Page.navigate", { url });
    await loadPromise;

    const evalRes = await session.send(
      "Runtime.evaluate",
      {
        expression: `(async () => {
          const threshold = ${Number(opts.threshold)};
          const includeScrollable = ${Boolean(opts.includeScrollable)};

          const waitUntil = (fn, timeout = 20000) => new Promise((resolve, reject) => {
            const start = Date.now();
            const tick = () => {
              if (fn()) return resolve();
              if (Date.now() - start > timeout) return reject(new Error("Timed out waiting for RevealJS"));
              setTimeout(tick, 50);
            };
            tick();
          });

          await waitUntil(() => window.Reveal && typeof window.Reveal.isReady === "function" && window.Reveal.isReady());
          if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
          }
          if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
            await window.MathJax.startup.promise;
          }

          window.Reveal.configure({ transition: "none", backgroundTransition: "none" });
          const slides = window.Reveal.getSlides();
          const container = document.querySelector(".reveal .slides");
          const findings = [];

          const getTitle = (slide) => {
            const h = slide.querySelector("h1, h2, h3");
            return h ? h.textContent.trim().replace(/\\s+/g, " ") : "(untitled)";
          };

          for (let i = 0; i < slides.length; i++) {
            const slide = slides[i];
            const indices = window.Reveal.getIndices(slide);
            window.Reveal.slide(indices.h, indices.v || 0, 0);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

            const isScrollable = slide.classList.contains("scrollable");
            if (isScrollable && !includeScrollable) continue;

            const scale = window.Reveal.getScale() || 1;
            const frame = container.getBoundingClientRect();
            const slideRect = slide.getBoundingClientRect();

            // 1. Scroll overflow on the section itself
            const scrollV = slide.scrollHeight - slide.clientHeight;
            const scrollH = slide.scrollWidth - slide.clientWidth;

            // 2. Visual bounding box overflow of visible children against the .slides frame
            let maxBottom = frame.bottom;
            let maxRight = frame.right;
            const children = slide.querySelectorAll("*");
            for (const el of children) {
              if (el.closest("aside.notes, .notes, .speaker-notes, [aria-hidden='true']")) continue;
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 && r.height === 0) continue;
              if (r.bottom > maxBottom) maxBottom = r.bottom;
              if (r.right > maxRight) maxRight = r.right;
            }

            const frameV = Math.max((maxBottom - frame.bottom) / scale, (slideRect.bottom - frame.bottom) / scale);
            const frameH = Math.max((maxRight - frame.right) / scale, (slideRect.right - frame.right) / scale);

            const overflowY = Math.round(Math.max(scrollV, frameV));
            const overflowX = Math.round(Math.max(scrollH, frameH));

            if (overflowY > threshold || overflowX > threshold) {
              findings.push({
                slideNumber: i + 1,
                title: getTitle(slide),
                overflowY: overflowY > threshold ? overflowY : 0,
                overflowX: overflowX > threshold ? overflowX : 0,
                scrollable: isScrollable
              });
            }
          }

          return { totalSlides: slides.length, findings };
        })()`,
        awaitPromise: true,
        returnByValue: true
      },
      opts.timeoutMs
    );

    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.text || "Evaluation error");
    }
    return evalRes.result.value;
  } finally {
    await closePageSession(session);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const targets = resolveTargets(opts);

  if (targets.length === 0) {
    console.log("No matching RevealJS .qmd files found.");
    process.exit(0);
  }

  const browserPath = findBrowserExecutable();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "quarto-overflow-check-"));
  const { server, port } = await startLocalSiteServer();
  const { proc: browserProc, debugPort } = await launchHeadlessBrowser(browserPath, profileDir);

  let totalOverflows = 0;

  try {
    for (const qmdAbs of targets) {
      const rel = path.relative(REPO_ROOT, qmdAbs);
      const htmlInSite = ensureRenderedHtml(qmdAbs, opts.render);
      const res = await checkDeckOverflow(debugPort, port, htmlInSite, opts);

      if (res.findings.length === 0) {
        console.log(`PASS  ${rel} (${res.totalSlides} slides)`);
      } else {
        console.log(`WARN  ${rel} (${res.findings.length}/${res.totalSlides} slides overflow):`);
        for (const f of res.findings) {
          const parts = [];
          if (f.overflowY > 0) parts.push(`vertical +${f.overflowY}px`);
          if (f.overflowX > 0) parts.push(`horizontal +${f.overflowX}px`);
          const tag = f.scrollable ? " [scrollable]" : "";
          console.log(`      - Slide ${f.slideNumber} (${f.title}): ${parts.join(", ")}${tag}`);
        }
        totalOverflows += res.findings.length;
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    try {
      browserProc.kill();
    } catch {}
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {}
  }

  process.exit(totalOverflows > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
