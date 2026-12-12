# ychsu987.github.io

Personal teaching site for Yu Cheng Hsu (HKU). Quarto website on GitHub Pages:

**https://ychsu987.github.io**

- `main` — source (`.qmd`, assets, `_content`, `_freeze`)
- `gh-pages` — rendered site only (`quarto publish gh-pages`)

This README is the author / maintenance guide. Match an existing file in the same course before inventing a new pattern.

---

## File structure

```text
ychsu987.github.io/
├── README.md                 # this guide
├── _quarto.yml               # navbar, freeze, post-render cleanup
├── about.qmd, cc.qmd, quant.qmd, programming.qmd, hybridPBL.qmd, courses.qmd
├── assets/
│   ├── css/                  # shared revealjs styles (general_style.css, student_view.css)
│   ├── html/                 # RevealJS header/after-body hooks (chalkboard print support)
│   ├── js/                   # print-chalkboard-all.js (captures on-slide + whiteboard ink)
│   ├── images/               # shared figures (prefer this for 2026+ lectures)
│   └── data/                 # CSVs used in live / knitr chunks
├── _content/                 # reusable slide bodies (no YAML; see _content/INDEX.md)
│   ├── r/                    # R, tidyverse, ggplot2, RStudio, real-example
│   ├── python/               # Python fundamentals, data structures, pandas, matplotlib
│   ├── epi/                  # epidemiology & workshop
│   ├── stats/                # regression, DOE, ITS, ODE, network science
│   ├── bioinformatics/       # enrichment, EHR, ADT case
│   ├── shared/               # cross-course AI guide & recommendations
│   ├── tutorials/            # BBMS1021 & SBMS7202 tutorial bodies
│   ├── revisions/            # exam revision slides
│   └── talks/                # invited talk bodies
├── courses/
│   ├── 2026/_metadata.yml    # shared author, lightbox, slide-number, smaller, chalkboard
│   └── {YEAR}/{CODE}/        # one folder per offering
│       ├── _metadata.yml     # optional per-course bibliography / engine defaults
│       ├── index.qmd         # course card table (Blank / Annotated PDF / Full)
│       ├── topic.qmd         # website lecture (YAML + class info + includes)
│       ├── topic-full.qmd    # website “solutions” copy (optional; no student_view.css)
│       └── sketches/*.pdf    # exported annotated PDFs (via print-chalkboard / export_sketch_pdf.mjs)
├── scripts/
│   ├── flatten_qmd.py        # student -full / -worksheet packs (lectures)
│   ├── pack_tutorials.py     # tutorial {r} worksheet / teacher notes (any course)
│   ├── export_sketch_pdf.mjs # batch/single annotated RevealJS -> PDF exporter
│   ├── optimize_images.mjs   # resize & compress oversized covers/figures to WebP
│   └── cleanup-render-artifacts.ts
├── _extensions/              # Quarto Live (webr), etc.
├── _freeze/                  # commit this (execution cache)
├── _student/                 # generated packs — gitignored, not published
├── _site/                    # render output — gitignored
└── AILT9015/                 # static resource (listed in _quarto.yml)
```

Do not edit `_site/`, `.quarto/`, or leftover `*_files/` folders. They are rebuild artifacts.

---

## Naming conventions

| Pattern | Role | Published? |
|---------|------|------------|
| `topic.qmd` | Blank / student-facing website lecture | Yes |
| `topic-full.qmd` | Website solutions deck (same includes; **no** `student_view.css`) | Yes, if you add it |
| `sketches/topic-sketch.pdf` | Exported annotated PDF (on-slide + whiteboard notes) | Yes, if linked |
| `_student/.../topic-full.qmd` | **Generated** standalone notes for students | No |
| `_student/.../topic-worksheet.qmd` | **Generated** fill-in worksheet | No |
| `index.qmd` | Course index table | Yes |
| `N-topic.qmd` | Older BIOF2014 numbered lectures | Yes |

Prefer hyphens: `adt-model-full.qmd`, not `adt-model_full.qmd`.

**Do not put generated `-full.qmd` / `-worksheet.qmd` next to the lecture.** `adt-model-full.qmd` is already a real website file. Flattened copies always go under `_student/` so Quarto will not publish them and they will not overwrite lectures.

Course index table (`courses/2026/{CODE}/index.qmd`):

| Column | Link to |
|--------|---------|
| Slides / Blank | `topic.qmd` |
| Annotated PDF | `sketches/topic-sketch.pdf` or `—` |
| Solution (when used) | `topic-full.qmd` |

