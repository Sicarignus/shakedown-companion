# 6. Design Choices & Architectural Decision Records (ADRs)

### ADR-001: Frozen SR Core Math & Mode Isolation in `packages/core`
- Ctx: Non-SR features (Arena 3v3, Classic ARAM), Obsidian UI, `tools/validation/` needed new structs/filters/sorts w/o risking SR-5v5 regressions.
- Dec (Binding Freeze — Invariant #1): Calibrated SR-5v5 scoring/calibration/risk math in `packages/core` (Stage-11 weights/priors, `scoring.ts`, `calibration.ts`, `analysis.ts`, `risk-level.ts`, `analysis-view.ts`) is **FROZEN / READ-ONLY** — never alter formulas/weights/thresholds w/o explicit user authorization for recalibration or proven math bugfix. Arena/ARAM stay isolated in `apps/frontend` & `apps/dataset` (never leak into SR scoring). Non-math utility/history/schema edits in `packages/core` require explicit scope + passing core tests.
- Historical exception: Stage-11 calibration (commit `25f4215`, merged into `main` prior to tag `v1.6.2` `7f0ceab`, validated on $N = 51.076$ matches) is the **only** deliberate validated SR-5v5 math change (plus shared non-scoring Stages 6–12 modules: `packages/core/src/builds/*`, `packages/core/src/damage-distribution/*`). Freeze applies strictly now.
- Rej: Ad-hoc Arena/ARAM/UI logic or unvalidated tweaks in `packages/core` SR scoring (regression risk to calibrated SR-5v5 model).

### ADR-002: No Bayesian Shrinkage on Displayed SR Winrates
- Ctx: Arena applies Bayesian shrinkage ($m=80/120$) vs RNG outliers. Dec: Keep SR WRs unshrunk (raw WR). Rej: Global SR shrinkage (players expect exact raw stats; large sample sizes).
- Sion-Jungle example (`OG_Teil_07.md`): Mean core WR `58.0%`, `m = 80` damps `20`-game Lethality outlier (`70.0% -> 60.4%`) but also flattens genuine OTP path (`80g, 64.0% -> 61.0%`; standard Tank `250g, 61.5% -> 60.7%`), hiding new patch tech. Real SR `Highest WR` issue — high-sample snowball/win-more items (Mejai's, Hubris, Rabadon 2nd, hundreds–thousands of games, `70%+ WR` from buying at `6/0`) — is unsolved by shrinkage.

### ADR-003: No OP.GG Second Scraper & No Synthetic 3-Item Arena Cores
- Ctx: Lolalytics Arena `builtItemSet3` exposes only `[Boots, Item 1, Item 2]` (2 items after boot stripping). Dec: Honest 2-item cores (boot- & anvil-free, aggregated across boots) + raise Arena situational items `6 -> 9` (`3×3` grid, 18-item pool).
- Rej: (1) OP.GG 2nd source for `coreBuilds` (user rejected; Cloudflare/maintenance risk, no 2nd scraper dep). (2) Append global top `item4` to 2-item cores (mixes archetypes e.g. Crit vs Lethality on Jayce, fakes combo WR).

### ADR-004: Natural PR Sort w/ `Best WR` at PR Position (All 3 Modes + PNGs)
- Ctx: SR/ARAM previously pinned `Best WR` to row 2 while Arena sorted by PR. Dec: Unified strict PR sort in SR, ARAM, Arena, PNG exports (`coreBuildSort.ts`); `Best WR` sits at natural PR pos (or `Popular · Best WR` row 1). Rej: Pin `Best WR` to row 2 in Arena (user rejected; natural PR pos more intuitive).

### ADR-005: 3-Tab Arena Structure Matching SR (`Draft | Builds | History`)
- Ctx: Tested 2-tab ARAM split-view (tierlist + build side by side). Dec: Separate `Draft | Builds | History` like SR; auto-switch `Draft` in Champ Select, `Builds` from Loading/In-Game. Rej: 2-tab split-view (stressful Champ Select should focus on draft/synergy only).

### ADR-006: Single-Border UI & Buy Order `Boots → Prismatics → Core → Situational`
- Ctx: Arena had double borders ("box in a box") and Boots below Core Builds. Dec: Max 1 border level (flat `divide-y` card rows; borderless Situational). Right col: `Boots → Prismatics → Core → Situational` (matches SR/ARAM + Arena rounds 2/3/4+). Skill Order left below Augments. Rej: Individual pills per boot/augment + boots at bottom (visual clutter, inconsistent w/ SR/ARAM).

### ADR-007: Deterministic `cellId` Trio Blocks Instead of `ORDER`/`CHAOS`
- Ctx: Queue `1750` returns 18 players in `myTeam` w/ `team: 1`, `subteamId: undefined`. Dec: `Math.floor(cellId / 3)` for 18 players (`15, 16, 17`), `Math.floor(cellId / 2)` for 16 players, strict solo fail-safe on unknown size. Rej: Live Client `ORDER`/`CHAOS` matching (mixes enemies into own trio).

### ADR-008: Clickable Header Status Button Synced w/ Settings Toggle
- Dec: Clicking header `Connected` / `Not connected` directly toggles `disableLeagueClientIntegration` (red `Integration disabled` state) & immediately unlocks mode switch.

### ADR-009: Exact Smart-Situational Filter (`Core && Built`)
- Dec: Hide situational item only if in displayed Core Build Paths **and** built live. Rej: Hide all built items from Situational (pure built situational items must remain visible below as confirmed).

### ADR-010: Neutral `Pick 1–3` Labels (Manual) vs True `cellId` Position (Live)
- Dec: Live Champ Select shows true `cellId` order + `YOU` badge; manual mode shows neutral `Pick 1 / Pick 2 / Pick 3` (no `Picking` pill), always computes synergy vs `index !== activeSlotIndex`.

### ADR-011: Context-Aware Arena Sort (No `1st%`, `Avg`, `A–Z`)
- Dec: 0 mates -> `Top-3 WR` only; $\ge 1$ mate -> `Best Pick | Synergy | Top-3 WR` w/ tooltips. `1st%` & `Avg` stay visible per row (no data loss).

### ADR-012: Remove Augment `Δ` Sort Button & `+X.X%` Delta Column
- Dec: `adjustedWr - baseWr` is strictly monotonic w/ `adjustedWr` for the same champ, so `Sort by Δ` == `WR`. Removed `Δ` button (`WR | PR`) + middle `+X.X%` col.

### ADR-013: Single Calibrated SR Model Without Presets or Custom Sliders (Stage 11)
- Ctx: 51k-match validation: `meta` sig worse than `balanced` ($p = 0.0035$ Holdout); raising `pickrateRefPct`/`metaPresenceBonus` worsens Log-Loss strictly monotonically. Dec: Replace all presets (`meta`, `balanced`, `pocket`, `custom`) + remove `CurveTuner.tsx` -> single canonical `CALIBRATED_DRAFT_PARAMS` (Stage 11: `CURRENT_CONFIG_VERSION = 4`; `main` since Stage 12 `8310617` / `v1.6.2`: **`CURRENT_CONFIG_VERSION = 5`**, `DEFAULT_MIN_PICKRATE_PCT = 0.5`, `riotApiKey` removed). Rej: Manual calibration sliders (users could accidentally degrade `0.28–0.43 pp` ECE engine).

### ADR-014: Conservative Temperature `1.00` & Keep `interactionDamping = 0.8`
- Ctx: `shadow_pure_prediction_opt` found $T = 1.0934$ Train, but Val slope already `0.9376` (Holdout `0.9060`). Dec: Round to `GLOBAL_LOGIT_TEMPERATURE = 1.00` ($1.0934 \times 0.9376 \approx 1.025$, no Holdout retuning), keep `interactionDamping = 0.8` alongside `1.33 / 1.13`. Rej: Drop `interactionDamping = 0.8` (`ShadowEvaluator` fitted weights *with* `0.8`; without it matchups/synergies sit $+24\,\%$ above optimum).

### ADR-015: Option A (UX-Safe) Rec Heuristics & `blindPickRiskWeight = 0.35`
- Ctx: `pure_opt` (all heuristics `0`) Holdout LL `0.68523` vs `full_opt` (`0.25%` / `-3.00 ELO` / `+0.25`) `0.68534`. Dec: Option A (`pickrateRefPct = 0.25%`, `lowPickratePenalty = 3.0`, `metaPresenceBonus = 0.25`) blocks `< 0.2%`-PR Champ Select outliers at `+0.0001` LL cost. Keep `blindPickRiskWeight = 0.35` (true `balanced` value on `main`; untestable in finished 5v5s).

### ADR-016: Always-On `30D Stabilize` (`blend30DaysBase = true`) w/ Passive Badges
- Ctx: `blend30DaysBase = true` improves LL significantly (Val `-0.00034`, Holdout `-0.00040`, $p = 0.0005$); triggers only `< 1,000` patch games. Dec: Lock `blend30DaysBase = true`; remove `LowSampleStabilizeBanner.tsx` & header toggle; keep passive `30D Blend`/`30D DATA` badges.

### ADR-017: No 5-Man Team-Comp Features in SR Winrate Formula
- Ctx: 11 objective 5-man features (Full-AD/AP vs Tanks, missing frontline, range, CC, healing, scaling) tested via L2 residual regression. Dec: Exclude from WR formula; UI callouts stay informational. Reason: All 11 individually & combined = pure noise (Val $p = 0.3813$, Holdout $p = 0.8171$); implicitly captured by 25 matchups + 20 synergies.

### ADR-018: Calibrated Game-Length Curve ($\gamma_t$) w/ $\alpha_t = 0, \beta_t = 1$
- Ctx: Module B showed `computeSmoothedScalingCurve` severely under-scaled Early (`0–20m`, slope `3.23–3.31`) & Late (`35+m`). Dec: Apply `SCALING_BUCKET_GAMMA = [4.6, 3.319, 0.327, 2.63, 2.844]` in logit space w/ fixed zero symmetry ($\alpha_t = 0$) & neutral anchor ($\beta_t = 1$). Rej: Empirical Late-Game $\beta_t \approx 0.4$ (neutral scaling would falsely look like enemy outscaling in UI graph).

### ADR-019: Strict Isolation of `tools/validation/` & Bun-Native Zero-Dep Stack
- Ctx: OOS validation must not alter `packages/core`, `apps/`, root manifests, or lockfiles. Dec: Isolated `@shakedown/validation` in `tools/validation/` (own `package.json`, `tsconfig.json`, `.gitignore`, `.env.example`), 0 external deps (`bun:sqlite`, `fetch`, `Bun.CryptoHasher`, `Bun.file`/`Bun.write`, `bun:test`), read-only import via `src/core-bridge.ts` + parity-checked `ShadowEvaluator` (`< 1e-12`). Rej: Root-workspace integration or native Node-SQLite addons (lockfile drift, Windows issues).

### ADR-020: Bounded 1-Hop Active Seeding (`depth=1`) w/ Platinum-Drift Guard
- Ctx: Pure `depth=0` League-V4 sampling hit mostly parked/inactive accounts w/o post-snapshot matches (`18,391` `depth=0` seeds -> `1,947` active = `10.6%`). Dec: Enqueue 9 other participants from accepted matches of active `depth=0` seeds as `depth=1` (`maxPerHopSeed = 2`, `INSERT OR IGNORE`, **no** `depth=2` recursion, **no** hops from `EMERALD IV`). Result: `25,278 / 29,805` `depth=1` active (`84.8%`), `EMERALD IV depth=1 = 0`. Rej: Unbounded graph crawl (snowball/ELO-cluster bias, Platinum drift).

### ADR-021: Train-Fit/Read-Only-Eval Split & 2-Stage `HoldoutGuardError` for `--unlock-holdout`
- Ctx: `bonus-analysis` required strict Holdout seal initially, then 1-time read-only Holdout confirmation w/o re-optimization. Dec: Refactor to `fitModuleBOnTrain`/`evaluateModuleBOnSplit` & `fitModuleCOnTrain`/`evaluateModuleCOnSplit`. Default `unlockHoldout: false` (throws on unlocked split); `unlockHoldout: true` on sealed split throws `HoldoutGuardError`. Only both true computes `holdoutConfirmation` once — provably bit-identical Train fits even w/ mutated Holdout. Rej: Separate Holdout script w/ copied logic (Val vs Holdout eval drift risk).

### ADR-022: Additive Shapley Slot Split (Module D) & 1-Time Riot Data Dragon Cache
- Ctx: Module D per-role validation needs double-count-free slot attribution; Module C needs real `tags` & `attackrange` (not guesses). Dec: Exact additive Shapley split (`direct lane = 1.0`, `cross = 0.5`, `duo = 0.5`, `base = 1.0`, $\sum_r \text{slotDiff}_r = z_{\text{total}} - \alpha_{\text{blue}}$, err $\le 4.44 \times 10^{-16}$) + 1-time Data Dragon `16.24.1` cache (`173` champs) at `data/<run-id>/ddragon-champions.json` w/ non-persisted offline fallback for unit tests.

### ADR-023: Non-Destructive SQLite Migration & `MIN_MATCH_DURATION_SECONDS = 600`
- Ctx: Live `data/patch-16-24/matches.sqlite` needed `depth`/`seed_depth` w/o data loss; commit `cdc0138` excluded 5–10m outliers. Dec: `PRAGMA table_info(...)` check before `ALTER TABLE` (old rows keep `DEFAULT 0`). `MIN_MATCH_DURATION_SECONDS` in `tools/validation/src/config.ts` (`cdc0138`) raised `300 -> 600` (`short_duration`: `1,548` dropped matches).

### ADR-024: Tab Order `Draft · Builds · Analysis · History`
- Ctx: Only 20–30s post-lock to set runes/spells; 5v5 `Analysis` is relaxed during Loading. Dec: Reorder `Draft · Analysis · Builds · History` -> `Draft · Builds · Analysis · History` (desktop header & mobile bottom nav); left = time-critical live tabs, right = evaluation tabs.

### ADR-025: Fullscreen Max-Widths & Bans Directly Under Pick 5
- Ctx: On 1920×1080/1440p+ `Draft` table stretched wide (gap between champ names & numbers); `mt-auto` stranded bans at bottom. Dec: Centered `max-w-[1060px] mx-auto w-full` for `Draft` toolbar + table; `BanRow` right below Pick 5 (`mt-3 pt-3 border-t border-white/[0.06]`).

### ADR-026: Native Canvas-2D PNG Exports & Unified Icon Buttons (`PngActionButtons.tsx`)
- Ctx: Old text buttons (`Copy PNG`, `Save PNG`) wasted space; stale `draftCardCanvas.ts` lacked real power curve; `Builds` lacked Discord export. Dec: Compact icon buttons (`CopyPngButton` w/ 1.5s emerald `✓` + `SavePngButton`), no screenshot libs; native 2× HiDPI Canvas-2D renderers (`draftCardCanvas.ts` w/ 2-color power curve, `buildCardCanvas.ts` 1-click Discord share).

### ADR-027: Local Live Runes & Summoner Spells via `127.0.0.1:2999` (No Riot API Key)
- Ctx: Off-meta rune/spell players falsely saw #1 rec in-game (e.g. Electrocute vs Phase Rush). Dec: Read `activePlayer.fullRunes` & `allPlayers[].summonerSpells` from existing local Live Client Data API (`127.0.0.1:2999/liveclientdata/allgamedata`) w/ locale-independent `rawDisplayName` mapping (DE clients OK: „Blitz“ → `SummonerFlash` → ID `4`).

### ADR-028: Balanced `5 / 7` In-Game 2-Column Grid w/ Collapsed Runes (`v1.4.1`)
- Ctx: In-game `Builds` overflowed vertically on 1080p (`Runes & Spells` + `Skill Order` stacked above items; 2-line top bar). Dec: Single-line `lg:flex-nowrap` control bar + balanced `5 / 7` grid (`max-w-[1360px]`) even when `runesExpanded === false` (left: `Runes-Chip → Skill Order → Starter/Boots`; right: `Core → Situational`), auto-wraps `grid-cols-1` below `< 1024px`.

### ADR-029: Empirical SR 3-Legendary Builds via Lolalytics `ep=build-itemset` (Stage 7B)
- Ctx: `builtBootSet3` + slot heuristics missed real 3-item combos (e.g. Malzahar `Blackfire Torch → Rylai's → Liandry's`). Dec: Direct `ep=build-itemset` (`itemSet3..5`), aggregate in exact buy order, exclude Mejai's (`3041`), enforce only real Riot shop `MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
- Rej: Artificial "pure-AP / pure-defense" pairing guards (censored real AP+HP hybrids). Additional Stage-7/8 rejections (`OG_Teil_04.md`):
  - Glass-cannon / pure-AP Slot-3 synthesis guard: symptom patching (same global `item3` multiplication error hit Lethality vs On-Hit Varus, AD vs AP Shaco, Tank vs AP Shyvana); fixed at root via `ep=build-itemset`.
  - Blindly force `>= 1` `ALT_STYLE` build: injects `0.2%` troll builds into Top 5 on mandatory-1st-item champs (Irelia BotRK, Ezreal Trinity, Rumble Liandry's).
  - `ALT` / `ALT STYLE` labels (Stage 8 Option A): too similar; replaced by minimal `#N` rank badges beside `Popular` / `Best WR`.

### ADR-030: Bayesian Prior `60` & `(≥1% PR || ≥300 Games)` for SR `HIGHEST_WR` (Stages 7–10)
- Ctx: Weak prior (`35`) let `0.4%`/40g outliers win; rigid `>= 1%` PR blocked valid high-sample builds on popular champs (e.g. Kai'Sa `0.994%` / 555g / `58.9%` WR). Dec: Bayesian prior `60`, tiered `minHighestWrGames` (`15/20/30`), `(rawWeight >= 0.01 || games >= 300)`, strict `round4(winrate) > round4(mostPopular.winrate)`.
- Rej (`OG_Teil_04.md`, `OG_Teil_05.md`):
  - `BAYESIAN_PRIOR_GAMES = 35` (too soft): let `0.4% / 40g` double-Lost-Chapter Malzahar (`Blackfire → Malignance → Rylai's` @ `70.0% WR`) & `80g` Ahri `Rabadon's 2nd` win.
  - `BAYESIAN_PRIOR_GAMES = 120` + `pickrate >= 0.015` / `games >= 40` (overcorrection): crushed valid `~1%` sleepers (e.g. Malphite `Thornmail → Sunfire → Frozen Heart`, `1.01% / 130g / 67.69% WR`).
  - Global floor `>= 0.8%` PR (Stage 10): replaced by `(rawWeight >= 0.01 || games >= 300)` (`apps/dataset/src/item-builds.ts:1129`) — blocks `40–150g` outliers w/o penalizing `300+`-game popular champs.

### ADR-031: Unified `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000` (Stage 9B)
- Ctx: Inconsistent `600`-game literals across scraper, resolver, draft badges, UI on Patch Day 1–2. Dec: Single exported `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000` in `packages/core/src/builds/itemBuilds.ts`, imported by dataset & frontend.

### ADR-032: Remove Enemy Cooldowns, Riot `spectator-v5` API Key, `INGAME` Tab & OP.GG Link (Stage 12)
- Ctx: Enemy Cooldowns needed external Riot API key (`spectator-v5`, 24h dev-key expiry), inflating maintenance & UI (`4` tabs). Dec: Delete cooldown engine (`packages/core/src/cooldowns/`), `riot_api.rs`, settings API key, `INGAME` tab, OP.GG link; consolidate `MatchBriefCard` in `Builds`; keep 100% local LCU + `127.0.0.1:2999`.

### ADR-033: Lv 1–11 Skill Sequences, Auto Anomalies & Clickable Alt Max Orders (Stage 12)
- Ctx: Lv 1–6 bar hides split-max paths (e.g. `3× Q → W Max`, `4/4/1` splits) & alt max orders w/ distinct WR. Dec: Parse `qwik.skill15` (11 levels), deterministic detection in `packages/core/src/builds/skillAnomalies.ts`, up to `3` clickable `skillMaxOrders` (`skillOrder.ts`) each w/ matching level sequence.

### ADR-034: Rich Tooltips via `static-game-data.json` (Stage 10)
- Ctx: Icon-only tooltips w/o gold/recipe/effect force Alt-Tab during buy phase. Dec: Recursive `from` components in `itemMeta`, full rune/shard descriptions in `runeMeta` (incl. 9 stat shards), cleaned `P/Q/W/E/R` details in `abilityMeta` from DDragon in `static-game-data.json` (`RichGameTooltips.tsx` + `ddragonMarkup.tsx`).

### ADR-035: Tauri v2 Auto-Updater w/ NSIS `currentUser` & Minisign Signing (Stage 13)
- Ctx: Manual swaps of portable `Shakedown.exe` from GH Releases caused friction/upload issues. Dec: `tauri-plugin-updater` + `tauri-plugin-process`, NSIS `installMode: "currentUser"` (no admin), `plugins.updater.windows.installMode: "passive"`, `createUpdaterArtifacts: true`, non-blocking startup check (`2500ms`), auto tag pipeline (`.github/workflows/release.yml`).

### ADR-036: Mandatory Tauri-v2 Alignment (`@tauri-apps/cli@2.13.1` ↔ `tauri-utils@2.10.4`, Stage 13B)
- Ctx: `@tauri-apps/cli@2.9.6` drifted from `tauri 2.12.7` / `tauri-build 2.7.6` / `tauri-utils 2.10.4` -> `__TAURI_BUNDLE_TYPE` patch errors, `STATIC_VCRUNTIME` deprecations, empty-password signer bug (`v2.9.3–v2.10.0`). Dec: Upgrade `@tauri-apps/cli@^2.13.1` & `@tauri-apps/api@^2.13.0`; explicit `"build": { "windows": { "staticVCRuntime": true } }` in `tauri.conf.json`.

### ADR-037: Winrate-Only Sidebar Cards (`Pick.tsx`) & Lane-Board Color Semantics
- Ctx: Individual draft scores on sidebar cards (`"50.17% WR · 53.16"`) cluttered sidebars; old enemy colors in `LaneBoardTable` unintuitive. Dec: Sidebars show `% WR` only (+ optional `30D` badge; full score breakdown in hover tooltip). `LaneBoardTable.tsx` moved first to strict team colors (`Blue`/`Red`), then Obsidian rework `v1.3.0` unified performance colors (`Emerald` = `+` / `Rose` = `-` both sides; `Blue`/`Red` in center `Lane 1v1`).

### ADR-038: Independent Dataset Role Shares in 5-Role Popover vs Team Inference on Auto Pills
- Ctx: Team-conditional inference inside 5-role popover hid real primary/flex roles (e.g. Dr. Mundo JGL beside Rengar/Ivern) as `—` (`0%`) exactly where users manually override inference. Dec: Auto pills on unlocked opponent tiles keep team-conditional inference (`opponentSlotRoleProbabilities()`); 5-role popover (`RoleProbabilitySelector`) always shows independent dataset shares (`statsByRole[r].games / totalGames`, `<1%` for `0 < share < 0.01`, `—` only at `0` games).

### ADR-039: Neutral Obsidian Role Pills (No Team Tints or Auto/Lock Color Jump)
- Ctx: Red opponent auto pills looked like warnings/errors & snapped gray on lock; blue flex dot on opponent portraits in `MobileTeamStrip` looked like ally-color leak. Dec: All role/prob pills (ally & opponent, auto & locked) use neutral Obsidian (`bg-white/[0.08] border-white/[0.16] text-zinc-100` active/locked, `bg-white/[0.03] border-white/[0.08] text-zinc-400` secondary). Blue/Red reserved strictly for team headers, accent lines, selection frames.

### ADR-040: One-Time `WelcomeDialog` w/ Dedicated Key (`shakedown_welcome_seen_v1`)
- Ctx: New users should grasp auto match flow, calibrated `50%` draft scores, & auto `30D` safety net in `< 10s` w/o resetting user settings. Dec: Dedicated `localStorage` key `shakedown_welcome_seen_v1` in `WelcomeDialog.tsx`; close (`Get Started`, `×`, `Escape`, backdrop) persists `true`; reopen via `Open Quick Guide` in `FAQDialog`.

### ADR-041: Locale-Independent `rawDisplayName` Substring Map + DE/EN Fallbacks (`live_client.rs`)
- Ctx: Non-EN League clients return localized `displayName`s (e.g. `„Blitz“` vs `„Flash“`); Unleashed Teleport (`S12_SummonerTeleportUpgrade`) & jungle-pet smites (`SummonerSmiteAvatar*`) use extended keys. Dec: Case-insensitive substring match primarily on `rawDisplayName` (`match_spell_key`), EN/DE fallback on `displayName` (`match_spell_display_name`).

### ADR-042: Two-Stage Loading Signal (`resolveEffectiveMatchPhase`) vs LCU `GameStart` Only
- Ctx: LCU often passes `GameStart` -> `InProgress` in `< 1s`, so polling misses `GameStart` & skips auto-switch to `Analysis`. Dec: Define `loading` via `LCU ∈ {GameStart, InProgress}` **and** (`liveApiOffline` or `gameTime <= 0.1` w/o `GameStart` event); `App.tsx` switches exactly `1×` to `Analysis` & `1×` to `Builds` per match.

### ADR-043: Lolalytics Qwik HTML (`/aram/build/`) vs `mega` Endpoints for Classic ARAM (`v1.5.0`)
- Ctx: Live tests proved `a1.lolalytics.com/mega/?ep=build-team` & `ep=build-itemset` silently ignore `queue=450` (even `lane=all`) and return Ranked SR data; no 170×170 ARAM matchup/synergy matrix exists. Dec: Exactly 1 req/champ to `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (`patch=30` for 30D), `requireEnemy: false`, `coreBuilds` from `builtBootSet3` + `item1`–`item5`; uncalibrated real ARAM WR w/o `removeRankBias(...)`.

### ADR-044: Strict Allowlist Incl. `3100–3140`/`3200–3230` & `queue.category == "CUSTOM"` (`v1.5.0`)
- Ctx: Blocklists let future rotating/tutorial modes on Map 11/12 leak through; Riot custom-games update gives positive `queueId`s (`3100–3140`, `3200–3230`) instead of `0`/`-1` & sometimes empty `queue.gameMode`. Dec: Strict allowlist in `game_mode.rs` adding `3100–3140` (SR Custom), `3200–3230` (ARAM Custom), `is_custom_game` (incl. `queue.category == "CUSTOM"`), `map.gameMode` fallback, custom ARAM on all maps (blocking `2400` Mayhem, `KIWI`, `480`, `490`, `830..=899`, `900`/`1900`, `1400`, `2300`, TFT).

### ADR-045: Unified 2-Tab ARAM Flow (`ARAM` | `History`) & Exact Client Order (`v1.5.0`)
- Ctx: ARAM Champ Select handles pick/swap & runes/spells simultaneously; re-sorting bench wastes seconds matching League Client visually. Dec: Classic ARAM (`450`, `720`) & Custom ARAM All Random (`3220`) merge Draft+Builds into `ARAM` + `History`; `AramTeamSidebar` (`myTeam`) & bench bar (`benchChampions`) mirror exact LCU client order (no re-sort; `Best` accent instead).

### ADR-046: Log-Odds-Centered ARAM Team WR, Continuous Skew Penalty & Counterfactual Bench Deltas (`v1.5.0`)
- Ctx: Uncentered Emerald+ WRs inflate teams to ~54%; unweighted dmg avg lets low-dmg tanks skew profile; static bench scores mismatched sidebar number. Dec: Raw-sum `damageProfile`, log-odds centering around `avgWinrate` (fallback `0.50`), continuous skew penalty (`0` up to `65%`, linear to `-2.0%` at `>= 85%`), real counterfactual swap deltas (`EstWR(swap) - EstWR(curr)`) on `localPlayerSlotIndex` w/ `balanceTag` (`+AP`/`+AD`) & `isBestPick >= +0.5%`.

### ADR-047: Custom Hybrids via `pickType` Instead of New Top-Level Mode (`v1.5.0`)
- Ctx: Custom SR All Random (`3120`) needs SR math w/ ARAM UX; Custom ARAM Blind/Draft/Tournament (`3200`/`3210`/`3230`) needs SR draft layout w/ ARAM data. Dec: Keep compact mode architecture + `LcuModeMeta.pickType` (`BLIND_PICK`, `DRAFT_MODE`, `TOURNAMENT_DRAFT`, `ALL_RANDOM`), derived signals (`isSrAllRandomMode`, `isAramManualPickMode`), shared `AllyChampSelectSidebarShell.tsx`; counterfactual swaps in `srAllRandomBench.ts` re-solve all 5 SR roles fresh (`role: undefined` on swapped slot).

### ADR-048: Fail-Soft ARAM Loading, `skillOrders` Isolation & EOG-Only History (`v1.5.0`)
- Ctx: New `v5/aram-*.json` can 404 before workflow run; `BuildsView`/`ChampionBuildsView` fall back to `Object.values(skillOrders).find(Boolean)` if role missing; `shouldReconcileHistory` polls `getMatchHistory()` every 20s. Dec: Decouple ARAM queries from SR `isLoaded()`/`isError()` (since `v1.6.2` also `AUX_QUERY_RETRY_COUNT = 3` + jsDelivr mirror); exclude ARAM skill orders from `staticGameData.skillOrders` (`disableStaticSkillFallback`); resolve ARAM W/L strictly via local `getEogStatsBlock()` (no LCU match-history poll).

### ADR-049: Skip Aggressive Refactoring (`"remove as much as possible"`) Pre-`v1.5.0`
- Ctx: Considered open cleanup prompt to trim code pre-release. Dec: Rejected for read-only dead-code audit. Keep defensive fallbacks (LCU, Lobby, 30D, Mirror, Post-Game reset, Fail-Soft UI) untouched; don't refactor cosmetic helper duplicates (4 small UI formatters) across 6 views right before live-tested release.

### ADR-050: Separate Logo Patch Release `v1.5.1` Instead of Overwriting Tag
- Ctx: New app logo (`1754×1646` → `1024×1024` via PowerShell `System.Drawing` + `tauri icon`) added after `v1.5.0`. Dec: Separate SemVer patch `v1.5.1` instead of force-pushing `v1.5.0` tag so Tauri-v2 auto-updater reliably updates `1.5.0` installs.

### ADR-051: Persistent `DraftContext.buildSelection` w/ Manual Lock Flags vs Local Signals (`v1.5.2`)
- Ctx: Local `createSignal(0)` in `BuildsView.tsx`, `AramDraftView.tsx`, `SrAllRandomView.tsx` reset on LCU tab switch (`select()`), `hydrateLiveTeams` (`resetBuildState()`), missing `manual*Selected` locks, and flickering Live-API misses across polls / Champ-Select→In-Game. Dec: Central `buildSelection` state in `DraftContext.tsx` (`apps/frontend/src/utils/buildSelection.ts`) w/ primitive identity key `${mode}:${championKey ?? "none"}:${role ?? "none"}`, `manualRuneSelected`/`manualSummonerSelected`, `selectedSkillMaxIndex`, `runesExpandedInGame`, `equals` memos, `updateView` guard in `LolClientContext.tsx`, `MAX_TRANSIENT_LIVE_FAILURES = 2` in `live_client.rs`. Rej: Patch `createEffect(on(...))` inside `BuildsView.tsx` only (unmounts on tab switch or `AramDraftView → BuildsView` still wipe local state).

### ADR-052: Full `DraftGap → Shakedown` Rebrand Keeping External URLs & Legacy Migration (`v1.5.2`)
- Ctx: Internal scopes (`@draftgap/*`), `DraftGapConfig`, `com.draftgap`, `Cargo.toml` (`name = "app"`), `localStorage` keys (`draftgap-*`), S3 fallbacks retained upstream names. Dec: Rename to `Shakedown` / `@shakedown/*` / `com.shakedown.app` / `shakedown` w/ 1-time read migration (`readMigratedStorageItem`) for `shakedown-config` & `shakedown-favourite-picks`. Intentional exceptions: active external URLs (`https://bucket.draftgap.com/datasets/v5`, `https://github.com/vigovlugt/draftgap`), OSS attribution (`README.md:68`), unchanged MIT `LICENSE` (`Copyright (c) 2026 Vigo Vlugt`). Rej: Blind find-replace of all `draftgap` strings (breaks live fallback URLs & license/attribution).

### ADR-053: jsDelivr Mirror, `retry: 3` & `staleTime: 30 min` for Aux JSONs vs `bucket.draftgap.com` (`v1.5.3`)
- Ctx: Live check: `bucket.draftgap.com` returns HTTP `404` for all 5 Shakedown-specific JSONs; `retry: 0` + `6000ms` timeout vs parallel `57.89 MB` raw / `10.14 MB` gzip `30-days.json` download (+ empty WebView2 IndexedDB after `com.shakedown.app`) stranded users in `"Item Builds Unavailable"`. Dec: `apps/frontend/src/utils/auxDatasetFetch.ts` w/ `AUX_MIRROR_DATASET_BASE_URL` (`cdn.jsdelivr.net/gh/Sicarignus/shakedown-companion@datasets/v5`, verified HTTP `200` on all 5 aux files), `15s`/`20s` timeouts, `console.warn` logging, `AUX_QUERY_RETRY_COUNT = 3`, `DATASET_STALE_TIME_MS = 30 * 60 * 1000`, `.catch(...)`-guarded `idb-keyval` persister, SR loading state, Retry buttons + `staticDataError` banner — 100% strict SR/ARAM separation. Rej: Fall back to SR builds in ARAM or ignore `staticGameData` errors (mode contamination / silently broken tooltips & runes).

### ADR-054: Consistent Skill-Sequence Matching (`full → first`) & Clickable `Alt Max` Selection (`v1.5.4`)
- Ctx: `extractEarlySkillOrder` picked single top 11-level seq from `qwik.skill15` independently of `skillMaxOrders[0]`, causing conflicting `Lv 1–11` paths under `Skill Max` on high-permutation champs (Shaco JGL `110,053g`, Kog'Maw MID `12,486g`, Urgot all 5 roles). Dec: Shared `packages/core/src/builds/skillOrder.ts` (`full` match `firstMax + secondHint`, then `first`, else `undefined`; Udyr `R`-first supported), optional `earlySkillOrder` per `SkillMaxOrderEntry` in `apps/dataset/src/item-builds.ts` (SR & ARAM), persistent `selectedSkillMaxIndex` in `buildSelection.ts`, clickable `Alt Max` pills + `Main` badge, legacy-dataset guard in `ChampionBuildsView.tsx` & `buildCardCanvas.ts`. Rej: Keep global top `skill15` row & change header text only (promotes weaker sequence over aggregated top max order).

### ADR-055: Separate `100 / 100` History Cap w/ `archivedStats` Lifetime Counters (`v1.5.4`)
- Ctx: Shared `200`-entry cap deleted older matches + their effect on `Overall`/`Favored`/`Underdog`; header lacked WR%; ARAM sessions could evict SR drafts. Dec: `MAX_HISTORY_ENTRIES_PER_MODE = 100` (SR & ARAM separate) + `StoredDraftHistoryV2` w/ `archivedStats` (`foldEntryIntoArchivedStats`, `pruneModeEntriesWithArchive`) -> exact lifetime WRs across `300+` games; UI shows `20` initial + `Show more`, compact KPI pills (`Overall`, `Favored ≥50%`, `Underdog <50%`), no `Expected WR`/`Ø Draft Score`/`X / 100` cap display (user excluded both). Rej: Keep `1,000+` match cards unbounded in DOM/storage (perf/clutter).

### ADR-056: `<Portal>` + `position: fixed` for Draft-History Lane Picker (`v1.5.4`)
- Ctx: `absolute top-full` lane picker inside `<div class="overflow-x-auto">` & `<article class="... overflow-hidden">` forced vertical scroll & clipped overlay on `Opp` row. Dec: SolidJS `<Portal>` w/ `position: fixed; z-index: 50`, `getBoundingClientRect()`, auto upward flip when tight below, viewport clamp (`ROLE_PICKER_WIDTH = 178`, `ROLE_PICKER_HEIGHT = 40`), closes on outside click, `Escape`, `scroll`, `resize`. Rej: Remove `overflow-x-auto` (clips 5-role grid horizontally on narrow windows).

### ADR-057: CDragon `lol.stringtable.json` as 4th Augment Description Cascade Tier (`v1.6.2`)
- Ctx: `v1/cherry-augments.json` has `600` augments (all empty `summaryDescription`), `cdragon/arena/en_us.json` only `225` (`115` use `1000+` offset IDs); `260` Kiwi/Mayhem/Arena augments incl. `Titan's Resolve` (`1001`, `ARAM_ImTheJuggernaut`) missing even on PBE. Dec: Fail-soft `https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json` (`139,980` entries) after `legacyById` $\to$ `legacyByName` $\to$ `summaryDescription` (`_summary` before `_tooltip`, `%i:...%` strip, careful smoothing of missing `@Key@` tokens). Coverage: `225/600` (`37.5%`) -> `576/600` (`96.0%`, `+351`).
- Rej: (1) PBE `arena/en_us.json` (live: `PBE legacy titan count: 0`). (2) Scrape Lolalytics HTML (live: `Titan's Resolve` absent as description text). (3) Leave `375/600` empty (users need tooltip text during 3-card in-game selection).

### ADR-058: Centralized `scalingCurve.ts` Utility w/ `<20m`–`35m+` & 50% Breakpoint Interpolation (`v1.6.0`)
- Ctx: Raw `"0-20"` bucket labels unclear until hover, duplicated inconsistently across `ScalingChart`, `PowerCurveCard`, `MatchBriefCard`, `DraftHistoryView`, `draftCardCanvas.ts`. Dec: Central `apps/frontend/src/utils/scalingCurve.ts` w/ fixed midpoints `[17.5, 22.5, 27.5, 32.5, 37.5]`, uniform X labels (`<20m` to `35m+`), linear-interpolated 50% crossings (`~XXm` marker + header badge). Rej: Per-chart local label strings (drift across live UI, history, PNG exports).

### ADR-059: Arena `Top-3` Win Definition (Rejecting `Top-2` / `Top-4`)
- Ctx: Arena WR = top-half lobby finish (`50.0%` baseline). Dec: **`Top-3`** exclusively (Patch `26.10`, Queue `1750`, 6×3, places `1–6`, baseline `50.0%`, avg `#3.5`). Rej: `Top-2` (legacy `2v2v2v2` 4-team); `Top-4` (legacy 8-team/16-player, still `~67–75%` on e.g. Blitz).

### ADR-060: No On-Screen Arena Augment OCR / Overlay / Overwolf SDK
- Ctx: `https://127.0.0.1:2999/liveclientdata/allgamedata` exposes no offered Arena augment or Prismatic anvil cards. Dec: Inline search (`/`, `Ctrl+K`, `Ctrl+F`) + rarity filter (`All · Prismatic · Gold · Silver`) in `ArenaBuildsView` (works on any monitor/display mode).
- Rej: (1) Overwolf Game Events SDK (bloat + external SDK dep). (2) Local capture + `Windows.Media.Ocr` + Jaro-Winkler fuzzy match (2nd-monitor panel or click-through transparent Tauri overlay): feasible (`0 MB` installer, `30–80 ms`, `1–2 Hz`/hotkey) but Borderless Windowed only (no exclusive fullscreen) and violates **Riot Developer Policy** banning Arena augment/item WRs in 3rd-party apps/overlays (blocks public release / Production API key).

### ADR-061: Full Arena Anvil Exclusion (Rejecting `Anvil-Cap (max 1)`)
- Ctx: Early iteration capped Anvil gamba paths (`220002`, etc.) at `1`/champ (`Boots → Anvil → Anvil`) to keep low-sample rows. Dec: Exclude all Anvil/Voucher placeholders (`220000–220011`) in `apps/dataset/src/arena.ts` + boot strip + cross-boot agg (`MAX_CORE_BUILDS = 15`, `>= 25g / >= 0.25% PR`). Rej: `Anvil-Cap (max 1)` (nobody wants "buy two random anvils" in `Core Build Paths`).

### ADR-062: No Automated Bi-Weekly Patch-Day-2 SR 5v5 Re-Calibration Workflow
- Ctx: Considered automated GH Actions run 2 days post-patch (`~100k` matches, Stage-11 refit). Dec: Keep Stage-11 weights static (`T = 1.00`, `0.85/1.33/1.13`, priors `180/500/1400`); update meta strengths via 2h `Update Datasets`.
- Stat rej: Thin/noisy Day-2 pair tables inflate `K_LANE`/`K_CROSS` (hurts days `5–14`); blind auto-deploy risks hotfix/B-patch/scrape outages + forces bi-weekly app releases (weights live in `packages/core`).
- Tech rej: 24h dev key expires (needs Riot Personal API key); `~1.4` calls/match @ `100 req / 2 min` (`~2,000 matches/h`) -> `100k` takes `~50–60 h` (> GH Actions `6 h` cap); tiny gain past `51k` (`-0.00308` Val vs `-0.00300` Holdout LL).
- Roadmap path: Lightweight `10k–15k` drift check (`~5–6 h`, day `5–7`) only after major system patches (`2–3×/yr`) via manual `workflow_dispatch`/local orchestrator w/ hard gate (`AUDIT PASSED`, Holdout LL gain $p < 0.01$, slope drift `< 0.90` or `> 1.10`); optional future `calibration.json` on `datasets` branch w/ Stage-11 code fallback.

### ADR-063: Obsidian Draft UI Choices (No "Pick Champion", Inline Accordion, English-Only, No `Draft Edge`)
- 1. No prominent "Pick Champion" button in breakdown (LCU auto-syncs; manual theorycraft row click stays in `DraftTable.tsx`).
- 2. Inline accordion (`DraftRowBreakdown.tsx`) vs right slide-over (no eye/context jump; fits narrow `1080×1920` portrait 2nd monitors).
- 3. English-only (`en_US`): removed language selector; `apps/frontend/src/contexts/UserContext.tsx:29, 105` hardcodes `language: "en_US"` (overrides legacy config).
- 4. No `140px` `Draft Edge` col w/ spark bars (distinct from `Draft Score` = $\text{Draft Score} - \text{Base WR}$, too wide for portrait; sorting on `champion`, `winrate`, `pickrate`, `draftScore` kept at `DraftTable.tsx:448-547`).

### ADR-064: Superseded Early Planning Proposals (Mayhem `2400` on Classic ARAM & "Skip Arena Entirely")
- (`OG_Teil_06.md`) (1) Run `ARAM: Mayhem` (`2400`/`KIWI`) on Classic ARAM data (hide runes/Exhaust, ignore augments): **not enabled** on `main` — `game_mode.rs:104` & `gameMode.ts:114` strictly block `2400`/`KIWI` as `unsupported` (Invariant #20; future options A/B in `07` §10 #9). (2) Drop Arena entirely (~20% reuse, Top-4/2v2 break, Prismatic/Anvil complexity): **superseded** — shipped Arena 3v3 (`1700/1710/1750`) in `v1.6.0–v1.6.2`.

### ADR-065: `tools/validation/` Isolation Outside `main` & Explicit Product Non-Goals
- (`OG_Teil_05.md`) Keep `tools/validation/` off `main` (on `exp/draft-validation` / `stash@{0}` -> lean prod repo, no core-refactor friction on research tests; `git ls-files tools/validation` empty on `main`). Non-goals: no in-game overlays, no CS/gold curves, no live teammate scouting (`"45% WR, Losing Streak"`), no React UI libs in SolidJS. *(Stage-10 `0.8%` PR floor rejection logged under `ADR-030`.)*

### ADR-066: No Mathematical `Current + 30D` Blending for SR/ARAM Builds & No Item↔Rune Coupling
- (`OG_Teil_04.md`) (1) Discrete snapshot switch (`currentPatch` vs `thirtyDays`) in SR/ARAM (`resolveRoleBuild` / `resolveAramBuild`), unlike Arena's `blendArenaBuildSnapshots`: (a) Lolalytics 30D already includes current patch (summing double-counts); (b) after Patch-Day-1 buff/rework (e.g. `Blackfire Torch` on Ahri), 30D blend promotes nerfed/old build for 2 weeks. (2) No DeepLoL-style item↔rune coupling (Lolalytics returns separate tables, not cross-table "items for Grasp vs Comet"; DeepLoL uses millions of raw Riot `match-v5` files).

### ADR-067: No `VS THIS COMP` / Adaptive Counter-Build Engine & Removed `CoreBuildPathStrip`
- (`OG_Teil_04.md`) (1) `VS THIS COMP` adaptive engine: pure-stat needs `~30,000` matchup reqs/patch, hits single-digit samples, suffers **selection bias** (defensive items like `Randuin's` bought behind vs `9/0` Yasuo -> low raw WR); hybrid constrained re-ranking (DDragon tags + live enemy items) also rejected by user. (2) Horizontal `CoreBuildPathStrip` + clickable core builds (Stage 5/6, removed Stage 7): Lolalytics lacks minute-level component stats -> showed arbitrary Riot `from[]` order (boots stuck between item 1 & 2) & wasted space. Ruby-Crystal-safe recipe (`evaluateItemRecipe`) stays in per-item hover tooltips only.

### ADR-068: Data Source & Riot API Model (Lolalytics vs `match-v5`/U.GG/OP.GG, Personal vs Production Key)
- (`OG_Teil_03.md`)
  1. Riot `match-v5` for draft stats: no agg WR/matchup/synergy endpoint (`1 req = 1 match`); Personal key (`20 req/s`, `100 req / 2 min`) caps `~70k req/day` (`~30k matches/day` w/ crawl) — too slow for `~173 champs × 5 roles × cross-lane pairs` per 14-day patch. Production key still needs 24/7 crawler, hundreds of GB DB, agg servers.
  2. U.GG / OP.GG: mostly direct lane matchups (Top vs Top). Lolalytics uniquely gives full 5v5 cross-role matchups, team synergies, game-length curves in `~1 min` workflow (accepted trade-off: unofficial JSON/HTML contract).
  3. Riot Production key / embedded key in `.exe`: Production needs custom domain w/ `riot.txt`, ToS/Privacy, backend proxy, `2–4 wk` review (GH repo URLs rejected). Personal keys in `.exe` get revoked. Public apps need server proxy (e.g. Cloudflare Worker, `100k req/day` free tier).
  4. Live Porofessor / OP.GG scraping: aggressive Cloudflare + HTML churn — too fragile live.

### ADR-069: Rejected Review & Cooldown Sub-Ideas (Spread Inflation, Time Decay, Pro-Jail, Cooldown Extras)
- (`OG_Teil_03.md`)
  1. Artificial SR draft spread inflation: critique that `52.55%` vs `51.35%` (`1.2 pp`) over 18 meta junglers was "too tight" came from DraftGap's unregularized `58–63%` double-counting (base + duo + 4 cross-lane matchups). One 5th pick moves a real 5v5 `~1–2 pp`, not `6 pp`.
  2. Exponential time decay for patch lag: Lolalytics lacks daily time series -> 30D fallback/blend (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`, `blend30DaysBase = true`).
  3. Lower base WR for "pro-jail" champs (e.g. K'Sante `46.5%`, Orianna `47.4%`): SoloQ sample beats manual down-weighting. *(Chronology: `~49%` base note predated Stage 11 fitting `0.850 / 1.064 / 0.904`, lifting Matchup/Base `0.80 -> 1.25`.)*
  4. Early cooldown sub-ideas (rejected pre-Stage-12 removal `ADR-032`): no ally cooldowns, summoner timers, auto key-spell detection, clickable countdown/audio pings, or extra stats (attack range / move speed).

### ADR-070: Rejected 5v5 Variance-Inflation Fixes & Historical `GLOBAL_LOGIT_TEMPERATURE = 0.55`
- Audit (`OG_Teil_02.md`, Patch `16.24.1`, `35.7k`/role, 30D `5.85M`/role): zero ally bias — 20-draft swap `(A,B)` vs `(B,A)`: `max|wrAB + wrBA - 1| = 2.22e-16` (`balanced`), `4.44e-16` (`blend30d`); role tier avg `49.900%–50.125%` (`16.24.1`) / `49.966%–50.034%` (30D). Legacy scale (`T = 1.0`, old weights, `300` random meta drafts `PR >= 1%`): mean `49.65–49.78%`, **SD `5.70–5.90%`** (30D `6.34%`, `>55%: 16–18%`, `>58%: 5.7–6.7%`). Var decomp (`Var = 26.73`, `Corr(Base, MU) = -0.048`): `Base 48.6%`, `Lane 1v1 22.5%`, `Cross-Role 20.1%`, `Duos 14.0%`. Selection-bias sim (`100` drafts, `balanced + blend30d`): `0` app picks `50.19%` → `1` top-3 `53.13%` → `2` top-3 `57.63%` → `5` greedy top-1 `68.86%` (max `78.81%`). `14:53` example (`GP/Sylas/Akshan/Aurora/Nami vs Darius/Shyvana/Xerath/Tristana/Blitzcrank`, `blend30d`): `57.53%` (`Base -3.63`, `MU +8.56` [`Sylas vs Shyvana` `+5.639` pts, `8,050g`], `Duo +2.60` [`Aurora+Nami` `+1.504` pts, `415g`]).
- Rej 3 audit fixes: (1) halve cross-role weights (`0.70–0.85 -> 0.30–0.45`), (2) boost pair shrinkage (`450/1500 -> 1000/3500`), (3) cut `interactionDamping` to `0.50` & relax `risk-level.ts` clamp `[0.5, 1] -> [0.2, 1]` — breaks `~50% Base / ~50% Interaction` (turns app into WR list on `0–4` sample).
- Interim pre-Stage-11 `GLOBAL_LOGIT_TEMPERATURE = 0.55`: strictly monotonic, `0` rank changes over `49` top candidates; `300`-draft mean `50.01%`, SD `3.02%`, `>55%: 4.3%`, `>58%: 0.7%`; `14:53` match `57.5279% -> 54.1624%` (`Base -2.01 · MU +4.73 · Duo +1.44`, sym err `0.000e+0`). Replaced empirically by Stage 11 (`T = 1.00`, `0.85/1.33/1.13`, `[0.5, 1]` clamp removed).

### ADR-071: No `"Show/Hide Off-Meta"` Toggle, Damage/Tempo Dedup, 3-Zone Lane Board & Standalone Repo
- (`OG_Teil_02.md`)
  1. No `"Show/Hide Off-Meta"` toggle (duplicated `MINIMUM PICKRATE` `All | 0.5% | 1% | 2%` in `FilterMenu.tsx`; explicit search still surfaces hidden picks).
  2. No standalone `TEAM DAMAGE PROFILE`, `DAMAGE PROFILE`, or `TEMPO & SCALING` insight cards in `DRAFT ANALYSIS` (damage bars permanent in both sidebars; tempo summary in `PowerCurveCard.tsx` header; frees width for 2 `KeyInsightsRow` cards, prevents `VEL'K... + THRE...` truncation; compact `VerdictBanner` warning only at `>= 65%` AD/AP).
  3. 3-zone Lane Board vs 9 mirrored numeric cols (`BASE | 5V5 MU | DUO | NET | LANE 1V1 | NET | DUO | 5V5 MU | BASE`, `45` competing numbers) -> `1` prominent `IMPACT` badge + subtle `Base · 5v5 MU · Duo` micro-row around central `LANE 1V1`.
  4. Standalone public repo (`Sicarignus/shakedown-companion`) vs forking `vigovlugt/draftgap` (forks fit upstream PRs only; clean history/Actions, unauthenticated `raw.githubusercontent.com`, unlimited free Actions mins, preserves `LICENSE` + attribution).

### ADR-072: Rejected Scoring Heuristics (`Sylas` Boost, `negBlend`, `bonusFloor`, PR Blend, `AUTO`) & Split SR Datasets
- (`OG_Teil_01.md`)
  1. Cross-map outlier boost (`|deltaLogit| > 0.08 && rel >= 0.7 -> 0.25 -> 0.75`): whack-a-mole for Sylas vs Malphite; replaced by structural role weights (`1.0 / 0.85 / 0.70`), `K_lane = 500` / `K_cross = 1400`, state-dependent `interactionDamping` (`1.0 -> 0.80`). *(Historical pre-fix: `Sylas Top vs Malphite Top` `17,254g, 54.41% vs 47.76% exp` lost 58% via `0.80×0.6563×0.80=0.42`; `Sylas Mid vs Malphite Top` `15,997g, 52.93% vs 47.02% exp` lost 86% via `0.20×0.8822×0.80=0.14`, ranks `#23`/`#78`.)*
  2. Piecewise `bayesRating > 0` / `bonusFloor` (`-(3.5 + 0.35 * min(25, PR))` hard kinks) & `negBlend = sigmoid(-x / 0.035)` (non-monotonic dip near `0`) -> `softplus` integral (`TRUST_SMOOTHING_LOGIT = 0.02`, $C^\infty$, strictly monotonic).
  3. Pickrate blend in `blend30DaysBase`: PR stabilizes `~20×` faster than WR Day 1 (`10,000` lane games, `2%` PR champ `200g`: WR `±3.5 pp`, PR `±0.14 pp`; `0` games already falls back to 30D).
  4. Overweighting global ban rates: mixes **frust-bans** (Yasuo `~26% BR @ 49.8% WR`, Zed `~23% BR @ 48.5% WR`, Morgana `~24% BR @ 50.5% WR`; `~90%` of champs `1–8%` BR). Kept mild via `effectivePR` + `banPresenceWeight = 0.35` (unlike PBI tierlists).
  5. Split SR datasets (`current-patch` w/o matchup/synergy matrices + `30-days` w/ full matrices) retained: base WR tracks buffs/nerfs immediately, kit counters stay stable across 2 patches, keeps sample size & small `current-patch.json`.
  6. `AUTO (1%)` pickrate option redundant beside `1%` -> `All | 0.5% | 1% | 2%` in `FilterMenu.tsx` (legacy migration `UserContext.tsx:54-76`).

### ADR-073: SR-Only Mastery Comfort Bonus (Client-Side Overlay, Local LCU, CDragon Difficulty Hill S-Curves)
- Decision: Keep calibrated SR core math (`packages/core/src/draft/*`) strictly frozen; apply `effectiveDraftScore = baseDraftScore + maxBonusPct(tier) * s(p, tier) * r(d)` solely as a client-side overlay in `DraftTable.tsx`. Source champion difficulty (`1 | 2 | 3`, missing/invalid defaults to `2` Moderate) from already-fetched CommunityDragon `tacticalInfo.difficulty` into `v5/static-game-data.json.champions[key].difficulty?` (0 extra HTTP requests), mapped to 3 canonical Hill S-curves (`p0=10k, n=1.5`: Tier 1 `K=45k, 1.5 pp`; Tier 2 `K=75k, 2.0 pp`; Tier 3 `K=120k, 2.6 pp`). Simplified to an `On / Off` toggle (`masteryComfortEnabled: boolean`, default `true`, aligning w/ `ADR-013` single-calibrated-model philosophy; migrates legacy `masteryComfortPreset`). Applies across all visible SR roles without an off-role `0%` cutoff so autofilled mains retain bounded comfort (visibility stays governed by `minPickratePct` / search). Recency rust decay uses `7d` grace → exact `0%` at `180d` (`(1 - u)^2`). Use local LCU endpoints via Rust IPC (`mastery.rs`) w/ `reqwest::Url` RFC-3986 `%20` query encoding (zero new Cargo deps), cached multi-account summation + `mutedChampionKeys?` (`shakedown-mastery-accounts-v1`), and non-invasive `MasteryOnboardingBanner`. Remove the SR `DraftTable` Draft Score hover tooltip to avoid obstructive popups while scanning; place the full Score Summary, Factor Breakdown, Mastery Detail (incl. `unplayed`, `below_threshold`, `inactive`, `muted`, `disabled` via `MasteryComfortStatus`), and Matchups/Synergies inside flat hairline-divided `DraftRowBreakdown.tsx` (retaining inline `+X.X%` badge strictly for `bonusPct >= 0.05` and keeping `ScoreBreakdownTooltip.tsx` for `Pick.tsx`, `SummaryCards.tsx`, and `DraftHistoryView.tsx`). During live SR Champ Select (`!isSrAllRandomMode`), selecting a non-local ally slot routes via `resolveActiveDraftMasterySource` to ephemeral RAM-only teammate mastery (`fetch_mastery_by_puuid`, max 4, once per session+`puuid`, zero `localStorage`, zero scouting stats, anonymized `puuid` & opponents -> `+0.0%`, ignores user mute list). Decouple `Favorites Behavior` (`showFavouritesAtTop: false` `Highlight Only` default in `v6`) from `Mastery Comfort`.
- Rejected alternatives: (1) Modifying `packages/core` `scoring.ts`/`suggestions.ts` (violates Invariant #1, leaks personal mastery into objective match analysis/history); (2) Riot API key remote mastery endpoints (violates Invariant #14); (3) Fetching mastery inside 500ms Champ Select poll loop (violates Invariant #15, adds LCU load); (4) Lolalytics `header.topWin - header.wr` `skillcapDeltas` (suffered patch-WR distortion and cross-role inversions like Sion Jgl `+0.3%` vs Mid `+1.7%`; replaced by official CDragon `tacticalInfo.difficulty`); (5) 4-way strength presets & hard off-role `0%` cutoff (extra tuning noise vs single canonical curve; stripped autofilled mains of comfort even when explicitly searched/visible); (6) Draft Score hover tooltip in `DraftTable` (obstructed row scanning and hid sub-threshold mastery); (7) Adding `reqwest` `"query"` feature (adds `serde_urlencoded` to `Cargo.lock` vs reusing already-bundled `url` crate).

### ADR-074: Frontend SR Pick-Order Derivation, Swap-Safe Slot Re-Sync & RAM-Only Teammate Names
- Decision: Derive real-time SR ally pick order (`0..4`) strictly in the frontend (`resolveAllyPickOrder` in `lcuPickOrder.ts`) from `session.actions` (`type === "pick"`) with ascending `cellId` fallback, leaving Rust `normalize_champ_select_session` (`game_mode.rs`) preserving raw `myTeam`/`benchChampions` client order (Invariant #20). Enrich visible SR `myTeam` `gameName`/`tagLine` in `main.rs` (`enrich_sr_my_team_names`) strictly in RAM using existing capped `summoner_cache` (64 entries) and `state.local_summoner` (zero new crates; skips `HIDDEN` & empty/zero identity). Track `prevSrAllyCellIds` per session in `LolClientContext.tsx`; when a slot's `cellId` changes, pass `resetManualRole: true` to `syncLcuSlot` and clear `dismissedClientKeys` so manual role overrides and dismissals never leak onto the swapped-in player, keep champion trades (`same cellId`) intact, suppress spurious `activeAllyPick` focus jumps on swaps (`!anySrSlotSwapped || firstTime`), and follow local focus only when the user's own ally pick slot was selected (`computeNextSelectionAfterPickOrderSwap`). Bind `liveSrAllySlots` in pick order using a sorted order-independent `sessionKey` so swaps re-bind teammate mastery with zero extra IPC fetches. Never persist teammate names/`puuid`/`cellId` to `localStorage`, IndexedDB, or `DraftHistory`.
- Rejected alternatives: (1) Re-sorting `myTeam` inside Rust `normalize_champ_select_session` (breaks raw client order for ARAM/Arena/`3120`, violating Invariant #20); (2) Persisting teammate names in `DraftHistory` or `shakedown-mastery-accounts-v1` (violates RAM-only privacy boundary); (3) Using `myTeam` array index as pick order (stale on accepted Pick Order Swaps, causing wrong slot/mastery/ban alignment); (4) Bypassing `nameVisibilityType === "HIDDEN"` (violates Riot Solo/Duo anonymity).

### ADR-075: Unified SR `ChampionDetailBreakdown`, Raw Inline SVG Sparkline, Phase-Clutter Removal, Summoner Spell Tooltips & Table Alignment
- Decision: Unify SR Pick (`DraftRowBreakdown.tsx`), Ban (`BanTable.tsx`), and Analysis modal (`ChampionDraftAnalysisDialog.tsx`, `max-w-[760px]`) onto one flat hairline 4-zone `ChampionDetailBreakdown.tsx` (max 1 border level, Invariant #7) w/ fixed Ally-Left / Opponent-Right columns (`targetTeam: "ally" | "opponent"`), left-to-right KPI header matching table order (incl. `Ban Rate` w/ 30D fallback), tightly coupled 4-factor grid (`Base`, `Matchups`, `Synergy`, `Blind Pick`), and inline SVG `ChampionScalingSparkline.tsx` (`vector-effect="non-scaling-stroke"`, HTML-positioned labels/dots/hover tooltip for zero text distortion, raw unshrunk WR per Invariant #4, `current-patch` gated by `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000` & `MIN_CURVE_BUCKET_GAMES = 50` else `30D`). Keep written-out `Early / Mid / Late` phase numbers strictly inside `Analysis` `PowerCurveCard.tsx`; drop them from `MatchBriefCard.tsx`, `draftCardCanvas.ts`, and `ChampionDetailBreakdown.tsx`. Extend `StaticSummonerSpell` (`packages/core/src/builds/types.ts`) and `apps/dataset/src/static-game-data.ts` w/ optional `description`/`cooldownBurn` while shipping `FALLBACK_SUMMONER_SPELLS` (`1/3/4/6/7/11/12/13/14/21/32`) inside `RichGameTooltips.tsx` so `RunesAndSummonersSection.tsx` (all 3 spell-icon sites across SR/ARAM/SR All Random) renders rich tooltips immediately. Fix SR `DraftTable`/`BanTable` numeric header drift by moving `InfoTooltip`/sort arrows before right-aligned labels + widening columns (`BanTable` `min-w-[536px]`, Title Case `Ban Value`). Move `ArenaDraftView.tsx` sticky header inside the scroll container, share responsive CSS-grid templates (`ARENA_GRID_NO_SYN`/`ARENA_GRID_WITH_SYN`) between header & rows, switch headers to Title Case, and show `Pickrate` only (leaving `banrate` intact in `Arena.ts` & dataset scraper).
- Rejected alternatives: (1) Per-row Chart.js canvas in Pick/Ban tables (heavy DOM/mount cost vs lightweight SVG sparkline); (2) Applying Bayesian shrinkage to displayed per-champion gametime WR (violates Invariant #4); (3) Keeping `50.00`-normalized repeated-icon `ChampionSummaryCards`/`MatchupResultTable`/`DuoResultTable` inside `ChampionDraftAnalysisDialog` (diverged from Pick/Ban mental model and broke Gestalt pairing); (4) Removing `banrate` from `ArenaChampionStats` / scraper (unnecessary dataset schema break); (5) Relying solely on next dataset update for summoner spell tooltips (leaves current cached datasets without tooltips); (6) Modifying `packages/core/src/draft/*` (violates Invariant #1).

### ADR-076: Probabilistic SR Flex-Pick Role Weighting via Pure Wrapper (`flex-weighting.ts`) & Target-Secant Projection
- Decision: Keep all 5 frozen SR core math files (`scoring.ts`, `calibration.ts`, `analysis.ts`, `risk-level.ts`, `analysis-view.ts`) at 0 changed lines (Invariant #1) by adding pure wrapper `packages/core/src/draft/flex-weighting.ts` (`FLEX_MIN_COMP_PROB = 0.05`, `FLEX_MAX_COMPS = 6`, matching `analyzeDraft` parameter order `(dataset, fullDataset, pairs, config?, options?)`). Filter `requireFreeRole` on raw un-capped `getTeamComps` output before normalization, thresholding, and capping. Strip `hoveredEnemyKeys` and merge identical resulting maps via `serializeCompKey` (`stripAndMergeWeightedComps`) so enemy hovers remain `0.000000000` invariant (`BUG-075`). On `1×1` single-pair inputs, bypass consolidation directly to `analyzeDraft` (bit-identical, zero overhead). On multi-pair inputs, linearly average `winrate`, `observedWinrate`, `draftScore`, and `breakdown`, set `totalRating = logitToRating(logit(winrate))` (preserving `ratingToWinrate(totalRating) * 100 === draftScore`), and apply exact target-secant projection for `focusChampionKey` (mapping averaged slot percentage-point contributions back into synthetic Elo ratings, with factor `2` canceling `/ 2` for duos) so unmodified `getSlotScoreBreakdown` (`ScoreBreakdownTooltip.tsx`) and `extractRoleThreatDetails` (`bans.ts`) reconstruct exact additive sums to `< 1e-12`. Drive `allyLiveDraftAnalysis` and `opponentLiveDraftAnalysis` from one shared `liveDraftCompPairs` memo (flipped pairs for exact Invariant #12 symmetry even on rank-6 ties, symmetric unordered tie-break in `combineWeightedTeamCompPairs`), guarded by `1e-9` structural `equals` comparators in `DraftAnalysisContext.tsx` so 500ms LCU polls do not trigger recomputation. Keep `allyDraftAnalysis`/`opponentDraftAnalysis`, `Analysis`, `History`, `MatchBriefCard`, and `3120` untouched; sidebars and `Pick.tsx` switch to live scores only when `currentDraftView().type !== "analysis"`.
- Rejected alternatives: (1) Editing `analysis.ts` or `ScoreBreakdownTooltip.tsx` directly (violates Invariant #1 and frozen consumer isolation); (2) Using single-argmax `comps[0][0]` for picks while multi-role pills display e.g. `JGL 55% · TOP 36%` (created severe Top misranking on Sion flex: Gwen `#6 -> #3`, Fiora `#10 -> #5`, Anivia `#2 -> #10`); (3) Filtering `FLEX_MAX_COMPS = 6` before `requireFreeRole` (drops valid free-role ban comps sitting beyond index 6); (4) Independently evaluating `combineWeightedTeamCompPairs(ally, opp)` and `(opp, ally)` (risks asymmetric rank-6 tie selection violating Invariant #12); (5) Rendering separate rows per role in `ChampionDetailBreakdown` (clutters panel and breaks 1-row-per-champion Gestalt).
