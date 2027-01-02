#![forbid(unsafe_code)]
//! 산업형 분업 OS(`ProductionDivisionOsController`, 8개 라우트) 순수 Rust 구현.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger::{
    no_store_json, now_ms, require_identity, resolve_production_actor, resolve_work_access,
    BinaryLockRecord, DivisionSliceRecord, ProductionCollaborationLedger,
};

pub(super) const STAGE_CODES: [&str; 9] = ["script", "storyboard", "bg3d", "line", "flat", "shade", "fx", "lettering", "qa_final"];
pub(super) const ROLE_CODES: [&str; 9] = ["pd", "art_director", "writer", "storyboard", "bg3d", "line", "flat", "shade", "finishing_lettering"];
const LAYER_FOLDERS: [&str; 8] = ["00_CONTI", "10_BG3D", "20_LINE", "30_FLAT", "40_SHADE", "50_FX", "60_LETTERING", "99_AD_REDLINE"];
pub(super) const QA_VERDICTS: [&str; 4] = ["approved", "conditional", "retake", "rejected"];
pub(super) const SETTLEMENT_MODELS: [&str; 4] = ["hybrid-base-plus-royalty", "mg-recoup-rs", "per-cut", "flat"];
const TEAM_PRESETS: [&str; 3] = ["solo-plus-bg", "duo-line-color", "studio-9-role"];

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionCollaborationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method == HttpMethod::Delete && segs.len() >= 2 && segs[0] == "locks" {
        check(!req.path.contains("//") && !req.path.contains(".."), "소재 키에 경로 탐색 문자열을 포함할 수 없어요.")?;
        return release_binary_lock(state, ledger, req, ctx, &segs[1..].join("/")).map(Some);
    }
    match (req.method.clone(), segs) {
        (HttpMethod::Post, ["episodes", eid, "slices", "partition"]) => partition_slices(state, ledger, req, ctx, eid).map(Some),
        (HttpMethod::Post, ["slices", sid, "stitch"]) => stitch_slice(state, ledger, req, ctx, sid).map(Some),
        (HttpMethod::Post, ["locks", "acquire"]) => acquire_binary_lock(state, ledger, req, ctx).map(Some),
        (HttpMethod::Post, ["slices", sid, "qa-inspect"]) => inspect_slice_qa(state, ledger, req, ctx, sid).map(Some),
        (HttpMethod::Get, ["projects", pid, "episodes", eid, "slices"]) => list_episode_slices(state, ledger, req, ctx, pid, eid).map_err(super::pg17::private_no_store_err).map(Some),
        (HttpMethod::Get, ["projects", pid, "pipeline-matrix"]) => get_pipeline_matrix(state, ledger, req, ctx, pid).map(Some),
        (HttpMethod::Get, ["projects", pid, "royalty-ledger"]) => get_royalty_ledger(state, ledger, req, ctx, pid).map(Some),
        _ => Ok(None),
    }
}

pub(super) fn check(ok: bool, msg: &str) -> Result<(), ApiError> { if ok { Ok(()) } else { Err(ApiError::bad_request(msg)) } }
pub(super) fn reject_unknown_query(req: &HttpRequest, allowed: &[&str]) -> Result<(), ApiError> { check(!req.query.keys().any(|k| !allowed.contains(&k.as_str())), "허용되지 않은 쿼리 파라미터가 포함되어 있어요.") }
fn de_some_value<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> { Value::deserialize(d).map(Some) }
pub(super) fn cut_range(v: &Value) -> (i64, i64) { (v["cutStart"].as_i64().unwrap_or(0), v["cutEnd"].as_i64().unwrap_or(0)) }
pub(super) fn is_done(v: &Value) -> bool { matches!(v["status"].as_str(), Some("approved" | "stitched")) }
fn default_preset() -> String { "studio-9-role".into() }
fn default_lease_mins() -> i64 { 480 }
fn default_true() -> bool { true }
fn default_ttl_mins() -> i64 { 60 }

struct DivisionAccess { edit: bool, is_pd: bool, is_ad: bool }

fn map_role_type(role_type: &str) -> Option<&'static str> {
    match role_type {
        "producer" => Some("pd"),
        "art-lead" | "editor" | "rights-reviewer" => Some("art_director"),
        "story-lead" | "writer" | "adaptation-writer" | "associate-writer" => Some("writer"),
        "storyboard-artist" => Some("storyboard"),
        "background-artist" | "background-assistant" => Some("bg3d"),
        "line-artist" | "line-assistant" | "associate-artist" | "assistant" | "vendor" => Some("line"),
        "flat-color-assistant" => Some("flat"),
        "colorist" | "shading-assistant" => Some("shade"),
        "letterer" | "lettering-assistant" | "effect-assistant" | "localizer" => Some("finishing_lettering"),
        _ => None,
    }
}

fn resolve_access(state: &CoreState, d: &ProductionCollaborationLedger, project_id: &str, actor_id: &str) -> Result<DivisionAccess, ApiError> {
    let project = d.projects.get(project_id).ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
    let work_id = project["workId"].as_str().ok_or_else(|| ApiError::forbidden("연결된 작품 접근 권한이 없어요."))?;
    let access = resolve_work_access(state, work_id, actor_id).filter(|a| a.view).ok_or_else(|| ApiError::forbidden("프로젝트 접근 권한이 없어요."))?;
    let parties: HashSet<&str> = project["parties"].as_array().into_iter().flatten()
        .filter(|p| p["accountUserId"].as_str() == Some(actor_id) && p["status"].as_str() == Some("active"))
        .filter_map(|p| p["id"].as_str()).collect();
    let mut roles: HashSet<&str> = project["assignments"].as_array().into_iter().flatten()
        .filter(|a| a["status"].as_str() == Some("active") && a["partyId"].as_str().is_some_and(|p| parties.contains(p)))
        .filter_map(|a| a["roleType"].as_str().and_then(map_role_type)).collect();
    if access.manage_members { roles.insert("pd"); }
    Ok(DivisionAccess { edit: access.edit, is_pd: access.manage_members || roles.contains("pd"), is_ad: roles.contains("art_director") })
}

pub(super) fn valid_asset_key(raw: &str) -> Result<String, ApiError> {
    let s = raw.trim();
    let b = s.as_bytes();
    check(!b.is_empty() && b.len() <= 320 && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'/' | b'-')), "유효한 소재 키 형식이 아니에요.")?;
    check(!s.contains("..") && !s.contains("//"), "소재 키에 경로 탐색 문자열을 포함할 수 없어요.")?;
    Ok(s.to_string())
}

pub(super) fn valid_rev_hash(raw: &str) -> Result<String, ApiError> {
    let s = raw.trim();
    let is_lhex = |x: &str| x.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    let ok = (6..=160).contains(&s.len()) && if let Some(h) = s.strip_prefix("sha256:") { h.len() == 64 && is_lhex(h) }
        else if let Some(r) = s.strip_prefix("rev:") { (2..=140).contains(&r.len()) && r.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-')) }
        else { (12..=64).contains(&s.len()) && is_lhex(s) };
    check(ok, "유효한 리비전 해시 형식이 아니에요.")?;
    Ok(s.to_string())
}

pub(super) fn stage_default_role(stage: &str) -> &'static str {
    match stage {
        "script" => "writer", "storyboard" => "storyboard", "bg3d" => "bg3d", "line" => "line",
        "flat" => "flat", "shade" => "shade", "fx" | "lettering" => "finishing_lettering", "qa_final" => "art_director", _ => "line",
    }
}

