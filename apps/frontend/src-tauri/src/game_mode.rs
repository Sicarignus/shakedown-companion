use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// High-level game mode category exposed to the frontend.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppGameMode {
    Sr,
    Aram,
    Arena,
    Unsupported,
}

/// Cached local summoner identity used strictly for Arena squad & placement extraction.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalSummonerIdentity {
    pub puuid: Option<String>,
    pub summoner_id: Option<u64>,
    pub display_name: Option<String>,
    pub game_name: Option<String>,
    pub tag_line: Option<String>,
}

impl LocalSummonerIdentity {
    pub(crate) fn from_lcu_value(val: &Value) -> Option<Self> {
        let puuid = non_empty_string(val.get("puuid"));
        let summoner_id = parse_positive_u64(val.get("summonerId"));
        let display_name = non_empty_string(val.get("displayName"));
        let game_name = non_empty_string(val.get("gameName"));
        let tag_line = non_empty_string(val.get("tagLine"));
        if puuid.is_none() && summoner_id.is_none() && display_name.is_none() && game_name.is_none() {
            return None;
        }
        Some(Self {
            puuid,
            summoner_id,
            display_name,
            game_name,
            tag_line,
        })
    }
}

/// One member of the local player's verified Arena trio (hard-capped at 3 players total).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArenaTrioPlayer {
    pub puuid: Option<String>,
    pub summoner_id: Option<u64>,
    pub riot_id: Option<String>,
    pub summoner_name: Option<String>,
    pub champion_id: Option<u32>,
    pub subteam_id: Option<u32>,
}

/// Verified Arena squad metadata extracted strictly from LCU `myTeam` or `subteamId`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArenaTrioMeta {
    pub game_id: Option<u64>,
    pub subteam_id: Option<u32>,
    pub local_player_champion_id: Option<u32>,
    pub source: String,
    pub verified: bool,
    pub players: Vec<ArenaTrioPlayer>,
}

/// Normalized LCU queue/map metadata attached to `get_gameflow_session`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LcuModeMeta {
    pub queue_id: Option<i64>,
    pub raw_game_mode: Option<String>,
    pub map_id: Option<u32>,
    pub is_custom_game: bool,
    pub pick_type: Option<String>,
    pub resolved_mode: Option<AppGameMode>,
}

/// Normalized ARAM champion-select bench entry.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BenchChampion {
    pub champion_id: u32,
    pub is_priority: bool,
}

fn is_known_custom_sr_queue(qid: i64) -> bool {
    matches!(qid, 3100 | 3110 | 3120 | 3130 | 3140)
}

fn is_known_custom_aram_queue(qid: i64) -> bool {
    matches!(qid, 3200 | 3210 | 3220 | 3230)
}

fn is_known_custom_queue(qid: i64) -> bool {
    is_known_custom_sr_queue(qid) || is_known_custom_aram_queue(qid)
}

fn is_explicit_non_custom_unsupported_queue(qid: i64) -> bool {
    matches!(
        qid,
        480 | 490 | 830..=899 | 900 | 1020 | 1090..=1220 | 1300 | 1400 | 1900 | 2300 | 2400
    )
}

fn derive_pick_type_from_queue_id(queue_id: Option<i64>) -> Option<String> {
    match queue_id {
        Some(3100 | 3200) => Some("BLIND_PICK".to_owned()),
        Some(3110 | 3210) => Some("DRAFT_MODE".to_owned()),
        Some(3120 | 3220) => Some("ALL_RANDOM".to_owned()),
        Some(3130 | 3230) => Some("TOURNAMENT_DRAFT".to_owned()),
        _ => None,
    }
}

/// Classifies a LoL queue, raw game mode, map ID, and custom-lobby flag into `sr`, `aram`,
/// `arena`, or `unsupported` using strict allowlist rules so rotating modes never leak in.
pub fn classify_game_mode_with_custom(
    queue_id: Option<i64>,
    game_mode: Option<&str>,
    map_id: Option<u32>,
    is_custom_game: bool,
) -> AppGameMode {
    let normalized_mode = game_mode
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_uppercase);

    // 1. Practice Tool is always treated as SR for local testing
    if normalized_mode.as_deref() == Some("PRACTICETOOL") {
        return AppGameMode::Sr;
    }

    // 2. Explicit positive queue_id allowlist
    if let Some(qid) = queue_id.filter(|&id| id > 0) {
        if matches!(qid, 400 | 420 | 440 | 700) || is_known_custom_sr_queue(qid) {
            return AppGameMode::Sr;
        }
        if matches!(qid, 450 | 720) || is_known_custom_aram_queue(qid) {
            return AppGameMode::Aram;
        }
        if matches!(qid, 1700 | 1710 | 1750) {
            return AppGameMode::Arena;
        }
        if is_explicit_non_custom_unsupported_queue(qid) {
            return AppGameMode::Unsupported;
        }
        // Future Arena queues (e.g. 1760 for full-lobby 3v3) resolve to Arena when gameMode == "CHERRY"
        if normalized_mode.as_deref() == Some("CHERRY") {
            return AppGameMode::Arena;
        }
        if !is_custom_game {
            return AppGameMode::Unsupported;
        }
        // Unknown positive queue IDs in confirmed custom sessions fall through to strict game_mode check
    }

    // 3. No positive queue_id (or confirmed custom queue): check explicit gameMode
    if let Some(mode) = normalized_mode.as_deref() {
        return match mode {
            // Custom ARAM supports all maps once non-custom rotating queues (e.g. 2400 Mayhem) are excluded above
            "ARAM" => AppGameMode::Aram,
            "CHERRY" => AppGameMode::Arena,
            "CLASSIC" => {
                if matches!(map_id, None | Some(11)) {
                    AppGameMode::Sr
                } else {
                    AppGameMode::Unsupported
                }
            }
            _ => AppGameMode::Unsupported,
        };
    }

    // 4. Fallback only when both queue_id and game_mode are missing/empty
    match map_id {
        Some(11) => AppGameMode::Sr,
        Some(12) => AppGameMode::Aram,
        Some(30) => AppGameMode::Arena,
        _ => AppGameMode::Unsupported,
    }
}

/// Classifies a LoL queue, raw game mode, and map ID into `sr`, `aram`, or `unsupported`
/// using strict allowlist rules so rotating modes on Map 11/12 never fall back to SR/ARAM.
pub fn classify_game_mode(
    queue_id: Option<i64>,
    game_mode: Option<&str>,
    map_id: Option<u32>,
) -> AppGameMode {
    classify_game_mode_with_custom(queue_id, game_mode, map_id, false)
}