---

## Authoring a lecture (2026 pattern)

Shared RevealJS defaults (`author`, `lightbox`, `slide-number`, `smaller`, `chalkboard`) live in `courses/2026/_metadata.yml`, and course-wide `bibliography: ref.bib` / `engine:` defaults live in `courses/2026/{CODE}/_metadata.yml` (while `_quarto.yml` keeps `format: html` as the project default and wires the global chalkboard PDF print hooks).

A website lecture only needs three parts, in order:

1. **Minimal YAML** — `title`, `subtitle`, `title-slide-attributes`, and `format: revealjs` theme (add `student_view.css` for blank decks; omit it for `-full.qmd` solution decks)
2. **Class info** — ILOs, about me, AI policy, checkpoints (local to that course)
3. **Shared body** — `{{< include /_content/modules/... >}}`

Example (`courses/2026/SBMS7202/introR.qmd`):

```markdown
---
title: "Introduction to R"
subtitle: Ecosystem, Variables, and Operations
title-slide-attributes:
    data-background: /assets/images/IntroR/background-1.png
    data-background-size: 40% 100%
    data-background-position: right
format:
    revealjs:
        theme: [default, ../../../assets/css/general_style.css]
---

## About me {.smaller}
...

{{< include /_content/shared/recommendations.qmd >}}
{{< include /_content/r/intro-r.qmd >}}
```

### Shared modules (`_content/`)

- No YAML front matter
- No nested includes
- Paths starting with `/` are repo-root (`/assets/images/...`, `/_content/...`)
- Edit the module **once**; every lecture that includes it picks up the change
- After editing a module, re-run `flatten_qmd.py` if you already generated student copies

Put reusable teaching content in `_content`. Put course-specific wrapping (title, ILOs, policy) in `courses/{YEAR}/{CODE}/`.

### Images and data

| Use | Path |
|-----|------|
| 2026+ shared figures | `/assets/images/{topic}/file.png` |
| 2026+ data for `read.csv` | `../../../assets/data/{topic}/file.csv` from `courses/2026/CODE/` |
| Older course-local figures | `img/file.png` next to that course |

On the website, `/assets/...` works. In a **standalone** student `.qmd`, those local paths would break — `flatten_qmd.py` rewrites them to `https://ychsu987.github.io/assets/...`.

To keep `.git` and PDF exports lightweight, optimize new covers (`1200×1800` max, WebP q=0.85) or slide figures (`1920×1400` max, WebP q=0.88) before committing:

```bash
node scripts/optimize_images.mjs                    # dry-run on assets/images (>250 KB)
node scripts/optimize_images.mjs --apply            # convert to .webp and update .qmd refs
node scripts/optimize_images.mjs path/to/cover.png --cover --apply
```

### Slides and answers

- `#` = section, `##` = slide; dense slides: `## Title {.smaller}`
- Hide worked answers on blank slides: `:::{.hide}` plus `student_view.css` in the theme
- Website `-full.qmd` (solutions) usually **omits** `student_view.css` so answers are visible
- BBMS1021 website tutorials: `_content/tutorials/bbms1021/` included from `courses/2026/BBMS1021/tutorial_N.qmd` (`live-html` + `tutorial_student.css` so `::: {.hide}` is invisible). Tutorial 1 includes `t1.qmd` and `t1-1.qmd`. Do not glob `-full` files in listings. RStudio packs (`{r}` worksheet / teacher notes) come from `scripts/pack_tutorials.py` (works for any `courses/{YEAR}/{CODE}/` tutorial wrappers).

- Author: `Yu Cheng Hsu` (tutorials may use a teaching-team line)
- Put **Intended learning outcomes** near the start

---

## Student packs (important)

Students should not open the website lecture with `{{< include >}}` unless they have this whole repo. Generate a standalone copy:

```bash
# from the repository root
python scripts/flatten_qmd.py courses/2026/SBMS7202/introR.qmd --mode worksheet
python scripts/flatten_qmd.py courses/2026/SBMS7202/introR.qmd --mode full
python scripts/flatten_qmd.py courses/2026/SBMS7202/introR.qmd --mode both
```

| Mode | Output under `_student/` | What it does |
|------|--------------------------|--------------|
| `worksheet` | `{stem}-worksheet.qmd` | Inlines includes; HTTPS image/data URLs; strips executable `{r}`/`{python}`/`{webr}`/`{dot}` code (**keeps `#` comments**); blanks display `$$` math; keeps inline `$g$` |
| `full` | `{stem}-full.qmd` | Inlines includes; HTTPS URLs; code and formulas kept |

