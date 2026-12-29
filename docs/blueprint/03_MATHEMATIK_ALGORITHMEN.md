# 4. Vollständige Mathematik, Algorithmen & Logik

## 4.1 Variablen- und Einheiten-Glossar

| Symbol | Bedeutung | Datentyp | Einheit / Bereich |
| :--- | :--- | :--- | :--- |
| $n$ | Anzahl beobachteter Spiele (`games`) | `number` (int) | $[0, \infty)$ |
| $w_{\text{raw}}$ | Rohe beobachtete Winrate (`rawWinrate`, Top-3-Rate in Arena) | `number` (float) | $[0, 1]$ |
| $w_{\text{prior}}$ | Prior-Winrate (Champion Base-WR oder gewichtetes Gruppenmittel) | `number` (float) | $[0, 1]$ |
| $w_{\text{adj}}$ | Bayesian-geschrumpfte Winrate (`adjustedWr`) | `number` (float) | $[0, 1]$ |
| $m$ | Prior-Gewicht / Pseudocount (`priorWeight`) | `number` (int) | Arena: $\{80, 120\}$; SR `HIGHEST_WR`-Ranking: $60$ |
| $p$ | Pickrate (`pickrate`, `pr`) | `number` (float) | $[0, 1]$ |
| $\Delta_{\text{raw}}$ | Rohes Paar-Synergie-Delta (`team.middle` `delta1` aus Lolalytics) | `number` (float) | $[-1, 1]$ |
| $\Delta_{\text{shrunk}}$ | Bayesian-geschrumpftes Paar-Synergie-Delta gegen $0$ | `number` (float) | $[-1, 1]$ |
| $S_{\text{trio}}$ | Kombinierter Trio-Synergie-Score (`synergyScore` / `Best Pick`) | `number` (float) | $[0.01, 0.99]$ |
| $c$ | LCU `cellId` eines Spielers in Champ Select | `number` (int) | $[0, 17]$ (Queue `1750`) |
| $T$ | `GLOBAL_LOGIT_TEMPERATURE` der SR-5v5-Engine | `number` (float) | `1.00` (Stage 11; zuvor `0.55`) |
| $\gamma_t$ | Train-kalibrierter Zeit-Bucket-Multiplikator für `computeSmoothedScalingCurve` | `number` (float) | `[4.6, 3.319, 0.327, 2.63, 2.844]` |
| $k_{\text{EB}}$ | Empirical-Bayes-Prior für den Train-Scaling-Index (`lateMinusEarlyLogit`) | `number` (int) | `50` Spiele |
| $\lambda_{\text{comp}}$ | L2-Regularisierung pro Sample in Modul C (`1.0 / trainN`) | `number` (float) | `3.26e-5` bei $N_{\text{train}} = 30.646$ |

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

## 4.8 Kalibrierte 5v5 SR Draft-Engine & Game-Length-Kurve (Stage 11, Validiert auf $N = 51.076$)

### 5v5 Logit-Aggregation (`packages/core/src/draft/scoring.ts` & `analysis.ts`)
Für einen vollständigen 5v5-Draft skaliert die Engine die drei Komponenten Basis-Winrate ($z_{\text{base}}$), 25 paarweise Matchups ($z_{\text{matchup}}$) und 20 paarweise Synergien ($z_{\text{synergy}}$) mit strikter Zero-Sum-Symmetrie ($\alpha_{\text{blue}} = 0$):
$$
z_{\text{total}} = T \cdot \Big(w_{\text{base}} \cdot z_{\text{base}} + w_{\text{matchup}} \cdot d_{5\text{v}5} \cdot z_{\text{matchup}} + w_{\text{synergy}} \cdot d_{5\text{v}5} \cdot z_{\text{synergy}}\Big)
$$
mit den in Stage 11 auf `CALIBRATED_DRAFT_PARAMS` festgelegten Parametern:
* **Temperatur:** $T = \texttt{GLOBAL\_LOGIT\_TEMPERATURE} = 1.00$ *(vorher `0.55`; konservative Rundung des Train-Optimums `1.0934` zur Korrektur des leicht zu steilen Validation-Slopes `0.9376` bzw. Holdout-Slopes `0.9060`)*.
* **Komponenten-Gewichte & Damping:** $w_{\text{base}} = 0.85$, $w_{\text{matchup}} = 1.33$, $w_{\text{synergy}} = 1.13$, $d_{5\text{v}5} = \texttt{interactionDamping} = 0.80$.
  * **Effektive 5v5-Gesamt-Multiplikatoren:** Base $= 0.850$, Matchup $= 1.33 \times 0.80 = 1.064$, Synergy $= 1.13 \times 0.80 = 0.904$ (Verhältnis Matchup/Base steigt von `0.80` auf `1.25`; Synergy/Base von `0.80` auf `1.06`).
  * **Mathematische Parität zur Post-Hoc-Regression:** Die 4-Parameter-Post-Hoc-Regression auf `balanced_30d` ($T = 0.55, d = 0.80$) ergab $\beta_{\text{base}} = 1.4677, \beta_{\text{matchup}} = 2.6779, \beta_{\text{synergy}} = 2.2726 \implies$ effektive Gewichte $0.807 / 1.178 / 1.000$. `shadow_pure_prediction_opt` ($T = 1.0934$) mit $d = 0.80$ trifft dies exakt ($0.929 / 1.165 / 0.993$); ohne $d = 0.80$ lägen Matchups/Synergien $+24\,\%$ zu hoch.
* **Bayesian & Reliability Priors:** `basePriorGames = 180`, `PAIR_RELIABILITY_K_LANE = 500` (vorher `450`), `PAIR_RELIABILITY_K_CROSS = 1400` (vorher `1500`).
* **Option-A-Empfehlungs-Heuristiken (UX-Safe):** `pickrateRefPct = 0.25%` (vorher `2.30%`), `lowPickratePenalty = 3.0` (`-3.00 ELO`, vorher `3.5`), `metaPresenceBonus = 0.25` (vorher `2.8`), `blindPickRiskWeight = 0.35` (unverändert), `blend30DaysBase = true` (immer aktiv bei `< 1.000` Games; `BLEND_30_DAYS_PRIOR_GAMES = 3000`).

### Elementary SR 5v5 Log-Odds, Calibration, Breakdown, Bans & Preprocessing Formulas
- **Natural Log-Odds & Elo Bridge (`packages/core/src/rating/ratings.ts`):**
  $$\texttt{ELO\_SCALE} = \frac{400}{\ln 10} \approx 173.7178, \qquad \operatorname{logit}(p) = \ln\!\frac{p_{\text{clamp}}}{1 - p_{\text{clamp}}}, \quad p_{\text{clamp}} = \text{clamp}(p, 0.001, 0.999)$$
  $$\sigma(z) = \frac{1}{1 + e^{-z}}\ (\text{numerically stable for } z \ge 0\text{ vs. } z < 0), \qquad \operatorname{logitToRating}(z) = z \cdot \texttt{ELO\_SCALE}, \qquad \operatorname{ratingToLogit}(d) = \frac{d}{\texttt{ELO\_SCALE}}$$
  *(Legacy `winrateToRating` clamps to `[0.0001, 0.9999]`; `ratingToWinrate(d) = 1 / (1 + 10^{-d/400})`.)*
- **Match Pickrate, Effective Pickrate & Hill Weight (`packages/core/src/draft/scoring.ts:44-79`):**
  $$\text{PR}_{\text{match}} = \frac{\text{games}}{\text{totalRoleGames}} \cdot 200\ [\%], \qquad \text{PR}_{\text{eff}} = \frac{\text{PR}_{\text{match}}}{\max(0.15,\; 1 - \text{clamp}(\text{banRate}, 0, 1))}, \qquad w_{\text{PR}} = \frac{\text{PR}_{\text{eff}}^{\alpha}}{\text{PR}_{\text{eff}}^{\alpha} + \text{Ref}^{\alpha}}$$
  with `pickrateRefPct = 0.25`, `pickrateExponent = 1.5` (`totalRoleGames` sums both teams; `banRate` protects heavily banned meta picks from looking like niche OTPs).