fn non_empty_string(val: Option<&Value>) -> Option<String> {
    val.and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn parse_i64(val: Option<&Value>) -> Option<i64> {
    val.and_then(|v| {
        v.as_i64()
            .or_else(|| v.as_u64().and_then(|u| i64::try_from(u).ok()))
    })
}

fn parse_positive_u32(val: Option<&Value>) -> Option<u32> {
    parse_i64(val)
        .filter(|&n| n > 0)
        .and_then(|n| u32::try_from(n).ok())
}

fn parse_positive_u64(val: Option<&Value>) -> Option<u64> {
    parse_i64(val)
        .filter(|&n| n > 0)
        .and_then(|n| u64::try_from(n).ok())
}

fn parse_positive_u32_or_str(val: Option<&Value>) -> Option<u32> {
    parse_positive_u32(val).or_else(|| {
        val.and_then(Value::as_str)
            .and_then(|s| s.trim().parse::<u32>().ok())
            .filter(|&n| n > 0)
    })
}

fn extract_subteam_id(player: &Value) -> Option<u32> {
    parse_positive_u32_or_str(player.get("subteamId"))
        .or_else(|| parse_positive_u32_or_str(player.get("playerSubteamId")))
        .or_else(|| parse_positive_u32_or_str(player.get("subTeamId")))
        .or_else(|| {
            player
                .get("subteam")
                .and_then(|st| parse_positive_u32_or_str(st.get("id")))
        })
        .filter(|&id| id <= 16)
}

fn extract_player_riot_id(player: &Value) -> Option<String> {
    if let Some(full) = non_empty_string(player.get("riotId")) {
        return Some(full);
    }
    let game_name = non_empty_string(player.get("riotIdGameName"))
        .or_else(|| non_empty_string(player.get("gameName")));
    let tag_line = non_empty_string(player.get("riotIdTagLine"))
        .or_else(|| non_empty_string(player.get("tagLine")));
    match (game_name, tag_line) {
        (Some(name), Some(tag)) => Some(format!("{name}#{tag}")),
        _ => None,
    }
}

fn player_matches_local_identity(
    player: &Value,
    local: Option<&LocalSummonerIdentity>,
) -> bool {
    let Some(local) = local else {
        return false;
    };
    if let Some(ref lp) = local.puuid {
        if non_empty_string(player.get("puuid")).as_deref() == Some(lp.as_str()) {
            return true;
        }
    }
    if let Some(ls) = local.summoner_id {
        if parse_positive_u64(player.get("summonerId")) == Some(ls) {
            return true;
        }
    }
    let player_riot = extract_player_riot_id(player);
    let player_name = non_empty_string(player.get("summonerName"))
        .or_else(|| non_empty_string(player.get("riotIdGameName")))
        .or_else(|| non_empty_string(player.get("gameName")));
    if let (Some(ref gn), Some(ref tl)) = (&local.game_name, &local.tag_line) {
        let target = format!("{gn}#{tl}").to_ascii_lowercase();
        if player_riot
            .as_deref()
            .is_some_and(|r| r.to_ascii_lowercase() == target)
        {
            return true;
        }
    }
    if let Some(ref dn) = local.display_name {
        let dn_lower = dn.to_ascii_lowercase();
        if player_name
            .as_deref()
            .is_some_and(|n| n.to_ascii_lowercase() == dn_lower)
        {
            return true;
        }
    }
    false
}

fn to_arena_trio_player(player: &Value) -> ArenaTrioPlayer {
    ArenaTrioPlayer {
        puuid: non_empty_string(player.get("puuid")),
        summoner_id: parse_positive_u64(player.get("summonerId")),
        riot_id: extract_player_riot_id(player),
        summoner_name: non_empty_string(player.get("summonerName"))
            .or_else(|| non_empty_string(player.get("riotIdGameName")))
            .or_else(|| non_empty_string(player.get("gameName"))),
        champion_id: parse_positive_u32(player.get("championId")),
        subteam_id: extract_subteam_id(player),
    }
}

fn arena_player_dedupe_key(p: &ArenaTrioPlayer) -> String {
    if let Some(ref puuid) = p.puuid {
        return format!("p:{}", puuid.to_ascii_lowercase());
    }
    if let Some(sid) = p.summoner_id {
        return format!("s:{sid}");
    }
    if let Some(ref riot) = p.riot_id {
        return format!("r:{}", riot.to_ascii_lowercase());
    }
    if let Some(ref name) = p.summoner_name {
        return format!("n:{}", name.to_ascii_lowercase());
    }
    format!("c:{}", p.champion_id.unwrap_or(0))
}

/// Deterministically selects the local player's Arena subteam from `myTeam`
/// (supports explicit `subteamId`, isolated `<= 3` myTeam, Queue 1750 18-player 6x3,
/// and 16-player 8x2 cell-block grouping).
/// Preserves the exact ascending LCU `cellId` draft order so the local player
/// naturally sits at index 0, 1, or 2 (matching SR & ARAM).
fn select_arena_local_subteam<'a>(
    my_team: &'a [Value],
    local_cell_id: Option<i64>,
    local_idx: usize,
) -> (&'a str, bool, Vec<&'a Value>) {
    let local_val = &my_team[local_idx];
    let sort_by_cell_id = |mut matched: Vec<&'a Value>| -> Vec<&'a Value> {
        matched.sort_by_key(|p| parse_i64(p.get("cellId")).unwrap_or(i64::MAX));
        matched
    };

    // 1. Explicit subteamId shared by 1..=3 players
    if let Some(local_subteam) = extract_subteam_id(local_val) {
        let matched: Vec<&'a Value> = my_team
            .iter()
            .filter(|p| extract_subteam_id(p) == Some(local_subteam))
            .collect();
        if !matched.is_empty() && matched.len() <= 3 {
            return ("champ_select_subteam", true, sort_by_cell_id(matched));
        }
    }

    // 2. Small myTeam (already isolated trio/duo)
    if my_team.len() <= 3 {
        let all: Vec<&'a Value> = my_team.iter().collect();
        return ("champ_select_my_team", true, sort_by_cell_id(all));
    }

    let cell_opt = parse_i64(local_val.get("cellId"))
        .or(local_cell_id)
        .filter(|&c| c >= 0);

    // 3. Queue 1750 / 6x3 Arena: 18 players grouped into 3-cell blocks
    if my_team.len() == 18 {
        if let Some(local_cell) = cell_opt {
            let group = local_cell / 3;
            let matched: Vec<&'a Value> = my_team
                .iter()
                .filter(|p| {
                    parse_i64(p.get("cellId"))
                        .filter(|&c| c >= 0)
                        .is_some_and(|c| c / 3 == group)
                })
                .collect();
            if !matched.is_empty() && matched.len() <= 3 {
                return ("champ_select_cell_group", true, sort_by_cell_id(matched));
            }
        }
    }

    // 4. 8x2 Arena: 16 players grouped into 2-cell blocks
    if my_team.len() == 16 {
        if let Some(local_cell) = cell_opt {
            let group = local_cell / 2;
            let matched: Vec<&'a Value> = my_team
                .iter()
                .filter(|p| {
                    parse_i64(p.get("cellId"))
                        .filter(|&c| c >= 0)
                        .is_some_and(|c| c / 2 == group)
                })
                .collect();
            if !matched.is_empty() && matched.len() <= 2 {
                return ("champ_select_cell_group", true, sort_by_cell_id(matched));
            }
        }
    }

    // 5. Hard fail-safe: unexpected lobby size -> local player ONLY
    ("local_only_fallback", false, vec![local_val])
}

/// Extracts a strictly capped (`<= 3`) Arena trio from `lol-champ-select/v1/session`.
/// NEVER reads `theirTeam`. Handles 18-player (6x3) and 16-player (8x2) Arena lobbies
/// deterministically by cell block when `subteamId` is absent.
pub fn extract_arena_trio_from_champ_select(
    session: &Value,
    local_identity: Option<&LocalSummonerIdentity>,
) -> Option<ArenaTrioMeta> {
    let my_team = session.get("myTeam")?.as_array()?;
    if my_team.is_empty() {
        return None;
    }

    let game_id = parse_positive_u64(session.get("gameId"));
    let local_cell_id = parse_i64(session.get("localPlayerCellId"));
    let local_idx = my_team.iter().position(|p| {
        if let Some(cell) = local_cell_id {
            if parse_i64(p.get("cellId")) == Some(cell) {
                return true;
            }
        }
        player_matches_local_identity(p, local_identity)
    });

    let Some(idx) = local_idx else {
        if my_team.len() <= 3 {
            let players: Vec<ArenaTrioPlayer> = my_team
                .iter()
                .take(3)
                .map(to_arena_trio_player)
                .collect();
            let subteam_id = players.iter().find_map(|p| p.subteam_id);
            return Some(ArenaTrioMeta {
                game_id,
                subteam_id,
                local_player_champion_id: None,
                source: "champ_select_my_team".to_owned(),
                verified: false,
                players,
            });
        }
        return None;
    };

    let (source, verified, selected_raw) =
        select_arena_local_subteam(my_team, local_cell_id, idx);
    let players: Vec<ArenaTrioPlayer> = selected_raw
        .into_iter()
        .take(3)
        .map(to_arena_trio_player)
        .collect();
    let local_champ = parse_positive_u32(my_team[idx].get("championId"));
    let subteam_id = extract_subteam_id(&my_team[idx])
        .or_else(|| players.iter().find_map(|p| p.subteam_id));

    Some(ArenaTrioMeta {
        game_id,
        subteam_id,
        local_player_champion_id: local_champ,
        source: source.to_owned(),
        verified,
        players,
    })
}

fn collect_gameflow_players(game_data: &Value) -> Vec<&Value> {
    let mut all_raw: Vec<&Value> = Vec::new();
    for field in ["teamOne", "teamTwo", "players"] {
        if let Some(arr) = game_data.get(field).and_then(Value::as_array) {
            all_raw.extend(arr.iter());
        }
    }
    all_raw
}

fn same_game_id(a: Option<u64>, b: Option<u64>) -> bool {
    match (a, b) {
        (Some(x), Some(y)) => x == y,
        _ => true,
    }
}

