# 8. UI/UX, Design System & Interaction Logic

## 8.1 Design Tokens & Obsidian Dark System
- **Philosophy:** "Obsidian Calm & Instant Signal" (Mac/Linear); max **1 border level** ("no box in a box"); clear type hierarchy (`Inter` + `tabular-nums`, large primary WR right, subtle secondary stats below).
- **Obsidian surfaces:** Canvas `#090A0E`; Surface/Panels `#101218`; Elevated Cards/Buttons `#171A23`; Active/Hover `#1F2430`; Hairlines `white/[0.06]` (default) / `white/[0.11]` (emphasis).
- **Color tokens (Tailwind v4):**
  - Positive / synergy $\ge +1.5\text{ pp}$ / Connected / Equipped: `emerald-400` / `emerald-500`
  - Negative / anti-synergy $\le -1.5\text{ pp}$ / `Integration disabled`: `rose-400`, `bg-rose-500/10 border-rose-500/30`
  - Neutral/secondary: `zinc-400` / `zinc-500`
  - Active focus ring (manual slot): `border-violet-400/50`
  - Unowned (ARAM bench bar): `grayscale opacity-45` + lock icon + tooltip `Not owned`
  - Neutral role pills (`Pick.tsx`, `RoleProbabilitySelector`; Ally & Opponent identical): active/locked `bg-white/[0.08] border-white/[0.16] text-zinc-100 hover:bg-white/[0.12]`; secondary flex `bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]`
  - Typography (`index.css`): `--font-brand: "Oswald", sans-serif` **only** for `SHAKEDOWN` header wordmark; all else `Inter, "Segoe UI Variable", system-ui, sans-serif`, sentence/title case, `tabular-nums` for numbers.
- **`@theme` aliases (`apps/frontend/src/index.css:5-29, 75-82`):** `--color-canvas: #090a0e`, `--color-surface: #101218`, `--color-elevated: #171a23`, `--color-active: #1f2430`, `--color-ally: #3b82f6`, `--color-opponent: #ef4444`, `--color-winrate-shiggo: #f87171`, `--color-winrate-meh: #fda4af`, `--color-winrate-okay: #e5e7eb`, `--color-winrate-good: #10b981`, `--color-winrate-great` / `volxd: #34d399`, `--font-brand: "Oswald", sans-serif`, `--font-sans`/`header`/`body: Inter, "Segoe UI Variable", system-ui, sans-serif`.
- **`Dialog.tsx` (`apps/frontend/src/components/common/Dialog.tsx:27, 46`):** Overlay `bg-black/65 backdrop-blur-sm`; content `rounded-2xl bg-[#14171E] border border-white/[0.11]`. Perf: `backdrop-blur-sm` only on open dialog overlays, never persistent in main window.
- **Breakpoints & collapse (`useMedia.ts:6-7`, `App.tsx:883-907`, `TeamSidebar.tsx:38-51`, `MobileTeamStrip.tsx:183, 287, 345-361`):** `isMobileLayout = "(max-width: 1179px)"` (`< 1180px`, auto-switches `1080×1920` portrait); `isPhoneLayout = "(max-width: 767px)"`. `History` hides `TeamSidebar` & `MobileTeamStrip` (`!isHistoryTab()`). In-game `Builds` collapses both (`shouldCollapseTeams = isBuildsTab() && isInGame() && !showTeamsInGame()`): `TeamSidebar` via `transition-[width,opacity,transform] duration-300 ease-out` (`w-0 opacity-0 pointer-events-none -translate-x-4 / translate-x-4` ↔ `w-[184px] min-[1440px]:w-[214px] opacity-100 translate-x-0`); `MobileTeamStrip` via `transition-[max-height,opacity] duration-300 ease-out` (`max-h-0 opacity-0` ↔ `max-h-44 opacity-100`), side-by-side from `min-[900px]:flex-row` (2 rows below), `w-8 h-8` pick slots, bans `hidden sm:flex` (`w-5 h-5`).

## 8.2 Layout Specifications
- **SR `Draft` & `TeamSidebar`:**
  - Centered `max-w-[1060px] mx-auto w-full` wrapper for toolbar + table (fixed scan distance windowed→4K).
  - `TeamSidebar`: `w-[184px] min-[1440px]:w-[214px]`; `BanRow` attached directly under Pick 5 (`mt-2.5 pt-2.5 border-t border-white/[0.06]`), not window bottom.
  - Cards (`Pick.tsx`, `min-h-[86px]`): **WR-only** (`% WR` + optional `30D` badge; per-champ Draft Score removed, full breakdown only in hover `ScoreBreakdownTooltip`). Opponent unlocked auto-pills: `flex-nowrap`, max top-2 (`>= 10%`) w/ `<RoleIcon>` popover trigger on right (`chevronUpDown`/`↕` removed `2026-12-29`); Ally & locked Opponent use single `[ Role 🔒 ]` `DropdownMenuTrigger` badge. `RoleProbabilitySelector` (`placement="bottom-end"` right): independent dataset shares (`—`/`<1%`/rounded `%`) + `Reset to Auto Role`. Click-to-unlock: inline `visibleOpponentAutoPills` hide on lock; toggle `isLockedHere() ? undefined : role` lives inside `RoleProbabilitySelector` (`Pick.tsx:137-143`) beside `Reset to Auto Role`. `MobileTeamStrip.tsx` uses `bottom-end` for Opponent + neutral `bg-zinc-200` flex dot.
  - `FilterMenu.tsx`: `w-[260px] bg-[#171A23] border-white/[0.11] rounded-xl shadow-2xl p-3.5 z-50` (`bottom-end`, default `minPickratePct = 0.5`); no `Draft Edge`, no `Include Hovers` toggle (always `true`), no `Open Analysis` in slot menu.
  - Inline breakdown (`ChampionDetailBreakdown.tsx`, `ChampionScalingSparkline.tsx`, `DraftRowBreakdown.tsx`, `BanTable.tsx`, `ChampionDraftAnalysisDialog.tsx`): flat 4-zone Obsidian panel (max 1 border level, no nested card boxes) across SR Pick, Ban & Analysis modal (`max-w-[760px]`): Zone 1 KPI header left→right matching collapsed table (`Base WR` + `30D`, `Pickrate`, `Ban Rate` -> `Draft Score` w/ subtle `Base X%` when mastery active, or `Score Δ`/`Ban Value` in Ban); Zone 2 tight 4-col hairline grid (`Base`, `Matchups`, `Synergy`, `Blind Pick`, `> +0.05` emerald / `< -0.05` rose); Zone 3 raw unshrunk SVG `ChampionScalingSparkline` (`<20m`–`35m+`, no phase strings, `30D` fallback `< 1000` role / `< 50` bucket games; paired side-by-side w/ Mastery incl. inline Mute/Restore on Ally Pick only, full width otherwise); Zone 4 fixed Ally-Left / Opponent-Right 2-col matchups & synergies (`Lane`/`Hover`/`Low sample` pills, `DivergingDeltaBar` for `|delta| > 0.02`).
  - SR table alignment (`DraftTable.tsx`, `BanTable.tsx`): `InfoTooltip` and sort arrows sit left of right-aligned numeric header labels so label text ends flush-right with `tabular-nums` cell values; `DraftTable` cols `104px`/`100px`/`172px` (`min-w-[650px]`, `showAdvancedWinrates` removed), `BanTable` `min-w-[536px]` (`88px`/`84px`/`96px`, Title Case `Ban Value`).
  - **Granular `30D` badges (`stabilize.ts`, `Stabilized30DBadge.tsx`, `DraftTable.tsx:743`, `Pick.tsx:722`):** `getLowPatchSampleStabilizeInfo` renders amber `30D` badge only when `blend30DaysBase === true && currGames < 1000 && fullGames > 0` (`"Low current-patch sample (X games < 1,000) — stabilized with 30D data (Y games)"` or `"0 games on current patch (< 1,000) — using 30D data (Y games)"`).
- **SR `Analysis` (4-Block Layout, `LaneBoardTable.tsx`, `KeyInsightsRow.tsx`):**
  - Container `max-w-[1200px] mx-auto w-full px-5 py-5 space-y-5`: (1) `VerdictBanner` (`8px` split bar w/ `50%` notch, clamped `[20%, 80%]`; `Even` pill within `±0.2%`; flat `divide-x` factors `Base Strength`, `5v5 Matchups`, `Team Synergy`, `Blind Risk` only when `|blindDelta| >= 0.05`; `30D Blend` pill; amber dmg warning only when `damageAlert.isSkewed` [`>= 65%`]; ghost buttons `Update Saved` [loaded history entry], `Save Draft`, `CopyPngButton`, `SavePngButton`); (2) `KeyInsightsRow` (2-col `grid-cols-1 md:grid-cols-2`: `Top Matchup Edge` [`Best Edge`/`Biggest Threat`] + `Synergy Spotlight` [`Top/Weakest Ally/Enemy Duo`]); (3) `PowerCurveCard` (`PowerCurveCard.tsx:104`: `h-[224px]`, fallback `h-[180px]`; header appends `· Peak …`/`· Best …` when `breakpoints.length === 0`) + `LaneBoardTable`; (4) `FullMatrixAccordion` (collapsed default, filter `"all" | "lane" | "cross"`, sort `|delta|` desc, `LOW_SAMPLE_GAMES = 1000`, `DivergingMatchupBar`/`DivergingSynergyBar` for `|delta| > 0.02`).
  - Net-impact pill & `Base · MU · Duo` sub-metrics (`v1.3.0`+): uniform `Emerald` (`> +0.05`) / `Soft Rose` (`< -0.05`) / neutral (`zinc-300`) on both teams; center `Lane 1v1` uses `Blue` (left = Ally edge) / `Red` (right = Enemy edge), currently Unicode `◀`/`▶` (`BUG-034`).
  - `KeyInsightsRow.tsx`: dynamic `Weakest Ally Duo` / `Weakest Enemy Duo` on negative synergy delta.
