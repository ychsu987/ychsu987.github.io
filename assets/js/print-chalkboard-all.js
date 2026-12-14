/**
 * RevealJS / Quarto Chalkboard Full PDF Print Helper
 *
 * Fixes three upstream limitations in reveal-chalkboard v2.3.x + RevealJS 5:
 * 1. Renders storage[0] (on-slide notes canvas, 'C' key) onto each slide's .pdf-page
 *    with exact margin-compensated alignment and fragment merging.
 * 2. Renders storage[1] (separate whiteboards/chalkboards, 'B' key) as properly sized
 *    .pdf-page elements matched by (h, v) rather than fragment-shifted page numbers,
 *    fixing upstream color and height bugs and skipping empty open/close boards.
 * 3. Automatically caches live in-class drawings in sessionStorage so pressing 'E'
 *    (?view=print) right after class preserves all drawings without needing a .json file.
 */
(function () {
  "use strict";

  var SESSION_KEY = "quarto-chalkboard-print:" + window.location.pathname;
  var DPR = 1.5; // 1.5x backing resolution for crisp strokes with compact PDF size

  var DEFAULT_BOARDMARKERS = [
    { color: "rgba(100,100,100,1)" },
    { color: "rgba(30,144,255,1)" },
    { color: "rgba(220,20,60,1)" },
    { color: "rgba(50,205,50,1)" },
    { color: "rgba(255,140,0,1)" },
    { color: "rgba(150,0,255,1)" },
    { color: "rgba(255,220,0,1)" }
  ];

  var DEFAULT_CHALKS = [
    { color: "rgba(255,255,255,0.5)" },
    { color: "rgba(96,154,244,0.5)" },
    { color: "rgba(237,20,28,0.5)" },
    { color: "rgba(20,237,28,0.5)" },
    { color: "rgba(220,133,41,0.5)" },
    { color: "rgba(220,0,220,0.5)" },
    { color: "rgba(255,220,0,0.5)" }
  ];

  function isPrintMode() {
    if (/print-pdf/i.test(window.location.search) || /view=print/i.test(window.location.search)) {
      return true;
    }
    return !!(window.Reveal && typeof window.Reveal.isPrintView === "function" && window.Reveal.isPrintView());
  }

  function hasValidSrc(src) {
    return typeof src === "string" && src.trim() !== "" && src.trim().toLowerCase() !== "none" && src.trim().toLowerCase() !== "null";
  }

  // 1. Synchronously tag every leaf <section> with its (h, v) indices BEFORE
  //    RevealJS 5's async setupPDF() moves <section> elements out of .stack wrappers.
  function tagSlideIndices() {
    if (document.querySelector(".reveal .slides section[data-chalk-h]")) return;
    var topSections = document.querySelectorAll(".reveal .slides > section");
    topSections.forEach(function (hSec, h) {
      var vSections = hSec.querySelectorAll(":scope > section");
      if (vSections.length > 0) {
        vSections.forEach(function (vSec, v) {
          vSec.setAttribute("data-chalk-h", String(h));
          vSec.setAttribute("data-chalk-v", String(v));
        });
      } else {
        hSec.setAttribute("data-chalk-h", String(h));
        hSec.setAttribute("data-chalk-v", "0");
      }
    });
  }

  tagSlideIndices();

  function hasNonEmptyEvents(parsed) {
    if (!Array.isArray(parsed)) return false;
    return parsed.some(function (layer) {
      return layer && Array.isArray(layer.data) && layer.data.some(function (d) {
        return d && Array.isArray(d.events) && d.events.length > 0;
      });
    });
  }

  // 2. In normal slideshow mode, persist live drawings to sessionStorage so pressing 'E'
  //    (?view=print) keeps everything drawn during class.
  function setupLiveSessionPersistence() {
    var userEdited = false;

    function saveIfEdited(force) {
      if (!userEdited && !force) return;
      if (!window.RevealChalkboard || typeof window.RevealChalkboard.getData !== "function") return;
      try {
        var raw = window.RevealChalkboard.getData();
        var parsed = JSON.parse(raw);
        if (hasNonEmptyEvents(parsed)) {
          sessionStorage.setItem(SESSION_KEY, raw);
        } else if (userEdited) {
          sessionStorage.removeItem(SESSION_KEY);
        }
      } catch (e) {
        // Ignore storage quota or parse errors
      }
    }

    ["pointerup", "mouseup", "touchend"].forEach(function (evtName) {
      window.addEventListener(evtName, function (e) {
        if (e.target && e.target.closest && (e.target.closest("#notescanvas") || e.target.closest("#chalkboard"))) {
          userEdited = true;
          setTimeout(function () { saveIfEdited(false); }, 50);
        }
      }, true);
    });

    window.addEventListener("keydown", function (e) {
      if (e.key === "Delete" || e.key === "Backspace") {
        userEdited = true;
        setTimeout(function () { saveIfEdited(false); }, 50);
      } else if (e.key && e.key.toUpperCase() === "E") {
        var cfg = (window.Reveal && window.Reveal.getConfig && window.Reveal.getConfig().chalkboard) || {};
        saveIfEdited(!hasValidSrc(cfg.src));
      }
    }, true);

    window.addEventListener("pagehide", function () {
      var cfg = (window.Reveal && window.Reveal.getConfig && window.Reveal.getConfig().chalkboard) || {};
      saveIfEdited(!hasValidSrc(cfg.src));
    });
  }

  function resolvePluginAssetBase() {
    var scriptEl = document.querySelector('script[src*="reveal-chalkboard/plugin.js"]');
    if (scriptEl && scriptEl.src) {
      return scriptEl.src.slice(0, scriptEl.src.lastIndexOf("/") + 1);
    }
    return "";
  }

  function loadChalkboardData(cfg) {
    // Priority 0: Explicit ?chalkboard-src=... query parameter (local/same-origin relative path only)
    try {
      var qp = new URLSearchParams(window.location.search);
      var overrideSrc = qp.get("chalkboard-src");
      if (overrideSrc && !/^[a-z]+:/i.test(overrideSrc) && overrideSrc.indexOf("//") !== 0) {
        return fetch(overrideSrc)
          .then(function (resp) {
            if (!resp.ok) throw new Error("HTTP " + resp.status);
            return resp.json();
          })
          .catch(function (err) {
            console.warn("[print-chalkboard-all] Could not fetch chalkboard-src override:", overrideSrc, err);
            return null;
          });
      }
    } catch (e) {}

    // Priority 1: Explicit chalkboard.storage in sessionStorage
    if (cfg.storage) {
      try {
        var explicitRaw = sessionStorage.getItem(cfg.storage);
        if (explicitRaw) {
          var explicitParsed = JSON.parse(explicitRaw);
          if (hasNonEmptyEvents(explicitParsed)) return Promise.resolve(explicitParsed);
        }
      } catch (e) {}
    }

    // Priority 2: Auto-saved session drawings from current tab
    try {
      var sessionRaw = sessionStorage.getItem(SESSION_KEY);
      if (sessionRaw) {
        var sessionParsed = JSON.parse(sessionRaw);
        if (hasNonEmptyEvents(sessionParsed)) return Promise.resolve(sessionParsed);
      }
    } catch (e) {}

    // Priority 3: Fetch from chalkboard.src JSON file
    if (hasValidSrc(cfg.src)) {
      return fetch(cfg.src)
        .then(function (resp) {
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          return resp.json();
        })
        .catch(function (err) {
          console.warn("[print-chalkboard-all] Could not fetch chalkboard src:", cfg.src, err);
          return null;
        });
    }

    // Priority 4: Fallback to in-memory RevealChalkboard.getData()
    if (window.RevealChalkboard && typeof window.RevealChalkboard.getData === "function") {
      try {
        var memParsed = JSON.parse(window.RevealChalkboard.getData());
        if (hasNonEmptyEvents(memParsed)) return Promise.resolve(memParsed);
      } catch (e) {}
    }

    return Promise.resolve(null);
  }

  function drawBoardmarkerSegment(ctx, x1, y1, x2, y2, colorStr, lineWidth) {
    ctx.save();
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.strokeStyle = colorStr;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawChalkSegment(ctx, x1, y1, x2, y2, colorStr, brushDiameter, chalkEffect) {
    ctx.save();
    ctx.lineWidth = brushDiameter;
    ctx.lineCap = "round";
    var opaqueColor = colorStr.replace(/[\d.]+\)$/g, "1.0)");
    ctx.fillStyle = colorStr;
    ctx.strokeStyle = opaqueColor;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    var dist = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
    var length = Math.min(Math.round(dist / (5 / brushDiameter)), 16);
    if (length > 0 && chalkEffect > 0) {
      var xUnit = (x2 - x1) / length;
      var yUnit = (y2 - y1) / length;
      for (var i = 0; i < length; i++) {
        if (chalkEffect > Math.random() * 0.9) {
          var xCurrent = x1 + i * xUnit;
          var yCurrent = y1 + i * yUnit;
          var xRandom = xCurrent + (Math.random() - 0.5) * brushDiameter * 1.2;
          var yRandom = yCurrent + (Math.random() - 0.5) * brushDiameter * 1.2;
          ctx.clearRect(xRandom, yRandom, Math.random() * 2 + 2, Math.random() + 1);
        }
      }
    }
    ctx.restore();
  }

  function eraseSponge(ctx, x, y, radius) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + radius, y + radius, radius, 0, 2 * Math.PI, false);
    ctx.clip();
    ctx.clearRect(x - radius - 2, y - radius - 2, radius * 4 + 4, radius * 4 + 4);
    ctx.restore();
  }

  function drawGridOnBoard(ctx, width, height, grid) {
    if (!grid || !grid.distance) return;
    ctx.save();
    var distance = grid.distance;
    ctx.lineWidth = grid.width || 2;
    ctx.lineCap = "round";
    ctx.strokeStyle = grid.color || "rgba(127,127,255,0.1)";

    var fromX = width / 2 - distance / 2 - Math.floor((width - distance) / 2 / distance) * distance;
    for (var x = fromX; x < width; x += distance) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    var fromY = height / 2 - distance / 2 - Math.floor((height - distance) / 2 / distance) * distance;
    for (var y = fromY; y < height; y += distance) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function loadOptionalImage(url) {
    return new Promise(function (resolve) {
      if (!url) return resolve(null);
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  function cleanupBuiltinPrintArtifacts() {
    // Hide the live full-window overlays so they never cover page 1 in ?view=print
    ["notescanvas", "chalkboard"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        el.style.setProperty("display", "none", "important");
        el.style.setProperty("visibility", "hidden", "important");
        el.style.setProperty("opacity", "0", "important");
      }
    });

    // Remove any whiteboard .pdf-page elements inserted by reveal-chalkboard's buggy createPrintout()
    var pages = document.querySelectorAll(".reveal .slides .pdf-page");
    pages.forEach(function (p) {
      if (!p.hasAttribute("data-chalkboard-print") && !p.querySelector("section")) {
        p.remove();
      }
    });
  }

  function renderAllForPrint() {
    if (!window.Reveal) return;
    var revealCfg = window.Reveal.getConfig();
    var cfg = revealCfg.chalkboard || {};

    cleanupBuiltinPrintArtifacts();

    // Also watch briefly for reveal-chalkboard's async patImg.onload printout and remove duplicates
    var slidesEl = document.querySelector(".reveal .slides");
    if (slidesEl && window.MutationObserver) {
      var obs = new MutationObserver(function () {
        var stray = slidesEl.querySelectorAll(".pdf-page:not([data-chalkboard-print])");
        stray.forEach(function (p) {
          if (!p.querySelector("section")) p.remove();
        });
      });
      obs.observe(slidesEl, { childList: true });
      setTimeout(function () { obs.disconnect(); }, 5000);
    }

    var theme = cfg.theme || "chalkboard";
    var boardmarkers = cfg.boardmarkers || DEFAULT_BOARDMARKERS;
    var chalks = cfg.chalks || DEFAULT_CHALKS;
    var boardmarkerWidth = cfg.boardmarkerWidth || cfg.penWidth || 3;
    var chalkWidth = cfg.chalkWidth || 7;
    var chalkEffect = cfg.chalkEffect !== undefined ? cfg.chalkEffect : 1.0;
    var eraserRadius = (cfg.eraser && cfg.eraser.radius) || 20;
    var pluginBase = resolvePluginAssetBase();
    var defaultBgUrl = pluginBase + (theme === "whiteboard" ? "img/whiteboard.png" : "img/blackboard.png");
    var bgUrl = (Array.isArray(cfg.background) && cfg.background[1]) ? cfg.background[1] : defaultBgUrl;
    var grid = cfg.grid !== undefined
      ? cfg.grid
      : (theme === "whiteboard"
        ? { color: "rgba(127,127,255,0.1)", distance: 40, width: 2 }
        : { color: "rgba(50,50,10,0.5)", distance: 80, width: 2 });

    // Compute Reveal 5 print page geometry
    var slideW = Number(revealCfg.width) || 1050;
    var slideH = Number(revealCfg.height) || 700;
    var margin = typeof revealCfg.margin === "number" ? revealCfg.margin : 0.1;
    var pageW = Math.floor(slideW * (1 + margin));
    var singlePageH = Math.floor(slideH * (1 + margin));
    var pdfPageHeightOffset = Number(revealCfg.pdfPageHeightOffset) || 0;
    var separateFragments = !!revealCfg.pdfSeparateFragments;

    // Index all slide .pdf-page elements by "h.v" -> array of .pdf-page in fragment order
    var pageMap = new Map();
    document.querySelectorAll(".reveal .slides .pdf-page").forEach(function (pdfPage) {
      var sec = pdfPage.querySelector("section[data-chalk-h]");
      if (!sec) return;
      var key = sec.getAttribute("data-chalk-h") + "." + sec.getAttribute("data-chalk-v");
      if (!pageMap.has(key)) pageMap.set(key, []);
      pageMap.get(key).push(pdfPage);
    });

    Promise.all([loadChalkboardData(cfg), loadOptionalImage(bgUrl)]).then(function (res) {
      var data = res[0];
      var bgImg = res[1];
      var notesRendered = 0;
      var boardsRendered = 0;
      if (!Array.isArray(data)) {
        window.__chalkboardPrintStats = { notesSlides: 0, whiteboardPages: 0, totalPdfPages: document.querySelectorAll(".reveal .slides .pdf-page").length };
        window.__chalkboardPrintDone = true;
        return;
      }

      // Clean up again in case upstream createPrintout ran while fetching JSON
      cleanupBuiltinPrintArtifacts();

      // --- PART A: Render storage[0] (on-slide notes canvas) ---
      var notesLayer = data[0];
      if (notesLayer && Array.isArray(notesLayer.data) && notesLayer.data.length > 0) {
        var stW0 = Number(notesLayer.width) || slideW;
        var stH0 = Number(notesLayer.height) || slideH;
        // Exact transform: in normal mode, chalkboard maps stW0 x stH0 to the full 1/(1-margin)
        // viewport box while Reveal scales .slides by (1 - margin) around center.
        var denom = (1 - margin) > 0.05 ? (1 - margin) : 1;
        var scaleX0 = (slideW / stW0) / denom;
        var scaleY0 = (slideH / stH0) / denom;
        var strokeScale0 = (scaleX0 + scaleY0) / 2;

        var mapX0 = function (cx) { return pageW / 2 + (cx - stW0 / 2) * scaleX0; };
        var mapY0 = function (cy) { return singlePageH / 2 + (cy - stH0 / 2) * scaleY0; };

        // Group entries by (h, v) so multi-fragment strokes on the same slide combine cleanly
        var groupedNotes = new Map();
        notesLayer.data.forEach(function (entry) {
          if (!entry || !entry.slide || !Array.isArray(entry.events) || entry.events.length === 0) return;
          var key = entry.slide.h + "." + entry.slide.v;
          if (!groupedNotes.has(key)) groupedNotes.set(key, []);
          groupedNotes.get(key).push(entry);
        });

        groupedNotes.forEach(function (entries, key) {
          var pages = pageMap.get(key);
          if (!pages || pages.length === 0) return;

          // Sort by fragment index f (undefined / -1 first, then 0, 1, 2, ...)
          entries.sort(function (a, b) {
            var fa = a.slide.f === undefined ? -1 : Number(a.slide.f);
            var fb = b.slide.f === undefined ? -1 : Number(b.slide.f);
            return fa - fb;
          });

          if (!separateFragments || pages.length === 1) {
            // Merge all fragment strokes onto the single slide .pdf-page
            var targetPage = pages[pages.length - 1];
            if (renderNotesOverlayOnPage(targetPage, entries, pageW, singlePageH, mapX0, mapY0, strokeScale0, boardmarkers, boardmarkerWidth, eraserRadius)) {
              notesRendered++;
            }
          } else {
            // Cumulative fragment rendering across separate fragment pages
            pages.forEach(function (targetPage, pageFragIdx) {
              var fragThreshold = pageFragIdx - 1; // page 0 -> f=-1, page 1 -> f<=0, etc.
              var applicable = entries.filter(function (e) {
                var f = e.slide.f === undefined ? -1 : Number(e.slide.f);
                return f <= fragThreshold;
              });
              if (applicable.length > 0) {
                if (renderNotesOverlayOnPage(targetPage, applicable, pageW, singlePageH, mapX0, mapY0, strokeScale0, boardmarkers, boardmarkerWidth, eraserRadius)) {
                  notesRendered++;
                }
              }
            });
          }
        });
      }

      // --- PART B: Render storage[1] (separate whiteboards / chalkboards) ---
      var boardLayer = data[1];
      if (boardLayer && Array.isArray(boardLayer.data) && boardLayer.data.length > 0) {
        var stW1 = Number(boardLayer.width) || slideW;
        var stH1 = Number(boardLayer.height) || slideH;
        // Fit stW1 x stH1 proportionally onto pageW x singlePageH
        var scale1 = Math.min(pageW / stW1, singlePageH / stH1);
        var xOff1 = (pageW - stW1 * scale1) / 2;
        var yOff1 = (singlePageH - stH1 * scale1) / 2;

        // Group by (h, v) in case multiple fragment states opened boards on the same slide
        var groupedBoards = new Map();
        boardLayer.data.forEach(function (entry) {
          if (!entry || !entry.slide || !Array.isArray(entry.events) || entry.events.length === 0) return;
          var key = entry.slide.h + "." + entry.slide.v;
          if (!groupedBoards.has(key)) groupedBoards.set(key, []);
          groupedBoards.get(key).push(entry);
        });

        groupedBoards.forEach(function (entries, key) {
          var pages = pageMap.get(key);
          if (!pages || pages.length === 0) return;
          var anchorPage = pages[pages.length - 1];

          var boardCanvases = renderBoardPages(
            entries,
            pageW,
            singlePageH,
            scale1,
            xOff1,
            yOff1,
            theme,
            boardmarkers,
            chalks,
            boardmarkerWidth,
            chalkWidth,
            chalkEffect,
            eraserRadius,
            bgImg,
            grid
          );

          if (boardCanvases.length === 0) return;

          var parent = anchorPage.parentElement;
          var insertBeforeNode = anchorPage.nextElementSibling;
          boardCanvases.forEach(function (canvas) {
            var newPDFPage = document.createElement("div");
            newPDFPage.className = "pdf-page";
            newPDFPage.setAttribute("data-chalkboard-print", "true");
            newPDFPage.style.width = pageW + "px";
            newPDFPage.style.height = (singlePageH + pdfPageHeightOffset) + "px";
            newPDFPage.style.position = "relative";
            newPDFPage.style.overflow = "hidden";
            newPDFPage.appendChild(canvas);
            if (insertBeforeNode) {
              parent.insertBefore(newPDFPage, insertBeforeNode);
            } else {
              parent.appendChild(newPDFPage);
            }
            boardsRendered++;
          });
        });
      }

      window.__chalkboardPrintStats = {
        notesSlides: notesRendered,
        whiteboardPages: boardsRendered,
        totalPdfPages: document.querySelectorAll(".reveal .slides .pdf-page").length
      };
      window.__chalkboardPrintDone = true;
    });
  }

  function renderNotesOverlayOnPage(pdfPage, entries, pageW, singlePageH, mapX, mapY, strokeScale, boardmarkers, boardmarkerWidth, eraserRadius) {
    // Remove any previous overlay if called twice
    var existing = pdfPage.querySelector("canvas.chalkboard-notes-print");
    if (existing) existing.remove();

    var canvas = document.createElement("canvas");
    canvas.className = "chalkboard-notes-print";
    canvas.width = Math.round(pageW * DPR);
    canvas.height = Math.round(singlePageH * DPR);
    canvas.style.position = "absolute";
    canvas.style.left = "0px";
    canvas.style.top = "0px";
    canvas.style.width = pageW + "px";
    canvas.style.height = singlePageH + "px";
    canvas.style.pointerEvents = "none";
    canvas.style.zIndex = "30";

    var ctx = canvas.getContext("2d");
    ctx.scale(DPR, DPR);

    var hasDraw = false;
    entries.forEach(function (entry) {
      entry.events.forEach(function (ev) {
        if (!ev) return;
        if (ev.type === "draw") {
          var cIdx = typeof ev.color === "number" && ev.color >= 0 && ev.color < boardmarkers.length ? ev.color : 0;
          drawBoardmarkerSegment(
            ctx,
            mapX(ev.x1),
            mapY(ev.y1),
            mapX(ev.x2),
            mapY(ev.y2),
            boardmarkers[cIdx].color,
            boardmarkerWidth * strokeScale
          );
          hasDraw = true;
        } else if (ev.type === "erase") {
          eraseSponge(ctx, mapX(ev.x), mapY(ev.y), eraserRadius * strokeScale);
        } else if (ev.type === "clear") {
          ctx.clearRect(0, 0, pageW, singlePageH);
        }
      });
    });

    if (hasDraw) {
      if (!pdfPage.style.position) {
        pdfPage.style.position = "relative";
      }
      pdfPage.appendChild(canvas);
      return true;
    }
    return false;
  }

  function renderBoardPages(entries, pageW, singlePageH, scale, xOff, yOff, theme, boardmarkers, chalks, boardmarkerWidth, chalkWidth, chalkEffect, eraserRadius, bgImg, grid) {
    // Draw strokes & erasures onto a transparent ink canvas first, then composite over
    // the whiteboard/chalkboard background + grid so erasing never wipes out the background!
    var boards = new Map(); // boardIndex -> { inkCanvas, inkCtx, hasVisibleInk }

    function fillBoardBackground(ctx) {
      ctx.save();
      if (bgImg) {
        var pat = ctx.createPattern(bgImg, "repeat");
        ctx.fillStyle = pat;
      } else {
        ctx.fillStyle = theme === "whiteboard" ? "#ffffff" : "#222222";
      }
      ctx.fillRect(0, 0, pageW, singlePageH);
      if (grid) {
        drawGridOnBoard(ctx, pageW, singlePageH, {
          color: grid.color,
          distance: (grid.distance || 40) * scale,
          width: (grid.width || 2) * scale
        });
      }
      ctx.restore();
    }

    function getOrCreateBoard(bIdx) {
      if (!boards.has(bIdx)) {
        var ink = document.createElement("canvas");
        ink.width = Math.round(pageW * DPR);
        ink.height = Math.round(singlePageH * DPR);
        var inkCtx = ink.getContext("2d");
        inkCtx.scale(DPR, DPR);
        boards.set(bIdx, { inkCanvas: ink, inkCtx: inkCtx, hasVisibleInk: false });
      }
      return boards.get(bIdx);
    }

    var currentBoard = 0;
    entries.forEach(function (entry) {
      currentBoard = 0;
      entry.events.forEach(function (ev) {
        if (!ev) return;
        if (ev.board !== undefined) {
          currentBoard = Number(ev.board) || 0;
        }
        if (ev.type === "selectboard") {
          currentBoard = Number(ev.board) || 0;
        } else if (ev.type === "draw") {
          var b = getOrCreateBoard(currentBoard);
          var x1 = xOff + ev.x1 * scale;
          var y1 = yOff + ev.y1 * scale;
          var x2 = xOff + ev.x2 * scale;
          var y2 = yOff + ev.y2 * scale;
          if (theme === "whiteboard") {
            var mIdx = typeof ev.color === "number" && ev.color >= 0 && ev.color < boardmarkers.length ? ev.color : 0;
            drawBoardmarkerSegment(b.inkCtx, x1, y1, x2, y2, boardmarkers[mIdx].color, boardmarkerWidth * scale);
          } else {
            var kIdx = typeof ev.color === "number" && ev.color >= 0 && ev.color < chalks.length ? ev.color : 0;
            drawChalkSegment(b.inkCtx, x1, y1, x2, y2, chalks[kIdx].color, chalkWidth * scale, chalkEffect);
          }
          b.hasVisibleInk = true;
        } else if (ev.type === "erase") {
          if (boards.has(currentBoard)) {
            var bErase = boards.get(currentBoard);
            eraseSponge(bErase.inkCtx, xOff + ev.x * scale, yOff + ev.y * scale, eraserRadius * scale);
          }
        } else if (ev.type === "clear") {
          if (boards.has(currentBoard)) {
            var bClear = boards.get(currentBoard);
            bClear.inkCtx.clearRect(0, 0, pageW, singlePageH);
            bClear.hasVisibleInk = false;
          }
        }
      });
    });

    var sortedKeys = Array.from(boards.keys()).sort(function (a, b) { return a - b; });
    var result = [];
    sortedKeys.forEach(function (k) {
      var item = boards.get(k);
      if (item.hasVisibleInk) {
        var finalCanvas = document.createElement("canvas");
        finalCanvas.width = Math.round(pageW * DPR);
        finalCanvas.height = Math.round(singlePageH * DPR);
        finalCanvas.style.width = pageW + "px";
        finalCanvas.style.height = singlePageH + "px";
        finalCanvas.style.display = "block";
        var finalCtx = finalCanvas.getContext("2d");
        finalCtx.scale(DPR, DPR);
        fillBoardBackground(finalCtx);
        finalCtx.save();
        finalCtx.setTransform(1, 0, 0, 1, 0, 0);
        finalCtx.drawImage(item.inkCanvas, 0, 0);
        finalCtx.restore();
        result.push(finalCanvas);
      }
    });
    return result;
  }

  // 3. Hook into RevealJS lifecycle
  function initWhenRevealReady() {
    if (!window.Reveal || typeof window.Reveal.on !== "function") {
      setTimeout(initWhenRevealReady, 50);
      return;
    }

    if (!isPrintMode()) {
      setupLiveSessionPersistence();
      return;
    }

    var printed = false;
    function triggerOnce() {
      if (printed) return;
      if (document.querySelectorAll(".reveal .slides .pdf-page").length === 0) return;
      printed = true;
      renderAllForPrint();
    }

    window.Reveal.on("pdf-ready", triggerOnce);
    window.Reveal.on("ready", function () {
      setTimeout(triggerOnce, 100);
    });
    // In case pdf-ready already fired before listener attached
    setTimeout(triggerOnce, 300);
  }

  initWhenRevealReady();
})();