/// Enriches an already-verified Champ Select Arena trio (`<= 3`) by matching each member's
/// `puuid` or `summonerId` strictly (uniquely) against `gameData.teamOne` / `teamTwo` / `players`.
/// NEVER uses `teamOne`/`teamTwo` membership to add new players.
pub fn merge_arena_trio_with_gameflow_identities(
    existing: &ArenaTrioMeta,
    gameflow: &Value,
) -> Option<ArenaTrioMeta> {
    if !existing.verified || existing.players.is_empty() || existing.players.len() > 3 {
        return None;
    }

    let game_data = gameflow.get("gameData")?;
    let flow_game_id = parse_positive_u64(game_data.get("gameId"));
    if !same_game_id(existing.game_id, flow_game_id) {
        return None;
    }

    let all_raw = collect_gameflow_players(game_data);
    if all_raw.is_empty() {
        return None;
    }

    let find_unique_match = |member: &ArenaTrioPlayer| -> Option<&Value> {
        if let Some(ref target_puuid) = member.puuid {
            let lower = target_puuid.trim().to_ascii_lowercase();
            if !lower.is_empty() {
                let mut hit: Option<&Value> = None;
                for &raw in &all_raw {
                    if non_empty_string(raw.get("puuid"))
                        .is_some_and(|p| p.to_ascii_lowercase() == lower)
                    {
                        if hit.is_some() {
                            return None;
                        }
                        hit = Some(raw);
                    }
                }
                if hit.is_some() {
                    return hit;
                }
            }
        }
        if let Some(target_sid) = member.summoner_id {
            let mut hit: Option<&Value> = None;
            for &raw in &all_raw {
                if parse_positive_u64(raw.get("summonerId")) == Some(target_sid) {
                    if hit.is_some() {
                        return None;
                    }
                    hit = Some(raw);
                }
            }
            return hit;
        }
        None
    };

    let mut enriched_any = false;
    let mut updated_players = Vec::with_capacity(existing.players.len());
    for member in &existing.players {
        let mut next = member.clone();
        if let Some(raw) = find_unique_match(member) {
            let mapped = to_arena_trio_player(raw);
            if next.riot_id.is_none() && mapped.riot_id.is_some() {
                next.riot_id = mapped.riot_id;
                enriched_any = true;
            }
            if next.summoner_name.is_none() && mapped.summoner_name.is_some() {
                next.summoner_name = mapped.summoner_name;
                enriched_any = true;
            }
            if next.champion_id.is_none() && mapped.champion_id.is_some() {
                next.champion_id = mapped.champion_id;
                enriched_any = true;
            }
            if next.subteam_id.is_none() && mapped.subteam_id.is_some() {
                next.subteam_id = mapped.subteam_id;
                enriched_any = true;
            }
            if next.summoner_id.is_none() && mapped.summoner_id.is_some() {
                next.summoner_id = mapped.summoner_id;
                enriched_any = true;
            }
            if next.puuid.is_none() && mapped.puuid.is_some() {
                next.puuid = mapped.puuid;
                enriched_any = true;
            }
        }
        updated_players.push(next);
    }

    let local_champ = existing.local_player_champion_id.or_else(|| {
        if updated_players.len() == 1 {
            updated_players[0].champion_id
        } else {
            None
        }
    });
    let subteam_id = existing
        .subteam_id
        .or_else(|| updated_players.iter().find_map(|p| p.subteam_id));

    Some(ArenaTrioMeta {
        game_id: flow_game_id.or(existing.game_id),
        subteam_id,
        local_player_champion_id: local_champ,
        source: if enriched_any {
            "champ_select_gameflow_puuid".to_owned()
        } else {
            existing.source.clone()
        },
        verified: true,
        players: updated_players,
    })
}

/// Extracts a strictly capped (`<= 3`) Arena trio from `lol-gameflow/v1/session` using
/// verified `subteamId` / `playerSubteamId`. Never trusts `teamOne`/`teamTwo` alone in Arena.
pub fn extract_arena_trio_from_gameflow(
    gameflow: &Value,
    local_identity: Option<&LocalSummonerIdentity>,
) -> Option<ArenaTrioMeta> {
    let game_data = gameflow.get("gameData")?;
    let game_id = parse_positive_u64(game_data.get("gameId"));
    let game_level_subteam = parse_positive_u32_or_str(game_data.get("playerSubteamId"))
        .or_else(|| parse_positive_u32_or_str(game_data.get("subteamId")))
        .filter(|&id| id <= 16);

    let all_raw = collect_gameflow_players(game_data);
    if all_raw.is_empty() {
        return None;
    }

    let local_raw = all_raw
        .iter()
        .copied()
        .find(|p| player_matches_local_identity(p, local_identity))?;
    let local_player = to_arena_trio_player(local_raw);
    let target_subteam = local_player.subteam_id.or(game_level_subteam);

    let Some(subteam_id) = target_subteam else {
        return Some(ArenaTrioMeta {
            game_id,
            subteam_id: None,
            local_player_champion_id: local_player.champion_id,
            source: "local_only_fallback".to_owned(),
            verified: false,
            players: vec![local_player],
        });
    };

    let mut squad: Vec<ArenaTrioPlayer> = Vec::new();
    let mut seen: Vec<String> = Vec::new();

    let local_key = arena_player_dedupe_key(&local_player);
    seen.push(local_key);
    squad.push(ArenaTrioPlayer {
        subteam_id: Some(subteam_id),
        ..local_player.clone()
    });

    for candidate in all_raw {
        if extract_subteam_id(candidate) != Some(subteam_id) {
            continue;
        }
        let mapped = to_arena_trio_player(candidate);
        let key = arena_player_dedupe_key(&mapped);
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        squad.push(mapped);
    }

    // Hard fail-safe: if more than 3 players share a subteamId, data is untrusted -> local only.
    if squad.len() > 3 {
        return Some(ArenaTrioMeta {
            game_id,
            subteam_id: Some(subteam_id),
            local_player_champion_id: local_player.champion_id,
            source: "local_only_fallback".to_owned(),
            verified: false,
            players: vec![ArenaTrioPlayer {
                subteam_id: Some(subteam_id),
                ..local_player
            }],
        });
    }

    Some(ArenaTrioMeta {
        game_id,
        subteam_id: Some(subteam_id),
        local_player_champion_id: local_player.champion_id,
        source: "gameflow_subteam".to_owned(),
        verified: true,
        players: squad,
    })
}

fn parse_valid_arena_placement(val: Option<&Value>) -> Option<u32> {
    parse_positive_u32(val).filter(|&p| (1..=6).contains(&p))
}

/// Extracts local Arena end-of-game placement (`1..=6`) from `eog-stats-block` without polling match history.
pub fn extract_arena_eog_placement(
    eog: &Value,
    local_identity: Option<&LocalSummonerIdentity>,
) -> Option<u32> {
    let check_player = |p: &Value| {
        parse_valid_arena_placement(p.get("subteamPlacement"))
            .or_else(|| parse_valid_arena_placement(p.get("placement")))
            .or_else(|| {
                p.get("stats").and_then(|s| {
                    parse_valid_arena_placement(s.get("SUBTEAM_PLACEMENT"))
                        .or_else(|| parse_valid_arena_placement(s.get("PLACEMENT")))
                })
            })
    };

    if let Some(local) = eog.get("localPlayer") {
        if let Some(place) = check_player(local) {
            return Some(place);
        }
    }

    if let Some(teams) = eog.get("teams").and_then(Value::as_array) {
        for team in teams {
            if let Some(players) = team.get("players").and_then(Value::as_array) {
                for player in players {
                    if player_matches_local_identity(player, local_identity) {
                        if let Some(place) = check_player(player) {
                            return Some(place);
                        }
                    }
                }
            }
        }
    }

    parse_valid_arena_placement(eog.get("subteamPlacement"))
        .or_else(|| parse_valid_arena_placement(eog.get("placement")))
}

/// Attaches `arenaPlacement` (`1..=6`) onto an EOG payload when available locally.
pub fn enrich_eog_stats_block(
    mut eog: Value,
    local_identity: Option<&LocalSummonerIdentity>,
) -> Value {
    let placement = extract_arena_eog_placement(&eog, local_identity);
    if let (Some(obj), Some(place)) = (eog.as_object_mut(), placement) {
        obj.insert("arenaPlacement".to_owned(), json!(place));
    }
    eog
}

pub(crate) fn normalize_pick_type(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let upper = trimmed.to_ascii_uppercase();
    match upper.as_str() {
        "ALL_RANDOM"
        | "ALLRANDOM"
        | "ALL_RANDOM_PICK"
        | "ALLRANDOMPICKSTRATEGY"
        | "RANDOMPICKSTRATEGY"
        | "RANDOM_PICK_STRATEGY" => Some("ALL_RANDOM".to_owned()),
        "TOURNAMENT_DRAFT"
        | "TOURNAMENTDRAFT"
        | "TOURNAMENT_PICK"
        | "TOURNAMENTPICKSTRATEGY" => Some("TOURNAMENT_DRAFT".to_owned()),
        "DRAFT_MODE"
        | "DRAFTMODE"
        | "DRAFT_PICK"
        | "DRAFTPICKSTRATEGY" => Some("DRAFT_MODE".to_owned()),
        "BLIND_PICK"
        | "BLINDPICK"
        | "BLIND_PICK_STRATEGY"
        | "BLINDPICKSTRATEGY"
        | "SIMULPICKSTRATEGY"
        | "SIMUL_PICK_STRATEGY" => Some("BLIND_PICK".to_owned()),
        _ => Some(upper),
    }
}

