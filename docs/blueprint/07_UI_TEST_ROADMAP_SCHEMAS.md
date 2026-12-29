# 8. UI/UX, Design-System & Interaktionslogik

## 8.1 Design-Tokens & Obsidian-Dark-System
* **Design-Philosophie:** „Obsidian Calm & Instant Signal“ (Mac/Linear-Stil), maximal **1 Rahmen-Ebene** („keine Box in einer Box“), klare typografische Hierarchie (`Inter` + `tabular-nums`, große Primär-WR rechts, dezente Sekundär-Stats darunter).
* **Obsidian-Oberflächen-Tokens:**
  * Canvas: `#090A0E`
  * Surface / Panels: `#101218`
  * Elevated Cards / Buttons: `#171A23`
  * Active / Hover: `#1F2430`
  * Hairlines: `white/[0.06]` (Standard) / `white/[0.11]` (hervorgehoben)
* **Farb-Tokens (Tailwind v4):**
  * Positiv / Synergie $\ge +1.5\text{ pp}$ / Connected / Equipped: `emerald-400` / `emerald-500`
  * Negativ / Anti-Synergie $\le -1.5\text{ pp}$ / `Integration disabled`: `rose-400`, `bg-rose-500/10 border-rose-500/30`
  * Neutral / Sekundär: `zinc-400` / `zinc-500`
  * Aktiver Fokus-Rahmen (Manual-Slot): `border-violet-400/50`
  * Unowned (ARAM Bench-Bar): `grayscale opacity-45` + Schloss-Icon + Tooltip `Not owned`
  * Einheitliche neutrale Rollen-Pills (`Pick.tsx` & `RoleProbabilitySelector`, Ally & Opponent identisch): Aktiv/Gelockt `bg-white/[0.08] border-white/[0.16] text-zinc-100 hover:bg-white/[0.12]`, sekundäre Flex-Pill `bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]`
  * Typografie (`index.css`): `--font-brand: "Oswald", sans-serif` **ausschließlich** für `SHAKEDOWN`-Wortmarke im Header; alle übrigen Texte `Inter, "Segoe UI Variable", system-ui, sans-serif` in Sentence/Title Case mit `tabular-nums` für numerische Werte.
  * **`index.css` Tailwind `@theme` Aliases (`apps/frontend/src/index.css:5-29, 75-82`):** `--color-canvas: #090a0e`, `--color-surface: #101218`, `--color-elevated: #171a23`, `--color-active: #1f2430`, `--color-ally: #3b82f6`, `--color-opponent: #ef4444`, `--color-winrate-shiggo: #f87171`, `--color-winrate-meh: #fda4af`, `--color-winrate-okay: #e5e7eb`, `--color-winrate-good: #10b981`, `--color-winrate-great` / `volxd: #34d399`, `--font-brand: "Oswald", sans-serif`, `--font-sans`/`header`/`body: Inter, "Segoe UI Variable", system-ui, sans-serif`.
  * **`Dialog.tsx` Modal Styling (`apps/frontend/src/components/common/Dialog.tsx:27, 46`):** Overlay uses `bg-black/65 backdrop-blur-sm`; content uses `rounded-2xl bg-[#14171E] border border-white/[0.11]`. *(Perf note: `backdrop-blur-sm` is used **only** in open dialog overlays, never persistently in the main window.)*
  * **Responsive Breakpoints & Collapse Animations (`useMedia.ts:6-7`, `App.tsx:883-907`, `TeamSidebar.tsx:38-51`, `MobileTeamStrip.tsx:183, 287, 345-361`):** `isMobileLayout = "(max-width: 1179px)"` (`< 1180px`, auto-switches `1080×1920` portrait monitors) and `isPhoneLayout = "(max-width: 767px)"`. On `History`, both `TeamSidebar` and `MobileTeamStrip` hide (`!isHistoryTab()`). In-game `Builds` collapses both (`shouldCollapseTeams = isBuildsTab() && isInGame() && !showTeamsInGame()`): `TeamSidebar` via `transition-[width,opacity,transform] duration-300 ease-out` (`w-0 opacity-0 pointer-events-none -translate-x-4 / translate-x-4` ↔ `w-[184px] min-[1440px]:w-[214px] opacity-100 translate-x-0`); `MobileTeamStrip` via `transition-[max-height,opacity] duration-300 ease-out` (`max-h-0 opacity-0` ↔ `max-h-44 opacity-100`), side-by-side from `min-[900px]:flex-row` (2 rows below), `w-8 h-8` pick slots, bans `hidden sm:flex` (`w-5 h-5`).

## 8.2 Layout-Spezifikationen
* **SR `Draft`-Tab & `TeamSidebar`:**
  * Zentrierter `max-w-[1060px] mx-auto w-full`-Wrapper für Toolbar und Tabelle (konstante Augen-Scan-Distanz von Fenstermodus bis 4K).
  * `TeamSidebar`: Breite `w-[184px] min-[1440px]:w-[214px]`; `BanRow` klebt direkt unter Pick 5 (`mt-2.5 pt-2.5 border-t border-white/[0.06]`) statt am unteren Fensterrand.
  * Sidebar-Karten (`Pick.tsx`, `min-h-[86px]`): **Winrate-only** (`% WR` + optionales `30D`-Badge; per-Champ Draft Score entfernt, voller Score-Breakdown nur im Hover-Tooltip `ScoreBreakdownTooltip`). Opponent-Auto-Pills (ungelockt): `flex-nowrap`, max. Top-2 (`>= 10%`); gelockt identisch zu Ally (`[ Role 🔒 ] + [ ↕ ]`). `RoleProbabilitySelector` (`placement="bottom-end"` rechts) zeigt unabhängige Dataset-Anteile (`—`/`<1%`/gerundet `%`) und `Reset to Auto Role`. *(Click-to-unlock location: inline `visibleOpponentAutoPills` disappear on lock at `Pick.tsx:744-825`; the click-to-toggle unlock `isLockedHere() ? undefined : role` sits **inside** `RoleProbabilitySelector` at `Pick.tsx:137-143` beside `Reset to Auto Role`.)* `MobileTeamStrip.tsx` nutzt ebenfalls `bottom-end` für Opponent und einen neutralen `bg-zinc-200`-Flex-Punkt.
  * `FilterMenu.tsx`: `w-[260px] bg-[#171A23] border-white/[0.11] rounded-xl shadow-2xl p-3.5 z-50` (`bottom-end`, Default `minPickratePct = 0.5`); kein `Draft Edge`, kein `Include Hovers`-Toggle (Hovers immer `true`), kein `Open Analysis` im Slot-Menü.
  * Aufklappbares Inline-Breakdown (`DraftRowBreakdown.tsx:15, 22, 34-35`) direkt in der Tabellenzeile mit getrennten Oberflächen-Karten (`Matchups vs. Opponent` / `Synergies with Ally`) und `Low sample`-Pill (`LOW_SAMPLE_GAMES = 1000`, `neutralThreshold = 0.05`, `DivergingDeltaBar` renders bars for `|delta| > 0.02`).
  * **Granular `30D` Draft Badges (`stabilize.ts`, `Stabilized30DBadge.tsx`, `DraftTable.tsx:743`, `Pick.tsx:722`):** `getLowPatchSampleStabilizeInfo` shows amber `30D` badge only when `blend30DaysBase === true && currGames < 1000 && fullGames > 0` (`"Low current-patch sample (X games < 1,000) — stabilized with 30D data (Y games)"` or `"0 games on current patch (< 1,000) — using 30D data (Y games)"`).
