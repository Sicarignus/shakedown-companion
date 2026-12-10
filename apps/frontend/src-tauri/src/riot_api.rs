use std::collections::HashMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use tauri::async_runtime::Mutex;
use tauri::{AppHandle, Manager};

use crate::{fetch_lcu_response, AppState};

const DEFAULT_PLATFORM: &str = "euw1";
const CONFIG_FILENAME: &str = "riot-api-config.json";
const MAX_SPECTATOR_ATTEMPTS: usize = 3; // 1 initial attempt + up to 2 delayed retries
const SPECTATOR_RETRY_DELAY: Duration = Duration::from_secs(5);

#[derive(Clone)]
struct RedactedSecret(String);

impl fmt::Debug for RedactedSecret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KeyHealthStatus {
    NotSet,
    Ok,
    InvalidKey,
    RateLimited,
    Error,
}

impl KeyHealthStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::NotSet => "not_set",
            Self::Ok => "ok",
            Self::InvalidKey => "invalid_key",
            Self::RateLimited => "rate_limited",
            Self::Error => "error",
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RiotApiKeyStatus {
    pub has_key: bool,
    pub status: String,
    pub platform: String,
    pub is_custom_platform: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TestRiotApiKeyResult {
    pub ok: bool,
    pub status: String,
    pub platform: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub http_status: Option<u16>,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpectatorPlayerRunes {
    pub champion_id: i64,
    pub team_id: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub riot_id: Option<String>,
    pub perk_ids: Vec<i64>,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PersistedRiotConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    platform: Option<String>,
}

struct RiotApiInner {
    api_key: Option<RedactedSecret>,
    key_version: u64,
    status: KeyHealthStatus,
    custom_platform: Option<String>,
    detected_lcu_platform: Option<String>,
    puuid_cache: HashMap<String, String>,
    config_path: Option<PathBuf>,
}

impl RiotApiInner {
    fn effective_platform(&self) -> String {
        self.custom_platform
            .as_deref()
            .or(self.detected_lcu_platform.as_deref())
            .unwrap_or(DEFAULT_PLATFORM)
            .to_owned()
    }

    fn status_snapshot(&self) -> RiotApiKeyStatus {
        RiotApiKeyStatus {
            has_key: self.api_key.is_some(),
            status: self.status.as_str().to_owned(),
            platform: self.effective_platform(),
            is_custom_platform: self.custom_platform.is_some(),
        }
    }
}

pub(crate) struct RiotApiState {
    client: Client,
    inner: Mutex<RiotApiInner>,
}

impl RiotApiState {
    pub(crate) fn new() -> Self {
        // Public Riot API client MUST use standard TLS certificate verification.
        let client = Client::builder()
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(8))
            .build()
            .expect("Could not build Riot public API HTTP client");

        Self {
            client,
            inner: Mutex::new(RiotApiInner {
                api_key: None,
                key_version: 0,
                status: KeyHealthStatus::NotSet,
                custom_platform: None,
                detected_lcu_platform: None,
                puuid_cache: HashMap::new(),
                config_path: None,
            }),
        }
    }
}

#[derive(Deserialize, Debug)]
struct AccountV1Response {
    puuid: String,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct SpectatorActiveGameResponse {
    #[serde(default)]
    participants: Vec<SpectatorParticipant>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct SpectatorParticipant {
    champion_id: i64,
    team_id: i64,
    #[serde(default)]
    riot_id: Option<String>,
    #[serde(default)]
    summoner_name: Option<String>,
    #[serde(default)]
    perks: Option<SpectatorPerks>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct SpectatorPerks {
    #[serde(default)]
    perk_ids: Vec<i64>,
}

pub(crate) fn normalize_platform(input: &str) -> Option<&'static str> {
    match input.trim().to_ascii_lowercase().as_str() {
        "euw" | "euw1" => Some("euw1"),
        "eun" | "eune" | "eun1" => Some("eun1"),
        "na" | "na1" => Some("na1"),
        "kr" | "kr1" => Some("kr"),
        "jp" | "jp1" => Some("jp1"),
        "br" | "br1" => Some("br1"),
        "lan" | "la1" => Some("la1"),
        "las" | "la2" => Some("la2"),
        "oc" | "oce" | "oc1" => Some("oc1"),
        "tr" | "tr1" => Some("tr1"),
        "ru" | "ru1" => Some("ru"),
        "me" | "me1" => Some("me1"),
        "ph" | "ph2" => Some("ph2"),
        "sg" | "sg2" | "sea" => Some("sg2"),
        "th" | "th2" => Some("th2"),
        "tw" | "tw2" => Some("tw2"),
        "vn" | "vn2" => Some("vn2"),
        _ => None,
    }
}

pub(crate) fn platform_to_regional_routing(platform: &str) -> &'static str {
    match normalize_platform(platform).unwrap_or(DEFAULT_PLATFORM) {
        "na1" | "br1" | "la1" | "la2" => "americas",
        "euw1" | "eun1" | "tr1" | "ru" | "me1" => "europe",
        "kr" | "jp1" | "oc1" | "ph2" | "sg2" | "th2" | "tw2" | "vn2" => "asia",
        _ => "europe",
    }
}

pub(crate) fn encode_uri_component(input: &str) -> String {
    let mut encoded = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let is_unreserved = byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            encoded.push(*byte as char);
        } else {
            encoded.push('%');
            let hex = b"0123456789ABCDEF";
            encoded.push(hex[(byte >> 4) as usize] as char);
            encoded.push(hex[(byte & 0x0F) as usize] as char);
        }
    }
    encoded
}

