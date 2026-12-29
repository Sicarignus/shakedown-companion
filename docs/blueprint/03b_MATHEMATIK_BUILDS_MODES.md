## 4.2 Bayesian Shrinkage für Arena-Metriken

### Formel (`computeBayesianWinrate`)
$$
w_{\text{adj}} = \frac{n \cdot w_{\text{raw}} + m \cdot w_{\text{prior}}}{n + m}
$$

### Exakte Prior-Gewichte & Priors (`apps/frontend/src/utils/arena.ts`)
* **Augments:** $m = 120$ (`ARENA_AUGMENT_PRIOR_WEIGHT`), $w_{\text{prior}} = w_{\text{champ}}$ (Champion Base Top-3 WR).
* **Prismatic Items:** $m = 120$ (`ARENA_PRISMATIC_PRIOR_WEIGHT`), $w_{\text{prior}} = w_{\text{champ}}$ (Fallback: gewichtetes Gruppenmittel).
* **Core Build Paths:** $m = 80$ (`ARENA_CORE_PRIOR_WEIGHT`), $w_{\text{prior}} = \bar{w}_{\text{group}}$ (gewichtetes Mittel aller bereinigten Core Builds dieses Champions).
* **Situational Items & Boots:** $m = 80$ (`ARENA_SITUATIONAL_PRIOR_WEIGHT`), $w_{\text{prior}} = \bar{w}_{\text{group}}$.

### Gruppenmittel gegen Survivorship Bias (`computeWeightedMeanWinrate`)
$$
\bar{w}_{\text{group}} = \frac{\sum_{i} n_i \cdot \text{clamp}(w_i, 0, 1)}{\sum_{i} n_i}
$$
**Intuition:** Wer 2 Legendaries (Core Build) oder späte Situational Items fertigstellt, hat bereits mehrere Runden überlebt (Survivorship Bias $\Rightarrow \bar{w}_{\text{group}} > w_{\text{champ}}$). Würde man Core Builds gegen $w_{\text{champ}}$ schrumpfen, würden seltene Builds künstlich bestraft. Das Schrumpfen gegen $\bar{w}_{\text{group}}$ hält alle Core Builds auf demselben fairen Niveau.

### Durchgerechnetes Zahlenbeispiel (Bayesian Shrinkage)
Gegeben: Ein Arena-Core-Build-Pool eines Champions mit Gruppenmittel $w_{\text{prior}} = 0.570$ ($57.0\,\%$) und $m = 80$.
* **Fall A (Solides Meta-Build):** $n = 1644$, $w_{\text{raw}} = 0.585$ ($58.5\,\%$).
  $$
  w_{\text{adj}} = \frac{1644 \cdot 0.585 + 80 \cdot 0.570}{1644 + 80} = \frac{961.74 + 45.60}{1724} = \frac{1007.34}{1724} \approx 0.5843 \quad (58.4\,\%)
  $$
* **Fall B (Kleiner RNG-Ausreißer):** $n = 20$, $w_{\text{raw}} = 0.800$ ($80.0\,\%$).
  $$
  w_{\text{adj}} = \frac{20 \cdot 0.800 + 80 \cdot 0.570}{20 + 80} = \frac{16.0 + 45.6}{100} = 0.616 \quad (61.6\,\%)
  $$
  *(Statt trügerischer $80.0\,\%$ wird der Ausreißer auf $61.6\,\%$ gedämpft; zudem greift `isLowSample` bei $n < 25$.)*

### Low-Sample-Schwellen & Tooltip-Regel
* **Standard (Augments, Prismatics, Boots, Situational):** `isLowSample = true`, falls $n < 40$ (`ARENA_LOW_SAMPLE_MIN_GAMES`) oder $p < 0.004$ (`ARENA_LOW_SAMPLE_MIN_PR`).
* **Core Builds:** `isLowSample = true`, falls $n < 25$ (`ARENA_CORE_LOW_SAMPLE_MIN_GAMES`) oder $p < 0.0025$ (`ARENA_CORE_LOW_SAMPLE_MIN_PR`).
* **Tooltip-Anzeigeschwelle:** Der gelbe `Raw XX.X% (N games)`-Shrinkage-Hinweis im Tooltip erscheint **nur**, wenn `isLowSample === true` oder $|w_{\text{adj}} - w_{\text{raw}}| \ge 0.02$ ($\ge 2.0\text{ pp}$).
* **Numerische Stabilität:** Alle Eingaben werden mit `Number.isFinite` geprüft, Winrates auf $[0, 1]$ geclampt; bei $n + m \le 0$ wird $w_{\text{prior}}$ zurückgegeben (keine Division durch $0$). Laufzeit: $O(1)$ pro Eintrag, $O(K)$ für Gruppenmittel.

## 4.3 Arena Core-Build-Aggregation (Boot- & Anvil-Stripping)

