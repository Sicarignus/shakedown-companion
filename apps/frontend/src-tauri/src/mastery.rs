use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::{fetch_lcu_response, fetch_lcu_response_with_query, AppState};

fn value_to_clamped_u64(val: &Value) -> u64 {
    if let Some(u) = val.as_u64() {
        return u;
    }
    if let Some(i) = val.as_i64() {
        return if i > 0 { i as u64 } else { 0 };
    }
    if let Some(f) = val.as_f64() {
        if f.is_finite() && f > 0.0 {
            return if f >= u64::MAX as f64 {
                u64::MAX
            } else {
                f.trunc() as u64
            };
        }
    }
    0
}

fn deserialize_clamped_u32<'de, D>(deserializer: D) -> Result<u32, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Value::deserialize(deserializer)?;
    let clamped = value_to_clamped_u64(&val);
    Ok(clamped.min(u32::MAX as u64) as u32)
}

fn deserialize_clamped_u64<'de, D>(deserializer: D) -> Result<u64, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Value::deserialize(deserializer)?;
    Ok(value_to_clamped_u64(&val))
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ChampionMasteryEntry {
    #[serde(deserialize_with = "deserialize_clamped_u32")]
    pub champion_id: u32,
    #[serde(deserialize_with = "deserialize_clamped_u32")]
    pub champion_points: u32,
    #[serde(deserialize_with = "deserialize_clamped_u32")]
    pub champion_level: u32,
    #[serde(deserialize_with = "deserialize_clamped_u64")]
    pub last_play_time: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MasteryAccountSnapshot {
    pub puuid: String,
    pub game_name: String,
    pub tag_line: String,
    pub synced_at_ms: u64,
    pub champions: Vec<ChampionMasteryEntry>,
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn non_empty_str(val: &Value, key: &str) -> Option<String> {
    val.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn is_lcu_unavailable_error(err: &str) -> bool {
    err.starts_with("Could not get lcu data:")
        || err.starts_with("Could not get response:")
        || err.starts_with("LCU lookup task failed:")
        || err == "Unauthorized"
}

pub(crate) fn map_lcu_error(err: String) -> String {
    if is_lcu_unavailable_error(&err) {
        "League Client not connected".to_owned()
    } else {
        err
    }
}

pub(crate) fn build_lcu_url_with_query(
    base_url: &str,
    query: &[(&str, &str)],
) -> Result<String, String> {
    let mut url = reqwest::Url::parse(base_url)
        .map_err(|e| format!("Invalid LCU request URL: {e}"))?;
    {
        let mut pairs = url.query_pairs_mut();
        for (key, value) in query {
            pairs.append_pair(key, value);
        }
    }
    // Encode spaces as %20 (RFC 3986) rather than '+' for maximum LCU compatibility;
    // literal '+' in Riot IDs is already encoded as '%2B' by query_pairs_mut().
    let encoded_query = url.query().map(|q| q.replace('+', "%20"));
    url.set_query(encoded_query.as_deref());
    Ok(url.to_string())
}

pub(crate) fn validate_puuid(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Invalid account PUUID".to_owned());
    }
    if trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.contains('%')
        || trimmed
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Invalid account PUUID".to_owned());
    }
    Ok(trimmed.to_owned())
}

pub(crate) fn parse_mastery_entries(val: &Value) -> Vec<ChampionMasteryEntry> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };

    arr.iter()
        .filter(|item| item.is_object())
        .filter_map(|item| serde_json::from_value::<ChampionMasteryEntry>(item.clone()).ok())
        .filter(|entry| entry.champion_id > 0)
        .collect()
}

fn extract_riot_id_fields(val: &Value) -> (Option<String>, Option<String>) {
    let game_name = non_empty_str(val, "gameName")
        .or_else(|| non_empty_str(val, "riotIdGameName"))
        .or_else(|| non_empty_str(val, "displayName"))
        .or_else(|| non_empty_str(val, "internalName"));
    let tag_line =
        non_empty_str(val, "tagLine").or_else(|| non_empty_str(val, "riotIdTagLine"));
    (game_name, tag_line)
}

