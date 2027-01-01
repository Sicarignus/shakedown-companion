#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

mod game_mode;
mod live_client;
mod mastery;
mod runes;

use std::collections::HashMap;
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::Duration;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

use regex::Regex;
use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use tauri::async_runtime::Mutex;

#[cfg(not(target_os = "windows"))]
use tauri_plugin_opener::OpenerExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(target_os = "windows")]
const DETACHED_PROCESS: u32 = 0x00000008;

pub(crate) struct AppState {
    lcu_data: Mutex<Option<LcuData>>,
    local_summoner: Mutex<Option<game_mode::LocalSummonerIdentity>>,
    summoner_cache: Mutex<HashMap<String, (Option<String>, Option<String>)>>,
    client: Client,
}

#[derive(Serialize, Debug)]
pub(crate) struct LcuData {
    port: u16,
    password: String,
    username: String,
}

fn port_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new("--app-port=([0-9]+)").expect("invalid port regex"))
}

fn password_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new("--remoting-auth-token=([a-zA-Z0-9_-]+)").expect("invalid password regex")
    })
}

fn get_league_lcu_data() -> Result<LcuData, String> {
    #[cfg(not(target_os = "windows"))]
    let output = Command::new("sh")
        .arg("-lc")
        .arg("ps axww -o args | grep -F 'LeagueClientUx ' | grep -v grep | head -n 1")
        .output()
        .map_err(|_| "Could not run command")?;

    #[cfg(target_os = "windows")]
    let output = {
        match Command::new("powershell")
            .arg("/C")
            .arg("Get-CimInstance -Query \"SELECT * from Win32_Process WHERE name LIKE 'LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine")
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            Ok(output) => Ok(output),
            Err(_) => Command::new("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell")
                .arg("/C")
                .arg("Get-CimInstance -Query \"SELECT * from Win32_Process WHERE name LIKE 'LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine")
                .creation_flags(CREATE_NO_WINDOW)
                .output(),
        }
    }
    .map_err(|e| "Could not run command:".to_owned() + &e.to_string())?;

    let output_str = String::from_utf8_lossy(&output.stdout);

    let port: u16 = port_regex()
        .captures(&output_str)
        .ok_or_else(|| {
            "Could not find process, powershell output: \"".to_owned() + &output_str + "\""
        })?
        .get(1)
        .ok_or_else(|| "Could not find port")?
        .as_str()
        .parse()
        .map_err(|_| "Could not parse port")?;

    let password = password_regex()
        .captures(&output_str)
        .ok_or_else(|| "Could not find password")?
        .get(1)
        .ok_or_else(|| "Could not find password")?
        .as_str()
        .to_owned();

    Ok(LcuData {
        port,
        password,
        username: "riot".to_owned(),
    })
}

async fn get_lcu_response(
    state: &tauri::State<'_, AppState>,
    path: &str,
) -> Result<serde_json::Value, String> {
    fetch_lcu_response(state.inner(), path).await
}

pub(crate) async fn fetch_lcu_response(
    state: &AppState,
    path: &str,
) -> Result<serde_json::Value, String> {
    fetch_lcu_response_with_query(state, path, &[]).await
}

pub(crate) async fn execute_lcu_request(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    query: &[(&str, &str)],
    json_body: Option<&Value>,
) -> Result<(reqwest::StatusCode, String), String> {
    let mut lcu_data_mutex = state.lcu_data.lock().await;

    if lcu_data_mutex.is_none() {
        let new_lcu_data = tauri::async_runtime::spawn_blocking(get_league_lcu_data)
            .await
            .map_err(|e| format!("LCU lookup task failed: {e}"))?
            .map_err(|e| "Could not get lcu data: ".to_owned() + &e)?;
        *lcu_data_mutex = Some(new_lcu_data);
    }
    let lcu_data = lcu_data_mutex.as_ref().unwrap();

    let clean_path = path.trim_start_matches('/');
    let base_url = format!("https://127.0.0.1:{}/{clean_path}", lcu_data.port);
    let request_url = if query.is_empty() {
        base_url
    } else {
        mastery::build_lcu_url_with_query(&base_url, query)?
    };
    let mut req = state
        .client
        .request(method, request_url)
        .basic_auth(&lcu_data.username, Some(&lcu_data.password));
    if let Some(body) = json_body {
        req = req.json(body);
    }

    let res = match req.send().await {
        Ok(res) => res,
        Err(e) => {
            *lcu_data_mutex = None;
            return Err("Could not get response: ".to_owned() + &e.to_string());
        }
    };

    let status = res.status();
    let body = res
        .text()
        .await
        .map_err(|e| format!("Could not read response body: {e}"))?;

    if status == reqwest::StatusCode::UNAUTHORIZED {
        *lcu_data_mutex = None;
        return Err("Unauthorized".to_owned());
    }

    Ok((status, body))
}