* **SR `Analysis` — 4-Block Layout, `LaneBoardTable.tsx` & `KeyInsightsRow.tsx`:**
  * Container `max-w-[1200px] mx-auto w-full px-5 py-5 space-y-5`: (1) `VerdictBanner` (`8px` split bar w/ `50%` notch, width clamped `[20%, 80%]`; `Even` pill within `±0.2%`; flat `divide-x` factors `Base Strength`, `5v5 Matchups`, `Team Synergy`, `Blind Risk` only when `|blindDelta| >= 0.05`; `30D Blend` pill; amber damage warning only when `damageAlert.isSkewed` [`>= 65%`]; ghost buttons `Update Saved` [loaded history entry], `Save Draft`, `CopyPngButton`, `SavePngButton`), (2) `KeyInsightsRow` (2-col `grid-cols-1 md:grid-cols-2`: `Top Matchup Edge` [`Best Edge`/`Biggest Threat`] + `Synergy Spotlight` [`Top/Weakest Ally/Enemy Duo`]), (3) `PowerCurveCard` (`PowerCurveCard.tsx:104`: `h-[224px]`, fallback `h-[180px]`; header appends `· Peak …`/`· Best …` when `breakpoints.length === 0`) + `LaneBoardTable`, (4) `FullMatrixAccordion` (collapsed by default, filter `"all" | "lane" | "cross"`, sorted `|delta|` desc, `LOW_SAMPLE_GAMES = 1000`, `DivergingMatchupBar`/`DivergingSynergyBar` for `|delta| > 0.02`).
  * Net-Impact-Pill und `Base · MU · Duo`-Sub-Metriken nutzen seit `v1.3.0` auf beiden Team-Seiten einheitlich `Emerald` (`> +0.05`) / `Soft Rose` (`< -0.05`) / Neutral (`zinc-300`); die Center-Spalte `Lane 1v1` nutzt `Blue` (links = Ally edge) / `Red` (rechts = Enemy edge) mit aktuell Unicode `◀`/`▶` (`BUG-034`).
  * `KeyInsightsRow.tsx`: Dynamisches Label `Weakest Ally Duo` / `Weakest Enemy Duo` bei negativem Synergie-Delta.
* **SR `Builds`-Tab (Pre-Game vs. In-Game-Reflow):**
  * Obere Steuerleiste auf Desktop einzeilig (`px-2.5 py-1.5 flex-wrap lg:flex-nowrap items-center justify-between gap-2`) inkl. kompakten Ally-Chips (`h-7 px-2 py-1`, `w-5 h-5`, `truncate`), Rolle, Games (`hidden xl:inline` auf dem Wort `games`), `30D Data`, `CopyPngButton` / `SavePngButton`, Suchfeld (`w-28 sm:w-36 xl:w-44`) und `Show Teams` (keine separate Champion-Header-Zeile mehr).
  * Pre-Game (`runesExpanded === true`, `max-w-[1260px]`): `xl:col-span-5` links (`Runes & Spells` + `Skill Order`), `xl:col-span-7` rechts (`Starter/Boots/Support` + `Core Build Paths` + `Situational`).
  * In-Game (`runesExpanded === false`, `max-w-[1360px]`, `py-3 space-y-3`): Balanciertes `5 / 7`-Grid (`lg:col-span-5 space-y-3` links: kompakter einzeiliger `Runes & Spells`-Chip `py-2.5 px-3.5` ohne `h-full` mit `Equipped`/`Recommended`-Badge $\to$ `Skill Order` inkl. `Lv 1–11`, Anomalie-Badges `{n}× {cand} → {firstMax} Max` / `2× {slot} @ LV3` & klickbaren Alt-Max-Order-Buttons $\to$ `Starter & Boots` in `sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-3` + ggf. `Support Upgrade`; `lg:col-span-7 space-y-3` rechts: `Core Build Paths` mit `HIGHEST_WR_BADGE_TOOLTIP` und `py-2`-Rows $\to$ `Situational (4th / 5th)` als schlankes `grid-cols-2 sm:grid-cols-3 gap-2`-Horizontal-Tile-Grid mit `32×32`-Icons). Unter `< 1024px` (Portrait) automatischer Umbruch auf `grid-cols-1`.
  * **`MatchBriefCard.tsx` (`:44, :467`) & Standalone Builds Picker (`BuildsView.tsx:735-1070`):** Chart height raised from `h-[62px]` to **`h-[78px]`** for `<20m–35m+` X-axis labels and `~XXm` breakpoint tags (plus compact breakpoint badge beside `Early → Late`); collapse state persisted under `MATCH_BRIEF_COLLAPSED_STORAGE_KEY = "shakedown-match-brief-collapsed"`. Stage-10 `ChampSelectBuildsView.tsx` (`max-h-[calc(100vh-290px)] overflow-y-auto`, `"Search any champion..."`) is now `BuildsView.tsx` without `max-h` scroll container (`grid-cols-[repeat(auto-fill,minmax(82px,1fr))]` page scroll, 24-champ cap removed, placeholder `"Search champion…"`, count pill, clear `×`, mount autofocus, `← All (N)` button).
  * **`showFavouritesAtTop` & `allAlliesLocked`:** `UserContext.tsx:26, 106-109` defaults `showFavouritesAtTop: true` while preserving explicit saved `false` (`typeof ... === "boolean"`). `allAlliesLocked` (`LolClientContext.tsx:689-711`, `App.tsx:252-317`) checks `checkedAllyTeam.length > 0 && hasAllAllyPickActionsCompleted && checkedAllyTeam.every(...)` (Arena allows Bravery on completed action; SR requires `champId > 0`); when `ownLocked && everyAllyLocked` are both true on first trigger, `App.tsx` sets both `autoSwitchedBuildsSeq` and `autoSwitchedAllAlliesBuildsSeq` together to prevent double firing.
* **Erststart-Modal (`WelcomeDialog.tsx`):**
  * `max-w-[520px] rounded-xl bg-[#14171E] border-white/[0.08] p-6`, zeigt seit `v1.5.2` das neue `shakedown-logo.png` (`w-9 h-9`) im Header neben `Welcome to Shakedown`, 4 Punkte (`Zero Setup, Auto-Sync`, `Automatic Match Flow`, `Real Win Probabilities`, `Automatic 30D Safety Net`), persistiert via `shakedown_welcome_seen_v1`, wiederaufrufbar über `Open Quick Guide` im `FAQDialog.tsx`.
* **SR `Draft History` & `ARAM History` (`DraftHistoryView.tsx`, Rework `v1.5.4`):**
  * Header-Bar: Titel, Unterzeile (`X saved drafts` + optional `Y pending`, bewusst ohne `X / 100`-Cap-Anzeige), 3 kompakte KPI-Pills (**Overall**, **Favored ≥50%** blau, **Underdog <50%** rot — jeweils **`%` prominent** + `W–L`, ohne `Expected WR` / `Ø Draft Score`; ARAM zeigt kompakt nur `Overall`), `Clear All`.
  * SR-Lane-Zellen (`HistoryLaneCell`): `3px` left result bar (`emerald`/`rose`/`amber`/`zinc-600`), 5-col grid (`TOP → JGL → MID → BOT → SUP`), compact breakdown row (`Base · MU · Duo`, optional `Blind` when `|delta| >= 0.05`), **no** duplicate `<RoleIcon>`s inside the 10 `HistoryLaneCell` boxes; eigener Champion trägt dasselbe Sky-Blue-Highlight (`border-sky-400/45 bg-[#121B2B]`) + kompaktes `You`-Pill wie `AramTeamChipRow`.
  * Lane-Picker-Overlay: `<Portal>` mit `position: fixed; z-index: 50` (kein Clipping, kein Scrollbalken), Flip nach oben bei wenig Platz unterhalb.
  * Pagination: initial **`HISTORY_PAGE_SIZE = 20`** Einträge + `Show more (X of Y)`-Button.