- **Reliability & Structural Role Weights (`scoring.ts:87-125`):**
  $$r(n) = \frac{n}{n + K}, \quad K = \begin{cases} 500 & (\texttt{PAIR\_RELIABILITY\_K\_LANE},\ \text{same lane or Bot+Sup duo}) \\ 1400 & (\texttt{PAIR\_RELIABILITY\_K\_CROSS},\ \text{other cross-map pairs}) \end{cases}$$
  Matchup weights (`getMatchupRoleWeight`): direct lane `1.00`, jungle-involved or Bot/Sup `0.85`, other cross-map `0.70`. Duo weights (`getDuoRoleWeight`): Bot+Sup `0.90`, jungle duo `0.75`, other cross-lane `0.65`.
- **State-Dependent Symmetric `interactionDamping` (`scoring.ts:133-141`):** Applies `100%` for a single interaction ($m = 1$), decays linearly to `interactionDamping = 0.80` at full 5v5 ($m = 9$):
  $$m = \max(1,\; |\text{ally}| + |\text{enemy}| - 1), \qquad t = \text{clamp}\!\left(\frac{m - 1}{8}, 0, 1\right), \qquad d_{\text{eff}} = 1 - (1 - d_{5\text{v}5}) \cdot t$$
- **Smooth ($C^\infty$) Monotonic Base Curve (`computeEffectiveBaseLogit`, `scoring.ts:157-214`, `risk-level.ts:34-51`):**
  1. Optional 30D blend: when `blend30DaysBase = true && fullGames > 0`, add `blendPrior = min(3000, fullGames)` pseudo-games at `fullWr`. *(Rationale for `3000` vs. `1000`: at `1000`, Day-1 Yasuo Bot `553g @ 56.8% WR, 314w` kept `~36%` weight [`1000g: ~29%`, `3000g: ~18%`, `6000g: ~12%`, `15000g: ~5%`]; `min(3000, fullGames)` drops `553g` to `~15%` while Day-3+ `5k–15k+` naturally displaces 30D.)*
  2. Tier-centered Bayesian shrinkage: $p_{\text{post}} = \frac{w_{\text{eff}} + 180 \cdot \mu_{\text{tier}}}{n_{\text{eff}} + 180}$, $x = \operatorname{logit}(p_{\text{post}}) - \operatorname{logit}(\mu_{\text{tier}})$.
  3. `softplus`-integrated multiplicative trust (`TRUST_SMOOTHING_LOGIT = 0.02`; replaced earlier `negBlend = sigmoid(-x / 0.035)` from `OG_Teil_01.md`; slope $\approx w_{\text{PR}}$ for $x > 0$ and $\approx 1$ for $x < 0$, no kink/dip near `0`):
     $$\operatorname{softplus}(x, \tau) = \tau \ln\!\left(1 + e^{x/\tau}\right), \qquad x_{\text{core}} = x - (1 - w_{\text{PR}}) \cdot \operatorname{softplus}(x, 0.02) - \operatorname{ratingToLogit}(3.0) \cdot (1 - w_{\text{PR}})$$
  4. Sigmoid-gated meta presence bonus (`banPresenceWeight = 0.35`, `metaGateCenterLogit = -0.014`, `metaGatePrShiftLogit = 0.02`, `metaGateWidthLogit = 0.011`, `metaPresenceBonus = 0.25`):
     $$\text{pres} = \text{PR}_{\text{eff}} + 0.35 \cdot 100 \cdot \text{banRate}, \qquad g = \sigma\!\left(\frac{x - (-0.014 - 0.02 \tanh(\text{pres}/15))}{0.011}\right)$$
     $$z_{\text{base}} = x_{\text{core}} + g \cdot \operatorname{ratingToLogit}(0.25) \cdot \ln(1 + \max(0, \text{pres}))$$
- **Pair Calibration, Jacobi Centering, CVaR Blind Risk & Breakdown Projection (`calibration.ts`, `analysis.ts`):**
  - `getRoleTierAvgWinrates` (`calibration.ts:152-186`): WeakMap-cached game-weighted role mean (fallback global weighted mean, else `0.5`), clamped to `[0.001, 0.999]`; centers unnormalized datasets (e.g. `51.8%` Emerald+) to exact `50.00` Draft Score.
  - Pooled pair log-odds deltas (`PAIR_SMALL_SAMPLE_PRIOR = 50`, `calibration.ts:53-131`):
    - Matchup (`computePooledMatchupDeltaLogit`): $n = \frac{n_A + n_B}{2}$, $w = \frac{w_A + (n_B - w_B)}{2}$, $\text{tierShift} = \frac{1}{2}(\ell_{\text{tier},A} - \ell_{\text{tier},B})$ (one-sided: $\ell_{\text{tier},A}$ or $-\ell_{\text{tier},B}$), $z_{\text{exp}} = \text{tierShift} + (b_A - b_B)$, $p_{\text{adj}} = \frac{w + 50\sigma(z_{\text{exp}})}{n + 50}$, $\Delta = \operatorname{logit}(p_{\text{adj}}) - z_{\text{exp}}$ (guarantees $\Delta(A,B) + \Delta(B,A) = 0$).
    - Duo (`computePooledDuoDeltaLogit`): $n = \frac{n_A + n_B}{2}$, $w = \frac{w_A + w_B}{2}$, $z_{\text{exp}} = \frac{1}{2}(\ell_{\text{tier},A} + \ell_{\text{tier},B}) + b_A + b_B$, $\Delta = \operatorname{logit}(p_{\text{adj}}) - z_{\text{exp}}$.
  - 5-pass Jacobi zero-sum centering (`getPairCalibration`, `calibration.ts:413-485`): init `mOff = rawMatchupBias`, `dOff = 0.5 * rawDuoBias`; 5 iterations damped by `0.5` with `prob = games / roleTotal` (`mResidual = rawM - curM + avgOtherM`, `nextM = curM + 0.5 * mResidual - 0.5 * mGlobalMean`; `dResidual = rawD - curD - avgOtherD`, `nextD = curD + 0.5 * dResidual`). Eval: `calibratedMatchup = delta - offsetA + offsetB`, `calibratedDuo = delta - offsetA - offsetB`.
  - CVaR blind-pick risk & sparse coverage shrinkage (`calibration.ts:14-15, 188-216, 487-547`): `BLIND_PICK_TAIL_FRACTION = 0.18` (worst `18%` of direct-lane opponent `effectivePrPct` mass, `loss = max(0, -calibratedDelta)`, `computeWeightedCvar`); `matchupCoverage` = `opponent.effectivePrPct`-weighted mean of real `getPairReliability` values (not key count); `WELL_SAMPLED_MIN_PR_PCT = 2.0` defines `roleAvgBlindPickRisk`; conservative shrinkage:
    $$R_{\text{eff}} = \text{cov} \cdot R_{\text{raw}} + (1 - \text{cov}) \cdot (1.1 \cdot \bar{R}_{\text{role}})$$
    Drops to exact `0` once direct lane opponent is picked (`analysis.ts:346-350`).
  - Exact additive `ScoreBreakdown` secant projection (`analysis.ts:206-214`, `ScoreBreakdownTooltip.tsx:26-73`):
    $$\text{secantScale} = \begin{cases} \frac{\text{draftScore} - 50}{z_{\text{total}}} & |z_{\text{total}}| > 10^{-9} \\ 25 & \text{else} \end{cases}$$
    guaranteeing $50 + \text{base} + \text{matchups} + \text{synergy} + \text{blindPick} \equiv \text{draftScore}$; `getSlotScoreBreakdown` splits duo ratings `r.rating / 2`.