pub(crate) async fn fetch_lcu_response_with_query(
    state: &AppState,
    path: &str,
    query: &[(&str, &str)],
) -> Result<serde_json::Value, String> {
    let (status, body) =
        execute_lcu_request(state, reqwest::Method::GET, path, query, None).await?;

    // 404 / 204: endpoint or active session data not present yet
    // 403: transient endpoints can be forbidden when not in that client state
    let is_optional_endpoint = path.starts_with("lol-champ-select/")
        || path.starts_with("lol-gameflow/")
        || path.starts_with("lol-lobby/")
        || path.starts_with("lol-end-of-game/")
        || path.starts_with("lol-match-history/")
        || path.starts_with("lol-summoner/")
        || path.starts_with("lol-champion-mastery/");

    if status == reqwest::StatusCode::NOT_FOUND
        || status == reqwest::StatusCode::NO_CONTENT
        || (is_optional_endpoint && status == reqwest::StatusCode::FORBIDDEN)
    {
        return Ok(serde_json::Value::Null);
    }

    if !status.is_success() {
        return Err(format!("LCU returned {status}: {body}"));
    }

    let json = serde_json::from_str(&body).map_err(|e| {
        format!(
            "Could not parse json: {e}; body={}",
            body.chars().take(300).collect::<String>()
        )
    })?;

    Ok(json)
}

fn parse_lcu_summoner_names(val: &Value) -> (Option<String>, Option<String>) {
    let pick = |key: &str| {
        val.get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    let game_name = pick("gameName").or_else(|| pick("riotIdGameName"));
    let tag_line = pick("tagLine").or_else(|| pick("riotIdTagLine"));
    let summoner_name = pick("displayName")
        .or_else(|| pick("internalName"))
        .or_else(|| game_name.clone());
    let riot_id = pick("riotId").or_else(|| match (game_name, tag_line) {
        (Some(gn), Some(tl)) => Some(format!("{gn}#{tl}")),
        _ => None,
    });
    (riot_id, summoner_name)
}

async fn resolve_summoner_identity_cached(
    state: &AppState,
    puuid: Option<&str>,
    summoner_id: Option<u64>,
) -> (Option<String>, Option<String>) {
    let cache_key = if let Some(p) = puuid.map(str::trim).filter(|s| !s.is_empty()) {
        format!("p:{}", p.to_ascii_lowercase())
    } else if let Some(sid) = summoner_id.filter(|&id| id > 0) {
        format!("s:{sid}")
    } else {
        return (None, None);
    };

    {
        let cache = state.summoner_cache.lock().await;
        if let Some(hit) = cache.get(&cache_key) {
            return hit.clone();
        }
    }

    let mut resolved = (None, None);
    if let Some(p) = puuid.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(val) =
            fetch_lcu_response(state, &format!("lol-summoner/v2/summoners/puuid/{p}")).await
        {
            if !val.is_null() {
                resolved = parse_lcu_summoner_names(&val);
            }
        }
    }
    if resolved.0.is_none() && resolved.1.is_none() {
        if let Some(sid) = summoner_id.filter(|&id| id > 0) {
            if let Ok(val) =
                fetch_lcu_response(state, &format!("lol-summoner/v1/summoners/{sid}")).await
            {
                if !val.is_null() {
                    resolved = parse_lcu_summoner_names(&val);
                }
            }
        }
    }

    if resolved.0.is_some() || resolved.1.is_some() {
        let mut cache = state.summoner_cache.lock().await;
        if cache.len() >= 64 {
            cache.clear();
        }
        cache.insert(cache_key, resolved.clone());
    }

    resolved
}