Für jeden rohen `builtItemSet3`-Eintrag $c$ mit Item-Sequenz $I_c$:
1. Verwerfe $c$, falls $|I_c| < 2$, $n_c \le 0$ oder $\exists\, \text{id} \in I_c : \text{isArenaAnvilItemId}(\text{id})$ (IDs `220000`–`220011` sowie Regex auf `anvil`, `voucher`, `legendary ... item`, `prismatic item`, `stat bonus`).
2. Strippe alle Boots: $I'_c = [\text{id} \in I_c \mid \neg \text{isArenaBootItemId}(\text{id})]$. Behalte nur Sequenzen mit $2 \le |I'_c| \le 3$.
3. Gruppiere alle Einträge mit identischem Schlüssel $k = \text{join}(I'_c, \text{"\_"})$ über alle Boots-Varianten hinweg:
   $$
   n_k = \sum_{c \in G_k} n_c, \qquad p_k = \min\!\left(1, \sum_{c \in G_k} p_c\right), \qquad w_k = \frac{\sum_{c \in G_k} n_c \cdot w_c}{n_k}
   $$

### Durchgerechnetes Beispiel (Boot-Aggregation)
Ein 2-Item-Core `Voltaic Cyclosword → Hellfire Hatchet` tritt mit zwei Boot-Varianten auf:
* Mit Ionian Boots: $n_1 = 1000$, $p_1 = 0.045$, $w_1 = 0.590$
* Mit Plated Steelcaps: $n_2 = 644$, $p_2 = 0.0282$, $w_2 = 0.577$
$$
n_k = 1644, \qquad p_k = 0.0732\ (7.32\,\%), \qquad w_k = \frac{1000 \cdot 0.590 + 644 \cdot 0.577}{1644} = \frac{590 + 371.588}{1644} \approx 0.5849\ (58.5\,\%)
$$

### Exact Boot/Anvil Lists, Layer `Best WR` Differences & Arena Scraper Algorithms
- **`KNOWN_ARENA_BOOT_IDS` (`apps/frontend/src/utils/arena.ts`, 17 IDs):** `"1001"`, `"223005"` (Ghostcrawlers), `"223006"` (Berserker's Greaves), `"223008"` (Gluttonous Greaves), `"223009"` (Boots of Swiftness), `"223020"` (Sorcerer's Shoes), `"223047"` (Plated Steelcaps), `"223111"` (Mercury's Treads), `"223158"` (Ionian Boots of Lucidity), `"3005"`, `"3006"`, `"3009"`, `"3020"`, `"3047"`, `"3111"`, `"3117"`, `"3158"` + name regex `/^(boots of |ionian boots|mercury's treads|plated steelcaps|sorcerer's shoes|berserker's greaves|gluttonous greaves|ghostcrawlers|symbiotic soles|synchronized souls)/i`. *(Dataset `apps/dataset/src/arena.ts` `isArenaBootsItem` checks DDragon `item?.tags?.includes("Boots")` instead.)*
- **`KNOWN_ARENA_ANVIL_IDS` / `KNOWN_ARENA_PLACEHOLDER_IDS` (12 IDs, identical in dataset & frontend):** `220000` (Stat Bonus), `220001` (Legendary Fighter Item Anvil), `220002` (Legendary Marksman Item Anvil), `220003` (Legendary Assassin Item Anvil), `220004` (Legendary Mage Item Anvil), `220005` (Legendary Tank Item Anvil), `220006` (Legendary Support Item Anvil), `220007` (Prismatic Item Anvil), `220008` (Anvil Voucher), `220009` (Gold Stat Anvil Voucher), `220010` (Prismatic Stat Voucher), `220011` (Bravery Voucher). Frontend `isArenaAnvilItemId` also checks description regex `/semi-random selection/i` on `meta.description`.
- **`Best WR` Qualification & Shrinkage Across Layers:**
  - **SR/ARAM Frontend (`apps/frontend/src/utils/coreBuildSort.ts`, `orderSrAramCoreBuilds`):** Strict `pickrate desc || games desc` (default `maxBuilds = 5`). Qualifies from index `1` if `entry.label === "HIGHEST_WR" || entry.pickrate >= 0.01 || entry.games >= 300`; beats current max only on **raw WR** `entry.winrate > bestWrVal + 1e-4`. Badges: `"popular_best_wr" | "popular" | "best_wr" | "rank"`.
  - **Arena Dataset (`apps/dataset/src/arena.ts`, `extractArenaCoreBuilds`):** Stores `MAX_CORE_BUILDS = 15` (`MAX_STARTERS = 4`, `MAX_BOOTS = 4`, `MAX_SITUATIONAL = 18`). Marks `HIGHEST_WR` using `BAYESIAN_PRIOR_GAMES = 60` toward `BAYESIAN_PRIOR_WR = 0.5`, **OR** gate `c.games >= 25 || c.pickrate >= 0.0025`, and requires `score > bestWrScore && c.winrate > popular.winrate`.
  - **Arena Frontend (`apps/frontend/src/utils/arena.ts`, `selectArenaCoreBuilds`):** Keeps only `!isLowSample` entries before slicing (`maxBuilds = 5`, if >= 1 exists), using **AND** threshold (`games >= 25 && pickrate >= 0.0025`). Shrinks with `ARENA_CORE_PRIOR_WEIGHT = 80` toward sample-weighted group mean $\bar{w}_{\text{group}}$; picks `best_wr` by **Bayesian-adjusted WR** with `entry.winrate > bestWrVal + 1e-4` (`selected[0]` seeds; later candidates require `!entry.isLowSample`).
- **Arena Situational Aggregation (`apps/dataset/src/arena.ts`, `extractArenaSituational`):** Merges `qwik.item3..item6` (sums `games`, game-weights `winrate`, `pickrate = Math.max(...)`), excludes `primaryCoreIds` (`coreBuilds[0].itemIds`), boots, anvils, and `games < Math.min(25, Math.max(5, Math.round(totalGames * 0.005)))`; sorts `pickrate desc || games desc || winrate desc`, caps at `MAX_SITUATIONAL = 18`.
- **Arena Frontend Low-Sample Display Rules:**
  - `filterAndSortArenaAugments`: hides low-sample (`< 40g || < 0.4% PR`) unless `includeLowSample === true`, `hasSearch` (`query.length > 0`), or zero solid entries exist; searches name **and** description (name matches always sort before description matches). Internally still accepts `sortBy: "delta"` (UI exposes only `WR | PR`).
  - `filterArenaPrismatics`: same low-sample rule, searches name **only**.
  - `evaluateArenaSituationalItems`: default `maxItems = 6`, hides low-sample if >= 1 solid entry exists; `ArenaBuildsView.tsx` passes `maxItems: Number.MAX_SAFE_INTEGER` and slices afterward in `filterBuiltCoreSituationalItems` to `ARENA_SITUATIONAL_DISPLAY_LIMIT = 9`.
  - `evaluateArenaBoots`: default `maxItems = 4`, does **not** discard low-sample boots — sorts them below solid boots.
- **Arena Scraper Extraction Algorithms (`apps/dataset/src/arena.ts`):**
  - `extractArenaAugments`: strictly filters `id <= 0` (`id === 0` = "no augment / eliminated earlier", live dump `24.14% WR / 38.9% PR`) and `games <= 0`. Collects per-round counts `slots: [s1, s2, s3, s4]` from `augment1`–`augment4`. Uses `augment0` as authoritative total aggregate (live-verified exact sum of `augment1`–`augment4`, `210/210`, no double counting). Only if `augment0` is missing/empty falls back to game-weighted aggregation across `augment1`–`augment4` ($p = \text{clamp}_{0,1}(g / N_{\text{tot}})$, $w = \sum g_i w_i / \sum g_i$). Sort: `pickrate desc || games desc || id asc`.
  - `computeArenaPlacementStats`: normalizes `place1`–`place6` (negative/non-finite → `0`) over $S = \sum_{k=1}^{6} p_k$: $P_k = \text{round4}(p_k / S)$ (else `0`), $\bar{P} = \text{round2}(\frac{\sum_{k=1}^{6} k \cdot p_k}{S})$ (fallback `3.5`). `firstPlaceRate = P_1`; `top3Winrate` prefers `round4(clamp01(header.wr / 100))` (fallback `(p_1 + p_2 + p_3) / S`, else `0.5`).
  - `extractArenaSynergies`: reads `qwik.team.middle` with dynamic column resolution via `qwik.team_h` (`id -> 0`, `wr -> 1`, `d1 -> 2`, `n -> 5`), drops `teammateId <= 0`, `teammateId === selfId`, and `games <= 0`, stores `[wr, d1, games]` (higher `games` wins duplicates).
  - `extractArenaSkillOrders`: source cascade `qwik.skill15` → `qwik.skill12` → `qwik.skill6`; requires `seq.length >= 6 && games > 0`; groups by `inferBasicMaxOrder`, keeps most-played sequence trimmed to 11 levels (`seq.slice(0, 11)`), normalizes `pickrate` over valid order games sum, caps at `MAX_SKILL_MAX_ORDERS = 3`.
  - **Why `#1` Core Build of a `16,000`-Game Arena Champion Often Shows `~900` Games (`~5.8% PR`):** Three combined effects: (1) exact ordered sequence splitting in `builtItemSet3` (before boot stripping, each boot+item order is distinct), (2) high Arena variance from Prismatics and Legendary Anvils, (3) early elimination (5th/6th) before completing 3 full items (also drives survivorship bias with core WRs `67–75%` above base WR).
- **4-Stage Augment Description Cascade & Token Smoothing (`apps/dataset/src/arena.ts`):**
  - Legacy lookup: `legacy = legacyById.get(id) ?? legacyByName.get(normalizeAugmentNameKey(rawName))` where `normalizeAugmentNameKey` strips to lowercase `[a-z0-9]`.
  - Text priority (`resolveDescription`): `legacy?.desc` → `legacy?.tooltip` → `entry.summaryDescription` → `findStringtableAugmentDescription`. Legacy-only augments (absent from `cherry-augments.json`) are appended afterward via `desc` → `tooltip`.
  - Stringtable prefix/suffix cascade: for `slug ∈ {strippedAid, rawAid, nameSlug}` (`strippedAid` removes leading `aram_|cherry_|kiwi_`), checks prefixes in order: `kiwi_augment_`, `kiwi_`, `cherry_augment_`, `cherry_`, `augment_`, `aram_augment_`, `aram_`, `kiwi_aram_` (plus underscore-less `kiwi_augment_`, `kiwi_`, `cherry_`, `augment_`, then reverse-lookup `prefixesByName[nameSlug]`). Per prefix, suffix priority: `_summary` → `_description` → `_desc` → `_tooltip`.
  - Sanitizing & placeholder substitution (`cleanArenaAugmentDescription`): strips `{{...}}` and `%i:[^%]+%`; substitutes `@Key@` / `@Key*mult@` from `dataValues?.[key]?.[0]` (integer if `|scaled - round(scaled)| < 0.01`, else 1 decimal). Unresolved tokens (`@@UNRESOLVED@@`) are smoothed rather than dropped: `for every @@UNRESOLVED@@ stacks` → `As you gain stacks`/`as you gain stacks`, `every @@UNRESOLVED@@ seconds` → `periodically`, `for @@UNRESOLVED@@ seconds` → `briefly`, strips `by +?@@UNRESOLVED@@%` / `to @@UNRESOLVED@@%` / `+?@@UNRESOLVED@@%`, empty `()`, and stray spaces before punctuation.

## 4.4 Arena Trio-Synergie & `Best Pick` (`computeArenaTrioSynergyScore`)

In 3v3 Arena (6 Teams) ist ein „Win“ ein **Top-3-Finish** (Plätze 1–3, Baseline $50.0\,\%$, Durchschnitts-Platzierung $\#3.5$). *(Rationale: an Arena "win" is always the top half of the lobby — `2v2v2v2` was Top-2, legacy 8-team/16-player was Top-4 [still shown at ~67–75% by some trackers like Blitz], Queue `1750` since Patch `26.10` is 6×3 → Top-3.)* Für einen Kandidaten $x$ und bis zu 2 reguläre Teammates $M = \{m_1, \dots, m_k\}$ ($k \in \{1, 2\}$, ohne Bravery und mit Guard $m_i \neq x$):

1. **Geschrumpftes Paar-Delta** für jeden Mate $m_i$ mit Paar-Spielen $n_i$ und rohem Delta $\Delta_{\text{raw},i}$ ($m_{\text{syn}} = 80$, `ARENA_SYNERGY_PRIOR_GAMES`):
   $$
   \Delta_{\text{shrunk}, i} = \Delta_{\text{raw}, i} \cdot \frac{n_i}{n_i + 80}
   $$
2. **Kombiniertes Delta** (Kalibrierungsfaktor $0.75$ bei 2 Mates gegen Überzählung korrelierter Paar-Effekte):
   $$
   \Delta_{\text{comb}} =
   \begin{cases}
   \Delta_{\text{shrunk}, 1} & \text{falls } k = 1 \\
   0.75 \cdot (\Delta_{\text{shrunk}, 1} + \Delta_{\text{shrunk}, 2}) & \text{falls } k = 2
   \end{cases}
   $$
3. **`Best Pick`-Score:**
   $$
   S_{\text{trio}}(x) = \text{clamp}\!\left(w_{\text{base}}(x) + \Delta_{\text{comb}},\; 0.01,\; 0.99\right)
   $$
4. **Geschätzte Trio-Top-3-Winrate (`estimateArenaTrioWinrate`):** Für $v \in \{1, 2, 3\}$ valide Champions im Trio mit allen $\binom{v}{2}$ Paaren $P$:
   $$
   \hat{w}_{\text{trio}} = \text{clamp}\!\left(\frac{1}{v}\sum_{i=1}^{v} w_i + \frac{1}{|P|}\sum_{(a,b)\in P} \Delta_{\text{shrunk}}(a,b),\; 0.01,\; 0.99\right)
   $$
5. **Farbcodierung des Synergie-Deltas (`getArenaSynergyDeltaClass`):**
   * $\Delta \ge +0.015$ ($+1.5\text{ pp}$): `text-emerald-400`
   * $-0.015 < \Delta < +0.015$: `text-zinc-400`
   * $\Delta \le -0.015$ ($-1.5\text{ pp}$): `text-rose-400`

### Durchgerechnetes Beispiel (2 Teammates)
Kandidat Ahri ($w_{\text{base}} = 0.540$) mit Mate 1 Zyra ($\Delta_{\text{raw},1} = +0.032$, $n_1 = 320$) und Mate 2 Garen ($\Delta_{\text{raw},2} = +0.020$, $n_2 = 80$):
$$
\Delta_{\text{shrunk},1} = 0.032 \cdot \frac{320}{320 + 80} = 0.0256, \qquad \Delta_{\text{shrunk},2} = 0.020 \cdot \frac{80}{80 + 80} = 0.0100
$$
$$
\Delta_{\text{comb}} = 0.75 \cdot (0.0256 + 0.0100) = 0.0267\ (+2.7\,\%), \qquad S_{\text{trio}} = 0.540 + 0.0267 = 0.5667\ (56.7\,\%)
$$

### Arena Synergy Lookup & Tie-Breaker Details (`apps/frontend/src/utils/arena.ts`)
- **Bidirectional Pair Lookup (`lookupPairSynergy`):** Checks `candidate.synergies?.[teammateKey]` (`games > 0`), else falls back to `teammateStats?.synergies?.[candidate.key]` (`games > 0`).
- **Calibration Factor `0.75` (`computeArenaTrioSynergyScore`):** Triggered by **`pairDetails.length === 2`**, **not** `uniqueMates.length === 2` (if 2 mates are selected but only 1 has pair data, factor remains `1.0`). Ignores `!key`, `isArenaBraveryKey(key)`, `key === params.candidateKey` (self-synergy guard), and duplicates.
- **`estimateArenaTrioWinrate`:** When `validChampions === 0`, returns exactly `{ estimatedWinrate: 0.5, avgPlacement: 3.5, validChampions: 0, synergyBonus: 0 }`; rounds `avgPlacement` via `Math.round((placeSum / validChampions) * 100) / 100`.
- **`listSortedArenaChampions` Tie-Breakers:** `Math.abs(scoreB - scoreA) > 1e-6`, then `Math.abs(b.firstPlaceRate - a.firstPlaceRate) > 1e-6`, then `a.name.localeCompare(b.name)`. *(In `ArenaDraftView.tsx`, `mode === "synergy"` strictly sorts entries with `synergyDelta !== null` before `null`.)*

## 4.5 Automatischer 30-Tage-Build-Blend (`resolveArenaBuild` & `blendArenaBuildSnapshots`)

* **Champion-Stats (`resolveArenaChampionStats`):** Fallback auf 30-Tage-Dataset, sobald `currentPatch.games < 150` (`ARENA_MIN_PATCH_GAMES`). *Edge case:* if `primary` has `1..minPatchGames-1` games and `fallback` has `0`, it falls back to `primary` (`used30DayData: false`); even `primary` with `0` games beats `undefined`.
* **Build-Snapshots (`blendArenaBuildSnapshots` in `apps/frontend/src/utils/arena.ts`):** When `currentPatch.games < 2500` (`ARENA_BLEND_MIN_PATCH_GAMES`) and both snapshots contain data, winrate is always game-weighted:
  $$
  w_{\text{blend}} = \frac{n_{\text{cur}} w_{\text{cur}} + n_{30} w_{30}}{n_{\text{cur}} + n_{30}}
  $$
  Pickrate formula differs by list type (**correction** vs. blanket rule):
  * **`blendAugmentLists`, `blendItemStatLists` (`prismatics`, `boots`, `situational`), `blendStarterLists`:**
    $$
    p_{\text{blend}} = \min\!\left(1, \frac{n_{\text{cur}} + n_{30}}{N_{\text{cur}} + N_{30}}\right)
    $$
  * **`blendCoreBuildLists`:** Pickrate weights each snapshot's pickrate by its total snapshot games (not $n_{\text{cur}} + n_{30}$); keeps only $2 \le |\text{itemIds}| \le 3$ with `games > 0`; sorts `b.pickrate - a.pickrate || b.games - a.games`:
    $$
    p_{\text{blend,core}} = \min\!\left(1, \frac{\sum_{s \in \{\text{cur},30\}} p_s \cdot \max(1, N_s)}{\max(1, N_{\text{cur}} + N_{30})}\right)
    $$
  * **`blendSkillMaxOrders`:** Normalizes `pickrate` over sum of `gamesWeight` across all skill-max entries ($p = \frac{\text{gamesWeight}}{\sum \text{gamesWeight}}$), not $N_{\text{cur}} + N_{30}$; sorts `b.games - a.games || b.pickrate - a.pickrate`; `earlySkillOrder` keeps first present `entry.earlySkillOrder`.
  * **Stored `games` value:** Both snapshot level (`blendArenaBuildSnapshots`) and every blended entry store `Math.max(n_cur, n_30)` (not the sum); the sum is used only internally as `gamesWeight` for `winrate` and (for augments/items/starters) `pickrate`.
* **Asymmetry `needsThirty` (Dataset) vs. `resolveArenaBuild` (Frontend):**
  * `apps/dataset/src/arena.ts` (`mergeArenaBuildEntrySnapshots`): skips `thirtyDays` only when `current.games >= 2500 && current.augments.length > 0 && current.prismatics.length > 0`.
  * `apps/frontend/src/utils/arena.ts` (`resolveArenaBuild`): skips blending already when `current.games >= 2500 && (current.augments.length > 0 || current.coreBuilds.length > 0)` (`||` not `&&`, `coreBuilds` not `prismatics`). With `use30DayStabilize === false`, returns `current` (if `curGames > 0`) or `null`. With stabilize enabled, 5-step fallback order: (1) `current` sufficient → `"current-patch"`, (2) both `> 0` → `"blend"`, (3) only `thirty` `> 0` → `"30-days"`, (4) only `current` `> 0` → `"current-patch"`, (5) else `null`.

## 4.6 Deterministische Queue-1750-Trio-Auflösung (`selectArenaLocalSubteam`)

Gegeben `myTeam` und `localPlayerCellId` $c_{\text{local}}$ (Sortierung der Ausgabe stets strikt nach `cellId` aufsteigend):
1. Falls `subteamId` / `playerSubteamId` $\in [1, 16]$ gesetzt ist und $1 \le |\text{matched}| \le 3$: wähle genau diese Gruppe.
2. Sonst, falls $|\text{myTeam}| \le 3$: wähle `myTeam`.
3. Sonst, falls $|\text{myTeam}| = 18$ (Queue `1750`, 6×3 Arena): berechne $g = \lfloor c_{\text{local}} / 3 \rfloor$ und wähle exakt $\{m \in \text{myTeam} \mid \lfloor c_m / 3 \rfloor = g\}$.
   * *Live-Verifikation:* $c_{\text{local}} = 15 \implies g = 5 \implies \{15, 16, 17\}$.
4. Sonst, falls $|\text{myTeam}| = 16$ (8×2 Arena): analog $g = \lfloor c_{\text{local}} / 2 \rfloor$.
5. **Fail-Safe:** Bei jeder anderen Lobby-Größe ausschließlich `[localMember]` zurückgeben.
- **Subteam/Rust Bridge Implementation Details (`arena.ts`, `gameMode.ts`, `game_mode.rs`, `main.rs`, `live_client.rs`):**
  - `parseArenaSubteamId`: requires `Number.isInteger(raw) && raw >= 1 && raw <= 16`. `localIdx` matches `cellId === localPlayerCellId`, then `summonerId > 0`, then `puuid.toLowerCase()`; if `localIdx < 0`, returns `myTeam.length <= 3 ? sortByCellId([...myTeam]) : []`. Non-integer `cellId` sorts as `Number.MAX_SAFE_INTEGER`. Rust `source` tags: `"champ_select_subteam"`, `"champ_select_my_team"`, `"champ_select_cell_group"`, `"local_only_fallback"`.
  - **Frontend Queue Parity (`apps/frontend/src/utils/gameMode.ts`, `isArenaQueueOrMode`):** `ARENA_QUEUE_IDS = new Set([1700, 1710, 1750])`; `EXPLICIT_UNSUPPORTED_QUEUE_IDS` (`480, 490, 900, 1020, 1300, 1400, 1900, 2300, 2400`, plus `830..=899` and `1090..=1220`). Both `resolveDetectedGameMode` and `resolveGameModeState` upgrade even `lcuResolved === "unsupported"` or `snap.detectedMode === "unsupported"` to `"arena"` whenever `queueId ∈ {1700, 1710, 1750}` or trimmed uppercase `rawGameMode === "CHERRY"` (e.g. future queue `1760`) and not explicitly blocked.
  - **`extract_subteam_id` (`game_mode.rs:230-240`):** Checks `subteamId`, `playerSubteamId`, `subTeamId`, and `subteam.id` (including numeric strings via `parse_positive_u32_or_str`), accepts only `1..=16`.
  - **`merge_arena_trio_with_gameflow_identities` (`game_mode.rs:488-599`):** Never adds new players from `teamOne`/`teamTwo`/`players`; requires `existing.verified && 1 <= len <= 3` and `same_game_id` (`(Some(x), Some(y)) => x == y`, missing ID compatible). Matches strictly uniquely (duplicate resets match to `None`) via `puuid` (primary) or `summonerId` (fallback), assigns `source = "champ_select_gameflow_puuid"`.
  - **`summoner_cache` (`main.rs:220-258`):** Resolves missing `riotId`/`summonerName` for <= 3 Arena trio slots via `lol-summoner/v2/summoners/puuid/{p}`, then `lol-summoner/v1/summoners/{sid}`; cache cap `64` entries (`cache.clear()` on overflow).
  - **Overwrite Protection (`live_client.rs:370-441`):** `set_lcu_mode_and_trio` keeps a verified trio for the same `game_id` when the next trio is `!verified` or has fewer players without more resolved `riot_id`s (`existing.players.len() > next_trio.players.len() && count_trio_riot_ids(existing) >= count_trio_riot_ids(&next_trio)`). `set_champ_select_arena_trio` buffers the trio in `pending_champ_select_trio` while `last_lcu_mode == None` and promotes only on transition to `Some(AppGameMode::Arena)` (clears on any other mode).

## 4.7 Hover-/Lock-/Bravery-Prioritätsautomat & Smart-Situational-Filter

* **Slot-Auflösung (`resolveArenaSlotSelection`):**
  1. Abgeschlossene `pick`-Action (`completed === true`): prüfe Bravery (`champId <= 0` oder unbekannt in `knownChampionData`) $\to$ `locked: true`.
  2. Unvollendete `pick`-Action mit `championId > 0` oder Bravery (`< -1`) — **auch wenn `isInProgress === false`** (Ban-Phase!) $\to$ `hovered: true`.
  3. `championPickIntent` (`> 0` oder `< -1`) $\to$ `hovered: true`.
  4. `championId` (`> 0` oder `< -1`) $\to$ `hovered` falls Pick-Actions existieren, sonst `locked`.
* **18-Ban-Extraktion (`extractArenaAllBans`):** Sammelt `myTeamBans`, `theirTeamBans` und abgeschlossene `ban`-Actions, ignoriert strikt `cid <= 0` (insbesondere `-1` = „No Ban“), dedupliziert in stabiler Reihenfolge, Cap bei `ARENA_MAX_BANS = 18`.
* **Smart-Situational-Filter (`situationalFilter.ts`):**
  * Normalisiert Item-IDs via `normalizeOwnedItemId` (`@shakedown/core`, inkl. Ornn `baseItemId`) plus Arena-ID-Mapping (`/^22\d{4}$/` → 4-digit base `slice(2)` **only if** `Number(basePart) >= 1000`, excluding the entire `220000`–`220999` range, not just `220000`–`220011`; `isItemBuiltInLive` shares the exact same normalization as `filterBuiltCoreSituationalItems`).
  * Filterprädikat vor `.slice(0, limit)` (`limit = 6` in SR/ARAM, `limit = 9` in Arena):
    $$
    \text{keep}(item) \iff \neg\Big(\text{isInCoreBuilds}(item) \land \text{isBuiltInLiveGame}(item)\Big)
    $$
* **Additional Bravery / Selection / Verified-Teammate / EOG Cascades (`apps/frontend/src/utils/arena.ts`):**
  * **`isArenaBraveryChampionId` & `isArenaBraveryKey`:** `!Number.isFinite(championId)` returns `Boolean(options?.completed)`; when **incomplete**, `-1` ("No Ban / empty") is explicitly **not** Bravery (only `championId < -1`); when **completed**, `championId <= 0` or unknown in non-empty `knownChampionData` is Bravery. `isArenaBraveryKey` matches `""`, `"0"`, `"-2"`, `"-3"`, `"BRAVERY"` (`ARENA_BRAVERY_KEY`).
  * **`resolveArenaSlotSelection` Precedence:** On a completed `pick` action, `playerSel.championId !== 0` overrides `completedAction.championId`. For multiple incomplete pick actions (filtered to `championId > 0 || isArenaBraveryChampionId(championId)`), `.find(a => a.isInProgress)` wins first, else the **last** entry `activePickActions[activePickActions.length - 1]`. *(Note: code JSDoc still says `championId !== 0` and "in-progress" — real code accepts `isInProgress: false`, see `BUG-058`.)*
  * **`resolveArenaVerifiedTeammateKeys` (4-stage cascade):** (1) `snap.arenaVerifiedAllyRiotIds` (1..3, strict unique match `matches.length !== 1` rejects ambiguity; `verified = result.length >= 1`), (2) `arenaTrio.players` (same uniqueness rule, `stripTag(summonerName)` fallback when `riotId` missing), (3) `champSelectAllyKeys` only when `!snapActive` (`verified: true`), (4) solo fail-safe `result.slice(0, 1)` (`verified: false`).
  * **`extractArenaEogPlacement` (4-stage cascade, integer `1..6`) & `formatArenaPlacementOrdinal`:** (1) `eog.arenaPlacement`, (2) `eog.localPlayer.{subteamPlacement, placement, stats.SUBTEAM_PLACEMENT, stats.PLACEMENT}`, (3) `eog.teams[].players[]` matched via `puuid` or `summonerId > 0` (same 4 fields), (4) `eog.subteamPlacement` / `eog.placement`. Ordinal output: `1st`/`2nd`/`3rd`/`4th–6th`/`—`.

## 4.10 Empirische SR/ARAM Item-Builds, Runen, Summoners & Skill-Anomalien (Stages 4A–12)

### A) Empirische 3-Legendary-Aggregation (`apps/dataset/src/item-builds.ts` & `lolalytics/build-itemset.ts`)
1. **Endpoint:** `https://a1.lolalytics.com/mega/?ep=build-itemset&v=1&patch=${patch}&c=${slug}&lane=${lane}&tier=emerald_plus&queue=ranked&region=all` (3 Retries mit `250 * 2^attempt + jitter`, `10s` Timeout; 30D-Fetch nur bei `needsThirtyDayBuildSnapshot`).
2. **Aggregation (`itemSet3 + itemSet4 + itemSet5`):**
   * Exakte Kaufreihenfolge (`a_b_c`, **niemals** alphabetisch sortiert); Ornn-IDs (`7000..7049`) auf Basis-ID normalisiert; Tear-Familie über `TEAR_FAMILY_MAP` (`3040→3003`, `3042→3004`, `3121→3119`).
   * Strippt Boots, Support-Quest-Items (`3865..3877`, `from.includes("3867")`, `GoldPer && Lane`) und Items `< 1500g` (`MIN_CORE_ITEM_GOLD`).
   * Verwirft jede Kombi mit Mejai's (`3041`) oder Verletzung der 6 `MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
   * Fallback auf `builtBootSet3` + Slot-Synthese nur, falls `ep=build-itemset` keinen Pfad mit `games >= minPathGames` (`15` bei `< 500` Games, sonst `25`) liefert.

### B) `extractCoreBuilds`-Schwellen, Bayesian `HIGHEST_WR` & Display-Order-Hinweis
* **`MAX_CORE_BUILDS = 5`**, **`BAYESIAN_PRIOR_GAMES = 60`**, **`BAYESIAN_PRIOR_WR = 0.5`**:
  $$
  \text{bayesianScore}(n, w) = \frac{n \cdot w + 60 \cdot 0.5}{n + 60}
  $$
* **`HIGHEST_WR` (Popularity-Penalty-Fix, Stage 10):** Kandidat $\neq$ `MOST_POPULAR` gewinnt nur bei:
  * `(rawWeight >= 0.01 || games >= 300)` **AND** `games >= minHighestWrGames` (`15` / `20` / `30` bei `totalCoreGames < 500` / `< 1000` / `>= 1000`) **AND** `round4(winrate) > round4(mostPopular.winrate)`.
  * Rankt per `bayesianScore` absteigend; gespeichert und angezeigt wird immer die echte Raw-Winrate.
* **`ALT_STYLE` (unterschiedliches 1. Item):** `(rawWeight >= 0.008 || games >= 0.1 * mostPopular.games)` **AND** `games >= minAltStyleGames` (`15` / `25` / `40`). Keine harte Obergrenze für die Anzahl der `ALT_STYLE`-Einträge innerhalb der 5 Builds.
* **Same-1st-Item Cap:** Sobald mindestens 1 `ALT_STYLE`-Build existiert, werden Pfade mit `items[0] === mostPopular.items[0]` auf maximal **`3`** Zeilen gekappt; Same-1st-Item-Floor: `games >= minPathGames && (rawWeight >= 0.02 || games >= 0.15 * mostPopular.games)`.
* **Wichtige Schicht-Trennung (Dataset vs. Frontend):** `item-builds.ts` gibt `[0: MOST_POPULAR, 1: HIGHEST_WR?, ...tail sortiert nach games desc]` aus. Die **UI-Anzeige** in SR/ARAM (`apps/frontend/src/utils/coreBuildSort.ts`, seit `v1.6.1`) sortiert alle 5 Zeilen **strikt nach Pickrate absteigend** und platziert `Best WR` an seiner natürlichen PR-Position (bzw. `Popular · Best WR` in Zeile 1).

### C) Weitere Build-Extraktionsregeln (`item-builds.ts`)
* **Starters (`MAX_STARTERS = 3`) & Boots (`MAX_BOOTS = 3`):** `#1` immer (Boots `>= 5g`), `#2–#3` nur bei `pickrate >= 0.03 && games >= 20` (bzw. `0.04 && 10` bei `totalGames < 400`). Duplikat-Potions bleiben in `itemIds` für den Stack-Badge erhalten.
* **Support Upgrades (`MAX_SUPPORT_UPGRADES = 3`):** `#1` bei `>= 5% PR && >= 15g` (`10g` bei `< 400`), `#2–#3` bei `>= 4% PR && >= 20g` (`5% / 10g` bei `< 400`). Support-Slot-Shifting (`s1..s3 → s2..s4`) bei `s1.questPr >= 0.25 || (validPr1 < 0.15 && validPr2 >= 0.25)`.
* **Situational Items (`MAX_SITUATIONAL_ITEMS = 15`):** Rankt per `pickrate * (0.55 + Math.max(0, winrate - 0.45))` (Ausschluss von `coreBuilds[0]` + Nachfüllen über `popularItem`).
* **Rune Pages (`MAX_RUNE_PAGES = 4`):** Streng DDragon-validiert (Keystone, Primary-Slots 1–3, Secondary aus anderem Tree/2 verschiedenen Slots, 3 gültige Shard-Reihen); `#2–#4` nur bei `(pickrate >= 0.05 && games >= 50) || (games >= 0.15 * firstPage.games && games >= 30)`.
* **Summoner Pairs (`MAX_SUMMONER_PAIRS = 3`):** Flash (`"4"`) wird immer an Position 0 sortiert; `#2–#3` bei `pickrate >= 0.02 && games >= minPairGames` (`min(20, max(5, round(totalGames * 0.015)))`).
* **30D-Snapshot-Regel (`needsThirtyDayBuildSnapshot` & `resolveRoleBuild`):** Dual-Snapshot (`thirtyDays`) wird gespeichert und genutzt, wenn `currentPatch` fehlt, `< 1000` Games (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD`) hat oder `coreBuilds.length === 0` bzw. (im Scraper) `runePages.length === 0` (`MIN_PATCH_SNAPSHOT_GAMES = 15`, `FALLBACK_MIN_ROLE_GAMES = 30`). *(Rationale `600 -> 1000`: only `~55–65%` of matches reach a 3rd completed legendary — `600` role games yield `~350` 3-item games vs. `~600+` at `1000`. Stage-9B reference run `16.24.1`, `22s`: `item-builds.json` = `2.58 MB`, `173` champs, `857` roles [`759` `currentPatch`, `531` `thirtyDays` = `433` `< 1000` + `98` missing + `0` redundant `>= 1000`].)*
* **Exact Constants, Fallback Synthesis, Rune Shard Keys & `ep=build-itemset` Gating:**
  * **6 `MUTUAL_EXCLUSION_GROUPS` (`packages/core/src/builds/itemBuilds.ts:18-27`):** `lifeline` (`2525, 3156, 3053, 6673, 3003, 3040`; dataset `item-builds.ts:152` also checks `/<passive>\s*Lifeline\s*<\/passive>/i`), `armor_pen` (`3033, 3036, 6694, 3302, 3071`), `blight` (`3135, 3137, 8010, 3302`), `tear` (`3003, 3040, 3004, 3042, 3119, 3121`), `hydra` (`3074, 3748, 6698, 6631`), `immolate` (`3068, 6664`).
  * **`KNOWN_SUPPORT_QUEST_ITEMS` (`apps/dataset/src/item-builds.ts:53-62`):** `3865` (World Atlas), `3866` (Runic Compass), `3867` (Bounty of Worlds), `3869` (Celestial Opposition), `3870` (Dream Maker), `3871` (Zaz'Zak's Realmspike), `3876` (Solstice Sleigh), `3877` (Bloodsong).
  * **`ep=build-itemset` gating & Ornn (`apps/dataset/src/lolalytics/index.ts:89-118`, `item-builds.ts:624-642`):** `minViableGames = version === "30" ? 30 : 15`; `resolveCoreItemId` checks `item.requiredAlly === "Ornn" || (7000 <= Number(id) < 7050)` when `item.from?.length === 1`. *(Live DDragon `16.24.1` contains `0` separate Ornn upgrade IDs; guard kept for compatibility.)*
  * **Fallback without usable `ep=build-itemset` (`item-builds.ts:810-1085`):** uses direct `builtBootSet3` triples only if `directCoverage >= 0.2 && triples.size >= 2`; else slot synthesis (`c1: 6, c2: 8, c3: 12` items; `minSlotItemGames = 50` if `totalGames >= 1000`, else `min(40, max(10, round(0.03 * totalGames)))`):
    $$c_{\text{cond}} = \min\!\left(0.65, \frac{p_c}{\max(0.04, p_{\text{compat},3}, 0.5 \cdot p_{\text{tot},3})}\right), \qquad \hat{w} = \bar{w}_3 + 0.7 d_1 + 0.8 d_2 + d_3$$
    *(blends `0.7/0.3` with `pairAvgWr + d_3` when `pair.games >= 50`, and `0.4/0.6` with empirical triple WR when `triple.games >= 50`).*
  * **Starters / Boots / Situational:** `nonPotionStarterSig` strips `2003` (Health Potion) & `2055` (Control Ward) only from the dedup key (duplicate potions stay in `itemIds` for stack badge); `MIN_BOOTS_GOLD = 500`; `extractSituationalItems` merges `item4 + item5` with `minGames = min(25, max(8, round(totalGames * 0.006)))`. Boots are strictly data-driven (zero hardcoded champion exclusions; e.g. Cassiopeia `16.24.1` Mid buys `3009` Swiftness `52.02%`, `3111` Mercury's `14.73%`, `3020` Sorcerer's `13.28%`).
  * **`extractRunePages` (`item-builds.ts:1370-1695`):** combines `summary.pick.runes`, `summary.win.runes`, `runes.stats` (Keystone `[0]`, Minor Primary `[0]`, Minor Secondary `[1]`). Exact shard keys: Offense `["5008","5005","5007"]`, Flex `["5008f","5010f","5001f"]` (`f` suffix!), Defense `["5011","5013","5001"]`, default `[5008, 5008, 5001]`. Secondary-tree games estimate: $\max(n_{\text{topA}}, \text{round}(\sum n_{\text{sec,slot}} / 2))$; `minRuneGames = min(20, max(5, round(totalGames * 0.015)))`; remaining-quota distribution (`remainingPrimary`/`remainingSecondary`) prevents double counting; alt secondary requires `>= max(minRuneGames, round(0.03 * totalGames))`.

### D) Rezept-Evaluation, Lv 1–11 Skill-Anomalien & Alternative Max Orders (`packages/core/src/builds/`)
* **`evaluateItemRecipe` (`itemBuilds.ts`):** Matcht zuerst **direkte** Komponenten gegen das Live-Inventar (verhindert, dass ein bereits fertiges Epic-Item von losen Basis-Items umgangen wird), danach rekursiv `consumeSubcomponentGold` für `remainingGold`, `requiredCount` und `ownedCount`.
* **`analyzeSkillOrder` (`skillAnomalies.ts`):** Benötigt `sequence.length >= 7` (bevorzugt `qwik.skill15` mit **11 Einträgen**, Fallback `skill10`/`skill6`):
  * `early_split`: Basis-Skill $\neq$ `firstMaxSlot` erreicht Rank `2..4` mit mindestens einem freiwilligen Rank-Up (`ranksBefore[firstMaxSlot] < Math.min(5, Math.ceil(level / 2))`) vor `firstMaxLevel` → Badge `{pausedRank}× {candidate} → {firstMaxSlot} MAX` (UI: `Max`), Pivot-Level markiert.
  * `4/4/1`-Split-Fallback: Wenn bis Lv 10–11 kein Basis-Skill Rank 5 erreicht und `ranks.R < 3`, gilt der letzte Rank-4-Skill als `firstMaxSlot`.
  * `early_double` (sekundär): 2. Punkt in einen Basis-Skill auf Lv 3 vor Freischalten des 3. Basis-Skills auf Lv 4 → Badge `2× {slot} @ LV3`.
* **`skillMaxOrders` & `resolveActiveSkillOrderView` (`item-builds.ts`, `skillOrder.ts`, `ChampionBuildsView.tsx`):** Bis zu `MAX_SKILL_MAX_ORDERS = 3` distinct Max Orders, jede gepaart mit eigener passender `earlySkillOrder` (`findBestSkillSequenceInRows`). Matching-Kaskade in `doesSkillSequenceMatchMaxOrder` / `inferSkillOrderFromSequence`: (1) `full`-Match (`firstMax === order[0]` **und** `secondHint === order[1]` falls eindeutig; Udyr `R`-Stance zählt bei `counts.R === 5` bzw. `>= 3` ebenfalls als gültige `firstMax`/`secondHint`), (2) `first`-Match (`firstMax === order[0]`), (3) sonst `undefined` statt widersprüchlicher Sequenz. `resolveActiveSkillOrderView` schützt im Frontend auch Legacy-Datasets (blendet `snapshot.earlySkillOrder` bei Nicht-Übereinstimmung aus und zeigt es erst bei Klick auf die passende `Alt Max`-Order).
  * *Verifiziertes Live-Audit (`16.24.1`, `v1.5.4`, vor Scraper-Fix):* **12 / 859** SR First-Max-Widersprüche (u. a. **Shaco JGL** `110.053g`: `W>E>Q` `36.5% / 54.2% WR` vs. `Lv 1–11 = E>Q>W` `26.5% / 49.5% WR`; **Kog'Maw MID** `12.486g`: `W>E>Q` `41.8% / 54.0% WR` vs. `Lv 1–11 = E>Q>W` `29.8% / 51.0% WR`; Rammus SUP `1.991g`, Alistar TOP `1.646g`, Nasus SUP `1.290g`, Volibear SUP `582g`, Rek'Sai MID `503g`, Udyr BOT `169g` mit `R_count=1`, Kennen JGL `126g`, Thresh JGL `111g`, Anivia JGL `32g`, Lulu JGL `31g` — *Udyr TOP/MID/SUP/ARAM hatten `R_count=6` und stimmten überein!*), **14** SR Second-Max-Inversionen (u. a. **Urgot** auf allen 5 Rollen: `W>Q>E` `56.0% / 53.8% WR` vs. `E-W-Q-W-W-R-W-E-W-E-R`), **0 / 173** echte ARAM First-Max-Widersprüche.
  * Frontend-Anzeige-Gates für Alternativen: `MIN_ALT_SKILL_MAX_PICKRATE = 0.05`, `MIN_ALT_SKILL_MAX_GAMES = 100`, WR-Highlight ab `SIGNIFICANT_ALT_SKILL_WR_GAIN = 0.01` (`+1.0 pp`).
* **Ruby-Crystal-Safe `isItemOwned` & `resolveRoleBuild` Fallback (`packages/core/src/builds/itemBuilds.ts`):** `isItemOwned` returns `true` only when the completed target item (or Ornn `baseItemId` via `normalizeOwnedItemId`) is in `inventoryItemIds` — loose components never flag the parent core item. When `isItemOwned === true`, `evaluateItemRecipe` short-circuits immediately with `{ owned: true, remainingGold: 0, components: [] }`. If `preferredRole === null` or missing, `resolveRoleBuild` picks the champion's role with the highest `resolved.snapshot.games`.
* **`extractEarlySkillOrder` 5-Step Cascade & `extractSkillMaxOrders` (`apps/dataset/src/item-builds.ts:461-607`, `SKILL_DIGIT_TO_SLOT = {1:Q, 2:W, 3:E, 4:R}`):**
  * `extractEarlySkillOrder(qwik, preferredOrder)`: (1) `findBestSkillSequenceInRows(qwik.skill15, 11, preferredOrder)`, (2) `qwik.summary?.pick?.skillorder?.id` (11 chars; checked via `doesSkillSequenceMatchMaxOrder(parsed11, preferredOrder, "first")` when set), (3) `findBestSkillSequenceInRows(qwik.skill10, 10, preferredOrder)`, (4) `findBestSkillSequenceInRows(qwik.skill6, 6, preferredOrder)`, (5) `qwik.summary?.pick?.skillorder?.id` (6 chars; same `"first"` guard).
  * `extractSkillMaxOrders(qwik)`: parses `qwik.skillOrder` (empty-map fallback: `qwik.summary?.pick?.skillpriority` at `prPct=100` & `qwik.summary?.win?.skillpriority` at `prPct=0`), extracts <= 3 unique tokens from `{Q,W,E,R}` (includes `R` for Udyr), aggregates `games`/`wins` by `order.join(">")`, normalizes `pickrate = round4(clamp01(entry.games / totalGames))` (fallback `entry.prPct / 100`), sorts `games desc || pickrate desc || winrate desc`, caps at `MAX_SKILL_MAX_ORDERS = 3`, attaches per-entry `earlySkillOrder`.
  * **Stage-12 Live Reference Probes (Patch `16.24`, read-only verified):**
    * `annie` (`middle`): `Lv 1–11 = Q,W,E,Q,Q,R,Q,W,Q,W,R` | `Q>W>E` (`88.52% PR, 54.9% WR, 22,510g`), `W>Q>E` (`6.84% PR, 57.2% WR, 1,740g`), `Q>E>W` (`4.42% PR, 55.1% WR, 1,125g`).
    * `annie` (`support`): `Lv 1–11 = Q,E,W,Q,Q,R,Q,W,Q,W,R` | `Q>W>E` (`69.32% PR, 54.2% WR, 1,939g`), `Q>E>W` (`14.16% PR, 57.8% WR, 396g`), `E>Q>W` (`9.62% PR, 52.0% WR, 269g`).
    * `janna` (`support`): `Lv 1–11 = W,Q,E,W,W,R,W,E,W,E,R` | `W>E>Q` (`49.67% PR, 53.1% WR, 18,352g`), `E>W>Q` (`44.72% PR, 53.7% WR, 16,522g`), `E>Q>W` (`2.63% PR, 51.7% WR, 973g`).
    * `udyr` (`jungle`): `Lv 1–11 = Q,R,W,E,Q,Q,Q,E,Q,E,Q` | `Q>E>W` (`59.56% PR, 54.6% WR, 9,115g`), `R>W>Q` (`15.15% PR, 49.7% WR, 2,318g`), `R>E>Q` (`9.98% PR, 54.3% WR, 1,528g`).
* **`static-game-data.ts` Active Extractions (retained after Stage 12 `ADR-032`):**
  * `parseItemHaste` / `buildItemHasteMap`: strips `<stats>...</stats>` HTML, removes `Basic/Ultimate (Ability) Haste` & `Summoner (Spell) Haste` before matching global AH (`/(?<![A-Za-z])(\d+(?:\.\d+)?)\s+Ability\s+Haste\b/gi`), maps `basicAbilityHaste`/`ultimateHaste` over full cleaned description. Keeps items with any haste `> 0` (covers Ornn masterworks automatically).
  * `extractCDragonSpellRecharge`: fetches `v1/champions/{numericId}.json` (`CDRAGON_CONCURRENCY = 15`, `10s` timeout, `3` attempts, fail-soft per champ); adopts `ammo.ammoRechargeTime` only if: (1) `ammo.maxAmmo.slice(0, maxrank)` has >= 1 value `> 1`, (2) optional leading `0` offset skipped with exactly `maxrank` positive values, (3) **all** values satisfy `val >= (baseCooldown[idx] ?? 0)` (excludes non-charge slots like Warwick W / LeBlanc R).
  * `parseBasicSkillOrder` / `extractRoleSkillOrder`: sorts `qwikData.skillOrder` by `games desc || pickrate desc` (fallback `summary.pick.skillpriority.id`), deduplicates `Q/W/E` (ignores `R`), fills missing 3rd basic skill if `seen.length === 2`.
  * `assertValidStaticGameData`: throws hard if `!ddragonVersion || champions < 120 || items === 0`.
  * **Stage-1 Reference Values (DDragon `16.24.1`, `129,328` B pre-Stage-10):** `173` champs, `232` haste items, `865` `(champ, role)` `skillOrders`, `19` charge spells (Caitlyn W `[26,22,18,14,10]`, Teemo R `[35,30,25]`, Vi E `[12,11,10,9,8]`). Special `maxrank`: Udyr (`77`: `6/6/6/6`), Jayce (`126`: `6/6/6/1`), Karma (`43`: `5/5/5/4`). Haste spot-checks: Shojin (`3161`: `25` Basic), Malignance (`3118`: `15` Global + `20` Ult), Hexplate (`3073`: `30` Ult), Fiendhunter Bolts (`2512`: `30` Ult), Ionian Boots (`3158`: `10` Global), Black Cleaver (`3071`: `20` Global), Ornn Frozen Heart (`323110`: `25` Global).
* **`summarizeTeamDamageProfile` (`packages/core/src/damage-distribution/damage-distribution.ts:127-225`) & `buildEnemyMatchCallouts` (`apps/frontend/src/utils/matchCallouts.ts:171-304`):**
  * `summarizeTeamDamageProfile`: normalizes each champion profile individually to shares ($p_{\text{phys},i} = d_{\text{phys},i}/D_i$, equal weight `1.0` per SR champion — contrast to ARAM raw-value sum). Per-champion fallback: `dataset[champ][role]` → `fallbackDataset[champ][role]` → highest-games role in `fallbackDataset` → highest-games role in `dataset` (`resolveBestRoleDamageProfile`). Thresholds (AD checked before AP): `FULL_AD`/`FULL_AP` `>= 0.82`, `HEAVY_AD`/`HEAVY_AP` `>= 0.72`, else `null`.
  * `buildEnemyMatchCallouts`: caps output at `4` (`callouts.slice(0, 4)`). Damage callouts require `damageSummary.validChampions >= 2`. Roster callouts require `enemies.length >= 2` (5 alias sets): `HEAVY_HEAL_CHAMPIONS` (`15`, `+2` pts) + `MODERATE_HEAL_CHAMPIONS` (`21`, `+1` pt) → `High Healing`/`Anti-Heal` at `healScore >= 4`; `TANK_CHAMPIONS` (`24`) + `FRONTLINE_BRUISERS` (`21`) → `Tank Heavy` at `tankCount >= 2 || (tankCount >= 1 && tankCount + juggernautCount >= 3)` or `Squishy Comp` at `enemies.length >= 4 && tankCount === 0 && juggernautCount === 0`; `HIGH_CC_CHAMPIONS` (`42`) → `Heavy CC` at `ccNames.length >= 3`. Fallback `Balanced Comp` (`Mixed`) if `callouts.length === 0 && enemies.length >= 3`.

## 4.12 Classic ARAM Pipeline, Benchmaxxing-Mathematik, SR All Random Hybrid & Custom-Game-Allowlist (`v1.5.0`)

### A) Dedizierte 1-Request-ARAM-Scraper-Pipeline (`apps/dataset/src/aram.ts`, `qwik.ts`, `item-builds.ts`, `static-game-data.ts`)
* **Quelle:** Exakt 1 Request pro Champion an `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (sowie `patch=30` für `aram-dataset-30-days.json`, `version: "30"` analog SR) über `fetchLolalyticsModeQwikChampion(..., "aram")` (`maxAttempts = 4`, `12s` Timeout, Backoff-Retry bei `429`/`5xx`, `undefined` bei `404`). **Keine** Calls auf `a1.lolalytics.com/mega/?ep=build-team` oder `ep=build-itemset` (`BUG-043`). *(Live probe proofs: `mega` requires slug `c=annie` [`cid=1` returns `200 no-json` / `{ keys: ["status"] }`]; with `c=annie&tier=all&region=all&patch=30&lane=middle`, `queue=450` and `queue=ranked` returned byte-identical SR payloads [`team.top[0]=[86,53.69,2.07,0.44,4.61,26169]`, `itemSet1[0]=["3118",43559,13935]`, lanes `top/jungle/bottom/support` even with `lane=all&tier=emerald_plus`]. True ARAM HTML `/lol/annie/aram/build/?patch=30` [`531,408` B]: `hasQwikJson: true`, `Guardian Orb (3112): true`, `mega eps: []`, `mode: "aram"`, no `enemy`/`team` matrices. Mayhem routes `/aram-mayhem/build/`, `/mayhem/build/`, `/kiwi/build/` all returned HTTP `404` [`location: null`].)*
* **Qwik-Root & Robustheit:** `extractQwikData(text, { requireEnemy: false })`, da ARAM-Qwik-Roots keinen `enemy`-Key enthalten; fehlendes `skill6` (z. B. Aphelios/Udyr) oder fehlende Current-Patch-Daten lassen `earlySkillOrder` / `currentPatch` sauber `undefined` statt den Champion/Lauf abzubrechen.
* **Unkalibrierte WR & Roh-Damage-Skala:** `aram-dataset.json` speichert die echte beobachtete ARAM-WR (`round4(clamp01(wrPct / 100))`) **ohne** `removeRankBias(...)` sowie `avgWinrate` (spielgewichtetes Tier-Mittel). `normalizeDamageProfile` behält exakt die rohe Lolalytics-Skala von SR `ChampionDamageProfile` (`physical`, `magic`, `true`).
* **Map-12-Filter (`ARAM_BUILD_EXTRACTION_OPTIONS`):** `mapId: "12"`, `includeSupportUpgrades: false`, `allowSupportSlotShift: false`, `allowedSpellModes: ["CLASSIC", "ARAM"]`. Gegen DDragon `16.24.1` verifiziert: `item.maps["12"] === true` behält Map-12-exklusive Items wie **ARAM Hubris (`126697`)** und **Guardian-Starter (`2051` Horn, `3112` Orb, `3177` Blade, `3184` Hammer)** in `starters` (`950g < MIN_CORE_ITEM_GOLD = 1500g` → automatisch aus `coreBuilds` rausgehalten), während SR-only (`3041`, `3865`, `3010`, `6697`) und Arena-only (`223006`) rausfliegen. `coreBuilds` wird ohne `ep=build-itemset` aus `builtBootSet3` + `item1`–`item5` gefüllt.
* **Pipeline-Reihenfolge & Isolation:** `aram-item-builds.json` wird **vor** `static-game-data.json` generiert (`index.ts`), damit `buildItemMetaMap` und `resolveOrnnBaseItemId` `maps["12"] === true` inkl. `item.from`-Rekursion und `aramItemBuilds`-Referenzen indizieren. `buildSummonerSpellsMap` akzeptiert `"ARAM"` (`32` Mark/Snowball, `13` Clarity). ARAM-Skill-Orders landen **ausschließlich** in `aram-item-builds.json`, niemals in `staticGameData.skillOrders`.

### B) Kalibrierte ARAM-Team-WR & Counterfactual-Bench-Deltas (`apps/frontend/src/utils/aramBench.ts`)
* **30-Tage-Fallbacks:** Champion-Stats fallen bei fehlendem Eintrag oder `games < ARAM_MIN_PATCH_GAMES` (`150`) auf `aramDataset30Days` zurück (inkl. Damage-Profil-Fallback bei `rawTotal <= 0`). Build-Snapshots fallen via `resolveAramBuild` bei `< ARAM_BUILD_MIN_PATCH_GAMES` (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`) oder `coreBuilds.length === 0` auf `thirtyDays` zurück.
* **Rohwert-gewichtete Team-Damage-Balance (`computeAramTeamDamageBalance`):** Summiert die rohen `damageProfile.{physical, magic, true}`-Werte aller gültigen Ally-Champions (damit High-Damage-Carries realistisch stärker gewichten als Low-Damage-Tanks):
  $$
  p_{\text{phys}} = \frac{\sum d_{\text{phys}}}{D_{\text{tot}}}, \quad p_{\text{mag}} = \frac{\sum d_{\text{mag}}}{D_{\text{tot}}}, \quad p_{\text{true}} = \frac{\sum d_{\text{true}}}{D_{\text{tot}}}, \quad D_{\text{tot}} = \sum (d_{\text{phys}} + d_{\text{mag}} + d_{\text{true}})
  $$
  Skew-Erkennung: `p_phys >= 0.65` → `neededType = "magic"` (`"Heavy AD · Needs AP"`); `p_mag >= 0.65` → `neededType = "physical"` (`"Heavy AP · Needs AD"`). Gegner-Adapter `toEnemyTeamDamageSummary` nutzt `>= 0.82` (`FULL_AD`/`FULL_AP`) bzw. `>= 0.72` (`HEAVY_AD`/`HEAVY_AP`).
* **Stetige Damage-Skew-Penalty (`computeDamageSkewPenalty`):** Mit $d_{\max} = \max(p_{\text{phys}}, p_{\text{mag}})$:
  $$
  \text{penalty}(d_{\max}) =
  \begin{cases}
  0 & \text{falls } d_{\max} \le 0.65 \\
  0.02 \cdot \dfrac{d_{\max} - 0.65}{0.85 - 0.65} & \text{falls } 0.65 < d_{\max} < 0.85 \\
  0.02 & \text{falls } d_{\max} \ge 0.85
  \end{cases}
  $$
* **Log-Odds-zentrierte Team-Winrate (`estimateAramTeamWinrate`):** Zentriert jede Ally-Winrate auf `aramDataset.avgWinrate` (bzw. `aramDataset30Days.avgWinrate`, Fallback `0.50`) gegen Emerald+-Inflation (`WR_EPS = 1e-4`):
  $$
  \text{EstWR}(T) = \text{clamp}\!\left(\sigma\!\left(\sum_{c \in T} \big(\text{logit}(w_c) - \text{logit}(w_{\text{avg}})\big)\right) - \text{penalty}(d_{\max}(T)),\; 10^{-4},\; 1 - 10^{-4}\right)
  $$
* **Exakte Counterfactual-Bench-Deltas (`evaluateAramBenchDeltas`):** Erhält strikt die **exakte LCU-Client-Reihenfolge** von `benchChampions` (keine Umsortierung!) und berechnet für jeden Bank-Champion beim Tausch des **lokalen Spielers** (`localPlayerSlotIndex`):
  $$
  \Delta(b) = \text{EstWR}(T_{\text{local} \leftarrow b}) - \text{EstWR}(T_{\text{aktuell}})
  $$
  *(Konsistenz-Garantie: $\text{EstWR}_{\text{aktuell}} + \Delta(b) \equiv \text{EstWR}_{\text{swap}}$.)*
  * `isBestPick = true`: Erstes Maximum mit $\Delta \ge +0.005$ (`+0.5 pp`, `ARAM_BEST_PICK_MIN_DELTA`).
  * `balanceTag: "+AP" | "+AD"`: Wenn der Champion $\ge 0.55$ Anteil im fehlenden Schadenstyp hat (`ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD`) **und** den Skew spürbar senkt (`penaltyReduction >= 0.0015` oder bei `d_max >= 0.85` eine Reduktion um `>= 0.05`).
* **Custom-ARAM-Verfügbarkeit (`getAramManualChampionStatus`):** In `BLIND_PICK` (`3200`) werden Bans und gegnerische Picks ignoriert (nur eigene gelockte Picks sperren wegen Mirrors); in `DRAFT_MODE` (`3210`) und `TOURNAMENT_DRAFT` (`3230`) markiert der Helper teamübergreifend `banned`, `ally_picked` und `enemy_picked`.

### C) Custom SR All Random Counterfactual Bench-Engine (`apps/frontend/src/utils/srAllRandomBench.ts`)
* Nutzt direkt die echte kalibrierte `packages/core`-Pipeline (`getTeamComps`, `analyzeDraft` mit `blend30DaysBase: true`, `ratingToWinrate`, `getTeamDamageDistribution`), identisch zu `DraftAnalysisContext` / SR `TeamSidebar` (read-only).
* **Frische Rollenlösung pro Counterfactual-Swap:** Beim Tausch von `localPlayerSlotIndex` gegen einen Bank-Champion wird `role: undefined` gesetzt, damit alte Slot-Rollen **niemals** auf den neuen Champion fixiert bleiben (z. B. Tank → ADC löst alle 5 Rollen optimal neu).
* **Delta & Memoisierung:** $\Delta(b) = \text{SRDraftWinrate}(T_{\text{local} \leftarrow b}) - \text{SRDraftWinrate}(T_{\text{aktuell}})$ in **exakter LCU-Client-Reihenfolge**, `isBestPick` ab $\Delta \ge +0.005$ (`SR_ALL_RANDOM_BEST_PICK_MIN_DELTA`), memoisiert via `createSrAllRandomBenchMemo()` über `(allySlots, benchChampions, localPlayerSlotIndex, minPickratePct, datasetRefs)`.

### D) Strikte 4-Zustände-Mode-Allowlist & Custom-Game-Erkennung (`apps/frontend/src-tauri/src/game_mode.rs`)
* **Auswertungsreihenfolge (`classify_game_mode_with_custom`):**
  1. `game_mode == "PRACTICETOOL"` (case-insensitive) → **`sr`**.
  2. Positive `queue_id > 0`: `400 | 420 | 440 | 700 | 3100..=3140` → **`sr`**; `450 | 720 | 3200..=3230` → **`aram`**; `1700 | 1710 | 1750` → **`arena`**; explizite Blocklist `480 | 490 | 830..=899 | 900 | 1020 | 1090..=1220 | 1300 | 1400 | 1900 | 2300 | 2400` → **`unsupported`**; zukünftige `CHERRY`-Queues → **`arena`**; alle sonstigen positiven Queues → **`unsupported`**, **außer** `is_custom_game == true` (dann Fallthrough zu Schritt 3).
  3. Ohne positive `queue_id` (oder bestätigte Custom-Queue): `"ARAM"` → **`aram`** *(unabhängig von `map_id`)*; `"CHERRY"` → **`arena`**; `"CLASSIC"` mit `None | Some(11)` → **`sr`**; jeder andere nicht-leere String → **`unsupported`**.
  4. Map-Fallback nur wenn sowohl `queue_id` als auch `game_mode` fehlen: `11 → sr`, `12 → aram`, `30 → arena`, sonst `unsupported`.
* **`is_custom_game` (4-fach OR):** `gameData.isCustomGame == true` **oder** `lobby.gameConfig.isCustom == true` **oder** `gameData.queue.category` (case-insensitive) `== "CUSTOM"` **oder** `queue_id ∈ {3100..=3140, 3200..=3230}`.
* **`rawGameMode`/`mapId`-Fallbacks:** `queue.gameMode` → `map.gameMode` → `gameData.game.gameMode` (leere `""` ignoriert); `map.id` → `queue.mapId`.
* **`pickType`-Normalisierung & Ableitung:** `normalize_pick_type` mappt Riot-Strategie-Strings (inkl. `*PickStrategy`, `SimulPickStrategy`, `RandomPickStrategy`) auf `"BLIND_PICK" | "DRAFT_MODE" | "TOURNAMENT_DRAFT" | "ALL_RANDOM"`. Priorität: `/lol-lobby/v2/lobby` (`gameConfig.pickType`) → Gameflow (`gameData.game.pickType` / `gameData.queue.gameTypeConfig.pickMode`) → `derive_pick_type_from_queue_id` (`3100|3200 → BLIND_PICK`, `3110|3210 → DRAFT_MODE`, `3120|3220 → ALL_RANDOM`, `3130|3230 → TOURNAMENT_DRAFT`). `needs_lobby_fallback` feuert in leerer `Lobby`, bei Custom-/bekannten Custom-Queues (`Lobby|ChampSelect|GameStart|InProgress`) und bei `queue_id <= 0` (`Lobby|ChampSelect`) solange `pickType` fehlt.
* **Idle-Phase & `benchChampions`:** `phase == "None"` (oder leere `Lobby` ohne Queue/Mode/Map) → `resolvedMode: null`. `normalize_champ_select_session` synchronisiert `benchEnabled`, `benchChampions` und `benchChampionIds` defensiv, filtert `<= 0` und behält strikt die Einfüge-Reihenfolge bei.