pub(super) fn studio_no9_terms(role: &str) -> (i64, i64) {
    match role {
        "pd" => (3_000, 200), "art_director" => (3_500, 180), "writer" => (4_500, 250), "storyboard" => (6_000, 200),
        "bg3d" => (7_500, 120), "line" => (12_000, 300), "flat" => (4_500, 80), "shade" => (6_500, 120), "finishing_lettering" => (4_000, 80), _ => (12_000, 300),
    }
}

fn default_folders(stage: &str, preset: &str) -> Vec<String> {
    let list: &[&str] = match (preset, stage) {
        ("solo-plus-bg", "line") => &["00_CONTI", "20_LINE", "30_FLAT", "40_SHADE", "50_FX", "60_LETTERING"],
        ("duo-line-color", "storyboard") => &["00_CONTI", "20_LINE"],
        ("duo-line-color", "line") => &["00_CONTI", "20_LINE", "60_LETTERING"],
        ("solo-plus-bg" | "duo-line-color", "flat" | "shade") => &["30_FLAT", "40_SHADE", "50_FX"],
        ("solo-plus-bg" | "duo-line-color", "fx") => &["50_FX", "60_LETTERING"],
        (_, "script" | "storyboard") => &["00_CONTI"], (_, "bg3d") => &["10_BG3D"], (_, "line") => &["20_LINE"],
        (_, "flat") => &["30_FLAT"], (_, "shade") => &["40_SHADE"], (_, "fx") => &["50_FX"],
        (_, "lettering") => &["60_LETTERING"], (_, "qa_final") => &["99_AD_REDLINE"], _ => &["20_LINE"],
    };
    list.iter().map(|s| (*s).to_string()).collect()
}

pub(super) fn decorate_slice(slice: &Value, total_cuts: i64) -> Value {
    let (s, e) = cut_range(slice);
    let mut o = slice.as_object().cloned().unwrap_or_default();
    o.insert("cutCount".into(), json!(e - s + 1));
    o.insert("contextCutBefore".into(), if s > 1 { json!(s - 1) } else { Value::Null });
    o.insert("contextCutAfter".into(), if e < total_cuts { json!(e + 1) } else { Value::Null });
    Value::Object(o)
}

pub(super) fn coverage_complete(slices: &[Value], total_cuts: i64) -> bool {
    if slices.is_empty() || total_cuts <= 0 { return false; }
    let mut r: Vec<(i64, i64)> = slices.iter().map(cut_range).collect();
    r.sort_by_key(|x| x.0);
    r[0].0 == 1 && r.windows(2).all(|w| w[1].0 == w[0].1 + 1) && r.last().is_some_and(|x| x.1 == total_cuts)
}

// --- 1. POST /api/production/episodes/:episodeId/slices/partition ---

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ExplicitSliceDto {
    id: Option<String>, cut_start: i64, cut_end: i64, assignee_user_id: Option<String>,
    role_code: Option<String>, allowed_folders: Option<Vec<String>>,
    #[serde(default, deserialize_with = "de_some_value")] due_at: Option<Value>, lease_duration_minutes: Option<i64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct PartitionDto {
    project_id: String, stage_code: String, total_cuts: Option<i64>, slice_count: Option<i64>,
    cuts_per_slice: Option<i64>, assignee_user_ids: Option<Vec<String>>, slices: Option<Vec<ExplicitSliceDto>>,
    #[serde(default = "default_preset")] preset: String,
    #[serde(default = "default_lease_mins")] lease_duration_minutes: i64,
    due_at: Option<String>, #[serde(default)] replace_existing: bool,
}

pub(super) type SlicePlan = (String, i64, i64, Vec<String>, Option<String>, String, Option<String>);

pub(super) struct BuiltPlans {
    pub project_id: String,
    pub stage_code: String,
    pub preset: String,
    pub replace_existing: bool,
    pub total_cuts: i64,
    pub plans: Vec<SlicePlan>,
}

pub(super) fn build_plans(ep_id: &str, dto: PartitionDto, now: u64) -> Result<BuiltPlans, ApiError> {
    let pid = require_identity(&dto.project_id, "projectId")?;
    check(STAGE_CODES.contains(&dto.stage_code.as_str()) && TEAM_PRESETS.contains(&dto.preset.as_str())
        && (15..=10_080).contains(&dto.lease_duration_minutes) && dto.due_at.as_deref().is_none_or(|s| parse_iso8601_ms(s).is_some())
        && dto.total_cuts.is_none_or(|n| (1..=10_000).contains(&n)), "분할 요청 파라미터가 올바르지 않아요.")?;
    let def_f = default_folders(&dto.stage_code, &dto.preset);
    let mut plans = Vec::new();
    let total_cuts = if let Some(items) = dto.slices {
        check(!items.is_empty() && items.len() <= 100, "slices 배열이 올바르지 않아요.")?;
        let mut max_end = 0i64;
        for (idx, it) in items.into_iter().enumerate() {
            check((1..=10_000).contains(&it.cut_start) && (it.cut_start..=10_000).contains(&it.cut_end)
                && it.role_code.as_deref().is_none_or(|r| ROLE_CODES.contains(&r))
                && it.lease_duration_minutes.is_none_or(|m| (15..=10_080).contains(&m)), "슬라이스 정의가 올바르지 않아요.")?;
            max_end = max_end.max(it.cut_end);
            let id = match it.id { Some(s) => require_identity(&s, "slice.id")?, None => format!("slice:{ep_id}:{}:{}-{}:{}:{}", dto.stage_code, it.cut_start, it.cut_end, idx + 1, &random_uuid_v4()[..8]) };
            let assignee = it.assignee_user_id.as_deref().map(|s| require_identity(s, "assigneeUserId")).transpose()?;
            let folders = match it.allowed_folders {
                None => def_f.clone(),
                Some(fs) => {
                    check(!fs.is_empty() && fs.len() <= 8 && fs.iter().all(|f| LAYER_FOLDERS.contains(&f.as_str())), "allowedFolders가 올바르지 않아요.")?;
                    let mut u = Vec::new();
                    for f in fs { if !u.contains(&f) { u.push(f); } }
                    u
                }
            };
            let due_at = match it.due_at { None => dto.due_at.clone(), Some(Value::Null) => None, Some(Value::String(s)) if parse_iso8601_ms(&s).is_some() => Some(s), _ => return Err(ApiError::bad_request("slice.dueAt 형식이 올바르지 않아요.")) };
            let lm = it.lease_duration_minutes.unwrap_or(dto.lease_duration_minutes) as u64;
            plans.push((id, it.cut_start, it.cut_end, folders, assignee, format_iso8601_utc(now + lm * 60_000), due_at));
        }
        dto.total_cuts.unwrap_or(max_end)
    } else {
        let total = dto.total_cuts.ok_or_else(|| ApiError::bad_request("직접 슬라이스 목록(slices) 또는 전체 컷 수(totalCuts) 중 하나를 지정해야 해요."))?;
        check(dto.slice_count.is_none_or(|n| (1..=100).contains(&n)) && dto.cuts_per_slice.is_none_or(|n| (1..=1_000).contains(&n)), "분할 수 범위가 올바르지 않아요.")?;
        let mut assignees = Vec::new();
        if let Some(list) = dto.assignee_user_ids {
            check(list.len() <= 100, "assigneeUserIds가 너무 많아요.")?;
            for a in list { assignees.push(require_identity(&a, "assigneeUserId")?); }
        }
        let req_cnt = dto.slice_count.unwrap_or_else(|| if let Some(cps) = dto.cuts_per_slice { (total + cps - 1) / cps } else if !assignees.is_empty() { assignees.len() as i64 } else { total.min(4) });
        let count = req_cnt.clamp(1, total) as usize;
        let (base_sz, rem, lease_iso) = (total / count as i64, (total % count as i64) as usize, format_iso8601_utc(now + (dto.lease_duration_minutes as u64) * 60_000));
        let mut cur = 1i64;
        for idx in 0..count {
            let (cs, ce) = (cur, cur + base_sz + i64::from(idx < rem) - 1);
            cur = ce + 1;
            let assignee = (!assignees.is_empty()).then(|| assignees[idx % assignees.len()].clone());
            plans.push((format!("slice:{ep_id}:{}:{cs}-{ce}:{}:{}", dto.stage_code, idx + 1, &random_uuid_v4()[..8]), cs, ce, def_f.clone(), assignee, lease_iso.clone(), dto.due_at.clone()));
        }
        total
    };
    for (_, _, ce, folders, _, _, _) in &plans {
        check(*ce <= total_cuts, "슬라이스 종료 컷이 회차 총 컷 수를 초과할 수 없어요.")?;
        check(dto.stage_code == "qa_final" || !folders.iter().any(|f| f == "99_AD_REDLINE"), "99_AD_REDLINE 폴더 쓰기 권위는 qa_final 공정에서만 부여할 수 있어요.")?;
    }
    Ok(BuiltPlans {
        project_id: pid,
        stage_code: dto.stage_code,
        preset: dto.preset,
        replace_existing: dto.replace_existing,
        total_cuts,
        plans,
    })
}