- **SR `Builds` (Pre-Game vs In-Game Reflow):**
  - Desktop top bar single-line (`px-2.5 py-1.5 flex-wrap lg:flex-nowrap items-center justify-between gap-2`): compact ally chips (`h-7 px-2 py-1`, `w-5 h-5`, `truncate`), role, games (`hidden xl:inline` on `games`), `30D Data`, `CopyPngButton`/`SavePngButton`, search (`w-28 sm:w-36 xl:w-44`), `Show Teams` (no separate champ header row).
  - Pre-game (`runesExpanded === true`, `max-w-[1260px]`): `xl:col-span-5` left (`Runes & Spells` + `Skill Order`), `xl:col-span-7` right (`Starter/Boots/Support` + `Core Build Paths` + `Situational`).
  - In-game (`runesExpanded === false`, `max-w-[1360px]`, `py-3 space-y-3`): balanced `5 / 7` grid (`lg:col-span-5 space-y-3` left: compact 1-line `Runes & Spells` chip `py-2.5 px-3.5` w/o `h-full`, `Equipped`/`Recommended` badge $\to$ `Skill Order` incl. `Lv 1–11`, anomaly badges `{n}× {cand} → {firstMax} Max` / `2× {slot} @ LV3` & clickable alt max-order buttons $\to$ `Starter & Boots` in `sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-3` + optional `Support Upgrade`; `lg:col-span-7 space-y-3` right: `Core Build Paths` w/ `HIGHEST_WR_BADGE_TOOLTIP` & `py-2` rows $\to$ `Situational (4th / 5th)` as `grid-cols-2 sm:grid-cols-3 gap-2` horizontal tiles w/ `32×32` icons). `< 1024px` portrait collapses to `grid-cols-1`.
  - **`MatchBriefCard.tsx` (`:44, :467`) & Standalone Picker (`BuildsView.tsx:735-1070`):** `Draft Verdict` pill displays only `Draft Verdict {X.X}%` (edge/bonus suffix omitted; `VerdictBanner.tsx` unchanged). Chart height `h-[62px]`→**`h-[78px]`** for `<20m–35m+` X-axis labels & `~XXm` breakpoint tags (+ compact breakpoint badge beside `Early → Late`; written-out `E/M/L` phase numbers removed, kept solely in `PowerCurveCard.tsx`); collapse key `MATCH_BRIEF_COLLAPSED_STORAGE_KEY = "shakedown-match-brief-collapsed"`. Stage-10 `ChampSelectBuildsView.tsx` (`max-h-[calc(100vh-290px)] overflow-y-auto`, `"Search any champion..."`) replaced by `BuildsView.tsx` w/o `max-h` container (`grid-cols-[repeat(auto-fill,minmax(82px,1fr))]` page scroll, 24-champ cap removed, placeholder `"Search champion…"`, count pill, clear `×`, mount autofocus, `← All (N)` button).
  - **`showFavouritesAtTop` & `allAlliesLocked`:** `UserContext.tsx:26, 106-109` defaults `showFavouritesAtTop: true`, preserving explicit saved `false` (`typeof ... === "boolean"`). `allAlliesLocked` (`LolClientContext.tsx:689-711`, `App.tsx:252-317`) checks `checkedAllyTeam.length > 0 && hasAllAllyPickActionsCompleted && checkedAllyTeam.every(...)` (Arena allows Bravery on completed action; SR requires `champId > 0`); when `ownLocked && everyAllyLocked` on first trigger, `App.tsx` sets both `autoSwitchedBuildsSeq` and `autoSwitchedAllAlliesBuildsSeq` together (prevents double fire).
- **First-Run Modal (`WelcomeDialog.tsx`):** `max-w-[520px] rounded-xl bg-[#14171E] border-white/[0.08] p-6`; `v1.5.2` `shakedown-logo.png` (`w-9 h-9`) beside `Welcome to Shakedown`; 4 items (`Zero Setup, Auto-Sync`, `Automatic Match Flow`, `Real Win Probabilities`, `Automatic 30D Safety Net`); persisted via `shakedown_welcome_seen_v1`; reopen via `Open Quick Guide` in `FAQDialog.tsx`.
- **SR `Draft History` & `ARAM History` (`DraftHistoryView.tsx`, rework `v1.5.4`):**
  - Header: title, subtitle (`X saved drafts` + optional `Y pending`; no `X / 100` cap shown), 3 KPI pills (**Overall**, **Favored ≥50%** blue, **Underdog <50%** red — bold `%` + `W–L`, no `Expected WR` / `Ø Draft Score`; ARAM shows `Overall` only), `Clear All`.
  - SR `HistoryLaneCell`: `3px` left result bar (`emerald`/`rose`/`amber`/`zinc-600`), 5-col grid (`TOP → JGL → MID → BOT → SUP`), compact breakdown (`Base · MU · Duo`, optional `Blind` when `|delta| >= 0.05`), **no** duplicate `<RoleIcon>`s inside 10 `HistoryLaneCell` boxes; local champ uses sky-blue highlight (`border-sky-400/45 bg-[#121B2B]`) + `You` pill (matches `AramTeamChipRow`).
  - Lane picker overlay: `<Portal>`, `position: fixed; z-index: 50` (no clip/scroll), flips up if tight below.
  - Pagination: **`HISTORY_PAGE_SIZE = 20`** + `Show more (X of Y)`.
- **Arena `Draft` (`ArenaDraftView.tsx`):**
  - Left: `ArenaTrioSidebar` (3 slots + `Bans (N)` multi-row grid). Right/center: full-width Obsidian table using shared responsive CSS-grid templates (`ARENA_GRID_NO_SYN`/`ARENA_GRID_WITH_SYN`) with sticky header inside the scroll container, Title Case headers (`#`, `Champion`, `Syn Δ`, `Top-3 WR`, `1st %`, `Avg`, `Pickrate`, `Build`), and `Pickrate` only (no `BR` displayed).
  - `SORT_TOOLTIPS`: `Best Pick` (*"Overall trio recommendation — combines the champion's base Top-3 win rate with its synergy bonus alongside your teammates."*), `Synergy` (*"Pure duo/trio synergy bonus (+Δ) with your teammates, regardless of the champion's standalone win rate."*), `Top-3 WR` (*"Standalone Top-3 finish rate (1st–3rd out of 6 teams) across all Arena matches, ignoring teammate synergy."*).
  - Auto-transitions (`createEffect(on(hasSynergyContext, ...))`): `0 → 1+` mates → `"best"`, `1 → 2` preserves manual, `1+ → 0` → `"winrate"`. Search shortcuts: `Ctrl+F`, `Ctrl+K`, `/` (outside `INPUT`/`TEXTAREA`/`isContentEditable`). Row click: manual fills `activeManualSlot()` & advances to next empty (`0 → 1 → 2`); Champ Select opens `Builds`. WR classes (`getWrClass`/`getArenaWrClass`): `>= 0.58` `text-emerald-400`, `>= 0.53` `text-blue-400`, `< 0.48` `text-rose-400`, else `text-zinc-200`. Hover tooltip shows `Est. Trio Top-3 WR` only when `mates.length >= 2 && hasPairs`.
- **Arena `Builds` (2-col desktop `lg:`, `ArenaBuildsView.tsx`):**
  - Defaults: `ARENA_DEFAULT_VISIBLE_AUGMENTS = 10`, `ARENA_DEFAULT_VISIBLE_PRISMATICS = 8` (expand via toggle/search).
  - Left: `Augments` (filter `All | Prismatic | Gold | Silver`, sort `WR | PR`, flat `divide-y` rows w/ rarity dot, `PR / games` + `WR`) $\to$ `Skill Order` (`Skill Max` + `Lv 1–11`).
  - Right: compact `Boots` (`py-2` header, `py-1.5` rows, `28×28` icons) $\to$ `Prismatic Items` (flat rows) $\to$ `Core Build Paths` (flat rows, `Popular · Best WR`/`Popular`/`Best WR`/`#N`) $\to$ **borderless** `Situational Items` 3×3 mini-card grid (9 slots).