fn non_empty_member_str(obj: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    obj.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn is_valid_non_zero_puuid(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    // Reject "0" and all-zero anonymized UUIDs (e.g. "00000000-0000-0000-0000-000000000000")
    if trimmed
        .split('-')
        .all(|seg| !seg.is_empty() && seg.chars().all(|c| c == '0'))
    {
        return false;
    }
    mastery::validate_puuid(trimmed).is_ok()
}

async fn enrich_sr_my_team_names(
    state: &AppState,
    normalized: &mut Value,
    local_id: Option<&game_mode::LocalSummonerIdentity>,
) {
    let local_cell_id = normalized.get("localPlayerCellId").and_then(Value::as_i64);
    let Some(my_team) = normalized.get_mut("myTeam").and_then(Value::as_array_mut) else {
        return;
    };

    for member in my_team.iter_mut() {
        let Some(obj) = member.as_object_mut() else {
            continue;
        };

        let existing_game_name = non_empty_member_str(obj, "gameName")
            .or_else(|| non_empty_member_str(obj, "riotIdGameName"));
        let existing_tag_line = non_empty_member_str(obj, "tagLine")
            .or_else(|| non_empty_member_str(obj, "riotIdTagLine"));

        if existing_game_name.is_some() {
            continue;
        }

        let cell_id = obj.get("cellId").and_then(Value::as_i64);
        let is_local = local_cell_id.is_some() && cell_id == local_cell_id;

        if is_local {
            if let Some(lid) = local_id {
                let gn = lid
                    .game_name
                    .as_deref()
                    .or(lid.display_name.as_deref())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned);
                if let Some(name) = gn {
                    obj.insert("gameName".to_owned(), Value::String(name));
                    if existing_tag_line.is_none() {
                        if let Some(tl) = lid
                            .tag_line
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            obj.insert("tagLine".to_owned(), Value::String(tl.to_owned()));
                        }
                    }
                    continue;
                }
            }
        }

        // Respect Riot Solo/Duo anonymity strictly: never look up HIDDEN teammates.
        let visibility = non_empty_member_str(obj, "nameVisibilityType")
            .map(|s| s.to_ascii_uppercase())
            .unwrap_or_default();
        if !is_local && visibility == "HIDDEN" {
            continue;
        }

        let valid_puuid = non_empty_member_str(obj, "puuid").filter(|p| is_valid_non_zero_puuid(p));
        let valid_summoner_id = obj.get("summonerId").and_then(Value::as_u64).filter(|&id| id > 0);
        if valid_puuid.is_none() && valid_summoner_id.is_none() {
            continue;
        }

        let (riot_id, summoner_name) =
            resolve_summoner_identity_cached(state, valid_puuid.as_deref(), valid_summoner_id)
                .await;
        if let Some(rid) = riot_id {
            if let Some((gn, tl)) = rid.rsplit_once('#') {
                let gn_trim = gn.trim();
                let tl_trim = tl.trim();
                if !gn_trim.is_empty() {
                    obj.insert("gameName".to_owned(), Value::String(gn_trim.to_owned()));
                }
                if existing_tag_line.is_none() && !tl_trim.is_empty() {
                    obj.insert("tagLine".to_owned(), Value::String(tl_trim.to_owned()));
                }
                continue;
            }
            if !rid.trim().is_empty() {
                obj.insert("gameName".to_owned(), Value::String(rid.trim().to_owned()));
                continue;
            }
        }
        if let Some(name) = summoner_name.filter(|s| !s.trim().is_empty()) {
            obj.insert("gameName".to_owned(), Value::String(name.trim().to_owned()));
        }
    }
}

