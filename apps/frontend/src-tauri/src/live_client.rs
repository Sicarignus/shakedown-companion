use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::async_runtime::Mutex;
use tauri::{AppHandle, Emitter, Manager};

use crate::riot_api::{
    self, fetch_spectator_runes_for_match, key_config_version, SpectatorPlayerRunes,
};

const LIVE_CLIENT_URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";
const ACTIVE_POLL_INTERVAL: Duration = Duration::from_millis(1500);
const IDLE_POLL_INTERVAL: Duration = Duration::from_millis(3000);
pub(crate) const LIVE_GAME_UPDATE_EVENT: &str = "live-game-update";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LiveGamePhase {
    NotInGame,
    Loading,
    InGame,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LivePlayerData {
    pub riot_id: String,
    pub champion_name: String,
    pub raw_champion_name: String,
    pub team: String,
    pub position: String,
    pub level: u32,
    pub item_ids: Vec<i64>,
    pub kills: u32,
    pub assists: u32,
    pub creep_score: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LiveGameEvent {
    pub event_name: String,
    pub event_time: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub killer_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub victim_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assisters: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dragon_type: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LiveGameSnapshot {
    pub phase: LiveGamePhase,
    pub game_time: f64,
    pub active_player_team: Option<String>,
    pub active_player_riot_id: Option<String>,
    pub players: Vec<LivePlayerData>,
    pub events: Vec<LiveGameEvent>,
    pub spectator_runes: Option<Vec<SpectatorPlayerRunes>>,
}

impl LiveGameSnapshot {
    pub(crate) fn not_in_game() -> Self {
        Self {
            phase: LiveGamePhase::NotInGame,
            game_time: 0.0,
            active_player_team: None,
            active_player_riot_id: None,
            players: Vec::new(),
            events: Vec::new(),
            spectator_runes: None,
        }
    }
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawAllGameData {
    #[serde(rename = "activePlayer")]
    active_player: Option<RawActivePlayer>,
    #[serde(rename = "allPlayers")]
    all_players: Vec<RawLivePlayer>,
    events: Option<RawEventsWrapper>,
    #[serde(rename = "gameData")]
    game_data: Option<RawGameData>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawActivePlayer {
    #[serde(rename = "riotId")]
    riot_id: Option<String>,
    #[serde(rename = "riotIdGameName")]
    riot_id_game_name: Option<String>,
    #[serde(rename = "riotIdTagLine")]
    riot_id_tag_line: Option<String>,
    #[serde(rename = "summonerName")]
    summoner_name: Option<String>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawLivePlayer {
    #[serde(rename = "riotId")]
    riot_id: Option<String>,
    #[serde(rename = "riotIdGameName")]
    riot_id_game_name: Option<String>,
    #[serde(rename = "riotIdTagLine")]
    riot_id_tag_line: Option<String>,
    #[serde(rename = "summonerName")]
    summoner_name: Option<String>,
    #[serde(rename = "championName")]
    champion_name: String,
    #[serde(rename = "rawChampionName")]
    raw_champion_name: String,
    team: String,
    position: String,
    level: u32,
    items: Vec<RawLiveItem>,
    scores: Option<RawLiveScores>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawLiveItem {
    #[serde(rename = "itemID")]
    item_id: i64,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawLiveScores {
    kills: u32,
    assists: u32,
    #[serde(rename = "creepScore")]
    creep_score: u32,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawEventsWrapper {
    #[serde(rename = "Events")]
    events: Vec<RawLiveEvent>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawLiveEvent {
    #[serde(rename = "EventName")]
    event_name: String,
    #[serde(rename = "EventTime")]
    event_time: f64,
    #[serde(rename = "KillerName")]
    killer_name: Option<String>,
    #[serde(rename = "VictimName")]
    victim_name: Option<String>,
    #[serde(rename = "Assisters")]
    assisters: Option<Vec<String>>,
    #[serde(rename = "DragonType")]
    dragon_type: Option<String>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawGameData {
    #[serde(rename = "gameTime")]
    game_time: f64,
}

struct LiveGameInner {
    snapshot: LiveGameSnapshot,
    spectator_runes: Option<Vec<SpectatorPlayerRunes>>,
    attempted_key_version: Option<u64>,
}

pub(crate) struct LiveGameState {
    client: Client,
    match_generation: AtomicU64,
    inner: Mutex<LiveGameInner>,
}

impl LiveGameState {
    pub(crate) fn new() -> Self {
        // Live Client Data API on 127.0.0.1:2999 uses Riot's local self-signed cert.
        // danger_accept_invalid_certs(true) MUST stay restricted to this local endpoint only.
        let client = Client::builder()
            .danger_accept_invalid_certs(true)
            .connect_timeout(Duration::from_millis(800))
            .timeout(Duration::from_millis(1500))
            .build()
            .expect("Could not build local Live Client HTTP client");

        Self {
            client,
            match_generation: AtomicU64::new(0),
            inner: Mutex::new(LiveGameInner {
                snapshot: LiveGameSnapshot::not_in_game(),
                spectator_runes: None,
                attempted_key_version: None,
            }),
        }
    }
}

fn non_empty(opt: &Option<String>) -> Option<&str> {
    opt.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

fn resolve_riot_id_string(
    riot_id: &Option<String>,
    game_name: &Option<String>,
    tag_line: &Option<String>,
    summoner_name: &Option<String>,
) -> Option<String> {
    if let Some(full) = non_empty(riot_id) {
        return Some(full.to_owned());
    }
    if let (Some(name), Some(tag)) = (non_empty(game_name), non_empty(tag_line)) {
        return Some(format!("{name}#{tag}"));
    }
    non_empty(game_name)
        .or_else(|| non_empty(summoner_name))
        .map(str::to_owned)
}

fn split_riot_id_parts(
    riot_id: &Option<String>,
    game_name: &Option<String>,
    tag_line: &Option<String>,
) -> Option<(String, String)> {
    if let (Some(name), Some(tag)) = (non_empty(game_name), non_empty(tag_line)) {
        return Some((name.to_owned(), tag.to_owned()));
    }
    if let Some(full) = non_empty(riot_id) {
        if let Some((name, tag)) = full.split_once('#') {
            let clean_name = name.trim();
            let clean_tag = tag.trim();
            if !clean_name.is_empty() && !clean_tag.is_empty() {
                return Some((clean_name.to_owned(), clean_tag.to_owned()));
            }
        }
    }
    None
}

fn normalize_team(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "ORDER" | "BLUE" => "ORDER".to_owned(),
        "CHAOS" | "RED" => "CHAOS".to_owned(),
        other => other.to_owned(),
    }
}

fn strip_tag(riot_id_or_name: &str) -> &str {
    riot_id_or_name
        .split_once('#')
        .map(|(head, _)| head)
        .unwrap_or(riot_id_or_name)
        .trim()
}

pub(crate) fn parse_all_game_data(
    raw_json: &str,
) -> Result<(LiveGameSnapshot, Option<(String, String)>), serde_json::Error> {
    let raw: RawAllGameData = serde_json::from_str(raw_json)?;

    let active_player_riot_id = raw.active_player.as_ref().and_then(|ap| {
        resolve_riot_id_string(
            &ap.riot_id,
            &ap.riot_id_game_name,
            &ap.riot_id_tag_line,
            &ap.summoner_name,
        )
    });

    let mut active_riot_id_parts = raw.active_player.as_ref().and_then(|ap| {
        split_riot_id_parts(&ap.riot_id, &ap.riot_id_game_name, &ap.riot_id_tag_line)
    });

    let mut active_player_team: Option<String> = None;
    let active_key_lower = active_player_riot_id
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase());
    let active_name_lower = raw
        .active_player
        .as_ref()
        .and_then(|ap| non_empty(&ap.riot_id_game_name).or_else(|| non_empty(&ap.summoner_name)))
        .map(str::to_ascii_lowercase)
        .or_else(|| {
            active_player_riot_id
                .as_deref()
                .map(|s| strip_tag(s).to_ascii_lowercase())
        });

    let mut players = Vec::with_capacity(raw.all_players.len());
    for player in raw.all_players {
        let player_riot_id = resolve_riot_id_string(
            &player.riot_id,
            &player.riot_id_game_name,
            &player.riot_id_tag_line,
            &player.summoner_name,
        )
        .unwrap_or_default();

        let team = normalize_team(&player.team);
        let is_active = if let Some(ref target_full) = active_key_lower {
            if !player_riot_id.is_empty() && player_riot_id.trim().to_ascii_lowercase() == *target_full
            {
                true
            } else if let Some(ref target_name) = active_name_lower {
                let candidate_name = non_empty(&player.riot_id_game_name)
                    .or_else(|| non_empty(&player.summoner_name))
                    .unwrap_or_else(|| strip_tag(&player_riot_id));
                !candidate_name.is_empty() && candidate_name.to_ascii_lowercase() == *target_name
            } else {
                false
            }
        } else {
            false
        };

        if is_active {
            if active_player_team.is_none() && (team == "ORDER" || team == "CHAOS") {
                active_player_team = Some(team.clone());
            }
            if active_riot_id_parts.is_none() {
                active_riot_id_parts = split_riot_id_parts(
                    &player.riot_id,
                    &player.riot_id_game_name,
                    &player.riot_id_tag_line,
                );
            }
        }

        let item_ids = player
            .items
            .into_iter()
            .filter_map(|item| (item.item_id > 0).then_some(item.item_id))
            .collect();

        let scores = player.scores.unwrap_or_default();

        players.push(LivePlayerData {
            riot_id: player_riot_id,
            champion_name: player.champion_name,
            raw_champion_name: player.raw_champion_name,
            team,
            position: player.position.trim().to_owned(),
            level: player.level.max(1),
            item_ids,
            kills: scores.kills,
            assists: scores.assists,
            creep_score: scores.creep_score,
        });
    }

    let events: Vec<LiveGameEvent> = raw
        .events
        .map(|w| {
            w.events
                .into_iter()
                .filter(|ev| !ev.event_name.trim().is_empty())
                .map(|ev| LiveGameEvent {
                    event_name: ev.event_name,
                    event_time: ev.event_time,
                    killer_name: ev.killer_name.filter(|s| !s.trim().is_empty()),
                    victim_name: ev.victim_name.filter(|s| !s.trim().is_empty()),
                    assisters: ev.assisters.filter(|a| !a.is_empty()),
                    dragon_type: ev.dragon_type.filter(|s| !s.trim().is_empty()),
                })
                .collect()
        })
        .unwrap_or_default();

    let game_time = raw.game_data.map(|gd| gd.game_time).unwrap_or(0.0);
    let has_game_start = events.iter().any(|ev| ev.event_name == "GameStart");
    let phase = if game_time > 0.0 || has_game_start {
        LiveGamePhase::InGame
    } else {
        LiveGamePhase::Loading
    };

    let snapshot = LiveGameSnapshot {
        phase,
        game_time,
        active_player_team,
        active_player_riot_id,
        players,
        events,
        spectator_runes: None,
    };

    Ok((snapshot, active_riot_id_parts))
}

async fn sleep_nonblocking(duration: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(duration);
    })
    .await;
}

fn is_generation_active(app: &AppHandle, expected_generation: u64) -> bool {
    let live_state = app.state::<LiveGameState>();
    live_state.match_generation.load(Ordering::SeqCst) == expected_generation
}

async fn poll_once_raw(client: &Client) -> Option<(LiveGameSnapshot, Option<(String, String)>)> {
    let response = client.get(LIVE_CLIENT_URL).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = response.text().await.ok()?;
    parse_all_game_data(&body).ok()
}

pub(crate) fn spawn_live_game_poller(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        riot_api::init_riot_api_state(&app).await;

        loop {
            let live_state = app.state::<LiveGameState>();
            let poll_result = poll_once_raw(&live_state.client).await;

            match poll_result {
                None => {
                    let should_emit = {
                        let mut inner = live_state.inner.lock().await;
                        let was_active = inner.snapshot.phase != LiveGamePhase::NotInGame;
                        if was_active {
                            live_state.match_generation.fetch_add(1, Ordering::SeqCst);
                            inner.spectator_runes = None;
                            inner.attempted_key_version = None;
                            inner.snapshot = LiveGameSnapshot::not_in_game();
                        }
                        was_active
                    };

                    if should_emit {
                        let snapshot = LiveGameSnapshot::not_in_game();
                        let _ = app.emit(LIVE_GAME_UPDATE_EVENT, &snapshot);
                    }

                    sleep_nonblocking(IDLE_POLL_INTERVAL).await;
                }
                Some((mut parsed_snapshot, riot_id_parts)) => {
                    let (has_key, key_version) = key_config_version(&app).await;
                    let current_generation = live_state.match_generation.load(Ordering::SeqCst);

                    let should_spawn_rune_fetch = {
                        let mut inner = live_state.inner.lock().await;
                        parsed_snapshot.spectator_runes = inner.spectator_runes.clone();
                        inner.snapshot = parsed_snapshot.clone();

                        let can_trigger = has_key
                            && inner.spectator_runes.is_none()
                            && inner.attempted_key_version != Some(key_version)
                            && riot_id_parts.is_some();

                        if can_trigger {
                            inner.attempted_key_version = Some(key_version);
                        }
                        can_trigger
                    };

                    let _ = app.emit(LIVE_GAME_UPDATE_EVENT, &parsed_snapshot);

                    if should_spawn_rune_fetch {
                        if let Some((game_name, tag_line)) = riot_id_parts {
                            let app_for_task = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let runes = fetch_spectator_runes_for_match(
                                    &app_for_task,
                                    &game_name,
                                    &tag_line,
                                    current_generation,
                                    is_generation_active,
                                )
                                .await;

                                if let Some(runes) = runes {
                                    let state = app_for_task.state::<LiveGameState>();
                                    if state.match_generation.load(Ordering::SeqCst)
                                        == current_generation
                                    {
                                        let updated_snapshot = {
                                            let mut inner = state.inner.lock().await;
                                            inner.spectator_runes = Some(runes.clone());
                                            inner.snapshot.spectator_runes = Some(runes);
                                            inner.snapshot.clone()
                                        };
                                        let _ = app_for_task
                                            .emit(LIVE_GAME_UPDATE_EVENT, &updated_snapshot);
                                    }
                                }
                            });
                        }
                    }

                    sleep_nonblocking(ACTIVE_POLL_INTERVAL).await;
                }
            }
        }
    });
}

#[tauri::command]
pub(crate) async fn get_live_game_snapshot(
    state: tauri::State<'_, LiveGameState>,
) -> Result<LiveGameSnapshot, String> {
    let inner = state.inner.lock().await;
    Ok(inner.snapshot.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_live_json(game_time: f64, include_game_start: bool) -> String {
        let events_json = if include_game_start {
            r#"[
                { "EventName": "GameStart", "EventTime": 0.01 },
                { "EventName": "ChampionKill", "EventTime": 245.5, "KillerName": "AllyMid", "VictimName": "EnemyMid", "Assisters": ["AllyJungle"] },
                { "EventName": "DragonKill", "EventTime": 410.2, "KillerName": "EnemyJungle", "DragonType": "Hextech" }
            ]"#
        } else {
            "[]"
        };

        format!(
            r#"{{
                "activePlayer": {{
                    "riotId": "MyAccount#EUW",
                    "riotIdGameName": "MyAccount",
                    "riotIdTagLine": "EUW"
                }},
                "allPlayers": [
                    {{
                        "riotId": "MyAccount#EUW",
                        "championName": "Jinx",
                        "rawChampionName": "game_character_displayname_Jinx",
                        "team": "ORDER",
                        "position": "BOTTOM",
                        "level": 9,
                        "items": [{{ "itemID": 3006 }}],
                        "scores": {{ "kills": 2, "assists": 1, "creepScore": 80 }}
                    }},
                    {{
                        "riotId": "EnemySup#EUW",
                        "championName": "Blitzcrank",
                        "rawChampionName": "game_character_displayname_Blitzcrank",
                        "team": "CHAOS",
                        "position": "UTILITY",
                        "level": 8,
                        "items": [{{ "itemID": 3158 }}, {{ "itemID": 0 }}],
                        "scores": {{ "kills": 0, "assists": 4, "creepScore": 15 }}
                    }}
                ],
                "events": {{
                    "Events": {events_json}
                }},
                "gameData": {{
                    "gameTime": {game_time}
                }}
            }}"#
        )
    }

    #[test]
    fn parses_loading_phase_when_game_time_is_zero_without_game_start() {
        let json = sample_live_json(0.0, false);
        let (snapshot, parts) = parse_all_game_data(&json).unwrap();
        assert_eq!(snapshot.phase, LiveGamePhase::Loading);
        assert_eq!(snapshot.game_time, 0.0);
        assert_eq!(snapshot.active_player_team.as_deref(), Some("ORDER"));
        assert_eq!(snapshot.active_player_riot_id.as_deref(), Some("MyAccount#EUW"));
        assert_eq!(parts, Some(("MyAccount".to_owned(), "EUW".to_owned())));
        assert_eq!(snapshot.players.len(), 2);
        assert_eq!(snapshot.players[1].item_ids, vec![3158]);
    }

    #[test]
    fn parses_in_game_phase_and_events_including_hextech_dragon_and_kills() {
        let json = sample_live_json(415.25, true);
        let (snapshot, _) = parse_all_game_data(&json).unwrap();
        assert_eq!(snapshot.phase, LiveGamePhase::InGame);
        assert!((snapshot.game_time - 415.25).abs() < 1e-6);
        assert_eq!(snapshot.events.len(), 3);
        assert_eq!(snapshot.events[1].event_name, "ChampionKill");
        assert_eq!(snapshot.events[1].killer_name.as_deref(), Some("AllyMid"));
        assert_eq!(
            snapshot.events[1].assisters.as_deref(),
            Some(&["AllyJungle".to_owned()][..])
        );
        assert_eq!(snapshot.events[2].dragon_type.as_deref(), Some("Hextech"));
    }

    #[test]
    fn treats_game_start_event_even_with_zero_time_as_in_game() {
        let json = sample_live_json(0.0, true);
        let (snapshot, _) = parse_all_game_data(&json).unwrap();
        assert_eq!(snapshot.phase, LiveGamePhase::InGame);
    }

    #[test]
    fn serializes_snapshot_with_expected_camel_case_and_snake_case_contract() {
        let snapshot = LiveGameSnapshot::not_in_game();
        let serialized = serde_json::to_string(&snapshot).unwrap();
        assert!(serialized.contains("\"phase\":\"not_in_game\""));
        assert!(serialized.contains("\"activePlayerTeam\":null"));
        assert!(serialized.contains("\"spectatorRunes\":null"));
    }
}