* **Arena `Draft`-Tab (`ArenaDraftView.tsx`):**
  * Links: `ArenaTrioSidebar` (3 Slots + `Bans (N)` Multi-Row-Grid).
  * Rechts/Mitte: Vollbreite Obsidian-Tabelle (`#`, Champion + Tier + `30D`-Tag + Per-Mate-Chips, `Syn Δ`, `Top-3 WR`, `1st %`, `Avg`, `PR / BR`, `Build →`).
  * Sort tooltips (`SORT_TOOLTIPS`): `Best Pick` (*"Overall trio recommendation — combines the champion's base Top-3 win rate with its synergy bonus alongside your teammates."*), `Synergy` (*"Pure duo/trio synergy bonus (+Δ) with your teammates, regardless of the champion's standalone win rate."*), `Top-3 WR` (*"Standalone Top-3 finish rate (1st–3rd out of 6 teams) across all Arena matches, ignoring teammate synergy."*).
  * Auto-transitions (`createEffect(on(hasSynergyContext, ...))`): `0 → 1+` mates switches to `"best"`, `1 → 2` preserves manual choice, `1+ → 0` resets to `"winrate"`. Search shortcuts: `Ctrl+F`, `Ctrl+K`, `/` (when focus not in `INPUT`/`TEXTAREA`/`isContentEditable`). Row click: manual mode fills `activeManualSlot()` and advances to next empty slot (`0 → 1 → 2`); Champ Select opens `Builds`. WR color classes (`getWrClass`/`getArenaWrClass`): `>= 0.58` `text-emerald-400`, `>= 0.53` `text-blue-400`, `< 0.48` `text-rose-400`, else `text-zinc-200`. Hover tooltip shows `Est. Trio Top-3 WR` only when `mates.length >= 2 && hasPairs`.
* **Arena `Builds`-Tab (2-Spalten-Desktop `lg:`, `ArenaBuildsView.tsx`):**
  * Default visible counts: `ARENA_DEFAULT_VISIBLE_AUGMENTS = 10`, `ARENA_DEFAULT_VISIBLE_PRISMATICS = 8` (expandable via toggle or search).
  * **Linke Spalte:** `Augments`-Card (Filter `All | Prismatic | Gold | Silver`, Sort `WR | PR`, flache `divide-y`-Zeilen mit Rarity-Farbpunkt, `PR / games` + `WR`) $\to$ darunter `Skill Order` (`Skill Max` + `Lv 1–11`).
  * **Rechte Spalte:** Kompakte `Boots`-Card (`py-2` Header, `py-1.5` Rows, `28×28` Icons) $\to$ `Prismatic Items`-Card (flache Zeilen) $\to$ `Core Build Paths`-Card (flache Zeilen, `Popular · Best WR` / `Popular` / `Best WR` / `#N`) $\to$ **rahmenloses** `Situational Items` 3×3-Mini-Card-Grid (9 Slots).
* **Auto-Updater UI (`UpdateBanner.tsx` & `SettingsDialog.tsx`):**
  * `UpdateBanner.tsx`: Kompakte `h-8`-Leiste oberhalb des Headers (nur in Desktop-Mode), zeigt Version, `Notes`-Toggle + Hover-Tooltip, `Update & Restart`, `Downloading X%` / `Installing...` Progress-Bar, `Retry`-Error-State (`bg-rose-500/10`) und `×`-Dismiss.
  * `SettingsDialog.tsx`: Desktop-Sektion `Updates` mit `Current version: v{appVersion()}`, Live-Status (`Checking…`, `Up to date`, `Update v... available`, Progress, Fehler), `Update & Restart` / `Retry Update` und `Check for Updates`.
* **PNG-Exports (2× HiDPI, native Canvas 2D):**
  * `draftCardCanvas.ts:780, 985` (`Analysis` & `History`, `960×676` @ 2×): Obsidian-Theme, Verdict-Split-Balken, 5v5-Lane-Board mit strikten Performance-Farben (`+` Emerald / `-` Soft Rose auf beiden Team-Seiten) und echte Power-Curve-Karte (`const curveH = 146;`, `curveY = 510`, 5 Zeitfenster `<20m` bis `35m+` via `SCALING_BUCKET_SHORT_LABELS`, `analyzeScalingCurve`, `formatScalingPhaseLabels`, Monotone Spline, gestrichelte `50%`-Linie, symmetrische Y-Skala, Ally-Blue-/Opponent-Red-Clipping-Gradienten + 50%-Breakpoint-Marker mit `~XXm`-Tag-Pills).
  * `buildCardCanvas.ts` (`SR`/`ARAM` Builds, `940×500` @ 2×): Champion-Header, gewählte/ausgerüstete Runen-Seite, Summoner Spells, Skill-Max + Lv-1–11-Streifen, Starter/Boots/Support, Top-Core-Pfade & Situational-Leiste.
  * `arenaBuildCardCanvas.ts` (`Arena` Builds, `CARD_WIDTH = 940`, `CARD_HEIGHT = 496` @ `2×` HiDPI): left col (`x=24, w=376`): Top `6` Augments (`y=76, h=266`, by Bayesian WR), Skill Order (`y=352, h=124`, Lv 1–11 + pivot highlight); right col (`x=412, w=504`): Boots (`y=76, h=68`, up to `4`), Top Prismatic Items (`y=152, h=132`, up to `6` in `3×2` grid, by WR), Core Build Paths (`y=292, h=184`, Top `3`). **Situational items are intentionally omitted from PNG export.**
* **SR Settings & Power Curve (Stage 11 + Stage 12):**
  * `SettingsDialog.tsx`: Ohne `CurveTuner.tsx`, ohne Meta-Preset-Buttons, ohne Riot-API-Key (entfernt in Stage 12 `8310617`); bewahrt `showFavouritesAtTop: true`, `minPickratePct` (Default `0.5` in `v5`, gültig `{0, 0.5, 1, 2}`), `unownedPlacement` (Default `"bottom"`) und Favoriten (`CURRENT_CONFIG_VERSION = 5`).
  * `ScalingChart.tsx` / `PowerCurveCard.tsx`: Dynamische `yBounds()` (`step = Math.ceil((maxDeviation + 1.5) / 2) * 2`, geklemmt auf **`[25, 75]`** passend zu `MIN_/MAX_ANCHORED_WINRATE_PCT`) und Chart.js `layout.padding` für stärkere kalibrierte $\gamma_t$-Ausschläge ohne Clipping.
  * **30D-Stabilisierung:** Kein Banner (`LowSampleStabilizeBanner.tsx` entfernt) und kein Header-Toggle mehr; rein passive Badges (`30D Blend`, `30D BLEND`, `30D DATA`).

## 8.3 Vollständige UI-Zustandsmatrix

* **Header Status Button (`LolClientStatusBadge.tsx` + `utils/clientStatus.ts`):** Renders **4** desktop states (`Connected` emerald, `Champ Select` emerald, `Not connected` neutral w/ tooltip error suffix truncated to `120` chars, `Integration disabled` `bg-rose-500/10 border-rose-500/30 text-rose-400`) with `aria-pressed={status().isDisabled}`, plus static browser fallback **`Web Mode`**.

| Zustand | Header-Status | Aktiver Tab | Sidebar-Verhalten | Hauptbereich |
| :--- | :--- | :--- | :--- | :--- |
| **Live Champ Select (Picking/Hovering)** | `Connected` (grün) | `Draft` (Auto) | Echte `cellId`-Order (0/1/2), `YOU`-Badge, `Hovering`/`Locked`/Bravery, bis zu 18 Bans | Vollbreite Tabelle, Mate-Champs & Bans gefiltert, `Best Pick \| Synergy \| Top-3 WR` |
| **Live Champ Select (Eigener Bravery-Lock)** | `Connected` (grün) | `Draft` / `Builds` | `Bravery` (`?`-Icon, Locked) | Im `Builds`-Tab: ruhige Hinweis-Card bis Loading-Reveal |
| **SR Loading Screen (`gameTime <= 0.1` / Live API offline)** | `Connected` (grün) | `Analysis` (Auto, `1×`/Match) | Sichtbar (Riot-Positionen gesynct) | Verdict Banner, 5v5 Lane Board, Power Curve & Full Matrix (keine Überschreibung manueller Tab-Klicks) |
| **In-Game (`gameTime > 0.1` / `GameStart`)** | `Connected` (grün) | `Builds` (Auto, `1×`/Match; Classic ARAM: `ARAM`) | Ausgeblendet (Trio-/Ally-Header-Leiste oben, `Show Teams`-Toggle) | Vollbreites 2-Spalten-Build (`5 / 7` in SR mit `Equipped`-Runen/Spells; 2-Spalten in Arena) + Smart-Situational-Filter + grüne Built-Haken |
| **Manual (Client verbunden, Menü/Lobby)** | `Connected` (grün) | Frei wählbar | Neutrale `Pick 1 / Pick 2 / Pick 3`-Slots (kein Reset!) | Voller Theorycraft-Draft, Synergie gegen `index !== activeSlotIndex` |
| **Manual (Client geschlossen)** | `Not connected` | Frei wählbar | Neutrale `Pick 1–3`-Slots | Voller Theorycraft-Draft, Unowned-Filter im Offline-No-Op |
| **Integration deaktiviert** | `Integration disabled` (rot) | Frei wählbar (Mode-Switch entsperrt) | Neutrale `Pick 1–3`-Slots | Voller Theorycraft-Draft ohne LCU-Interferenz |

