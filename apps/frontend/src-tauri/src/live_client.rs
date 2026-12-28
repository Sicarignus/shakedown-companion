use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::async_runtime::Mutex;
use tauri::{AppHandle, Emitter, Manager};

use crate::game_mode::{classify_game_mode, AppGameMode, ArenaTrioMeta};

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

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LiveRunes {
    pub keystone_id: Option<u32>,
    pub primary_style_id: Option<u32>,
    pub sub_style_id: Option<u32>,
    pub general_rune_ids: Vec<u32>,
    pub stat_shard_ids: Vec<u32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LivePlayerRunes {
    pub keystone_id: Option<u32>,
    pub primary_style_id: Option<u32>,
    pub sub_style_id: Option<u32>,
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
    pub summoner_spell_ids: Option<Vec<u32>>,
    pub runes: Option<LivePlayerRunes>,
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
    pub game_mode: Option<String>,
    pub map_number: Option<u32>,
    pub detected_mode: Option<AppGameMode>,
    pub active_player_team: Option<String>,
    pub active_player_riot_id: Option<String>,
    pub active_player_runes: Option<LiveRunes>,
    pub players: Vec<LivePlayerData>,
    pub events: Vec<LiveGameEvent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arena_verified_ally_riot_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arena_trio_verified: Option<bool>,
}

impl LiveGameSnapshot {
    pub(crate) fn not_in_game() -> Self {
        Self {
            phase: LiveGamePhase::NotInGame,
            game_time: 0.0,
            game_mode: None,
            map_number: None,
            detected_mode: None,
            active_player_team: None,
            active_player_riot_id: None,
            active_player_runes: None,
            players: Vec::new(),
            events: Vec::new(),
            arena_verified_ally_riot_ids: None,
            arena_trio_verified: None,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub(crate) struct ArenaLiveContext {
    pub last_lcu_mode: Option<AppGameMode>,
    pub verified_trio: Option<ArenaTrioMeta>,
    pub pending_champ_select_trio: Option<ArenaTrioMeta>,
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
struct RawRuneId {
    id: Option<u32>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawFullRunes {
    keystone: Option<RawRuneId>,
    #[serde(rename = "primaryRuneTree")]
    primary_rune_tree: Option<RawRuneId>,
    #[serde(rename = "secondaryRuneTree")]
    secondary_rune_tree: Option<RawRuneId>,
    #[serde(rename = "generalRunes")]
    general_runes: Vec<RawRuneId>,
    #[serde(rename = "statRunes")]
    stat_runes: Vec<RawRuneId>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawPlayerRunes {
    keystone: Option<RawRuneId>,
    #[serde(rename = "primaryRuneTree")]
    primary_rune_tree: Option<RawRuneId>,
    #[serde(rename = "secondaryRuneTree")]
    secondary_rune_tree: Option<RawRuneId>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawSummonerSpell {
    #[serde(rename = "displayName")]
    display_name: Option<String>,
    #[serde(rename = "rawDisplayName")]
    raw_display_name: Option<String>,
}

#[derive(Deserialize, Debug, Default)]
#[serde(default)]
struct RawSummonerSpells {
    #[serde(rename = "summonerSpellOne")]
    summoner_spell_one: Option<RawSummonerSpell>,
    #[serde(rename = "summonerSpellTwo")]
    summoner_spell_two: Option<RawSummonerSpell>,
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
    #[serde(rename = "fullRunes")]
    full_runes: Option<RawFullRunes>,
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
    #[serde(rename = "summonerSpells")]
    summoner_spells: Option<RawSummonerSpells>,
    runes: Option<RawPlayerRunes>,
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
    #[serde(rename = "gameMode")]
    game_mode: Option<String>,
    #[serde(rename = "mapNumber")]
    map_number: Option<u32>,
}

struct LiveGameInner {
    snapshot: LiveGameSnapshot,
    arena_context: ArenaLiveContext,
}

pub(crate) struct LiveGameState {
    client: Client,
    inner: Mutex<LiveGameInner>,
}

fn count_trio_riot_ids(trio: &ArenaTrioMeta) -> usize {
    trio.players
        .iter()
        .filter(|p| p.riot_id.as_deref().is_some_and(|r| !r.trim().is_empty()))
        .count()
}

fn preserve_known_member_identities(prev: &ArenaTrioMeta, next: &mut ArenaTrioMeta) {
    let same_game = match (prev.game_id, next.game_id) {
        (Some(a), Some(b)) => a == b,
        _ => true,
    };
    if !same_game {
        return;
    }
    for member in &mut next.players {
        let matched = prev.players.iter().find(|old| {
            if let (Some(a), Some(b)) = (&old.puuid, &member.puuid) {
                if !a.trim().is_empty() && a.eq_ignore_ascii_case(b) {
                    return true;
                }
            }
            if let (Some(a), Some(b)) = (old.summoner_id, member.summoner_id) {
                if a == b {
                    return true;
                }
            }
            false
        });
        if let Some(old) = matched {
            if member.riot_id.is_none() && old.riot_id.is_some() {
                member.riot_id = old.riot_id.clone();
            }
            if member.summoner_name.is_none() && old.summoner_name.is_some() {
                member.summoner_name = old.summoner_name.clone();
            }
            if member.champion_id.is_none() && old.champion_id.is_some() {
                member.champion_id = old.champion_id;
            }
            if member.subteam_id.is_none() && old.subteam_id.is_some() {
                member.subteam_id = old.subteam_id;
            }
        }
    }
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
            inner: Mutex::new(LiveGameInner {
                snapshot: LiveGameSnapshot::not_in_game(),
                arena_context: ArenaLiveContext::default(),
            }),
        }
    }

    pub(crate) async fn get_last_lcu_mode(&self) -> Option<AppGameMode> {
        let inner = self.inner.lock().await;
        inner.arena_context.last_lcu_mode
    }

    pub(crate) async fn get_arena_trio(&self) -> Option<ArenaTrioMeta> {
        let inner = self.inner.lock().await;
        inner
            .arena_context
            .verified_trio
            .as_ref()
            .filter(|t| t.verified)
            .cloned()
            .or_else(|| {
                inner
                    .arena_context
                    .pending_champ_select_trio
                    .as_ref()
                    .filter(|t| t.verified)
                    .cloned()
            })
            .or_else(|| inner.arena_context.verified_trio.clone())
    }

    pub(crate) async fn set_lcu_mode_and_trio(
        &self,
        mode: Option<AppGameMode>,
        trio: Option<ArenaTrioMeta>,
        clear_trio: bool,
    ) {
        let mut inner = self.inner.lock().await;
        inner.arena_context.last_lcu_mode = mode;
        if clear_trio || mode != Some(AppGameMode::Arena) {
            inner.arena_context.verified_trio = None;
            inner.arena_context.pending_champ_select_trio = None;
            return;
        }

        // Promote a champ-select trio captured before gameflow resolved Arena mode.
        if inner.arena_context.verified_trio.is_none() {
            inner.arena_context.verified_trio =
                inner.arena_context.pending_champ_select_trio.take();
        } else {
            inner.arena_context.pending_champ_select_trio = None;
        }

        if let Some(mut next_trio) = trio {
            if let Some(existing) = inner.arena_context.verified_trio.as_ref() {
                preserve_known_member_identities(existing, &mut next_trio);
                let same_game = existing.game_id.is_none()
                    || next_trio.game_id.is_none()
                    || existing.game_id == next_trio.game_id;
                let keep_existing = same_game
                    && existing.verified
                    && (!next_trio.verified
                        || (existing.players.len() > next_trio.players.len()
                            && count_trio_riot_ids(existing) >= count_trio_riot_ids(&next_trio)));
                if !keep_existing {
                    inner.arena_context.verified_trio = Some(next_trio);
                }
            } else {
                inner.arena_context.verified_trio = Some(next_trio);
            }
        }
    }

    pub(crate) async fn set_champ_select_arena_trio(&self, trio: Option<ArenaTrioMeta>) {
        let mut inner = self.inner.lock().await;
        match inner.arena_context.last_lcu_mode {
            Some(AppGameMode::Arena) => {
                if let Some(mut next) = trio {
                    if let Some(existing) = inner.arena_context.verified_trio.as_ref() {
                        preserve_known_member_identities(existing, &mut next);
                        let same_game = existing.game_id.is_none()
                            || next.game_id.is_none()
                            || existing.game_id == next.game_id;
                        if same_game && existing.verified && !next.verified {
                            return;
                        }
                    }
                    inner.arena_context.verified_trio = Some(next);
                }
            }
            None => {
                if let Some(mut next) = trio {
                    if let Some(existing) = inner.arena_context.pending_champ_select_trio.as_ref() {
                        preserve_known_member_identities(existing, &mut next);
                    }
                    inner.arena_context.pending_champ_select_trio = Some(next);
                }
            }
            _ => {
                inner.arena_context.pending_champ_select_trio = None;
            }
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

fn match_spell_key(value: &str) -> Option<u32> {
    let lower = value.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower.contains("summonerflash") {
        return Some(4);
    }
    if lower.contains("summonerdot") {
        return Some(14);
    }
    if lower.contains("teleport") {
        return Some(12);
    }
    if lower.contains("summonersmite") {
        return Some(11);
    }
    if lower.contains("summonerhaste") {
        return Some(6);
    }
    if lower.contains("summonerheal") {
        return Some(7);
    }
    if lower.contains("summonerbarrier") {
        return Some(21);
    }
    if lower.contains("summonerexhaust") {
        return Some(3);
    }
    if lower.contains("summonerboost") {
        return Some(1);
    }
    if lower.contains("summonersnowball") {
        return Some(32);
    }
    None
}

fn match_spell_display_name(value: &str) -> Option<u32> {
    let lower = value.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if let Some(id) = match_spell_key(&lower) {
        return Some(id);
    }
    if lower.contains("flash") || lower == "blitz" {
        return Some(4);
    }
    if lower.contains("ignite") || lower.contains("entzünden") {
        return Some(14);
    }
    if lower.contains("smite") || lower.contains("zerschmettern") {
        return Some(11);
    }
    if lower.contains("ghost") || lower == "geist" {
        return Some(6);
    }
    if lower.contains("heal") || lower == "heilung" {
        return Some(7);
    }
    if lower.contains("barrier") || lower == "barriere" {
        return Some(21);
    }
    if lower.contains("exhaust") || lower.contains("erschöpf") {
        return Some(3);
    }
    if lower.contains("cleanse") || lower.contains("läuter") {
        return Some(1);
    }
    if lower.contains("snowball") || lower == "mark" || lower == "markieren" {
        return Some(32);
    }
    None
}

pub(crate) fn resolve_summoner_spell_id(
    raw_display_name: Option<&str>,
    display_name: Option<&str>,
) -> Option<u32> {
    if let Some(id) = raw_display_name.and_then(match_spell_key) {
        return Some(id);
    }
    display_name.and_then(match_spell_display_name)
}

fn parse_active_player_runes(full_runes: Option<RawFullRunes>) -> Option<LiveRunes> {
    let fr = full_runes?;
    let keystone_id = fr.keystone.and_then(|r| r.id).filter(|&id| id > 0);
    let primary_style_id = fr.primary_rune_tree.and_then(|r| r.id).filter(|&id| id > 0);
    let sub_style_id = fr.secondary_rune_tree.and_then(|r| r.id).filter(|&id| id > 0);
    let general_rune_ids: Vec<u32> = fr
        .general_runes
        .into_iter()
        .filter_map(|r| r.id)
        .filter(|&id| id > 0)
        .collect();
    let stat_shard_ids: Vec<u32> = fr
        .stat_runes
        .into_iter()
        .filter_map(|r| r.id)
        .filter(|&id| id > 0)
        .collect();

    if keystone_id.is_none()
        && primary_style_id.is_none()
        && sub_style_id.is_none()
        && general_rune_ids.is_empty()
        && stat_shard_ids.is_empty()
    {
        return None;
    }

    Some(LiveRunes {
        keystone_id,
        primary_style_id,
        sub_style_id,
        general_rune_ids,
        stat_shard_ids,
    })
}

fn parse_player_runes(runes: Option<RawPlayerRunes>) -> Option<LivePlayerRunes> {
    let pr = runes?;
    let keystone_id = pr.keystone.and_then(|r| r.id).filter(|&id| id > 0);
    let primary_style_id = pr.primary_rune_tree.and_then(|r| r.id).filter(|&id| id > 0);
    let sub_style_id = pr.secondary_rune_tree.and_then(|r| r.id).filter(|&id| id > 0);

    if keystone_id.is_none() && primary_style_id.is_none() && sub_style_id.is_none() {
        return None;
    }

    Some(LivePlayerRunes {
        keystone_id,
        primary_style_id,
        sub_style_id,
    })
}

fn parse_player_summoner_spells(spells: Option<RawSummonerSpells>) -> Option<Vec<u32>> {
    let sp = spells?;
    let ids: Vec<u32> = [sp.summoner_spell_one, sp.summoner_spell_two]
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            resolve_summoner_spell_id(
                entry.raw_display_name.as_deref(),
                entry.display_name.as_deref(),
            )
        })
        .collect();

    if ids.is_empty() {
        None
    } else {
        Some(ids)
    }
}

/// Strict Arena trio resolver for Live Client API payloads.
/// NEVER relies on `player.team == active_player.team` (`ORDER`/`CHAOS`).
/// Returns indices capped strictly at `<= 3`, falling back to local player only on ANY ambiguity.
pub(crate) fn resolve_arena_verified_ally_indices(
    players: &[LivePlayerData],
    active_player_riot_id: Option<&str>,
    verified_trio: Option<&ArenaTrioMeta>,
) -> (Vec<usize>, bool) {
    let find_unique = |predicate: &dyn Fn(&LivePlayerData) -> bool| -> Option<usize> {
        let mut found: Option<usize> = None;
        for (idx, p) in players.iter().enumerate() {
            if predicate(p) {
                if found.is_some() {
                    return None; // ambiguous collision -> fail safe
                }
                found = Some(idx);
            }
        }
        found
    };

    let local_idx = active_player_riot_id.and_then(|target_raw| {
        let target_full = target_raw.trim().to_ascii_lowercase();
        if target_full.is_empty() {
            return None;
        }
        find_unique(&|p| {
            !p.riot_id.trim().is_empty() && p.riot_id.trim().to_ascii_lowercase() == target_full
        })
        .or_else(|| {
            let target_name = strip_tag(&target_full).to_owned();
            if target_name.is_empty() {
                return None;
            }
            find_unique(&|p| strip_tag(&p.riot_id).to_ascii_lowercase() == target_name)
        })
    });

    let Some(self_idx) = local_idx else {
        return (Vec::new(), false);
    };

    let Some(trio) = verified_trio else {
        return (vec![self_idx], false);
    };

    if !trio.verified || trio.players.is_empty() || trio.players.len() > 3 {
        return (vec![self_idx], false);
    }

    // Preserve exact Champ Select cellId order while ensuring local player is included.
    let mut result: Vec<usize> = Vec::with_capacity(3);
    let mut matched_all_expected = true;
    for member in &trio.players {
        let matched_idx = member
            .riot_id
            .as_deref()
            .map(|r| r.trim().to_ascii_lowercase())
            .filter(|r| !r.is_empty())
            .and_then(|target_riot| {
                find_unique(&|p| p.riot_id.trim().to_ascii_lowercase() == target_riot)
            })
            .or_else(|| {
                member
                    .summoner_name
                    .as_deref()
                    .map(|n| strip_tag(n).to_ascii_lowercase())
                    .filter(|n| !n.is_empty())
                    .and_then(|target_name| {
                        find_unique(&|p| strip_tag(&p.riot_id).to_ascii_lowercase() == target_name)
                    })
            });

        match matched_idx {
            Some(idx) => {
                if !result.contains(&idx) && result.len() < 3 {
                    result.push(idx);
                }
            }
            None => {
                matched_all_expected = false;
            }
        }
    }

    if !result.contains(&self_idx) {
        if result.len() >= 3 {
            return (vec![self_idx], false);
        }
        result.insert(0, self_idx);
        matched_all_expected = false;
    }

    let verified = matched_all_expected && result.len() <= 3 && trio.verified;
    (result, verified)
}

#[cfg(test)]
pub(crate) fn parse_all_game_data(
    raw_json: &str,
) -> Result<LiveGameSnapshot, serde_json::Error> {
    parse_all_game_data_with_context(raw_json, None)
}

pub(crate) fn parse_all_game_data_with_context(
    raw_json: &str,
    arena_ctx: Option<&ArenaLiveContext>,
) -> Result<LiveGameSnapshot, serde_json::Error> {
    let raw: RawAllGameData = serde_json::from_str(raw_json)?;

    let active_player_riot_id = raw.active_player.as_ref().and_then(|ap| {
        resolve_riot_id_string(
            &ap.riot_id,
            &ap.riot_id_game_name,
            &ap.riot_id_tag_line,
            &ap.summoner_name,
        )
    });
    let active_player_runes = raw
        .active_player
        .as_ref()
        .and_then(|ap| parse_active_player_runes(ap.full_runes.as_ref().map(|fr| RawFullRunes {
            keystone: fr.keystone.as_ref().map(|r| RawRuneId { id: r.id }),
            primary_rune_tree: fr.primary_rune_tree.as_ref().map(|r| RawRuneId { id: r.id }),
            secondary_rune_tree: fr.secondary_rune_tree.as_ref().map(|r| RawRuneId { id: r.id }),
            general_runes: fr.general_runes.iter().map(|r| RawRuneId { id: r.id }).collect(),
            stat_runes: fr.stat_runes.iter().map(|r| RawRuneId { id: r.id }).collect(),
        })));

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
        }

        let item_ids = player
            .items
            .into_iter()
            .filter_map(|item| (item.item_id > 0).then_some(item.item_id))
            .collect();

        let scores = player.scores.unwrap_or_default();
        let summoner_spell_ids = parse_player_summoner_spells(player.summoner_spells);
        let runes = parse_player_runes(player.runes);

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
            summoner_spell_ids,
            runes,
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

    let (game_time, game_mode, map_number) = match raw.game_data {
        Some(gd) => (
            gd.game_time,
            gd.game_mode
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned),
            gd.map_number.filter(|&n| n > 0),
        ),
        None => (0.0, None, None),
    };
    let detected_mode = Some(classify_game_mode(None, game_mode.as_deref(), map_number));
    let is_arena = detected_mode == Some(AppGameMode::Arena)
        || arena_ctx.is_some_and(|ctx| ctx.last_lcu_mode == Some(AppGameMode::Arena));

    let (arena_verified_ally_riot_ids, arena_trio_verified) = if is_arena {
        // Hard safety rule: NEVER trust ORDER/CHAOS team buckets in Arena (even on partial payloads).
        active_player_team = None;

        let (ally_indices, verified) = resolve_arena_verified_ally_indices(
            &players,
            active_player_riot_id.as_deref(),
            arena_ctx.and_then(|c| c.verified_trio.as_ref()),
        );
        let ally_riot_ids: Vec<String> = ally_indices
            .into_iter()
            .take(3)
            .filter_map(|idx| players.get(idx).map(|p| p.riot_id.clone()))
            .filter(|id| !id.trim().is_empty())
            .collect();
        (Some(ally_riot_ids), Some(verified))
    } else {
        (None, None)
    };

    let has_game_start = events.iter().any(|ev| ev.event_name == "GameStart");
    let phase = if game_time > 0.1 || has_game_start {
        LiveGamePhase::InGame
    } else {
        LiveGamePhase::Loading
    };

    let snapshot = LiveGameSnapshot {
        phase,
        game_time,
        game_mode,
        map_number,
        detected_mode,
        active_player_team,
        active_player_riot_id,
        active_player_runes,
        players,
        events,
        arena_verified_ally_riot_ids,
        arena_trio_verified,
    };

    Ok(snapshot)
}

async fn sleep_nonblocking(duration: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(duration);
    })
    .await;
}

async fn poll_once_raw(client: &Client, arena_ctx: &ArenaLiveContext) -> Option<LiveGameSnapshot> {
    let response = client.get(LIVE_CLIENT_URL).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = response.text().await.ok()?;
    parse_all_game_data_with_context(&body, Some(arena_ctx)).ok()
}

const MAX_TRANSIENT_LIVE_FAILURES: u8 = 2;

pub(crate) fn spawn_live_game_poller(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut consecutive_failures: u8 = 0;

        loop {
            let live_state = app.state::<LiveGameState>();
            let arena_ctx = {
                let inner = live_state.inner.lock().await;
                inner.arena_context.clone()
            };
            let poll_result = poll_once_raw(&live_state.client, &arena_ctx).await;

            match poll_result {
                None => {
                    consecutive_failures = consecutive_failures.saturating_add(1);
                    let should_emit = {
                        let mut inner = live_state.inner.lock().await;
                        let was_active = inner.snapshot.phase != LiveGamePhase::NotInGame;
                        if was_active && consecutive_failures >= MAX_TRANSIENT_LIVE_FAILURES {
                            inner.snapshot = LiveGameSnapshot::not_in_game();
                            true
                        } else {
                            false
                        }
                    };

                    if should_emit {
                        let snapshot = LiveGameSnapshot::not_in_game();
                        let _ = app.emit(LIVE_GAME_UPDATE_EVENT, &snapshot);
                    }

                    sleep_nonblocking(IDLE_POLL_INTERVAL).await;
                }
                Some(parsed_snapshot) => {
                    consecutive_failures = 0;
                    {
                        let mut inner = live_state.inner.lock().await;
                        inner.snapshot = parsed_snapshot.clone();
                    }

                    let _ = app.emit(LIVE_GAME_UPDATE_EVENT, &parsed_snapshot);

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
        let snapshot = parse_all_game_data(&json).unwrap();
        assert_eq!(snapshot.phase, LiveGamePhase::Loading);
        assert_eq!(snapshot.game_time, 0.0);
        assert_eq!(snapshot.active_player_team.as_deref(), Some("ORDER"));
        assert_eq!(snapshot.active_player_riot_id.as_deref(), Some("MyAccount#EUW"));
        assert_eq!(snapshot.players.len(), 2);
        assert_eq!(snapshot.players[1].item_ids, vec![3158]);
    }

    #[test]
    fn parses_in_game_phase_and_events_including_hextech_dragon_and_kills() {
        let json = sample_live_json(415.25, true);
        let snapshot = parse_all_game_data(&json).unwrap();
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
        let snapshot = parse_all_game_data(&json).unwrap();
        assert_eq!(snapshot.phase, LiveGamePhase::InGame);
    }

    #[test]
    fn serializes_snapshot_with_expected_camel_case_and_snake_case_contract() {
        let snapshot = LiveGameSnapshot::not_in_game();
        assert_eq!(snapshot.detected_mode, None);
        assert_eq!(snapshot.game_mode, None);
        assert_eq!(snapshot.map_number, None);

        let serialized = serde_json::to_string(&snapshot).unwrap();
        assert!(serialized.contains("\"phase\":\"not_in_game\""));
        assert!(serialized.contains("\"gameMode\":null"));
        assert!(serialized.contains("\"mapNumber\":null"));
        assert!(serialized.contains("\"detectedMode\":null"));
        assert!(serialized.contains("\"activePlayerTeam\":null"));
        assert!(serialized.contains("\"activePlayerRunes\":null"));
    }

    #[test]
    fn maps_summoner_spells_from_raw_display_name_ignoring_localized_display_name() {
        assert_eq!(
            resolve_summoner_spell_id(
                Some("GeneratedTip_SummonerSpell_SummonerFlash_DisplayName"),
                Some("Blitz")
            ),
            Some(4)
        );
        assert_eq!(
            resolve_summoner_spell_id(
                Some("GeneratedTip_SummonerSpell_SummonerDot_DisplayName"),
                Some("Entzünden")
            ),
            Some(14)
        );
        assert_eq!(
            resolve_summoner_spell_id(
                Some("GeneratedTip_SummonerSpell_S12_SummonerTeleportUpgrade_DisplayName"),
                Some("Entfesselte Teleportation")
            ),
            Some(12)
        );
        assert_eq!(
            resolve_summoner_spell_id(
                Some("GeneratedTip_SummonerSpell_SummonerSmiteAvatarUtility_DisplayName"),
                Some("Zerschmettern")
            ),
            Some(11)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("S5_SummonerSmitePlayerGanker"), None),
            Some(11)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("SummonerHaste"), Some("Geist")),
            Some(6)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("SummonerHeal"), Some("Heilung")),
            Some(7)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("SummonerBarrier"), Some("Barriere")),
            Some(21)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("SummonerExhaust"), Some("Erschöpfen")),
            Some(3)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("SummonerBoost"), Some("Läuterung")),
            Some(1)
        );
        assert_eq!(
            resolve_summoner_spell_id(Some("SummonerSnowball"), Some("Markieren")),
            Some(32)
        );
        assert_eq!(resolve_summoner_spell_id(None, Some("Blitz")), Some(4));
        assert_eq!(resolve_summoner_spell_id(None, None), None);
    }

    #[test]
    fn parses_active_player_full_runes_and_player_spells_defensively() {
        let json = r#"{
            "activePlayer": {
                "riotId": "Hero#EUW",
                "fullRunes": {
                    "keystone": { "id": 8230 },
                    "primaryRuneTree": { "id": 8200 },
                    "secondaryRuneTree": { "id": 8300 },
                    "generalRunes": [
                        { "id": 8230 },
                        { "id": 8226 },
                        { "id": 8210 },
                        { "id": 8236 },
                        { "id": 8304 },
                        { "id": 8347 }
                    ],
                    "statRunes": [
                        { "id": 5005 },
                        { "id": 5008 },
                        { "id": 5001 }
                    ]
                }
            },
            "allPlayers": [
                {
                    "riotId": "Hero#EUW",
                    "championName": "Orianna",
                    "rawChampionName": "game_character_displayname_Orianna",
                    "team": "ORDER",
                    "position": "MIDDLE",
                    "level": 1,
                    "summonerSpells": {
                        "summonerSpellOne": {
                            "displayName": "Blitz",
                            "rawDisplayName": "GeneratedTip_SummonerSpell_SummonerFlash_DisplayName"
                        },
                        "summonerSpellTwo": {
                            "displayName": "Teleportation",
                            "rawDisplayName": "GeneratedTip_SummonerSpell_S12_SummonerTeleportUpgrade_DisplayName"
                        }
                    },
                    "runes": {
                        "keystone": { "id": 8230 },
                        "primaryRuneTree": { "id": 8200 },
                        "secondaryRuneTree": { "id": 8300 }
                    }
                },
                {
                    "riotId": "Partial#EUW",
                    "championName": "Lee Sin",
                    "rawChampionName": "game_character_displayname_LeeSin",
                    "team": "ORDER",
                    "position": "JUNGLE"
                }
            ],
            "events": { "Events": [] },
            "gameData": { "gameTime": 0.05 }
        }"#;

        let snapshot = parse_all_game_data(json).unwrap();
        assert_eq!(snapshot.phase, LiveGamePhase::Loading);
        let active_runes = snapshot.active_player_runes.expect("expected active player runes");
        assert_eq!(active_runes.keystone_id, Some(8230));
        assert_eq!(active_runes.primary_style_id, Some(8200));
        assert_eq!(active_runes.sub_style_id, Some(8300));
        assert_eq!(active_runes.general_rune_ids, vec![8230, 8226, 8210, 8236, 8304, 8347]);
        assert_eq!(active_runes.stat_shard_ids, vec![5005, 5008, 5001]);

        assert_eq!(snapshot.players[0].summoner_spell_ids, Some(vec![4, 12]));
        assert_eq!(
            snapshot.players[0].runes.as_ref().and_then(|r| r.keystone_id),
            Some(8230)
        );
        assert_eq!(snapshot.players[1].summoner_spell_ids, None);
        assert_eq!(snapshot.players[1].runes, None);
    }

    #[test]
    fn treats_partial_empty_full_runes_and_game_time_boundary_safely() {
        let partial_loading_json = r#"{
            "activePlayer": {
                "riotId": "Practice#EUW",
                "fullRunes": {}
            },
            "allPlayers": [],
            "events": { "Events": [] },
            "gameData": { "gameTime": 0.08 }
        }"#;
        let loading_snap = parse_all_game_data(partial_loading_json).unwrap();
        assert_eq!(loading_snap.phase, LiveGamePhase::Loading);
        assert_eq!(loading_snap.active_player_runes, None);

        let running_json = sample_live_json(0.15, false);
        let running_snap = parse_all_game_data(&running_json).unwrap();
        assert_eq!(running_snap.phase, LiveGamePhase::InGame);
        assert_eq!(running_snap.game_mode, None);
        assert_eq!(running_snap.map_number, None);
        assert_eq!(running_snap.detected_mode, Some(AppGameMode::Unsupported));
    }

    #[test]
    fn detects_game_mode_from_live_client_game_data() {
        let aram_json = r#"{
            "activePlayer": { "riotId": "Howling#EUW" },
            "allPlayers": [],
            "events": { "Events": [] },
            "gameData": { "gameTime": 12.5, "gameMode": "ARAM", "mapNumber": 12 }
        }"#;
        let aram_snap = parse_all_game_data(aram_json).unwrap();
        assert_eq!(aram_snap.phase, LiveGamePhase::InGame);
        assert_eq!(aram_snap.game_mode.as_deref(), Some("ARAM"));
        assert_eq!(aram_snap.map_number, Some(12));
        assert_eq!(aram_snap.detected_mode, Some(AppGameMode::Aram));
        let aram_serialized = serde_json::to_string(&aram_snap).unwrap();
        assert!(aram_serialized.contains("\"gameMode\":\"ARAM\""));
        assert!(aram_serialized.contains("\"mapNumber\":12"));
        assert!(aram_serialized.contains("\"detectedMode\":\"aram\""));

        let sr_json = r#"{
            "activePlayer": { "riotId": "Rift#EUW" },
            "allPlayers": [],
            "events": { "Events": [] },
            "gameData": { "gameTime": 0.0, "gameMode": "CLASSIC", "mapNumber": 11 }
        }"#;
        let sr_snap = parse_all_game_data(sr_json).unwrap();
        assert_eq!(sr_snap.phase, LiveGamePhase::Loading);
        assert_eq!(sr_snap.detected_mode, Some(AppGameMode::Sr));

        let pt_json = r#"{
            "activePlayer": { "riotId": "Lab#EUW" },
            "allPlayers": [],
            "events": { "Events": [] },
            "gameData": { "gameTime": 5.0, "gameMode": "PRACTICETOOL", "mapNumber": 11 }
        }"#;
        let pt_snap = parse_all_game_data(pt_json).unwrap();
        assert_eq!(pt_snap.detected_mode, Some(AppGameMode::Sr));

        let kiwi_json = r#"{
            "activePlayer": { "riotId": "Mayhem#EUW" },
            "allPlayers": [],
            "events": { "Events": [] },
            "gameData": { "gameTime": 45.0, "gameMode": "KIWI", "mapNumber": 12 }
        }"#;
        let kiwi_snap = parse_all_game_data(kiwi_json).unwrap();
        assert_eq!(kiwi_snap.game_mode.as_deref(), Some("KIWI"));
        assert_eq!(kiwi_snap.map_number, Some(12));
        assert_eq!(kiwi_snap.detected_mode, Some(AppGameMode::Unsupported));
        let kiwi_serialized = serde_json::to_string(&kiwi_snap).unwrap();
        assert!(kiwi_serialized.contains("\"detectedMode\":\"unsupported\""));
    }

    #[test]
    fn isolates_verified_arena_trio_from_18_player_mixed_order_chaos_live_payload() {
        use crate::game_mode::ArenaTrioPlayer;

        let mut all_players = Vec::new();
        // 9 ORDER players (3 enemy squads mixed with local trio!)
        all_players.push(r#"{"riotId":"Self#EUW","championName":"Garen","rawChampionName":"game_character_displayname_Garen","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"Mate1#EUW","championName":"Sett","rawChampionName":"game_character_displayname_Sett","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyA#EUW","championName":"Jinx","rawChampionName":"game_character_displayname_Jinx","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyB#EUW","championName":"Lux","rawChampionName":"game_character_displayname_Lux","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyC#EUW","championName":"Lulu","rawChampionName":"game_character_displayname_Lulu","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyD#EUW","championName":"Zed","rawChampionName":"game_character_displayname_Zed","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyE#EUW","championName":"Yasuo","rawChampionName":"game_character_displayname_Yasuo","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyF#EUW","championName":"Yone","rawChampionName":"game_character_displayname_Yone","team":"ORDER","level":10}"#.to_owned());
        all_players.push(r#"{"riotId":"EnemyG#EUW","championName":"Lee Sin","rawChampionName":"game_character_displayname_LeeSin","team":"ORDER","level":10}"#.to_owned());
        // 9 CHAOS players (Mate2 intentionally placed in CHAOS to simulate Arena team flipping!)
        all_players.push(r#"{"riotId":"Mate2#EUW","championName":"Ahri","rawChampionName":"game_character_displayname_Ahri","team":"CHAOS","level":10}"#.to_owned());
        for i in 1..9 {
            all_players.push(format!(
                r#"{{"riotId":"ChaosEnemy{i}#EUW","championName":"Champ{i}","rawChampionName":"game_character_displayname_Champ{i}","team":"CHAOS","level":10}}"#
            ));
        }

        let raw_json = format!(
            r#"{{
                "activePlayer": {{ "riotId": "Self#EUW" }},
                "allPlayers": [{}],
                "events": {{ "Events": [] }},
                "gameData": {{ "gameTime": 120.0, "gameMode": "CHERRY", "mapNumber": 30 }}
            }}"#,
            all_players.join(",")
        );

        // 1. Without verified trio -> MUST fail-safe to local player ONLY, and clear ORDER team!
        let unverified_snap = parse_all_game_data_with_context(&raw_json, None).unwrap();
        assert_eq!(unverified_snap.detected_mode, Some(AppGameMode::Arena));
        assert_eq!(unverified_snap.active_player_team, None);
        assert_eq!(unverified_snap.arena_trio_verified, Some(false));
        assert_eq!(
            unverified_snap.arena_verified_ally_riot_ids,
            Some(vec!["Self#EUW".to_owned()])
        );

        // 2. With verified LCU trio -> resolves exact 3 players across ORDER and CHAOS, NEVER any of the 15 enemies!
        let ctx = ArenaLiveContext {
            last_lcu_mode: Some(AppGameMode::Arena),
            pending_champ_select_trio: None,
            verified_trio: Some(ArenaTrioMeta {
                game_id: Some(123),
                subteam_id: Some(2),
                local_player_champion_id: Some(86),
                source: "gameflow_subteam".to_owned(),
                verified: true,
                players: vec![
                    ArenaTrioPlayer {
                        puuid: Some("p-self".to_owned()),
                        summoner_id: Some(1),
                        riot_id: Some("Self#EUW".to_owned()),
                        summoner_name: None,
                        champion_id: Some(86),
                        subteam_id: Some(2),
                    },
                    ArenaTrioPlayer {
                        puuid: Some("p-m1".to_owned()),
                        summoner_id: Some(2),
                        riot_id: Some("Mate1#EUW".to_owned()),
                        summoner_name: None,
                        champion_id: Some(875),
                        subteam_id: Some(2),
                    },
                    ArenaTrioPlayer {
                        puuid: Some("p-m2".to_owned()),
                        summoner_id: Some(3),
                        riot_id: Some("Mate2#EUW".to_owned()),
                        summoner_name: None,
                        champion_id: Some(103),
                        subteam_id: Some(2),
                    },
                ],
            }),
        };
        let verified_snap = parse_all_game_data_with_context(&raw_json, Some(&ctx)).unwrap();
        assert_eq!(verified_snap.active_player_team, None);
        assert_eq!(verified_snap.arena_trio_verified, Some(true));
        assert_eq!(
            verified_snap.arena_verified_ally_riot_ids,
            Some(vec![
                "Self#EUW".to_owned(),
                "Mate1#EUW".to_owned(),
                "Mate2#EUW".to_owned()
            ])
        );
    }

    #[test]
    fn bridges_puuid_only_champ_select_through_gameflow_to_live_client_trio() {
        use crate::game_mode::{
            enrich_gameflow_session_with_arena_context, extract_arena_trio_from_champ_select,
            LocalSummonerIdentity,
        };
        use serde_json::json;

        let local = LocalSummonerIdentity {
            puuid: Some("p-self".to_owned()),
            summoner_id: Some(1),
            display_name: Some("Self".to_owned()),
            game_name: Some("Self".to_owned()),
            tag_line: Some("EUW".to_owned()),
        };

        // Champ Select has only puuid + summonerId + championId (no riotId)
        let cs = json!({
            "gameId": 175055,
            "localPlayerCellId": 0,
            "myTeam": [
                { "cellId": 0, "puuid": "p-self", "summonerId": 1, "championId": 86 },
                { "cellId": 1, "puuid": "p-mate1", "summonerId": 2, "championId": 875 },
                { "cellId": 2, "puuid": "p-mate2", "summonerId": 3, "championId": 103 }
            ]
        });
        let cs_trio = extract_arena_trio_from_champ_select(&cs, Some(&local)).unwrap();

        // Gameflow has 18 players without subteamId, carrying puuid + riotId
        let mut team_one = vec![
            json!({ "puuid": "p-self", "summonerId": 1, "riotId": "Self#EUW", "championId": 86 }),
            json!({ "puuid": "p-mate1", "summonerId": 2, "riotId": "Mate1#EUW", "championId": 875 }),
        ];
        let mut team_two = vec![
            json!({ "puuid": "p-mate2", "summonerId": 3, "riotId": "Mate2#EUW", "championId": 103 }),
        ];
        for i in 0..7 {
            team_one.push(json!({ "puuid": format!("p-e1-{i}"), "summonerId": 100 + i, "riotId": format!("EnemyA{i}#EUW"), "championId": 10 + i }));
        }
        for i in 0..8 {
            team_two.push(json!({ "puuid": format!("p-e2-{i}"), "summonerId": 200 + i, "riotId": format!("EnemyB{i}#EUW"), "championId": 30 + i }));
        }
        let gf = json!({
            "phase": "InProgress",
            "gameData": {
                "gameId": 175055,
                "queue": { "id": 1750, "gameMode": "CHERRY" },
                "teamOne": team_one,
                "teamTwo": team_two
            },
            "map": { "id": 30 }
        });
        let enriched = enrich_gameflow_session_with_arena_context(gf, None, Some(&local), Some(&cs_trio));
        let merged_trio: ArenaTrioMeta = serde_json::from_value(enriched["arenaTrio"].clone()).unwrap();
        assert!(merged_trio.verified);

        let mut live_players = vec![
            r#"{"riotId":"Self#EUW","championName":"Garen","rawChampionName":"game_character_displayname_Garen","team":"ORDER","level":10}"#.to_owned(),
            r#"{"riotId":"Mate1#EUW","championName":"Sett","rawChampionName":"game_character_displayname_Sett","team":"CHAOS","level":10}"#.to_owned(),
            r#"{"riotId":"Mate2#EUW","championName":"Ahri","rawChampionName":"game_character_displayname_Ahri","team":"ORDER","level":10}"#.to_owned(),
        ];
        for i in 0..15 {
            live_players.push(format!(
                r#"{{"riotId":"Enemy{i}#EUW","championName":"Champ{i}","rawChampionName":"game_character_displayname_Champ{i}","team":"ORDER","level":10}}"#
            ));
        }
        let raw_live = format!(
            r#"{{ "activePlayer": {{ "riotId": "Self#EUW" }}, "allPlayers": [{}], "events": {{ "Events": [] }}, "gameData": {{ "gameTime": 42.0, "gameMode": "CHERRY", "mapNumber": 30 }} }}"#,
            live_players.join(",")
        );
        let ctx = ArenaLiveContext {
            last_lcu_mode: Some(AppGameMode::Arena),
            verified_trio: Some(merged_trio),
            pending_champ_select_trio: None,
        };
        let snap = parse_all_game_data_with_context(&raw_live, Some(&ctx)).unwrap();
        assert_eq!(snap.active_player_team, None);
        assert_eq!(snap.arena_trio_verified, Some(true));
        assert_eq!(
            snap.arena_verified_ally_riot_ids,
            Some(vec![
                "Self#EUW".to_owned(),
                "Mate1#EUW".to_owned(),
                "Mate2#EUW".to_owned(),
            ])
        );
    }
}
