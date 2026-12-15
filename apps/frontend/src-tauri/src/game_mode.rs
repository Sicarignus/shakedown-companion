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
    pub resolved_mode: Option<AppGameMode>,
}

/// Normalized ARAM champion-select bench entry.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BenchChampion {
    pub champion_id: u32,
    pub is_priority: bool,
}

/// Classifies a LoL queue, raw game mode, and map ID into `sr`, `aram`, or `unsupported`
/// using strict allowlist rules so rotating modes on Map 11/12 never fall back to SR/ARAM.
pub fn classify_game_mode(
    queue_id: Option<i64>,
    game_mode: Option<&str>,
    map_id: Option<u32>,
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
        return match qid {
            400 | 420 | 440 | 700 => AppGameMode::Sr,
            450 | 720 => AppGameMode::Aram,
            _ => AppGameMode::Unsupported,
        };
    }

    // 3. No positive queue_id (custom games, tournament draft, Live Client API): check explicit gameMode
    if let Some(mode) = normalized_mode.as_deref() {
        return match mode {
            "ARAM" => {
                if matches!(map_id, None | Some(12)) {
                    AppGameMode::Aram
                } else {
                    AppGameMode::Unsupported
                }
            }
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

pub(crate) fn extract_gameflow_mode_inputs(
    gameflow: &Value,
) -> (Option<&str>, Option<i64>, Option<String>, Option<u32>, bool) {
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
        .or_else(|| non_empty_string(map.and_then(|m| m.get("gameMode"))));
    let map_id = parse_positive_u32(map.and_then(|m| m.get("id")))
        .or_else(|| parse_positive_u32(queue.and_then(|q| q.get("mapId"))));
    let is_custom_game = game_data
        .and_then(|gd| gd.get("isCustomGame"))
        .and_then(Value::as_bool)
        .unwrap_or(false);

    (phase, queue_id, raw_game_mode, map_id, is_custom_game)
}

pub(crate) fn needs_lobby_fallback(gameflow: &Value) -> bool {
    let (phase, queue_id, raw_game_mode, map_id, _) = extract_gameflow_mode_inputs(gameflow);
    phase == Some("Lobby")
        && queue_id.map_or(true, |q| q <= 0)
        && raw_game_mode.is_none()
        && map_id.is_none()
}

/// Preserves the raw LCU gameflow payload and attaches `modeMeta` (with optional lobby fallback).
pub fn enrich_gameflow_session(mut gameflow: Value, lobby: Option<&Value>) -> Value {
    let Some(obj) = gameflow.as_object_mut() else {
        return gameflow;
    };

    let (phase_opt, mut queue_id, mut raw_game_mode, mut map_id, mut is_custom_game) = {
        let view = Value::Object(obj.clone());
        let (p, q, m, map, c) = extract_gameflow_mode_inputs(&view);
        (p.map(str::to_owned), q, m, map, c)
    };

    if needs_lobby_fallback(&Value::Object(obj.clone())) {
        if let Some(game_config) = lobby.and_then(|l| l.get("gameConfig")) {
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
                    .unwrap_or(false);
            }
        }
    }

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
        _ => Some(classify_game_mode(
            queue_id,
            raw_game_mode.as_deref(),
            map_id,
        )),
    };

    let mode_meta = LcuModeMeta {
        queue_id,
        raw_game_mode,
        map_id,
        is_custom_game,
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
            classify_game_mode(None, Some("ARAM"), Some(11)),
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
        assert_eq!(enriched_mayhem["modeMeta"]["resolvedMode"], "unsupported");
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