- **Auto-Updater UI (`UpdateBanner.tsx`, `SettingsDialog.tsx`):**
  - `UpdateBanner.tsx`: `h-8` bar above header (desktop only): version, `Notes` toggle + hover tooltip, `Update & Restart`, `Downloading X%`/`Installing...` progress bar, `Retry` error (`bg-rose-500/10`), `×` dismiss.
  - `SettingsDialog.tsx`: desktop `Updates` section w/ `Current version: v{appVersion()}`, live status (`Checking…`, `Up to date`, `Update v... available`, progress, error), `Update & Restart`/`Retry Update`, `Check for Updates`.
- **PNG Exports (2× HiDPI, native Canvas 2D):**
  - `draftCardCanvas.ts:780, 985` (`Analysis` & `History`, `960×676` @ 2×): Obsidian, verdict split bar, 5v5 lane board (`+` emerald / `-` soft rose on both sides), real power curve (`const curveH = 146;`, `curveY = 510`, 5 buckets `<20m`–`35m+` via `SCALING_BUCKET_SHORT_LABELS`, `analyzeScalingCurve`, monotone spline, dashed `50%` line, symmetric Y-scale, ally-blue/opponent-red clipping gradients, 50% breakpoint markers w/ `~XXm` pills; written-out `Early / Mid / Late` phase numbers omitted).
  - `buildCardCanvas.ts` (`SR`/`ARAM` Builds, `940×500` @ 2×): champ header, selected/equipped rune page, summoner spells, skill max + Lv 1–11 strip, starter/boots/support, top core paths, situational strip.
  - `arenaBuildCardCanvas.ts` (`Arena` Builds, `CARD_WIDTH = 940`, `CARD_HEIGHT = 496` @ `2×` HiDPI): left (`x=24, w=376`): top `6` Augments (`y=76, h=266`, Bayesian WR), Skill Order (`y=352, h=124`, Lv 1–11 + pivot highlight); right (`x=412, w=504`): Boots (`y=76, h=68`, ≤`4`), top Prismatics (`y=152, h=132`, ≤`6` in `3×2` grid, WR), Core Build Paths (`y=292, h=184`, top `3`). **Situational items intentionally omitted from PNG export.**
- **SR Settings & Power Curve (Stage 11 + 12):**
  - `SettingsDialog.tsx`: omits `CurveTuner.tsx`, meta presets, Riot API key (removed Stage 12 `8310617`), and `Show advanced draft scores` (`showAdvancedWinrates` deleted on load); places `Place unowned champion suggestions at` (`Bottom` \| `In place`, legacy `"hidden"` → `"bottom"`, desktop-only) directly below `Favorites Behavior` (`showFavouritesAtTop: false` default in `v6`, `minPickratePct` default `0.5`, valid `{0, 0.5, 1, 2}`).
  - `ScalingChart.tsx` / `PowerCurveCard.tsx`: hover tooltip shows `Ally {val}%` (no redundant `(±Δ%)` delta from 50%); dynamic `yBounds()` (`step = Math.ceil((maxDeviation + 1.5) / 2) * 2`, clamped **`[25, 75]`** matching `MIN_/MAX_ANCHORED_WINRATE_PCT`) + Chart.js `layout.padding` for stronger calibrated $\gamma_t$ swings w/o clipping.
  - **30D stabilization:** no banner (`LowSampleStabilizeBanner.tsx` removed), no header toggle; passive badges only (`30D Blend`, `30D BLEND`, `30D DATA`).

## 8.3 Complete UI State Matrix
- **Header status (`LolClientStatusBadge.tsx` + `utils/clientStatus.ts`):** **4** desktop states (`Connected` emerald, `Champ Select` emerald, `Not connected` neutral w/ tooltip error suffix truncated to `120` chars, `Integration disabled` `bg-rose-500/10 border-rose-500/30 text-rose-400`), `aria-pressed={status().isDisabled}`, plus static browser fallback **`Web Mode`**.

| State | Header Status | Active Tab | Sidebar | Main Area |
|---|---|---|---|---|
| **Live Champ Select (Picking/Hovering)** | `Connected` (green) | `Draft` (Auto) | True `cellId` order (0/1/2), `YOU`, `Hovering`/`Locked`/Bravery, ≤18 bans | Full-width table, mate champs & bans filtered, `Best Pick \| Synergy \| Top-3 WR` |
| **Live Champ Select (Own Bravery Lock)** | `Connected` (green) | `Draft` / `Builds` | `Bravery` (`?` icon, Locked) | `Builds`: calm placeholder card until loading reveal |
| **SR Loading (`gameTime <= 0.1` / Live API offline)** | `Connected` (green) | `Analysis` (Auto, `1×`/match) | Visible (Riot positions synced) | Verdict Banner, 5v5 Lane Board, Power Curve, Full Matrix (no override of manual tab clicks) |
| **In-Game (`gameTime > 0.1` / `GameStart`)** | `Connected` (green) | `Builds` (Auto, `1×`/match; Classic ARAM: `ARAM`) | Collapsed (trio/ally header bar, `Show Teams` toggle) | Full-width 2-col build (`5 / 7` SR w/ `Equipped` runes/spells; 2-col Arena) + smart-situational filter + green built checks |
| **Manual (Client connected, menu/lobby)** | `Connected` (green) | Free choice | Neutral `Pick 1 / Pick 2 / Pick 3` slots (no reset!) | Full theorycraft draft, synergy vs `index !== activeSlotIndex` |
| **Manual (Client closed)** | `Not connected` | Free choice | Neutral `Pick 1–3` slots | Full theorycraft draft, unowned filter offline no-op |
| **Integration disabled** | `Integration disabled` (red) | Free choice (mode switch unlocked) | Neutral `Pick 1–3` slots | Full theorycraft draft, no LCU interference |

---

# 9. Testing, Quality Assurance & Known Limits

## 9.1 Verified Test Suite (as of `v1.6.2` + `stage-11` on `main` + `tools/validation/` in `stash@{0}`)
- **Core unit (`bun --cwd packages/core test`, latest verified post-`ADR-076`):** **93 passed, 0 failed** (703 `expect()` calls, 10 files, `102 ms`): Stage-11 constants, Option-A (`0.6%` PR / `53%` WR stays `> 50.0`, `< 0.2%` PR softly damped), zero-sum symmetry, breakdown additivity, calibrated $\gamma_t$ swings, `bans.test.ts` open-role, hover-aware & flex-weighted ban breakdowns, plus `flex-weighting.test.ts` (10 tests: `selectWeightedTeamComps` normalization/`0.05` floor/`maxComps=6`/top-1 fail-safe/`requireFreeRole` before capping, `combineWeightedTeamCompPairs` `1×1` fast path & symmetric rank-6 tie-break, `analyzeWeightedDraft` `1×1` bit-identical/zero-sum/`totalRating` identity/target-secant `< 1e-12`, flex `getSuggestions` `60/40` & `BUG-074`/`BUG-075` guards). *(Prev: `82 passed`, 646 assertions, 9 files; hist: `70 passed`, 587 assertions post-Mastery Comfort.)*
- **Frontend unit (`Set-Location apps/frontend; bun test`, latest verified post-Rune-Import):** **105 passed, 0 failed** (794 `expect()` calls, 21 files, `661 ms`, incl. `runeImport.test.ts` 5 tests: 9-perk ordering, name formatting w/ and w/o keystone, slicing, invalid/incomplete rejection, `runeMeta` → `runeTrees` keystone fallback); `apps/frontend` `typecheck`, `eslint .`, `vite build` (`725` modules, `16.19s`) all exit 0. *(Prev: `100 passed`, 779 `expect()`, 20 files post-`ADR-076`; live `bun -e` probe `16.24.1` / `30D`, 20 warm trials: single-comp `0.99 ms`, 1-flex `[Sion]` 3 comps `8.16 ms` median, 3-flex `[Sion, Poppy, Gragas]` 6 comps `15.10 ms` median, all `< 25 ms`, locked `TOP`/`JGL` bit-diff `0`, symmetry sum `100` / `1`.)*
- **Validation (`cd tools/validation && bun test`, `exp/draft-validation` + `stash@{0}`):** **32 passed, 0 failed** (1,908 `expect()` calls, 5 files):
  - `tests/parity.test.ts`: `ShadowEvaluator` vs real `analyzeDraft` (`< 1e-12` for `meta`/`balanced`/`pocket` × `blend30DaysBase={false,true}` + partial-draft `blindPick` + 50,000 matches in `~40–53 ms` `< 150 ms`).
  - `tests/filters.test.ts`: patch/timestamp guards, `queueId === 420`, remake/short-duration, role bijection, `PerHostRateLimiter` (`429` + `250 ms`, `503` backoff, `401` fast-fail).
  - `tests/metrics.test.ts`: Log-Loss, Brier, BSS, ROC-AUC (incl. ties), ECE, Wilson CI, 60/20/20 split disjointness, `HoldoutGuardError`, paired-bootstrap reproducibility.
  - `tests/pipeline-e2e.test.ts`: 1,000-match E2E (`snapshot → tamper check → SQLite → audit → evaluate → calibrate --unlock-holdout`), League-V4 + Summoner-V4 fallback, non-destructive migration, 1-hop `depth=1` no recursion, Platinum-drift guard (`EMERALD IV = 0`), `maxPerHopSeed`.
  - `tests/bonus-analysis.test.ts`: hard holdout guard (default blocked + `HoldoutGuardError` when `unlockHoldout: true` on sealed split), `k=50` EB scaling formula, modules A–D incl. `SIGNAL` detection & Shapley sum `< 1e-12`, DDragon disk cache reuse, bit-identical train fits under `--unlock-holdout`.
