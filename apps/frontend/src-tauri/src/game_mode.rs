use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// High-level game mode category exposed to the frontend.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppGameMode {
    Sr,
    Aram,
    Unsupported,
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
        480 | 490 | 830..=899 | 900 | 1020 | 1090..=1220 | 1300 | 1400 | 1700 | 1900 | 2300 | 2400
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

/// Classifies a LoL queue, raw game mode, map ID, and custom-lobby flag into `sr`, `aram`, or
/// `unsupported` using strict allowlist rules so rotating modes never fall back to SR/ARAM.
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
        if is_explicit_non_custom_unsupported_queue(qid) || !is_custom_game {
            return AppGameMode::Unsupported;
        }
        // Unknown positive queue IDs in confirmed custom sessions fall through to strict game_mode check
    }

    // 3. No positive queue_id (or confirmed custom queue): check explicit gameMode
    if let Some(mode) = normalized_mode.as_deref() {
        return match mode {
            // Custom ARAM supports all maps once non-custom rotating queues (e.g. 2400 Mayhem) are excluded above
            "ARAM" => AppGameMode::Aram,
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

/// Preserves the raw LCU gameflow payload and attaches `modeMeta` (with optional lobby fallback).
pub fn enrich_gameflow_session(mut gameflow: Value, lobby: Option<&Value>) -> Value {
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

    let mode_meta = LcuModeMeta {
        queue_id,
        raw_game_mode,
        map_id,
        is_custom_game,
        pick_type,
        resolved_mode,
    };

    obj.insert("modeMeta".to_owned(), json!(mode_meta));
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
            AppGameMode::Unsupported
        );
        assert_eq!(
            classify_game_mode(None, Some("CHERRY"), Some(30)),
            AppGameMode::Unsupported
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
            AppGameMode::Unsupported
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
            (1700, "CHERRY", 30),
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