Example output:

```text
_student/courses/2026/SBMS7202/introR-worksheet.qmd
_student/courses/2026/SBMS7202/introR-full.qmd
```

- Zip `_student/...` (or the single `.qmd`) to distribute. That folder is gitignored.
- Re-run the script after you change `_content` or the lecture. Do not edit generated files by hand.
- Several files: pass every lecture path on one command.
- If a website file already uses `-full` (BIOF3001 `adt-model-full.qmd`), flattening `adt-model.qmd` still writes to `_student/.../adt-model-full.qmd` — it will not overwrite the lecture.

---

## Tutorial packs (`{r}` worksheets and teacher notes)

Website tutorials stay `live-html` with `{webr}` so students can run code in the browser. Answers live in `::: {.hide}` and are hidden by `assets/css/tutorial_student.css`.

For RStudio, generate standalone `.qmd` files that convert `{webr}` → `{r}`. The same script works for any course folder under `courses/{YEAR}/{CODE}/`:

```bash
# from the repository root — discover all packable tutorials under courses/
python scripts/pack_tutorials.py

# one course offering (directory)
python scripts/pack_tutorials.py courses/2026/BBMS1021

# by course code (all years) or YEAR/CODE
python scripts/pack_tutorials.py --course BBMS1021
python scripts/pack_tutorials.py --course 2026/BBMS1021

# one file
python scripts/pack_tutorials.py courses/2026/BBMS1021/tutorial_1.qmd

# only student worksheets, or only teacher notes
python scripts/pack_tutorials.py --mode worksheet
python scripts/pack_tutorials.py --mode notes
```

Discovery picks up `*tutorial*.qmd` wrappers (skips `-full` / `-worksheet` / `-notes` / `-sketch`) that use `live-html`, `{webr}`, tutorial module includes, or `::: {.hide}` solutions.

| Mode | Output under `_student/` | What it does |
|------|--------------------------|--------------|
| `worksheet` | `{stem}-worksheet.qmd` | Inline includes; `{r}` chunks; **drop** `::: {.hide}` solution blocks |
| `notes` | `{stem}-notes.qmd` | Inline includes; `{r}` chunks; **unwrap** `::: {.hide}` so answers are visible |
| `both` (default) | both files | |

Example:

```text
_student/courses/2026/BBMS1021/tutorial_1-worksheet.qmd
_student/courses/2026/BBMS1021/tutorial_1-notes.qmd
```

- Edit the modules and website wrappers only. Re-run the script after content changes; do not edit the generated files by hand.
- `_student/` is gitignored and is not published. Zip those `.qmd` files for Moodle / tutors.
- BBMS1021 Tutorial 2 data: students still need `Diff_Expression_results.tsv` (on the live page as a resource, and under `assets/data/bbms1021/`).
- `scripts/pack_bbms1021_tutorials.py` remains as a deprecated shim that calls `pack_tutorials.py`.


---

## Chalkboard & Annotated PDF Export

RevealJS's built-in PDF export drops on-slide annotations (`C` key) and only prints separate whiteboards (`B` key). This repo patches that globally in `_quarto.yml` via `assets/html/header-chalkboard.html`, `assets/html/print-chalkboard.html`, and `assets/js/print-chalkboard-all.js`, so **both** on-slide sketches and separate whiteboard pages export together as searchable vector PDFs.

### In-class workflow (no `.json` or `-sketch.qmd` needed)

1. Open the regular lecture slides in Chrome or Edge and draw as usual (`C` for on-slide pen, `B` for separate whiteboard).
2. Drawings are automatically cached in `sessionStorage` for that tab. At the end of class, press **`E`** (or Menu → *Tools → PDF Export Mode*) in the **same tab**.
3. Press **`Ctrl+P` → Save as PDF** (set **Margins: None** and enable **Background graphics**).

### CLI batch / single-deck export (`scripts/export_sketch_pdf.mjs`)

Requires Node.js and Chrome or Microsoft Edge (uses built-in CDP; no `npm install` needed). By default, PDFs are written to `sketches/{stem}.pdf` next to the source `.qmd`.