- **Bun unit (`bun test apps/dataset/src apps/frontend/src`):** **143 passed, 0 failed** (1,083 assertions, 24 files), incl. `loadingRoleSync.test.ts` (3 tests: active-match Champ Select block, Last-Pick Top → lane order + 4/3-player partial payload loss protection, duplicate/empty Bot/Sup 1-to-1 bijection & atomic swap), `lcuSyncGuards.test.ts` (3 tests: ban equality, idle `timer`/`counter`/`selectedSkinId` poll equality, hover/pick/ban/swap/name/role diffs), `lcuPickOrder.test.ts` (5 tests: Blue/Red `session.actions` pick order, Pick 1↔4 swap + mastery re-binding, local-focus follow w/o hijacking opponent/other ally/ban, `HIDDEN`/zero-`puuid` anonymity fallback, ascending `cellId` fallback), `masteryComfort.test.ts` (10 tests: 3 difficulty Hill S-curve midpoints/crossover, `7d->180d` rust decay, Malzahar/Sion/Taric/Darius/Nami/Zed/Azir references across all SR roles, `enabled: false`, mute, `status` union + sub-threshold metadata preservation + `formatDifficultyTierLabel`, `normalizeValidLcuPuuid`, `resolveActiveDraftMasterySource`, `areLiveAllySlotIdentitiesEqual`) & `static-game-data.test.ts` (CDragon `tacticalInfo.difficulty` extraction):
  - `apps/dataset/src/item-builds.test.ts`: `ep=build-itemset` aggregation, Mejai's `3041` exclusion, Bayesian prior `60`, `(≥1% PR || ≥300g)` (Kai'Sa-555g), `ALT_STYLE` floor & cap `3` same-1st-item, `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`.
  - `apps/dataset/src/static-game-data.test.ts`: spell cooldowns, charge recharges, item haste, `itemMeta`/`runeMeta`/`abilityMeta`.
  - `apps/dataset/src/arena.test.ts`: boot/anvil filter, 4-tier augment cascade (`desc` $\to$ `tooltip`, name fallback `1205→205`, stringtable `Titan's Resolve`).
  - `apps/frontend/src/utils/arena.test.ts`: 18-player dump (`localCell: 15, 16, 17`), 18 bans incl. `-1`, hover/lock/Bravery, reactive mate exclusion + clear/swap, per-mate synergy & shrinkage, `extractArenaTeammateKeysForSlot` (slots 0/1/2).
  - `apps/frontend/src/utils/situationalFilter.test.ts`: all 4 filter cases, Ornn `baseItemId`, Arena `22xxxx` normalization, `limit: 9` backfill.
  - `apps/frontend/src/utils/coreBuildSort.test.ts`: natural PR sort & `Best WR` badge.
  - `apps/frontend/src/utils/unowned.test.ts`: `bottom` / `in-place` + offline no-op.
  - `apps/frontend/src/utils/aramSync.test.ts`: `shouldClearDraftOnIdlePoll` regression test.
  - `apps/frontend/src/utils/auxDatasetFetch.test.ts`: jsDelivr mirror fallback & retry backoff.
  - `apps/frontend/src/utils/matchPhase.test.ts` (4 tests): `ChampSelect → InProgress` w/ offline live API = `loading`; `gameTime <= 0.1` w/o `GameStart` = `loading`; `gameTime > 0.1` / `GameStart` = `in_game`; post-game = `not_in_game`.
  - `apps/frontend/src/utils/liveBuildMatch.test.ts` (3 tests): order-independent secondary perk match, off-meta `-1` + `buildSyntheticEquippedRunePage`, D/F swap invariance for summoner spells.
  - `apps/frontend/src/utils/liveBuildReactivity.test.ts` (2 tests): delayed rune hydration (`null → partial → full`), `gameTime`/`CS` tick stability, spell & item-upgrade detection on unchanged champ.
