use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{execute_lcu_request, mastery::map_lcu_error, AppState};

pub(crate) const DEFAULT_RUNE_PAGE_NAME: &str = "Shakedown Runes";
const REQUIRED_PERK_COUNT: usize = 9;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRunePageRequest {
    pub name: String,
    pub primary_style_id: u32,
    pub sub_style_id: u32,
    pub selected_perk_ids: Vec<u32>,
    #[serde(default)]
    pub preferred_replace_page_id: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRunePageResponse {
    pub page_id: u64,
    pub page_name: String,
    pub replaced_page_id: Option<u64>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct LcuRunePage {
    pub id: u64,
    pub name: String,
    pub is_deletable: bool,
    pub is_editable: bool,
    pub current: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ValidatedRunePageRequest {
    pub name: String,
    pub primary_style_id: u32,
    pub sub_style_id: u32,
    pub selected_perk_ids: Vec<u32>,
    pub preferred_replace_page_id: Option<u64>,
}

pub(crate) fn sanitize_rune_page_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_whitespace() || !c.is_control())
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        DEFAULT_RUNE_PAGE_NAME.to_owned()
    } else {
        collapsed
    }
}

pub(crate) fn validate_import_request(
    request: &ImportRunePageRequest,
) -> Result<ValidatedRunePageRequest, String> {
    if request.primary_style_id == 0 || request.sub_style_id == 0 {
        return Err("Invalid rune style IDs.".to_owned());
    }
    if request.selected_perk_ids.len() != REQUIRED_PERK_COUNT {
        return Err(format!(
            "Rune page must contain exactly {REQUIRED_PERK_COUNT} selected perks."
        ));
    }
    if request.selected_perk_ids.iter().any(|&id| id == 0) {
        return Err("Rune page contains an invalid perk ID.".to_owned());
    }

    Ok(ValidatedRunePageRequest {
        name: sanitize_rune_page_name(&request.name),
        primary_style_id: request.primary_style_id,
        sub_style_id: request.sub_style_id,
        selected_perk_ids: request.selected_perk_ids.clone(),
        preferred_replace_page_id: request.preferred_replace_page_id.filter(|&id| id > 0),
    })
}

pub(crate) fn parse_lcu_rune_pages(val: &Value) -> Vec<LcuRunePage> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };
    arr.iter()
        .filter(|item| item.is_object())
        .filter_map(|item| serde_json::from_value::<LcuRunePage>(item.clone()).ok())
        .filter(|page| page.id > 0)
        .collect()
}

pub(crate) fn extract_owned_page_count(val: &Value) -> Option<usize> {
    val.get("ownedPageCount")
        .and_then(Value::as_u64)
        .map(|n| n as usize)
}

/// Deterministically chooses which existing LCU rune page to delete before creating the new page.
/// Only pages with `is_deletable == true` are ever eligible (Riot preset pages are never touched).
pub(crate) fn select_page_to_replace(
    pages: &[LcuRunePage],
    owned_page_count: Option<usize>,
    preferred_replace_page_id: Option<u64>,
) -> Result<Option<u64>, String> {
    let deletable_pages: Vec<&LcuRunePage> = pages
        .iter()
        .filter(|p| p.is_deletable && p.id > 0)
        .collect();

    // Priority 1: Reuse the exact page Shakedown previously created if it is still deletable.
    if let Some(pref_id) = preferred_replace_page_id.filter(|&id| id > 0) {
        if deletable_pages.iter().any(|p| p.id == pref_id) {
            return Ok(Some(pref_id));
        }
    }

    // Priority 2: Create directly when LCU reports an unused custom rune page slot.
    if let Some(owned) = owned_page_count {
        if deletable_pages.len() < owned {
            return Ok(None);
        }
    }

    // Priority 3: All slots full (or inventory unavailable) — replace active deletable page, else last deletable page.
    if let Some(active) = deletable_pages.iter().find(|p| p.current) {
        return Ok(Some(active.id));
    }

    if let Some(last) = deletable_pages.last() {
        return Ok(Some(last.id));
    }

    Err("No editable rune page available in League Client.".to_owned())
}

fn extract_lcu_error_message(status: StatusCode, body: &str, action: &str) -> String {
    if let Ok(json) = serde_json::from_str::<Value>(body) {
        if let Some(msg) = json
            .get("message")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return format!("{action}: {msg}");
        }
    }
    let trimmed = body.trim();
    if trimmed.is_empty() {
        format!("{action} ({status})")
    } else {
        let preview: String = trimmed.chars().take(160).collect();
        format!("{action} ({status}): {preview}")
    }
}