fn partition_slices(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_eid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let ep_id = require_identity(raw_eid, "episodeId")?;
    let dto: PartitionDto = serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("요청 본문 형식이 올바르지 않아요."))?;
    let (now, now_iso) = (now_ms(), format_iso8601_utc(now_ms()));
    let BuiltPlans {
        project_id: pid,
        stage_code: stage,
        preset,
        replace_existing: replace,
        total_cuts,
        plans,
    } = build_plans(&ep_id, dto, now)?;
    let result = run_ledger(state, ledger, false, |d| {
        let access = resolve_access(state, d, &pid, &actor.id)?;
        if !access.is_pd && !access.is_ad { return Err(ApiError::forbidden("컷 슬라이스 분할은 PD 또는 AD 권한이 필요해요.")); }
        let preserved: Vec<Value> = d.division_slices.values()
            .filter(|s| s.project_id == pid && s.episode_id == ep_id && s.stage_code == stage && (!replace || is_done(&s.data)))
            .map(|s| s.data.clone()).collect();
        let (mut overlaps, mut sorted) = (Vec::new(), plans.iter().collect::<Vec<_>>());
        sorted.sort_by_key(|p| (p.1, p.2));
        for w in sorted.windows(2) {
            if w[1].1 <= w[0].2 { overlaps.push(json!({"requestedStart": w[1].1, "requestedEnd": w[1].2, "conflictingSliceId": w[0].0, "conflictingStart": w[0].1, "conflictingEnd": w[0].2})); }
        }
        for p in &plans {
            for cur in &preserved {
                let (cs, ce) = cut_range(cur);
                if p.1 <= ce && cs <= p.2 { overlaps.push(json!({"requestedStart": p.1, "requestedEnd": p.2, "conflictingSliceId": cur["id"].as_str().unwrap_or(""), "conflictingStart": cs, "conflictingEnd": ce})); }
            }
        }
        if !overlaps.is_empty() { return Err(ApiError::conflict("cut_slice_overlap", "요청한 컷 범위가 기존 또는 다른 슬라이스와 겹쳐요.", Some(json!({"overlaps": overlaps})))); }
        if replace { d.division_slices.retain(|_, s| !(s.project_id == pid && s.episode_id == ep_id && s.stage_code == stage && !is_done(&s.data))); }
        let mut saved = Vec::with_capacity(plans.len());
        for (id, cs, ce, folders, assignee, lease_exp, due_at) in &plans {
            let val = json!({"id": id, "projectId": pid, "episodeId": ep_id, "stageCode": stage, "cutStart": cs, "cutEnd": ce, "allowedFolders": folders, "assigneeUserId": assignee, "status": "assigned", "leaseExpiresAt": lease_exp, "latestRevHash": Value::Null, "dueAt": due_at, "updatedAt": now_iso});
            d.division_slices.insert(id.clone(), DivisionSliceRecord { id: id.clone(), project_id: pid.clone(), episode_id: ep_id.clone(), stage_code: stage.clone(), data: val.clone() });
            saved.push(val);
        }
        saved.sort_by_key(|v| cut_range(v).0);
        let stage_slices: Vec<Value> = d.division_slices.values().filter(|s| s.project_id == pid && s.episode_id == ep_id && s.stage_code == stage).map(|s| s.data.clone()).collect();
        let eff_total = stage_slices.iter().map(|s| cut_range(s).1).fold(total_cuts, i64::max);
        Ok(json!({"projectId": pid, "episodeId": ep_id, "stageCode": stage, "preset": preset, "totalCuts": eff_total, "coverageComplete": coverage_complete(&stage_slices, eff_total), "slices": saved.iter().map(|s| decorate_slice(s, eff_total)).collect::<Vec<_>>()}))
    })?;
    Ok(no_store_json(201, &result))
}