- **Rust unit (`cargo test`):** **38 `#[test]` fns** (`game_mode.rs`: 15, `live_client.rs`: 10, `runes.rs`: 8, `mastery.rs`: 5) — **verified locally on `shakedown v1.7.3`: `cargo check` 0 warnings, `38 passed, 0 failed, 0 ignored`** *(hist: `30 passed` on `v1.7.2` pre-`runes.rs`; `25 passed` pre-`mastery.rs`; `23 passed` before Arena reveal/order tests; `v1.5.0` pre-Arena `14 → 15 → 16 passed`)*. Covers `rawDisplayName`→spell-ID mapping incl. DE fallback, Unleashed Teleport & jungle-pet Smite, defensive `allgamedata` deserialization, `preserves_bravery_teammates_through_champ_select_and_gameflow_reveal`, `preserves_ascending_cell_id_order_for_local_player_positions_0_1_and_2`, `bridges_champ_select_puuids_into_gameflow_without_subteam_id_in_queue_1750`, 18-player Queue-1750 extraction, defensive mastery JSON/PUUID/query-encoding tests, and `runes.rs` validation/name-sanitization/deterministic `select_page_to_replace`/defensive page+inventory parsing.
- **Historical `v1.5.0` live smoke test & dead-code audit (Classic ARAM, DDragon `16.24.1`):**
  - **Dataset tests (`bun --cwd apps/dataset test`):** `29 pass, 0 fail` (`218` assertions: `aram.test.ts`, `item-builds.test.ts`, `static-game-data.test.ts`); `typecheck` exit 0.
  - **Live smoke (`--aram-only --champions=Aatrox,Lux,Aphelios`, plus `Braum`):**
    - `Aatrox (266)`: `games: 1627`, `winrate: 0.5366`, `damageProfile: { physical: 30650.49, magic: 2483.74, true: 1254.17 }`, `starters: ["1001","3133"], ["1036","3133"], ["2021","2022"]`, `boots: 3111, 3047, 3008` (Gluttonous Greaves), `coreBuilds: 4` (incl. `["126697","6610","6333"]` ARAM Hubris), `runes: 2`, `spells: ["4","32"]` (`88.1%` PR), `["4","6"]`, `["4","14"]`, `skillOrders: Q>E>W, Q>W>E, E>Q>W + Lv 1–11`.
    - `Lux (99)`: `games: 3361`, `winrate: 0.5335`, `damageProfile: { physical: 1250.64, magic: 27512.53, true: 1328.75 }`, `starters: ["3802","2031"], ["3802"], ["1001","3145"]`, `boots: 3020, 3158`, `coreBuilds: 5`, `runes: 3`, `spells: ["4","13"], ["4","21"], ["4","32"]` (Clarity & Snowball), `skillOrders: E>Q>W, Q>E>W, E>W>Q + Lv 1–11`.
    - `Aphelios (523)`: `games: 2129`, `winrate: 0.5303`, `damageProfile: { physical: 34351.76, magic: 1129.15, true: 612.41 }`, `starters: ["1001","3134","2003","2003"], ["1038","2003","2003"], ["1036","1037","2031"]`, `boots: 3006, 3008, 3111`, `coreBuilds: 5`, `runes: 4`, `spells: ["4","6"], ["4","21"], ["4","1"]`, `skillOrders: Q>W>E, Q>E>W, E>Q>W + Lv 1–11` (no crash despite missing `skill6`).
    - `Braum (201)`: `starters` incl. `["2051","3070","2003"]` (Guardian's Horn, `9.4%` PR, `60.82%` WR).
    - `static-game-data.json`: `itemMeta["3112"]` (Guardian's Orb, `950g`), `2051`, `3177`, `3184`, `126697`, `3008`, `summonerSpells["32"]` (Mark), `summonerSpells["13"]` (Clarity); `0` ARAM keys in `staticGameData.skillOrders`.
  - **Frontend progression `v1.5.0` (pre-Arena):** `20` (Phase 3A) → `25` (Phase 3B) → `29` (UX rework) → `33` (Custom Games & `3100`/`3200`) → `35 pass, 0 fail (208 expect() calls, 8 files)` (Custom ARAM Manual Pick); `vite v7.3.1`, `708` modules; `aram ↔ sr` lookup edge case in `BuildsView` verified.
- **Release milestones `v1.5.2`–`v1.5.4` (historical `main` runs):**
  - **`v1.5.2` (`f0c542b` / `65a8bff`):** `bun test` `133 pass, 0 fail` (1,044 `expect()`, 20 files), `typecheck`/`lint`/`vite build`, `cargo check`/`cargo test` `16 passed, 0 failed` (`shakedown v1.5.2`).
  - **`v1.5.3` (`40b71b5` / `dd10a39`):** `bun test` `137 pass, 0 fail` (1,056 `expect()`, 21 files, incl. `auxDatasetFetch.test.ts`), `typecheck`/`lint`/`vite build`, `cargo check`/`cargo test` `16 passed, 0 failed` (`shakedown v1.5.3`).
  - **`v1.5.4` (`37f7678` / `79ffea0`):** `bun test` `143 pass, 0 fail` (1,094 `expect()`, 22 files, incl. `skillOrder.test.ts`, Kog'Maw Mid, `archivedStats`/`localChampionKey`), `typecheck`/`lint`/`vite build`, `cargo check`/`cargo test` `16 passed, 0 failed` (`shakedown v1.5.4`); GH Actions Release run `51409275577` (`9m35s`, notes via `gh release edit v1.5.4`).
- **Read-only dead-code audit (`v1.5.0`):** `0` unused files (`AramPlaceholders.tsx` deleted), `0` `console.log`/`TODO`/`FIXME`. Cosmetic only (deferred pre-release, `ADR-049`): unused export `champSelectBenchEnabled` (`GameModeContext.tsx`), internal-only exports (`aramBench.ts`, `srAllRandomBench.ts`), 4 duplicated UI helpers (`formatCompactGames`, `resolveAvailableBuildRoles`, `formatSignedDeltaPct`/`getDeltaColorClass`, `formatPct`/`getTierBadgeClasses`/`getDamageLabel`/`getAramWinrateColor`/`getWinrateColor` incl. explicit `true` branch in `AramManualDraftView.tsx`).
- **Static checks & build:** `packages/core`, `@shakedown/dataset`, `@shakedown/frontend` (`typecheck`/`lint`/`build`), `cargo check`, `tools/validation typecheck` — all **exit 0, 0 warnings**. Stage-13B (`1bf79ab`): `bun --cwd apps/frontend typecheck`, `build`, `cargo check` (2.01s, 0 warnings), `Bun.YAML.parse` on `release.yml`, binary check `cli.win32-x64-msvc.node@2.13.1` (`has STATIC_VCRUNTIME: false`, `has __TAURI_BUNDLE_TYPE: true`).
- **Live smoke (`Jayce`, `Smolder`, `Ahri`, `patch=30`):** 5 real boot-/anvil-free core builds each, 0 placeholders in situational.
- **Stage-12 removal audit (`git grep`, `2026-12-29`):** 0 hits for `cooldowns`, `riot_api`, `spectator` in `packages/`, `apps/`, `.github/`; sole `riotApiKey` hit is `delete cleanedInitialConfig.riotApiKey;` in `UserContext.tsx:87`.

## 9.2 Known Limits & Limitations
1. **Lolalytics 2-item core limit:** no server-side `builtItemSet4` for Arena; post boot-strip combos cap at 2 legendaries (offset by 9 situational items).
2. **24 augments missing descriptions (4.0%):** newer/specific variants (e.g., `Vengeance`, `Got That Dog In Em`, `Poro Blaster`, `Ultra Hydra`, `RISE`/`HEAVY`/`POWER`) lack text in both `arena/en_us.json` and `lol.stringtable.json`.
3. **Vite bundle-size warning:** existing `index-*.js` prod-build warning (non-functional).
4. **Dataset deploy dependency:** +351 new augment descriptions & 18-item situational pool go live only after an `Update Datasets` run on `main`.
5. **Single-patch validation (`16.24.1`) & `blindPickRiskWeight`:** 51,076-match study covers 1 patch (~31.5h, build `16.24.846.9498`), slight Master skew (`19.84%`, `n=10,135` via 1-hop activity; Emerald/Diamond slices consistent). `blindPickRiskWeight = 0.35` untestable on final 5v5 matches w/o pick order; remains UX heuristic.
6. **`[FIXED 2026-12-29]` Stale docs & UI copy (`README.md`, `FAQDialog.tsx`):**
   - `README.md:16` & `FAQDialog.tsx`: updated `"every 6 hours"` → `"every 2 hours"` (matches `"37 */2 * * *"` cron).
   - `README.md:31`: updated `` (`0–20m` to `35+m`) `` → `` (`<20m` to `35m+`) `` (`scalingCurve.ts`).
   - `README.md:36`: updated `3× Q → W MAX` → `3× Q → W Max` (`ChampionBuildsView.tsx:96`).
   - `FAQDialog.tsx`: Core Builds copy aligned w/ `coreBuildSort.ts` (all 5 rows strict `pickrate desc || games desc`; `Best WR` awarded by raw WR at natural PR slot or `Popular · Best WR` on row 1, not `#3–#5` by games); auto-switch copy aligned w/ `v1.5.2` (other allies locking in won't pull user off `Builds`; `LolClientContext.tsx:623-668` `updateView: shouldUpdateView`; note `autoSwitchedAllAlliesBuildsSeq` remains in `App.tsx:307-315`).
7. **`bonus-analysis` stash state:** base `tools/validation/` committed on `origin/exp/draft-validation` (`cdc0138`); `bonus-analysis` + `--unlock-holdout` still in local `stash@{0}` (`bd5c5b2`, untracked in `stash@{0}^3` `eab0868`).
8. **Portrait breakpoint (`1080×1920`):** in-game `Builds` at `1080px` sits above Tailwind `lg:` (`1024px`), keeping 2-col layout and truncating ally names in single-line `lg:flex-nowrap` bar (`min-w-0 truncate`, `games` `hidden xl:inline`). Can bump `flex-nowrap`/`grid-cols-12` to `min-[1180px]:`/`xl:` (`1280px`) if needed.
9. **Repo hygiene & stale fallback (`v1.6.6` audit):**
   - `apps/frontend/package.json.sig`: accidental test sig committed in `1bf79ab` (`BUG-032`).
   - `apps/frontend/src/contexts/UpdaterContext.tsx:15`: `FALLBACK_APP_VERSION` synced to `"1.6.3"` in `v1.6.3` (`BUG-033`, fixed `2026-12-29`).
   - `LaneBoardTable.tsx`: inline `<svg>` arrows restored (`BUG-034`, fixed `2026-12-29`).
   - Layer difference SR/ARAM: `item-builds.ts` emits `[MOST_POPULAR, HIGHEST_WR?, ...tail desc by games]`; `coreBuildSort.ts` sorts strictly by pickrate desc (intentional).
10. **ARAM: Mayhem (`queueId = 2400` / `KIWI`) Match-V5 block:** Riot excludes Mayhem from official Match-V5 API (`RiotGames/developer-relations#1154`, OP.GG Help Center) → no Lolalytics data; `2400`/`KIWI` stays `unsupported`. *(OP.GG collects desktop telemetry at `op.gg/lol/modes/aram-mayhem/<champ>/build` & `/augments` incl. patch `16.24` items, skill orders, augment rankings; see Ch. 10 `#9`.)*
11. **`30-days.json` size (`57.89 MB` raw / `10.14 MB` gzip):** `apps/dataset/src/index.ts:313` applies `deleteDatasetMatchupSynergyData` only to `currDataset`, not `thirtyDataset` → dominates all other 10 JSONs combined and pressures single IndexedDB key `"query-cache"` on first start (`v1.5.3` mitigates via `staleTime: 30m`, jsDelivr mirror for aux JSONs, `.catch(...)` persister).
12. **Legacy `skillMaxOrders[i].earlySkillOrder` transition:** older snapshots w/o per-entry `earlySkillOrder` cleanly hide `Lv 1–11` strip in `ChampionBuildsView` (`sequenceUnavailableForOrder`) when `snapshot.earlySkillOrder` mismatches selected max order; next `Update Datasets` populates all entries.
13. **`[FIXED 2026-12-29]` `minPickratePct` default aligned (`packages/core` & `UserContext.tsx`):** `packages/core/src/risk/risk-level.ts:50` updated `1.0` → `0.5` to match `apps/frontend/src/contexts/UserContext.tsx:16` (`DEFAULT_MIN_PICKRATE_PCT = 0.5`; stale comment `:55` updated to `"0.5%"`). Test `analysis.test.ts` updated (`filler: 196200` for exact `0.5%` `pocketPick`). *(Note: `DraftSuggestionsContext.tsx:29` still carries fallback `?? 1`, unreachable while `UserContext` populates `minPickratePct`.)*
14. **`[FIXED 2026-12-29]` Open UI wrapping (`BUG-066`) & unused exports:**
    - `apps/frontend/src/components/views/builds/RunesAndSummonersSection.tsx`: replaced `flex flex-wrap` w/ responsive CSS grid (`grid-cols-1` / `sm:grid-cols-2` / `sm:grid-cols-3` by spell-card count, `min-w-0`; `ChampionBuildsView.tsx` still uses viewport breakpoints `lg:grid-cols-12`, `xl:grid-cols-12`, `sm:flex-nowrap` vs `@container`).
    - Removed unused exports: `filterSituationalItems` (`packages/core/src/builds/{itemBuilds,index}.ts` + test), `inspectedBuildTarget` (`apps/frontend/src/contexts/DraftContext.tsx` + write-only effect/`onCleanup` in `BuildsView.tsx`), `shouldClearBansOnPhaseTransition` (`packages/core/src/draft/history.ts` + test assertions).
15. **Perf benchmark caveat (`tauri dev`):** `bun --cwd apps/frontend tauri dev` runs unoptimized debug Rust + Vite HMR (much higher CPU/RAM than NSIS release). Always benchmark installed release `.exe` (idle target: `< 1%` CPU, `0%` GPU, `~80–160 MB` RAM).

---

# 10. Roadmap & Next Steps

1. **`[IMPLEMENTED / ON MAIN]` Stage 11 (`stage-11-calibrated-engine`):** merged as `25f4215` on `main`, shipped in `v1.6.2` (`7f0ceab`, `2026-12-28`). Optional future visual check on extreme-draft Power Curve, `<1%` niche vs high-PR picks, settings migration `v5`, passive 30D badges.
2. **`[PLANNED / OPEN]` Verify GitHub Actions `Update Datasets` on `main`:** confirm orphan branch `datasets` (`v5/*.json`) serves latest scraper (`MAX_SITUATIONAL = 18`, 96% augment descs incl. `Titan's Resolve`); optionally align `README.md` cron (`6 hours` → `2 hours`).
3. **`[IMPLEMENTED / TAG EXISTS]` Finalize `v1.6.2` & worktree cleanup:** tag `v1.6.2` (`7f0ceab`) created & pushed to `origin/main`; `add_arena_mode_support` worktree removed (`git worktree list` shows `main` only).
4. **`[PLANNED / OPEN]` Persist `bonus-analysis` WIP on `exp/draft-validation` & optional follow-ups:**
   - Apply/commit/push `stash@{0}` (`bd5c5b2` / `eab0868`) to `exp/draft-validation` if wanted.
   - Lean ~10,000-match replication check (`tools/validation/`) after major balance patch for meta drift.
   - Backfill remaining 24 augment descriptions once CommunityDragon adds them to `en_us.json` / `lol.stringtable.json`.
   - Vite code-splitting to clear `index-*.js` bundle warning.
5. **`[IMPLEMENTED 2026-12-29]` Sync `FALLBACK_APP_VERSION` (`BUG-033`):** `apps/frontend/src/contexts/UpdaterContext.tsx:15` synced `"1.5.1"` → `"1.6.3"` in `v1.6.3`.
6. **`[PLANNED / OPEN]` Delete `apps/frontend/package.json.sig` (`BUG-032`):** remove test sig committed in `1bf79ab`; keep Minisign keys permanently outside repo (e.g., `C:\Users\<user>\.tauri\`).
7. **`[IMPLEMENTED 2026-12-29]` `LaneBoardTable` SVG arrow (`BUG-034`):** restored inline `<svg>` (`viewBox="0 0 16 16"`, `w-3.5 h-3.5 shrink-0`, `stroke-width="2"`) in `LaneBoardTable.tsx`.
8. **`[PARTIAL / WORKAROUND]` Rust tests verified; optional portrait tweak open:** `cargo test --manifest-path apps/frontend/src-tauri/Cargo.toml` on `shakedown v1.6.2` (`7f0ceab`) logged **`25 passed, 0 failed`, `0 warnings`**. Only optional tweak left: bump `lg:flex-nowrap` to `min-[1180px]:flex-nowrap` or `xl:flex-nowrap` if `1080×1920` `Builds` bar feels cramped.
9. **`[PLANNED / OPEN]` ARAM: Mayhem (`queueId = 2400` / `KIWI`) & `v1.5.0` dead-code cleanup:**
   - **Option A (safe baseline):** show Classic ARAM builds/spells/skill order w/ notice in Mayhem (hide runes — disabled in Mayhem).
   - **Option B (true Mayhem):** check if `op.gg/lol/modes/aram-mayhem/<champ>/build` & `/augments` expose clean SSR JSON (`__NEXT_DATA__`/RSC) w/o Cloudflare block (mind anti-second-scraper rule, `ADR-003`).
   - **Optional cosmetic cleanup (`v1.5.0` audit):** remove unused `champSelectBenchEnabled` (`GameModeContext.tsx`), internal-only exports (`aramBench.ts`, `srAllRandomBench.ts`), consolidate 4 duplicated helpers (`formatCompactGames`, `resolveAvailableBuildRoles`, `formatSignedDeltaPct`/`getDeltaColorClass`, `formatPct`/`getTierBadgeClasses`/`getDamageLabel`/`getWinrateColor`) into small shared module during next view edit.
10. **`[PLANNED / OPEN]` Slim `30-days.json` (`57.89 MB` raw / `10.14 MB` gzip):** audit fields actually required for client scoring (or split `query-cache` key per dataset in `index.tsx`) to cut startup bandwidth & IndexedDB structured-clone cost.
11. **`[IMPLEMENTED 2026-12-29]` Verified app/doc/hygiene backlog (`OG-Chat Delta-Merge`):**
    - Fixed stale copy: `README.md` (`:16` `6→2 hours`, `:31` `<20m to 35m+`, `:36` `MAX→Max`) & `FAQDialog.tsx` (natural PR vs dataset sort, `updateView` lock-in, `6→2 hours`).
    - Aligned `minPickratePct` default: `packages/core/src/risk/risk-level.ts:50` (`1.0→0.5`) & `apps/frontend/src/contexts/UserContext.tsx:55` comment (`0.5%`).
    - Fixed Kai'Sa 3-summoner wrap: `RunesAndSummonersSection.tsx` (`flex-wrap` → responsive `grid-cols-1/2/3`, `BUG-066`).
    - Removed dead exports (`filterSituationalItems`, `inspectedBuildTarget`, `shouldClearBansOnPhaseTransition`) & dead test-only references.
12. **`[PLANNED / OPEN]` Optional future features (no overlays/bloat, `OG_Teil_05`/`06`):**
    - *1-click LCU rune & item-set import* (Riot-compliant local LCU API; optional spells / shop item set).
    - *Smart link `Match Brief ↔ Situational Items`* (`vs AP`, `Anti-Heal` tags for `Kaenic Rookern`, `Maw`, `Frozen Heart`, `Lord Dominik's`, `Morello`/`Mortal Reminder`).
    - *Matchup-specific boot hints* (`Plated Steelcaps` vs Heavy AD, `Mercury's Treads` vs Heavy CC).
    - *Fearless Draft Tracker* for custom/tournament/clash/scrim series (`3130`; grey out previously played champs).
    - *Manual 1-click recalibration orchestrator* (`tools/validation/`: `snapshot → collect → audit → optimize → holdout` w/ safety gate) + optional `calibration.json` on `datasets` branch (Stage-11 code fallback).
    - *Riot ARAM balance modifier chip* (e.g., `+10% DMG / -15% Taken`) beside ARAM WR.

---

# 11. Reference Payloads & Live Data Schemas

## 11.1 Lolalytics Arena Qwik-JSON (Live Scan `jayce` & `smolder`)
- **Top-level keys:** `header`, `analysed`, `avgWr`, `graph`, `sidebar`, `builtItemSet3`, `augment`, `enemy_h`, `enemy`, `team_h`, `team`, `startItem`, `items`, `popularItem`, `winningItem`, `skill6`, `skill12`, `skill15`, `item`, `item1`–`item6`, `prismatic`, `response`.
- **Absent:** `builtItemSet4`, `builtBootSet3`, `itemSets` (not referenced anywhere in HTML).
- **Live counts (`builtItemSet3`, `prismatic`):**
  - `jayce` (`506,072` B HTML): `builtItemSet3` = `127/127` len `3` (boot-stripped: `122×` 2-item, `5×` 3-item, only `1×` anvil-free: `["226699_4017_226694", 47.06, 0.12, 17]`); `prismatic` = `48`; `startItem` = `11`; `popularItem`/`winningItem` = `59`.
  - `smolder` (`532,181` B HTML): `builtItemSet3` = `223/223` len `3` (boot-stripped: `216×` 2-item, `7×` 3-item, only `1×` anvil-free: `["223031_223033_223072", 45.45, 0.04, 11]`); `prismatic` = `47`; `startItem` = `12`; `popularItem`/`winningItem` = `66`.
- **Slots:** `item1` = Boots, `item2` = 1st Legendary, `item3` = 2nd Legendary, `item4`–`item6` = 3rd–5th Legendary (`[itemId, wr, pr, games, avgMinute]`).
- **Tuples:** `popularItem`, `winningItem`, `item`, `item1`–`item6` = `[id, wr, pr, games, avgMin]`; `prismatic` = `[id, wr, pr, games]`; `startItem` = mostly boots; `items` = champion-item matrix (incl. `0`/`3348`).

## 11.2 LCU `/lol-champ-select/v1/session` in Queue `1750` (Real Live Capture)
- `localPlayerCellId: 15`, `myTeam.length: 18`, `theirTeam.length: 0`.
- **34 top-level session keys** (incl. `hasSimultaneousBans`, `hasSimultaneousPicks`, `benchChampions`, `benchEnabled`, `disallowBanningTeammateHoveredChampions`, `pickOrderSwaps`, `positionSwaps`, `queueId`, `trades`).
- **`session.bans` empty in live Queue `1750` dump:** `{ myTeamBans: [], numBans: 0, theirTeamBans: [] }` — all bans live in `session.actions` (`18` ban + `18` pick actions; enemies masked `champ: 0`; mate `16` hover `intent: 143` already appears in ban phase as `{ actor: 16, type: "pick", champ: 143, done: false, prog: false }`).
- `myTeam[i]` keys: `assignedPosition`, `cellId`, `championId`, `championPickIntent`, `gameName`, `internalName`, `isAutofilled`, `isHumanoid`, `nameVisibilityType`, `obfuscatedPuuid`, `obfuscatedSummonerId`, `pickMode`, `pickTurn`, `playerAlias`, `playerType`, `puuid`, `selectedSkinId`, `spell1Id`, `spell2Id`, `summonerId`, `tagLine`, `team`, `wardSkinId`.
- `subteamId` = `undefined`; `team` = `1` for all 18 players.
- Enemy cells (`0..14`) fully masked to `0`; only own 3-slot block (`15, 16, 17`) carries real bans (`23`, `-1`, `34`) & hovers (`intent: 143`).

## 11.3 Validation Toolkit SQLite Schema (`tools/validation/src/db.ts`, WAL Mode)
- `meta (key PK, value)`
- `seed_cursors (region, tier, division, next_page, exhausted, PK(region, tier, division))`
- `seeds (puuid PK, region, tier, division, depth DEFAULT 0, status DEFAULT 'pending', accepted_matches DEFAULT 0, last_fetched_at)` + indexes `idx_seeds_region_status`, `idx_seeds_region_status_depth`
- `seen_matches (match_id PK, region, status, reject_reason, fetched_at)` + index `idx_seen_matches_status_reason`
- `matches (match_id PK, region, seed_tier, seed_depth DEFAULT 0, game_version, game_start_ts, game_duration, blue_win, blue_top..blue_sup, red_top..red_sup, blue_team_json, red_team_json)` + indexes `idx_matches_region_tier`, `idx_matches_seed_depth`, `idx_matches_game_start`, `idx_matches_version`

## 11.4 `patch-16-24` Snapshot Manifest (`tools/validation/data/patch-16-24/snapshot/manifest.json`)
```json
{
  "runId": "patch-16-24",
  "snapshotTimestampMs": 1797072212026,
  "snapshotIso": "2026-12-12T10:43:32.026Z",
  "patchVersion": "16.24.1",
  "patchMajorMinor": "16.24",
  "currentPatchDate": "2026-12-12T02:36:07.288Z",
  "thirtyDaysDate": "2026-12-12T02:36:38.919Z",
  "championCount": 173,
  "roleTotalsCurrent": { "0": 1086182, "1": 1088018, "2": 1092617, "3": 1100001, "4": 1078667 },
  "roleTotals30d": { "0": 11777221, "1": 11799479, "2": 11883078, "3": 11935953, "4": 11664030 },
  "sha256CurrentPatch": "0c0f3c6b394eb68d16b96430d9f0374c74271aabf3bedc06cf92ceb7de20864a",
  "sha256ThirtyDays": "1f845c7a1ece64fc8235b136aa1796b0bc95fe49c6e46dccaad8a5815ec52db7"
}
```

## 11.5 `item-builds.json` & `static-game-data.json` Schema Reference (`packages/core/src/builds/types.ts`)
```ts
type CoreBuildLabel = "MOST_POPULAR" | "HIGHEST_WR" | "ALT_STYLE" | "ALT_POPULAR";

type SkillMaxOrderEntry = {
    order: string[];
    games: number;
    pickrate: number; // 0..1
    winrate: number;  // 0..1
    earlySkillOrder?: Array<"Q" | "W" | "E" | "R">; // bis zu 11 Stufen (skill15)
};

type RoleBuildSnapshot = {
    games: number;
    starters: Array<{ itemIds: string[]; games: number; pickrate: number; winrate: number }>;
    boots: Array<{ itemId: string; games: number; pickrate: number; winrate: number }>;
    supportUpgrades?: Array<{ itemId: string; games: number; pickrate: number; winrate: number }>;
    coreBuilds: Array<{ label: CoreBuildLabel; itemIds: [string, string, string]; games: number; pickrate: number; winrate: number }>;
    situational: Array<{ itemId: string; games: number; pickrate: number; winrate: number }>;
    earlySkillOrder?: Array<"Q" | "W" | "E" | "R">;
    skillMaxOrders?: SkillMaxOrderEntry[];
    runePages: Array<{
        primaryStyleId: number;
        subStyleId: number;
        primaryPerks: number[];
        secondaryPerks: number[];
        statShards: number[];
        games: number;
        pickrate: number;
        winrate: number;
    }>;
    summoners: Array<{ spellIds: [string, string]; games: number; pickrate: number; winrate: number }>;
};

type ItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    builds: Record<string, Partial<Record<string, {
        currentPatch?: RoleBuildSnapshot;
        thirtyDays?: RoleBuildSnapshot;
    }>>>;
};

type StaticGameData = {
    ddragonVersion: string;
    updatedAt: string;
    champions: Record<string, { id: string; alias: string; name: string; difficulty?: 1 | 2 | 3; spells: Array<{ slot: "Q" | "W" | "E" | "R"; id: string; name: string; icon: string; maxrank: number; cooldown: number[]; rechargeTime?: number[]; isChargeSpell?: boolean }> }>;
    items: Record<string, { name: string; abilityHaste: number; basicAbilityHaste: number; ultimateHaste: number }>;
    skillOrders: Record<string, Partial<Record<string, ["Q" | "W" | "E", "Q" | "W" | "E", "Q" | "W" | "E"]>>>;
    itemMeta?: Record<string, { name: string; icon: string; goldTotal: number; goldBase?: number; from?: string[]; baseItemId?: string; plaintext?: string; description?: string }>;
    runeTrees?: Record<string, { id: number; name: string; icon: string; slots: Array<Array<{ id: number; name: string; icon: string }>> }>;
    statShards?: Record<string, { id: number; name: string; icon: string; description?: string }>;
    runeMeta?: Record<string, { name: string; icon: string; treeName?: string; description: string }>;
    summonerSpells?: Record<string, { key: string; id: string; name: string; icon: string; description?: string; cooldownBurn?: string }>;
    abilityMeta?: Record<string, { passive: StaticAbilityDetail; spells: StaticAbilityDetail[] }>;
};
```

## 11.6 ARAM Dataset, `modeMeta`, `benchChampions` & `LiveGameSnapshot` Contracts (`v1.5.0`+)

### A) `v5/aram-dataset.json`, `v5/aram-dataset-30-days.json` & `v5/aram-item-builds.json`
```ts
type AramChampionStats = {
    id: string;              // DDragon id, z. B. "Aatrox"
    key: string;             // DDragon key, z. B. "266"
    name: string;
    i18n?: Record<string, { name?: string }>;
    games: number;           // header.n
    wins: number;            // Math.round((games * safeWrPct) / 100) — unkalibriert (kein removeRankBias)
    winrate: number;         // 0..1 (round4)
    pickrate: number;        // 0..1 (round4)
    tier?: string;
    damageProfile: { physical: number; magic: number; true: number }; // identische Rohskala wie SR
};

type AramDataset = {
    version: string;         // DDragon-Patch bzw. "30" bei aram-dataset-30-days.json
    date: string;            // ISO-Timestamp
    mode: "aram";
    avgWinrate?: number;     // spielgewichtetes Tier-Mittel zur Log-Odds-Zentrierung
    championData: Record<string, AramChampionStats>;
};

type AramItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    mode: "aram";
    builds: Record<string, { currentPatch?: RoleBuildSnapshot; thirtyDays?: RoleBuildSnapshot }>;
};
```

### B) Rust/LCU IPC Contract (`get_gameflow_session`, `get_champ_select_session`, `LiveGameSnapshot`)
```json
// 1. get_gameflow_session (additiv um modeMeta erweitert; resolvedMode: null in Phase "None" / leerer "Lobby")
{
  "phase": "ChampSelect",
  "modeMeta": {
    "queueId": 3120,
    "rawGameMode": "CLASSIC",
    "mapId": 11,
    "isCustomGame": true,
    "pickType": "ALL_RANDOM",
    "resolvedMode": "sr"
  }
}

// 2. get_champ_select_session (synchronisiert in exakter LCU-Einfüge-Reihenfolge, IDs <= 0 gefiltert)
{
  "benchEnabled": true,
  "benchChampions": [{ "championId": 103, "isPriority": true }],
  "benchChampionIds": [103]
}

// 3. LiveGameSnapshot (get_live_game_snapshot / Event "live-game-update"; null bei phase === "not_in_game")
{
  "phase": "in_game",
  "gameTime": 12.5,
  "gameMode": "ARAM",
  "mapNumber": 12,
  "detectedMode": "aram",
  "activePlayerTeam": "ORDER",
  "activePlayerRiotId": "...",
  "activePlayerRunes": null,
  "players": [],
  "events": []
}
```

## 11.7 `StoredDraftHistoryV2`, `DraftHistoryEntry` & `ArchivedHistoryStats` (`DraftHistoryContext.tsx`, `history.ts`, `v1.5.4`)
```ts
type DraftHistoryResult = "win" | "loss" | "pending" | null;
type DraftHistorySource = "auto" | "manual";
type DraftHistoryRoleSource = "champ_select" | "in_progress_smite" | "post_game" | "manual";
type DraftHistorySlot = { championKey: string; role: Role | undefined };
type DraftHistoryEntry = {
    id: string;
    createdAt: string;
    patch: string;
    source: DraftHistorySource;
    roleSource?: DraftHistoryRoleSource;
    gameId?: number;
    allyTeam: DraftHistorySlot[];
    opponentTeam: DraftHistorySlot[];
    allyBans: (string | null)[];
    opponentBans: (string | null)[];
    draftScore: number;
    breakdown: { base: number; matchups: number; synergy: number; blindPick: number };
    result: DraftHistoryResult;
};

type ArchivedHistoryGroupCounters = {
    wins: number;
    losses: number;
};

type ArchivedHistoryStats = {
    overall: ArchivedHistoryGroupCounters;
    aboveOrEqual50: ArchivedHistoryGroupCounters; // draftScore >= 50 ("Favored ≥50%")
    below50: ArchivedHistoryGroupCounters;        // draftScore < 50  ("Underdog <50%")
};

type StoredDraftHistoryV2 = {
    version: 2;
    entries: Array<DraftHistoryEntry & {
        mode?: "sr" | "aram" | "arena";
        localChampionKey?: string; // SR & ARAM ("You" indicator)
    }>; // jeweils max. 100 pro Modus (SR & ARAM getrennt)
    archivedStats: {
        sr: ArchivedHistoryStats;
        aram: ArchivedHistoryStats;
    };
};
// Rückwärtskompatible Hydration: Legacy-Array `AppDraftHistoryEntry[]` wird beim Lesen
// automatisch migriert und via `pruneModeEntriesWithArchive` pro Modus auf 100 gekappt.
```

## 11.8 CDragon Augment Source Audit (Live `v1.6.2`, `2026-12-28`)
- **Sources (all `HTTP 200` on `latest`):**
  - `v1/cherry-augments.json`: `600` entries (`summaryDescription` empty `600/600`).
  - `cdragon/arena/en_us.json`: `225` entries (PBE also lacks `Titan's Resolve` / `1000+` Kiwi augments: `PBE legacy titan count: 0`).
  - `game/en_us/data/menu/en_us/lol.stringtable.json`: `139,980` entries (incl. `kiwi_augment_*`, `kiwi_*`, `cherry_*`, `augment_*` w/ `_summary` / `_description` / `_tooltip`).
- **Match breakdown (`600` augments):**
  - Before (`legacyById` only): **`225` filled / `375` empty** (`37.5%`).
  - `legacyByName` (ID offsets e.g. `1205 ADAPt` $\leftrightarrow$ `205`, `1002 Apex Inventor` $\leftrightarrow$ `2`): **`+115`** hits.
  - `lol.stringtable.json` (`buildStringtableLookup` + `findStringtableAugmentDescription`): **`+236`** hits (`260` missing in `arena/en_us.json`).
  - After (`buildArenaStaticData` live): **`576` filled / `24` empty** (**`96.0%`**, **`+351`** newly resolved descriptions).
- **Ref example `Titan's Resolve` (ID `1001`, `augmentNameId: "ARAM_ImTheJuggernaut"`, `kPrismatic`):** *"Gain stacks when taking or dealing damage. As you gain stacks, gain Adaptive Force, Armor, Magic Resist, Size, and Tenacity."*
- **Sample of `24` remaining empty:** `90` (`Vengeance`), `397` (`Got That Dog In Em`), `1409` (`Poro Blaster`), `2046` (`Poro Stampede`), `2055` (`Multishot`), `2080` (`Snowblast`), `2140`/`2141`/`2143`/`2157`, `3048`, `3159`/`3170`/`3171`/`3172`.

## 11.9 Arena Output Schemas & `ArenaTrioMeta` IPC Contract (`apps/frontend/src/types/Arena.ts`, `apps/dataset/src/arena.ts`)
```ts
type ArenaSynergyTuple = [number, number, number]; // [winrate(0..1), delta1(0..1), games]

type ArenaChampionStats = {
    id: string; key: string; name: string;
    i18n?: Record<string, { name?: string }>;
    games: number; wins: number;
    winrate: number;        // Top-3 rate (0..1)
    firstPlaceRate: number; // p1 (0..1)
    placements: [number, number, number, number, number, number]; // p1..p6 (0..1)
    avgPlacement: number;   // weighted 1.00..6.00
    pickrate: number;       // 0..1
    banrate: number;        // 0..1
    rank?: number; rankTotal?: number; tier?: string;
    damageProfile: ChampionDamageProfile;
    synergies: Record<string, ArenaSynergyTuple>;
};

type ArenaDataset = {
    version: string;        // DDragon patch or "30" for arena-dataset-30-days.json
    date: string; mode: "arena"; avgWinrate?: number;
    championData: Record<string, ArenaChampionStats>;
};

type ArenaAugmentStat = {
    id: number;             // strictly > 0 (0 = eliminated filtered out)
    games: number;
    pickrate: number;       // 0..1
    winrate: number;        // Top-3 rate (0..1)
    slots: [number, number, number, number]; // pick counts in augment1..augment4
};

type ArenaBuildSnapshot = {
    games: number;
    augments: ArenaAugmentStat[];
    prismatics: ItemStatEntry[];
    starters: StarterBuildEntry[];
    boots: ItemStatEntry[];
    coreBuilds: Array<Omit<CoreBuildEntry, "itemIds"> & { itemIds: string[] }>; // 2-item post boot strip
    situational: ItemStatEntry[];
    earlySkillOrder?: Array<"Q" | "W" | "E" | "R">;
    skillMaxOrders?: SkillMaxOrderEntry[];
};

type ArenaItemBuildsDataset = {
    updatedAt: string; ddragonVersion: string; mode: "arena";
    builds: Record<string, { currentPatch?: ArenaBuildSnapshot; thirtyDays?: ArenaBuildSnapshot }>;
};

type ArenaStaticData = {
    ddragonVersion: string; updatedAt: string; mode: "arena";
    augments: Record<string, { id: number; name: string; description?: string; rarity: "silver" | "gold" | "prismatic" | "event"; iconUrl: string }>;
    items: Record<string, StaticItemMeta & { iconUrl?: string }>;
};

type ArenaTrioPlayer = {
    puuid?: string | null; summonerId?: number | null; riotId?: string | null;
    summonerName?: string | null; championId?: number | null; subteamId?: number | null;
};
type ArenaTrioMeta = {
    gameId?: number | null; subteamId?: number | null; localPlayerChampionId?: number | null;
    source: string; verified: boolean; players: ArenaTrioPlayer[];
};
```
*Initial live smoke test (`OG_Teil_07`, `--arena-only --champions=Garen,Ahri,Sett`):* `arena-static-data.json` = `600` augments, `236` Map-30/Arena items (`245.25 kB` raw); `Garen` `16,093g` (`172` synergies, `209` augments, `48` prismatics), `Ahri` `17,963g` (`228` augments, `46` prismatics), `Sett` `24,014g` (`224` augments, `47` prismatics).

## 11.10 Mastery Comfort Schemas (`Config.ts`, `MasteryContext.tsx`, `mastery.rs`)
```ts
// ShakedownConfig (v6): masteryComfortEnabled: boolean (default true; migrates legacy masteryComfortPreset)
// CDragon difficulty 1/2/3 -> Hill S-curve (p0=10k, n=1.5, K=45k/75k/120k, maxBonusPct=1.5/2.0/2.6 pp)

// localStorage["shakedown-mastery-accounts-v1"]
type StoredMasteryPayloadV1 = {
    version: 1;
    accounts: Array<{
        puuid: string; gameName: string; tagLine: string; enabled: boolean;
        lastSyncedAt: number; lastSyncError?: string | null;
        champions: Record<string, { points: number; level: number; lastPlayTime: number }>;
    }>;
    mutedChampionKeys?: string[];
};
// localStorage["shakedown-mastery-nudge-dismissed-v1"] = "true" when onboarding banner dismissed

// Tauri IPC payload (camelCase) from lookup_mastery_account / fetch_current_summoner_mastery / fetch_mastery_by_puuid
type MasteryAccountSnapshot = {
    puuid: string; gameName: string; tagLine: string; syncedAtMs: number;
    champions: Array<{ championId: number; championPoints: number; championLevel: number; lastPlayTime: number }>;
};
```
