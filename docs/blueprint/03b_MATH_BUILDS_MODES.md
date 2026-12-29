## 4.2 Bayesian Shrinkage for Arena Metrics

### Formula (`computeBayesianWinrate`)
$$
w_{\text{adj}} = \frac{n \cdot w_{\text{raw}} + m \cdot w_{\text{prior}}}{n + m}
$$

### Prior Weights & Priors (`apps/frontend/src/utils/arena.ts`)
- **Augments:** $m = 120$ (`ARENA_AUGMENT_PRIOR_WEIGHT`), $w_{\text{prior}} = w_{\text{champ}}$ (Champion Base Top-3 WR).
- **Prismatic Items:** $m = 120$ (`ARENA_PRISMATIC_PRIOR_WEIGHT`), $w_{\text{prior}} = w_{\text{champ}}$ (fallback: weighted group mean).
- **Core Build Paths:** $m = 80$ (`ARENA_CORE_PRIOR_WEIGHT`), $w_{\text{prior}} = \bar{w}_{\text{group}}$ (weighted mean of cleaned core builds for that champion).
- **Situational Items & Boots:** $m = 80$ (`ARENA_SITUATIONAL_PRIOR_WEIGHT`), $w_{\text{prior}} = \bar{w}_{\text{group}}$.

### Group Mean vs. Survivorship Bias (`computeWeightedMeanWinrate`)
$$
\bar{w}_{\text{group}} = \frac{\sum_{i} n_i \cdot \text{clamp}(w_i, 0, 1)}{\sum_{i} n_i}
$$
Completing 2 legendaries (Core Build) or late situational items implies surviving multiple rounds ($\bar{w}_{\text{group}} > w_{\text{champ}}$). Shrinking vs. $w_{\text{champ}}$ penalizes rare builds; shrinking vs. $\bar{w}_{\text{group}}$ keeps core builds comparable.

### Worked Example (Bayesian Shrinkage)
Pool: $w_{\text{prior}} = 0.570$ ($57.0\,\%$), $m = 80$.
- **Case A (meta build):** $n = 1644$, $w_{\text{raw}} = 0.585$ ($58.5\,\%$).
  $$
  w_{\text{adj}} = \frac{1644 \cdot 0.585 + 80 \cdot 0.570}{1644 + 80} = \frac{961.74 + 45.60}{1724} = \frac{1007.34}{1724} \approx 0.5843 \quad (58.4\,\%)
  $$
- **Case B (RNG outlier):** $n = 20$, $w_{\text{raw}} = 0.800$ ($80.0\,\%$).
  $$
  w_{\text{adj}} = \frac{20 \cdot 0.800 + 80 \cdot 0.570}{20 + 80} = \frac{16.0 + 45.6}{100} = 0.616 \quad (61.6\,\%)
  $$
  *(Damped from $80.0\,\%$ to $61.6\,\%$; `isLowSample` also triggers at $n < 25$.)*

### Low-Sample Thresholds & Tooltip Rule
- **Standard (Augments, Prismatics, Boots, Situational):** `isLowSample = true` if $n < 40$ (`ARENA_LOW_SAMPLE_MIN_GAMES`) or $p < 0.004$ (`ARENA_LOW_SAMPLE_MIN_PR`).
- **Core Builds:** `isLowSample = true` if $n < 25$ (`ARENA_CORE_LOW_SAMPLE_MIN_GAMES`) or $p < 0.0025$ (`ARENA_CORE_LOW_SAMPLE_MIN_PR`).
- **Tooltip:** yellow `Raw XX.X% (N games)` note shown only if `isLowSample === true` or $|w_{\text{adj}} - w_{\text{raw}}| \ge 0.02$ ($\ge 2.0\text{ pp}$).
- **Stability & cost:** inputs validated via `Number.isFinite`, WRs clamped to $[0, 1]$; $n + m \le 0 \to w_{\text{prior}}$. $O(1)$/entry, $O(K)$ group mean.

## 4.3 Arena Core-Build Aggregation (Boot & Anvil Stripping)

