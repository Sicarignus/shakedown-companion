# Shakedown

A League of Legends desktop draft analyzer, champion builds & runes companion, and live in-game enemy cooldown tracker built with **Tauri v2**, **SolidJS**, **TypeScript**, and **Bun**.

## Core Features

### 1. Live Draft Assistant & 5v5 Analysis
- **Calibrated Draft Score (50.0% Baseline):** Log-odds scoring combining champion base strength (tier-normalized with pickrate meta presence), 5v5 cross-lane matchups, allied duo synergies, and optional blind-pick risk.
- **Tactical Draft Analysis:** Full **5v5 Lane Board** showing `Base · 5v5 MU · Duo` impact deltas with per-opponent matchup hover tooltips, damage distribution alerts, Draft Verdict summary, early/mid/late Power Curve, and Counter/Threat ban recommendations.
- **Meta Focus Controls:** Preset profiles (**Meta**, **Balanced**, **Pocket**) plus interactive **Custom** curve sliders, alongside **Draft History** tracking with automatic post-game Win/Loss reconciliation.

### 2. Transparent `30D Stabilize` (`< 1,000` Games Rule)
- Single header pill (**30D Stabilize**) controls both draft stat stabilization and build fallbacks:
  - **ON:** Applies sample-weighted 30-day stabilization to draft winrates and automatically uses 30-day build/rune snapshots whenever a champion-role has `< 1,000` current-patch games (clearly marked with `30D`, `30D DATA`, and `30D BLEND` badges).
  - **OFF:** Uses strictly current-patch stats and displays a non-intrusive amber low-sample banner with a 1-click enable button whenever any drafted pick drops below `1,000` current-patch games.

### 3. Empirical Builds, Runes, Lv 1–6 Skills & Support Upgrades
- **Pure Empirical Core Builds (No Synthetic Mashups):** Aggregated directly from Lolalytics `build-itemset` (`itemSet3..5`) preserving exact purchase order, excluding Mejai's Soulstealer and shop-exclusive duplicates:
  - **POPULAR:** Highest pickrate 3-Legendary path.
  - **HIGHEST WR:** Highest Bayesian-weighted winrate (`prior = 60`) with `>= 1%` pickrate floor and strictly higher raw WR than Popular.
  - **#3–#5:** Distinct relevant builds (including alternate 1st-item archetypes) sorted by games descending.
- **Complete Loadout Guidance:** Interactive Rune Pages & Summoner Spell pairs (expanded by default in Champ Select, compact summary strip in-game), Starter sets (preserving stack counts like `2x Pot`), Boots, Support Quest upgrades, Lv 1–6 early skill opening, and dynamic **Situational (4th / 5th)** filtering in-game that hides already-owned items, Ornn upgrades, and mutually exclusive Legendaries.

### 4. Automatic Match Lifecycle & Full-Width `Ingame` Dashboard
- **Seamless Phase Auto-Switching & Late-Join Hydration:**
  1. **Champ Select:** Switches to **Builds** once when your own champion locks in, defaulting to your pick and preserving manual teammate/lookup selections across phase transitions.
  2. **Loading Screen:** Opens **Draft Analysis** and syncs official Riot lane positions for flex picks automatically.
  3. **In-Game (Late-Join Ready):** Switches to the full-width **Ingame** view—even if Shakedown is launched mid-game—hydrating all 10 champions so **Draft Analysis** remains one click away.
- **Enemy Cooldowns (`Full` & `R-Only` Modes):** Live Q/W/E/R cooldowns for all 5 enemies accounting for Ability Haste, Basic Ability Haste (e.g., Spear of Shojin), Ultimate Haste (Malignance / Experimental Hexplate), Hextech Drakes (`+5` AH each), role-aware rank inference (`-`/`+` manual overrides), and an **R-Only** header toggle for compact ultimate-only tracking.
- **Optional Riot Spectator API Runes:** Enter a Riot API key in **Settings -> Live Runes (Riot API)** (with built-in region auto-detection & `Test Key` button) to include live enemy `Transcendence`, `Ability Haste Shard`, `Legend: Haste`, and `Ultimate Hunter` stacks (`Runes: Active`). Without a key, cooldowns continue scaling seamlessly via items & drakes (`Items + Drakes`).
- **Prominent Match Brief:** At-a-glance enemy damage profile breakdown (Physical / Magic / True), Draft Verdict delta, and high-contrast tactical callouts (Heavy AP/AD, Anti-Heal, Armor Stack, etc.).

## Monorepo Architecture

- `apps/frontend/src` — SolidJS + Tailwind CSS desktop/web UI (Draft, Draft Analysis, Builds, History, Ingame Dashboard)
- `apps/frontend/src-tauri` — Tauri v2 Rust backend (League Client LCU sync, Live Client Data poller, optional Riot `spectator-v5` client)
- `packages/core/src` — Pure TypeScript draft engine, calibration/scoring, cooldown engine, damage distribution, and item-build resolution (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`)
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

# Build standalone portable desktop executable
bun --cwd apps/frontend tauri build --no-bundle
```

## Privacy & Attribution

- Riot API keys entered in Settings are used solely to query `spectator-v5` active-game rune perks and test key validity (`champion-rotations`) and are never persisted into source files.
- Ranked Emerald+ statistics are sourced from [Lolalytics](https://lolalytics.com), enriched with Riot Data Dragon & CommunityDragon metadata, and built atop the open-source [DraftGap](https://github.com/vigovlugt/draftgap) foundation.