#[tauri::command]
async fn get_champ_select_session(
    state: tauri::State<'_, AppState>,
    live_state: tauri::State<'_, live_client::LiveGameState>,
) -> Result<serde_json::Value, String> {
    let session = get_lcu_response(&state, "lol-champ-select/v1/session").await?;
    let mut normalized = game_mode::normalize_champ_select_session(session);
    if !normalized.is_null() {
        let local_id = {
            let guard = state.local_summoner.lock().await;
            guard.clone()
        };
        let mut trio =
            game_mode::extract_arena_trio_from_champ_select(&normalized, local_id.as_ref());

        let last_mode = live_state.get_last_lcu_mode().await;
        if last_mode == Some(game_mode::AppGameMode::Sr) {
            enrich_sr_my_team_names(state.inner(), &mut normalized, local_id.as_ref()).await;
        } else if last_mode == Some(game_mode::AppGameMode::Arena) {
            // In Arena, champ-select myTeam entries often omit riotId; resolve the max 2 teammates
            // via cached LCU summoner lookups so Live Client matching works reliably.
            if let Some(ref mut t) = trio {
                if t.verified && t.players.len() <= 3 {
                    for member in &mut t.players {
                        if member.riot_id.is_some() {
                            continue;
                        }
                        let (riot_id, summoner_name) = resolve_summoner_identity_cached(
                            state.inner(),
                            member.puuid.as_deref(),
                            member.summoner_id,
                        )
                        .await;
                        if member.riot_id.is_none() && riot_id.is_some() {
                            member.riot_id = riot_id;
                        }
                        if member.summoner_name.is_none() && summoner_name.is_some() {
                            member.summoner_name = summoner_name;
                        }
                    }
                }
            }
        }

        live_state.set_champ_select_arena_trio(trio).await;
    }
    Ok(normalized)
}

#[tauri::command]
async fn get_current_summoner(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    let val = get_lcu_response(&state, "lol-summoner/v1/current-summoner").await?;
    if let Some(identity) = game_mode::LocalSummonerIdentity::from_lcu_value(&val) {
        let mut guard = state.local_summoner.lock().await;
        *guard = Some(identity);
    }
    Ok(val)
}

#[tauri::command]
async fn get_pickable_champion_ids(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    let pickable = get_lcu_response(&state, "lol-champ-select/v1/pickable-champion-ids").await?;
    if pickable
        .as_array()
        .is_some_and(|arr| !arr.is_empty())
    {
        return Ok(pickable);
    }

    // Fallback to owned + free-to-play champions when pickable-champion-ids is empty/unavailable.
    let owned_minimal =
        get_lcu_response(&state, "lol-champions/v1/owned-champions-minimal").await;
    if let Ok(Value::Array(champs)) = owned_minimal {
        let ids: Vec<Value> = champs
            .into_iter()
            .filter_map(|c| {
                let id = c.get("id").and_then(Value::as_i64).filter(|&v| v > 0)?;
                let is_owned = c
                    .get("ownership")
                    .and_then(|o| o.get("owned"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let is_free = c
                    .get("freeToPlay")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                if is_owned || is_free {
                    Some(Value::from(id))
                } else {
                    None
                }
            })
            .collect();
        if !ids.is_empty() {
            return Ok(Value::Array(ids));
        }
    }

    Ok(pickable)
}

#[tauri::command]
async fn get_gameflow_session(
    state: tauri::State<'_, AppState>,
    live_state: tauri::State<'_, live_client::LiveGameState>,
) -> Result<Value, String> {
    let session = get_lcu_response(&state, "lol-gameflow/v1/session").await?;
    let lobby = if game_mode::needs_lobby_fallback(&session) {
        get_lcu_response(&state, "lol-lobby/v2/lobby").await.ok()
    } else {
        None
    };

    let mut local_id = {
        let guard = state.local_summoner.lock().await;
        guard.clone()
    };
    let existing_trio = live_state.get_arena_trio().await;

    // Lazily populate local summoner identity only when entering an Arena session without cache.
    let preview = game_mode::enrich_gameflow_session_with_arena_context(
        session.clone(),
        lobby.as_ref(),
        local_id.as_ref(),
        existing_trio.as_ref(),
    );
    let preview_mode = preview
        .get("modeMeta")
        .and_then(|m| m.get("resolvedMode"))
        .and_then(Value::as_str)
        .and_then(|s| match s {
            "sr" => Some(game_mode::AppGameMode::Sr),
            "aram" => Some(game_mode::AppGameMode::Aram),
            "arena" => Some(game_mode::AppGameMode::Arena),
            "unsupported" => Some(game_mode::AppGameMode::Unsupported),
            _ => None,
        });

    let enriched = if preview_mode == Some(game_mode::AppGameMode::Arena) && local_id.is_none() {
        if let Ok(sum_val) = get_lcu_response(&state, "lol-summoner/v1/current-summoner").await {
            if let Some(fetched) = game_mode::LocalSummonerIdentity::from_lcu_value(&sum_val) {
                let mut guard = state.local_summoner.lock().await;
                *guard = Some(fetched.clone());
                local_id = Some(fetched);
            }
        }
        game_mode::enrich_gameflow_session_with_arena_context(
            session,
            lobby.as_ref(),
            local_id.as_ref(),
            existing_trio.as_ref(),
        )
    } else {
        preview
    };

    let phase = enriched.get("phase").and_then(Value::as_str);
    let clear_trio = matches!(
        phase,
        None | Some("None") | Some("Lobby") | Some("Matchmaking") | Some("ReadyCheck")
    );
    let trio = enriched
        .get("arenaTrio")
        .cloned()
        .and_then(|v| serde_json::from_value::<game_mode::ArenaTrioMeta>(v).ok());
    live_state
        .set_lcu_mode_and_trio(preview_mode, trio, clear_trio)
        .await;

    Ok(enriched)
}

#[tauri::command]
async fn get_eog_stats_block(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    let eog = get_lcu_response(&state, "lol-end-of-game/v1/eog-stats-block").await?;
    let local_id = {
        let guard = state.local_summoner.lock().await;
        guard.clone()
    };
    Ok(game_mode::enrich_eog_stats_block(eog, local_id.as_ref()))
}

#[tauri::command]
async fn get_match_history(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(
        &state,
        "lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=9",
    )
    .await
}

#[tauri::command]
async fn get_match_details(
    state: tauri::State<'_, AppState>,
    game_id: u64,
) -> Result<Value, String> {
    if game_id == 0 {
        return Ok(Value::Null);
    }
    get_lcu_response(&state, &format!("lol-match-history/v1/games/{game_id}")).await
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for &b in input.as_bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => break,
            b' ' | b'\n' | b'\r' | b'\t' => continue,
            _ => return Err("Invalid base64 payload".to_owned()),
        };

        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }

    Ok(out)
}