#[tauri::command]
pub(crate) async fn lookup_mastery_account(
    state: tauri::State<'_, AppState>,
    game_name: String,
    tag_line: String,
) -> Result<MasteryAccountSnapshot, String> {
    let trimmed_game_name = game_name.trim();
    let trimmed_tag_line = tag_line.trim();
    if trimmed_game_name.is_empty() || trimmed_tag_line.is_empty() {
        return Err("Invalid format — use Name#TAG".to_owned());
    }

    let summoner_val = fetch_lcu_response_with_query(
        state.inner(),
        "lol-summoner/v1/alias/lookup",
        &[
            ("gameName", trimmed_game_name),
            ("tagLine", trimmed_tag_line),
        ],
    )
    .await
    .map_err(map_lcu_error)?;

    if summoner_val.is_null() {
        return Err("Account not found on current server — check Name#TAG".to_owned());
    }

    let Some(raw_puuid) = non_empty_str(&summoner_val, "puuid") else {
        return Err("Account not found on current server — check Name#TAG".to_owned());
    };
    let puuid = validate_puuid(&raw_puuid)?;

    let (resolved_game_name, resolved_tag_line) = extract_riot_id_fields(&summoner_val);
    let mastery_val = fetch_lcu_response(
        state.inner(),
        &format!("lol-champion-mastery/v1/{puuid}/champion-mastery"),
    )
    .await
    .map_err(map_lcu_error)?;

    if mastery_val.is_null() {
        return Err("Mastery data unavailable on current server".to_owned());
    }

    Ok(MasteryAccountSnapshot {
        puuid,
        game_name: resolved_game_name.unwrap_or_else(|| trimmed_game_name.to_owned()),
        tag_line: resolved_tag_line.unwrap_or_else(|| trimmed_tag_line.to_owned()),
        synced_at_ms: now_epoch_ms(),
        champions: parse_mastery_entries(&mastery_val),
    })
}

#[tauri::command]
pub(crate) async fn fetch_current_summoner_mastery(
    state: tauri::State<'_, AppState>,
) -> Result<MasteryAccountSnapshot, String> {
    let summoner_val = fetch_lcu_response(state.inner(), "lol-summoner/v1/current-summoner")
        .await
        .map_err(map_lcu_error)?;

    if summoner_val.is_null() {
        return Err("League Client not connected".to_owned());
    }

    let Some(raw_puuid) = non_empty_str(&summoner_val, "puuid") else {
        return Err("Current summoner unavailable — check League Client login".to_owned());
    };
    let puuid = validate_puuid(&raw_puuid)?;

    let (resolved_game_name, resolved_tag_line) = extract_riot_id_fields(&summoner_val);
    let mastery_val = fetch_lcu_response(
        state.inner(),
        &format!("lol-champion-mastery/v1/{puuid}/champion-mastery"),
    )
    .await
    .map_err(map_lcu_error)?;

    if mastery_val.is_null() {
        return Err("Mastery data unavailable on current server".to_owned());
    }

    Ok(MasteryAccountSnapshot {
        puuid,
        game_name: resolved_game_name.unwrap_or_default(),
        tag_line: resolved_tag_line.unwrap_or_default(),
        synced_at_ms: now_epoch_ms(),
        champions: parse_mastery_entries(&mastery_val),
    })
}

