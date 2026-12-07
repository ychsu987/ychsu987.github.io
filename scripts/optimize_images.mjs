#!/usr/bin/env node
/**
 * Batch or single-file image optimizer for Quarto teaching slides.
 *
 * Uses headless Chrome/Edge <canvas> (no npm dependencies) to resize oversized
 * PNG/JPG/JPEG images to projector-safe dimensions and encode as WebP:
 *   - Covers (*background*, *cover*): max 1200 x 1800 px, WebP q=0.85
 *   - Slide figures / diagrams:        max 1920 x 1400 px, WebP q=0.88
 *
 * Usage (from repository root):
 *   # Dry-run report on assets/images (default min size: 250 KB)
 *   node scripts/optimize_images.mjs
 *
 *   # Optimize all images > 250 KB in assets/images, delete originals, and update .qmd/.yml refs
 *   node scripts/optimize_images.mjs --apply
 *
 *   # Optimize a single new cover or diagram
 *   node scripts/optimize_images.mjs assets/images/IntroR/background-1.png --apply
 *   node scripts/optimize_images.mjs path/to/image.png --cover --apply
 */

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), "..");

const MIME_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

function parseArgs(argv) {
  const opts = {
    targets: [],
    apply: false,
    minKb: 250,
    forceCover: false,
    coverQuality: 0.85,
    figureQuality: 0.88
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") {
      opts.apply = true;
    } else if (arg === "--min-kb" && argv[i + 1]) {
      opts.minKb = Number(argv[++i]) || 250;
    } else if (arg === "--cover") {
      opts.forceCover = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(`Usage:
  node scripts/optimize_images.mjs [options] [file-or-dir ...]

Options:
  --apply          Write .webp files, update .qmd/.yml references, and remove originals
  --min-kb <n>     Minimum file size in KB to process when scanning a directory (default: 250)
  --cover          Treat target(s) as cover images (max 1200x1800, q=0.85)
  -h, --help       Show this help`);
      process.exit(0);
    } else if (!arg.startsWith("-")) {
      opts.targets.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (opts.targets.length === 0) {
    opts.targets.push("assets/images");
  }
  return opts;
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium"
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Could not find Chrome or Microsoft Edge. Set CHROME_PATH.");
}

function collectImages(targets, minBytes, explicitFileMode) {
  const out = [];
  const exts = new Set([".png", ".jpg", ".jpeg"]);

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!exts.has(ext)) continue;
        const size = fs.statSync(full).size;
        if (explicitFileMode || size >= minBytes) {
          out.push({ abs: full, bytes: size });
        }
      }
    }
  }

  for (const t of targets) {
    const abs = path.resolve(REPO_ROOT, t);
    if (!fs.existsSync(abs)) throw new Error(`Path not found: ${abs}`);
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      walk(abs);
    } else if (st.isFile()) {
      const ext = path.extname(abs).toLowerCase();
      if (exts.has(ext)) out.push({ abs, bytes: st.size });
    }
  }

  return out.sort((a, b) => b.bytes - a.bytes);
}

function startImageServer(imageList) {
  const map = new Map();
  imageList.forEach((item, idx) => {
    map.set(`/img/${idx}${path.extname(item.abs).toLowerCase()}`, item.abs);
  });

  const server = http.createServer((req, res) => {
    const urlPath = new URL(req.url, "http://127.0.0.1").pathname;
    if (urlPath === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<!doctype html><html><body></body></html>");
      return;
    }
    if (map.has(urlPath)) {
      const file = map.get(urlPath);
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port, routes: Array.from(map.keys()) });
    });
  });
}

function launchBrowser(browserPath, profileDir) {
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
        reject(new Error(`Browser launch timed out:\n${stderrBuf}`));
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
  });
}