---

# 9. Testing, Qualitätssicherung & Bekannte Grenzen

## 9.1 Verifizierte Test-Suite (Stand `v1.6.2` + `stage-11` auf `main` + `tools/validation/` in `stash@{0}`)
* **Core Unit-Tests (`bun --cwd packages/core test`, Stage 11):** **69 passed, 0 failed** (619 `expect()` Calls über 8 Dateien), inkl. Stage-11-Konstanten, Option-A-Verhalten (`0.6%` PR / `53%` WR bleibt `> 50.0`, `< 0.2%` PR sanft gedämpft), Zero-Sum-Symmetrie, Breakdown-Additivität und kalibrierte $\gamma_t$-Swings.
* **Validierungs-Suite (`cd tools/validation && bun test`, `exp/draft-validation` + `stash@{0}`):** **32 passed, 0 failed** (1.908 `expect()` Calls über 5 Testdateien):
  * `tests/parity.test.ts`: `ShadowEvaluator` vs. echtes `analyzeDraft` (`< 1e-12` für `meta`/`balanced`/`pocket` × `blend30DaysBase={false,true}` + Partial-Draft `blindPick` + 50.000 Matches in `~40–53 ms` `< 150 ms`).
  * `tests/filters.test.ts`: Patch-/Timestamp-Guards, `queueId === 420`, Remake/Short-Duration, Rollen-Bijection, `PerHostRateLimiter` (`429` + `250 ms`, `503` Backoff, `401` Fast-Fail).
  * `tests/metrics.test.ts`: Log-Loss, Brier, BSS, ROC-AUC (inkl. Ties), ECE, Wilson CI, 60/20/20-Split-Disjunktheit, `HoldoutGuardError`, Paired-Bootstrap-Reproduzierbarkeit.
  * `tests/pipeline-e2e.test.ts`: 1.000-Match-E2E (`snapshot → tamper check → SQLite → audit → evaluate → calibrate --unlock-holdout`), League-V4 + Summoner-V4 Fallback, non-destruktive Migration, 1-Hop `depth=1` ohne Rekursion, Platin-Drift-Guard (`EMERALD IV = 0`), `maxPerHopSeed`.
  * `tests/bonus-analysis.test.ts`: Hard-Holdout-Guard (Default blockiert + `HoldoutGuardError` bei `unlockHoldout: true` auf versiegeltem Split), `k=50` EB-Scaling-Formel, Module A–D inkl. `SIGNAL`-Detektion & Shapley-Summe `< 1e-12`, DDragon-Disk-Cache-Reuse, Bit-Identität der Train-Fits bei `--unlock-holdout`.
* **Bun Unit-Tests (`bun test apps/dataset/src apps/frontend/src`):** **121 passed, 0 failed** (861 Assertions in 20 Dateien), u. a.:
  * `apps/dataset/src/item-builds.test.ts`: `ep=build-itemset` Aggregation, Mejai's `3041`-Ausschluss, Bayesian Prior `60`, `(≥1% PR || ≥300g)` (Kai'Sa-555g), `ALT_STYLE`-Boden & Cap `3` Same-1st-Item, `LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`.
  * `apps/dataset/src/static-game-data.test.ts`: Spell-Cooldowns, Charge-Recharges, Item-Haste, `itemMeta`/`runeMeta`/`abilityMeta`.
  * `apps/dataset/src/arena.test.ts`: Boot-/Anvil-Filter, 4-Stufen-Augment-Kaskade (`desc` $\to$ `tooltip`, Name-Fallback `1205→205`, Stringtable `Titan's Resolve`).
  * `apps/frontend/src/utils/arena.test.ts`: 18-Spieler-Dump (`localCell: 15, 16, 17`), 18 Bans inkl. `-1`, Hover/Lock/Bravery, reaktiver Mate-Ausschluss + Clear/Wechsel, Per-Mate-Synergie & Shrinkage, `extractArenaTeammateKeysForSlot` (Slots 0/1/2).
  * `apps/frontend/src/utils/situationalFilter.test.ts`: Alle 4 Filterfälle, Ornn `baseItemId`, Arena `22xxxx`-Normalisierung, `limit: 9` mit Nachrücken.
  * `apps/frontend/src/utils/coreBuildSort.test.ts`: Natürliche PR-Sortierung & `Best WR`-Badge.
  * `apps/frontend/src/utils/unowned.test.ts`: `hidden` / `bottom` / `in-place` + Offline-No-Op.
  * `apps/frontend/src/utils/aramSync.test.ts`: `shouldClearDraftOnIdlePoll`-Regressionstest.
  * `apps/frontend/src/utils/auxDatasetFetch.test.ts`: jsDelivr-Mirror-Fallback & Retry-Backoff.
  * `apps/frontend/src/utils/matchPhase.test.ts` (4 Tests): `ChampSelect → InProgress` mit Offline-Live-API = `loading`, `gameTime <= 0.1` ohne `GameStart` = `loading`, `gameTime > 0.1` / `GameStart`-Event = `in_game`, Post-Game-Phasen = `not_in_game`.
  * `apps/frontend/src/utils/liveBuildMatch.test.ts` (3 Tests): Reihenfolge-unabhängiges Secondary-Perk-Matching, Off-Meta `-1` + `buildSyntheticEquippedRunePage`, D/F-Swap-Invarianz bei Summoner Spells.
  * `apps/frontend/src/utils/liveBuildReactivity.test.ts` (2 Tests): Verzögerte Runen-Hydration (`null → partial → full`), `gameTime`/`CS`-Tick-Stabilität, Spell- & Item-Upgrade-Erkennung bei unverändertem Champion.