#[cfg(target_os = "windows")]
mod win_png {
    use std::ffi::c_void;
    use std::ptr;
    use std::thread;
    use std::time::Duration;

    const GMEM_MOVEABLE: u32 = 0x0002;
    const CF_DIB: u32 = 8;
    const OFN_OVERWRITEPROMPT: u32 = 0x00000002;
    const OFN_NOCHANGEDIR: u32 = 0x00000008;
    const OFN_PATHMUSTEXIST: u32 = 0x00000800;

    #[repr(C)]
    struct OpenFileNameW {
        l_struct_size: u32,
        hwnd_owner: *mut c_void,
        h_instance: *mut c_void,
        lpstr_filter: *const u16,
        lpstr_custom_filter: *mut u16,
        n_max_cust_filter: u32,
        n_filter_index: u32,
        lpstr_file: *mut u16,
        n_max_file: u32,
        lpstr_file_title: *mut u16,
        n_max_file_title: u32,
        lpstr_initial_dir: *const u16,
        lpstr_title: *const u16,
        flags: u32,
        n_file_offset: u16,
        n_file_extension: u16,
        lpstr_def_ext: *const u16,
        l_cust_data: isize,
        lpfn_hook: *const c_void,
        lp_template_name: *const u16,
        pv_reserved: *mut c_void,
        dw_reserved: u32,
        flags_ex: u32,
    }