#[tauri::command]
pub(crate) async fn fetch_mastery_by_puuid(
    state: tauri::State<'_, AppState>,
    puuid: String,
) -> Result<MasteryAccountSnapshot, String> {
    let safe_puuid = validate_puuid(&puuid)?;

    let mastery_val = fetch_lcu_response(
        state.inner(),
        &format!("lol-champion-mastery/v1/{safe_puuid}/champion-mastery"),
    )
    .await
    .map_err(map_lcu_error)?;

    if mastery_val.is_null() {
        return Err("Mastery data unavailable on current server".to_owned());
    }

    let (mut resolved_game_name, mut resolved_tag_line) = (None, None);
    if let Ok(summoner_val) = fetch_lcu_response(
        state.inner(),
        &format!("lol-summoner/v2/summoners/puuid/{safe_puuid}"),
    )
    .await
    {
        if !summoner_val.is_null() {
            let (gn, tl) = extract_riot_id_fields(&summoner_val);
            resolved_game_name = gn;
            resolved_tag_line = tl;
        }
    }

    Ok(MasteryAccountSnapshot {
        puuid: safe_puuid,
        game_name: resolved_game_name.unwrap_or_default(),
        tag_line: resolved_tag_line.unwrap_or_default(),
        synced_at_ms: now_epoch_ms(),
        champions: parse_mastery_entries(&mastery_val),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn parses_mastery_entries_defensively() {
        let payload = json!([
            {
                "championId": 64,
                "championPoints": 250123,
                "championLevel": 18,
                "lastPlayTime": 1735500000000u64
            },
            {
                "championId": 0,
                "championPoints": 9999,
                "championLevel": 5,
                "lastPlayTime": 1735500000000u64
            },
            {
                "championId": -12,
                "championPoints": 5000,
                "championLevel": 3,
                "lastPlayTime": 1000
            },
            {
                "championId": 103
            },
            {
                "championId": 32,
                "championPoints": -500,
                "championLevel": -2,
                "lastPlayTime": -100
            },
            {
                "championId": 157,
                "championPoints": null,
                "championLevel": 4,
                "lastPlayTime": null
            },
            "malformed-entry",
            null
        ]);

        let parsed = parse_mastery_entries(&payload);
        assert_eq!(
            parsed,
            vec![
                ChampionMasteryEntry {
                    champion_id: 64,
                    champion_points: 250123,
                    champion_level: 18,
                    last_play_time: 1735500000000,
                },
                ChampionMasteryEntry {
                    champion_id: 103,
                    champion_points: 0,
                    champion_level: 0,
                    last_play_time: 0,
                },
                ChampionMasteryEntry {
                    champion_id: 32,
                    champion_points: 0,
                    champion_level: 0,
                    last_play_time: 0,
                },
                ChampionMasteryEntry {
                    champion_id: 157,
                    champion_points: 0,
                    champion_level: 4,
                    last_play_time: 0,
                },
            ]
        );
    }

    #[test]
    fn handles_empty_and_non_array_mastery_payloads() {
        assert!(parse_mastery_entries(&json!([])).is_empty());
        assert!(parse_mastery_entries(&Value::Null).is_empty());
        assert!(parse_mastery_entries(&json!({ "errorCode": "NOT_FOUND" })).is_empty());
    }

    #[test]
    fn validates_puuid_path_segments() {
        assert_eq!(
            validate_puuid("  abc-123_def-456  ").unwrap(),
            "abc-123_def-456"
        );
        assert!(validate_puuid("").is_err());
        assert!(validate_puuid("   ").is_err());
        assert!(validate_puuid("abc/def").is_err());
        assert!(validate_puuid("abc\\def").is_err());
        assert!(validate_puuid("../summoner").is_err());
        assert!(validate_puuid("abc..def").is_err());
        assert!(validate_puuid("abc def").is_err());
        assert!(validate_puuid("abc\tdef").is_err());
        assert!(validate_puuid("abc?foo=bar").is_err());
        assert!(validate_puuid("abc#frag").is_err());
        assert!(validate_puuid("abc%2fdef").is_err());
    }

    #[test]
    fn extracts_riot_id_with_display_name_fallback() {
        let with_riot_id = json!({
            "gameName": " Faker ",
            "tagLine": " KR1 ",
            "displayName": "LegacyName"
        });
        assert_eq!(
            extract_riot_id_fields(&with_riot_id),
            (Some("Faker".to_owned()), Some("KR1".to_owned()))
        );

        let legacy_only = json!({
            "gameName": "",
            "displayName": "OldSummoner",
            "internalName": "oldsummoner"
        });
        assert_eq!(
            extract_riot_id_fields(&legacy_only),
            (Some("OldSummoner".to_owned()), None)
        );
    }

    #[test]
    fn encodes_lcu_query_params_safely() {
        let url = build_lcu_url_with_query(
            "https://127.0.0.1:12345/lol-summoner/v1/alias/lookup",
            &[("gameName", "Hide on bush+1"), ("tagLine", "KR&1#")],
        )
        .unwrap();
        assert_eq!(
            url,
            "https://127.0.0.1:12345/lol-summoner/v1/alias/lookup?gameName=Hide%20on%20bush%2B1&tagLine=KR%261%23"
        );
    }
}
