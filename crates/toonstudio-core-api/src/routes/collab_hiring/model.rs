#![forbid(unsafe_code)]
//! 창작자 협업·채용·팀·회의실·경력·상대방 확인 통합 원장 모델 및 공통 검증기.

use std::collections::{BTreeMap, BTreeSet, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use url::Url;

use crate::crypto::{parse_iso8601_ms, random_uuid_v4, sha256_hex};
use crate::routes::domain_store::Ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::lifecycle::redact_career_copy_snapshots;
use super::records::{
    CollabApplicationRecord, CollabPostRecord, CollabReportRecord,
    HiringApplicationSnapshotRecord, HiringAvailabilityRecord, HiringCampaignJobRecord,
    HiringCampaignRecord, HiringCommitmentRecord, HiringInvitationRecord, HiringOfferRecord,
    HiringOutboxRecord, HiringSlotRecord, WriteRateGate,
};

pub const HIRING_ROLES: &[&str] = &[
    "story",
    "storyboard",
    "lineart",
    "flats",
    "color",
    "background",
    "scene3d",
    "effects",
    "lettering",
    "review",
    "localization",
    "producer",
    "assistant",
];

pub const DAY_MS: u64 = 86_400_000;
pub const CONFIRMATION_TTL_MS: u64 = 30 * DAY_MS;
pub const INVITE_TTL_MS: u64 = 7 * DAY_MS;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamRecord {
    pub id: String,
    pub name: String,
    pub owner_id: String,
    pub revision: u32,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamMemberRecord {
    pub team_id: String,
    pub user_id: String,
    pub status: String,
    pub invite_expires_at_ms: Option<u64>,
    pub invite_revision: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamGroupRecord {
    pub id: String,
    pub team_id: String,
    pub name: String,
    pub member_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomRecord {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub host_id: String,
    pub team_id: Option<String>,
    pub application_id: Option<String>,
    pub starts_at_ms: u64,
    pub ends_at_ms: u64,
    pub status: String,
    pub epoch: u32,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomAdmissionRecord {
    pub room_id: String,
    pub user_id: String,
    pub status: String,
    pub epoch: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomMessageRecord {
    pub id: String,
    pub room_id: String,
    pub user_id: String,
    pub epoch: u32,
    pub audience: String,
    pub text: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CareerContent {
    pub title: String,
    pub role: String,
    pub start_month: String,
    pub end_month: Option<String>,
    pub episode_from: Option<u32>,
    pub episode_to: Option<u32>,
    pub scope: String,
    pub contribution: String,
    pub portfolio_url: String,
    #[serde(default)]
    pub cover_image_url: Option<String>,
    pub rights: String,
    pub visibility: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CareerRecord {
    pub id: String,
    pub user_id: String,
    pub revision: u32,
    pub rights: String,
    pub visibility: String,
    pub content: CareerContent,
    pub updated_at_ms: u64,
    pub current_version_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CareerVersionRecord {
    pub id: String,
    pub career_id: String,
    pub revision: u32,
    pub content: CareerContent,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResumeRecord {
    pub id: String,
    pub user_id: String,
    pub title: String,
    pub revision: u32,
    pub source_invalidated_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResumeVersionRecord {
    pub id: String,
    pub resume_id: String,
    pub revision: u32,
    pub content: Value,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResumeCareerSource {
    pub resume_id: String,
    pub career_id: String,
    pub career_version_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiringReceipt {
    pub actor_id: String,
    pub action: String,
    pub mutation_id: String,
    pub request_digest: String,
    pub result: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActivityLedgerEntry {
    pub id: String,
    pub user_id: String,
    pub kind: String,
    pub points: i32,
    pub occurred_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfirmationRecord {
    pub id: String,
    pub requester_id: String,
    pub target_id: String,
    pub career_id: String,
    pub version_id: String,
    pub version_revision: u32,
    pub team_id: String,
    pub requester_membership_revision: u32,
    pub target_membership_revision: u32,
    pub snapshot: Option<CareerContent>,
    pub source_digest: String,
    pub consent: String,
    pub state: String,
    pub revision: u32,
    pub created_at_ms: u64,
    pub expires_at_ms: u64,
    pub confirmed_at_ms: Option<u64>,
    pub redacted_at_ms: Option<u64>,
    pub redaction_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfirmationEventRecord {
    pub id: String,
    pub request_id: String,
    pub actor_id: Option<String>,
    pub action: String,
    pub revision: u32,
    pub reason: Option<String>,
    pub occurred_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfirmationReceiptRecord {
    pub actor_id: String,
    pub mutation_id: String,
    pub request_digest: String,
    pub result: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InterviewApplicationRef {
    pub application_id: String,
    pub post_id: String,
    pub post_owner_id: String,
    pub applicant_id: String,
    pub status: String,
    pub post_deleted: bool,
}

#[derive(Default, Serialize, Deserialize)]
pub struct HiringWorkspace {
    pub teams: BTreeMap<String, TeamRecord>,
    pub team_members: BTreeMap<String, TeamMemberRecord>,
    pub team_groups: BTreeMap<String, TeamGroupRecord>,
    pub rooms: BTreeMap<String, RoomRecord>,
    pub room_admissions: BTreeMap<String, RoomAdmissionRecord>,
    pub room_messages: Vec<RoomMessageRecord>,
    pub careers: BTreeMap<String, CareerRecord>,
    pub career_versions: BTreeMap<String, CareerVersionRecord>,
    pub resumes: BTreeMap<String, ResumeRecord>,
    pub resume_versions: Vec<ResumeVersionRecord>,
    pub resume_career_sources: BTreeMap<String, ResumeCareerSource>,
    pub hiring_receipts: BTreeMap<String, HiringReceipt>,
    pub activity_ledger: Vec<ActivityLedgerEntry>,
    pub confirmations: BTreeMap<String, ConfirmationRecord>,
    pub confirmation_events: Vec<ConfirmationEventRecord>,
    pub confirmation_receipts: BTreeMap<String, ConfirmationReceiptRecord>,
    #[serde(default)]
    pub blocked_pairs: BTreeSet<String>,
    #[serde(default)]
    pub interview_applications: BTreeMap<String, InterviewApplicationRef>,
    #[serde(default)]
    pub collab_posts: BTreeMap<String, CollabPostRecord>,
    #[serde(default)]
    pub collab_applications: BTreeMap<String, CollabApplicationRecord>,
    #[serde(default)]
    pub collab_bookmarks: BTreeSet<String>,
    #[serde(default)]
    pub collab_reports: BTreeMap<String, CollabReportRecord>,
    #[serde(default)]
    pub application_snapshots: BTreeMap<String, HiringApplicationSnapshotRecord>,
    #[serde(default)]
    pub hiring_slots: BTreeMap<String, HiringSlotRecord>,
    #[serde(default)]
    pub hiring_capacities: BTreeMap<String, u32>,
    #[serde(default)]
    pub hiring_availabilities: BTreeMap<String, HiringAvailabilityRecord>,
    #[serde(default)]
    pub hiring_offers: BTreeMap<String, HiringOfferRecord>,
    #[serde(default)]
    pub hiring_commitments: BTreeMap<String, HiringCommitmentRecord>,
    #[serde(default)]
    pub hiring_outbox: BTreeMap<String, HiringOutboxRecord>,
    #[serde(default)]
    pub hiring_campaigns: BTreeMap<String, HiringCampaignRecord>,
    #[serde(default)]
    pub hiring_invitations: BTreeMap<String, HiringInvitationRecord>,
    #[serde(default)]
    pub hiring_campaign_jobs: BTreeMap<String, HiringCampaignJobRecord>,
    #[serde(skip)]
    pub write_rate_gates: WriteRateGate,
}

impl Ledger for HiringWorkspace {
    const NAME: &'static str = "creator_hiring_workspace";

    fn valid(&self) -> bool {
        self.teams.iter().all(|(id, t)| t.id == *id && t.revision > 0)
            && self.rooms.iter().all(|(id, r)| {
                r.id == *id && r.epoch > 0 && r.ends_at_ms > r.starts_at_ms
            })
            && self.careers.iter().all(|(id, c)| {
                c.id == *id
                    && c.revision > 0
                    && (c.visibility == "private"
                        || matches!(c.rights.as_str(), "owned" | "authorized"))
            })
            && self.confirmations.iter().all(|(id, c)| {
                c.id == *id
                    && c.requester_id != c.target_id
                    && c.revision >= 1
                    && c.expires_at_ms > c.created_at_ms
                    && ((c.snapshot.is_some()
                        && c.redacted_at_ms.is_none()
                        && c.redaction_reason.is_none())
                        || (c.snapshot.is_none()
                            && c.redacted_at_ms.is_some()
                            && c.redaction_reason.is_some()))
            })
            && self
                .collab_posts
                .iter()
                .all(|(id, p)| p.id == *id && p.version > 0)
            && self.hiring_slots.iter().all(|(id, s)| {
                s.id == *id && s.revision > 0 && s.due_at_ms > s.starts_at_ms
            })
            && self.application_snapshots.iter().all(|(id, s)| {
                s.id == *id
                    && s.resume_revision > 0
                    && ((s.content.is_some() && s.redacted_at_ms.is_none())
                        || (s.content.is_none() && s.redacted_at_ms.is_some()))
            })
    }
}

pub fn member_key(team_id: &str, user_id: &str) -> String {
    format!("{team_id}:{user_id}")
}

pub fn admission_key(room_id: &str, user_id: &str) -> String {
    format!("{room_id}:{user_id}")
}

pub fn pair_key(a: &str, b: &str) -> String {
    if a <= b {
        format!("{a}:{b}")
    } else {
        format!("{b}:{a}")
    }
}

impl HiringWorkspace {
    pub fn redact_confirmations<F>(&mut self, predicate: F, reason: &str, now_ms: u64)
    where
        F: Fn(&ConfirmationRecord) -> bool,
    {
        let mut events = Vec::new();
        for c in self.confirmations.values_mut() {
            if c.snapshot.is_some() && predicate(c) {
                c.snapshot = None;
                c.redacted_at_ms = Some(now_ms);
                c.redaction_reason = Some(reason.to_string());
                if matches!(c.state.as_str(), "requested" | "confirmed") {
                    c.state = "revoked".to_string();
                }
                c.revision = c.revision.saturating_add(1);
                events.push(ConfirmationEventRecord {
                    id: random_uuid_v4(),
                    request_id: c.id.clone(),
                    actor_id: None,
                    action: "redacted".to_string(),
                    revision: c.revision,
                    reason: Some(reason.to_string()),
                    occurred_at_ms: now_ms,
                });
            }
        }
        self.confirmation_events.extend(events);
    }

    pub fn revoke_career_copies(&mut self, career_id: &str, now_ms: u64) {
        let affected: Vec<String> = self
            .resume_career_sources
            .values()
            .filter(|s| s.career_id == career_id)
            .map(|s| s.resume_id.clone())
            .collect();
        for resume_id in affected {
            if let Some(res) = self.resumes.get_mut(&resume_id) {
                res.source_invalidated_at_ms.get_or_insert(now_ms);
            }
        }
        redact_career_copy_snapshots(self, career_id, now_ms);
    }

    pub fn revoke_member_rooms(&mut self, team_id: &str, user_id: &str) {
        let mut bumped: Vec<(String, u32)> = Vec::new();
        for room in self.rooms.values_mut() {
            if room.team_id.as_deref() == Some(team_id) && room.status != "ended" {
                let key = admission_key(&room.id, user_id);
                if self
                    .room_admissions
                    .get(&key)
                    .is_some_and(|a| a.status != "removed")
                {
                    room.epoch = room.epoch.saturating_add(1);
                    if room.host_id == user_id {
                        room.status = "ended".to_string();
                    }
                    bumped.push((room.id.clone(), room.epoch));
                }
            }
        }
        for room in self.rooms.values() {
            if room.team_id.as_deref() == Some(team_id) {
                let key = admission_key(&room.id, user_id);
                if let Some(adm) = self.room_admissions.get_mut(&key) {
                    adm.status = "removed".to_string();
                    adm.epoch = room.epoch;
                }
            }
        }
        let _ = bumped;
    }
}

pub fn bad_input() -> ApiError {
    ApiError::bad_request("입력 항목의 형식과 길이를 확인해 주세요.")
}

pub fn require_active_user(state: &CoreState, ctx: &RequestContext) -> Result<String, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    if session.user_id.is_empty() {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(HiringWorkspace::NAME));
    }
    match state.domain_actor(ctx) {
        Ok(Some(actor)) => Ok(actor.id),
        Ok(None) => Err(ApiError::unauthorized(
            None,
            "사용 가능한 계정으로 로그인해 주세요.",
        )),
        Err(err) if err.status == 403 => Err(ApiError::unauthorized(
            None,
            "사용 가능한 계정으로 로그인해 주세요.",
        )),
        Err(err) => Err(err),
    }
}

pub fn require_active_account(state: &CoreState, account_id: &str) -> Result<(), ApiError> {
    let profiles = state.domain_profiles([account_id], false)?;
    if profiles.get(account_id).is_some_and(|p| p.active) {
        Ok(())
    } else {
        Err(ApiError::unauthorized(
            None,
            "사용 가능한 계정으로 로그인해 주세요.",
        ))
    }
}

pub fn is_blocked_between(
    state: &CoreState,
    ws: &HiringWorkspace,
    a: &str,
    b: &str,
) -> Result<bool, ApiError> {
    if ws.blocked_pairs.contains(&pair_key(a, b)) {
        return Ok(true);
    }
    if let Some(pg) = &state.pg_read {
        let rows = pg
            .query(
                r#"SELECT 1 FROM "member_message_block" WHERE ("blockerId"=$1 AND "blockedUserId"=$2) OR ("blockerId"=$2 AND "blockedUserId"=$1) LIMIT 1"#,
                &[&a, &b],
            )
            .map_err(|_| database_unavailable_503(HiringWorkspace::NAME))?;
        return Ok(!rows.is_empty());
    }
    crate::routes::messaging::is_blocked_in_ledger(state, a, b)
}

pub fn display_name_of(profiles: &crate::routes::domain_users::Profiles, id: &str) -> String {
    profiles
        .get(id)
        .and_then(|p| p.name.as_deref())
        .filter(|s| !s.is_empty())
        .unwrap_or("창작자")
        .to_string()
}

pub fn canonical_json(v: &Value) -> Value {
    match v {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json).collect()),
        Value::Object(obj) => {
            let sorted: BTreeMap<String, Value> = obj
                .iter()
                .map(|(k, val)| (k.clone(), canonical_json(val)))
                .collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, val) in sorted {
                out.insert(k, val);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn canonical_digest(v: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_json(v)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

pub fn public_confirmation_digest(content: &CareerContent) -> String {
    let tuple = json!([
        content.title,
        content.role,
        content.start_month,
        content.end_month,
        content.episode_from,
        content.episode_to,
        content.scope,
        content.contribution,
        content.portfolio_url,
    ]);
    let raw = serde_json::to_string(&tuple).unwrap_or_default();
    sha256_hex(raw.as_bytes())
}

pub fn parse_json_obj(body: &[u8]) -> Result<Map<String, Value>, ApiError> {
    if body.iter().all(u8::is_ascii_whitespace) {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_slice(body).map_err(|_| bad_input())?;
    val.as_object().cloned().ok_or_else(bad_input)
}

pub fn check_strict_keys(obj: &Map<String, Value>, allowed: &[&str]) -> Result<(), ApiError> {
    if obj.len() != allowed.len() || !allowed.iter().all(|k| obj.contains_key(*k)) {
        return Err(bad_input());
    }
    Ok(())
}

pub fn check_hiring_uuid(raw: &str) -> Result<String, ApiError> {
    if is_valid_uuid(raw) {
        Ok(raw.to_string())
    } else {
        Err(bad_input())
    }
}

pub fn check_trimmed_text(v: Option<&Value>, min: usize, max: usize) -> Result<String, ApiError> {
    let s = v.and_then(Value::as_str).ok_or_else(bad_input)?.trim();
    let len = s.encode_utf16().count();
    if len < min || len > max {
        return Err(bad_input());
    }
    if !s
        .chars()
        .all(|c| (c as u32) >= 32 || matches!(c, '\t' | '\n' | '\r'))
    {
        return Err(bad_input());
    }
    Ok(s.to_string())
}

pub fn check_account_id(raw: &str, strict_chars: bool) -> Result<String, ApiError> {
    let len = raw.encode_utf16().count();
    if len == 0 || len > 128 {
        return Err(bad_input());
    }
    if strict_chars
        && !raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(bad_input());
    }
    Ok(raw.to_string())
}

pub fn check_revision(v: Option<&Value>, min: u32) -> Result<u32, ApiError> {
    let n = v
        .and_then(Value::as_u64)
        .filter(|&x| x >= u64::from(min) && x <= 2_147_483_646)
        .ok_or_else(bad_input)?;
    Ok(n as u32)
}

pub fn check_unique_strings(
    v: Option<&Value>,
    min: usize,
    max: usize,
    item_max: usize,
) -> Result<Vec<String>, ApiError> {
    let arr = v.and_then(Value::as_array).ok_or_else(bad_input)?;
    if arr.len() < min || arr.len() > max {
        return Err(bad_input());
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str().ok_or_else(bad_input)?;
        if s.is_empty() || s.encode_utf16().count() > item_max || !seen.insert(s.to_string()) {
            return Err(bad_input());
        }
        out.push(s.to_string());
    }
    Ok(out)
}

pub fn is_public_https_url(raw: &str) -> bool {
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if host.contains(':') || !host.contains('.') {
        return false;
    }
    if host
        .split('.')
        .all(|seg| !seg.is_empty() && seg.bytes().all(|b| b.is_ascii_digit()))
    {
        return false;
    }
    let lower = host.to_ascii_lowercase();
    !["localhost", "local", "internal", "test", "invalid"]
        .iter()
        .any(|suf| lower == *suf || lower.ends_with(&format!(".{suf}")))
}

pub fn parse_positive_query_u32(raw: Option<&str>) -> Result<u32, ApiError> {
    let s = raw.ok_or_else(bad_input)?;
    if s.is_empty()
        || s.len() > 10
        || !s.bytes().all(|b| b.is_ascii_digit())
        || s.starts_with('0')
    {
        return Err(bad_input());
    }
    let n = s.parse::<u64>().map_err(|_| bad_input())?;
    if !(1..=2_147_483_646).contains(&n) {
        return Err(bad_input());
    }
    Ok(n as u32)
}

pub fn parse_instant_ms(v: Option<&Value>) -> Result<u64, ApiError> {
    let s = v.and_then(Value::as_str).ok_or_else(bad_input)?;
    let ms = parse_iso8601_ms(s).ok_or_else(bad_input)?;
    if ms < 0 {
        return Err(bad_input());
    }
    Ok(ms as u64)
}

pub fn check_month(raw: &str) -> Result<String, ApiError> {
    let b = raw.as_bytes();
    if b.len() != 7 || b[4] != b'-' {
        return Err(bad_input());
    }
    let y: u32 = raw[..4].parse().map_err(|_| bad_input())?;
    let m: u32 = raw[5..7].parse().map_err(|_| bad_input())?;
    if !(1900..=2199).contains(&y) || !(1..=12).contains(&m) {
        return Err(bad_input());
    }
    Ok(raw.to_string())
}