// --- 2. POST /api/production/slices/:sliceId/stitch ---

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct StitchDto { pub project_id: Option<String>, pub slice_ids: Option<Vec<String>>, #[serde(default = "default_true")] pub stitch_whole_stage: bool, pub expected_total_cuts: Option<i64> }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MasterSliceDigest { pub id: String, pub cut_start: i64, pub cut_end: i64, pub latest_rev_hash: Option<String>, pub allowed_folders: Vec<String> }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MasterDigest { pub project_id: String, pub episode_id: String, pub stage_code: String, pub slices: Vec<MasterSliceDigest> }

fn stitch_slice(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_sid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let slice_id = require_identity(raw_sid, "sliceId")?;
    let dto: StitchDto = serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("합본 요청 본문이 올바르지 않아요."))?;
    let filter_pid = dto.project_id.as_deref().map(|p| require_identity(p, "projectId")).transpose()?;
    check(dto.expected_total_cuts.is_none_or(|n| (1..=10_000).contains(&n)), "expectedTotalCuts 범위가 올바르지 않아요.")?;
    let ids_opt = dto.slice_ids.map(|list| {
        check(!list.is_empty() && list.len() <= 200, "sliceIds 배열이 올바르지 않아요.")?;
        let mut u = Vec::new();
        for s in list { let id = require_identity(&s, "sliceId")?; if !u.contains(&id) { u.push(id); } }
        Ok::<_, ApiError>(u)
    }).transpose()?;
    let result = run_ledger(state, ledger, false, |d| {
        let anchor = d.division_slices.get(&slice_id).cloned().ok_or_else(|| ApiError::not_found("합본 대상 컷 슬라이스를 찾을 수 없어요."))?;
        if filter_pid.as_deref().is_some_and(|p| p != anchor.project_id) { return Err(ApiError::not_found("해당 프로젝트에서 컷 슬라이스를 찾을 수 없어요.")); }
        let access = resolve_access(state, d, &anchor.project_id, &actor.id)?;
        if !access.is_pd && !access.is_ad { return Err(ApiError::forbidden("마스터 원고 합본은 PD 또는 AD 권한이 필요해요.")); }
        let mut targets: Vec<DivisionSliceRecord> = if let Some(ref ids) = ids_opt {
            check(ids.contains(&slice_id), "요청 경로의 sliceId가 sliceIds 목록에 포함되어야 해요.")?;
            let mut list = Vec::with_capacity(ids.len());
            for id in ids {
                let rec = d.division_slices.get(id).cloned().ok_or_else(|| ApiError::not_found("지정한 슬라이스 중 존재하지 않는 항목이 있어요."))?;
                check(rec.project_id == anchor.project_id && rec.episode_id == anchor.episode_id && rec.stage_code == anchor.stage_code, "같은 프로젝트·회차·공정의 슬라이스만 함께 합본할 수 있어요.")?;
                list.push(rec);
            }
            list
        } else if dto.stitch_whole_stage {
            d.division_slices.values().filter(|s| s.project_id == anchor.project_id && s.episode_id == anchor.episode_id && s.stage_code == anchor.stage_code).cloned().collect()
        } else { vec![anchor.clone()] };
        targets.sort_by_key(|s| cut_range(&s.data));

        let unapproved: Vec<String> = targets.iter().filter(|s| !is_done(&s.data)).map(|s| s.id.clone()).collect();
        let missing_rev: Vec<String> = targets.iter().filter(|s| s.data["latestRevHash"].as_str().map(str::trim).unwrap_or("").is_empty()).map(|s| s.id.clone()).collect();
        let (mut overlapping, mut missing_ranges) = (Vec::new(), Vec::new());
        if !targets.is_empty() {
            if dto.expected_total_cuts.is_some() && cut_range(&targets[0].data).0 > 1 { missing_ranges.push(json!({"start": 1, "end": cut_range(&targets[0].data).0 - 1})); }
            for w in targets.windows(2) {
                let ((_, pe), (cs, _)) = (cut_range(&w[0].data), cut_range(&w[1].data));
                if cs <= pe { overlapping.push(json!({"firstId": w[0].id, "secondId": w[1].id})); }
                else if cs > pe + 1 { missing_ranges.push(json!({"start": pe + 1, "end": cs - 1})); }
            }
            if let Some(exp) = dto.expected_total_cuts {
                let last_e = cut_range(&targets[targets.len() - 1].data).1;
                if last_e < exp { missing_ranges.push(json!({"start": last_e + 1, "end": exp})); }
            }
        }
        if targets.is_empty() || !unapproved.is_empty() || !missing_rev.is_empty() || !overlapping.is_empty() || !missing_ranges.is_empty() {
            return Err(ApiError::conflict("slice_stitch_precondition_failed", "미승인·리비전 누락·컷 누락 또는 겹침이 있어 마스터 원고를 합본할 수 없어요.",
                Some(json!({"unapprovedSliceIds": unapproved, "missingRevisionSliceIds": missing_rev, "missingCutRanges": missing_ranges, "overlappingSlices": overlapping}))));
        }
        let already = targets.iter().all(|s| s.data["status"].as_str() == Some("stitched"));
        let digest = MasterDigest {
            project_id: anchor.project_id.clone(), episode_id: anchor.episode_id.clone(), stage_code: anchor.stage_code.clone(),
            slices: targets.iter().map(|s| {
                let (cs, ce) = cut_range(&s.data);
                let mut f: Vec<String> = s.data["allowedFolders"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect();
                f.sort();
                MasterSliceDigest { id: s.id.clone(), cut_start: cs, cut_end: ce, latest_rev_hash: s.data["latestRevHash"].as_str().map(str::to_string), allowed_folders: f }
            }).collect(),
        };
        let hash = format!("sha256:{}", sha256_hex(serde_json::to_string(&digest).unwrap_or_default().as_bytes()));
        let now_iso = format_iso8601_utc(now_ms());
        if !already {
            for s in &mut targets {
                if let Some(rec) = d.division_slices.get_mut(&s.id) {
                    if let Some(o) = rec.data.as_object_mut() { o.insert("status".into(), json!("stitched")); o.insert("updatedAt".into(), json!(now_iso)); }
                    s.data = rec.data.clone();
                }
            }
        }
        let total_cuts: i64 = targets.iter().map(|s| { let (cs, ce) = cut_range(&s.data); ce - cs + 1 }).sum();
        let res = json!({
            "projectId": anchor.project_id, "episodeId": anchor.episode_id, "stageCode": anchor.stage_code, "masterManuscriptHash": hash, "totalCuts": total_cuts,
            "cutRange": { "start": cut_range(&targets[0].data).0, "end": cut_range(&targets[targets.len() - 1].data).1 },
            "stitchedSliceIds": targets.iter().map(|s| s.id.clone()).collect::<Vec<_>>(), "alreadyStitched": already, "stitchedAt": now_iso,
            "manifest": targets.iter().map(|s| { let (cs, ce) = cut_range(&s.data); json!({"sliceId": s.id, "cutStart": cs, "cutEnd": ce, "latestRevHash": s.data["latestRevHash"], "allowedFolders": s.data["allowedFolders"]}) }).collect::<Vec<_>>(),
        });
        d.division_stitched.insert(format!("{}:{}:{}", anchor.project_id, anchor.episode_id, anchor.stage_code), res.clone());
        Ok(res)
    })?;
    Ok(no_store_json(201, &result))
}

// --- 3 & 4. Binary Locks ---

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct AcquireLockDto { pub project_id: String, pub asset_key: String, pub lock_reason: String, #[serde(default = "default_ttl_mins")] pub ttl_minutes: i64, #[serde(default)] pub force_takeover: bool }

fn acquire_binary_lock(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let dto: AcquireLockDto = serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("잠금 요청 본문이 올바르지 않아요."))?;
    let (pid, asset_key, reason) = (require_identity(&dto.project_id, "projectId")?, valid_asset_key(&dto.asset_key)?, dto.lock_reason.trim().to_string());
    check(!reason.is_empty() && reason.chars().count() <= 500 && (5..=1_440).contains(&dto.ttl_minutes), "잠금 사유 또는 TTL이 올바르지 않아요.")?;
    let result = run_ledger(state, ledger, false, |d| {
        let access = resolve_access(state, d, &pid, &actor.id)?;
        if !access.edit { return Err(ApiError::forbidden("바이너리 소재 체크아웃은 편집 권한이 필요해요.")); }
        if dto.force_takeover && !access.is_pd { return Err(ApiError::forbidden("활성 잠금 강제 회수는 PD 권한이 필요해요.")); }
        let now = now_ms();
        let lock_key = format!("{pid}:{asset_key}");
        let (mut renewed, mut evicted, mut expired) = (false, None, None);
        if let Some(ex) = d.division_locks.get(&lock_key).cloned() {
            if ex.expires_at_ms <= now { expired = Some(ex.holder_user_id); }
            else if ex.holder_user_id == actor.id && ex.project_id == pid { renewed = true; }
            else if dto.force_takeover { evicted = Some(ex.holder_user_id); }
            else { return Err(ApiError::conflict("binary_lock_conflict", "다른 작업자가 해당 바이너리 소재를 단독 체크아웃 중이에요.", Some(json!({"assetKey": ex.asset_key, "holderUserId": ex.holder_user_id, "lockReason": ex.lock_reason, "expiresAt": ex.expires_at})))); }
            d.division_locks.remove(&lock_key);
        }
        let exp_ms = now + (dto.ttl_minutes as u64) * 60_000;
        let fmt = asset_key.rsplit_once('.').filter(|(_, e)| !e.is_empty()).map_or_else(|| "binary".into(), |(_, e)| e.to_ascii_lowercase());
        let rec = BinaryLockRecord { project_id: pid.clone(), asset_key: asset_key.clone(), asset_format: fmt.clone(), holder_user_id: actor.id.clone(), lock_reason: reason, acquired_at: format_iso8601_utc(now), expires_at: format_iso8601_utc(exp_ms), expires_at_ms: exp_ms };
        let lock_val = json!({"assetKey": rec.asset_key, "projectId": rec.project_id, "holderUserId": rec.holder_user_id, "lockReason": rec.lock_reason, "lockedAt": rec.acquired_at, "expiresAt": rec.expires_at});
        d.division_locks.insert(lock_key, rec);
        Ok(json!({"lock": lock_val, "assetFormat": fmt, "renewed": renewed, "evictedPreviousHolder": evicted, "expiredPreviousHolder": expired}))
    })?;
    Ok(no_store_json(201, &result))
}

fn release_binary_lock(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_key: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let asset_key = valid_asset_key(raw_key)?;
    reject_unknown_query(req, &["projectId", "force"])?;
    let filter_pid = req.query_first("projectId").map(|v| require_identity(v, "projectId")).transpose()?;
    let force_opt = match req.query_first("force") { None => None, Some("true") => Some(true), Some("false") => Some(false), _ => return Err(ApiError::bad_request("force 쿼리는 true 또는 false여야 해요.")) };
    let result = run_ledger(state, ledger, false, |d| {
        let (key, ex, access) = if let Some(ref p) = filter_pid {
            let access = resolve_access(state, d, p, &actor.id)?;
            let key = format!("{p}:{asset_key}");
            let ex = d.division_locks.get(&key).cloned().ok_or_else(|| ApiError::not_found("해당 프로젝트에서 소재 잠금을 찾을 수 없어요."))?;
            (key, ex, access)
        } else {
            let matches: Vec<(String, BinaryLockRecord, DivisionAccess)> = d.division_locks.iter()
                .filter(|(_, l)| l.asset_key == asset_key)
                .filter_map(|(k, l)| resolve_access(state, d, &l.project_id, &actor.id).ok().map(|acc| (k.clone(), l.clone(), acc)))
                .collect();
            let mut it = matches.into_iter();
            let first = it.next().ok_or_else(|| ApiError::not_found("해당 소재의 활성 잠금을 찾을 수 없어요."))?;
            if it.next().is_some() { return Err(ApiError::bad_request("projectId를 함께 지정해 주세요.")); }
            first
        };
        let (now, is_holder) = (now_ms(), ex.holder_user_id == actor.id);
        let is_expired = ex.expires_at_ms <= now;
        if !is_holder {
            if is_expired { if !access.edit && !access.is_pd && !access.is_ad { return Err(ApiError::forbidden("만료된 잠금 정리는 프로젝트 편집 권한이 필요해요.")); } }
            else {
                if !access.is_pd { return Err(ApiError::forbidden("다른 작업자가 보유 중인 잠금은 본인 또는 PD만 회수할 수 있어요.")); }
                if force_opt == Some(false) { return Err(ApiError::conflict("binary_lock_force_required", "타인의 활성 잠금을 해제하려면 force=true 옵션을 허용해야 해요.", Some(json!({"holderUserId": ex.holder_user_id})))); }
            }
        }
        d.division_locks.remove(&key);
        Ok(json!({"released": true, "assetKey": ex.asset_key, "projectId": ex.project_id, "previousHolderUserId": ex.holder_user_id, "forcedByPd": !is_holder && !is_expired && access.is_pd, "expiredReclaim": !is_holder && is_expired, "releasedAt": format_iso8601_utc(now)}))
    })?;
    Ok(no_store_json(200, &result))
}

// --- 5. POST /api/production/slices/:sliceId/qa-inspect ---

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RedlinePointDto { x: f64, y: f64 }

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct RedlineStrokeDto {
    pub id: String, pub cut_number: i64, #[serde(skip_serializing_if = "Option::is_none")] pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub width: Option<f64>, pub points: Vec<RedlinePointDto>,
    #[serde(skip_serializing_if = "Option::is_none")] pub note: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] pub voice_pin_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct QaInspectDto {
    pub project_id: Option<String>, pub revision_hash: String, pub palette_drift_max: f64, pub line_width_cv: f64,
    #[serde(default)] pub colorscript_mood_drift: f64, pub mobile375_ok: bool, pub rights_bom_ok: bool,
    #[serde(default)] pub redline_strokes: Vec<RedlineStrokeDto>, pub verdict: Option<String>, pub payee_user_id: Option<String>,
    pub role_code: Option<String>, pub settlement_model: Option<String>, pub per_cut_rate_krw: Option<i64>,
    pub royalty_bps: Option<i64>, pub mg_advance_krw: Option<i64>, pub flat_amount_krw: Option<i64>,
}

fn inspect_slice_qa(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_sid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let slice_id = require_identity(raw_sid, "sliceId")?;
    let mut dto: QaInspectDto = serde_json::from_slice(&req.body).map_err(|_| ApiError::bad_request("QA 검수 요청 본문이 올바르지 않아요."))?;
    let filter_pid = dto.project_id.as_deref().map(|p| require_identity(p, "projectId")).transpose()?;
    let rev_hash = valid_rev_hash(&dto.revision_hash)?;
    let payee_opt = dto.payee_user_id.as_deref().map(|p| require_identity(p, "payeeUserId")).transpose()?;
    check(dto.palette_drift_max.is_finite() && (0.0..=200.0).contains(&dto.palette_drift_max) && dto.line_width_cv.is_finite() && (0.0..=10.0).contains(&dto.line_width_cv)
        && dto.colorscript_mood_drift.is_finite() && (0.0..=10.0).contains(&dto.colorscript_mood_drift) && dto.redline_strokes.len() <= 500
        && dto.verdict.as_deref().is_none_or(|v| QA_VERDICTS.contains(&v)) && dto.role_code.as_deref().is_none_or(|r| ROLE_CODES.contains(&r))
        && dto.settlement_model.as_deref().is_none_or(|m| SETTLEMENT_MODELS.contains(&m)) && dto.per_cut_rate_krw.is_none_or(|n| (0..=10_000_000).contains(&n))
        && dto.royalty_bps.is_none_or(|n| (0..=10_000).contains(&n)) && dto.mg_advance_krw.is_none_or(|n| (0..=1_000_000_000_000).contains(&n))
        && dto.flat_amount_krw.is_none_or(|n| (0..=1_000_000_000_000).contains(&n)), "QA 검수 입력 범위를 확인해 주세요.")?;
    for st in &mut dto.redline_strokes {
        st.id = require_identity(&st.id, "stroke.id")?;
        check((1..=10_000).contains(&st.cut_number) && !st.points.is_empty() && st.points.len() <= 2_000
            && st.points.iter().all(|p| p.x.is_finite() && (0.0..=100_000.0).contains(&p.x) && p.y.is_finite() && (0.0..=100_000.0).contains(&p.y))
            && st.color.as_deref().is_none_or(|c| !c.trim().is_empty() && c.trim().chars().count() <= 64)
            && st.width.is_none_or(|w| w.is_finite() && (0.5..=120.0).contains(&w))
            && st.note.as_deref().is_none_or(|n| n.trim().chars().count() <= 1_000)
            && st.voice_pin_url.as_deref().is_none_or(|u| u.trim().len() <= 2_048 && u.trim().starts_with("https://")), "레드라인 스트로크 형식이 올바르지 않아요.")?;
    }
    let (pal_ok, line_ok, mood_ok) = (dto.palette_drift_max <= 3.5, dto.line_width_cv <= 0.18, dto.colorscript_mood_drift <= 0.25);
    let failed: Vec<&str> = [(pal_ok, "palette_drift_exceeded"), (line_ok, "line_width_cv_exceeded"), (mood_ok, "colorscript_mood_drift_exceeded"), (dto.mobile375_ok, "mobile_375_readability_failed"), (dto.rights_bom_ok, "rights_bom_blocked")]
        .into_iter().filter(|(ok, _)| !*ok).map(|(_, code)| code).collect();
    let recommended = if !dto.rights_bom_ok { "rejected" } else if failed.len() >= 2 || !dto.mobile375_ok { "retake" } else if failed.len() == 1 { "conditional" } else { "approved" };
    let verdict = dto.verdict.unwrap_or_else(|| recommended.into());
    let strokes_val = serde_json::to_value(&dto.redline_strokes).unwrap_or(json!([]));

    let result = run_ledger(state, ledger, false, |d| {
        let slice_rec = d.division_slices.get(&slice_id).cloned().ok_or_else(|| ApiError::not_found("검수 대상 컷 슬라이스를 찾을 수 없어요."))?;
        if filter_pid.as_deref().is_some_and(|p| p != slice_rec.project_id) { return Err(ApiError::not_found("해당 프로젝트에서 컷 슬라이스를 찾을 수 없어요.")); }
        let access = resolve_access(state, d, &slice_rec.project_id, &actor.id)?;
        if !access.is_ad && !access.is_pd { return Err(ApiError::forbidden("AD 5종 자동 검수 저장은 AD 또는 PD 권한이 필요해요.")); }
        if verdict == "approved" && !dto.rights_bom_ok {
            return Err(ApiError::new(400, json!({"statusCode": 400, "error": "Bad Request", "code": "rights_bom_approval_blocked", "message": "Rights BOM 미통과 슬라이스는 승인할 수 없어요.", "failedChecks": failed})));
        }
        let prev = slice_rec.data["status"].as_str().unwrap_or("assigned");
        let was_approved = is_done(&slice_rec.data);
        let next_st = match verdict.as_str() { "approved" => if prev == "stitched" { "stitched" } else { "approved" }, "conditional" => "in_qa", _ => "retake" };
        let now_iso = format_iso8601_utc(now_ms());
        let inspection = json!({"id": format!("qa:{}:{}", slice_rec.id, &random_uuid_v4()[..12]), "cutSliceId": slice_rec.id, "revisionHash": rev_hash, "paletteDriftMax": dto.palette_drift_max, "lineWidthCv": dto.line_width_cv, "mobile375Ok": dto.mobile375_ok, "rightsBomOk": dto.rights_bom_ok, "redlineStrokes": strokes_val, "verdict": verdict, "reviewerUserId": actor.id, "createdAt": now_iso});
        d.division_inspections.entry(slice_rec.id.clone()).or_default().push(inspection.clone());
        let updated_slice = {
            let rec = d.division_slices.get_mut(&slice_rec.id).ok_or_else(|| ApiError::not_found("컷 슬라이스 없음"))?;
            if let Some(o) = rec.data.as_object_mut() { o.insert("status".into(), json!(next_st)); o.insert("latestRevHash".into(), json!(rev_hash)); o.insert("updatedAt".into(), json!(now_iso)); }
            rec.data.clone()
        };
        let (mut accrued, mut cuts_added, mut amt_added, mut ledger_entry) = (false, 0i64, 0i64, Value::Null);
        let payee = payee_opt.or_else(|| slice_rec.data["assigneeUserId"].as_str().map(str::to_string));
        if verdict == "approved" && !was_approved {
            if let Some(payee_id) = payee {
                let role = dto.role_code.unwrap_or_else(|| stage_default_role(&slice_rec.stage_code).into());
                let model = dto.settlement_model.unwrap_or_else(|| "hybrid-base-plus-royalty".into());
                let (def_rate, def_bps) = studio_no9_terms(&role);
                let rate = dto.per_cut_rate_krw.unwrap_or(def_rate);
                let bps = dto.royalty_bps.unwrap_or(if matches!(model.as_str(), "per-cut" | "flat") { 0 } else { def_bps });
                let (cs, ce) = cut_range(&slice_rec.data);
                let cuts = ce - cs + 1;
                let base_add = if model == "flat" { dto.flat_amount_krw.unwrap_or(cuts * rate) } else { cuts * rate };
                let mg_add = if model == "mg-recoup-rs" { dto.mg_advance_krw.unwrap_or(0) } else { 0 };
                let entries = d.division_royalties.entry(slice_rec.project_id.clone()).or_default();
                if let Some(ex) = entries.iter_mut().find(|e| e["episodeId"].as_str() == Some(slice_rec.episode_id.as_str()) && e["payeeUserId"].as_str() == Some(payee_id.as_str()) && e["roleCode"].as_str() == Some(role.as_str())) {
                    let nb = if model == "flat" { dto.flat_amount_krw.unwrap_or(ex["baseAmountKrw"].as_i64().unwrap_or(0)) } else { ex["baseAmountKrw"].as_i64().unwrap_or(0) + base_add };
                    let (nc, nm) = (ex["approvedCuts"].as_i64().unwrap_or(0) + cuts, ex["mgBalanceKrw"].as_i64().unwrap_or(0) + mg_add);
                    if let Some(o) = ex.as_object_mut() { o.insert("settlementModel".into(), json!(model)); o.insert("approvedCuts".into(), json!(nc)); o.insert("baseAmountKrw".into(), json!(nb)); o.insert("royaltyBps".into(), json!(bps)); o.insert("mgBalanceKrw".into(), json!(nm)); }
                    ledger_entry = ex.clone();
                } else {
                    let row = json!({"id": format!("ledger:{}:{}:{}:{}", slice_rec.project_id, slice_rec.episode_id, payee_id, role), "projectId": slice_rec.project_id, "episodeId": slice_rec.episode_id, "payeeUserId": payee_id, "roleCode": role, "settlementModel": model, "approvedCuts": cuts, "baseAmountKrw": base_add, "royaltyBps": bps, "mgBalanceKrw": mg_add, "status": "accruing", "settledAt": Value::Null});
                    entries.push(row.clone());
                    ledger_entry = row;
                }
                accrued = true; cuts_added = cuts; amt_added = base_add;
            }
        }
        Ok(json!({
            "inspection": inspection,
            "qaSummary": {"checks": {"paletteDriftOk": pal_ok, "lineWidthCvOk": line_ok, "colorscriptMoodOk": mood_ok, "mobile375Ok": dto.mobile375_ok, "rightsBomOk": dto.rights_bom_ok}, "passedCount": 5 - failed.len(), "totalChecks": 5, "failedChecks": failed, "recommendedVerdict": recommended, "hardBlockedForApproval": !dto.rights_bom_ok},
            "slice": updated_slice,
            "ledgerAccrual": {"accrued": accrued, "cutsAdded": cuts_added, "amountAddedKrw": amt_added, "ledgerEntry": ledger_entry},
        }))
    })?;
    Ok(no_store_json(201, &result))
}

// --- 6. GET /api/production/projects/:projectId/episodes/:episodeId/slices ---

fn list_episode_slices(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_pid: &str, raw_eid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    let episode_id = require_identity(raw_eid, "episodeId")?;
    reject_unknown_query(req, &["stageCode"])?;
    let stage_filter = match req.query_first("stageCode") {
        None => None,
        Some(v) if STAGE_CODES.contains(&v) => Some(v),
        Some(_) => return Err(ApiError::bad_request("stageCode 값이 올바르지 않아요.")),
    };
    let result = run_ledger(state, ledger, true, |d| {
        resolve_access(state, d, &project_id, &actor.id)?;
        let mut rows: Vec<&DivisionSliceRecord> = d.division_slices.values()
            .filter(|s| s.project_id == project_id && s.episode_id == episode_id && stage_filter.is_none_or(|st| s.stage_code == st))
            .collect();
        rows.sort_by(|a, b| {
            (a.stage_code.as_str(), cut_range(&a.data).0, a.id.as_str())
                .cmp(&(b.stage_code.as_str(), cut_range(&b.data).0, b.id.as_str()))
        });
        let slices: Vec<Value> = rows.into_iter().map(|s| s.data.clone()).collect();
        Ok(json!({ "projectId": project_id, "episodeId": episode_id, "slices": slices }))
    })?;
    Ok(no_store_json(200, &result))
}

// --- 7 & 8. Pipeline Matrix & Royalty Ledger ---

pub(super) fn natural_cmp(a: &str, b: &str) -> Ordering {
    let (ab, bb, mut i, mut j) = (a.as_bytes(), b.as_bytes(), 0, 0);
    while i < ab.len() && j < bb.len() {
        if ab[i].is_ascii_digit() && bb[j].is_ascii_digit() {
            let (si, sj) = (i, j);
            while i < ab.len() && ab[i].is_ascii_digit() { i += 1; }
            while j < bb.len() && bb[j].is_ascii_digit() { j += 1; }
            let cmp = a[si..i].parse::<u64>().unwrap_or(0).cmp(&b[sj..j].parse::<u64>().unwrap_or(0));
            if cmp != Ordering::Equal { return cmp; }
        } else {
            if ab[i] != bb[j] { return ab[i].cmp(&bb[j]); }
            i += 1; j += 1;
        }
    }
    ab.len().cmp(&bb.len())
}

fn get_pipeline_matrix(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    reject_unknown_query(req, &["weeks", "episodeIds", "asOf"])?;
    let weeks = match req.query_first("weeks") { None => 5usize, Some(v) => v.parse::<usize>().ok().filter(|n| (1..=12).contains(n)).ok_or_else(|| ApiError::bad_request("weeks는 1~12 사이 정수여야 해요."))? };
    let explicit_eps = req.query_first("episodeIds").map(|v| {
        check(v.trim().len() <= 2_000, "episodeIds 길이 초과")?;
        let mut u = Vec::new();
        for p in v.split(',').map(str::trim).filter(|s| !s.is_empty()) { if !u.iter().any(|x: &String| x == p) { u.push(p.to_string()); } }
        Ok::<_, ApiError>(u)
    }).transpose()?;
    let as_of_ms = match req.query_first("asOf") { None => now_ms() as i64, Some(v) => parse_iso8601_ms(v).ok_or_else(|| ApiError::bad_request("asOf 시각 형식 오류"))? };
    let result = run_ledger(state, ledger, true, |d| {
        resolve_access(state, d, &project_id, &actor.id)?;
        let slices: Vec<&DivisionSliceRecord> = d.division_slices.values().filter(|s| s.project_id == project_id).collect();
        let active_locks = d.division_locks.values().filter(|l| l.project_id == project_id && (l.expires_at_ms as i64) > as_of_ms).count();
        let mut ep_list = match explicit_eps { Some(ref l) if !l.is_empty() => l.clone(), _ => { let mut s: Vec<String> = slices.iter().map(|x| x.episode_id.clone()).collect(); s.sort_by(|a, b| natural_cmp(a, b)); s.dedup(); s } };
        ep_list.truncate(weeks);
        let mut agg: BTreeMap<&str, (usize, usize, usize, usize, BTreeSet<String>)> = STAGE_CODES.iter().map(|&st| (st, (0, 0, 0, 0, BTreeSet::new()))).collect();
        let (mut tot_ov, mut tot_rt, mut tot_ex, mut tot_sl, mut ripple) = (0, 0, 0, 0, 0);
        let mut episodes = Vec::with_capacity(ep_list.len());
        let r4 = |a: i64, b: i64| if b > 0 { ((a as f64 / b as f64) * 10_000.0).round() / 10_000.0 } else { 0.0 };
        for (ep_idx, ep_id) in ep_list.iter().enumerate() {
            let ep_s: Vec<&DivisionSliceRecord> = slices.iter().copied().filter(|s| s.episode_id == *ep_id).collect();
            let (mut ep_c, mut ep_done, mut ep_ov, mut ep_rt) = (0i64, 0i64, 0usize, 0usize);
            let mut cells = Vec::with_capacity(STAGE_CODES.len());
            for st in STAGE_CODES {
                let ss: Vec<&DivisionSliceRecord> = ep_s.iter().copied().filter(|s| s.stage_code == st).collect();
                let (mut tc, mut ac, mut sc, mut op, mut rt, mut ov, mut ex) = (0i64, 0i64, 0i64, 0, 0, 0, 0);
                let (mut dues, mut assignees) = (Vec::new(), Vec::new());
                for s in &ss {
                    let (cs, ce) = cut_range(&s.data);
                    let cnt = ce - cs + 1;
                    tc += cnt;
                    let status = s.data["status"].as_str().unwrap_or("");
                    if is_done(&s.data) { ac += cnt; } else {
                        op += 1;
                        if s.data["dueAt"].as_str().and_then(parse_iso8601_ms).is_some_and(|m| m < as_of_ms) { ov += 1; }
                        if s.data["leaseExpiresAt"].as_str().and_then(parse_iso8601_ms).is_some_and(|m| m < as_of_ms) { ex += 1; }
                    }
                    if status == "stitched" { sc += cnt; }
                    if status == "retake" { rt += 1; }
                    if let Some(due) = s.data["dueAt"].as_str() { dues.push(due.to_string()); }
                    if let Some(a) = s.data["assigneeUserId"].as_str() { if !assignees.iter().any(|x| x == a) { assignees.push(a.to_string()); } }
                }
                dues.sort();
                let cell_st = if ss.is_empty() { "not_started" } else if ss.iter().all(|s| s.data["status"].as_str() == Some("stitched")) { "stitched" } else if ss.iter().all(|s| is_done(&s.data)) { "approved" } else if ov > 0 { "blocked" } else if rt > 0 { "retake" } else { "in_progress" };
                if let Some(a) = agg.get_mut(st) { a.0 += op; a.1 += ov; a.2 += rt; a.3 += ex; if ov > 0 || rt > 0 || ex > 0 { a.4.insert(ep_id.clone()); } }
                ep_c += tc; ep_done += ac; ep_ov += ov; ep_rt += rt; tot_sl += ss.len(); tot_ex += ex;
                cells.push(json!({"stageCode": st, "sliceCount": ss.len(), "totalCuts": tc, "approvedCuts": ac, "stitchedCuts": sc, "retakeCount": rt, "overdueSliceCount": ov, "expiredLeaseCount": ex, "completionRate": r4(ac, tc), "status": cell_st, "earliestDueAt": dues.first(), "assigneeUserIds": assignees}));
            }
            tot_ov += ep_ov; tot_rt += ep_rt;
            if ep_ov > 0 || ep_rt >= 2 { ripple += 1; }
            episodes.push(json!({"episodeId": ep_id, "weekSlot": format!("W+{ep_idx}"), "totalSlices": ep_s.len(), "totalCuts": ep_c, "completedCuts": ep_done, "completionRate": r4(ep_done, ep_c), "overdueCount": ep_ov, "retakeCount": ep_rt, "stages": cells}));
        }
        let (mut bottlenecks, mut any_crit) = (Vec::new(), false);
        for st in STAGE_CODES {
            let (op, ov, rt, ex, eps) = &agg[st];
            let score = ov * 4 + rt * 3 + ex * 2 + op;
            if score == 0 { continue; }
            let sev = if *ov >= 2 || score >= 12 { any_crit = true; "critical" } else if *ov >= 1 || *rt >= 2 || score >= 7 { "high" } else if *rt >= 1 || *ex >= 1 { "medium" } else { "low" };
            let rec = if *ov > 0 { format!("{st} 공정 마감 지연({ov}건) 해소 위해 유휴 작업자 분할 투입 권장") } else if *rt > 0 { format!("{st} 공정 리테이크({rt}건) 집중 발생 — AD 레드라인 피드백 우선 처리 필요") } else if *ex > 0 { format!("{st} 공정 만료 리스({ex}건) 재배정 검토 필요") } else { format!("{st} 공정 진행 슬라이스({op}건) 정상 추적 중") };
            bottlenecks.push((score, json!({"stageCode": st, "severity": sev, "score": score, "openSlices": op, "overdueSlices": ov, "retakeSlices": rt, "expiredLeases": ex, "affectedEpisodes": eps.iter().cloned().collect::<Vec<_>>(), "recommendation": rec})));
        }
        bottlenecks.sort_by_key(|a| std::cmp::Reverse(a.0));
        let health = if tot_ov > 0 || any_crit { "critical" } else if tot_rt > 0 || tot_ex > 0 { "watch" } else { "healthy" };
        Ok(json!({
            "projectId": project_id, "generatedAt": format_iso8601_utc(as_of_ms.max(0) as u64), "windowWeeks": weeks, "stages": STAGE_CODES, "episodes": episodes,
            "bottlenecks": bottlenecks.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
            "riskSummary": {"overallHealth": health, "totalEpisodes": ep_list.len(), "totalSlices": tot_sl, "overdueSlices": tot_ov, "retakeSlices": tot_rt, "expiredLeases": tot_ex, "delayRippleRiskEpisodes": ripple, "activeLocksCount": active_locks},
        }))
    })?;
    Ok(no_store_json(200, &result))
}

pub(super) fn parse_q_i64(req: &HttpRequest, key: &str, default: i64, max: i64) -> Result<i64, ApiError> {
    match req.query_first(key) { None => Ok(default), Some(v) => v.parse::<i64>().ok().filter(|n| (0..=max).contains(n)).ok_or_else(|| ApiError::bad_request(&format!("{key} 값이 올바르지 않아요."))) }
}

fn get_royalty_ledger(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, raw_pid: &str) -> Result<HttpResponse, ApiError> {
    let actor = resolve_production_actor(state, ctx, "로그인이 필요해요.")?;
    let project_id = require_identity(raw_pid, "projectId")?;
    reject_unknown_query(req, &["episodeId", "payeeUserId", "settlementModel", "grossRevenueKrw", "platformFeeBps", "withholdingTaxBps"])?;
    let ep_f = req.query_first("episodeId").map(|v| require_identity(v, "episodeId")).transpose()?;
    let payee_f = req.query_first("payeeUserId").map(|v| require_identity(v, "payeeUserId")).transpose()?;
    let model_f = match req.query_first("settlementModel") { None => None, Some(v) if SETTLEMENT_MODELS.contains(&v) => Some(v.to_string()), _ => return Err(ApiError::bad_request("settlementModel 값이 올바르지 않아요.")) };
    let (gross_rev, platform_bps, tax_bps) = (parse_q_i64(req, "grossRevenueKrw", 0, 10_000_000_000_000)?, parse_q_i64(req, "platformFeeBps", 3_000, 9_000)?, parse_q_i64(req, "withholdingTaxBps", 330, 5_000)?);

    let result = run_ledger(state, ledger, true, |d| {
        let access = resolve_access(state, d, &project_id, &actor.id)?;
        let can_all = access.is_pd || access.is_ad;
        if !can_all && payee_f.as_deref().is_some_and(|p| p != actor.id) { return Err(ApiError::forbidden("타 작업자의 정산 원장은 PD 또는 AD만 조회할 수 있어요.")); }
        let target_payee = if can_all { payee_f.as_deref() } else { Some(actor.id.as_str()) };
        let mut rows: Vec<Value> = d.division_royalties.get(&project_id).into_iter().flatten()
            .filter(|e| ep_f.as_deref().is_none_or(|ep| e["episodeId"].as_str() == Some(ep)) && target_payee.is_none_or(|p| e["payeeUserId"].as_str() == Some(p)) && model_f.as_deref().is_none_or(|m| e["settlementModel"].as_str() == Some(m)))
            .cloned().collect();
        rows.sort_by(|a, b| (a["episodeId"].as_str().unwrap_or(""), a["payeeUserId"].as_str().unwrap_or(""), a["roleCode"].as_str().unwrap_or("")).cmp(&(b["episodeId"].as_str().unwrap_or(""), b["payeeUserId"].as_str().unwrap_or(""), b["roleCode"].as_str().unwrap_or(""))));
        let net_rev = ((gross_rev as u128) * ((10_000 - platform_bps) as u128) / 10_000) as i64;
        let mut by_model: BTreeMap<&str, (usize, i64, i64)> = SETTLEMENT_MODELS.iter().map(|&m| (m, (0, 0, 0))).collect();
        let (mut t_cuts, mut t_base, mut t_roy, mut t_gross, mut t_tax, mut t_net, mut t_rec, mut t_rem) = (0, 0, 0, 0, 0, 0, 0, 0);
        let mut entries = Vec::with_capacity(rows.len());
        for row in rows {
            let model = row["settlementModel"].as_str().unwrap_or("hybrid-base-plus-royalty");
            let (cuts, base, bps, mg) = (row["approvedCuts"].as_i64().unwrap_or(0), row["baseAmountKrw"].as_i64().unwrap_or(0), row["royaltyBps"].as_i64().unwrap_or(0), row["mgBalanceKrw"].as_i64().unwrap_or(0));
            let (mut roy, mut rec, mut rem) = (0i64, 0i64, mg);
            if model == "hybrid-base-plus-royalty" { roy = ((net_rev as u128) * (bps as u128) / 10_000) as i64; }
            else if model == "mg-recoup-rs" { let earned = ((net_rev as u128) * (bps as u128) / 10_000) as i64; rec = mg.min(earned); rem = (mg - rec).max(0); roy = (earned - mg).max(0); }
            let gross_p = base + roy;
            let tax_p = ((gross_p as u128) * (tax_bps as u128) / 10_000) as i64;
            let net_p = gross_p - tax_p;
            t_cuts += cuts; t_base += base; t_roy += roy; t_gross += gross_p; t_tax += tax_p; t_net += net_p; t_rec += rec; t_rem += rem;
            if let Some(m) = by_model.get_mut(model) { m.0 += 1; m.1 += gross_p; m.2 += net_p; }
            let mut o = row.as_object().cloned().unwrap_or_default();
            for (k, v) in [("basePayoutKrw", base), ("royaltyPayoutKrw", roy), ("mgRecoupedKrw", rec), ("remainingMgBalanceKrw", rem), ("grossPayoutKrw", gross_p), ("withholdingTaxKrw", tax_p), ("netPayoutKrw", net_p)] { o.insert(k.into(), json!(v)); }
            entries.push(Value::Object(o));
        }
        let by_model_map: Map<String, Value> = by_model.into_iter().map(|(k, (c, g, n))| (k.into(), json!({"entries": c, "grossPayoutKrw": g, "netPayoutKrw": n}))).collect();
        Ok(json!({
            "projectId": project_id, "viewerScope": if can_all { "all" } else { "self" },
            "parameters": {"grossRevenueKrw": gross_rev, "platformFeeBps": platform_bps, "netRevenueKrw": net_rev, "withholdingTaxBps": tax_bps},
            "entries": entries,
            "summary": {"entryCount": entries.len(), "totalApprovedCuts": t_cuts, "totalBaseAmountKrw": t_base, "totalRoyaltyPayoutKrw": t_roy, "totalGrossPayoutKrw": t_gross, "totalWithholdingTaxKrw": t_tax, "totalNetPayoutKrw": t_net, "totalMgRecoupedKrw": t_rec, "totalRemainingMgBalanceKrw": t_rem, "byModel": Value::Object(by_model_map)},
        }))
    })?;
    Ok(no_store_json(200, &result))
}