fn extract_pick_type_from_gameflow(gameflow: &Value) -> Option<String> {
    let game_data = gameflow.get("gameData");
    let raw = non_empty_string(game_data.and_then(|gd| gd.get("game")).and_then(|g| g.get("pickType")))
        .or_else(|| {
            non_empty_string(
                game_data
                    .and_then(|gd| gd.get("queue"))
                    .and_then(|q| q.get("gameTypeConfig"))
                    .and_then(|gtc| gtc.get("pickMode")),
            )
        });
    normalize_pick_type(raw.as_deref())
}

pub(crate) fn extract_gameflow_mode_inputs(
    gameflow: &Value,
) -> (
    Option<&str>,
    Option<i64>,
    Option<String>,
    Option<u32>,
    bool,
    Option<String>,
) {
    let phase = gameflow
        .get("phase")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let game_data = gameflow.get("gameData");
    let queue = game_data.and_then(|gd| gd.get("queue"));
    let map = gameflow.get("map");

    let queue_id = parse_i64(queue.and_then(|q| q.get("id")));
    let raw_game_mode = non_empty_string(queue.and_then(|q| q.get("gameMode")))
        .or_else(|| non_empty_string(map.and_then(|m| m.get("gameMode"))))
        .or_else(|| {
            non_empty_string(
                game_data
                    .and_then(|gd| gd.get("game"))
                    .and_then(|g| g.get("gameMode")),
            )
        });
    let map_id = parse_positive_u32(map.and_then(|m| m.get("id")))
        .or_else(|| parse_positive_u32(queue.and_then(|q| q.get("mapId"))));
    let queue_category_is_custom = non_empty_string(queue.and_then(|q| q.get("category")))
        .is_some_and(|cat| cat.eq_ignore_ascii_case("CUSTOM"));
    let is_custom_game = game_data
        .and_then(|gd| gd.get("isCustomGame"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
        || queue_category_is_custom
        || queue_id.is_some_and(is_known_custom_queue);
    let pick_type = extract_pick_type_from_gameflow(gameflow);

    (phase, queue_id, raw_game_mode, map_id, is_custom_game, pick_type)
}

pub(crate) fn needs_lobby_fallback(gameflow: &Value) -> bool {
    let (phase, queue_id, raw_game_mode, map_id, is_custom_game, pick_type) =
        extract_gameflow_mode_inputs(gameflow);

    let empty_lobby = phase == Some("Lobby")
        && queue_id.map_or(true, |q| q <= 0)
        && raw_game_mode.is_none()
        && map_id.is_none();

    let custom_or_unassigned_lobby_select = ((is_custom_game
        || queue_id.is_some_and(is_known_custom_queue))
        && matches!(
            phase,
            Some("Lobby") | Some("ChampSelect") | Some("GameStart") | Some("InProgress")
        )
        || (matches!(phase, Some("Lobby") | Some("ChampSelect"))
            && queue_id.map_or(true, |q| q <= 0)))
        && pick_type.is_none();

    empty_lobby || custom_or_unassigned_lobby_select
}

/// Preserves the raw LCU gameflow payload and attaches `modeMeta` (with optional lobby fallback)
/// and verified `arenaTrio` metadata when in Arena mode.
#[cfg(test)]
pub fn enrich_gameflow_session(gameflow: Value, lobby: Option<&Value>) -> Value {
    enrich_gameflow_session_with_identity(gameflow, lobby, None)
}

#[cfg(test)]
pub fn enrich_gameflow_session_with_identity(
    gameflow: Value,
    lobby: Option<&Value>,
    local_identity: Option<&LocalSummonerIdentity>,
) -> Value {
    enrich_gameflow_session_with_arena_context(gameflow, lobby, local_identity, None)
}

pub fn enrich_gameflow_session_with_arena_context(
    mut gameflow: Value,
    lobby: Option<&Value>,
    local_identity: Option<&LocalSummonerIdentity>,
    existing_trio: Option<&ArenaTrioMeta>,
) -> Value {
    let Some(obj) = gameflow.as_object_mut() else {
        return gameflow;
    };

    let (phase_opt, mut queue_id, mut raw_game_mode, mut map_id, mut is_custom_game, gameflow_pick_type) = {
        let view = Value::Object(obj.clone());
        let (p, q, m, map, c, pt) = extract_gameflow_mode_inputs(&view);
        (p.map(str::to_owned), q, m, map, c, pt)
    };

    let mut lobby_pick_type: Option<String> = None;
    if let Some(game_config) = lobby.and_then(|l| l.get("gameConfig")) {
        lobby_pick_type =
            normalize_pick_type(non_empty_string(game_config.get("pickType")).as_deref());
        if queue_id.map_or(true, |q| q <= 0) {
            if let Some(lobby_qid) = parse_i64(game_config.get("queueId")) {
                queue_id = Some(lobby_qid);
            }
        }
        if raw_game_mode.is_none() {
            raw_game_mode = non_empty_string(game_config.get("gameMode"));
        }
        if map_id.is_none() {
            map_id = parse_positive_u32(game_config.get("mapId"));
        }
        if !is_custom_game {
            is_custom_game = game_config
                .get("isCustom")
                .and_then(Value::as_bool)
                .unwrap_or(false)
                || queue_id.is_some_and(is_known_custom_queue);
        }
    }

    let pick_type = lobby_pick_type
        .or(gameflow_pick_type)
        .or_else(|| derive_pick_type_from_queue_id(queue_id));

    let phase = phase_opt.as_deref();
    let resolved_mode = match phase {
        None | Some("None") => None,
        Some("Lobby")
            if queue_id.map_or(true, |q| q <= 0)
                && raw_game_mode.is_none()
                && map_id.is_none() =>
        {
            None
        }
        _ => Some(classify_game_mode_with_custom(
            queue_id,
            raw_game_mode.as_deref(),
            map_id,
            is_custom_game,
        )),
    };

    let arena_trio = if resolved_mode == Some(AppGameMode::Arena) {
        let view = Value::Object(obj.clone());
        let direct = extract_arena_trio_from_gameflow(&view, local_identity);
        if direct.as_ref().is_some_and(|t| t.verified) {
            direct
        } else if let Some(prev) = existing_trio.filter(|t| t.verified) {
            merge_arena_trio_with_gameflow_identities(prev, &view).or(direct)
        } else {
            direct
        }
    } else {
        None
    };

    let mode_meta = LcuModeMeta {
        queue_id,
        raw_game_mode,
        map_id,
        is_custom_game,
        pick_type,
        resolved_mode,
    };

    obj.insert("modeMeta".to_owned(), json!(mode_meta));
    if let Some(trio) = arena_trio {
        obj.insert("arenaTrio".to_owned(), json!(trio));
    }
    gameflow
}

/// Preserves the raw champ-select session and synchronizes `benchEnabled`,
/// `benchChampions`, and `benchChampionIds` while filtering out invalid IDs (`<= 0`).
pub fn normalize_champ_select_session(mut session: Value) -> Value {
    let Some(obj) = session.as_object_mut() else {
        return session;
    };

    let bench_enabled = obj
        .get("benchEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let mut from_champions: Vec<BenchChampion> = Vec::new();
    if let Some(arr) = obj.get("benchChampions").and_then(Value::as_array) {
        for item in arr {
            let Some(cid) = parse_positive_u32(item.get("championId")) else {
                continue;
            };
            let is_priority = item
                .get("isPriority")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if let Some(existing) = from_champions.iter_mut().find(|c| c.champion_id == cid) {
                existing.is_priority |= is_priority;
            } else {
                from_champions.push(BenchChampion {
                    champion_id: cid,
                    is_priority,
                });
            }
        }
    }

    let mut from_ids: Vec<u32> = Vec::new();
    if let Some(arr) = obj.get("benchChampionIds").and_then(Value::as_array) {
        for item in arr {
            let Some(cid) = parse_positive_u32(Some(item)) else {
                continue;
            };
            if !from_ids.contains(&cid) {
                from_ids.push(cid);
            }
        }
    }

    let (bench_champions, bench_champion_ids) = if !from_champions.is_empty() {
        for cid in from_ids {
            if !from_champions.iter().any(|c| c.champion_id == cid) {
                from_champions.push(BenchChampion {
                    champion_id: cid,
                    is_priority: false,
                });
            }
        }
        let ids = from_champions.iter().map(|c| c.champion_id).collect();
        (from_champions, ids)
    } else if !from_ids.is_empty() {
        let champs = from_ids
            .iter()
            .map(|&cid| BenchChampion {
                champion_id: cid,
                is_priority: false,
            })
            .collect();
        (champs, from_ids)
    } else {
        (Vec::new(), Vec::new())
    };

    obj.insert("benchEnabled".to_owned(), json!(bench_enabled));
    obj.insert("benchChampions".to_owned(), json!(bench_champions));
    obj.insert("benchChampionIds".to_owned(), json!(bench_champion_ids));

    session
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_sr_queues_customs_and_practice_tool() {
        assert_eq!(
            classify_game_mode(Some(400), Some("CLASSIC"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(Some(420), Some("CLASSIC"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(Some(440), Some("CLASSIC"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(Some(700), Some("CLASSIC"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(Some(0), Some("CLASSIC"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(Some(-1), Some("CLASSIC"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(None, Some("classic"), None),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(None, Some("PRACTICETOOL"), Some(11)),
            AppGameMode::Sr
        );
        assert_eq!(
            classify_game_mode(Some(999), Some("practicetool"), Some(11)),
            AppGameMode::Sr
        );
    }

    #[test]
    fn classifies_classic_aram_clash_and_custom_aram() {
        assert_eq!(
            classify_game_mode(Some(450), Some("ARAM"), Some(12)),
            AppGameMode::Aram
        );
        assert_eq!(
            classify_game_mode(Some(720), Some("ARAM"), Some(12)),
            AppGameMode::Aram
        );
        assert_eq!(
            classify_game_mode(Some(0), Some("ARAM"), Some(12)),
            AppGameMode::Aram
        );
        assert_eq!(
            classify_game_mode(None, Some("aram"), None),
            AppGameMode::Aram
        );
        // Custom ARAM across alternative maps (e.g. Map 11, Map 30) resolves to ARAM
        assert_eq!(
            classify_game_mode(None, Some("ARAM"), Some(11)),
            AppGameMode::Aram
        );
        assert_eq!(
            classify_game_mode(Some(0), Some("ARAM"), Some(30)),
            AppGameMode::Aram
        );
    }

    #[test]
    fn classifies_unsupported_queues_and_modes_strictly() {
        // ARAM: Mayhem (2400) even when mapId=12 or gameMode="ARAM"
        assert_eq!(
            classify_game_mode(Some(2400), Some("ARAM"), Some(12)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(2400), Some("KIWI"), Some(12)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(None, Some("KIWI"), Some(12)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(1700), Some("CHERRY"), Some(30)),
            AppGameMode::Arena
        );
        // 16-player Arena lobby (1710) and 3v3 Arena (1750)
        assert_eq!(
            classify_game_mode(Some(1710), Some("CHERRY"), Some(30)),
            AppGameMode::Arena
        );
        assert_eq!(
            classify_game_mode(Some(1750), Some("CHERRY"), Some(30)),
            AppGameMode::Arena
        );
        assert_eq!(
            classify_game_mode(Some(1750), None, Some(30)),
            AppGameMode::Arena
        );
        // Future Arena queue ID (e.g. 1760 full-lobby 3v3) with gameMode="CHERRY"
        assert_eq!(
            classify_game_mode(Some(1760), Some("CHERRY"), Some(30)),
            AppGameMode::Arena
        );
        assert_eq!(
            classify_game_mode(Some(1760), Some("cherry"), None),
            AppGameMode::Arena
        );
        // Explicitly blocked non-Arena queues stay Unsupported even if gameMode="CHERRY"
        assert_eq!(
            classify_game_mode(Some(2400), Some("CHERRY"), Some(30)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(900), Some("CHERRY"), Some(30)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(None, Some("CHERRY"), Some(30)),
            AppGameMode::Arena
        );
        assert_eq!(
            classify_game_mode(Some(0), Some("CHERRY"), None),
            AppGameMode::Arena
        );
        assert_eq!(
            classify_game_mode(None, None, Some(30)),
            AppGameMode::Arena
        );
        assert_eq!(
            classify_game_mode(Some(480), Some("SWIFTPLAY"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(480), Some("CLASSIC"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(490), Some("QUICKPLAY"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(830), Some("CLASSIC"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(900), Some("URF"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(Some(2300), Some("BRAWL"), Some(11)),
            AppGameMode::Unsupported
        );
        // Rotating / tutorial modes on Map 11 without queue_id must NOT fall back to Map 11 SR
        assert_eq!(
            classify_game_mode(None, Some("ONEFORALL"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(None, Some("TUTORIAL_MODULE_1"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(None, Some("SWIFTPLAY"), Some(11)),
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(None, Some("CLASSIC"), Some(12)),
            AppGameMode::Unsupported
        );
    }

    #[test]
    fn falls_back_to_map_id_only_when_both_queue_and_game_mode_are_absent() {
        assert_eq!(classify_game_mode(None, None, Some(11)), AppGameMode::Sr);
        assert_eq!(
            classify_game_mode(Some(0), Some("  "), Some(12)),
            AppGameMode::Aram
        );
        assert_eq!(
            classify_game_mode(None, None, Some(30)),
            AppGameMode::Arena
        );
        assert_eq!(classify_game_mode(None, None, None), AppGameMode::Unsupported);
    }

    #[test]
    fn enriches_gameflow_with_mode_meta_and_handles_idle_and_lobby_fallback() {
        let idle = json!({ "phase": "None", "gameData": { "gameId": 0 } });
        let enriched_idle = enrich_gameflow_session(idle, None);
        assert_eq!(enriched_idle["modeMeta"]["resolvedMode"], Value::Null);
        assert_eq!(enriched_idle["phase"], "None");

        let empty_lobby = json!({ "phase": "Lobby", "gameData": { "queue": { "id": -1 } } });
        let enriched_empty_lobby = enrich_gameflow_session(empty_lobby.clone(), None);
        assert_eq!(enriched_empty_lobby["modeMeta"]["resolvedMode"], Value::Null);

        let lobby_payload = json!({
            "gameConfig": {
                "queueId": 450,
                "gameMode": "ARAM",
                "mapId": 12,
                "isCustom": false
            }
        });
        let enriched_with_lobby = enrich_gameflow_session(empty_lobby, Some(&lobby_payload));
        assert_eq!(enriched_with_lobby["modeMeta"]["queueId"], 450);
        assert_eq!(enriched_with_lobby["modeMeta"]["rawGameMode"], "ARAM");
        assert_eq!(enriched_with_lobby["modeMeta"]["mapId"], 12);
        assert_eq!(enriched_with_lobby["modeMeta"]["isCustomGame"], false);
        assert_eq!(enriched_with_lobby["modeMeta"]["resolvedMode"], "aram");

        let custom_lobby_payload = json!({
            "gameConfig": {
                "queueId": -1,
                "gameMode": "ARAM",
                "mapId": 12,
                "isCustom": true
            }
        });
        let custom_lobby = json!({ "phase": "Lobby", "gameData": { "queue": { "id": 0 } } });
        let enriched_custom = enrich_gameflow_session(custom_lobby, Some(&custom_lobby_payload));
        assert_eq!(enriched_custom["modeMeta"]["queueId"], -1);
        assert_eq!(enriched_custom["modeMeta"]["rawGameMode"], "ARAM");
        assert_eq!(enriched_custom["modeMeta"]["mapId"], 12);
        assert_eq!(enriched_custom["modeMeta"]["isCustomGame"], true);
        assert_eq!(enriched_custom["modeMeta"]["resolvedMode"], "aram");

        // Preserves existing gameflow fields untouched
        let active_mayhem = json!({
            "phase": "ChampSelect",
            "gameData": {
                "gameId": 123456,
                "isCustomGame": false,
                "queue": { "id": 2400, "gameMode": "KIWI" }
            },
            "map": { "id": 12 }
        });
        let enriched_mayhem = enrich_gameflow_session(active_mayhem, None);
        assert_eq!(enriched_mayhem["gameData"]["gameId"], 123456);
        assert_eq!(enriched_mayhem["modeMeta"]["queueId"], 2400);
        assert_eq!(enriched_mayhem["modeMeta"]["pickType"], Value::Null);
        assert_eq!(enriched_mayhem["modeMeta"]["resolvedMode"], "unsupported");
    }

    #[test]
    fn resolves_custom_sr_pick_types_and_lobby_fallback_triggers() {
        // Ranked SR queue does NOT trigger lobby fallback once past Lobby
        let ranked_cs = json!({
            "phase": "ChampSelect",
            "gameData": {
                "gameId": 1001,
                "isCustomGame": false,
                "queue": { "id": 420, "gameMode": "CLASSIC" }
            },
            "map": { "id": 11 }
        });
        assert!(!needs_lobby_fallback(&ranked_cs));

        // Custom game in ChampSelect without pickType triggers lobby fallback
        let custom_sr_cs = json!({
            "phase": "ChampSelect",
            "gameData": {
                "gameId": 2002,
                "isCustomGame": true,
                "queue": { "id": -1, "gameMode": "CLASSIC" }
            },
            "map": { "id": 11 }
        });
        assert!(needs_lobby_fallback(&custom_sr_cs));

        for (raw_pick, expected_norm) in [
            ("BLIND_PICK", "BLIND_PICK"),
            ("DRAFT_MODE", "DRAFT_MODE"),
            ("TOURNAMENT_DRAFT", "TOURNAMENT_DRAFT"),
            ("ALL_RANDOM", "ALL_RANDOM"),
            ("AllRandomPickStrategy", "ALL_RANDOM"),
        ] {
            let lobby = json!({
                "gameConfig": {
                    "queueId": -1,
                    "gameMode": "CLASSIC",
                    "mapId": 11,
                    "isCustom": true,
                    "pickType": raw_pick
                }
            });
            let enriched = enrich_gameflow_session(custom_sr_cs.clone(), Some(&lobby));
            assert_eq!(enriched["modeMeta"]["resolvedMode"], "sr");
            assert_eq!(enriched["modeMeta"]["isCustomGame"], true);
            assert_eq!(enriched["modeMeta"]["pickType"], expected_norm);
        }

        // Direct gameflow pickMode normalization (when no lobby payload needed/present)
        let gf_all_random = json!({
            "phase": "ChampSelect",
            "gameData": {
                "gameId": 3003,
                "isCustomGame": true,
                "queue": {
                    "id": 0,
                    "gameMode": "CLASSIC",
                    "gameTypeConfig": { "pickMode": "AllRandomPickStrategy" }
                }
            },
            "map": { "id": 11 }
        });
        assert!(!needs_lobby_fallback(&gf_all_random));
        let enriched_gf = enrich_gameflow_session(gf_all_random, None);
        assert_eq!(enriched_gf["modeMeta"]["resolvedMode"], "sr");
        assert_eq!(enriched_gf["modeMeta"]["pickType"], "ALL_RANDOM");

        // Custom blind from game.pickType
        let gf_blind = json!({
            "phase": "ChampSelect",
            "gameData": {
                "isCustomGame": true,
                "game": { "pickType": "  blind_pick " },
                "queue": { "id": -1, "gameMode": "CLASSIC" }
            },
            "map": { "id": 11 }
        });
        let enriched_blind = enrich_gameflow_session(gf_blind, None);
        assert_eq!(enriched_blind["modeMeta"]["resolvedMode"], "sr");
        assert_eq!(enriched_blind["modeMeta"]["pickType"], "BLIND_PICK");
    }

    #[test]
    fn classifies_modern_custom_queue_ids_and_derives_pick_types() {
        // Explicit Riot SR Custom Queue IDs (3100..=3140) -> "sr" + derived pickType
        for (qid, expected_pick) in [
            (3100, Some("BLIND_PICK")),
            (3110, Some("DRAFT_MODE")),
            (3120, Some("ALL_RANDOM")),
            (3130, Some("TOURNAMENT_DRAFT")),
            (3140, None),
        ] {
            assert_eq!(
                classify_game_mode(Some(qid), Some("CLASSIC"), Some(11)),
                AppGameMode::Sr
            );
            let gf = json!({
                "phase": "ChampSelect",
                "gameData": {
                    "gameId": qid,
                    "isCustomGame": false,
                    "queue": { "id": qid, "gameMode": "" }
                },
                "map": { "id": 11, "gameMode": "CLASSIC" }
            });
            assert!(needs_lobby_fallback(&gf));
            let enriched = enrich_gameflow_session(gf, None);
            assert_eq!(enriched["modeMeta"]["resolvedMode"], "sr");
            assert_eq!(enriched["modeMeta"]["isCustomGame"], true);
            assert_eq!(enriched["modeMeta"]["rawGameMode"], "CLASSIC");
            assert_eq!(enriched["modeMeta"]["mapId"], 11);
            assert_eq!(
                enriched["modeMeta"]["pickType"],
                expected_pick.map(|p| json!(p)).unwrap_or(Value::Null)
            );
        }

        // Explicit Riot ARAM Custom Queue IDs (3200..=3230) -> "aram"
        for (qid, expected_pick) in [
            (3200, "BLIND_PICK"),
            (3210, "DRAFT_MODE"),
            (3220, "ALL_RANDOM"),
            (3230, "TOURNAMENT_DRAFT"),
        ] {
            assert_eq!(
                classify_game_mode(Some(qid), Some("ARAM"), Some(12)),
                AppGameMode::Aram
            );
            let gf = json!({
                "phase": "ChampSelect",
                "gameData": {
                    "queue": { "id": qid, "gameMode": "" }
                },
                "map": { "id": 12, "gameMode": "ARAM" }
            });
            let enriched = enrich_gameflow_session(gf, None);
            assert_eq!(enriched["modeMeta"]["resolvedMode"], "aram");
            assert_eq!(enriched["modeMeta"]["isCustomGame"], true);
            assert_eq!(enriched["modeMeta"]["rawGameMode"], "ARAM");
            assert_eq!(enriched["modeMeta"]["pickType"], expected_pick);
        }

        // Future unknown positive Custom queue ID via queue.category = "Custom"
        let future_custom_aram = json!({
            "phase": "ChampSelect",
            "gameData": {
                "queue": { "id": 3299, "category": "Custom", "gameMode": "" }
            },
            "map": { "id": 30, "gameMode": "ARAM" }
        });
        let enriched_future = enrich_gameflow_session(future_custom_aram, None);
        assert_eq!(enriched_future["modeMeta"]["isCustomGame"], true);
        assert_eq!(enriched_future["modeMeta"]["rawGameMode"], "ARAM");
        assert_eq!(enriched_future["modeMeta"]["mapId"], 30);
        assert_eq!(enriched_future["modeMeta"]["resolvedMode"], "aram");

        // Regression: forbidden rotating queues remain unsupported even if custom flag is set
        for (bad_qid, bad_mode, map_id) in [
            (2400, "ARAM", 12),
            (2400, "KIWI", 12),
            (480, "SWIFTPLAY", 11),
            (900, "URF", 11),
            (2300, "BRAWL", 11),
        ] {
            assert_eq!(
                classify_game_mode(Some(bad_qid), Some(bad_mode), Some(map_id)),
                AppGameMode::Unsupported
            );
            assert_eq!(
                classify_game_mode_with_custom(Some(bad_qid), Some(bad_mode), Some(map_id), true),
                AppGameMode::Unsupported
            );
        }
    }

    #[test]
    fn extracts_arena_trio_strictly_capped_and_rejects_oversized_or_unverified_squads() {
        let local = LocalSummonerIdentity {
            puuid: Some("p-self".to_owned()),
            summoner_id: Some(100),
            display_name: Some("SelfPlayer".to_owned()),
            game_name: Some("SelfPlayer".to_owned()),
            tag_line: Some("EUW".to_owned()),
        };

        // Champ select: ignores theirTeam completely and keeps strictly <= 3 from myTeam
        let cs = json!({
            "gameId": 777,
            "localPlayerCellId": 1,
            "myTeam": [
                { "cellId": 0, "puuid": "p-mate1", "summonerId": 101, "championId": 875 },
                { "cellId": 1, "puuid": "p-self", "summonerId": 100, "championId": 86 },
                { "cellId": 2, "puuid": "p-mate2", "summonerId": 102, "championId": 103 }
            ],
            "theirTeam": [
                { "cellId": 10, "puuid": "p-enemy1", "summonerId": 201, "championId": 51 }
            ]
        });
        let cs_trio = extract_arena_trio_from_champ_select(&cs, Some(&local)).unwrap();
        assert!(cs_trio.verified);
        assert_eq!(cs_trio.source, "champ_select_my_team");
        assert_eq!(cs_trio.players.len(), 3);
        assert_eq!(cs_trio.local_player_champion_id, Some(86));
        assert_eq!(cs_trio.players[0].puuid.as_deref(), Some("p-mate1"));
        assert_eq!(cs_trio.players[1].puuid.as_deref(), Some("p-self"));
        assert_eq!(cs_trio.players[2].puuid.as_deref(), Some("p-mate2"));
        assert!(!cs_trio.players.iter().any(|p| p.puuid.as_deref() == Some("p-enemy1")));

        // Oversized myTeam (>3) -> fail-safe to local player ONLY
        let bad_cs = json!({
            "gameId": 778,
            "localPlayerCellId": 1,
            "myTeam": [
                { "cellId": 0, "puuid": "p-a", "championId": 1 },
                { "cellId": 1, "puuid": "p-self", "championId": 86 },
                { "cellId": 2, "puuid": "p-b", "championId": 2 },
                { "cellId": 3, "puuid": "p-c", "championId": 3 }
            ]
        });
        let bad_trio = extract_arena_trio_from_champ_select(&bad_cs, Some(&local)).unwrap();
        assert!(!bad_trio.verified);
        assert_eq!(bad_trio.players.len(), 1);
        assert_eq!(bad_trio.players[0].puuid.as_deref(), Some("p-self"));

        // Gameflow with 18 players across teamOne/teamTwo: isolates exact subteamId == 4
        let mut team_one = vec![];
        let mut team_two = vec![];
        for i in 0..9 {
            team_one.push(json!({
                "puuid": format!("p-t1-{i}"),
                "summonerId": 1000 + i,
                "championId": 10 + i,
                "subteamId": (i / 3) + 1
            }));
        }
        team_two.push(json!({ "puuid": "p-self", "summonerId": 100, "riotId": "SelfPlayer#EUW", "championId": 86, "subteamId": 4 }));
        team_two.push(json!({ "puuid": "p-mate1", "summonerId": 101, "riotId": "MateOne#EUW", "championId": 875, "subteamId": 4 }));
        team_two.push(json!({ "puuid": "p-mate2", "summonerId": 102, "riotId": "MateTwo#EUW", "championId": 103, "subteamId": 4 }));
        for i in 0..6 {
            team_two.push(json!({
                "puuid": format!("p-other-{i}"),
                "summonerId": 2000 + i,
                "championId": 30 + i,
                "subteamId": (i / 3) + 5
            }));
        }
        let gf = json!({
            "phase": "InProgress",
            "gameData": {
                "gameId": 888,
                "queue": { "id": 1700, "gameMode": "CHERRY" },
                "teamOne": team_one,
                "teamTwo": team_two
            },
            "map": { "id": 30 }
        });
        let enriched = enrich_gameflow_session_with_identity(gf, None, Some(&local));
        assert_eq!(enriched["modeMeta"]["resolvedMode"], "arena");
        assert_eq!(enriched["arenaTrio"]["verified"], true);
        assert_eq!(enriched["arenaTrio"]["subteamId"], 4);
        let players = enriched["arenaTrio"]["players"].as_array().unwrap();
        assert_eq!(players.len(), 3);
        assert_eq!(players[0]["riotId"], "SelfPlayer#EUW");

        // Corrupted subteamId shared by 4 players -> fail-safe local-only
        let bad_gf = json!({
            "phase": "InProgress",
            "gameData": {
                "gameId": 889,
                "queue": { "id": 1700, "gameMode": "CHERRY" },
                "teamOne": [
                    { "puuid": "p-self", "subteamId": 2, "championId": 86 },
                    { "puuid": "p-e1", "subteamId": 2, "championId": 1 },
                    { "puuid": "p-e2", "subteamId": 2, "championId": 2 },
                    { "puuid": "p-e3", "subteamId": 2, "championId": 3 }
                ]
            },
            "map": { "id": 30 }
        });
        let bad_enriched = enrich_gameflow_session_with_identity(bad_gf, None, Some(&local));
        assert_eq!(bad_enriched["arenaTrio"]["verified"], false);
        assert_eq!(bad_enriched["arenaTrio"]["players"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn bridges_champ_select_puuids_into_gameflow_without_subteam_id_in_queue_1750() {
        let local = LocalSummonerIdentity {
            puuid: Some("p-self".to_owned()),
            summoner_id: Some(100),
            display_name: Some("SelfPlayer".to_owned()),
            game_name: Some("SelfPlayer".to_owned()),
            tag_line: Some("EUW".to_owned()),
        };

        // Step 1: Champ Select myTeam has puuid + summonerId + championId, NO riotId/summonerName
        let cs = json!({
            "gameId": 17501,
            "localPlayerCellId": 0,
            "myTeam": [
                { "cellId": 0, "puuid": "p-self", "summonerId": 100, "championId": 86 },
                { "cellId": 1, "puuid": "p-mate1", "summonerId": 101, "championId": 875 },
                { "cellId": 2, "puuid": "p-mate2", "summonerId": 102, "championId": 103 }
            ]
        });
        let cs_trio = extract_arena_trio_from_champ_select(&cs, Some(&local)).unwrap();
        assert!(cs_trio.verified);
        assert!(cs_trio.players.iter().all(|p| p.riot_id.is_none()));

        // Step 2: Queue 1750 Gameflow has 18 players across teamOne/teamTwo, NO subteamId, WITH puuid + riotId
        let mut team_one = Vec::new();
        let mut team_two = Vec::new();
        team_one.push(json!({ "puuid": "p-self", "summonerId": 100, "riotIdGameName": "SelfPlayer", "riotIdTagLine": "EUW", "championId": 86 }));
        team_one.push(json!({ "puuid": "p-mate1", "summonerId": 101, "riotIdGameName": "MateOne", "riotIdTagLine": "EUW", "championId": 875 }));
        for i in 0..7 {
            team_one.push(json!({ "puuid": format!("p-e1-{i}"), "summonerId": 300 + i, "riotIdGameName": format!("EnemyA{i}"), "riotIdTagLine": "EUW", "championId": 10 + i }));
        }
        team_two.push(json!({ "puuid": "p-mate2", "summonerId": 102, "riotIdGameName": "MateTwo", "riotIdTagLine": "EUW", "championId": 103 }));
        for i in 0..8 {
            team_two.push(json!({ "puuid": format!("p-e2-{i}"), "summonerId": 400 + i, "riotIdGameName": format!("EnemyB{i}"), "riotIdTagLine": "EUW", "championId": 30 + i }));
        }

        let gf = json!({
            "phase": "InProgress",
            "gameData": {
                "gameId": 17501,
                "queue": { "id": 1750, "gameMode": "CHERRY" },
                "teamOne": team_one,
                "teamTwo": team_two
            },
            "map": { "id": 30 }
        });

        let enriched = enrich_gameflow_session_with_arena_context(
            gf.clone(),
            None,
            Some(&local),
            Some(&cs_trio),
        );
        assert_eq!(enriched["modeMeta"]["resolvedMode"], "arena");
        assert_eq!(enriched["arenaTrio"]["verified"], true);
        assert_eq!(enriched["arenaTrio"]["source"], "champ_select_gameflow_puuid");
        let players = enriched["arenaTrio"]["players"].as_array().unwrap();
        assert_eq!(players.len(), 3);
        assert_eq!(players[0]["riotId"], "SelfPlayer#EUW");
        assert_eq!(players[1]["riotId"], "MateOne#EUW");
        assert_eq!(players[2]["riotId"], "MateTwo#EUW");

        // Stale trio from a different gameId must NEVER be reused!
        let stale = ArenaTrioMeta { game_id: Some(99999), ..cs_trio };
        let rejected = enrich_gameflow_session_with_arena_context(
            gf,
            None,
            Some(&local),
            Some(&stale),
        );
        assert_eq!(rejected["arenaTrio"]["verified"], false);
        assert_eq!(rejected["arenaTrio"]["players"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn preserves_bravery_teammates_through_champ_select_and_gameflow_reveal() {
        let local = LocalSummonerIdentity {
            puuid: Some("p-self".to_owned()),
            summoner_id: Some(100),
            ..Default::default()
        };
        // Both local player and mate1 locked Bravery (-3) in Arena Champ Select.
        let cs = json!({
            "gameId": 17599,
            "localPlayerCellId": 0,
            "myTeam": [
                { "cellId": 0, "puuid": "p-self", "summonerId": 100, "championId": -3 },
                { "cellId": 1, "puuid": "p-mate1", "summonerId": 101, "championId": -3 },
                { "cellId": 2, "puuid": "p-mate2", "summonerId": 102, "championId": 103 }
            ]
        });
        let cs_trio = extract_arena_trio_from_champ_select(&cs, Some(&local)).unwrap();
        assert!(cs_trio.verified);
        assert_eq!(cs_trio.players.len(), 3);
        assert_eq!(cs_trio.players[0].champion_id, None);
        assert_eq!(cs_trio.players[1].champion_id, None);
        assert_eq!(cs_trio.players[2].champion_id, Some(103));
        assert_eq!(cs_trio.players[1].puuid.as_deref(), Some("p-mate1"));

        // Gameflow reveals the real champions + Riot IDs without subteamId.
        let gf = json!({
            "phase": "InProgress",
            "gameData": {
                "gameId": 17599,
                "queue": { "id": 1750, "gameMode": "CHERRY" },
                "teamOne": [
                    { "puuid": "p-self", "summonerId": 100, "riotIdGameName": "SelfP", "riotIdTagLine": "EUW", "championId": 86 },
                    { "puuid": "p-mate1", "summonerId": 101, "riotIdGameName": "BraveryMate", "riotIdTagLine": "EUW", "championId": 875 },
                    { "puuid": "p-enemy", "summonerId": 999, "riotIdGameName": "NotAlly", "riotIdTagLine": "EUW", "championId": 51 }
                ],
                "teamTwo": [
                    { "puuid": "p-mate2", "summonerId": 102, "riotIdGameName": "AhriMate", "riotIdTagLine": "EUW", "championId": 103 }
                ]
            },
            "map": { "id": 30 }
        });
        let merged = merge_arena_trio_with_gameflow_identities(&cs_trio, &gf).unwrap();
        assert!(merged.verified);
        assert_eq!(merged.players.len(), 3);
        assert_eq!(merged.players[0].champion_id, Some(86));
        assert_eq!(merged.players[1].champion_id, Some(875));
        assert_eq!(merged.players[1].riot_id.as_deref(), Some("BraveryMate#EUW"));
        assert_eq!(merged.players[2].champion_id, Some(103));
    }

    #[test]
    fn extracts_queue_1750_18_player_my_team_cell_block_with_riot_ids() {
        let local = LocalSummonerIdentity {
            puuid: Some("p-15".to_owned()),
            summoner_id: Some(1015),
            ..Default::default()
        };
        let my_team: Vec<Value> = (0..18)
            .map(|cell_id| {
                json!({
                    "cellId": cell_id,
                    "team": 1,
                    "puuid": format!("p-{cell_id}"),
                    "summonerId": 1000 + cell_id,
                    "gameName": if cell_id >= 15 { format!("Squad{cell_id}") } else { format!("Enemy{cell_id}") },
                    "tagLine": "EUW",
                    "championId": if cell_id == 16 { 143 } else { 0 }
                })
            })
            .collect();
        let cs = json!({
            "gameId": 17588,
            "localPlayerCellId": 15,
            "myTeam": my_team,
            "theirTeam": []
        });

        let trio = extract_arena_trio_from_champ_select(&cs, Some(&local)).unwrap();
        assert!(trio.verified);
        assert_eq!(trio.source, "champ_select_cell_group");
        assert_eq!(trio.players.len(), 3);
        assert_eq!(trio.players[0].riot_id.as_deref(), Some("Squad15#EUW"));
        assert_eq!(trio.players[1].riot_id.as_deref(), Some("Squad16#EUW"));
        assert_eq!(trio.players[1].champion_id, Some(143));
        assert_eq!(trio.players[2].riot_id.as_deref(), Some("Squad17#EUW"));
        assert!(trio
            .players
            .iter()
            .all(|p| !p.riot_id.as_deref().unwrap_or("").starts_with("Enemy")));
    }

    #[test]
    fn preserves_ascending_cell_id_order_for_local_player_positions_0_1_and_2() {
        let build_cs = |local_cell: i64, champ_15: i64, champ_16: i64, champ_17: i64| {
            let my_team: Vec<Value> = (0..18)
                .map(|cell_id| {
                    let champ = match cell_id {
                        15 => champ_15,
                        16 => champ_16,
                        17 => champ_17,
                        _ => 0,
                    };
                    json!({
                        "cellId": cell_id,
                        "team": 1,
                        "puuid": format!("p-{cell_id}"),
                        "summonerId": 1000 + cell_id,
                        "gameName": format!("P{cell_id}"),
                        "tagLine": "EUW",
                        "championId": champ
                    })
                })
                .collect();
            json!({
                "gameId": 17590,
                "localPlayerCellId": local_cell,
                "myTeam": my_team,
                "theirTeam": []
            })
        };

        // Position 0 (cell 15)
        let t0 = extract_arena_trio_from_champ_select(&build_cs(15, 875, 86, 103), None).unwrap();
        assert!(t0.verified);
        assert_eq!(t0.local_player_champion_id, Some(875));
        assert_eq!(
            t0.players
                .iter()
                .map(|p| p.riot_id.as_deref().unwrap())
                .collect::<Vec<_>>(),
            vec!["P15#EUW", "P16#EUW", "P17#EUW"]
        );

        // Position 1 (middle, cell 16)
        let t1 = extract_arena_trio_from_champ_select(&build_cs(16, 875, 86, 103), None).unwrap();
        assert!(t1.verified);
        assert_eq!(t1.local_player_champion_id, Some(86));
        assert_eq!(
            t1.players
                .iter()
                .map(|p| p.riot_id.as_deref().unwrap())
                .collect::<Vec<_>>(),
            vec!["P15#EUW", "P16#EUW", "P17#EUW"]
        );

        // Position 2 (bottom, cell 17)
        let t2 = extract_arena_trio_from_champ_select(&build_cs(17, 875, 86, 103), None).unwrap();
        assert!(t2.verified);
        assert_eq!(t2.local_player_champion_id, Some(103));
        assert_eq!(
            t2.players
                .iter()
                .map(|p| p.riot_id.as_deref().unwrap())
                .collect::<Vec<_>>(),
            vec!["P15#EUW", "P16#EUW", "P17#EUW"]
        );

        // Bravery (-3) at index 1 must keep local_player_champion_id = None (never steal teammate 15)
        let t1_bravery =
            extract_arena_trio_from_champ_select(&build_cs(16, 875, -3, 103), None).unwrap();
        assert!(t1_bravery.verified);
        assert_eq!(t1_bravery.local_player_champion_id, None);
        assert_eq!(t1_bravery.players[0].champion_id, Some(875));
        assert_eq!(t1_bravery.players[1].champion_id, None);
        assert_eq!(t1_bravery.players[2].champion_id, Some(103));

        // Bravery (-3) at index 2 must keep local_player_champion_id = None
        let t2_bravery =
            extract_arena_trio_from_champ_select(&build_cs(17, 875, 86, -3), None).unwrap();
        assert!(t2_bravery.verified);
        assert_eq!(t2_bravery.local_player_champion_id, None);
    }

    #[test]
    fn parses_string_and_nested_subteam_id_in_arena_gameflow() {
        let local = LocalSummonerIdentity {
            puuid: Some("p-self".to_owned()),
            ..Default::default()
        };
        let gf = json!({
            "phase": "InProgress",
            "gameData": {
                "gameId": 17502,
                "queue": { "id": 1750, "gameMode": "CHERRY" },
                "teamOne": [
                    { "puuid": "p-self", "subteamId": "5", "championId": 86 },
                    { "puuid": "p-m1", "subteam": { "id": 5 }, "championId": 875 },
                    { "puuid": "p-m2", "playerSubteamId": "5", "championId": 103 },
                    { "puuid": "p-enemy", "subteamId": "6", "championId": 51 }
                ]
            },
            "map": { "id": 30 }
        });
        let enriched = enrich_gameflow_session_with_identity(gf, None, Some(&local));
        assert_eq!(enriched["arenaTrio"]["verified"], true);
        assert_eq!(enriched["arenaTrio"]["subteamId"], 5);
        assert_eq!(enriched["arenaTrio"]["players"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn extracts_arena_eog_placement_locally() {
        let eog = json!({
            "gameId": 555,
            "localPlayer": {
                "puuid": "p-self",
                "subteamPlacement": 2
            }
        });
        let enriched = enrich_eog_stats_block(eog, None);
        assert_eq!(enriched["arenaPlacement"], 2);

        let invalid_place = json!({
            "gameId": 556,
            "localPlayer": { "subteamPlacement": 9 }
        });
        assert_eq!(extract_arena_eog_placement(&invalid_place, None), None);
    }

    #[test]
    fn normalizes_bench_champions_and_bench_champion_ids_defensively() {
        // Only benchChampions provided (plus invalid championId <= 0)
        let only_objects = json!({
            "gameId": 99,
            "benchEnabled": true,
            "benchChampions": [
                { "championId": 103, "isPriority": true },
                { "championId": 0, "isPriority": false },
                { "championId": -1, "isPriority": false },
                { "championId": 222, "isPriority": false }
            ]
        });
        let norm1 = normalize_champ_select_session(only_objects);
        assert_eq!(norm1["gameId"], 99);
        assert_eq!(norm1["benchEnabled"], true);
        assert_eq!(
            norm1["benchChampions"],
            json!([
                { "championId": 103, "isPriority": true },
                { "championId": 222, "isPriority": false }
            ])
        );
        assert_eq!(norm1["benchChampionIds"], json!([103, 222]));

        // Only benchChampionIds provided
        let only_ids = json!({
            "benchEnabled": true,
            "benchChampionIds": [51, 0, -5, 51, 99]
        });
        let norm2 = normalize_champ_select_session(only_ids);
        assert_eq!(
            norm2["benchChampions"],
            json!([
                { "championId": 51, "isPriority": false },
                { "championId": 99, "isPriority": false }
            ])
        );
        assert_eq!(norm2["benchChampionIds"], json!([51, 99]));

        // Both benchChampions and benchChampionIds provided (with duplicate / invalid <= 0 entries)
        let both_present = json!({
            "benchEnabled": true,
            "benchChampions": [
                { "championId": 103, "isPriority": false },
                { "championId": 103, "isPriority": true },
                { "championId": -2, "isPriority": false }
            ],
            "benchChampionIds": [103, 0, 222, -3]
        });
        let norm_both = normalize_champ_select_session(both_present);
        assert_eq!(
            norm_both["benchChampions"],
            json!([
                { "championId": 103, "isPriority": true },
                { "championId": 222, "isPriority": false }
            ])
        );
        assert_eq!(norm_both["benchChampionIds"], json!([103, 222]));

        // SR / disabled bench
        let disabled = json!({
            "benchEnabled": false
        });
        let norm3 = normalize_champ_select_session(disabled);
        assert_eq!(norm3["benchEnabled"], false);
        assert_eq!(norm3["benchChampions"], json!([]));
        assert_eq!(norm3["benchChampionIds"], json!([]));
    }
}
