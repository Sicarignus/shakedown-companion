# Shakedown

**Shakedown** is a customized standalone League of Legends draft analysis desktop application built on top of [DraftGap](https://github.com/vigovlugt/draftgap). It combines live League Client (LCU) Champion Select synchronization with statistical draft evaluation, persistent match tracking, and shareable PNG summaries.

## Key Features & Improvements

- **Statistical Draft Engine:** Tier-normalized Draft Score (`50.00` neutral baseline) combining Bayesian log-odds base strength, smooth pickrate & ban-rate weighting, lane-weighted matchups and synergies, CVaR blind-pick risk, and tunable Meta / Balanced / Pocket / Custom curve presets.
- **League Client (LCU) Integration:**
  - Ally-only hovered champion tracking (`Include hovered ally champions`) with visual `HOVER` indicators, open-role in-place scoring, and exact `(championKey, role)` suggestion matching (opponent hovers ignored).
  - Persistent conditional multi-role probabilities across teammates and bans that stay visible after Champion Select ends until the next Champion Select or a manual reset.
- **Local Draft History & Auto Win/Loss:**
  - Automatically saves completed locked 5v5 drafts when transitioning into `InProgress` (zero dodge spam) and attaches Riot `gameId` via LCU.
  - Resolves `WIN` / `LOSS` automatically via LCU End-of-Game stats and match-history reconciliation, supports manual theorycrafted draft saves & toggles, and loads saved drafts back into **Draft Analysis**.
- **Discord-Ready PNG Export:**
  - Renders `960x540` (2x DPI) dark-themed draft summary cards cleanly on HTML5 `<canvas>` with CORS-safe portrait loading, native Windows clipboard image copy (`Copy PNG`), and Windows Save As export (`Save PNG`).
- **Self-Hosted Dataset Updates with Fallback:**
  - Supports automated GitHub Actions dataset scraping onto a dedicated `datasets` orphan branch (`v5/`), with automatic fallback to `https://bucket.draftgap.com/datasets/v5`.
- **Standalone Desktop Binary:** Built with SolidJS + TypeScript + Tauri v2 as a portable `Shakedown.exe`.

## Development & Build

All workspace packages use `bun@1.3.6`:

```bash
# Run core unit tests
bun --cwd packages/core test

# Typecheck all packages
bun typecheck

# Start frontend dev server
bun --cwd apps/frontend dev

# Lint and build production web bundle
bun --cwd apps/frontend lint
bun --cwd apps/frontend build

# Build standalone portable Windows executable (Shakedown.exe)
bun --cwd apps/frontend tauri build --no-bundle
```

## Self-Hosted Dataset Automation

The workflow at `.github/workflows/update-datasets.yml` runs every 12 hours (`0 2,14 * * *` UTC) and supports manual runs via GitHub Actions (**Actions -> Update Datasets -> Run workflow**).

- It scrapes `current-patch.json` and `30-days.json` into local `v5/` output (`OUTPUT_DIR`), validates that both files contain valid metadata and at least `120` populated champions, and force-pushes a clean single-commit orphan snapshot to the `datasets` branch.
- The desktop/web app loads from `https://raw.githubusercontent.com/Sicarignus/shakedown-companion/datasets/v5` first and automatically falls back to `https://bucket.draftgap.com/datasets/v5` whenever the primary source is unavailable (for example, while the repository is private or before the first workflow run completes).

## Credits & Attribution

**Shakedown** is a derivative work built on top of **[DraftGap](https://github.com/vigovlugt/draftgap)** by **Vigo Vlugt**. All credit for the original application architecture, League Client integration foundation, and Lolalytics data pipeline goes to the DraftGap project. Licensed under the [MIT License](./LICENSE).
