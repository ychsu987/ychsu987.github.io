#!/usr/bin/env node
/**
 * Batch or single-file RevealJS + Chalkboard -> Annotated Vector PDF Exporter
 *
 * Exports Quarto RevealJS slides together with BOTH:
 *   - storage[0]: on-slide handwritten notes ('C' key)
 *   - storage[1]: separate full-screen whiteboards/chalkboards ('B' key)
 *
 * Usage examples (from repository root):
 *   # Batch-export all discovered *-sketch*.qmd decks (and unlinked BIOF2014 chalkboard.json)
 *   node scripts/export_sketch_pdf.mjs
 *
 *   # Export only one course or year
 *   node scripts/export_sketch_pdf.mjs --course 2026
 *   node scripts/export_sketch_pdf.mjs --course BIOF2014
 *
 *   # Export one specific sketch QMD
 *   node scripts/export_sketch_pdf.mjs courses/2026/BIOF3001/adt-model-sketch.qmd
 *
 *   # Export a normal lecture QMD + an external chalkboard JSON (no -sketch.qmd needed!)
 *   node scripts/export_sketch_pdf.mjs courses/2026/SBMS7202/introR.qmd --json ~/Downloads/chalkboard.json
 *
 *   # Force re-running `quarto render` on targets before exporting
 *   node scripts/export_sketch_pdf.mjs --render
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
const HEADER_SNIPPET_PATH = path.join(REPO_ROOT, "assets", "html", "header-chalkboard.html");
const HELPER_SNIPPET_PATH = path.join(REPO_ROOT, "assets", "html", "print-chalkboard.html");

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
    json: null,
    out: null,
    outSubdir: "sketches",
    render: false,
    timeoutMs: 60000
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--course" && argv[i + 1]) {
      opts.course = argv[++i];
    } else if (arg === "--json" && argv[i + 1]) {
      opts.json = argv[++i];
    } else if (arg === "--out" && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === "--out-subdir" && argv[i + 1]) {
      opts.outSubdir = argv[++i];
    } else if (arg === "--render") {
      opts.render = true;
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

  if (opts.json && opts.files.length !== 1) {
    throw new Error("--json requires exactly one target .qmd file.");
  }
  if (opts.out && opts.files.length !== 1) {
    throw new Error("--out requires exactly one target .qmd file.");
  }
  return opts;
}

function printHelp() {
  console.log(`Usage:
  node scripts/export_sketch_pdf.mjs [options] [lecture.qmd ...]

Options:
  --course <filter>      Filter discovered sketch files by substring (e.g. 2026, BIOF2014)
  --json <path.json>     Override chalkboard JSON file (for a single .qmd target)
  --out <output.pdf>     Explicit output PDF path (for a single .qmd target)
  --out-subdir <dir>     Course subfolder for exported PDFs (default: sketches)
  --render               Run 'quarto render' on each target .qmd before exporting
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

function walkSketchQmds(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "_extensions" || entry.name.endsWith("_files")) continue;
      walkSketchQmds(full, out);
    } else if (entry.isFile() && /sketch.*\.qmd$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function buildExportJobs(opts) {
  const jobs = [];

  if (opts.files.length > 0) {
    for (const rawFile of opts.files) {
      const qmdAbs = path.resolve(REPO_ROOT, rawFile);
      if (!fs.existsSync(qmdAbs)) {
        throw new Error(`Target file not found: ${qmdAbs}`);
      }
      const stem = path.basename(qmdAbs, ".qmd");
      const defaultOut = path.join(path.dirname(qmdAbs), opts.outSubdir, `${stem}.pdf`);
      jobs.push({
        qmdAbs,
        jsonOverrideAbs: opts.json ? path.resolve(REPO_ROOT, opts.json) : null,
        outPdfAbs: opts.out ? path.resolve(REPO_ROOT, opts.out) : defaultOut
      });
    }
    return jobs;
  }

  const coursesDir = path.join(REPO_ROOT, "courses");
  let discovered = walkSketchQmds(coursesDir).sort();
  if (opts.course) {
    const needle = opts.course.toLowerCase().replace(/\\/g, "/");
    discovered = discovered.filter((f) =>
      path.relative(REPO_ROOT, f).replace(/\\/g, "/").toLowerCase().includes(needle)
    );
  }

  for (const qmdAbs of discovered) {
    const stem = path.basename(qmdAbs, ".qmd");
    jobs.push({
      qmdAbs,
      jsonOverrideAbs: null,
      outPdfAbs: path.join(path.dirname(qmdAbs), opts.outSubdir, `${stem}.pdf`)
    });
  }

  // Also include the 16th unlinked chalkboard.json in 2025/BIOF2014 (0-Housekeeping.qmd) if matched
  const hkQmd = path.join(REPO_ROOT, "courses", "2025", "BIOF2014", "0-Housekeeping.qmd");
  const hkJson = path.join(REPO_ROOT, "courses", "2025", "BIOF2014", "compiled_pdf", "chalkboard.json");
  const hkRel = "courses/2025/biof2014/0-housekeeping.qmd";
  if (
    fs.existsSync(hkQmd) &&
    fs.existsSync(hkJson) &&
    (!opts.course || hkRel.includes(opts.course.toLowerCase().replace(/\\/g, "/")))
  ) {
    jobs.unshift({
      qmdAbs: hkQmd,
      jsonOverrideAbs: hkJson,
      outPdfAbs: path.join(path.dirname(hkQmd), opts.outSubdir, "0-Housekeeping-sketch.pdf")
    });
  }

  return jobs;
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

function startLocalSiteServer(externalJsonMap) {
  const headerHtml = fs.readFileSync(HEADER_SNIPPET_PATH, "utf-8");
  const helperHtml = fs.readFileSync(HELPER_SNIPPET_PATH, "utf-8");

  const server = http.createServer((req, res) => {
    try {
      const parsedUrl = new URL(req.url, "http://127.0.0.1");
      const pathname = decodeURIComponent(parsedUrl.pathname);

      // Serve any external --json files registered under /__external_json/<id>.json
      if (externalJsonMap.has(pathname)) {
        const extJsonPath = externalJsonMap.get(pathname);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        fs.createReadStream(extJsonPath).pipe(res);
        return;
      }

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

      // Always prefer latest print-chalkboard-all.js from repo root assets/
      if (relClean.replace(/\\/g, "/") === "assets/js/print-chalkboard-all.js") {
        chosen = rootCandidate;
      }

      const ext = path.extname(chosen).toLowerCase();
      if (ext === ".html") {
        let html = fs.readFileSync(chosen, "utf-8");
        if (!html.includes("window.RevealChalkboard = { id:")) {
          html = html.replace("<head>", "<head>\n" + headerHtml);
        }
        if (!html.includes("print-chalkboard-all.js")) {
          const marker = '<script id="quarto-html-after-body"';
          const idx = html.indexOf(marker);
          if (idx !== -1) {
            html = html.slice(0, idx) + helperHtml + "\n" + html.slice(idx);
          } else {
            html = html.replace("</body>", helperHtml + "\n</body>");
          }
        }
        res.writeHead(200, { "Content-Type": MIME_TYPES[".html"] });
        res.end(html);
        return;
      }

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

async function openFreshPageSession(debugPort) {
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
  return session;
}

async function closePageSession(session) {
  if (!session) return;
  session.close();
  if (session.targetId && session.debugPort) {
    await fetch(`http://127.0.0.1:${session.debugPort}/json/close/${session.targetId}`).catch(() => {});
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function exportSingleDeck(session, url, outPdfAbs, timeoutMs) {
  // Reset previous flag before navigating
  await session.send("Runtime.evaluate", { expression: "window.__chalkboardPrintDone = false;" }).catch(() => {});

  const loadPromise = session.waitForEvent("Page.loadEventFired", timeoutMs);
  await session.send("Page.navigate", { url });
  await loadPromise;

  const deadline = Date.now() + timeoutMs;
  let stats = null;

  while (Date.now() < deadline) {
    const evalRes = await session.send("Runtime.evaluate", {
      expression: `(() => {
        const chalkDone = window.__chalkboardPrintDone === true;
        const imagesDone = Array.from(document.images || []).every(img => img.complete);
        const fontsDone = !document.fonts || document.fonts.status === 'loaded';
        const mathJaxDone = !window.MathJax || !window.MathJax.Hub || (!window.MathJax.Hub.queue.running && window.MathJax.Hub.queue.pending === 0);
        return {
          ready: chalkDone && imagesDone && fontsDone && mathJaxDone,
          chalkDone,
          imagesDone,
          fontsDone,
          mathJaxDone,
          stats: window.__chalkboardPrintStats || null
        };
      })()`,
      returnByValue: true
    });

    const val = evalRes?.result?.value;
    if (val && val.ready) {
      stats = val.stats;
      break;
    }
    await sleep(150);
  }

  if (!stats) {
    // Grab latest partial stats if timed out on a slow external font/image
    const fallback = await session.send("Runtime.evaluate", {
      expression: "window.__chalkboardPrintStats || { notesSlides: 0, whiteboardPages: 0, totalPdfPages: document.querySelectorAll('.pdf-page').length }",
      returnByValue: true
    });
    stats = fallback?.result?.value || { notesSlides: 0, whiteboardPages: 0, totalPdfPages: 0 };
    console.warn(`  [warn] Readiness check hit timeout (${timeoutMs}ms); printing current state.`);
  }

  // Brief settle for canvas compositing
  await sleep(200);

  const pdfRes = await session.send("Page.printToPDF", {
    printBackground: true,
    preferCSSPageSize: true,
    transferMode: "ReturnAsStream",
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0
  }, 120000);

  fs.mkdirSync(path.dirname(outPdfAbs), { recursive: true });
  let totalBytes = 0;
  if (pdfRes.stream) {
    const fd = fs.openSync(outPdfAbs, "w");
    try {
      while (true) {
        const chunk = await session.send("IO.read", { handle: pdfRes.stream, size: 1024 * 1024 }, 60000);
        if (chunk.data) {
          const buf = chunk.base64Encoded ? Buffer.from(chunk.data, "base64") : Buffer.from(chunk.data, "utf-8");
          fs.writeSync(fd, buf);
          totalBytes += buf.length;
        }
        if (chunk.eof) break;
      }
    } finally {
      fs.closeSync(fd);
      await session.send("IO.close", { handle: pdfRes.stream }).catch(() => {});
    }
  } else {
    const pdfBuf = Buffer.from(pdfRes.data, "base64");
    fs.writeFileSync(outPdfAbs, pdfBuf);
    totalBytes = pdfBuf.length;
  }

  return {
    bytes: totalBytes,
    ...stats
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const jobs = buildExportJobs(opts);
  if (jobs.length === 0) {
    console.log("No matching sketch .qmd files found.");
    return;
  }

  console.log(`Found ${jobs.length} deck(s) to export.\n`);

  // Ensure HTML exists in _site/ for each job
  const externalJsonMap = new Map();
  for (let i = 0; i < jobs.length; i++) {
    jobs[i].htmlAbs = ensureRenderedHtml(jobs[i].qmdAbs, opts.render);
    if (jobs[i].jsonOverrideAbs) {
      if (!fs.existsSync(jobs[i].jsonOverrideAbs)) {
        throw new Error(`JSON override file not found: ${jobs[i].jsonOverrideAbs}`);
      }
      const route = `/__external_json/${i}.json`;
      externalJsonMap.set(route, jobs[i].jsonOverrideAbs);
      jobs[i].jsonRoute = route;
    }
  }

  const browserPath = findBrowserExecutable();
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), "quarto-sketch-pdf-"));
  const { server, port: httpPort } = await startLocalSiteServer(externalJsonMap);
  let browserProc = null;

  try {
    const launched = await launchHeadlessBrowser(browserPath, tempProfile);
    browserProc = launched.proc;

    const summary = [];
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const relQmd = path.relative(REPO_ROOT, job.qmdAbs).replace(/\\/g, "/");
      const relHtml = path.relative(SITE_DIR, job.htmlAbs).replace(/\\/g, "/");
      const relOut = path.relative(REPO_ROOT, job.outPdfAbs).replace(/\\/g, "/");

      const encodedPath = relHtml.split("/").map(encodeURIComponent).join("/");
      let url = `http://127.0.0.1:${httpPort}/${encodedPath}?print-pdf`;
      if (job.jsonRoute) {
        url += `&chalkboard-src=${encodeURIComponent(job.jsonRoute)}`;
      }

      process.stdout.write(`[${i + 1}/${jobs.length}] Exporting ${relQmd} -> ${relOut} ... `);
      const pageSession = await openFreshPageSession(launched.debugPort);
      let res;
      try {
        res = await exportSingleDeck(pageSession, url, job.outPdfAbs, opts.timeoutMs);
      } finally {
        await closePageSession(pageSession);
      }
      const mb = (res.bytes / (1024 * 1024)).toFixed(2);
      console.log(`done (${res.totalPdfPages} pp: ${res.notesSlides} on-slide, ${res.whiteboardPages} boards, ${mb} MB)`);

      summary.push({
        source: relQmd,
        output: relOut,
        pages: res.totalPdfPages,
        onSlide: res.notesSlides,
        boards: res.whiteboardPages,
        mb: Number(mb)
      });
    }

    const totalMb = summary.reduce((acc, s) => acc + s.mb, 0).toFixed(2);
    console.log(`\nSuccessfully exported ${summary.length} annotated PDF(s) (${totalMb} MB total).`);
  } finally {
    if (browserProc) {
      try { browserProc.kill(); } catch {}
    }
    server.close();
    try {
      fs.rmSync(tempProfile, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exit(1);
});