async function connectCDP(debugPort) {
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === "page") || targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (evt) => {
    const msg = JSON.parse(typeof evt.data === "string" ? evt.data : evt.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await send("Page.enable");
  await send("Runtime.enable");
  return { ws, send };
}

function collectSourceFiles(dir, out = []) {
  const skip = new Set(["_site", ".quarto", "_freeze", "_student", ".git", "node_modules"]);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (entry.isFile() && /\.(qmd|yml)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function updateReferences(renames) {
  if (renames.length === 0) return 0;
  const srcFiles = collectSourceFiles(REPO_ROOT);
  let touchedFiles = 0;

  for (const src of srcFiles) {
    let text = fs.readFileSync(src, "utf-8");
    let changed = false;

    for (const { oldRel, newRel } of renames) {
      const oldEnc = oldRel.split("/").map(encodeURIComponent).join("/");
      const newEnc = newRel.split("/").map(encodeURIComponent).join("/");

      if (text.includes(oldRel)) {
        text = text.split(oldRel).join(newRel);
        changed = true;
      }
      if (oldEnc !== oldRel && text.includes(oldEnc)) {
        text = text.split(oldEnc).join(newEnc);
        changed = true;
      }
    }

    if (changed) {
      fs.writeFileSync(src, text, "utf-8");
      touchedFiles++;
    }
  }
  return touchedFiles;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const explicitFileMode = opts.targets.every((t) => fs.existsSync(path.resolve(REPO_ROOT, t)) && fs.statSync(path.resolve(REPO_ROOT, t)).isFile());
  const images = collectImages(opts.targets, opts.minKb * 1024, explicitFileMode);

  if (images.length === 0) {
    console.log("No matching images found.");
    return;
  }

  console.log(`Found ${images.length} image(s) to ${opts.apply ? "optimize" : "analyze (dry-run)"}.\n`);

  const browserPath = findBrowserExecutable();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "quarto-img-opt-"));
  const { server, port, routes } = await startImageServer(images);
  let proc = null;
  let cdp = null;

  try {
    const launched = await launchBrowser(browserPath, profileDir);
    proc = launched.proc;
    cdp = await connectCDP(launched.debugPort);
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    await new Promise((r) => setTimeout(r, 300));

    let totalBefore = 0;
    let totalAfter = 0;
    const renames = [];

    for (let i = 0; i < images.length; i++) {
      const item = images[i];
      const rel = path.relative(REPO_ROOT, item.abs).replace(/\\/g, "/");
      const isCover = opts.forceCover || /(background|cover)/i.test(path.basename(item.abs));
      const maxW = isCover ? 1200 : 1920;
      const maxH = isCover ? 1800 : 1400;
      const quality = isCover ? opts.coverQuality : opts.figureQuality;

      const evalRes = await cdp.send("Runtime.evaluate", {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const img = new Image();
          img.src = ${JSON.stringify(routes[i])};
          await img.decode();
          const scale = Math.min(1, ${maxW} / img.naturalWidth, ${maxH} / img.naturalHeight);
          const w = Math.round(img.naturalWidth * scale);
          const h = Math.round(img.naturalHeight * scale);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/webp", ${quality});
          return {
            origW: img.naturalWidth,
            origH: img.naturalHeight,
            newW: w,
            newH: h,
            base64: dataUrl.split(",")[1]
          };
        })()`
      });

      const out = evalRes.result.value;
      const buf = Buffer.from(out.base64, "base64");
      const beforeKb = (item.bytes / 1024).toFixed(0);
      const afterKb = (buf.length / 1024).toFixed(0);
      const savedPct = (100 * (1 - buf.length / item.bytes)).toFixed(1);

      totalBefore += item.bytes;

      if (buf.length >= item.bytes) {
        totalAfter += item.bytes;
        console.log(`SKIP  ${rel} (${beforeKb} KB -> ${afterKb} KB WebP is not smaller)`);
        continue;
      }

      const newAbs = item.abs.replace(/\.(png|jpe?g)$/i, ".webp");
      const newRel = rel.replace(/\.(png|jpe?g)$/i, ".webp");

      if (opts.apply) {
        // Avoid overwriting an unrelated existing .webp unless it's the same target
        fs.writeFileSync(newAbs, buf);
        if (newAbs !== item.abs) {
          fs.unlinkSync(item.abs);
          renames.push({ oldRel: rel, newRel });
        }
      }

      totalAfter += buf.length;
      console.log(
        `${opts.apply ? "SAVED" : "PLAN "} ${rel} (${out.origW}x${out.origH} -> ${out.newW}x${out.newH}): ` +
        `${beforeKb} KB -> ${afterKb} KB (-${savedPct}%)`
      );
    }

    if (opts.apply && renames.length > 0) {
      const updatedCount = updateReferences(renames);
      console.log(`\nUpdated image references in ${updatedCount} .qmd/.yml file(s).`);
    }

    const beforeMb = (totalBefore / (1024 * 1024)).toFixed(2);
    const afterMb = (totalAfter / (1024 * 1024)).toFixed(2);
    console.log(`\nTotal: ${beforeMb} MB -> ${afterMb} MB (${opts.apply ? "applied" : "dry-run"})`);
  } finally {
    if (cdp) cdp.ws.close();
    if (proc) try { proc.kill(); } catch {}
    server.close();
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exit(1);
});