fn load_config_from_path(path: &Path) -> Option<PersistedRiotConfig> {
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn save_config_to_path(path: &Path, config: &PersistedRiotConfig) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(config) {
        let _ = std::fs::write(path, json);
    }
}

pub(crate) async fn init_riot_api_state(app: &AppHandle) {
    let Ok(dir) = app.path().app_config_dir() else {
        return;
    };
    let config_path = dir.join(CONFIG_FILENAME);
    let loaded = load_config_from_path(&config_path);

    let riot_state = app.state::<RiotApiState>();
    let mut inner = riot_state.inner.lock().await;
    inner.config_path = Some(config_path);

    if let Some(cfg) = loaded {
        if let Some(raw_key) = cfg.api_key {
            let trimmed = raw_key.trim().to_owned();
            if !trimmed.is_empty() {
                inner.api_key = Some(RedactedSecret(trimmed));
                inner.status = KeyHealthStatus::Ok;
            }
        }
        if let Some(raw_platform) = cfg.platform {
            if let Some(normalized) = normalize_platform(&raw_platform) {
                inner.custom_platform = Some(normalized.to_owned());
            }
        }
    }
}

pub(crate) async fn key_config_version(app: &AppHandle) -> (bool, u64) {
    let riot_state = app.state::<RiotApiState>();
    let inner = riot_state.inner.lock().await;
    (inner.api_key.is_some(), inner.key_version)
}

async fn detect_lcu_platform(app: &AppHandle) -> Option<String> {
    let lcu_state = app.state::<AppState>();

    if let Ok(val) = fetch_lcu_response(lcu_state.inner(), "lol-chat/v1/me").await {
        if let Some(platform_id) = val.get("platformId").and_then(|v| v.as_str()) {
            if let Some(normalized) = normalize_platform(platform_id) {
                return Some(normalized.to_owned());
            }
        }
    }

    if let Ok(val) = fetch_lcu_response(lcu_state.inner(), "riotclient/region-locale").await {
        if let Some(region) = val.get("region").and_then(|v| v.as_str()) {
            if let Some(normalized) = normalize_platform(region) {
                return Some(normalized.to_owned());
            }
        }
        if let Some(web_region) = val.get("webRegion").and_then(|v| v.as_str()) {
            if let Some(normalized) = normalize_platform(web_region) {
                return Some(normalized.to_owned());
            }
        }
    }

    None
}

async fn sleep_nonblocking(duration: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(duration);
    })
    .await;
}

fn extract_spectator_participants(
    payload: SpectatorActiveGameResponse,
) -> Vec<SpectatorPlayerRunes> {
    payload
        .participants
        .into_iter()
        .map(|participant| {
            let riot_id = participant
                .riot_id
                .filter(|s| !s.trim().is_empty())
                .or_else(|| participant.summoner_name.filter(|s| !s.trim().is_empty()));
            let perk_ids = participant
                .perks
                .map(|perks| perks.perk_ids)
                .unwrap_or_default();

            SpectatorPlayerRunes {
                champion_id: participant.champion_id,
                team_id: participant.team_id,
                riot_id,
                perk_ids,
            }
        })
        .collect()
}