- **Ban Suggestions (`packages/core/src/draft/bans.ts`) & `banRate` Clarification:**
  - `getBanSuggestions` requires **no** global ban rates: per open role $r$ with games $n_{c,r}$ and $N_r = \sum_{c'} n_{c',r}$:
    $$p_{c,r} = \frac{n_{c,r}}{N_r}, \qquad \bar{w}_r = \sum_{c'} p_{c',r} \cdot w_{\text{enemy}}(c', r), \qquad \text{threat}_{c,r} = p_{c,r} \cdot (w_{\text{enemy}}(c, r) - \bar{w}_r), \qquad \text{score}_c = \sum_r \max(0, \text{threat}_{c,r})$$
    Filters displayed threats by `MIN_ROLE_THREAT = 0.00005` (fallback `threats.slice(0, 1)`).
  - Global `banRate` **is** scraped in `current-patch.json` (e.g. Pyke `27.4%`, Lee Sin `26.7%`, LeBlanc `25.0%`, Zed `23.7%`); it enters `scoring.ts` (`getEffectivePickratePct` and `presencePct = effectivePr + 0.35 * banRate * 100`), not `getBanSuggestions`.
- **Canonical Role Alignment & 0-Jungler 5! Solver Behavior (`Role.ts`):**
  - `sortTeamByCanonicalRole` (unknown role → rank `99`, stable by `originalIndex`) and `alignTeamToCanonicalSlots` (`lanes[0..4]` for `TOP → JGL → MID → BOT → SUP` + `overflow`) keep `DraftHistoryView.tsx`, `LaneBoardTable.tsx`, and `draftCardCanvas.ts` aligned.
  - 0-jungler enemy comps (e.g. `Malphite / Twitch / Lulu / Yasuo / Kog'Maw`) are **not** a bug: enemy spells are hidden in Champ Select, so the 5! solver prefers `4× main role + 1× niche cheese (Twitch JGL)` over `3× off-role (Malphite JGL ~0.10 × Yasuo TOP ~0.15 × Kog'Maw MID ~0.04 = 0.0006)`. Real jungler corrects at `InProgress` (Smite `11`) and post-game (`/games/{gameId}`).
- **Dataset Preprocessing, Patch Offset & Conceptual Rationale:**
  - `removeRankBias(dataset)` (`packages/core/src/models/dataset/Dataset.ts:30-100`): sums `wins`/`games` across all champs/roles, subtracts `rankRating = winrateToRating(rankWins / rankGames)` in Elo space (`clamp [0.0001, 0.9999]`) from base WRs, matchups, synergies, and `statsByTime` (centers SR to `~50.00%`; **never** applied to `aram-dataset.json`, Invariant #19).
  - `formatPatch("16.24.1")` (`apps/frontend/src/utils/strings.ts:1-5`): adds `+10` to major → `"26.24"`. DDragon and Lolalytics still require `16.24` (`patch=26.24` returns HTTP `404`).
  - SR `banRate` (`apps/dataset/src/lolalytics/index.ts:154-165`): `header.br` (`0–100`, e.g. Yasuo Mid `25.82` on `16.23.1`) normalized via `Math.min(1, Math.max(0, rawBanRate / 100))` into `ChampionRoleData.banRate` (fallback `0`).
  - Discarded Lolalytics SR `header` fields: `pr`, `avgWr`, `avgWrDelta`, `rank`, `rankTotal`, `tier`, `topWin`, `topElo`, `counters` (plus `sidebar.depth`/`topStats`).
  - Why `region=all` Emerald+ (not EUW-only): EUW-only shrinks 3-item sequence samples (`apps/dataset/src/lolalytics/build-itemset.ts:44`) by `~75–80%`, pushing many champs under `1000` into 30D fallback.
  - Why concave prior/trust curve (not straight line): information gain is sublinear (`50 -> 550` removes noise; `10k -> 10.5k` shifts WR `~0.02%`). Linear `0–5%` penalizes `2.5%` PR halfway (or rewards high-PR picks unboundedly); Bayesian `n/(n+k)`, SE `∝ 1/√n`, and OTP mastery are all concave.
  - Lolalytics Tierlist vs. Shakedown Draft Score: Lolalytics grades `S+..D-` using (1) WR vs Emerald+ avg (`~51.5–52%`), (2) **PBI** (Pick Ban Influence — rewards popularity/bans), (3) top mains WR (`Diamond+`, `50+` games / `90` days), (4) top mains avg Elo. Shakedown estimates real 5v5 win probability around `50.0%` with **no** popularity bonus (e.g. Thresh `50.7% WR`, `13% PR` stays `~50.6`).

### Kalibrierte Game-Length-Kurve (`computeSmoothedScalingCurve`, `analysis-view.ts`)
Für jedes der 5 Spielzeit-Buckets $t \in \{\text{0–20}, \text{20–25}, \text{25–30}, \text{30–35}, \text{35+}\}$ mit den auf Train geschätzten und auf Holdout bestätigten Faktoren $\gamma_t = [4.600,\; 3.319,\; 0.327,\; 2.630,\; 2.844]$:
$$
\text{rawShiftLogit}_t = \text{logit}\!\left(\text{clamp}\!\left(p_{\text{base}} + \frac{\text{rawDiffPct}_t}{100},\; 0.05,\; 0.95\right)\right) - \text{logit}(p_{\text{base}})
$$
$$
p_{\text{cal}, t} = \sigma\!\Big(\text{logit}(p_{\text{base}}) + \gamma_t \cdot \text{rawShiftLogit}_t\Big)
$$
mit Anzeigegrenzen `[25%, 75%]` (`MIN_ANCHORED_WINRATE_PCT = 25`, `MAX_ANCHORED_WINRATE_PCT = 75`) und proportional skalierten Tooltip-Shifts (`allyTempoShiftPct - enemyTempoShiftPct === tempoShiftPct`). Bewusste Fixierung $\alpha_t = 0$ (Zero-Sum-Symmetrie) und $\beta_t = 1$ (flache Verankerung bei neutralem Scaling).

### Zero-Centered Pure Scaling Shape, Tempo Callout & Insights Helpers (`packages/core/src/draft/analysis-view.ts`)
- **Why raw 30D bucket diffs failed:** Ignoring matchups/synergies caused `Draft Verdict` (e.g. `Ally 54.33%`) to contradict `Power Curve` ("enemy ahead every phase: `-2.8% / -2.5% / -1.3%`").
- **`computeChampionScalingShapes` (`SCALING_PRIOR_GAMES = 50`):**
  1. Per bucket $t \in \{\text{0-20}, \text{20-25}, \text{25-30}, \text{30-35}, \text{35+}\}$: uses `30-days` `statsByTime[t]`, fallback `current-patch` (skips `null`, non-finite, `games <= 0`).
  2. Bayesian shrinkage: $w_{c,t} = 100 \cdot \frac{\text{clamp}(W_{c,t}, 0, G_{c,t}) + 0.5 \cdot 50}{G_{c,t} + 50}$.
  3. Per-champion mean over available buckets: $\bar{w}_c = \frac{1}{|T_c|} \sum_{t \in T_c} w_{c,t}$; zero-centered shape: $s_{c,t} = w_{c,t} - \bar{w}_c$.
  4. **Normalization edge case (`summarizeTeamBucketShape`):** divides team sum by `shapes.length` (champs with *any* scaling data), **not** bucket-local `validCount`, keeping sums zero-centered even when single buckets are missing. Yields `rawDiffPct_t = ally.tempoShiftPct - enemy.tempoShiftPct`, scaled in Stage 11 by `SCALING_BUCKET_GAMMA` and clamped to `[25, 75]` *(initial `OG_Teil_02.md` version clamped `[35, 65]`)*.
- **`buildTempoCallout` Thresholds:** `Early = avg(p0, p1)`, `Mid = p2`, `Late = avg(p3, p4)`; `slope = lateShift - earlyShift`; `thr = 0.5`, `minAdv >= 0.4` / `maxAdv <= -0.4`, `|slope| >= 0.8`, fallback `>= 51` / `<= 49`.
- **`DAMAGE_SKEW_THRESHOLD_PCT = 65` (`extractDamageProfileAlert`):** Triggers compact warning badge in `VerdictBanner.tsx` (`>= 65%` Physical or Magic; enemy checked before ally; `secondary` holds optional 2nd team warning).
- **`extractDraftInsights` & `buildTeamLaneSides`:** `topAllyEdge` requires `allyDelta > 0.005`, `biggestEnemyThreat < -0.005`. Duo ratings split `r.rating / 2` per champion; `isTopImpact = true` on first champion with highest `netDelta` when `byRole.size >= 2 && highestNetDelta > 0.15`.

### Empirische Validierungsergebnisse (`patch-16-24`, $N = 51.076$, Holdout $N = 10.215$)
* **Hauptmodell (`shadow_pure_prediction_opt` vs. `shakedown_prod_balanced`):**
  * **Validation ($N = 10.215$):** Log-Loss $0.68725 \to 0.68417$ ($\Delta\text{LL} = -0.00308$, $p = 0.0005$), ROC-AUC $0.5688 \to 0.5745$, ECE $2.30\,\text{pp} \to 0.34\,\text{pp}$.
  * **Versiegelter Holdout ($N = 10.215$):** Log-Loss $0.68822 \to 0.68523$ ($\Delta\text{LL} = -0.00300$, $p = 0.0005$), Brier Skill Score $+0.0098 \to +0.0157$, ROC-AUC $0.5615 \to 0.5715$ ($+1.00\,\text{pp}$), Trefferquote $54.52\,\% \to 55.35\,\%$ (`full_opt`: $55.48\,\%$), ECE $2.00\,\text{pp} \to 0.28\,\text{pp}$, Calibration Slope $1.696 \to 0.906$.
* **Ablation (Holdout):** Matchups abschalten $+0.00275$ ($p = 0.0005$), Synergien abschalten $+0.00096$ ($p = 0.0005$), `+ 30D Stabilize` $-0.00040$ ($p = 0.0005$), `prod_meta` signifikant schlechter als `balanced` ($+0.00008$, $p = 0.0035$).
* **Bonus-Module A–D (Holdout-bestätigt):**
  * *Modul A:* `pickrateRefPct` und `metaPresenceBonus` verschlechtern Log-Loss streng monoton; `pure_opt` schlägt `prod_balanced` in allen Kai'Sa- (`WR < 50%, PR >= 15%`) und Sion-Slices (`WR >= 51.5%, PR < 1%`).
  * *Modul B:* Bedingter Holdout-Log-Loss sinkt von $0.68523$ (`static_pure_opt`) auf $0.67897$ (`cal_curve`; `0–20m` AUC $0.6454$, `35+m` AUC $0.5771$).
  * *Modul C:* Alle 11 getesteten 5-Mann-Comp-Features sind `NOISE` (Holdout kombiniert: $\Delta\text{LL} = +0.00005$, $p = 0.8171$).
  * *Modul D:* Extrem-Tails präzise kalibriert (`<40%`: Pred $36.88\,\%$ vs. Emp $38.38\,\%$; `>=60%`: Pred $63.03\,\%$ vs. Emp $62.16\,\%$); Shapley-Rollen-Ranking (`Max-Fehler 3.33e-16`) verbessert alle 5 Rollen einzeln (ALL AUC $0.5287 \to 0.5335$, Q5–Q1 Spread $+7.36\,\text{pp} \to +8.37\,\text{pp}$).
- **Supplementary Stage-11 Proof Details (`stash@{0}`):**
  - **Anti-double-damping code proof (`shadow-evaluator.ts:101-107, 1340-1345, 1436-1440`):**
    ```ts
    const effectiveDamping = cfg.interactionDamping; // 0.8
    const temp = cfg.temperature;
    const baseScale = cfg.baseWeight * temp;
    const matchupScale = cfg.matchupWeight * effectiveDamping * temp;
    const synergyScale = cfg.synergyWeight * effectiveDamping * temp;
    ```
    Train counterfactuals ($N = 30,646$): `pure_opt` **without** `× 0.80` → Base `0.929`, Matchup `1.456` (`+24%` too high), Synergy `1.241` (`+24%` too high); temperature-rescaled `1.0934 -> 1.00` (factor `0.9146`) → Base `0.850`, Matchup `1.065`, Synergy `0.908` (matches Stage 11 `0.850 / 1.064 / 0.904`).
  - **Module B Train fit (`stash@{0}^3:tools/validation/src/evaluation/bonus-analysis.ts:908-911, 976-993`):** `fitLogisticRegression([[1, zBase, pureShiftLogit]], ty, { l2: 1e-4 })` → $z_t = \alpha_t + \beta_t z_{\text{base}} + \gamma_t \cdot \text{pureShiftLogit}_t$. Selection caveat: $\gamma_0 = +4.600$ (`0–20m`) derives from `N = 1,039` conditional FF15 stomp games ending before minute 20.
  - **Option A vs. B holdout:** `shadow_full_opt` (Option A) `0.68534` LL (`55.48%` acc) vs. `shadow_pure_prediction_opt` (Option B) `0.68523` LL (`55.35%` acc); `Δ = +0.00011` LL, `0.0004` AUC.
  - **Representativeness & archetype pool:** `19.8%` Master share vs. `~5–8%` regular Lolalytics `emerald_plus` (due to `EMERALD IV` guard & higher Master play rate); Emerald-slice AUC `0.5646`, Diamond-slice AUC `0.5758` across `27,225` unique accounts (`Ø 1.88` matches/seed). Pooled Sion archetype (`< 1% PR, >= 51.5% WR`, `2,120` matches): `50.33%` actual (Val `51.44%`, Holdout `49.26%`, `±3 pp` 95% CI) vs. Option-A holdout pred `50.09%`.

## 4.9 Validierungs-Methodik, 1-Hop Active Seeding & Bonus-Analysen A–D (`tools/validation/`)

### A) Snapshot-, Collector- & Rate-Limiter-Architektur
* **Snapshot (`snapshot.ts`):** Lädt `current-patch.json` und `30-days.json` über `fetchDatasetWithFallback` aus `packages/core/src/dataset/dataset-loader.ts` (Primary: GitHub raw `datasets/v5`, Fallback: `bucket.draftgap.com`), berechnet `SHA-256` per `Bun.CryptoHasher`, friert `snapshotTimestampMs = Date.now()` *nach* Download ein und verweigert Überschreiben ohne `--force`.
* **Per-Host Rate-Limiter (`src/riot/rate-limiter.ts`):** Unabhängige Queue pro Host (`europe`, `asia`, `americas`, `sea`). Parst `X-App-Rate-Limit(-Count)` und `X-Method-Rate-Limit(-Count)`, wartet proaktiv mit `computeSafetyReserve(limit)`. Bei `429`: `Retry-After` + `250 ms` Jitter (`maxRateLimitRetries = 8`). Bei `5xx`/Timeout (`15.000 ms`): exponentieller Backoff (`maxServerRetries = 5`). Bei `401`/`403`: sofortiger Abbruch.
* **Stratifiziertes Seed-Sampling + begrenztes 1-Hop Active Seeding (`collector.ts`, `db.ts`):**
  * **Tier-Gewichte (`STRATIFIED_SEED_BUCKETS`):** `EMERALD` (IV–I) `65%` (`16.25%` je Division), `DIAMOND` (IV–I) `27%`, Apex (`MASTER`/`GRANDMASTER`/`CHALLENGER`) `8%`. Verwendet `entry.puuid` direkt; `/lol/summoner/v4/summoners/{summonerId}` nur als Fallback.
  * **4 strikte 1-Hop-Auslöse-Regeln:** Ein akzeptiertes Match reiht die 9 anderen Lobby-PUUIDs genau dann via `INSERT OR IGNORE` als `depth = 1` ein (unter Übernahme von `region`, `tier`, `division` des Ursprungs-Seeds), wenn: (1) `oneHopEnabled === true`, (2) `seed.depth === 0` (keine `depth=2`-Rekursion), (3) `!(seed.tier === "EMERALD" && seed.division === "IV")` (**Platin-Drift-Guard**), (4) Match akzeptiert wurde.
  * **Anti-Grinder-Caps & Scheduling:** `pending` `depth=1`-Seeds werden zuerst konsumiert (max. `--max-per-hop-seed`, Default `2`); anschließend frische `depth=0`-League-V4-Seeds (max. `--max-per-seed`, Default `4`).
  * **Match-Filter:** `info.queueId === 420`, `info.gameStartTimestamp >= manifest.snapshotTimestampMs`, `extractMajorMinor(info.gameVersion) === manifest.patchMajorMinor`, `info.gameDuration >= MIN_MATCH_DURATION_SECONDS` (`600` auf `cdc0138`; initial `300`), kein `gameEndedInEarlySurrender`, exakt 5 Blue + 5 Red mit bijektiver Rollenzuordnung `{TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY}`, alle 10 `championId`s in `current-patch.json`, konsistente `win`-Flags.

### B) Verifiziertes `patch-16-24`-Audit (`matches.sqlite`, Read-Only-Abfrage)
| Kennzahl | Exakter Wert |
| :--- | :--- |
| Akzeptierte / Abgelehnte Matches | `51.076` akzeptiert / `1.999` abgelehnt (`96,23 %` Accept-Rate) |
| Top Reject-Reasons | `short_duration`: `1.548`, `pre_snapshot_leak`: `441`, `invalid_role_bijection`: `7`, `aborted_game`: `3` |
| Zeitspanne (UTC) & Build | `2026-12-12T10:43:33.020Z` .. `2026-12-13T18:14:20.930Z` (~31,5 Std.); 1 einziger Build `16.24.846.9498` (`0` B-Patch-Drift) |
| Match-Dauer | `600 s` – `3.649 s` (Mittelwert `1.711,30 s` = `28,52 min`) |
| Blue-Side-WR (Gesamt / Regionen) | Gesamt: `49.70%` \| `euw1`: `18.285` (`48.33%`), `kr`: `17.570` (`50.98%`), `na1`: `15.221` (`49.85%`) |
| Seed-Tier-Verteilung (Matches) | `EMERALD`: `27.079` (`53.02%`), `DIAMOND`: `12.836` (`25.13%`), `MASTER`: `10.135` (`19.84%`), `CHALLENGER`: `537` (`1.05%`), `GRANDMASTER`: `489` (`0.96%`) |
| Seed-Depth (Matches) | `depth=0`: `4.663` (`9.13%`), `depth=1`: `46.413` (`90.87%`) |
| Seeds (Total / Aktiv / Max / Avg) | `depth=0`: `18.391` / `1.947` / Max `4` / Avg `2.39` \| `depth=1`: `29.805` / `25.278` / Max `2` / Avg `1.84` \| Gesamt aktiv: `27.225` (Avg `1.88`) |
| Leakage / Patch / Platin-Drift-Guard | Pre-Snapshot: `0` (PASS) \| Patch-Mismatch: `0` (PASS) \| `EMERALD IV depth=1` Seeds: `0` (OK) |

### C) Train-Kalibrierte Shadow-Parameter (`report.md`, Hybrid Powell + Nelder-Mead, Objective Log-Loss)
* **`shadow_pure_prediction_opt` (`969` evals, `33.876 ms`, Train `0.68687 → 0.68316`, Val `0.68721 → 0.68417`):**
  `blend30DaysBase=true`, `temperature=1.0934`, `baseWeight=0.8498`, `matchupWeight=1.3314`, `synergyWeight=1.1352`, `basePriorGames=179.2`, `pairReliabilityKLane=501.2`, `pairReliabilityKCross=1396.3`, `blueSideOffsetLogit=+0.0046` *(Empfehlungs-Heuristiken aus)*.
* **`shadow_full_opt` (`1.410` evals, `30.903 ms`, Train `0.68706 → 0.68321`, Val `0.68725 → 0.68426`):**
  `blend30DaysBase=true`, `temperature=1.1083`, `baseWeight=0.8244`, `matchupWeight=1.3175`, `synergyWeight=1.1175`, `basePriorGames=201.3`, `pairReliabilityKLane=501.2`, `pairReliabilityKCross=1396.3`, `blueSideOffsetLogit=+0.0046`, `usePickrateDamping=true`, `pickrateRefPct=0.250`, `lowPickratePenalty=3.008`, `metaPresenceBonus=0.228`.
* **Post-Hoc 4-Parameter-Regression (Train):** `balanced` ($\alpha=+0.0039$, $\beta_{\text{base}}=1.4484$, $\beta_{\text{matchup}}=2.6758$, $\beta_{\text{synergy}}=2.2849$) | `balanced_30d` ($\alpha=+0.0041$, $\beta_{\text{base}}=1.4677$, $\beta_{\text{matchup}}=2.6779$, $\beta_{\text{synergy}}=2.2726$).
* **Split-Metadaten:** Deterministischer SHA-256(`seed:matchId`) Split (`DEFAULT_SPLIT_SEED = 20261212`), stratifiziert nach `(region, blue_win)`: Train `30.646`, Val `10.215` (Emp Blue WR `49.68%`), Holdout `10.215` (Emp Blue WR `49.71%`).

### D) Bonus-Analysen A–D: Vollständige Val- & Holdout-Ergebnisse (`bonus-report.md`)
*(Sämtliche Fits ausschließlich auf Train $N = 30.646$; `--unlock-holdout` evaluiert `holdoutConfirmation` einmalig read-only mit `fitModule{B,C}OnTrain` → `evaluateModule{B,C}OnSplit`.)*

#### Modul A — Archetypen (`Kai'Sa` vs. `Sion`) & 1D-Sweeps (`shadow_full_opt`)
| Slice | Split | $N$ | Emp WR [95% Wilson] | `prod_bal` (Pred / LL / AUC) | `pure_opt` (Pred / LL / AUC) |
| :--- | :--- | ---: | --- | --- | --- |
| Kai'Sa (`WR<50%, PR>=15%`) | Val | `2.837` | `47.09%` `[45.26%, 48.93%]` | `48.54%` (`+1.45 pp`) / `0.68662` / `0.5627` | `47.82%` (`+0.73 pp`) / `0.68447` / `0.5652` |
| Kai'Sa (`WR<50%, PR>=15%`) | Holdout | `2.852` | `49.16%` `[47.33%, 50.99%]` | `48.36%` (`-0.80 pp`) / `0.68746` / `0.5639` | `47.52%` (`-1.64 pp`) / `0.68404` / `0.5756` |
| `PR>=12% & WR<48.5%` | Val | `903` | `46.62%` `[43.39%, 49.88%]` | `48.32%` (`+1.69 pp`) / `0.68317` / `0.5890` | `47.45%` (`+0.83 pp`) / `0.67762` / `0.5921` |
| `PR>=12% & WR<48.5%` | Holdout | `952` | `46.85%` `[43.70%, 50.02%]` | `48.05%` (`+1.20 pp`) / `0.68499` / `0.5725` | `46.99%` (`+0.14 pp`) / `0.67750` / `0.5911` |
| Sion (`WR>=51.5%, PR<1.0%`) | Val | `1.044` | `51.44%` `[48.41%, 54.46%]` | `49.49%` (`-1.94 pp`) / `0.68744` / `0.5745` | `51.20%` (`-0.24 pp`) / `0.68386` / `0.5798` |
| Sion (`WR>=51.5%, PR<1.0%`) | Holdout | `1.076` | `49.26%` `[46.28%, 52.24%]` | `49.41%` (`+0.15 pp`) / `0.68905` / `0.5498` | `50.99%` (`+1.73 pp`) / `0.68538` / `0.5683` |
| Sion (`WR>=52.0%, PR<2.0%`) | Val | `946` | `50.74%` `[47.56%, 53.92%]` | `49.49%` (`-1.25 pp`) / `0.68654` / `0.5693` | `51.53%` (`+0.79 pp`) / `0.68239` / `0.5769` |
| Sion (`WR>=52.0%, PR<2.0%`) | Holdout | `939` | `53.25%` `[50.05%, 56.42%]` | `49.73%` (`-3.52 pp`) / `0.68684` / `0.5752` | `52.14%` (`-1.10 pp`) / `0.67805` / `0.5908` |

*(Hinweis: `WR<50% & PR>=20%` hatte `N=0` im Patch.)*
* **1D-Sweep `pickrateRefPct` (`[0, 0.25, 0.5, 1.0, 1.5, 2.3]`):** Global Log-Loss steigt monoton Val `0.68418 → 0.68450` (AUC `0.5745 → 0.5729`, Sion-Residual `-0.29 pp → -2.08 pp`), Holdout `0.68524 → 0.68539` (AUC `0.5715 → 0.5710`).
* **1D-Sweep `metaPresenceBonus` (`[0, 0.25, 0.5, 1.0, 2.0, 2.8]`):** Global Log-Loss steigt Val `0.68426 → 0.68444`, Holdout `0.68531 → 0.68590`.

#### Modul B — Game-Length-Kurve & Train-Only EB-Scaling-Index ($k = 50$)
$$
\text{lateMinusEarlyLogit}_{c,r} = \text{logit}\!\left(\frac{W_{\ge 30\text{m}} + 25}{G_{\ge 30\text{m}} + 50}\right) - \text{logit}\!\left(\frac{W_{< 25\text{m}} + 25}{G_{< 25\text{m}} + 50}\right)
$$
* **Gesamt-Log-Loss (`computeSmoothedScalingCurve`, `statsByTime[0..4]`):**
  * **Validation:** `prod_balanced` `0.68725 → 0.68518` (`prod_curve`) | `pure_opt` `0.68417 → 0.68226` (`pure_opt_curve`) → **`0.67955`** (`cal_curve` mit Train-$\gamma_t$).
  * **Holdout:** `prod_balanced` `0.68822 → 0.68562` (`prod_curve`) | `pure_opt` `0.68523 → 0.68279` (`pure_opt_curve`) → **`0.67897`** (`cal_curve`).
* **5 feine Zeit-Buckets (Train $\gamma_t$ & `cal_curve` LL / AUC):**
  * `0–20m`: $\gamma_t = +4.600$ | Val `0.65928 / 0.6487` | Holdout `0.65789 / 0.6454`
  * `20–25m`: $\gamma_t = +3.319$ | Val `0.67056 / 0.6158` | Holdout `0.66883 / 0.6220`
  * `25–30m`: $\gamma_t = +0.327$ | Val `0.68281 / 0.5810` | Holdout `0.68097 / 0.5909`
  * `30–35m`: $\gamma_t = +2.630$ | Val `0.68736 / 0.5636` | Holdout `0.68893 / 0.5576`
  * `35+m`: $\gamma_t = +2.844$ | Val `0.68292 / 0.5764` | Holdout `0.68373 / 0.5771`
* **Kreuztabelle (`teamScalingDiff` Q1 vs. Q5 × Dauer):**
  * **Val:** Q1 (`-0.8521`) fällt von `57.88%` (`<25m`, `n=565`) auf `35.09%` (`>=35m`, `n=285`); Q5 (`+0.8392`) steigt von `42.64%` (`<25m`, `n=537`) auf `53.10%` (`>=35m`, `n=290`).
  * **Holdout:** Q1 (`-0.8435`) fällt von `58.60%` (`<25m`, `n=558`) auf `39.66%` (`>=35m`, `n=295`); Q5 (`+0.8665`) steigt von `42.04%` (`<25m`, `n=540`) auf `56.52%` (`>=35m`, `n=299`).

#### Modul C — 5-Mann-Comp-Residual-Test (DDragon `16.24.1`, `173` Champions + Repo-Tags)
* **11 Features** (Train-z-standardisiert, L2 `3.26e-5` pro Sample, Paired Bootstrap $B=2000$): `fullAdVsTank`, `fullApVsTank`, `damageImbalance`, `frontlineDiff`, `repoFrontlineDiff`, `noFrontlineFlag`, `rangeDiff`, `rangedCountDiff`, `scalingDiff`, `highCcDiff`, `healScoreDiff` (wobei Repo-Tags `TANK_CHAMPIONS`, `FRONTLINE_BRUISERS`, `HIGH_CC_CHAMPIONS`, `HEAVY_HEAL_CHAMPIONS`, `MODERATE_HEAL_CHAMPIONS` aus `apps/frontend/src/utils/matchCallouts.ts` stammen).
* **Ergebnis:** **11/11 Einzelfeatures + COMBINED = `NOISE` auf Validation UND Holdout.**
  * **Validation COMBINED:** `LL 0.68436`, `ΔLL = +0.00019 [-0.00023, +0.00061]`, `p = 0.3813`, `ΔAUC = -0.0001`.
  * **Holdout COMBINED:** `LL 0.68528`, `ΔLL = +0.00005 [-0.00037, +0.00049]`, `p = 0.8171`, `ΔAUC = -0.0003`.

#### Modul D — 12-Bucket-Tail-Kalibrierung & Additive Shapley-Rollen-Zerlegung
* **Extrem-Buckets (`shadow_pure_prediction_opt`):**
  * `<40%`: Val (`N=880`) Pred `36.65%` vs. Emp `38.41%` (`+1.76 pp`) | Holdout (`N=826`) Pred `36.88%` vs. Emp `38.38%` (`+1.49 pp`, CI `[35.12%, 41.74%]`).
  * `>=60%`: Val (`N=740`) Pred `63.20%` vs. Emp `63.51%` (`+0.32 pp`) | Holdout (`N=703`) Pred `63.03%` vs. Emp `62.16%` (`-0.87 pp`, CI `[58.52%, 65.67%]`).
* **Shapley-Slot-Attribuierung:** `slotDiff_r` teilt Direct-Lane (`1.0 × M(B_r, R_r)`), Cross-Matchups (`0.5 × sum`), Duos (`0.5 × sum`) und Base (`1.0 × diff`) exakt additiv auf ($\sum_{r=0}^4 \text{slotDiff}_r = z_{\text{total}} - \alpha_{\text{blue}}$, Max-Fehler Val `4.44e-16` / Holdout `3.33e-16`):

| Rolle | Val `prod` AUC | Val `pure_opt` AUC (Spread) | Holdout `prod` AUC | Holdout `pure_opt` AUC (Spread) |
| :--- | ---: | --- | ---: | --- |
| `TOP` | `0.5282` | `0.5333` (`+8.47 pp`) | `0.5283` | `0.5352` (`+9.35 pp`) |
| `JGL` | `0.5328` | `0.5333` (`+7.34 pp`) | `0.5258` | `0.5290` (`+6.51 pp`) |
| `MID` | `0.5380` | `0.5463` (`+11.26 pp`) | `0.5279` | `0.5311` (`+8.71 pp`) |
| `BOT` | `0.5408` | `0.5424` (`+11.11 pp`) | `0.5288` | `0.5346` (`+8.91 pp`) |
| `SUP` | `0.5225` | `0.5256` (`+5.78 pp`) | `0.5331` | `0.5382` (`+8.86 pp`) |
| **`ALL`** (`51.075`) | `0.5325` (`+8.31 pp`) | **`0.5362`** (`+9.04 pp`) | `0.5287` (`+7.36 pp`) | **`0.5335`** (`+8.37 pp`) |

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

## 4.11 Lokale Match-Phasen-Erkennung, Live-Spell-Mapping, Runen-Matching & Unabhängige Rollen-Anteile

### A) Robuste Match-Phasen-Zustandsmaschine (`matchPhase.ts` & `App.tsx`)
Da LCU in `< 1 s` von `ChampSelect` durch `GameStart` direkt in `InProgress` springen kann, kombiniert `resolveEffectiveMatchPhase` beide Signale:
* **`"in_game"`:** Live Client API online (`snapshot.phase !== "not_in_game"`) **UND** (`gameTime > 0.1` **ODER** ein Event mit `eventName === "GameStart"` ist vorhanden).
* **`"loading"`:** Live Client API online mit `gameTime <= 0.1` ohne `GameStart`-Event **ODER** Live Client API noch offline bei `lcuGameflowPhase ∈ {"GameStart", "InProgress"}`.
* **`"not_in_game"`:** Alle übrigen Fälle (inkl. `ChampSelect`, `PreEndOfGame`, `WaitingForStats`, `EndOfGame`, `Lobby`, `None`).
* **Einmalige Auto-Switch-Guards pro Match (`App.tsx`):** `matchSeq` inkrementiert nach Verlassen eines Matches; `autoSwitchedAnalysisMatchSeq` wechselt SR im Loading Screen genau `1×` zu `Analysis` (ruft `syncGameflowRolesIfNeeded()`), `autoSwitchedInGameBuildsMatchSeq` wechselt genau `1×` zu `Builds` (inkl. Late-Join, `matchEnteredInGameSeq` blockt späteres Zurückspringen auf `Analysis`). In Champ Select steuern `autoSwitchedBuildsSeq` (eigener Lock-In) und `autoSwitchedAllAlliesBuildsSeq` (alle Allies gelockt) den SR-Wechsel zu `Builds` — manuelle Tab-Klicks danach werden nie überschrieben.

### B) Sprachunabhängiges Summoner-Spell-Mapping (`apps/frontend/src-tauri/src/live_client.rs`)
`resolve_summoner_spell_id(raw_display_name, display_name)` wertet primär per case-insensitivem Substring-Match `rawDisplayName` aus (`match_spell_key`), erst danach `displayName` (`match_spell_display_name`, EN/DE-Fallback):

| Substring in `rawDisplayName` | Spell-ID | Display-Name-Fallback (EN / DE) |
| :--- | :---: | :--- |
| `summonerflash` | `4` | `flash` / `blitz` |
| `summonerdot` | `14` | `ignite` / `entzünden` |
| `teleport` *(inkl. `S12_SummonerTeleportUpgrade`)* | `12` | `teleport` *(via `match_spell_key` first; no DE alias)* |
| `summonersmite` *(inkl. `S5_SummonerSmite*` / `Avatar*`)* | `11` | `smite` / `zerschmettern` |
| `summonerhaste` | `6` | `ghost` / `geist` |
| `summonerheal` | `7` | `heal` / `heilung` |
| `summonerbarrier` | `21` | `barrier` / `barriere` |
| `summonerexhaust` | `3` | `exhaust` / `erschöpf` |
| `summonerboost` | `1` | `cleanse` / `läuter` |
| `summonersnowball` | `32` | `snowball` / `mark` / `markieren` |

Defensives Parsing via `#[serde(default)]` und `Option<...>` in `RawAllGameData` / `RawFullRunes` / `RawPlayerRunes` / `RawSummonerSpells` (IDs `<= 0` gefiltert; leere Runen-/Spell-Objekte werden `None`). *(Note: `match_spell_display_name` at `live_client.rs:518-553` calls `match_spell_key(&lower)` first, so English `"teleport"` resolves to `12`; only a German alias is absent. Rust serde fields at `live_client.rs:25-95`, all `#[serde(rename_all = "camelCase")]`: `LiveRunes` `{ keystoneId, primaryStyleId, subStyleId: Option<u32>, generalRuneIds: Vec<u32>, statShardIds: Vec<u32> }`, `LivePlayerRunes` `{ keystoneId, primaryStyleId, subStyleId: Option<u32> }`, `LivePlayerData.summonerSpellIds: Option<Vec<u32>>`.)*

### C) Live-Runen-/Spell-Matching & Polling-Entkopplung (`apps/frontend/src/utils/liveBuildMatch.ts`)
* **Gleichheits-Memos (`LiveGameContext.tsx`):** `activePlayerRunes` (`areLiveRunesEqual`), `activePlayerSummonerSpellIds` (`areNumberArraysEqual`), `liveRoleByChampKey` (Map-Inhaltsvergleich) und `activeInventoryIds` (`areNumberArraysEqual`) entkoppeln reine `gameTime`/`CS`/`kills`-Ticks von UI-Selection-Effekten, geben aber jede reale Hydration (z. B. `null → partial → full`, Item-Kauf/-Upgrade) sofort weiter.
* **Matching & Off-Meta-Fallback:**
  * `findMatchingRunePageIndex` (`liveBuildMatch.ts:271-331`): scans only `runePages.slice(0, 4)`. `primaryPerks` (`len >= 4`) and `secondaryPerks` (`len >= 2`) use order-independent `sameNumberSet`; `statShards` use **positional** equality when both have length `3`. Partial live payload (keystone + tree IDs only) falls back to `(primaryStyleId, subStyleId, primaryPerks[0])`.
  * `buildSyntheticEquippedRunePage` (`liveBuildMatch.ts:172-263`): takes `keystoneId` (fallback `generalRuneIds[0]`), infers missing style IDs via `findTreeIdContainingRune` from `staticGameData.runeTrees`, partitions `generalRuneIds` by tree ID sets (fallback `.slice(0, 4)` / `.slice(4, 6)` without tree data), forces `keystoneId` to `primaryPerks[0]`, caps `statShards` to `.slice(0, 3)` (`> 0`), sets `games: 0, pickrate: 0, winrate: 0`.
  * `findMatchingSummonerIndex` (`liveBuildMatch.ts:333-349`): scans only `summoners.slice(0, 3)` via sorted string signatures (`[...ids].map(String).sort().join(",")`), D/F-swap invariant (`[12, 4]` matches `["4", "12"]`).
  * `resolveSnapshotInventoryIds` (`liveBuildMatch.ts:103-135`): returns `[]` outside `phase === "in_game"`; for `isSelf && activePlayerRiotId` matches `matchesActiveRiotId && resolveDatasetChampionKey === champId`, else falls back to `(activePlayerTeam, championKey)`. `matchesActiveRiotId` (`matchPhase.ts:39-50`) compares full lowercase/trimmed Riot ID first, then prefix before `#`.

### D) Duale Rollen-Wahrscheinlichkeits-Quellen (`apps/frontend/src/components/draft/Pick.tsx`) & Bedingte Team-Rollen (`role-predictor.ts`)
* **Auto-Pills direkt auf ungelockten Opponent-Kacheln:** Nutzen weiterhin die team-bedingte Inferenz (`opponentSlotRoleProbabilities()`), begrenzt auf Top-1 oder (bei `2. Rolle >= 0.1`) Top-2 (`visibleOpponentAutoPills`).
* **`predictConditionalRolesForTeam` (`packages/core/src/role/role-predictor.ts`):** `MIN_RAW_ROLE_SHARE = 0.01`, `MIN_CONDITIONAL_ROLE_PROB = 0.05`. `getTeamComps(champions, { excludeHovered })` strips `hovered` enemy slots before recursive permutation search. If `enforceFixedRole && slot.role !== undefined` (non-overridden ally LCU role), returns exact `Map([[slot.role, 1]])`. Otherwise `solveSlotConditionalRawProbabilities` solves valid assignments of teammates $j \neq i$ (using string slot-index tokens so duplicate/hover keys never collide) while keeping slot $i$'s own manual override relaxed (so realistic flex roles like `JGL 60%`, `TOP 30%` remain visible). 4-step fallback when empty: `(0.01, respectTeammateRoles=true)` → `(0, true)` → `(0, false)` → raw `shares[r]`. Noise filter keeps `(totalGames === 0 || shares[r] >= 0.01) && condProb >= 0.05` or forced `activeRole ?? role` (fallback best single role), sorted descending.
* **5-Rollen-Popover (`RoleProbabilitySelector` in `Pick` & `PickSlotMenuItems`):** Nutzt die unabhängige Champion-Rollen-Verteilung aus dem Dataset (`getChampionDatasetRoleShares`):
  $$
  s_r = \frac{\text{statsByRole}[r].\text{games}}{\sum_{j \in \text{ROLES}} \text{statsByRole}[j].\text{games}}
  $$
  *(Fallback auf `dataset30Days()` nur, falls `currGames < 200`, analog `DraftAnalysisContext.tsx`).* Formatierung via `formatRoleSharePercent`: `0` Spiele → `"—"`, `0 < s_r < 0.01` → `"<1%"`, `s_r >= 0.01` → `${Math.round(s_r * 100)}%`.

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

## 4.13 Persistente `buildSelection`-Zustandsmaschine & Draft-History-Archiv-Mathematik (`v1.5.2` / `v1.5.4`)

### A) `buildSelection`-Identity & Live-Reconciliation (`apps/frontend/src/utils/buildSelection.ts`)
* **Primitiver Identity-Key:**
  $$
  k_{\text{id}} = \text{mode} + \text{":"} + (\text{championKey} \mathbin{??} \text{"none"}) + \text{":"} + (\text{role} \mathbin{??} \text{"none"})
  $$
* **State-Felder:** `identityKey`, `selectedRunePage`, `selectedSummoner`, `selectedSkillMaxIndex`, `manualRuneSelected`, `manualSummonerSelected`, `liveRuneAppliedKey`, `liveSpellAppliedKey`.
* **Invariants beim Polling (`reconcileLiveBuildSelection`):**
  * Identischer `identityKey` → keine Rücksetzung; `manualRuneSelected` / `manualSummonerSelected` sperren automatische Live-Überschreibungen dauerhaft (auch wenn Live-API-Payloads verzögert nach Champ-Select-Start eintreffen).
  * `preserveEquippedSelection = true` (Loading / In-Game für `displayedTarget.isSelf`) hält `"equipped"` und `live*AppliedKey` auch über kurze Live-API-Misses stabil; Rückkehr in Champ Select (`false`) setzt unmanuell auf `0`.
  * Referenz-Stabilität: unveränderter Zustand gibt exakt `state` zurück (`nextState === state`), sodass SolidJS keine Re-Renders triggert.
  * `selectedSkillMaxIndex` bleibt über sämtliche Live-Polls unverändert und resettet ausschließlich bei Wechsel von `identityKey` (oder `resetBuildState()`).

### B) Entkoppelte Draft-History-Archiv-Zähler (`packages/core/src/draft/history.ts`)
* **Separates Cap pro Modus:** `MAX_HISTORY_ENTRIES_PER_MODE = 100` (SR & ARAM getrennt gecappt, damit ein Modus den anderen nicht verdrängt; Legacy-Konstante `MAX_DRAFT_HISTORY_ENTRIES = 200` bleibt exportiert).
* **Archiv-Faltung bei Verdrängung (`pruneModeEntriesWithArchive`):** Wird ein entschiedenes Match (`result ∈ {"win", "loss"}`) hinter Rang `100` seines Modus verdrängt, wird es genau einmal in `ArchivedHistoryStats` (`overall`, `aboveOrEqual50` für `draftScore >= 50`, `below50` für `draftScore < 50`) addiert (`foldEntryIntoArchivedStats`). Unentschiedene `pending`/`null`-Einträge werden verworfen, ohne die Zähler zu verzerren.
* **Exakte Lifetime-Winrates (`computeDraftHistoryStats(entries, archived)` & `computeSimpleWinLossStats(entries, archived?.overall)`):**
  $$
  W_g = W_{g,\text{archived}} + \sum_{e \in \text{decided}_g} \mathbf{1}[e.\text{result} = \text{"win"}], \qquad
  L_g = L_{g,\text{archived}} + \sum_{e \in \text{decided}_g} \mathbf{1}[e.\text{result} = \text{"loss"}], \qquad
  \text{WR}_g = \begin{cases} 100 \cdot \dfrac{W_g}{W_g + L_g} & \text{falls } W_g + L_g > 0 \\ 0 & \text{sonst} \end{cases}
  $$
  *(Ergebnis: Auch bei `300+` gespielten Matches bleiben `Overall`, `Favored ≥50%` und `Underdog <50%` über alle je entschiedenen Matches exakt, während die gespeicherte Liste schlank bei je max. `100` Einträgen bleibt.)*
* **Lokaler Champion (`extractGameflowLocalChampionKey` / `extractLocalChampionKeyFromPlayers`):** Matcht `puuid` (primär) bzw. `summonerId > 0` gegen `gameflow.gameData.{teamOne,teamTwo}` oder Post-Game-`participants`.
* **Deduplication, Smite Correction, Post-Game Reconstruction & Outcomes (`packages/core/src/draft/history.ts`):**
  * **Dedup (`addDraftHistoryEntry`):** Checks exact `gameId` first. For `source === "auto"` (5v5), also checks team signature (`getDraftTeamSignature`: sorted ally keys `|` sorted enemy keys) within `AUTO_DEDUP_WINDOW_MS = 15 * 60 * 1000`. Backfills missing `gameId` if a later auto-save arrives with one; when `incoming.roleSource === "in_progress_smite"`, also updates teams, `draftScore`, `breakdown`, and `roleSource`.
  * **Smite Role Correction (`resolveTeamRolesWithSmite`, `SMITE_SPELL_ID = 11`):** (1) Preserves manual overrides (`roleOverridden`), (2) pins Smite carriers (`spell1Id === 11 || spell2Id === 11`) to `Role.Jungle` if free, (3) keeps other known roles/`selectedPosition` but drops stale `Role.Jungle` when a teammate carries Smite (`teamHasSmiteOverride`), (4) solves remaining roles via `solveUniqueTeamRoles` (`getTeamComps`; `selectRoleChampionData` threshold `currGames >= 200`, fallback free role with highest games).
  * **Post-Game Reconstruction (`extractPostGamePlayers`, `resolveTeamRolesFromPostGame`, `resolvePostGameEntryRolesAndRecalculate`):** Merges `eog.teams[].players[]` with `/lol-match-history/v1/games/{gameId}` `participants` on `${teamId}:${championId}` (wildcard `:${championId}`). Team partitioning (`partitionPostGamePlayers`) uses `matchesIdentity` (`puuid` primary, `summonerId > 0` fallback), else overlap diff (`ally - enemy`). 4-step priority (skipped if `roleSource === "manual"`): (1) unique (`count === 1`) Riot position (`detectedTeamPosition` → `teamPosition` → `individualPosition`, mapped via `mapRiotPositionToRole`), (2) Smite (`11`) → `Jungle`, (3) unique `timeline.lane` + `timeline.role` (`DUO_SUPPORT`/`DUO_CARRY`), (4) `solveUniqueTeamRoles`. Then calls `recalculateHistoryEntryScore` via `analyzeDraft`.
  * **Win/Loss Extraction:** `extractEogMatchOutcome` checks `localPlayer.stats.{WIN,LOSE} === 1`, else own team (`isPlayerTeam`, `teamId`, or `matchesIdentity`) via `isWinningTeam`, `team.stats.{WIN,LOSE}`, or `matchedPlayer.stats.{WIN,LOSE}`. `extractMatchHistoryOutcomes` reads last `limit = 10` games via `participantIdentities` + `participants[].stats.win` (fallback `participants[0]` if length `1`).
  * **Manual Helpers:** `toggleDraftHistoryResult` cycles `pending | null -> win -> loss -> null`. `updateHistorySlotRoleWithSwap` atomically swaps roles when assigning an occupied role.
  * **Dead Export Note:** `shouldClearBansOnPhaseTransition` (`history.ts:203`, tested in `history.test.ts`) has `0` callers in `apps/frontend`; `LolClientContext.tsx` preserves bans on Champ Select exit simply by omitting clear and clears only on `isNewChampSelect` (new entry or new `session.gameId`) or `resetAll()`.

## 4.14 Einheitliche Scaling Curve (`scalingCurve.ts`) & 50%-Breakpoint-Interpolation (`v1.6.0`+)

Zentrale Utility `apps/frontend/src/utils/scalingCurve.ts` (exakt **4** direkte Konsumenten: `ScalingChart.tsx`, `PowerCurveCard.tsx`, `MatchBriefCard.tsx`, `draftCardCanvas.ts`; `DraftHistoryView.tsx` nutzt sie nur indirekt über `copyDraftCardPng`/`saveDraftCardPng` in `draftCardCanvas.ts` — ersetzt alte `"0-20"`-Rohlabels durch einheitliche menschenlesbare Zeit-Buckets). *`yBounds()` note:* `ScalingChart.tsx:177` uses `maxDeviation = Math.max(props.compact ? 4 : 5, ...vals.map(v => Math.abs(v - 50)))` (`step = Math.ceil((maxDeviation + 1.5) / 2) * 2`, clamped `[25, 75]`), whereas `draftCardCanvas.ts` uses `Math.max(4, ...)` and `halfRange = Math.max(6, Math.min(25, ...))`.
* **Bucket-Mittelpunkte (`SCALING_BUCKET_META`):**
  $$
  t = [17.5,\; 22.5,\; 27.5,\; 32.5,\; 37.5]\text{ min}
  $$
  mit Kurzlabels **`<20m`**, **`20–25m`**, **`25–30m`**, **`30–35m`**, **`35m+`** (Tooltiptitel: `Early (<20 min)`, `20–25 min`, `25–30 min`, `30–35 min`, `Late (35+ min)`).
* **Exakte lineare 50%-Nulldurchgangs-Interpolation (`analyzeScalingCurve`):**
  Für zwei benachbarte Punkte mit Vorzeichenwechsel ($\text{EPS} = 10^{-6}$, Plateaus auf exakt `50%` werden ohne Doppelzählung über den Plateau-Mittelpunkt `(zeroStartIdx + (i - 1)) / 2` aufgelöst):
  $$
  \tau = \frac{50 - y_0}{y_1 - y_0}, \qquad
  \text{indexPos} = i_0 + \tau (i_1 - i_0), \qquad
  m = t_{i_0} + \tau (t_{i_1} - t_{i_0})
  $$
  mit Label `~${Math.round(m)}m` und Richtung `"up"` bzw. `"down"`.
* **Badge-Ableitung & Farbtöne (`getScalingBadgeClasses`):**
  * `0` Kreuzungen: `Even all game` (`neutral`), `Ahead all game` (`positive`, blau) oder `Behind all game` (`danger`, rot, `peakLabel: Best <Bucket>`).
  * `1` Kreuzung: `Outscaled ~XXm` (`down`, `danger`) oder `Outscales ~XXm` (`up`, `positive`).
  * `2` Kreuzungen: `Strong ~A–Bm · Outscaled ~Bm` (`up → down`, `mixed`, amber) oder `Dip ~A–Bm · Outscales ~Bm` (`down → up`, `positive`).
  * $\ge 3$ Kreuzungen: `Swings · Outscales/Outscaled ~XXm` (`mixed`).

---