#[tauri::command]
pub(crate) async fn import_rune_page(
    state: tauri::State<'_, AppState>,
    request: ImportRunePageRequest,
) -> Result<ImportRunePageResponse, String> {
    let validated = validate_import_request(&request)?;

    let (pages_status, pages_body) =
        execute_lcu_request(state.inner(), Method::GET, "lol-perks/v1/pages", &[], None)
            .await
            .map_err(map_lcu_error)?;
    if !pages_status.is_success() {
        return Err(extract_lcu_error_message(
            pages_status,
            &pages_body,
            "Failed to read rune pages",
        ));
    }
    let pages_json: Value = serde_json::from_str(&pages_body)
        .map_err(|e| format!("Could not parse rune pages: {e}"))?;
    let pages = parse_lcu_rune_pages(&pages_json);

    // Inventory lookup is fail-soft; absence simply falls through to Priority 3.
    let owned_page_count = match execute_lcu_request(
        state.inner(),
        Method::GET,
        "lol-perks/v1/inventory",
        &[],
        None,
    )
    .await
    {
        Ok((inv_status, inv_body)) if inv_status.is_success() => serde_json::from_str::<Value>(
            &inv_body,
        )
        .ok()
        .and_then(|v| extract_owned_page_count(&v)),
        _ => None,
    };

    let replaced_page_id =
        select_page_to_replace(&pages, owned_page_count, validated.preferred_replace_page_id)?;

    if let Some(replace_id) = replaced_page_id {
        let (del_status, del_body) = execute_lcu_request(
            state.inner(),
            Method::DELETE,
            &format!("lol-perks/v1/pages/{replace_id}"),
            &[],
            None,
        )
        .await
        .map_err(map_lcu_error)?;

        let delete_ok = del_status == StatusCode::OK
            || del_status == StatusCode::NO_CONTENT
            || del_status == StatusCode::NOT_FOUND;
        if !delete_ok {
            return Err(extract_lcu_error_message(
                del_status,
                &del_body,
                "Failed to replace existing rune page",
            ));
        }
    }

    let payload = json!({
        "name": validated.name,
        "primaryStyleId": validated.primary_style_id,
        "subStyleId": validated.sub_style_id,
        "selectedPerkIds": validated.selected_perk_ids,
        "current": true,
    });

    let (post_status, post_body) = execute_lcu_request(
        state.inner(),
        Method::POST,
        "lol-perks/v1/pages",
        &[],
        Some(&payload),
    )
    .await
    .map_err(map_lcu_error)?;

    if !post_status.is_success() {
        return Err(extract_lcu_error_message(
            post_status,
            &post_body,
            "Failed to create rune page",
        ));
    }

    let created_json: Value = serde_json::from_str(&post_body)
        .map_err(|e| format!("Could not parse created rune page: {e}"))?;
    let page_id = created_json
        .get("id")
        .and_then(Value::as_u64)
        .filter(|&id| id > 0)
        .ok_or_else(|| "League Client did not return a rune page ID.".to_owned())?;

    // Best-effort activation in case the client didn't switch immediately via `current: true`.
    let current_page_body = Value::from(page_id);
    let _ = execute_lcu_request(
        state.inner(),
        Method::PUT,
        "lol-perks/v1/currentpage",
        &[],
        Some(&current_page_body),
    )
    .await;

    Ok(ImportRunePageResponse {
        page_id,
        page_name: validated.name,
        replaced_page_id,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn page(id: u64, name: &str, is_deletable: bool, current: bool) -> LcuRunePage {
        LcuRunePage {
            id,
            name: name.to_owned(),
            is_deletable,
            is_editable: is_deletable,
            current,
        }
    }

    fn valid_request() -> ImportRunePageRequest {
        ImportRunePageRequest {
            name: "  Ahri\t - \n Electrocute\x07  ".to_owned(),
            primary_style_id: 8100,
            sub_style_id: 8200,
            selected_perk_ids: vec![8112, 8143, 8138, 8106, 8226, 8236, 5008, 5008, 5001],
            preferred_replace_page_id: None,
        }
    }

    #[test]
    fn validates_and_sanitizes_import_request() {
        let ok = validate_import_request(&valid_request()).unwrap();
        assert_eq!(ok.name, "Ahri - Electrocute");
        assert_eq!(ok.selected_perk_ids.len(), 9);

        let mut empty_name = valid_request();
        empty_name.name = "  \t\x00\x1f\n ".to_owned();
        assert_eq!(
            validate_import_request(&empty_name).unwrap().name,
            DEFAULT_RUNE_PAGE_NAME
        );

        let mut short_perks = valid_request();
        short_perks.selected_perk_ids.pop();
        assert!(validate_import_request(&short_perks).is_err());

        let mut too_many_perks = valid_request();
        too_many_perks.selected_perk_ids.push(5001);
        assert!(validate_import_request(&too_many_perks).is_err());

        let mut zero_perk = valid_request();
        zero_perk.selected_perk_ids[4] = 0;
        assert!(validate_import_request(&zero_perk).is_err());

        let mut zero_primary = valid_request();
        zero_primary.primary_style_id = 0;
        assert!(validate_import_request(&zero_primary).is_err());

        let mut zero_sub = valid_request();
        zero_sub.sub_style_id = 0;
        assert!(validate_import_request(&zero_sub).is_err());
    }

    #[test]
    fn select_page_prefers_previous_shakedown_page_when_deletable() {
        let pages = vec![
            page(1, "Preset", false, true),
            page(10, "Old Shakedown", true, false),
            page(11, "User Page", true, false),
        ];
        // Even with a free slot available (2 < 3), reuse Shakedown's previous page.
        assert_eq!(select_page_to_replace(&pages, Some(3), Some(10)), Ok(Some(10)));
    }

    #[test]
    fn select_page_ignores_missing_or_preset_preferred_id() {
        let pages = vec![
            page(1, "Preset", false, false),
            page(10, "User A", true, false),
            page(11, "User B", true, true),
        ];
        // Preferred points at Riot preset -> ignored; slots full -> active deletable page.
        assert_eq!(select_page_to_replace(&pages, Some(2), Some(1)), Ok(Some(11)));
        // Preferred missing, free slot exists -> create directly.
        assert_eq!(select_page_to_replace(&pages, Some(3), Some(999)), Ok(None));
    }

    #[test]
    fn select_page_returns_none_when_free_slot_exists() {
        let pages = vec![
            page(1, "Preset", false, true),
            page(10, "User A", true, false),
        ];
        assert_eq!(select_page_to_replace(&pages, Some(2), None), Ok(None));
        assert_eq!(select_page_to_replace(&[page(1, "Preset", false, true)], Some(1), None), Ok(None));
    }

    #[test]
    fn select_page_replaces_active_deletable_when_full() {
        let pages = vec![
            page(1, "Preset", false, false),
            page(10, "User A", true, true),
            page(11, "User B", true, false),
        ];
        assert_eq!(select_page_to_replace(&pages, Some(2), None), Ok(Some(10)));
        // Also works when inventory count is unavailable.
        assert_eq!(select_page_to_replace(&pages, None, None), Ok(Some(10)));
    }

    #[test]
    fn select_page_falls_back_to_last_deletable_when_active_is_preset() {
        let pages = vec![
            page(1, "Preset", false, true),
            page(10, "User A", true, false),
            page(11, "User B", true, false),
        ];
        assert_eq!(select_page_to_replace(&pages, Some(2), None), Ok(Some(11)));
    }

    #[test]
    fn select_page_never_selects_preset_pages_and_errors_if_none_available() {
        let presets_only = vec![
            page(1, "Preset 1", false, true),
            page(2, "Preset 2", false, false),
        ];
        assert!(select_page_to_replace(&presets_only, Some(0), Some(1)).is_err());
        assert!(select_page_to_replace(&presets_only, None, Some(2)).is_err());
        assert!(select_page_to_replace(&[], None, None).is_err());
    }

    #[test]
    fn parses_pages_and_inventory_defensively() {
        let pages_val = json!([
            { "id": 51, "name": "Ahri", "isDeletable": true, "current": true },
            { "id": 52 },
            { "id": 0, "name": "Ignored" },
            "bad-entry"
        ]);
        let parsed = parse_lcu_rune_pages(&pages_val);
        assert_eq!(
            parsed,
            vec![
                LcuRunePage {
                    id: 51,
                    name: "Ahri".to_owned(),
                    is_deletable: true,
                    is_editable: false,
                    current: true,
                },
                LcuRunePage {
                    id: 52,
                    name: String::new(),
                    is_deletable: false,
                    is_editable: false,
                    current: false,
                },
            ]
        );
        assert_eq!(extract_owned_page_count(&json!({ "ownedPageCount": 3 })), Some(3));
        assert_eq!(extract_owned_page_count(&json!({})), None);
    }
}