pub(crate) async fn fetch_spectator_runes_for_match(
    app: &AppHandle,
    game_name: &str,
    tag_line: &str,
    match_generation: u64,
    is_generation_active: impl Fn(&AppHandle, u64) -> bool,
) -> Option<Vec<SpectatorPlayerRunes>> {
    let clean_game_name = game_name.trim();
    let clean_tag_line = tag_line.trim();
    if clean_game_name.is_empty() || clean_tag_line.is_empty() {
        return None;
    }

    let riot_state = app.state::<RiotApiState>();
    let (api_key, key_version, custom_platform) = {
        let inner = riot_state.inner.lock().await;
        let key = inner.api_key.as_ref()?.0.clone();
        (key, inner.key_version, inner.custom_platform.clone())
    };

    let platform = if let Some(custom) = custom_platform {
        custom
    } else if let Some(lcu_platform) = detect_lcu_platform(app).await {
        let mut inner = riot_state.inner.lock().await;
        inner.detected_lcu_platform = Some(lcu_platform.clone());
        lcu_platform
    } else {
        let inner = riot_state.inner.lock().await;
        inner.effective_platform()
    };

    let regional = platform_to_regional_routing(&platform);
    let cache_key = format!(
        "{regional}|{}#{}",
        clean_game_name.to_ascii_lowercase(),
        clean_tag_line.to_ascii_lowercase()
    );

    let cached_puuid = {
        let inner = riot_state.inner.lock().await;
        inner.puuid_cache.get(&cache_key).cloned()
    };

    let puuid = if let Some(puuid) = cached_puuid {
        puuid
    } else {
        let account_url = format!(
            "https://{regional}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/{}/{}",
            encode_uri_component(clean_game_name),
            encode_uri_component(clean_tag_line)
        );

        let response = match riot_state
            .client
            .get(&account_url)
            .header("X-Riot-Token", &api_key)
            .send()
            .await
        {
            Ok(res) => res,
            Err(_) => {
                let mut inner = riot_state.inner.lock().await;
                if inner.key_version == key_version {
                    inner.status = KeyHealthStatus::Error;
                }
                return None;
            }
        };

        let status = response.status();
        if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = KeyHealthStatus::InvalidKey;
            }
            return None;
        }
        if status == StatusCode::TOO_MANY_REQUESTS {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = KeyHealthStatus::RateLimited;
            }
            return None;
        }
        if !status.is_success() {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version && status != StatusCode::NOT_FOUND {
                inner.status = KeyHealthStatus::Error;
            }
            return None;
        }

        let account: AccountV1Response = match response.json().await {
            Ok(parsed) => parsed,
            Err(_) => return None,
        };

        let mut inner = riot_state.inner.lock().await;
        if inner.key_version == key_version {
            inner.puuid_cache.insert(cache_key, account.puuid.clone());
        }
        account.puuid
    };

    let spectator_url = format!(
        "https://{platform}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/{}",
        encode_uri_component(&puuid)
    );

    for attempt in 0..MAX_SPECTATOR_ATTEMPTS {
        if !is_generation_active(app, match_generation) {
            return None;
        }

        let response = match riot_state
            .client
            .get(&spectator_url)
            .header("X-Riot-Token", &api_key)
            .send()
            .await
        {
            Ok(res) => res,
            Err(_) => {
                let mut inner = riot_state.inner.lock().await;
                if inner.key_version == key_version {
                    inner.status = KeyHealthStatus::Error;
                }
                return None;
            }
        };

        let status = response.status();
        if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = KeyHealthStatus::InvalidKey;
            }
            return None;
        }
        if status == StatusCode::TOO_MANY_REQUESTS {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = KeyHealthStatus::RateLimited;
            }
            return None;
        }
        if status == StatusCode::NOT_FOUND {
            if attempt + 1 < MAX_SPECTATOR_ATTEMPTS {
                sleep_nonblocking(SPECTATOR_RETRY_DELAY).await;
                continue;
            }
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version && inner.api_key.is_some() {
                inner.status = KeyHealthStatus::Ok;
            }
            return None;
        }
        if !status.is_success() {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = KeyHealthStatus::Error;
            }
            return None;
        }

        let payload: SpectatorActiveGameResponse = match response.json().await {
            Ok(parsed) => parsed,
            Err(_) => return None,
        };

        {
            let mut inner = riot_state.inner.lock().await;
            if inner.key_version == key_version && inner.api_key.is_some() {
                inner.status = KeyHealthStatus::Ok;
            }
        }

        return Some(extract_spectator_participants(payload));
    }

    None
}