    #[cfg(target_arch = "x86_64")]
    const _: () = assert!(std::mem::size_of::<OpenFileNameW>() == 152);

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(h_wnd_new_owner: *mut c_void) -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(u_format: u32, h_mem: *mut c_void) -> *mut c_void;
        fn CloseClipboard() -> i32;
        fn RegisterClipboardFormatW(lpsz_format: *const u16) -> u32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> *mut c_void;
        fn GlobalLock(h_mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(h_mem: *mut c_void) -> i32;
        fn GlobalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetSaveFileNameW(lpofn: *mut OpenFileNameW) -> i32;
    }

    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe {
                CloseClipboard();
            }
        }
    }

    unsafe fn set_clipboard_bytes(format: u32, bytes: &[u8]) -> Result<(), String> {
        let h_mem = GlobalAlloc(GMEM_MOVEABLE, bytes.len());
        if h_mem.is_null() {
            return Err("GlobalAlloc failed for clipboard image".to_owned());
        }

        let locked = GlobalLock(h_mem);
        if locked.is_null() {
            GlobalFree(h_mem);
            return Err("GlobalLock failed for clipboard image".to_owned());
        }

        ptr::copy_nonoverlapping(bytes.as_ptr(), locked as *mut u8, bytes.len());
        GlobalUnlock(h_mem);

        if SetClipboardData(format, h_mem).is_null() {
            GlobalFree(h_mem);
            return Err("SetClipboardData failed".to_owned());
        }

        Ok(())
    }

    fn build_cf_dib(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
        let expected_len = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| "Image dimensions overflow".to_owned())?;
        if rgba.len() != expected_len {
            return Err("RGBA byte length does not match dimensions".to_owned());
        }

        let mut dib = Vec::with_capacity(40 + expected_len);
        dib.extend_from_slice(&40u32.to_le_bytes()); // biSize
        dib.extend_from_slice(&(width as i32).to_le_bytes()); // biWidth
        dib.extend_from_slice(&(height as i32).to_le_bytes()); // biHeight > 0 => bottom-up
        dib.extend_from_slice(&1u16.to_le_bytes()); // biPlanes
        dib.extend_from_slice(&32u16.to_le_bytes()); // biBitCount
        dib.extend_from_slice(&0u32.to_le_bytes()); // biCompression = BI_RGB
        dib.extend_from_slice(&(expected_len as u32).to_le_bytes()); // biSizeImage
        dib.extend_from_slice(&0i32.to_le_bytes()); // biXPelsPerMeter
        dib.extend_from_slice(&0i32.to_le_bytes()); // biYPelsPerMeter
        dib.extend_from_slice(&0u32.to_le_bytes()); // biClrUsed
        dib.extend_from_slice(&0u32.to_le_bytes()); // biClrImportant

        let row_bytes = (width as usize) * 4;
        for y in (0..height as usize).rev() {
            let row = &rgba[y * row_bytes..(y + 1) * row_bytes];
            for px in row.chunks_exact(4) {
                dib.push(px[2]); // B
                dib.push(px[1]); // G
                dib.push(px[0]); // R
                dib.push(px[3]); // A
            }
        }

        Ok(dib)
    }

    pub fn copy_png_and_dib(
        png: &[u8],
        rgba: &[u8],
        width: u32,
        height: u32,
    ) -> Result<(), String> {
        let dib = build_cf_dib(rgba, width, height)?;

        let mut opened = false;
        for _ in 0..6 {
            if unsafe { OpenClipboard(ptr::null_mut()) } != 0 {
                opened = true;
                break;
            }
            thread::sleep(Duration::from_millis(15));
        }
        if !opened {
            return Err("Could not open Windows clipboard".to_owned());
        }

        let _guard = ClipboardGuard;
        unsafe {
            if EmptyClipboard() == 0 {
                return Err("Could not clear Windows clipboard".to_owned());
            }

            set_clipboard_bytes(CF_DIB, &dib)?;

            let png_name: Vec<u16> = "PNG\0".encode_utf16().collect();
            let png_fmt = RegisterClipboardFormatW(png_name.as_ptr());
            if png_fmt != 0 {
                let _ = set_clipboard_bytes(png_fmt, png);
            }
        }

        Ok(())
    }

    pub fn prompt_save_png(default_filename: &str) -> Result<Option<String>, String> {
        let sanitized: String = default_filename
            .chars()
            .map(|c| match c {
                '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
                c if c.is_control() => '-',
                c => c,
            })
            .collect();
        let initial_name = if sanitized.to_ascii_lowercase().ends_with(".png") {
            sanitized
        } else {
            format!("{sanitized}.png")
        };

        let mut file_buf = vec![0u16; 1024];
        for (i, unit) in initial_name.encode_utf16().take(file_buf.len() - 1).enumerate() {
            file_buf[i] = unit;
        }

        let filter: Vec<u16> = "PNG Image (*.png)\0*.png\0All Files (*.*)\0*.*\0\0"
            .encode_utf16()
            .collect();
        let title: Vec<u16> = "Save Draft Card as PNG\0".encode_utf16().collect();
        let def_ext: Vec<u16> = "png\0".encode_utf16().collect();

        let mut ofn = OpenFileNameW {
            l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
            hwnd_owner: ptr::null_mut(),
            h_instance: ptr::null_mut(),
            lpstr_filter: filter.as_ptr(),
            lpstr_custom_filter: ptr::null_mut(),
            n_max_cust_filter: 0,
            n_filter_index: 1,
            lpstr_file: file_buf.as_mut_ptr(),
            n_max_file: file_buf.len() as u32,
            lpstr_file_title: ptr::null_mut(),
            n_max_file_title: 0,
            lpstr_initial_dir: ptr::null(),
            lpstr_title: title.as_ptr(),
            flags: OFN_OVERWRITEPROMPT | OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST,
            n_file_offset: 0,
            n_file_extension: 0,
            lpstr_def_ext: def_ext.as_ptr(),
            l_cust_data: 0,
            lpfn_hook: ptr::null(),
            lp_template_name: ptr::null(),
            pv_reserved: ptr::null_mut(),
            dw_reserved: 0,
            flags_ex: 0,
        };

        let ok = unsafe { GetSaveFileNameW(&mut ofn) };
        if ok == 0 {
            return Ok(None);
        }

        let nul_pos = file_buf.iter().position(|&c| c == 0).unwrap_or(file_buf.len());
        let selected = String::from_utf16_lossy(&file_buf[..nul_pos]);
        if selected.trim().is_empty() {
            return Ok(None);
        }

        Ok(Some(selected))
    }
}

