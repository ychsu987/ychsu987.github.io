# `_content/` Module Catalog

Reusable slide bodies and tutorial sections included via `{{< include /_content/... >}}`.

> **Rules for module files:**
> - **No YAML front matter** (Quarto `{{< include >}}` inlines the raw text into the host deck).
> - **No nested includes** (keep includes flat inside each course wrapper `.qmd`).
> - Use repo-root `/assets/images/...` paths so `scripts/flatten_qmd.py` can rewrite them for standalone student packs.

---

## R Programming (`_content/r/`)

| Module | Topic | Used by |
|---|---|---|
| `intro-r.qmd` | R ecosystem, variables, operators | SBMS7202 (`introR.qmd`) |
| `data-structures.qmd` | Vectors, lists, matrices, data frames | SBMS7202 (`introR.qmd`) |
| `control-flow.qmd` | Conditionals, loops, functions | SBMS7202 (`introR.qmd`) |
| `packages.qmd` | CRAN / Bioconductor / `library()` | BBMS1021 (`ggplot2.qmd`), SBMS7202 (`tidyverse.qmd`) |
| `dplyr.qmd` | Data wrangling with `dplyr` | BBMS1021 (`dplyr.qmd`), SBMS7202 (`tidyverse.qmd`) |
| `ggplot2.qmd` | Grammar of graphics with `ggplot2` | BBMS1021 (`ggplot2.qmd`), SBMS7202 (`tidyverse.qmd`) |
| `file-structure.qmd` | Project folders, working directory, paths | BBMS1021 (`file-structure.qmd`) |
| `rstudio-shortcuts.qmd` | RStudio keyboard shortcuts | BBMS1021 (`shortcut.qmd`) |
| `real-example.qmd` | End-to-end EDA & visualization case | BBMS1021 (`real-example.qmd`), SBMS7202 (`real-example.qmd`) |

## Python (`_content/python/`)

| Module | Topic | Used by |
|---|---|---|
| `fundamentals.qmd` | Python syntax, types, control flow | BIOC3605 (`fundamental python.qmd`) |
| `data-structures.qmd` | Lists, tuples, dicts, sets | BIOC3605 (`data-structures.qmd`) |
| `pandas.qmd` | Tabular data with `pandas` | BIOC3605 (`pandas.qmd`) |
| `matplotlib.qmd` | Plotting with `matplotlib` | BIOC3605 (`matplotlib.qmd`) |

## Epidemiology (`_content/epi/`)

| Module | Topic | Used by |
|---|---|---|
| `intro-epi.qmd` | Epidemiological measures & study designs | BBMS1021 (`intro-to-epi.qmd`, `-full.qmd`) |
| `epi-workshop.qmd` | Epidemiology study design workshop | BBMS1021 (`epi-workshop.qmd`), SBMS7402 (`Study design.qmd`) |

## Quantitative Methods & Modeling (`_content/stats/`)

| Module | Topic | Used by |
|---|---|---|
| `lr-diagnostics.qmd` | Regression diagnostics & model fit | BBMS2013 (`Linear regression.qmd`, `-full.qmd`) |
| `lr-ehr.qmd` | Linear regression on EHR data | SBMS7402 (`lr.qmd`) |
| `doe.qmd` | Design of experiments / study design | SBMS7402 (`Study design.qmd`) |
| `its.qmd` | Interrupted time series analysis | BIOF4002 (`its.qmd`) |
| `ode.qmd` | ODE modeling & numerical integration | BIOF3001 (`adt-model.qmd`, `-full.qmd`) |
| `network.qmd` | Network science fundamentals | `courses/talks/Network-science/network.qmd` |

## Bioinformatics & Clinical Applications (`_content/bioinformatics/`)

| Module | Topic | Used by |
|---|---|---|
| `enrichment.qmd` | Pathway enrichment & biological networks | BBMS3009 (`functional-genomics.qmd`, `-full.qmd`) |
| `ehr.qmd` | Electronic health records overview | SBMS7402 (`introduction.qmd`) |
| `adt-case.qmd` | Prostate cancer adaptive therapy ecology | BIOF3001 (`adt-model.qmd`, `-full.qmd`) |

## Shared Meta Slides (`_content/shared/`)

| Module | Topic | Used by |
|---|---|---|
| `ai-guide.qmd` | AI-assisted coding tips | BBMS1021 (`ai-guide.qmd`), SBMS7202 (`introR.qmd`) |
| `recommendations.qmd` | Course reading & tool recommendations | SBMS7202 (`introR.qmd`) |

## Course-Specific Tutorials, Revisions & Talks

| Folder / File | Role | Used by |
|---|---|---|
| `tutorials/bbms1021/t1.qmd`, `t1-1.qmd`, `t2.qmd`, `t3.qmd` | 2026 BBMS1021 live-html `{webr}` tutorials | `courses/2026/BBMS1021/tutorial_*.qmd` |
| `tutorials/bbms1021/legacy-2025/t2.qmd`, `t3.qmd` | 2025 BBMS1021 tutorial bodies | `courses/2025/BBMS1021/tutorial/tutorial_*.qmd` |
| `tutorials/sbms7202/r-basic.qmd`, `ggplot.qmd` | SBMS7202 practice exercises | `courses/2026/SBMS7202/practice-question-*.qmd` |
| `revisions/bbms1021-exam.qmd` | BBMS1021 exam revision slides | `courses/2026/BBMS1021/revision.qmd` |
| `talks/ai-watermark.qmd` | AI watermarking talk | `courses/talks/AI-watermark/ai-watermark.qmd` |