#[tauri::command]
pub(crate) async fn set_riot_api_key(
    state: tauri::State<'_, RiotApiState>,
    key: Option<String>,
) -> Result<RiotApiKeyStatus, String> {
    let trimmed = key
        .map(|k| k.trim().to_owned())
        .filter(|k| !k.is_empty());

    let (snapshot, config_path, persisted) = {
        let mut inner = state.inner.lock().await;
        inner.key_version = inner.key_version.saturating_add(1);
        inner.puuid_cache.clear();
        inner.api_key = trimmed.clone().map(RedactedSecret);
        inner.status = if inner.api_key.is_some() {
            KeyHealthStatus::Ok
        } else {
            KeyHealthStatus::NotSet
        };

        let persisted = PersistedRiotConfig {
            api_key: trimmed,
            platform: inner.custom_platform.clone(),
        };
        (inner.status_snapshot(), inner.config_path.clone(), persisted)
    };

    if let Some(path) = config_path {
        tauri::async_runtime::spawn_blocking(move || save_config_to_path(&path, &persisted))
            .await
            .map_err(|e| format!("Failed saving Riot API configuration: {e}"))?;
    }

    Ok(snapshot)
}

#[tauri::command]
pub(crate) async fn get_riot_api_key_status(
    state: tauri::State<'_, RiotApiState>,
) -> Result<RiotApiKeyStatus, String> {
    let inner = state.inner.lock().await;
    Ok(inner.status_snapshot())
}

#[tauri::command]
pub(crate) async fn set_riot_platform(
    state: tauri::State<'_, RiotApiState>,
    platform: String,
) -> Result<RiotApiKeyStatus, String> {
    let trimmed = platform.trim();
    let new_custom = if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto") {
        None
    } else {
        let normalized = normalize_platform(trimmed)
            .ok_or_else(|| format!("Unsupported Riot platform identifier: {trimmed}"))?;
        Some(normalized.to_owned())
    };

    let (snapshot, config_path, persisted) = {
        let mut inner = state.inner.lock().await;
        inner.key_version = inner.key_version.saturating_add(1);
        inner.custom_platform = new_custom;
        let persisted = PersistedRiotConfig {
            api_key: inner.api_key.as_ref().map(|s| s.0.clone()),
            platform: inner.custom_platform.clone(),
        };
        (inner.status_snapshot(), inner.config_path.clone(), persisted)
    };

    if let Some(path) = config_path {
        tauri::async_runtime::spawn_blocking(move || save_config_to_path(&path, &persisted))
            .await
            .map_err(|e| format!("Failed saving Riot platform configuration: {e}"))?;
    }

    Ok(snapshot)
}

fn map_test_key_http_result(
    status_code: u16,
    platform: String,
) -> (KeyHealthStatus, TestRiotApiKeyResult) {
    match status_code {
        200 => (
            KeyHealthStatus::Ok,
            TestRiotApiKeyResult {
                ok: true,
                status: "ok".to_owned(),
                platform,
                http_status: Some(200),
                message: "Key valid".to_owned(),
            },
        ),
        401 | 403 => (
            KeyHealthStatus::InvalidKey,
            TestRiotApiKeyResult {
                ok: false,
                status: "invalid_key".to_owned(),
                platform,
                http_status: Some(status_code),
                message: "Invalid or expired API key".to_owned(),
            },
        ),
        429 => (
            KeyHealthStatus::RateLimited,
            TestRiotApiKeyResult {
                ok: false,
                status: "rate_limited".to_owned(),
                platform,
                http_status: Some(429),
                message: "Rate limited by Riot API".to_owned(),
            },
        ),
        other => (
            KeyHealthStatus::Error,
            TestRiotApiKeyResult {
                ok: false,
                status: "error".to_owned(),
                platform,
                http_status: Some(other),
                message: "Connection or API error".to_owned(),
            },
        ),
    }
}