* **Rust Unit-Tests (`cargo test`):** **25 `#[test]`-Funktionen im Quellcode** (`game_mode.rs`: 15, `live_client.rs`: 10) — **lokal verifiziert auf `shakedown v1.6.2` (`7f0ceab`): `25 passed, 0 failed, 0 ignored, 0 Warnings`** *(historisch: `23 passed` vor den letzten 2 Tests; `v1.5.0` vor Arena `14 → 15 → 16 passed`)*. Deckt u. a. `rawDisplayName` → Spell-ID-Mapping inkl. DE-Fallback, Unleashed Teleport & Jungle-Pet-Smite, defensive `allgamedata`-Deserialisierung, `preserves_bravery_teammates_through_champ_select_and_gameflow_reveal`, `preserves_ascending_cell_id_order_for_local_player_positions_0_1_and_2`, `bridges_champ_select_puuids_into_gameflow_without_subteam_id_in_queue_1750` & 18-Spieler-Queue-1750-Extraktion ab.
* **Historischer `v1.5.0` Live-Smoke-Test & Dead-Code-Audit (Classic ARAM, DDragon `16.24.1`):**
  * **Dataset-Tests (`bun --cwd apps/dataset test`):** `29 pass, 0 fail` (`218` Assertions über `aram.test.ts`, `item-builds.test.ts`, `static-game-data.test.ts`); `typecheck` Exit 0.
  * **Echter Live-Smoke-Test (`--aram-only --champions=Aatrox,Lux,Aphelios`, plus `Braum`):**
    * `Aatrox (266)`: `games: 1627`, `winrate: 0.5366`, `damageProfile: { physical: 30650.49, magic: 2483.74, true: 1254.17 }`, `starters: ["1001","3133"], ["1036","3133"], ["2021","2022"]`, `boots: 3111, 3047, 3008` (Gluttonous Greaves), `coreBuilds: 4` (inkl. `["126697","6610","6333"]` ARAM Hubris), `runes: 2`, `spells: ["4","32"]` (`88.1%` PR), `["4","6"]`, `["4","14"]`, `skillOrders: Q>E>W, Q>W>E, E>Q>W + Lv 1–11`.
    * `Lux (99)`: `games: 3361`, `winrate: 0.5335`, `damageProfile: { physical: 1250.64, magic: 27512.53, true: 1328.75 }`, `starters: ["3802","2031"], ["3802"], ["1001","3145"]`, `boots: 3020, 3158`, `coreBuilds: 5`, `runes: 3`, `spells: ["4","13"], ["4","21"], ["4","32"]` (Clarity & Snowball), `skillOrders: E>Q>W, Q>E>W, E>W>Q + Lv 1–11`.
    * `Aphelios (523)`: `games: 2129`, `winrate: 0.5303`, `damageProfile: { physical: 34351.76, magic: 1129.15, true: 612.41 }`, `starters: ["1001","3134","2003","2003"], ["1038","2003","2003"], ["1036","1037","2031"]`, `boots: 3006, 3008, 3111`, `coreBuilds: 5`, `runes: 4`, `spells: ["4","6"], ["4","21"], ["4","1"]`, `skillOrders: Q>W>E, Q>E>W, E>Q>W + Lv 1–11` (kein Crash trotz fehlendem `skill6`).
    * `Braum (201)`: `starters` enthält `["2051","3070","2003"]` (Guardian's Horn, `9.4%` PR, `60.82%` WR).
    * `static-game-data.json`: `itemMeta["3112"]` (Guardian's Orb, `950g`), `2051`, `3177`, `3184`, `126697`, `3008`, `summonerSpells["32"]` (Mark), `summonerSpells["13"]` (Clarity); `0` ARAM-Keys in `staticGameData.skillOrders`.
  * **Frontend-Verlauf `v1.5.0` (vor Arena):** `20` (Phase 3A) → `25` (Phase 3B) → `29` (UX-Rework) → `33` (Custom Games & `3100`/`3200`) → `35 pass, 0 fail (208 expect() calls, 8 files)` (Custom ARAM Manual Pick); `vite v7.3.1`, `708` Module; `aram ↔ sr`-Lookup-Edge-Case in `BuildsView` verifiziert.
* **Release-Meilensteine `v1.5.2`–`v1.5.4` (historische Läufe auf `main`):**
  * **`v1.5.2` (`f0c542b` / `65a8bff`):** `bun test` `133 pass, 0 fail` (`1.044` `expect()` Calls, 20 Dateien), `typecheck`, `lint`, `vite build`, `cargo check`/`cargo test` `16 passed, 0 failed` (`shakedown v1.5.2`).
  * **`v1.5.3` (`40b71b5` / `dd10a39`):** `bun test` `137 pass, 0 fail` (`1.056` `expect()` Calls, 21 Dateien, inkl. `auxDatasetFetch.test.ts`), `typecheck`, `lint`, `vite build`, `cargo check`/`cargo test` `16 passed, 0 failed` (`shakedown v1.5.3`).
  * **`v1.5.4` (`37f7678` / `79ffea0`):** `bun test` `143 pass, 0 fail` (`1.094` `expect()` Calls, 22 Dateien, inkl. `skillOrder.test.ts`, Kog'Maw-Mid-Test & `archivedStats`/`localChampionKey`-Tests), `typecheck`, `lint`, `vite build`, `cargo check`/`cargo test` `16 passed, 0 failed` (`shakedown v1.5.4`); GitHub-Actions-Release Run `51409275577` (`9m35s`, Patch Notes via `gh release edit v1.5.4`).
* **Read-Only Dead-Code-Audit (`v1.5.0`):** `0` ungenutzte Dateien (`AramPlaceholders.tsx` restlos gelöscht), `0` `console.log`/`TODO`/`FIXME`. Nur kosmetische Funde (bewusst nicht vor Release umgebaut, siehe `ADR-049`): ungenutzter externer Context-Export `champSelectBenchEnabled` (`GameModeContext.tsx`), rein intern genutzte Exports (`aramBench.ts`, `srAllRandomBench.ts`) sowie 4 duplizierte UI-Format-Helper (`formatCompactGames`, `resolveAvailableBuildRoles`, `formatSignedDeltaPct`/`getDeltaColorClass`, `formatPct`/`getTierBadgeClasses`/`getDamageLabel`/`getAramWinrateColor`/`getWinrateColor` inkl. explizitem `true`-Branch in `AramManualDraftView.tsx`).
* **Statische Checks & Build:** `packages/core typecheck`, `@shakedown/dataset typecheck`, `@shakedown/frontend typecheck`, `@shakedown/frontend lint`, `@shakedown/frontend build`, `cargo check`, `tools/validation typecheck` — alle **Exit 0, 0 Warnings**. Stage-13B-Verification (`1bf79ab`): `bun --cwd apps/frontend typecheck`, `build`, `cargo check` (2.01s, 0 Warnings), `Bun.YAML.parse` auf `release.yml`, Binärcheck `cli.win32-x64-msvc.node@2.13.1` (`has STATIC_VCRUNTIME: false`, `has __TAURI_BUNDLE_TYPE: true`).
* **Live-Smoke-Test (`Jayce`, `Smolder`, `Ahri`, `patch=30`):** Jeweils 5 echte, boot- und anvilfreie Core Builds, 0 Platzhalter in Situational.
* **Stage-12-Rückbau-Audit (`git grep`, 2026-12-29):** 0 Resttreffer für `cooldowns`, `riot_api` oder `spectator` in `packages/`, `apps/`, `.github/`; einziger `riotApiKey`-Treffer ist `delete cleanedInitialConfig.riotApiKey;` in `UserContext.tsx:87`.

## 9.2 Bekannte Grenzen & Limitierungen
1. **Lolalytics 2-Item-Core-Limit:** Serverseitig existiert kein `builtItemSet4` für Arena; nach Boot-Stripping sind echte Kombi-Statistiken auf 2 Legendaries begrenzt (kompensiert durch 9 Situational Items).
2. **24 verbleibende Augments ohne Beschreibung (4,0 %):** Neuere/spezifische Varianten (z. B. `Vengeance`, `Got That Dog In Em`, `Poro Blaster`, `Ultra Hydra`, `RISE`/`HEAVY`/`POWER`) besitzen aktuell weder in `arena/en_us.json` noch in `lol.stringtable.json` Beschreibungstexte.
3. **Vite-Bundle-Größenhinweis:** Bestehender Vite-Hinweis für `index-*.js` beim Production-Build (keine funktionale Einschränkung).
4. **Dataset-Deployment-Abhängigkeit:** Die +351 neuen Augment-Beschreibungen und der 18er-Situational-Pool greifen live erst nach einem `Update Datasets`-Workflow-Lauf auf `main`.
5. **Einzel-Patch-Validierung (`16.24.1`) & `blindPickRiskWeight`:** Die 51.076-Match-Studie entstammt einem einzelnen Patch-Zyklus (~31,5 Std., einziger Build `16.24.846.9498`) mit leicht erhöhtem Master-Anteil (`19.84%`, `n=10.135`, durch 1-Hop-Aktivität; Emerald/Diamond-Slices konsistent). `blindPickRiskWeight = 0.35` ist aus fertigen 5v5-Matches ohne Pick-Reihenfolge nicht direkt testbar und bleibt eine UX-Heuristik.
6. **Stale Documentation & UI Copy Discrepancies (`README.md` & `FAQDialog.tsx`, verified on `main` — not yet edited):**
   * `README.md:16` & `FAQDialog.tsx:154`: still state `"every 6 hours"` / `"updated every 6 hours via automated workflows"`, while `.github/workflows/update-datasets.yml` runs `"37 */2 * * *"` (every **2 hours**).
   * `README.md:31`: still cites `` (`0–20m` to `35+m`) `` instead of unified `scalingCurve.ts` labels **`<20m` to `35m+`**.
   * `README.md:36`: writes `3× Q → W MAX`, while `ChampionBuildsView.tsx:96` formats via `formatAnomalyBadgeLabel` as `Max`.
   * `FAQDialog.tsx:84-88` contradicts `coreBuildSort.ts` (Invariant #5): claims *"`Best WR` uses a Bayesian-weighted score (≥ 1% pickrate or ≥ 300 games, strictly higher raw WR than Popular), and rows #3–#5 sort by games descending."* That describes **dataset output** (`apps/dataset/src/item-builds.ts:1219-1231`), **not** UI rendering (`coreBuildSort.ts:27-30`: strict `pickrate desc || games desc`, raw WR `entry.winrate > bestWrVal + 1e-4` at natural PR slot).
   * `FAQDialog.tsx:113-118`: still says *"and again once all allies lock"* — superseded by `v1.5.2` `LolClientContext.tsx:623-668`, where all 4 `select`/`selectNextPick` calls pass `updateView: shouldUpdateView` (`untrack(() => currentDraftView().type) === "draft"`), so foreign lock-ins no longer pull users from `Builds` back to `Draft` (`autoSwitchedAllAlliesBuildsSeq` still remains in `App.tsx:307-315`).
7. **Stash-Zustand von `bonus-analysis`:** Die Basis von `tools/validation/` ist auf `origin/exp/draft-validation` (`cdc0138`) eingecheckt; die Erweiterung `bonus-analysis` inkl. `--unlock-holdout` liegt aktuell noch im lokalen `stash@{0}` (`bd5c5b2`, untracked Dateien in `stash@{0}^3` `eab0868`).
8. **Portrait-Breakpoint (`1080×1920`):** Im In-Game-`Builds`-Tab liegt `1080px` Breite knapp über Tailwind `lg:` (`1024px`), sodass auf hochkantigen 1080p-Monitoren noch das 2-Spalten-Layout greift und in der einzeiligen `lg:flex-nowrap`-Top-Bar Ally-Champion-Namen sanft gekürzt werden (`min-w-0 truncate`, Wort `games` `hidden xl:inline`). Bei Bedarf kann der `flex-nowrap`- bzw. `grid-cols-12`-Breakpoint leicht auf `min-[1180px]:` / `xl:` (`1280px`) angehoben werden.
9. **Repo-Hygiene & Stale-Fallback (`v1.6.6` Audit):**
   * `apps/frontend/package.json.sig` liegt seit Commit `1bf79ab` als versehentliche Test-Signaturdatei im Repo (`BUG-032`).
   * `apps/frontend/src/contexts/UpdaterContext.tsx:15` führt noch `const FALLBACK_APP_VERSION = "1.5.1";` statt `"1.6.2"` (`BUG-033`, Ursprung: Logo-Patch-Release `v1.5.1`).
   * `LaneBoardTable.tsx:296–305` verwendet aktuell wieder Unicode `◀`/`▶` statt des früheren Inline-`<svg>`-Pfeils (`BUG-034`).
   * Schicht-Unterschied SR/ARAM: `item-builds.ts` gibt `[MOST_POPULAR, HIGHEST_WR?, ...tail desc by games]` aus, während die Anzeige in `coreBuildSort.ts` strikt nach Pickrate absteigend sortiert (beabsichtigt, kein Bug).
10. **ARAM: Mayhem (`queueId = 2400` / `KIWI`) Riot Match-V5 API Block:** Riot schließt ARAM: Mayhem absichtlich aus der offiziellen Match-V5 API aus (bestätigt in `RiotGames/developer-relations#1154` & OP.GG Help Center), sodass Lolalytics keine Mayhem-Daten führen kann. `2400`/`KIWI` bleibt daher bewusst `unsupported`. *(OP.GG sammelt Desktop-App-Telemetrie unter `op.gg/lol/modes/aram-mayhem/<champ>/build` & `/augments` inkl. Patch `16.24` Items, Skill-Orders & Augment-Rankings; siehe Kapitel 10 `#9`.)*
11. **Größe von `30-days.json` (`57.89 MB` raw / `10.14 MB` gzip):** In `apps/dataset/src/index.ts:313` wird `deleteDatasetMatchupSynergyData` bewusst nur auf `currDataset` angewendet, nicht auf `thirtyDataset`. Damit bleibt `30-days.json` deutlich größer als alle anderen 10 JSONs zusammen und erzeugt beim Erststart Serialisierungsdruck im einzelnen IndexedDB-Key `"query-cache"` (`v1.5.3` mitigiert über `staleTime: 30m`, jsDelivr-Mirror für Aux-JSONs & `.catch(...)`-Persister).
12. **Legacy-Dataset-Übergang für `skillMaxOrders[i].earlySkillOrder`:** Ältere Snapshots ohne per-Entry `earlySkillOrder` blenden in `ChampionBuildsView` den `Lv 1–11`-Strip sauber aus (`sequenceUnavailableForOrder`), sobald `snapshot.earlySkillOrder` nicht zur gewählten Max-Order passt; der nächste `Update Datasets`-Lauf befüllt alle Einträge.
13. **`minPickratePct` Default Mismatch (`packages/core` vs. `UserContext.tsx`):** `packages/core/src/risk/risk-level.ts:50` sets `CALIBRATED_DRAFT_PARAMS.minPickratePct: 1.0` (fallback in `suggestions.ts:127` & `DraftSuggestionsContext.tsx:28`), while `apps/frontend/src/contexts/UserContext.tsx:16` uses `DEFAULT_MIN_PICKRATE_PCT = 0.5` (stale comment at `UserContext.tsx:57` still says `"explicit 1% default"`). Any core/API call omitting `config.minPickratePct` therefore defaults to `1.0%` instead of `0.5%`.
14. **Open UI Wrapping (`BUG-066`) & Dead/Unused Exports:**
    * `apps/frontend/src/components/views/builds/RunesAndSummonersSection.tsx:626` still renders `<div class="flex flex-wrap gap-2 min-w-0">` (Kai'Sa 3rd summoner card wraps to line 2; `ChampionBuildsView.tsx` uses viewport breakpoints `lg:grid-cols-12`, `xl:grid-cols-12`, `sm:flex-nowrap` rather than Stage-8 `@container` breakpoints).
    * Unused exports: `filterSituationalItems` (`packages/core/src/builds/itemBuilds.ts:50`, 0 frontend callers, tests only), `inspectedBuildTarget` (`apps/frontend/src/contexts/DraftContext.tsx:191, 961`, 0 external consumers), `shouldClearBansOnPhaseTransition` (`packages/core/src/draft/history.ts:203`, 0 frontend callers, tests only).
15. **Performance Measurement Caveat (`tauri dev`):** `bun --cwd apps/frontend tauri dev` runs unoptimized debug Rust + Vite HMR (much higher CPU/RAM than NSIS release). Always benchmark the installed release `.exe` (target idle: `< 1%` CPU, `0%` GPU, `~80–160 MB` RAM).

---

# 10. Roadmap & Next Steps

1. **`[IMPLEMENTIERT / AUF MAIN]` Stage 11 (`stage-11-calibrated-engine`) sichten, committen, mergen & bauen:** Bereits als Commit `25f4215` auf `main` gemergt und im Release `v1.6.2` (`7f0ceab`, 2026-12-28) enthalten; optionaler lokaler Dev-Sichtcheck bei künftigen UI-Änderungen (Power Curve bei Extrem-Drafts, `<1%`-Nischen- & High-PR-Picks, Settings-Migration `v5`, passive 30D-Badges).
2. **`[GEPLANT / OFFEN]` GitHub Actions `Update Datasets` auf `main` verifizieren:** Sicherstellen, dass der Orphan-Branch `datasets` (`v5/*.json`) den aktuellen Scraper-Stand (`MAX_SITUATIONAL = 18`, 96 % Augment-Beschreibungen inkl. `Titan's Resolve`) ausgeliefert hat; optional Cron-Angabe in `README.md` (`6 hours` vs. `2 hours`) angleichen.
3. **`[IMPLEMENTIERT / TAG EXISTIERT]` Release `v1.6.2` finalisieren & Worktree aufräumen:** Git-Tag `v1.6.2` (`7f0ceab`) ist bereits erstellt und auf `origin/main` gepusht; ein lokaler Worktree `add_arena_mode_support` existiert nicht mehr (`git worktree list` zeigt nur `main`).
4. **`[GEPLANT / OFFEN]` `bonus-analysis` WIP sauber auf `exp/draft-validation` sichern & optionale Erweiterungen:**
   * Auf Wunsch `stash@{0}` (`bd5c5b2` / `eab0868`) auf `exp/draft-validation` einspielen und committen/pushen.
   * Schlanke Replikationsprüfung (~10.000 Matches via `tools/validation/`) nach einem größeren Balance-Patch zur Prüfung auf Meta-Drift.
   * Nachziehen der letzten 24 Augment-Beschreibungen, sobald CommunityDragon sie in `en_us.json` / `lol.stringtable.json` ergänzt.
   * Code-Splitting im Vite-Build zur Reduktion des `index-*.js`-Bundle-Hinweises.
5. **`[GEPLANT / OFFEN]` `FALLBACK_APP_VERSION` synchronisieren (`BUG-033`):** `apps/frontend/src/contexts/UpdaterContext.tsx:15` von `"1.5.1"` auf `"1.6.2"` aktualisieren (und künftig in die Release-Checkliste aufnehmen).
6. **`[GEPLANT / OFFEN]` `apps/frontend/package.json.sig` entfernen (`BUG-032`):** Versehentlich in `1bf79ab` committete Test-Signaturdatei löschen; sicherstellen, dass Minisign-Key-Dateien dauerhaft außerhalb des Repos liegen (z. B. `C:\Users\<user>\.tauri\`).
7. **`[GEPLANT / OFFEN]` Optionaler `LaneBoardTable`-SVG-Pfeil (`BUG-034`):** Falls Unicode `◀`/`▶` unter Windows/WebView2 clippt, auf das frühere Inline-`<svg>` (`viewBox="0 0 16 16"`, `w-3.5 h-3.5 shrink-0`) zurückstellen.
8. **`[TEILWEISE / WORKAROUND]` Rust-Testlauf lokal bestätigt; optionaler Portrait-Feinschliff offen:** `cargo test --manifest-path apps/frontend/src-tauri/Cargo.toml` auf `shakedown v1.6.2` (`7f0ceab`) bereits erfolgreich protokolliert (**`25 passed, 0 failed`, `0 Warnings`**). Offen bleibt nur bei Bedarf: falls auf `1080×1920`-Portrait-Monitoren die `Builds`-Steuerleiste zu eng wirkt, `lg:flex-nowrap` auf `min-[1180px]:flex-nowrap` oder `xl:flex-nowrap` anheben.
9. **`[GEPLANT / OFFEN]` ARAM: Mayhem (`queueId = 2400` / `KIWI`) Option & `v1.5.0` Dead-Code-Audit-Cleanup:**
   * **Option A (risikofreie Basis):** In Mayhem Classic-ARAM-Item-Builds, Spells & Skill-Order mit Hinweis anzeigen (Runen ausblenden, da in Mayhem deaktiviert).
   * **Option B (echtes Mayhem-Upgrade):** Prüfen, ob `op.gg/lol/modes/aram-mayhem/<champ>/build` & `/augments` sauberes SSR-JSON (`__NEXT_DATA__`/RSC) ohne Cloudflare-Block liefern (unter Beachtung der Regel gegen unerwünschte Zweitscraper, `ADR-003`).
   * **Optionales Cleanup (kosmetisch, `v1.5.0`-Audit):** Ungenutzten Export `champSelectBenchEnabled` (`GameModeContext.tsx`), rein interne Exports (`aramBench.ts`, `srAllRandomBench.ts`) und die 4 duplizierten Format-Helper (`formatCompactGames`, `resolveAvailableBuildRoles`, `formatSignedDeltaPct`/`getDeltaColorClass`, `formatPct`/`getTierBadgeClasses`/`getDamageLabel`/`getWinrateColor`) in ein kleines Shared-Modul zusammenführen, sobald die Views ohnehin wieder bearbeitet werden.
10. **`[GEPLANT / OFFEN]` `30-days.json` verschlanken (`57.89 MB` raw / `10.14 MB` gzip):** Prüfen, welche Felder in `30-days.json` (bzw. getrennter `query-cache`-Key pro Dataset in `index.tsx`) für das Client-Scoring wirklich nötig sind, um Erststart-Bandwidth und IndexedDB-Structured-Clone-Last deutlich zu senken.
11. **`[GEPLANT / OFFEN]` Verified App / Doc / Hygiene Backlog (from `OG-Chat Delta-Merge`):**
    * Fix stale copy in `README.md` (`:16` `6→2 hours`, `:31` `<20m to 35m+`, `:36` `MAX→Max`) and `FAQDialog.tsx` (`:84-88` natural PR sort vs dataset sort, `:113-118` `updateView` lock-in behavior, `:154` `6→2 hours`).
    * Align `minPickratePct` default between `packages/core/src/risk/risk-level.ts:50` (`1.0`) and `apps/frontend/src/contexts/UserContext.tsx:16,57` (`0.5`, stale comment).
    * Fix Kai'Sa 3-summoner-spell wrapping in `RunesAndSummonersSection.tsx:626` (`flex-wrap` → responsive `grid-cols-1/2/3`, `BUG-066`).
    * Remove dead exports (`filterSituationalItems`, `inspectedBuildTarget`, `shouldClearBansOnPhaseTransition`) during next cleanup pass.
12. **`[GEPLANT / OFFEN]` Optional Future Feature Ideas (outside overlays/bloat, `OG_Teil_05`/`06`):**
    * *1-click LCU Rune & Item-Set import* (Riot-compliant local LCU API; optional spells / shop item set).
    * *Smart Link `Match Brief ↔ Situational Items`* (highlight/mini-tag `vs AP`, `Anti-Heal` for `Kaenic Rookern`, `Maw`, `Frozen Heart`, `Lord Dominik's`, `Morello`/`Mortal Reminder`).
    * *Matchup-specific boot hints* (`Plated Steelcaps` vs Heavy AD, `Mercury's Treads` vs Heavy CC).
    * *Fearless Draft Tracker* for custom/tournament/clash/scrim series (`3130`; grey out previously played champions).
    * *Manual 1-click recalibration orchestrator* (`tools/validation/`: `snapshot → collect → audit → optimize → holdout` w/ safety gate) + optional `calibration.json` on `datasets` branch (Stage-11 code fallback).
    * *Riot ARAM balance modifier chip* (e.g. `+10% DMG / -15% Taken`) beside ARAM winrate.

---

# 11. Referenz-Payloads & Live-Daten-Schemata

## 11.1 Lolalytics Arena Qwik-JSON (Live-Scan `jayce` & `smolder`)
* **Top-Level-Keys:** `header`, `analysed`, `avgWr`, `graph`, `sidebar`, `builtItemSet3`, `augment`, `enemy_h`, `enemy`, `team_h`, `team`, `startItem`, `items`, `popularItem`, `winningItem`, `skill6`, `skill12`, `skill15`, `item`, `item1`–`item6`, `prismatic`, `response`.
* **Nicht vorhanden:** `builtItemSet4`, `builtBootSet3`, `itemSets` (auch im HTML nirgends referenziert).
* **Live-Messwerte `builtItemSet3` & `prismatic`:**
  * `jayce` (`506.072` Bytes HTML): `builtItemSet3` = `127/127` Länge `3` (boot-gestrippt: `122×` 2-Item, `5×` 3-Item, davon nur `1×` ohne Anvil: `["226699_4017_226694", 47.06, 0.12, 17]`), `prismatic` = `48` Einträge, `startItem` = `11`, `popularItem`/`winningItem` = `59`.
  * `smolder` (`532.181` Bytes HTML): `builtItemSet3` = `223/223` Länge `3` (boot-gestrippt: `216×` 2-Item, `7×` 3-Item, davon nur `1×` ohne Anvil: `["223031_223033_223072", 45.45, 0.04, 11]`), `prismatic` = `47` Einträge, `startItem` = `12`, `popularItem`/`winningItem` = `66`.
* **Slot-Zuordnung:** `item1` = Boots, `item2` = 1. Legendary, `item3` = 2. Legendary, `item4`–`item6` = 3.–5. Legendary (jeweils `[itemId, wr, pr, games, avgMinute]`).
* **Tuple Formats:** `popularItem`, `winningItem`, `item`, `item1`–`item6` = `[id, wr, pr, games, avgMin]`; `prismatic` = `[id, wr, pr, games]`; `startItem` = mostly boots; `items` = champion-item matrix (incl. `0`/`3348`).

## 11.2 LCU `/lol-champ-select/v1/session` in Queue `1750` (Realer Live-Befund)
* `localPlayerCellId: 15`, `myTeam.length: 18`, `theirTeam.length: 0`.
* **34 Top-Level Session Keys** (incl. `hasSimultaneousBans`, `hasSimultaneousPicks`, `benchChampions`, `benchEnabled`, `disallowBanningTeammateHoveredChampions`, `pickOrderSwaps`, `positionSwaps`, `queueId`, `trades`).
* **`session.bans` is empty in live Queue `1750` dump:** `{ myTeamBans: [], numBans: 0, theirTeamBans: [] }` — all bans live strictly in `session.actions` (`18` ban + `18` pick actions; enemies masked to `champ: 0`; mate `16` hover `intent: 143` already appears in ban phase as `{ actor: 16, type: "pick", champ: 143, done: false, prog: false }`).
* `myTeam[i]`-Keys: `assignedPosition`, `cellId`, `championId`, `championPickIntent`, `gameName`, `internalName`, `isAutofilled`, `isHumanoid`, `nameVisibilityType`, `obfuscatedPuuid`, `obfuscatedSummonerId`, `pickMode`, `pickTurn`, `playerAlias`, `playerType`, `puuid`, `selectedSkinId`, `spell1Id`, `spell2Id`, `summonerId`, `tagLine`, `team`, `wardSkinId`.
* `subteamId` ist `undefined`; `team` ist für alle 18 Spieler `1`.
* Gegner-Cells (`0..14`) sind komplett auf `0` maskiert; nur der eigene 3er-Block (`15, 16, 17`) enthält echte Bans (`23`, `-1`, `34`) und Hovers (`intent: 143`).

## 11.3 Validation-Toolkit SQLite-Schema (`tools/validation/src/db.ts`, WAL-Mode)
* `meta (key PK, value)`
* `seed_cursors (region, tier, division, next_page, exhausted, PK(region, tier, division))`
* `seeds (puuid PK, region, tier, division, depth DEFAULT 0, status DEFAULT 'pending', accepted_matches DEFAULT 0, last_fetched_at)` + Indizes `idx_seeds_region_status`, `idx_seeds_region_status_depth`
* `seen_matches (match_id PK, region, status, reject_reason, fetched_at)` + Index `idx_seen_matches_status_reason`
* `matches (match_id PK, region, seed_tier, seed_depth DEFAULT 0, game_version, game_start_ts, game_duration, blue_win, blue_top..blue_sup, red_top..red_sup, blue_team_json, red_team_json)` + Indizes `idx_matches_region_tier`, `idx_matches_seed_depth`, `idx_matches_game_start`, `idx_matches_version`

## 11.4 `patch-16-24` Snapshot-Manifest (`tools/validation/data/patch-16-24/snapshot/manifest.json`)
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

## 11.5 `item-builds.json` & `static-game-data.json` Schema-Referenz (`packages/core/src/builds/types.ts`)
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
    champions: Record<string, { id: string; alias: string; name: string; spells: Array<{ slot: "Q" | "W" | "E" | "R"; id: string; name: string; icon: string; maxrank: number; cooldown: number[]; rechargeTime?: number[]; isChargeSpell?: boolean }> }>;
    items: Record<string, { name: string; abilityHaste: number; basicAbilityHaste: number; ultimateHaste: number }>;
    skillOrders: Record<string, Partial<Record<string, ["Q" | "W" | "E", "Q" | "W" | "E", "Q" | "W" | "E"]>>>;
    itemMeta?: Record<string, { name: string; icon: string; goldTotal: number; goldBase?: number; from?: string[]; baseItemId?: string; plaintext?: string; description?: string }>;
    runeTrees?: Record<string, { id: number; name: string; icon: string; slots: Array<Array<{ id: number; name: string; icon: string }>> }>;
    statShards?: Record<string, { id: number; name: string; icon: string; description?: string }>;
    runeMeta?: Record<string, { name: string; icon: string; treeName?: string; description: string }>;
    summonerSpells?: Record<string, { key: string; id: string; name: string; icon: string }>;
    abilityMeta?: Record<string, { passive: StaticAbilityDetail; spells: StaticAbilityDetail[] }>;
};
```

## 11.6 ARAM-Dataset-, `modeMeta`-, `benchChampions`- & `LiveGameSnapshot`-Verträge (`v1.5.0`+)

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

### B) Rust/LCU IPC-Vertrag (`get_gameflow_session`, `get_champ_select_session`, `LiveGameSnapshot`)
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

## 11.8 CDragon Augment-Quellen-Audit (Live-Stand `v1.6.2`, `2026-12-28`)
* **Quellen (alle `HTTP 200` auf `latest`):**
  * `v1/cherry-augments.json`: `600` Einträge (`summaryDescription` bei `600/600` leer).
  * `cdragon/arena/en_us.json`: `225` Einträge (auch auf PBE fehlen `Titan's Resolve` / `1000+`-Kiwi-Augments: `PBE legacy titan count: 0`).
  * `game/en_us/data/menu/en_us/lol.stringtable.json`: `139.980` Einträge (enthält u. a. `kiwi_augment_*`, `kiwi_*`, `cherry_*`, `augment_*` mit `_summary` / `_description` / `_tooltip`).
* **Match-Aufschlüsselung über `600` Augments:**
  * Vorher (`legacyById` allein): **`225` gefüllt / `375` leer** (`37,5 %`).
  * Durch `legacyByName` (ID-Offsets wie `1205 ADAPt` $\leftrightarrow$ `205`, `1002 Apex Inventor` $\leftrightarrow$ `2`): **`+115`** Treffer.
  * Durch `lol.stringtable.json` (`buildStringtableLookup` + `findStringtableAugmentDescription`): **`+236`** Treffer (`260` fehlten in `arena/en_us.json`).
  * Nachher (`buildArenaStaticData` live): **`576` gefüllt / `24` leer** (**`96,0 %`**, **`+351`** neu aufgelöste Beschreibungen).
* **Referenzbeispiel `Titan's Resolve` (ID `1001`, `augmentNameId: "ARAM_ImTheJuggernaut"`, `kPrismatic`):**
  * Aufgelöster Text: *"Gain stacks when taking or dealing damage. As you gain stacks, gain Adaptive Force, Armor, Magic Resist, Size, and Tenacity."*
* **Beispiele der `24` verbleibenden leeren Einträge:** `90` (`Vengeance`), `397` (`Got That Dog In Em`), `1409` (`Poro Blaster`), `2046` (`Poro Stampede`), `2055` (`Multishot`), `2080` (`Snowblast`), `2140`/`2141`/`2143`/`2157`, `3048`, `3159`/`3170`/`3171`/`3172`.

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