Per raw `builtItemSet3` entry $c$ with sequence $I_c$:
1. Drop $c$ if $|I_c| < 2$, $n_c \le 0$, or $\exists\, \text{id} \in I_c : \text{isArenaAnvilItemId}(\text{id})$ (`220000`–`220011` + regex `anvil`, `voucher`, `legendary ... item`, `prismatic item`, `stat bonus`).
2. Strip boots: $I'_c = [\text{id} \in I_c \mid \neg \text{isArenaBootItemId}(\text{id})]$; keep $2 \le |I'_c| \le 3$.
3. Group by $k = \text{join}(I'_c, \text{"\_"})$ across boot variants:
   $$
   n_k = \sum_{c \in G_k} n_c, \qquad p_k = \min\!\left(1, \sum_{c \in G_k} p_c\right), \qquad w_k = \frac{\sum_{c \in G_k} n_c \cdot w_c}{n_k}
   $$

### Worked Example (Boot Aggregation)
`Voltaic Cyclosword → Hellfire Hatchet` across 2 boot variants:
- Ionian Boots: $n_1 = 1000$, $p_1 = 0.045$, $w_1 = 0.590$
- Plated Steelcaps: $n_2 = 644$, $p_2 = 0.0282$, $w_2 = 0.577$
$$
n_k = 1644, \qquad p_k = 0.0732\ (7.32\,\%), \qquad w_k = \frac{1000 \cdot 0.590 + 644 \cdot 0.577}{1644} = \frac{590 + 371.588}{1644} \approx 0.5849\ (58.5\,\%)
$$

### Boot/Anvil Lists, Layer `Best WR` Differences & Arena Scraper Algorithms
- **`KNOWN_ARENA_BOOT_IDS` (`apps/frontend/src/utils/arena.ts`, 17 IDs):** `"1001"`, `"223005"` (Ghostcrawlers), `"223006"` (Berserker's Greaves), `"223008"` (Gluttonous Greaves), `"223009"` (Boots of Swiftness), `"223020"` (Sorcerer's Shoes), `"223047"` (Plated Steelcaps), `"223111"` (Mercury's Treads), `"223158"` (Ionian Boots of Lucidity), `"3005"`, `"3006"`, `"3009"`, `"3020"`, `"3047"`, `"3111"`, `"3117"`, `"3158"` + regex `/^(boots of |ionian boots|mercury's treads|plated steelcaps|sorcerer's shoes|berserker's greaves|gluttonous greaves|ghostcrawlers|symbiotic soles|synchronized souls)/i`. *(Dataset `apps/dataset/src/arena.ts` `isArenaBootsItem` checks DDragon `item?.tags?.includes("Boots")`.)*
- **`KNOWN_ARENA_ANVIL_IDS` / `KNOWN_ARENA_PLACEHOLDER_IDS` (12 IDs, shared dataset & frontend):** `220000` (Stat Bonus), `220001` (Legendary Fighter Item Anvil), `220002` (Legendary Marksman Item Anvil), `220003` (Legendary Assassin Item Anvil), `220004` (Legendary Mage Item Anvil), `220005` (Legendary Tank Item Anvil), `220006` (Legendary Support Item Anvil), `220007` (Prismatic Item Anvil), `220008` (Anvil Voucher), `220009` (Gold Stat Anvil Voucher), `220010` (Prismatic Stat Voucher), `220011` (Bravery Voucher). Frontend `isArenaAnvilItemId` also matches `meta.description` vs. `/semi-random selection/i`.
- **`Best WR` Across Layers:**
  - **SR/ARAM Frontend (`apps/frontend/src/utils/coreBuildSort.ts`, `orderSrAramCoreBuilds`):** `pickrate desc || games desc` (default `maxBuilds = 5`); index `1+` qualifies if `entry.label === "HIGHEST_WR" || entry.pickrate >= 0.01 || entry.games >= 300`; beats max on **raw WR** `entry.winrate > bestWrVal + 1e-4`. Badges: `"popular_best_wr" | "popular" | "best_wr" | "rank"`.
  - **Arena Dataset (`apps/dataset/src/arena.ts`, `extractArenaCoreBuilds`):** `MAX_CORE_BUILDS = 15` (`MAX_STARTERS = 4`, `MAX_BOOTS = 4`, `MAX_SITUATIONAL = 18`). `HIGHEST_WR` uses `BAYESIAN_PRIOR_GAMES = 60` -> `BAYESIAN_PRIOR_WR = 0.5`, **OR** gate `c.games >= 25 || c.pickrate >= 0.0025`, requires `score > bestWrScore && c.winrate > popular.winrate`.
  - **Arena Frontend (`apps/frontend/src/utils/arena.ts`, `selectArenaCoreBuilds`):** keeps `!isLowSample` before slicing (`maxBuilds = 5`, if `>= 1` exists), **AND** gate (`games >= 25 && pickrate >= 0.0025`); shrinks w/ `ARENA_CORE_PRIOR_WEIGHT = 80` -> $\bar{w}_{\text{group}}$; `best_wr` by **adjusted WR** `entry.winrate > bestWrVal + 1e-4` (`selected[0]` seeds; later need `!entry.isLowSample`).
- **Arena Situational (`apps/dataset/src/arena.ts`, `extractArenaSituational`):** merges `qwik.item3..item6` (sum `games`, game-weighted `winrate`, `pickrate = Math.max(...)`); excludes `primaryCoreIds` (`coreBuilds[0].itemIds`), boots, anvils, `games < Math.min(25, Math.max(5, Math.round(totalGames * 0.005)))`; sort `pickrate desc || games desc || winrate desc`, cap `MAX_SITUATIONAL = 18`.
- **Arena Frontend Low-Sample Display:**
  - `filterAndSortArenaAugments`: hides low-sample (`< 40g || < 0.4% PR`) unless `includeLowSample === true`, `hasSearch` (`query.length > 0`), or 0 solid entries; searches name + description (name matches precede desc matches). Internally accepts `sortBy: "delta"` (UI: `WR | PR` only).
  - `filterArenaPrismatics`: same low-sample rule; searches name only.
  - `evaluateArenaSituationalItems`: default `maxItems = 6`, hides low-sample if `>= 1` solid exists; `ArenaBuildsView.tsx` passes `maxItems: Number.MAX_SAFE_INTEGER`, then `filterBuiltCoreSituationalItems` slices to `ARENA_SITUATIONAL_DISPLAY_LIMIT = 9`.
  - `evaluateArenaBoots`: default `maxItems = 4`, keeps low-sample boots sorted below solid ones.
- **Arena Scraper Extraction (`apps/dataset/src/arena.ts`):**
  - `extractArenaAugments`: drops `id <= 0` (`id === 0` = "no augment / eliminated earlier", live dump `24.14% WR / 38.9% PR`) and `games <= 0`; per-round `slots: [s1, s2, s3, s4]` from `augment1`–`augment4`. Uses `augment0` as authoritative total (live-verified exact sum of `augment1`–`augment4`, `210/210`, no double counting); falls back to game-weighted `augment1`–`augment4` ($p = \text{clamp}_{0,1}(g / N_{\text{tot}})$, $w = \sum g_i w_i / \sum g_i$) only if missing/empty. Sort: `pickrate desc || games desc || id asc`.
  - `computeArenaPlacementStats`: normalizes `place1`–`place6` (neg/non-finite → `0`) over $S = \sum_{k=1}^{6} p_k$: $P_k = \text{round4}(p_k / S)$ (else `0`), $\bar{P} = \text{round2}(\frac{\sum_{k=1}^{6} k \cdot p_k}{S})$ (fallback `3.5`). `firstPlaceRate = P_1`; `top3Winrate` prefers `round4(clamp01(header.wr / 100))` (fallback `(p_1 + p_2 + p_3) / S`, else `0.5`).
  - `extractArenaSynergies`: reads `qwik.team.middle` w/ dynamic columns via `qwik.team_h` (`id -> 0`, `wr -> 1`, `d1 -> 2`, `n -> 5`); drops `teammateId <= 0`, `teammateId === selfId`, `games <= 0`; stores `[wr, d1, games]` (higher `games` wins dupes).
  - `extractArenaSkillOrders`: cascade `qwik.skill15` → `qwik.skill12` → `qwik.skill6`; requires `seq.length >= 6 && games > 0`; groups by `inferBasicMaxOrder`, keeps top sequence trimmed to `seq.slice(0, 11)`, normalizes `pickrate` over valid games sum, cap `MAX_SKILL_MAX_ORDERS = 3`.
  - **Why `#1` Core Build on a `16,000`-game champ shows `~900` games (`~5.8% PR`):** (1) ordered sequence splitting in `builtItemSet3` (boot+item order distinct pre-strip), (2) Prismatic/Anvil variance, (3) early 5th/6th elimination before 3 full items (drives survivorship bias: core WRs `67–75%` > base WR).
- **4-Stage Augment Description Cascade (`apps/dataset/src/arena.ts`):**
  - Legacy lookup: `legacy = legacyById.get(id) ?? legacyByName.get(normalizeAugmentNameKey(rawName))` (`normalizeAugmentNameKey`: lowercase `[a-z0-9]`).
  - `resolveDescription` priority: `legacy?.desc` → `legacy?.tooltip` → `entry.summaryDescription` → `findStringtableAugmentDescription`; legacy-only augments (absent from `cherry-augments.json`) appended afterward via `desc` → `tooltip`.
  - Stringtable cascade: for `slug ∈ {strippedAid, rawAid, nameSlug}` (`strippedAid` strips leading `aram_|cherry_|kiwi_`), prefixes: `kiwi_augment_`, `kiwi_`, `cherry_augment_`, `cherry_`, `augment_`, `aram_augment_`, `aram_`, `kiwi_aram_` (+ underscore-less `kiwi_augment_`, `kiwi_`, `cherry_`, `augment_`, then reverse `prefixesByName[nameSlug]`); suffixes: `_summary` → `_description` → `_desc` → `_tooltip`.
  - `cleanArenaAugmentDescription`: strips `{{...}}`, `%i:[^%]+%`; resolves `@Key@`/`@Key*mult@` from `dataValues?.[key]?.[0]` (int if `|scaled - round(scaled)| < 0.01`, else 1 decimal). Smooths `@@UNRESOLVED@@`: `for every @@UNRESOLVED@@ stacks` → `As you gain stacks`/`as you gain stacks`; `every @@UNRESOLVED@@ seconds` → `periodically`; `for @@UNRESOLVED@@ seconds` → `briefly`; strips `by +?@@UNRESOLVED@@%`/`to @@UNRESOLVED@@%`/`+?@@UNRESOLVED@@%`, empty `()`, stray punctuation spaces.

## 4.4 Arena Trio Synergy & `Best Pick` (`computeArenaTrioSynergyScore`)

In 3v3 Arena (6 teams), "win" = **Top-3** (places 1–3, baseline $50.0\,\%$, avg $\#3.5$). *(Win = top half: `2v2v2v2` Top-2, legacy 8-team/16-player Top-4 [some trackers like Blitz still show ~67–75%], Queue `1750` since Patch `26.10` = 6×3 → Top-3.)* Candidate $x$, up to 2 regular teammates $M = \{m_1, \dots, m_k\}$ ($k \in \{1, 2\}$, excl. Bravery, guard $m_i \neq x$):

1. **Shrunk pair delta** ($n_i$ pair games, raw delta $\Delta_{\text{raw},i}$, $m_{\text{syn}} = 80$, `ARENA_SYNERGY_PRIOR_GAMES`):
   $$
   \Delta_{\text{shrunk}, i} = \Delta_{\text{raw}, i} \cdot \frac{n_i}{n_i + 80}
   $$
2. **Combined delta** ($0.75$ calibration for 2 mates vs. correlated pair double-counting):
   $$
   \Delta_{\text{comb}} =
   \begin{cases}
   \Delta_{\text{shrunk}, 1} & \text{falls } k = 1 \\
   0.75 \cdot (\Delta_{\text{shrunk}, 1} + \Delta_{\text{shrunk}, 2}) & \text{falls } k = 2
   \end{cases}
   $$
3. **`Best Pick` score:**
   $$
   S_{\text{trio}}(x) = \text{clamp}\!\left(w_{\text{base}}(x) + \Delta_{\text{comb}},\; 0.01,\; 0.99\right)
   $$
4. **Estimated trio Top-3 WR (`estimateArenaTrioWinrate`):** $v \in \{1, 2, 3\}$ valid champs, all $\binom{v}{2}$ pairs $P$:
   $$
   \hat{w}_{\text{trio}} = \text{clamp}\!\left(\frac{1}{v}\sum_{i=1}^{v} w_i + \frac{1}{|P|}\sum_{(a,b)\in P} \Delta_{\text{shrunk}}(a,b),\; 0.01,\; 0.99\right)
   $$
5. **Delta color (`getArenaSynergyDeltaClass`):** $\Delta \ge +0.015$ ($+1.5\text{ pp}$) `text-emerald-400`; $-0.015 < \Delta < +0.015$ `text-zinc-400`; $\Delta \le -0.015$ ($-1.5\text{ pp}$) `text-rose-400`.

### Worked Example (2 Teammates)
Ahri ($w_{\text{base}} = 0.540$), Mate 1 Zyra ($\Delta_{\text{raw},1} = +0.032$, $n_1 = 320$), Mate 2 Garen ($\Delta_{\text{raw},2} = +0.020$, $n_2 = 80$):
$$
\Delta_{\text{shrunk},1} = 0.032 \cdot \frac{320}{320 + 80} = 0.0256, \qquad \Delta_{\text{shrunk},2} = 0.020 \cdot \frac{80}{80 + 80} = 0.0100
$$
$$
\Delta_{\text{comb}} = 0.75 \cdot (0.0256 + 0.0100) = 0.0267\ (+2.7\,\%), \qquad S_{\text{trio}} = 0.540 + 0.0267 = 0.5667\ (56.7\,\%)
$$

### Synergy Lookup & Tie-Breakers (`apps/frontend/src/utils/arena.ts`)
- **`lookupPairSynergy`:** checks `candidate.synergies?.[teammateKey]` (`games > 0`), else `teammateStats?.synergies?.[candidate.key]` (`games > 0`).
- **`computeArenaTrioSynergyScore` `0.75` factor:** keyed on **`pairDetails.length === 2`**, **not** `uniqueMates.length === 2` (2 mates w/ only 1 pair entry keeps `1.0`). Drops `!key`, `isArenaBraveryKey(key)`, `key === params.candidateKey` (self-guard), duplicates.
- **`estimateArenaTrioWinrate`:** `validChampions === 0` → `{ estimatedWinrate: 0.5, avgPlacement: 3.5, validChampions: 0, synergyBonus: 0 }`; `avgPlacement = Math.round((placeSum / validChampions) * 100) / 100`.
- **`listSortedArenaChampions` tie-breakers:** `Math.abs(scoreB - scoreA) > 1e-6`, `Math.abs(b.firstPlaceRate - a.firstPlaceRate) > 1e-6`, `a.name.localeCompare(b.name)`. *(`ArenaDraftView.tsx` `mode === "synergy"` sorts `synergyDelta !== null` before `null`.)*

## 4.5 Automatic 30-Day Build Blend (`resolveArenaBuild` & `blendArenaBuildSnapshots`)

- **Champion stats (`resolveArenaChampionStats`):** falls back to 30D when `currentPatch.games < 150` (`ARENA_MIN_PATCH_GAMES`). *Edge case:* `primary` w/ `1..minPatchGames-1` games & `fallback` w/ `0` falls back to `primary` (`used30DayData: false`); `primary` w/ `0` beats `undefined`.
- **Build snapshots (`blendArenaBuildSnapshots`, `apps/frontend/src/utils/arena.ts`):** when `currentPatch.games < 2500` (`ARENA_BLEND_MIN_PATCH_GAMES`) and both have data, WR is always game-weighted:
  $$
  w_{\text{blend}} = \frac{n_{\text{cur}} w_{\text{cur}} + n_{30} w_{30}}{n_{\text{cur}} + n_{30}}
  $$
  Pickrate differs by list type:
  - **`blendAugmentLists`, `blendItemStatLists` (`prismatics`, `boots`, `situational`), `blendStarterLists`:**
    $$
    p_{\text{blend}} = \min\!\left(1, \frac{n_{\text{cur}} + n_{30}}{N_{\text{cur}} + N_{30}}\right)
    $$
  - **`blendCoreBuildLists`:** weights each snapshot's PR by its total snapshot games (not $n_{\text{cur}} + n_{30}$); keeps $2 \le |\text{itemIds}| \le 3$ w/ `games > 0`; sort `b.pickrate - a.pickrate || b.games - a.games`:
    $$
    p_{\text{blend,core}} = \min\!\left(1, \frac{\sum_{s \in \{\text{cur},30\}} p_s \cdot \max(1, N_s)}{\max(1, N_{\text{cur}} + N_{30})}\right)
    $$
  - **`blendSkillMaxOrders`:** normalizes PR over $\sum \text{gamesWeight}$ ($p = \frac{\text{gamesWeight}}{\sum \text{gamesWeight}}$), not $N_{\text{cur}} + N_{30}$; sort `b.games - a.games || b.pickrate - a.pickrate`; `earlySkillOrder` keeps first present `entry.earlySkillOrder`.
  - **Stored `games`:** snapshot & every entry store `Math.max(n_cur, n_30)` (sum only used internally as `gamesWeight`).
- **Asymmetry `needsThirty` (Dataset) vs. `resolveArenaBuild` (Frontend):**
  - `apps/dataset/src/arena.ts` (`mergeArenaBuildEntrySnapshots`): skips `thirtyDays` only if `current.games >= 2500 && current.augments.length > 0 && current.prismatics.length > 0`.
  - `apps/frontend/src/utils/arena.ts` (`resolveArenaBuild`): skips blending if `current.games >= 2500 && (current.augments.length > 0 || current.coreBuilds.length > 0)` (`||` not `&&`, `coreBuilds` not `prismatics`). `use30DayStabilize === false` → `current` (if `curGames > 0`) else `null`. Enabled 5-step order: (1) `current` sufficient → `"current-patch"`, (2) both `> 0` → `"blend"`, (3) only `thirty > 0` → `"30-days"`, (4) only `current > 0` → `"current-patch"`, (5) else `null`.

## 4.6 Deterministic Queue-1750 Trio Resolution (`selectArenaLocalSubteam`)

Input `myTeam`, `localPlayerCellId` $c_{\text{local}}$ (output always sorted `cellId` asc):
1. `subteamId`/`playerSubteamId` $\in [1, 16]$ & $1 \le |\text{matched}| \le 3$ → that group.
2. Else $|\text{myTeam}| \le 3$ → `myTeam`.
3. Else $|\text{myTeam}| = 18$ (Queue `1750`, 6×3) → $g = \lfloor c_{\text{local}} / 3 \rfloor$, exact $\{m \in \text{myTeam} \mid \lfloor c_m / 3 \rfloor = g\}$. *(Live check: $c_{\text{local}} = 15 \implies g = 5 \implies \{15, 16, 17\}$.)*
4. Else $|\text{myTeam}| = 16$ (8×2) → $g = \lfloor c_{\text{local}} / 2 \rfloor$.
5. **Fail-safe:** any other lobby size → `[localMember]`.
- **Subteam/Rust Bridge (`arena.ts`, `gameMode.ts`, `game_mode.rs`, `main.rs`, `live_client.rs`):**
  - `parseArenaSubteamId`: `Number.isInteger(raw) && raw >= 1 && raw <= 16`. `localIdx` matches `cellId === localPlayerCellId`, then `summonerId > 0`, then `puuid.toLowerCase()`; if `localIdx < 0`, returns `myTeam.length <= 3 ? sortByCellId([...myTeam]) : []`. Non-int `cellId` sorts as `Number.MAX_SAFE_INTEGER`. Rust `source` tags: `"champ_select_subteam"`, `"champ_select_my_team"`, `"champ_select_cell_group"`, `"local_only_fallback"`.
  - **Queue Parity (`apps/frontend/src/utils/gameMode.ts`, `isArenaQueueOrMode`):** `ARENA_QUEUE_IDS = new Set([1700, 1710, 1750])`; `EXPLICIT_UNSUPPORTED_QUEUE_IDS` (`480, 490, 900, 1020, 1300, 1400, 1900, 2300, 2400`, + `830..=899`, `1090..=1220`). `resolveDetectedGameMode` & `resolveGameModeState` upgrade even `lcuResolved === "unsupported"` / `snap.detectedMode === "unsupported"` to `"arena"` when `queueId ∈ {1700, 1710, 1750}` or trimmed uppercase `rawGameMode === "CHERRY"` (e.g. future `1760`) and not blocked.
  - **`extract_subteam_id` (`game_mode.rs:230-240`):** checks `subteamId`, `playerSubteamId`, `subTeamId`, `subteam.id` (incl. numeric strings via `parse_positive_u32_or_str`), accepts `1..=16`.
  - **`merge_arena_trio_with_gameflow_identities` (`game_mode.rs:488-599`):** never adds players from `teamOne`/`teamTwo`/`players`; requires `existing.verified && 1 <= len <= 3` & `same_game_id` (`(Some(x), Some(y)) => x == y`, missing compatible). Unique match only (dupe → `None`) via `puuid`, then `summonerId`; sets `source = "champ_select_gameflow_puuid"`.
  - **`summoner_cache` (`main.rs:220-258`):** resolves missing `riotId`/`summonerName` for `<= 3` slots via `lol-summoner/v2/summoners/puuid/{p}`, then `lol-summoner/v1/summoners/{sid}`; cap `64` (`cache.clear()` on overflow).
  - **Overwrite Protection (`live_client.rs:370-441`):** `set_lcu_mode_and_trio` retains verified trio for same `game_id` if next is `!verified` or shorter without more `riot_id`s (`existing.players.len() > next_trio.players.len() && count_trio_riot_ids(existing) >= count_trio_riot_ids(&next_trio)`). `set_champ_select_arena_trio` buffers in `pending_champ_select_trio` while `last_lcu_mode == None`, promotes only on `Some(AppGameMode::Arena)` (clears otherwise).

## 4.7 Hover/Lock/Bravery Priority Machine & Smart-Situational Filter

- **Slot resolution (`resolveArenaSlotSelection`):**
  1. Completed `pick` action (`completed === true`): check Bravery (`champId <= 0` or unknown in `knownChampionData`) → `locked: true`.
  2. Incomplete `pick` action w/ `championId > 0` or Bravery (`< -1`) — **even if `isInProgress === false`** (ban phase) → `hovered: true`.
  3. `championPickIntent` (`> 0` or `< -1`) → `hovered: true`.
  4. `championId` (`> 0` or `< -1`) → `hovered` if pick actions exist, else `locked`.
- **18-ban extraction (`extractArenaAllBans`):** collects `myTeamBans`, `theirTeamBans`, completed `ban` actions; drops `cid <= 0` (`-1` = "No Ban"); stable dedup; cap `ARENA_MAX_BANS = 18`.
- **Smart-Situational (`situationalFilter.ts`):**
  - Normalizes via `normalizeOwnedItemId` (`@shakedown/core`, incl. Ornn `baseItemId`) + Arena `/^22\d{4}$/` → 4-digit `slice(2)` **only if** `Number(basePart) >= 1000` (excl. entire `220000`–`220999`); `isItemBuiltInLive` shares exact normalization w/ `filterBuiltCoreSituationalItems`.
  - Predicate before `.slice(0, limit)` (`limit = 6` SR/ARAM, `limit = 9` Arena):
    $$
    \text{keep}(item) \iff \neg\Big(\text{isInCoreBuilds}(item) \land \text{isBuiltInLiveGame}(item)\Big)
    $$
- **Additional Cascades (`apps/frontend/src/utils/arena.ts`):**
  - **`isArenaBraveryChampionId` / `isArenaBraveryKey`:** `!Number.isFinite(championId)` → `Boolean(options?.completed)`; incomplete `-1` ("No Ban / empty") is **not** Bravery (only `championId < -1`); completed `championId <= 0` or unknown in non-empty `knownChampionData` is Bravery. `isArenaBraveryKey` matches `""`, `"0"`, `"-2"`, `"-3"`, `"BRAVERY"` (`ARENA_BRAVERY_KEY`).
  - **`resolveArenaSlotSelection` precedence:** completed `pick` action overridden by `playerSel.championId !== 0` (vs. `completedAction.championId`); multiple incomplete picks (filtered to `championId > 0 || isArenaBraveryChampionId(championId)`) prefer `.find(a => a.isInProgress)`, else `activePickActions[activePickActions.length - 1]`. *(JSDoc still says `championId !== 0` / "in-progress" — code allows `isInProgress: false`, see `BUG-058`.)*
  - **`resolveArenaVerifiedTeammateKeys` (4-stage):** (1) `snap.arenaVerifiedAllyRiotIds` (1..3, unique match `matches.length !== 1` rejects; `verified = result.length >= 1`), (2) `arenaTrio.players` (same uniqueness, `stripTag(summonerName)` fallback), (3) `champSelectAllyKeys` only if `!snapActive` (`verified: true`), (4) solo fail-safe `result.slice(0, 1)` (`verified: false`).
  - **`extractArenaEogPlacement` (4-stage, int `1..6`) & `formatArenaPlacementOrdinal`:** (1) `eog.arenaPlacement`, (2) `eog.localPlayer.{subteamPlacement, placement, stats.SUBTEAM_PLACEMENT, stats.PLACEMENT}`, (3) `eog.teams[].players[]` matched via `puuid` or `summonerId > 0` (same 4 fields), (4) `eog.subteamPlacement`/`eog.placement`. Ordinals: `1st`/`2nd`/`3rd`/`4th–6th`/`—`.

## 4.10 Empirical SR/ARAM Item Builds, Runes, Summoners & Skill Anomalies (Stages 4A–12)

### A) Empirical 3-Legendary Aggregation (`apps/dataset/src/item-builds.ts` & `lolalytics/build-itemset.ts`)
1. **Endpoint:** `https://a1.lolalytics.com/mega/?ep=build-itemset&v=1&patch=${patch}&c=${slug}&lane=${lane}&tier=emerald_plus&queue=ranked&region=all` (3 retries `250 * 2^attempt + jitter`, `10s` timeout; 30D only if `needsThirtyDayBuildSnapshot`).
2. **`itemSet3 + itemSet4 + itemSet5`:**
   - Exact buy order (`a_b_c`, never alpha-sorted); Ornn (`7000..7049`) → base ID; `TEAR_FAMILY_MAP` (`3040→3003`, `3042→3004`, `3121→3119`).
   - Strips boots, support quest (`3865..3877`, `from.includes("3867")`, `GoldPer && Lane`), items `< 1500g` (`MIN_CORE_ITEM_GOLD`).
   - Drops combos w/ Mejai's (`3041`) or violating 6 `MUTUAL_EXCLUSION_GROUPS` (`lifeline`, `armor_pen`, `blight`, `tear`, `hydra`, `immolate`).
   - Fallback to `builtBootSet3` + slot synthesis only if `ep=build-itemset` has no path w/ `games >= minPathGames` (`15` if `< 500` games, else `25`).

### B) `extractCoreBuilds` Thresholds, Bayesian `HIGHEST_WR` & Display Order
- **`MAX_CORE_BUILDS = 5`**, **`BAYESIAN_PRIOR_GAMES = 60`**, **`BAYESIAN_PRIOR_WR = 0.5`**:
  $$
  \text{bayesianScore}(n, w) = \frac{n \cdot w + 60 \cdot 0.5}{n + 60}
  $$
- **`HIGHEST_WR` (Stage 10 popularity-penalty fix):** candidate $\neq$ `MOST_POPULAR` wins only if `(rawWeight >= 0.01 || games >= 300)` **AND** `games >= minHighestWrGames` (`15`/`20`/`30` at `totalCoreGames < 500`/`< 1000`/`>= 1000`) **AND** `round4(winrate) > round4(mostPopular.winrate)`. Ranked by `bayesianScore` desc; stores/displays raw WR.
- **`ALT_STYLE` (different 1st item):** `(rawWeight >= 0.008 || games >= 0.1 * mostPopular.games)` **AND** `games >= minAltStyleGames` (`15`/`25`/`40`); no hard cap within the 5 rows.
- **Same-1st-item cap:** if `>= 1` `ALT_STYLE` exists, cap `items[0] === mostPopular.items[0]` at **`3`** rows; floor `games >= minPathGames && (rawWeight >= 0.02 || games >= 0.15 * mostPopular.games)`.
- **Layer split:** `item-builds.ts` emits `[0: MOST_POPULAR, 1: HIGHEST_WR?, ...tail games desc]`. SR/ARAM UI (`apps/frontend/src/utils/coreBuildSort.ts`, since `v1.6.1`) sorts all 5 strictly by **PR desc**, placing `Best WR` at its natural PR position (or `Popular · Best WR` on row 1).

### C) Additional Build Extraction Rules (`item-builds.ts`)
- **Starters (`MAX_STARTERS = 3`) & Boots (`MAX_BOOTS = 3`):** `#1` always (boots `>= 5g`); `#2–#3` if `pickrate >= 0.03 && games >= 20` (`0.04 && 10` if `totalGames < 400`). Dup potions kept in `itemIds` for stack badge.
- **Support Upgrades (`MAX_SUPPORT_UPGRADES = 3`):** `#1` if `>= 5% PR && >= 15g` (`10g` if `< 400`); `#2–#3` if `>= 4% PR && >= 20g` (`5% / 10g` if `< 400`). Slot shift `s1..s3 → s2..s4` if `s1.questPr >= 0.25 || (validPr1 < 0.15 && validPr2 >= 0.25)`.
- **Situational (`MAX_SITUATIONAL_ITEMS = 15`):** ranked by `pickrate * (0.55 + Math.max(0, winrate - 0.45))` (excl. `coreBuilds[0]`, backfill from `popularItem`).
- **Rune Pages (`MAX_RUNE_PAGES = 4`):** DDragon-validated (Keystone, Primary 1–3, Secondary from other tree/2 distinct slots, 3 valid shards); `#2–#4` if `(pickrate >= 0.05 && games >= 50) || (games >= 0.15 * firstPage.games && games >= 30)`.
- **Summoner Pairs (`MAX_SUMMONER_PAIRS = 3`):** Flash (`"4"`) always slot 0; `#2–#3` if `pickrate >= 0.02 && games >= minPairGames` (`min(20, max(5, round(totalGames * 0.015)))`).
- **30D Snapshot (`needsThirtyDayBuildSnapshot` / `resolveRoleBuild`):** saves/uses `thirtyDays` when `currentPatch` missing, `< 1000` games (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD`), or `coreBuilds.length === 0`, or (scraper) `runePages.length === 0` (`MIN_PATCH_SNAPSHOT_GAMES = 15`, `FALLBACK_MIN_ROLE_GAMES = 30`). *(Rationale `600 -> 1000`: only `~55–65%` of matches reach 3rd legendary — `600` role games yield `~350` 3-item games vs. `~600+` at `1000`. Stage-9B run `16.24.1`, `22s`: `item-builds.json` `2.58 MB`, `173` champs, `857` roles [`759` `currentPatch`, `531` `thirtyDays` = `433` `< 1000` + `98` missing + `0` redundant `>= 1000`].)*
- **Constants, Fallback Synthesis, Shards & Gating:**
  - **6 `MUTUAL_EXCLUSION_GROUPS` (`packages/core/src/builds/itemBuilds.ts:18-27`):** `lifeline` (`2525, 3156, 3053, 6673, 3003, 3040`; dataset `item-builds.ts:152` also checks `/<passive>\s*Lifeline\s*<\/passive>/i`), `armor_pen` (`3033, 3036, 6694, 3302, 3071`), `blight` (`3135, 3137, 8010, 3302`), `tear` (`3003, 3040, 3004, 3042, 3119, 3121`), `hydra` (`3074, 3748, 6698, 6631`), `immolate` (`3068, 6664`).
  - **`KNOWN_SUPPORT_QUEST_ITEMS` (`apps/dataset/src/item-builds.ts:53-62`):** `3865` (World Atlas), `3866` (Runic Compass), `3867` (Bounty of Worlds), `3869` (Celestial Opposition), `3870` (Dream Maker), `3871` (Zaz'Zak's Realmspike), `3876` (Solstice Sleigh), `3877` (Bloodsong).
  - **`ep=build-itemset` gating & Ornn (`apps/dataset/src/lolalytics/index.ts:89-118`, `item-builds.ts:624-642`):** `minViableGames = version === "30" ? 30 : 15`; `resolveCoreItemId` checks `item.requiredAlly === "Ornn" || (7000 <= Number(id) < 7050)` when `item.from?.length === 1`. *(DDragon `16.24.1` has `0` separate Ornn IDs; guard kept.)*
  - **Fallback without usable `ep=build-itemset` (`item-builds.ts:810-1085`):** direct `builtBootSet3` triples if `directCoverage >= 0.2 && triples.size >= 2`; else slot synthesis (`c1: 6, c2: 8, c3: 12`; `minSlotItemGames = 50` if `totalGames >= 1000`, else `min(40, max(10, round(0.03 * totalGames)))`):
    $$c_{\text{cond}} = \min\!\left(0.65, \frac{p_c}{\max(0.04, p_{\text{compat},3}, 0.5 \cdot p_{\text{tot},3})}\right), \qquad \hat{w} = \bar{w}_3 + 0.7 d_1 + 0.8 d_2 + d_3$$
    *(blends `0.7/0.3` w/ `pairAvgWr + d_3` if `pair.games >= 50`; `0.4/0.6` w/ empirical triple WR if `triple.games >= 50`).*
  - **Starters / Boots / Situational:** `nonPotionStarterSig` strips `2003` (Health Potion) & `2055` (Control Ward) from dedup key only; `MIN_BOOTS_GOLD = 500`; `extractSituationalItems` merges `item4 + item5`, `minGames = min(25, max(8, round(totalGames * 0.006)))`. Boots are data-driven (zero hardcoded exclusions; Cassiopeia `16.24.1` Mid: `3009` Swiftness `52.02%`, `3111` Mercury's `14.73%`, `3020` Sorcerer's `13.28%`).
  - **`extractRunePages` (`item-builds.ts:1370-1695`):** merges `summary.pick.runes`, `summary.win.runes`, `runes.stats` (Keystone `[0]`, Minor Primary `[0]`, Minor Secondary `[1]`). Shard keys: Offense `["5008","5005","5007"]`, Flex `["5008f","5010f","5001f"]` (`f` suffix!), Defense `["5011","5013","5001"]`, default `[5008, 5008, 5001]`. Secondary-tree est.: $\max(n_{\text{topA}}, \text{round}(\sum n_{\text{sec,slot}} / 2))$; `minRuneGames = min(20, max(5, round(totalGames * 0.015)))`; remaining-quota (`remainingPrimary`/`remainingSecondary`) avoids double counting; alt secondary requires `>= max(minRuneGames, round(0.03 * totalGames))`.

### D) Recipe Evaluation, Lv 1–11 Skill Anomalies & Alternative Max Orders (`packages/core/src/builds/`)
- **`evaluateItemRecipe` (`itemBuilds.ts`):** matches **direct** components vs. live inventory first (prevents loose base items bypassing an owned epic), then recursively runs `consumeSubcomponentGold` for `remainingGold`, `requiredCount`, `ownedCount`.
- **`analyzeSkillOrder` (`skillAnomalies.ts`):** needs `sequence.length >= 7` (prefers `qwik.skill15` w/ **11 entries**, fallback `skill10`/`skill6`):
  - `early_split`: basic skill $\neq$ `firstMaxSlot` hits rank `2..4` w/ voluntary rank-up (`ranksBefore[firstMaxSlot] < Math.min(5, Math.ceil(level / 2))`) before `firstMaxLevel` → `{pausedRank}× {candidate} → {firstMaxSlot} MAX` (UI: `Max`), pivot marked.
  - `4/4/1` split fallback: if no basic skill hits rank 5 by Lv 10–11 & `ranks.R < 3`, last rank-4 skill = `firstMaxSlot`.
  - `early_double` (secondary): 2nd point in basic skill at Lv 3 before unlocking 3rd basic skill at Lv 4 → `2× {slot} @ LV3`.
- **`skillMaxOrders` & `resolveActiveSkillOrderView` (`item-builds.ts`, `skillOrder.ts`, `ChampionBuildsView.tsx`):** up to `MAX_SKILL_MAX_ORDERS = 3` distinct orders, each paired w/ its own `earlySkillOrder` (`findBestSkillSequenceInRows`). `doesSkillSequenceMatchMaxOrder` / `inferSkillOrderFromSequence` cascade: (1) `full` (`firstMax === order[0]` & unambiguous `secondHint === order[1]`; Udyr `R` valid `firstMax`/`secondHint` at `counts.R === 5` / `>= 3`), (2) `first` (`firstMax === order[0]`), (3) `undefined`. `resolveActiveSkillOrderView` also guards legacy datasets (hides mismatched `snapshot.earlySkillOrder` until clicking matching `Alt Max`).
  - *Live audit (`16.24.1`, `v1.5.4`, pre-fix):* **12 / 859** SR first-max contradictions (incl. **Shaco JGL** `110.053g`: `W>E>Q` `36.5% / 54.2% WR` vs. `Lv 1–11 = E>Q>W` `26.5% / 49.5% WR`; **Kog'Maw MID** `12.486g`: `W>E>Q` `41.8% / 54.0% WR` vs. `Lv 1–11 = E>Q>W` `29.8% / 51.0% WR`; Rammus SUP `1.991g`, Alistar TOP `1.646g`, Nasus SUP `1.290g`, Volibear SUP `582g`, Rek'Sai MID `503g`, Udyr BOT `169g` `R_count=1`, Kennen JGL `126g`, Thresh JGL `111g`, Anivia JGL `32g`, Lulu JGL `31g` — *Udyr TOP/MID/SUP/ARAM had `R_count=6` and matched!*), **14** SR second-max inversions (incl. **Urgot** all 5 roles: `W>Q>E` `56.0% / 53.8% WR` vs. `E-W-Q-W-W-R-W-E-W-E-R`), **0 / 173** true ARAM first-max contradictions.
  - Alt-display gates: `MIN_ALT_SKILL_MAX_PICKRATE = 0.05`, `MIN_ALT_SKILL_MAX_GAMES = 100`, WR highlight `SIGNIFICANT_ALT_SKILL_WR_GAIN = 0.01` (`+1.0 pp`).
- **`isItemOwned` & `resolveRoleBuild` (`packages/core/src/builds/itemBuilds.ts`):** `isItemOwned` returns `true` only when completed target (or Ornn `baseItemId` via `normalizeOwnedItemId`) is in `inventoryItemIds` (Ruby-Crystal-safe). When `isItemOwned === true`, `evaluateItemRecipe` short-circuits `{ owned: true, remainingGold: 0, components: [] }`. When `preferredRole === null`/missing, `resolveRoleBuild` picks role w/ max `resolved.snapshot.games`.
- **`extractEarlySkillOrder` (5-step) & `extractSkillMaxOrders` (`apps/dataset/src/item-builds.ts:461-607`, `SKILL_DIGIT_TO_SLOT = {1:Q, 2:W, 3:E, 4:R}`):**
  - `extractEarlySkillOrder(qwik, preferredOrder)`: (1) `findBestSkillSequenceInRows(qwik.skill15, 11, preferredOrder)`, (2) `qwik.summary?.pick?.skillorder?.id` (11 chars, `doesSkillSequenceMatchMaxOrder(parsed11, preferredOrder, "first")` when set), (3) `findBestSkillSequenceInRows(qwik.skill10, 10, preferredOrder)`, (4) `findBestSkillSequenceInRows(qwik.skill6, 6, preferredOrder)`, (5) `qwik.summary?.pick?.skillorder?.id` (6 chars, `"first"` guard).
  - `extractSkillMaxOrders(qwik)`: parses `qwik.skillOrder` (fallback `qwik.summary?.pick?.skillpriority` `prPct=100` & `qwik.summary?.win?.skillpriority` `prPct=0`), `<= 3` unique tokens `{Q,W,E,R}` (incl. `R` for Udyr), aggregates `games`/`wins` by `order.join(">")`, `pickrate = round4(clamp01(entry.games / totalGames))` (fallback `entry.prPct / 100`), sort `games desc || pickrate desc || winrate desc`, cap `MAX_SKILL_MAX_ORDERS = 3`, attaches per-entry `earlySkillOrder`.
  - **Stage-12 live probes (`16.24`, read-only):**
    - `annie` (`middle`): `Lv 1–11 = Q,W,E,Q,Q,R,Q,W,Q,W,R` | `Q>W>E` (`88.52% PR, 54.9% WR, 22,510g`), `W>Q>E` (`6.84% PR, 57.2% WR, 1,740g`), `Q>E>W` (`4.42% PR, 55.1% WR, 1,125g`).
    - `annie` (`support`): `Lv 1–11 = Q,E,W,Q,Q,R,Q,W,Q,W,R` | `Q>W>E` (`69.32% PR, 54.2% WR, 1,939g`), `Q>E>W` (`14.16% PR, 57.8% WR, 396g`), `E>Q>W` (`9.62% PR, 52.0% WR, 269g`).
    - `janna` (`support`): `Lv 1–11 = W,Q,E,W,W,R,W,E,W,E,R` | `W>E>Q` (`49.67% PR, 53.1% WR, 18,352g`), `E>W>Q` (`44.72% PR, 53.7% WR, 16,522g`), `E>Q>W` (`2.63% PR, 51.7% WR, 973g`).
    - `udyr` (`jungle`): `Lv 1–11 = Q,R,W,E,Q,Q,Q,E,Q,E,Q` | `Q>E>W` (`59.56% PR, 54.6% WR, 9,115g`), `R>W>Q` (`15.15% PR, 49.7% WR, 2,318g`), `R>E>Q` (`9.98% PR, 54.3% WR, 1,528g`).
- **`static-game-data.ts` Active Extractions (retained post-Stage-12 `ADR-032`):**
  - `parseItemHaste` / `buildItemHasteMap`: strips `<stats>...</stats>`, removes `Basic/Ultimate (Ability) Haste` & `Summoner (Spell) Haste` before matching global AH (`/(?<![A-Za-z])(\d+(?:\.\d+)?)\s+Ability\s+Haste\b/gi`); maps `basicAbilityHaste`/`ultimateHaste` on full cleaned text; keeps any haste `> 0` (covers Ornn).
  - `extractCDragonSpellRecharge`: `v1/champions/{numericId}.json` (`CDRAGON_CONCURRENCY = 15`, `10s` timeout, `3` attempts, fail-soft); adopts `ammo.ammoRechargeTime` only if: (1) `ammo.maxAmmo.slice(0, maxrank)` has `>= 1` value `> 1`, (2) optional leading `0` skipped w/ exact `maxrank` positives, (3) all satisfy `val >= (baseCooldown[idx] ?? 0)` (excludes Warwick W / LeBlanc R).
  - `parseBasicSkillOrder` / `extractRoleSkillOrder`: sorts `qwikData.skillOrder` by `games desc || pickrate desc` (fallback `summary.pick.skillpriority.id`), dedups `Q/W/E` (ignores `R`), fills missing 3rd basic skill if `seen.length === 2`.
  - `assertValidStaticGameData`: throws if `!ddragonVersion || champions < 120 || items === 0`.
  - **Stage-1 refs (DDragon `16.24.1`, `129,328` B pre-Stage-10):** `173` champs, `232` haste items, `865` `(champ, role)` `skillOrders`, `19` charge spells (Caitlyn W `[26,22,18,14,10]`, Teemo R `[35,30,25]`, Vi E `[12,11,10,9,8]`). Special `maxrank`: Udyr (`77`: `6/6/6/6`), Jayce (`126`: `6/6/6/1`), Karma (`43`: `5/5/5/4`). Haste: Shojin (`3161`: `25` Basic), Malignance (`3118`: `15` Global + `20` Ult), Hexplate (`3073`: `30` Ult), Fiendhunter Bolts (`2512`: `30` Ult), Ionian Boots (`3158`: `10` Global), Black Cleaver (`3071`: `20` Global), Ornn Frozen Heart (`323110`: `25` Global).
- **`summarizeTeamDamageProfile` (`packages/core/src/damage-distribution/damage-distribution.ts:127-225`) & `buildEnemyMatchCallouts` (`apps/frontend/src/utils/matchCallouts.ts:171-304`):**
  - `summarizeTeamDamageProfile`: normalizes each champ to shares ($p_{\text{phys},i} = d_{\text{phys},i}/D_i$, equal weight `1.0` in SR vs. ARAM raw sum). Fallback: `dataset[champ][role]` → `fallbackDataset[champ][role]` → max-games role in `fallbackDataset` → max-games role in `dataset` (`resolveBestRoleDamageProfile`). Thresholds (AD before AP): `FULL_AD`/`FULL_AP` `>= 0.82`, `HEAVY_AD`/`HEAVY_AP` `>= 0.72`, else `null`.
  - `buildEnemyMatchCallouts`: cap `4` (`callouts.slice(0, 4)`). Damage requires `damageSummary.validChampions >= 2`. Roster requires `enemies.length >= 2` (5 alias sets): `HEAVY_HEAL_CHAMPIONS` (`15`, `+2`) + `MODERATE_HEAL_CHAMPIONS` (`21`, `+1`) → `High Healing`/`Anti-Heal` at `healScore >= 4`; `TANK_CHAMPIONS` (`24`) + `FRONTLINE_BRUISERS` (`21`) → `Tank Heavy` at `tankCount >= 2 || (tankCount >= 1 && tankCount + juggernautCount >= 3)` or `Squishy Comp` at `enemies.length >= 4 && tankCount === 0 && juggernautCount === 0`; `HIGH_CC_CHAMPIONS` (`42`) → `Heavy CC` at `ccNames.length >= 3`. Fallback `Balanced Comp` (`Mixed`) if `callouts.length === 0 && enemies.length >= 3`.

## 4.12 Classic ARAM Pipeline, Benchmaxxing Math, SR All Random Hybrid & Custom-Game Allowlist (`v1.5.0`)

### A) Dedicated 1-Request ARAM Scraper Pipeline (`apps/dataset/src/aram.ts`, `qwik.ts`, `item-builds.ts`, `static-game-data.ts`)
- **Source:** 1 req/champ -> `https://lolalytics.com/lol/<slug>/aram/build/?tier=emerald_plus&region=all&patch=<patch>` (`patch=30` → `aram-dataset-30-days.json`, `version: "30"`) via `fetchLolalyticsModeQwikChampion(..., "aram")` (`maxAttempts = 4`, `12s` timeout, backoff on `429`/`5xx`, `undefined` on `404`). **No** `a1.lolalytics.com/mega/?ep=build-team` / `ep=build-itemset` (`BUG-043`). *(Proofs: `mega` needs slug `c=annie` [`cid=1` → `200 no-json` / `{ keys: ["status"] }`]; `c=annie&tier=all&region=all&patch=30&lane=middle` w/ `queue=450` vs. `queue=ranked` returned byte-identical SR payloads [`team.top[0]=[86,53.69,2.07,0.44,4.61,26169]`, `itemSet1[0]=["3118",43559,13935]`, lanes `top/jungle/bottom/support` even w/ `lane=all&tier=emerald_plus`]. ARAM HTML `/lol/annie/aram/build/?patch=30` [`531,408` B]: `hasQwikJson: true`, `Guardian Orb (3112): true`, `mega eps: []`, `mode: "aram"`, no `enemy`/`team`. Mayhem `/aram-mayhem/build/`, `/mayhem/build/`, `/kiwi/build/` → HTTP `404` [`location: null`].)*
- **Qwik root:** `extractQwikData(text, { requireEnemy: false })` (no `enemy` key); missing `skill6` (Aphelios/Udyr) or current-patch data leaves `earlySkillOrder`/`currentPatch` `undefined`.
- **Uncalibrated WR & raw damage scale:** `aram-dataset.json` stores observed WR (`round4(clamp01(wrPct / 100))`) w/o `removeRankBias(...)` + `avgWinrate` (game-weighted tier mean). `normalizeDamageProfile` keeps raw SR `ChampionDamageProfile` scale (`physical`, `magic`, `true`).
- **Map-12 filter (`ARAM_BUILD_EXTRACTION_OPTIONS`):** `mapId: "12"`, `includeSupportUpgrades: false`, `allowSupportSlotShift: false`, `allowedSpellModes: ["CLASSIC", "ARAM"]`. Verified DDragon `16.24.1`: `item.maps["12"] === true` keeps **ARAM Hubris (`126697`)** & **Guardian starters (`2051` Horn, `3112` Orb, `3177` Blade, `3184` Hammer)** in `starters` (`950g < MIN_CORE_ITEM_GOLD = 1500g` → excluded from `coreBuilds`); drops SR-only (`3041`, `3865`, `3010`, `6697`) & Arena-only (`223006`). `coreBuilds` built from `builtBootSet3` + `item1`–`item5` (no `ep=build-itemset`).
- **Order & isolation:** `aram-item-builds.json` generated **before** `static-game-data.json` (`index.ts`), so `buildItemMetaMap`/`resolveOrnnBaseItemId` index `maps["12"] === true` (incl. `item.from` recursion & `aramItemBuilds` refs). `buildSummonerSpellsMap` allows `"ARAM"` (`32` Mark/Snowball, `13` Clarity). ARAM skill orders stay exclusively in `aram-item-builds.json`, never `staticGameData.skillOrders`.

### B) Calibrated ARAM Team WR & Counterfactual Bench Deltas (`apps/frontend/src/utils/aramBench.ts`)
- **30D fallbacks:** champion stats fall back to `aramDataset30Days` if missing or `games < ARAM_MIN_PATCH_GAMES` (`150`, incl. damage profile when `rawTotal <= 0`). Builds via `resolveAramBuild` fall back to `thirtyDays` at `< ARAM_BUILD_MIN_PATCH_GAMES` (`LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000`) or `coreBuilds.length === 0`.
- **Raw-value-weighted team damage (`computeAramTeamDamageBalance`):** sums raw `damageProfile.{physical, magic, true}` across valid allies (carries outweigh tanks):
  $$
  p_{\text{phys}} = \frac{\sum d_{\text{phys}}}{D_{\text{tot}}}, \quad p_{\text{mag}} = \frac{\sum d_{\text{mag}}}{D_{\text{tot}}}, \quad p_{\text{true}} = \frac{\sum d_{\text{true}}}{D_{\text{tot}}}, \quad D_{\text{tot}} = \sum (d_{\text{phys}} + d_{\text{mag}} + d_{\text{true}})
  $$
  Skew: `p_phys >= 0.65` → `neededType = "magic"` (`"Heavy AD · Needs AP"`); `p_mag >= 0.65` → `neededType = "physical"` (`"Heavy AP · Needs AD"`). Enemy adapter `toEnemyTeamDamageSummary`: `>= 0.82` (`FULL_AD`/`FULL_AP`), `>= 0.72` (`HEAVY_AD`/`HEAVY_AP`).
- **Continuous damage-skew penalty (`computeDamageSkewPenalty`):** $d_{\max} = \max(p_{\text{phys}}, p_{\text{mag}})$:
  $$
  \text{penalty}(d_{\max}) =
  \begin{cases}
  0 & \text{falls } d_{\max} \le 0.65 \\
  0.02 \cdot \dfrac{d_{\max} - 0.65}{0.85 - 0.65} & \text{falls } 0.65 < d_{\max} < 0.85 \\
  0.02 & \text{falls } d_{\max} \ge 0.85
  \end{cases}
  $$
- **Log-odds-centered team WR (`estimateAramTeamWinrate`):** centers each ally WR on `aramDataset.avgWinrate` (or `aramDataset30Days.avgWinrate`, fallback `0.50`) vs. Emerald+ inflation (`WR_EPS = 1e-4`):
  $$
  \text{EstWR}(T) = \text{clamp}\!\left(\sigma\!\left(\sum_{c \in T} \big(\text{logit}(w_c) - \text{logit}(w_{\text{avg}})\big)\right) - \text{penalty}(d_{\max}(T)),\; 10^{-4},\; 1 - 10^{-4}\right)
  $$
- **Counterfactual bench deltas (`evaluateAramBenchDeltas`):** preserves exact LCU `benchChampions` order (never re-sorts); swaps **local player** (`localPlayerSlotIndex`):
  $$
  \Delta(b) = \text{EstWR}(T_{\text{local} \leftarrow b}) - \text{EstWR}(T_{\text{aktuell}})
  $$
  *(Invariant: $\text{EstWR}_{\text{aktuell}} + \Delta(b) \equiv \text{EstWR}_{\text{swap}}$.)*
  - `isBestPick = true`: first max w/ $\Delta \ge +0.005$ (`+0.5 pp`, `ARAM_BEST_PICK_MIN_DELTA`).
  - `balanceTag: "+AP" | "+AD"`: `>= 0.55` share in needed type (`ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD`) **and** `penaltyReduction >= 0.0015` (or `>= 0.05` skew drop when `d_max >= 0.85`).
- **Custom-ARAM availability (`getAramManualChampionStatus`):** `BLIND_PICK` (`3200`) ignores bans/enemy picks (own locked picks block mirrors only); `DRAFT_MODE` (`3210`) & `TOURNAMENT_DRAFT` (`3230`) mark `banned`, `ally_picked`, `enemy_picked`.

### C) Custom SR All Random Counterfactual Bench Engine (`apps/frontend/src/utils/srAllRandomBench.ts`)
- Reuses calibrated `packages/core` pipeline (`getTeamComps`, `analyzeDraft` w/ `blend30DaysBase: true`, `ratingToWinrate`, `getTeamDamageDistribution`), read-only parity w/ `DraftAnalysisContext` / SR `TeamSidebar`.
- **Fresh role solve per swap:** sets `role: undefined` for swapped `localPlayerSlotIndex` (old slot role never sticks, e.g. Tank → ADC re-solves all 5).
- **Delta & memo:** $\Delta(b) = \text{SRDraftWinrate}(T_{\text{local} \leftarrow b}) - \text{SRDraftWinrate}(T_{\text{aktuell}})$ in exact LCU order; `isBestPick` at $\Delta \ge +0.005$ (`SR_ALL_RANDOM_BEST_PICK_MIN_DELTA`); `createSrAllRandomBenchMemo()` keyed on `(allySlots, benchChampions, localPlayerSlotIndex, minPickratePct, datasetRefs)`.

### D) Strict 4-State Mode Allowlist & Custom-Game Detection (`apps/frontend/src-tauri/src/game_mode.rs`)
- **`classify_game_mode_with_custom` order:**
  1. `game_mode == "PRACTICETOOL"` (case-insensitive) → **`sr`**.
  2. `queue_id > 0`: `400 | 420 | 440 | 700 | 3100..=3140` → **`sr`**; `450 | 720 | 3200..=3230` → **`aram`**; `1700 | 1710 | 1750` → **`arena`**; blocklist `480 | 490 | 830..=899 | 900 | 1020 | 1090..=1220 | 1300 | 1400 | 1900 | 2300 | 2400` → **`unsupported`**; future `CHERRY` queues → **`arena`**; other positive queues → **`unsupported`**, unless `is_custom_game == true` (falls through to step 3).
  3. No positive `queue_id` (or confirmed custom): `"ARAM"` → **`aram`** *(any `map_id`)*; `"CHERRY"` → **`arena`**; `"CLASSIC"` w/ `None | Some(11)` → **`sr`**; any other non-empty string → **`unsupported`**.
  4. Map fallback only if both `queue_id` & `game_mode` missing: `11 → sr`, `12 → aram`, `30 → arena`, else `unsupported`.
- **`is_custom_game` (4-way OR):** `gameData.isCustomGame == true` | `lobby.gameConfig.isCustom == true` | `gameData.queue.category` (case-insensitive) `== "CUSTOM"` | `queue_id ∈ {3100..=3140, 3200..=3230}`.
- **`rawGameMode`/`mapId` fallbacks:** `queue.gameMode` → `map.gameMode` → `gameData.game.gameMode` (empty `""` ignored); `map.id` → `queue.mapId`.
- **`pickType` normalization & derivation:** `normalize_pick_type` maps Riot strategies (incl. `*PickStrategy`, `SimulPickStrategy`, `RandomPickStrategy`) → `"BLIND_PICK" | "DRAFT_MODE" | "TOURNAMENT_DRAFT" | "ALL_RANDOM"`. Priority: `/lol-lobby/v2/lobby` (`gameConfig.pickType`) → Gameflow (`gameData.game.pickType` / `gameData.queue.gameTypeConfig.pickMode`) → `derive_pick_type_from_queue_id` (`3100|3200 → BLIND_PICK`, `3110|3210 → DRAFT_MODE`, `3120|3220 → ALL_RANDOM`, `3130|3230 → TOURNAMENT_DRAFT`). `needs_lobby_fallback` fires in empty `Lobby`, custom/known custom queues (`Lobby|ChampSelect|GameStart|InProgress`), and `queue_id <= 0` (`Lobby|ChampSelect`) while `pickType` missing.
- **Idle & `benchChampions`:** `phase == "None"` (or empty `Lobby` w/o queue/mode/map) → `resolvedMode: null`. `normalize_champ_select_session` defensively syncs `benchEnabled`, `benchChampions`, `benchChampionIds`, filters `<= 0`, preserves insertion order.