#[tauri::command]
pub(crate) async fn test_riot_api_key(
    app: AppHandle,
    state: tauri::State<'_, RiotApiState>,
) -> Result<TestRiotApiKeyResult, String> {
    let (maybe_key, key_version, custom_platform) = {
        let inner = state.inner.lock().await;
        (
            inner.api_key.as_ref().map(|s| s.0.clone()),
            inner.key_version,
            inner.custom_platform.clone(),
        )
    };

    let platform = if let Some(custom) = custom_platform {
        custom
    } else if let Some(lcu_platform) = detect_lcu_platform(&app).await {
        let mut inner = state.inner.lock().await;
        inner.detected_lcu_platform = Some(lcu_platform.clone());
        lcu_platform
    } else {
        let inner = state.inner.lock().await;
        inner.effective_platform()
    };

    let Some(api_key) = maybe_key else {
        return Ok(TestRiotApiKeyResult {
            ok: false,
            status: "not_set".to_owned(),
            platform,
            http_status: None,
            message: "No API key saved.".to_owned(),
        });
    };

    let test_url = format!(
        "https://{platform}.api.riotgames.com/lol/platform/v3/champion-rotations"
    );

    let response = state
        .client
        .get(&test_url)
        .header("X-Riot-Token", &api_key)
        .timeout(Duration::from_secs(6))
        .send()
        .await;

    match response {
        Ok(res) => {
            let (health, result) =
                map_test_key_http_result(res.status().as_u16(), platform);
            let mut inner = state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = health;
            }
            Ok(result)
        }
        Err(_) => {
            let mut inner = state.inner.lock().await;
            if inner.key_version == key_version {
                inner.status = KeyHealthStatus::Error;
            }
            Ok(TestRiotApiKeyResult {
                ok: false,
                status: "error".to_owned(),
                platform,
                http_status: None,
                message: "Connection or API error".to_owned(),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_platforms_to_expected_regional_routing() {
        assert_eq!(platform_to_regional_routing("euw1"), "europe");
        assert_eq!(platform_to_regional_routing("EUW"), "europe");
        assert_eq!(platform_to_regional_routing("eun1"), "europe");
        assert_eq!(platform_to_regional_routing("tr1"), "europe");
        assert_eq!(platform_to_regional_routing("ru"), "europe");
        assert_eq!(platform_to_regional_routing("me1"), "europe");

        assert_eq!(platform_to_regional_routing("na1"), "americas");
        assert_eq!(platform_to_regional_routing("BR1"), "americas");
        assert_eq!(platform_to_regional_routing("la1"), "americas");
        assert_eq!(platform_to_regional_routing("la2"), "americas");

        assert_eq!(platform_to_regional_routing("kr"), "asia");
        assert_eq!(platform_to_regional_routing("jp1"), "asia");
        assert_eq!(platform_to_regional_routing("oc1"), "asia");
        assert_eq!(platform_to_regional_routing("sg2"), "asia");
    }

    #[test]
    fn normalizes_lcu_regions_and_aliases() {
        assert_eq!(normalize_platform("EUW"), Some("euw1"));
        assert_eq!(normalize_platform("EUNE"), Some("eun1"));
        assert_eq!(normalize_platform("NA"), Some("na1"));
        assert_eq!(normalize_platform("OCE"), Some("oc1"));
        assert_eq!(normalize_platform("LAN"), Some("la1"));
        assert_eq!(normalize_platform("LAS"), Some("la2"));
        assert_eq!(normalize_platform("SEA"), Some("sg2"));
        assert_eq!(normalize_platform("unknown_host"), None);
    }

    #[test]
    fn percent_encodes_riot_id_segments() {
        assert_eq!(encode_uri_component("Hide on bush"), "Hide%20on%20bush");
        assert_eq!(encode_uri_component("EUW1"), "EUW1");
        assert_eq!(encode_uri_component("A+B/C?"), "A%2BB%2FC%3F");
    }

    #[test]
    fn deserializes_account_and_spectator_v5_payloads() {
        let account_json = r#"{"puuid":"abc-123-puuid","gameName":"TestPlayer","tagLine":"EUW"}"#;
        let account: AccountV1Response = serde_json::from_str(account_json).unwrap();
        assert_eq!(account.puuid, "abc-123-puuid");

        let spectator_json = r#"{
            "gameId": 999111222,
            "participants": [
                {
                    "championId": 53,
                    "teamId": 200,
                    "riotId": "EnemySupport#EUW",
                    "perks": {
                        "perkIds": [8465, 8463, 8473, 8451, 8345, 8347, 5007, 5001, 5011],
                        "perkStyle": 8400,
                        "perkSubStyle": 8300
                    }
                },
                {
                    "championId": 56,
                    "teamId": 200,
                    "summonerName": "FallbackName",
                    "perks": null
                }
            ]
        }"#;
        let parsed: SpectatorActiveGameResponse = serde_json::from_str(spectator_json).unwrap();
        let runes = extract_spectator_participants(parsed);
        assert_eq!(runes.len(), 2);
        assert_eq!(runes[0].champion_id, 53);
        assert_eq!(runes[0].team_id, 200);
        assert_eq!(runes[0].riot_id.as_deref(), Some("EnemySupport#EUW"));
        assert_eq!(runes[0].perk_ids[6], 5007);
        assert_eq!(runes[1].riot_id.as_deref(), Some("FallbackName"));
        assert!(runes[1].perk_ids.is_empty());
    }

    #[test]
    fn redacted_secret_never_exposes_key_in_debug_or_status() {
        let secret = RedactedSecret("RGAPI-secret-12345".to_owned());
        let debug_str = format!("{secret:?}");
        assert!(!debug_str.contains("RGAPI"));
        assert_eq!(debug_str, "[REDACTED]");

        let inner = RiotApiInner {
            api_key: Some(secret),
            key_version: 1,
            status: KeyHealthStatus::Ok,
            custom_platform: Some("euw1".to_owned()),
            detected_lcu_platform: None,
            puuid_cache: HashMap::new(),
            config_path: None,
        };
        let status_json = serde_json::to_string(&inner.status_snapshot()).unwrap();
        assert!(!status_json.contains("RGAPI"));
        assert!(status_json.contains("\"hasKey\":true"));
        assert!(status_json.contains("\"platform\":\"euw1\""));
    }

    #[test]
    fn config_round_trip_in_temp_dir() {
        let path = std::env::temp_dir().join("draftgap_test_riot_config.json");
        let cfg = PersistedRiotConfig {
            api_key: Some("RGAPI-temp-test".to_owned()),
            platform: Some("na1".to_owned()),
        };
        save_config_to_path(&path, &cfg);
        let loaded = load_config_from_path(&path).unwrap();
        assert_eq!(loaded.api_key.as_deref(), Some("RGAPI-temp-test"));
        assert_eq!(loaded.platform.as_deref(), Some("na1"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn maps_test_riot_api_key_http_statuses_cleanly() {
        let (h200, r200) = map_test_key_http_result(200, "euw1".to_owned());
        assert_eq!(h200, KeyHealthStatus::Ok);
        assert!(r200.ok);
        assert_eq!(r200.status, "ok");
        assert_eq!(r200.http_status, Some(200));
        assert_eq!(r200.message, "Key valid");

        for code in [401u16, 403u16] {
            let (h, r) = map_test_key_http_result(code, "na1".to_owned());
            assert_eq!(h, KeyHealthStatus::InvalidKey);
            assert!(!r.ok);
            assert_eq!(r.status, "invalid_key");
            assert_eq!(r.http_status, Some(code));
            assert_eq!(r.message, "Invalid or expired API key");
        }

        let (h429, r429) = map_test_key_http_result(429, "kr".to_owned());
        assert_eq!(h429, KeyHealthStatus::RateLimited);
        assert!(!r429.ok);
        assert_eq!(r429.status, "rate_limited");
        assert_eq!(r429.http_status, Some(429));

        let (h503, r503) = map_test_key_http_result(503, "euw1".to_owned());
        assert_eq!(h503, KeyHealthStatus::Error);
        assert!(!r503.ok);
        assert_eq!(r503.status, "error");
        assert_eq!(r503.http_status, Some(503));
        assert_eq!(r503.message, "Connection or API error");
    }
}