#[tauri::command]
async fn copy_png_to_clipboard(
    png_base64: String,
    rgba_base64: String,
    width: u32,
    height: u32,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let png = decode_base64(&png_base64)?;
        let rgba = decode_base64(&rgba_base64)?;
        tauri::async_runtime::spawn_blocking(move || {
            win_png::copy_png_and_dib(&png, &rgba, width, height)
        })
        .await
        .map_err(|e| format!("Clipboard task failed: {e}"))?
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (png_base64, rgba_base64, width, height);
        Err("Native Windows clipboard is unavailable on this platform".to_owned())
    }
}

#[tauri::command]
async fn save_png_file(
    png_base64: String,
    default_filename: String,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let png = decode_base64(&png_base64)?;
        tauri::async_runtime::spawn_blocking(move || {
            let Some(path) = win_png::prompt_save_png(&default_filename)? else {
                return Ok(None);
            };
            std::fs::write(&path, &png).map_err(|e| format!("Failed to write PNG: {e}"))?;
            Ok(Some(path))
        })
        .await
        .map_err(|e| format!("Save PNG task failed: {e}"))?
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (png_base64, default_filename);
        Err("Native Windows save dialog is unavailable on this platform".to_owned())
    }
}

#[tauri::command]
async fn open_external_url(
    #[allow(unused_variables)] app: tauri::AppHandle,
    url: String,
) -> Result<(), String> {
    if (!url.starts_with("https://") && !url.starts_with("http://"))
        || url.len() > 2048
        || url.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("Only valid http/https URLs are allowed".to_owned());
    }

    // Launch completely out-of-process on Windows via rundll32 FileProtocolHandler
    // so in-process ShellExecuteExW COM/DDE calls cannot deadlock WebView2.
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            Command::new("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", &url])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
                .spawn()
                .map(|_| ())
                .map_err(|e| format!("Failed to open URL: {e}"))
        })
        .await
        .map_err(|e| format!("URL opener task failed: {e}"))?
    }

    #[cfg(not(target_os = "windows"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            app.opener()
                .open_url(url, None::<&str>)
                .map_err(|e| format!("Failed to open URL: {e}"))
        })
        .await
        .map_err(|e| format!("URL opener task failed: {e}"))?
    }
}

fn main() {
    let client = Client::builder()
        .danger_accept_invalid_certs(true)
        .connect_timeout(Duration::from_secs(2))
        .timeout(Duration::from_secs(4))
        .build()
        .expect("Could not build client");

    let state = AppState {
        lcu_data: Mutex::new(None),
        local_summoner: Mutex::new(None),
        summoner_cache: Mutex::new(HashMap::new()),
        client,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .manage(live_client::LiveGameState::new())
        .setup(|app| {
            live_client::spawn_live_game_poller(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_champ_select_session,
            get_current_summoner,
            get_pickable_champion_ids,
            get_gameflow_session,
            get_eog_stats_block,
            get_match_history,
            get_match_details,
            copy_png_to_clipboard,
            save_png_file,
            open_external_url,
            mastery::lookup_mastery_account,
            mastery::fetch_current_summoner_mastery,
            mastery::fetch_mastery_by_puuid,
            runes::import_rune_page,
            live_client::get_live_game_snapshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