```bash
# Batch-export all *-sketch*.qmd decks (and unlinked BIOF2014 chalkboard.json)
node scripts/export_sketch_pdf.mjs

# Filter by year or course code
node scripts/export_sketch_pdf.mjs --course 2026
node scripts/export_sketch_pdf.mjs --course BIOF2014

# Export a single sketch deck
node scripts/export_sketch_pdf.mjs courses/2026/BIOF3001/adt-model-sketch.qmd

# Export a normal lecture .qmd with a downloaded chalkboard.json (no -sketch.qmd needed)
node scripts/export_sketch_pdf.mjs courses/2026/SBMS7202/introR.qmd --json path/to/chalkboard.json

# Re-render with Quarto first before exporting
node scripts/export_sketch_pdf.mjs courses/2026/BIOF3001/adt-model-sketch.qmd --render
```

| Flag | What it does |
|------|--------------|
| `--course <filter>` | Export only discovered sketch `.qmd` paths matching `<filter>` |
| `--json <file.json>` | Override `chalkboard.src` with a local JSON file (single `.qmd` target only) |
| `--out <file.pdf>` | Write to an explicit PDF path (single `.qmd` target only) |
| `--out-subdir <dir>` | Subfolder next to each `.qmd` for exported PDFs (default: `sketches`) |
| `--render` | Run `quarto render <file> --to revealjs` before exporting |
| `--timeout <ms>` | Max wait per deck for MathJax/images/canvas (default: `60000`) |

---

## Add a course or lecture

1. Folder: `courses/{YEAR}/{CODE}/` (e.g. `courses/2026/SBMS7202/`), with an optional `_metadata.yml` for course-wide `bibliography: ref.bib` or `engine:`.
2. Lecture `.qmd` using the minimal YAML + class-info + include pattern (plus optional `topic-full.qmd` without `student_view.css`).
3. After teaching, save annotated notes to `sketches/topic-sketch.pdf` (press `E` → `Ctrl+P`, or run `node scripts/export_sketch_pdf.mjs`).
4. Register the lecture (and PDF if any) in `index.qmd` and, if needed, the hub listing (`quant.qmd`, `programming.qmd`, …).
5. Navbar: edit `_quarto.yml` only for a new top-level menu item.
6. `quarto render path/to/file.qmd` and check the hub page.

Hub listing pattern:

```yaml
listing:
  - id: my-list
    contents:
      - courses/2026/SBMS7202/introR.qmd
    fields: [title]
    sort: false
```

```markdown
::: {#my-list}
:::
```

---

## Build and publish

Needs Quarto ≥ 1.4 and R (knitr / webr documents).

```bash
quarto preview                          # local live preview
quarto render                           # whole site
quarto render courses/2026/SBMS7202/introR.qmd
quarto publish gh-pages                 # push _site/ to GitHub Pages
```

After every render/publish, `scripts/cleanup-render-artifacts.ts` (wired as `project.post-render` in `_quarto.yml`) deletes leftover `*_files/` next to sources, `.quarto_ipynb` files, and `_site/_freeze`. Leave that hook in place.

`execute: freeze: auto` caches chunk output in `_freeze/`. **Commit `_freeze/`** when code or figures change. Refresh with:

```bash
quarto render --cache-refresh
quarto render path/to/file.qmd --cache-refresh
```

---

## What to commit on `main`

| Commit | Do not commit |
|--------|----------------|
| `.qmd`, `_quarto.yml`, `README.md` | `_site/`, `.quarto/` |
| `_content/`, `assets/`, `scripts/`, course `img/` / data / `.scss` | `**/*_files/`, `*.quarto_ipynb` |
| Root `_extensions/` | `_student/` (regenerate with the script) |
| `_freeze/` when execution output changed | `docs/` (legacy), `.DS_Store` |

GitHub Pages serves **`gh-pages` only**. Nothing on `main` is the live site except through publish.

---

## Course map (hub pages)

| Navbar | Hub file | Courses |
|--------|----------|---------|
| Home | `about.qmd` | — |
| Common core | `cc.qmd` | CCAI9007 |
| Hybrid PBL | `hybridPBL.qmd` | BIOF3001, BIOF4002 |
| Quantitative analysis | `quant.qmd` | BIOF2014, BBMS3009 |
| Scientific computing | `programming.qmd` | BBMS1021, AILT9015 |
| Course overview | `courses.qmd` | cards → `courses/2026/{CODE}/index.qmd` |

Per-course YAML templates and 2025 file lists: [`.cursor/skills/maintain-website/reference.md`](.cursor/skills/maintain-website/reference.md).
