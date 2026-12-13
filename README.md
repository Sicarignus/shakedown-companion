# Shakedown

A League of Legends desktop draft analyzer and champion builds & runes companion built with **Tauri v2**, **SolidJS**, **TypeScript**, and **Bun**.

## Core Features

### 1. Out-of-Sample Calibrated Draft Engine & 5v5 Analysis
- **Validated Draft Score (50.0% Zero-Sum Baseline):** Single out-of-sample calibrated log-odds model validated on 51,000+ ranked Emerald+ matches (`T = 1.00`, Empirical-Bayes priors `180` / `500` / `1400`, calibrated component weights `0.85` base / `1.33` matchups / `1.13` synergy, gentle outlier shrinkage below `0.25%` pickrate, and blind-pick CVaR safety while direct lane opponents remain unpicked).
- **Tactical Draft Analysis:** Full **5v5 Lane Board** showing `Base · 5v5 MU · Duo` impact deltas with per-opponent matchup hover tooltips, damage distribution alerts, Draft Verdict summary, calibrated **Power Curve** (bucket-calibrated early/mid/late win-chance multipliers anchored on Draft Score), and Counter/Threat ban recommendations.
- **Streamlined Controls & Draft History:** Clean pickrate filter, hover toggles, favorites pinning, and **Draft History** tracking with automatic post-game Win/Loss reconciliation.

### 2. Automatic `30D` Stabilization (`< 1,000` Games Rule)
- Always active automatically so thin early-patch stats or flex roles stay reliable without manual toggling:
  - Draft winrates apply smooth sample-weighted 30-day Empirical-Bayes stabilization, and champion builds/runes/skill paths seamlessly fall back to 30-day snapshots whenever a champion-role has `< 1,000` current-patch games.
  - Affected champions and summaries show passive **`30D`**, **`30D DATA`**, and **`30D BLEND`** badges with exact sample tooltips.

### 3. Empirical Builds, Runes, Lv 1–11 Skills, Anomaly Highlights & Alt Max Orders
- **Pure Empirical Core Builds (No Synthetic Mashups):** Aggregated directly from Lolalytics `build-itemset` (`itemSet3..5`) preserving exact purchase order, excluding Mejai's Soulstealer and shop-exclusive duplicates:
  - **POPULAR:** Highest pickrate 3-Legendary path.
  - **HIGHEST WR:** Highest Bayesian-weighted winrate (`prior = 60`) with `>= 1%` pickrate or `>= 300` games and strictly higher raw WR than Popular.
  - **#3–#5:** Distinct relevant builds (including alternate 1st-item archetypes) sorted by games descending.
- **Lv 1–11 Skill Progression, Anomalies & Alternative Max Orders:**
  - Displays levels **1 through 11** cleanly (including Rank 1 & Rank 2 Ult spikes at Lv 6 and Lv 11) with automatic **Skill Anomaly** detection — highlighting early-point split pauses (e.g., `3× Q → W MAX`) with marked pivot levels and Lv 3 double-points (`2× Q @ LV3`).
  - Displays qualified **Alternative Skill-Max Orders** (`>= 5%` pickrate & `>= 100` games) alongside Winrate & Pickrate, highlighting paths with `>= +1.0%` higher WR than Primary.
- **Complete Loadout Guidance:** Interactive Rune Pages & Summoner Spell pairs (expanded in Champ Select, compact summary strip in-game), Starter sets (preserving stack counts like `2x Pot`), Boots, Support Quest upgrades, rich hover tooltips for items/runes/abilities, and dynamic **Situational (4th / 5th)** filtering in-game that hides already-owned items, Ornn upgrades, and mutually exclusive Legendaries.

### 4. Streamlined Navigation (`Draft`, `Draft Analysis`, `Builds`, `Draft History`) & Auto Lifecycle
- **Seamless Phase Auto-Switching & Late-Join Hydration (No Riot API Key Needed):**
  1. **Champ Select:** Switches to **Builds** once when your own champion locks in (and when all allies lock), defaulting to your pick and preserving manual teammate/lookup selections across phase transitions.
  2. **Loading Screen:** Opens **Draft Analysis** and syncs official Riot lane positions for flex picks automatically.
  3. **In-Game (Late-Join Ready):** Switches cleanly directly to **Builds** (even if Shakedown is launched mid-game) — powered solely by the key-free local League Client (LCU) and Riot Live Client Data API (`127.0.0.1:2999`) for live owned-item/recipe tracking.
- **Integrated Collapsible Match Brief:** Appears right at the top of **Builds** whenever drafted teams or a live match are active, showing the enemy damage profile (Physical / Magic / True), Draft Verdict delta, calibrated Power Curve, and high-contrast tactical callouts (Heavy AP/AD, Anti-Heal, Armor Stack, etc.).

- **Automatic In-App Updates:** Shakedown checks signed GitHub Releases silently on startup (and via **Settings → Updates → Check for Updates**) using Tauri's NSIS per-user updater (`%LOCALAPPDATA%`, no admin prompt required) with live download progress and 1-click **Update & Restart**.

## Monorepo Architecture

- `apps/frontend/src` — SolidJS + Tailwind CSS desktop/web UI (`Draft`, `Draft Analysis`, `Builds`, `Draft History`)
- `apps/frontend/src-tauri` — Tauri v2 Rust backend (League Client LCU sync & local Live Client Data poller)
- `packages/core/src` — Pure TypeScript draft engine, calibration/scoring, damage distribution, item-build resolution (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`), and pure skill-anomaly analyzer
- `apps/dataset/src` — Scheduled scraper pipeline generating `v5/current-patch.json`, `v5/30-days.json`, `v5/item-builds.json`, and `v5/static-game-data.json` (published every 6h to the `datasets` branch at `23 3,9,15,21 * * *` UTC)

## Development, Testing & Build Commands

Requires **Bun `1.3.6`** (`bun@1.3.6`) and Rust/MSVC toolchain for desktop builds.

```bash
# Install dependencies
bun install

# Start frontend dev server (http://localhost:3000)
bun dev

# Start Tauri desktop app in dev mode
bun tauri dev

# Typecheck & unit tests across packages
bun --cwd packages/core typecheck
bun --cwd packages/core test
bun --cwd apps/dataset typecheck
bun --cwd apps/dataset test
bun --cwd apps/frontend typecheck
bun --cwd apps/frontend lint
bun --cwd apps/frontend build

# Run dataset generator locally to an output directory
bun run --filter @draftgap/dataset start --out ./tmp-datasets

# Build signed Windows NSIS release automatically via GitHub Actions:
# 1. Bump version in package.json, apps/frontend/src-tauri/Cargo.toml, and tauri.conf.json
# 2. Push a matching semver tag:
git tag vX.Y.Z && git push origin vX.Y.Z
```

## Privacy & Attribution

- Live in-game match and item-purchase tracking uses only the local League Client (LCU) and Riot's local Live Client Data endpoint (`127.0.0.1:2999`) with zero external API keys required.
- Ranked Emerald+ statistics are sourced from [Lolalytics](https://lolalytics.com), enriched with Riot Data Dragon & CommunityDragon metadata, and built atop the open-source [DraftGap](https://github.com/vigovlugt/draftgap) foundation.
