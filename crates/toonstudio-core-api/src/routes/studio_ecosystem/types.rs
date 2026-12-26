#![forbid(unsafe_code)]
//! 스튜디오 생태계 도메인 영속 레코드, 상수, 시드 필터링 및 `StudioEcosystemLedger` 정의.

use std::collections::{BTreeMap, BTreeSet, HashSet, VecDeque};

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use super::super::domain_store::Ledger;
use super::rbac_catalog::{resolve_effective_permissions, ROLE_IDS};

pub(crate) const MAX_CAFE_IMAGE_BYTES: usize = 10 * 1024 * 1024;
pub(crate) const MAX_CAFE_IMAGES: usize = 8;
pub(crate) const MAX_CAFE_ATTACHMENT_CHARS: usize = 14_000_000;
pub(crate) const MAX_CAFE_LIST_ATTACHMENT_CHARS: usize = 20_000_000;
pub(crate) const MAX_ASSIGNMENTS: usize = 1_000;
pub(crate) const MAX_AUDIT_LOGS: usize = 200;
pub(crate) const MAX_CAFE_POSTS: usize = 200;
pub(crate) const MAX_PLAZA_PARTIES: usize = 100;
pub(crate) const MAX_PLAZA_MESSAGES: usize = 100;
pub(crate) const MAX_PLAZA_PRESENCE: usize = 200;
pub(crate) const MAX_PLAZA_EMOTES: usize = 40;
pub(crate) const MAX_CLASSROOMS: usize = 1_000;
pub(crate) const HANDOFF_PROOF_STORE_MAX_ENTRIES: usize = 5_000;
pub(crate) const GUEST_REVIEW_PIN_MAX_ENTRIES: usize = 200;

pub(crate) const ALLOWED_IMAGE_MIMES: &[&str] = &[
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
];
pub(crate) const SCOPE_TYPES: &[&str] = &["studio", "team", "work", "project"];
pub(crate) const AVAILABILITIES: &[&str] = &["urgent-sub-ready", "online-ready", "busy"];
pub(crate) const FACINGS: &[&str] = &["down", "left", "right", "up"];
pub(crate) const COLOR_PROFILES: &[&str] = &["sRGB", "Display-P3", "CMYK", "Grayscale"];
pub(crate) const ASSET_CATEGORIES: &[&str] = &["3d-bg", "font", "brush", "texture", "ai-assist"];
pub(crate) const BYOK_PROVIDERS: &[&str] = &["openai", "anthropic", "gemini", "local"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleAssignmentRecord {
    pub user_id: String,
    pub display_name: String,
    pub role_id: String,
    pub scope_type: String,
    pub scope_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_granted: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub explicitly_revoked: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_ip_cidrs: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityAuditEntry {
    pub id: String,
    pub actor_user_id: String,
    pub action: String,
    pub target_user_id: String,
    pub scope_type: String,
    pub scope_id: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemCafePostAttachment {
    pub file_name: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub data_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spoiler_blur: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemCafePostRecord {
    pub id: String,
    pub cafe_id: String,
    pub scope: String,
    pub channel: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_user_id: Option<String>,
    pub author_name: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub attachments: Vec<EcosystemCafePostAttachment>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemPlazaSlot {
    pub slot_id: String,
    pub role_code: String,
    pub required_count: usize,
    #[serde(default)]
    pub filled_avatar_ids: Vec<String>,
    pub budget_per_cut_krw: u64,
    pub urgent: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemPlazaPartyRecord {
    pub party_id: String,
    pub title: String,
    pub studio_name: String,
    pub genre: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub creator_user_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collaboration_post_id: Option<String>,
    #[serde(default)]
    pub slots: Vec<EcosystemPlazaSlot>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemPlazaMessageRecord {
    pub id: String,
    pub party_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_id: Option<String>,
    pub sender_name: String,
    pub role_label: String,
    pub text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemPlazaPresenceRecord {
    pub user_id: String,
    pub nickname: String,
    pub role_code: String,
    pub availability: String,
    #[serde(default)]
    pub tools: Vec<String>,
    pub cut_rate_krw: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_archetype: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub headline: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emote_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floor_x: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floor_y: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub facing: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemPlazaEmoteRecord {
    pub id: String,
    pub sender_id: String,
    pub sender_name: String,
    pub emote_id: String,
    pub zone_id: Option<String>,
    pub shoutout_text: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTrustBadge {
    pub avatar_id: String,
    pub nickname: String,
    pub verified_handoff_count: u64,
    pub on_time_handoff_count: u64,
    pub first_lock_pass_count: u64,
    #[serde(default)]
    pub response_samples: Vec<u32>,
    #[serde(default)]
    pub reporters: BTreeSet<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StarterKitColorChip {
    pub role_ko: String,
    pub hex: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartyStarterKitPack {
    pub party_id: String,
    pub work_title: String,
    pub canvas_width_px: u32,
    pub dpi: u32,
    pub color_profile: String,
    pub brush_spec_ko: String,
    pub perspective_guide_ko: String,
    #[serde(default)]
    pub color_chips: Vec<StarterKitColorChip>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcademySubmissionItem {
    pub submission_id: String,
    pub student_name: String,
    pub episode_cut_label: String,
    pub unresolved_pin_count: u32,
    pub passed_spec_preflight: bool,
    pub approval_locked: bool,
    pub submitted_by_user_id: String,
    pub submitted_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcademyCritiqueClassroomRecord {
    pub classroom_id: String,
    pub institution_name: String,
    pub course_title: String,
    pub instructor_name: String,
    pub cohort_size: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invite_code: Option<String>,
    pub fee_krw: u32,
    pub target_width_px: u32,
    pub target_dpi: u32,
    #[serde(default)]
    pub submissions: Vec<AcademySubmissionItem>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifiedAssetEntry {
    pub asset_name: String,
    pub category: String,
    pub license_type: String,
    pub license_verified: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryRightsCertificateRecord {
    pub certificate_id: String,
    pub issuer_user_id: String,
    pub work_title: String,
    pub episode_label: String,
    pub creator_name: String,
    pub asset_count: usize,
    #[serde(default)]
    pub verified_assets: Vec<VerifiedAssetEntry>,
    pub zero_unauthorized_ai_confirmed: bool,
    pub attestation_basis: String,
    pub sha256_digest: String,
    pub short_verify_code: String,
    pub issued_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestReviewPinEntry {
    pub pin_id: String,
    pub reviewer_label: String,
    pub cut_number: u32,
    pub note_ko: String,
    pub mandatory: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredGuestReviewLink {
    pub token_hash: String,
    pub workspace_id: String,
    pub episode_cut_label: String,
    pub created_by_user_id: String,
    pub status: String,
    pub expires_at: String,
    #[serde(default)]
    pub pins: Vec<GuestReviewPinEntry>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredByokPolicy {
    pub workspace_id: String,
    pub owner_user_id: String,
    pub enabled: bool,
    pub provider: String,
    pub masked_key_hint: Option<String>,
    pub platform_token_charge_krw: u32,
    pub updated_at: String,
}

const SEED_ASSIGNMENTS: &[(&str, &str, &str, &str, &str)] = &[
    ("u-owner", "스튜디오 대표", "studio_owner", "studio", "studio-chronicle"),
    ("u-line", "선화 어시스턴트", "line_assistant", "work", "work-gate-breaker"),
    ("u-guest", "외부 검수자", "guest_reviewer", "project", "proj-s2-relaunch"),
];
const SEED_PARTY_IDS: &[&str] = &["party-gate-01"];
const SEED_MESSAGE_IDS: &[&str] = &["plaza-msg-seed-1", "plaza-msg-seed-2"];

pub(crate) fn is_seed_assignment(a: &RoleAssignmentRecord) -> bool {
    SEED_ASSIGNMENTS.iter().any(|&(u, d, r, st, si)| {
        a.user_id == u
            && a.display_name == d
            && a.role_id == r
            && a.scope_type == st
            && a.scope_id == si
    })
}

pub(crate) fn is_seed_party_id(party_id: &str) -> bool {
    SEED_PARTY_IDS.contains(&party_id)
}

pub(crate) fn is_seed_message_id(msg_id: &str) -> bool {
    SEED_MESSAGE_IDS.contains(&msg_id)
}

fn deserialize_assignments<'de, D>(
    deserializer: D,
) -> Result<BTreeMap<String, RoleAssignmentRecord>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = Value::deserialize(deserializer)?;
    let mut out = BTreeMap::new();
    let entries: Vec<Value> = match raw {
        Value::Object(map) => map.into_values().collect(),
        Value::Array(arr) => arr,
        _ => Vec::new(),
    };
    for v in entries {
        if let Ok(rec) = serde_json::from_value::<RoleAssignmentRecord>(v) {
            if !is_seed_assignment(&rec) && out.len() < MAX_ASSIGNMENTS {
                out.insert(rec.user_id.clone(), rec);
            }
        }
    }
    Ok(out)
}

fn deserialize_parties<'de, D>(
    deserializer: D,
) -> Result<VecDeque<EcosystemPlazaPartyRecord>, D::Error>
where
    D: Deserializer<'de>,
{
    let items = Vec::<EcosystemPlazaPartyRecord>::deserialize(deserializer)?;
    Ok(items
        .into_iter()
        .filter(|p| !is_seed_party_id(&p.party_id))
        .take(MAX_PLAZA_PARTIES)
        .collect())
}

fn deserialize_messages<'de, D>(
    deserializer: D,
) -> Result<VecDeque<EcosystemPlazaMessageRecord>, D::Error>
where
    D: Deserializer<'de>,
{
    let items = Vec::<EcosystemPlazaMessageRecord>::deserialize(deserializer)?;
    Ok(items
        .into_iter()
        .filter(|m| !is_seed_message_id(&m.id))
        .take(MAX_PLAZA_MESSAGES)
        .collect())
}

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioEcosystemLedger {
    #[serde(default, deserialize_with = "deserialize_assignments")]
    pub assignments: BTreeMap<String, RoleAssignmentRecord>,
    #[serde(default)]
    pub audit_logs: VecDeque<SecurityAuditEntry>,
    #[serde(default)]
    pub cafe_posts: Vec<EcosystemCafePostRecord>,
    #[serde(default, deserialize_with = "deserialize_parties")]
    pub plaza_parties: VecDeque<EcosystemPlazaPartyRecord>,
    #[serde(default, deserialize_with = "deserialize_messages")]
    pub plaza_messages: VecDeque<EcosystemPlazaMessageRecord>,
    #[serde(default)]
    pub plaza_presence: Vec<EcosystemPlazaPresenceRecord>,
    #[serde(default)]
    pub plaza_emotes: Vec<EcosystemPlazaEmoteRecord>,
    #[serde(default)]
    pub trust_badges: BTreeMap<String, StoredTrustBadge>,
    #[serde(default)]
    pub recorded_handoffs: BTreeSet<String>,
    #[serde(default)]
    pub handoff_count_by_pair: BTreeMap<String, u32>,
    #[serde(default)]
    pub starter_kits: BTreeMap<String, PartyStarterKitPack>,
    #[serde(default)]
    pub starter_kit_owners: BTreeMap<String, String>,
    #[serde(default)]
    pub classrooms: Vec<AcademyCritiqueClassroomRecord>,
    #[serde(default)]
    pub classroom_owners: BTreeMap<String, String>,
    #[serde(default)]
    pub certificates: BTreeMap<String, DeliveryRightsCertificateRecord>,
    #[serde(default)]
    pub guest_links: BTreeMap<String, StoredGuestReviewLink>,
    #[serde(default)]
    pub byok_policies: BTreeMap<String, StoredByokPolicy>,
    #[serde(default)]
    pub workspace_owners: BTreeMap<String, String>,
}

impl StudioEcosystemLedger {
    pub fn has_permission(&self, actor: &str, permission: &str) -> bool {
        let Some(assignment) = self.assignments.get(actor) else {
            return false;
        };
        if assignment
            .allowed_ip_cidrs
            .as_ref()
            .is_some_and(|ips| !ips.is_empty())
        {
            return false;
        }
        resolve_effective_permissions(assignment)
            .iter()
            .any(|p| p == permission)
    }

    pub fn plaza_party_creator_user_id(&self, party_id: &str) -> Option<&str> {
        self.plaza_parties
            .iter()
            .find(|p| p.party_id == party_id)
            .and_then(|p| p.creator_user_id.as_deref())
    }

    pub fn is_studio_owner_for_workspace(&self, actor: &str, workspace_id: &str) -> bool {
        let Some(assignment) = self.assignments.get(actor) else {
            return false;
        };
        if assignment
            .allowed_ip_cidrs
            .as_ref()
            .is_some_and(|ips| !ips.is_empty())
        {
            return false;
        }
        assignment.role_id == "studio_owner"
            && (assignment.scope_type == "studio" || assignment.scope_type == "workspace")
            && (assignment.scope_id == workspace_id || assignment.scope_id == "*")
    }

    #[allow(dead_code)]
    pub fn provision_assignment(&mut self, record: RoleAssignmentRecord) {
        if !is_seed_assignment(&record) {
            self.assignments.insert(record.user_id.clone(), record);
        }
    }

    #[allow(dead_code)]
    pub fn set_workspace_owner(
        &mut self,
        workspace_id: impl Into<String>,
        owner_user_id: impl Into<String>,
    ) {
        self.workspace_owners
            .insert(workspace_id.into(), owner_user_id.into());
    }
}

fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

impl Ledger for StudioEcosystemLedger {
    const NAME: &'static str = "studio_ecosystem";

    fn valid(&self) -> bool {
        let caps_ok = self.assignments.len() <= MAX_ASSIGNMENTS
            && self.audit_logs.len() <= MAX_AUDIT_LOGS
            && self.cafe_posts.len() <= MAX_CAFE_POSTS
            && self.plaza_parties.len() <= MAX_PLAZA_PARTIES
            && self.plaza_messages.len() <= MAX_PLAZA_MESSAGES
            && self.plaza_presence.len() <= MAX_PLAZA_PRESENCE
            && self.plaza_emotes.len() <= MAX_PLAZA_EMOTES
            && self.trust_badges.len() <= HANDOFF_PROOF_STORE_MAX_ENTRIES
            && self.starter_kits.len() <= HANDOFF_PROOF_STORE_MAX_ENTRIES
            && self.classrooms.len() <= MAX_CLASSROOMS
            && self.certificates.len() <= HANDOFF_PROOF_STORE_MAX_ENTRIES
            && self.guest_links.len() <= HANDOFF_PROOF_STORE_MAX_ENTRIES
            && self.byok_policies.len() <= HANDOFF_PROOF_STORE_MAX_ENTRIES;
        if !caps_ok {
            return false;
        }
        let mut seen_presence = HashSet::with_capacity(self.plaza_presence.len());
        self.assignments.iter().all(|(k, a)| {
            k == &a.user_id
                && !a.user_id.trim().is_empty()
                && ROLE_IDS.contains(&a.role_id.as_str())
                && SCOPE_TYPES.contains(&a.scope_type.as_str())
                && !is_seed_assignment(a)
        }) && self
            .audit_logs
            .iter()
            .all(|e| !e.id.is_empty() && SCOPE_TYPES.contains(&e.scope_type.as_str()))
            && self.cafe_posts.iter().all(|p| {
                !p.id.is_empty()
                    && SCOPE_TYPES.contains(&p.scope.as_str())
                    && p.attachments.len() <= MAX_CAFE_IMAGES
            })
            && self.plaza_parties.iter().all(|p| {
                !p.party_id.is_empty()
                    && !is_seed_party_id(&p.party_id)
                    && !p.slots.is_empty()
                    && p.slots.len() <= 20
            })
            && self
                .plaza_messages
                .iter()
                .all(|m| !m.id.is_empty() && !is_seed_message_id(&m.id))
            && self.plaza_presence.iter().all(|p| {
                !p.user_id.is_empty()
                    && seen_presence.insert(p.user_id.as_str())
                    && AVAILABILITIES.contains(&p.availability.as_str())
                    && p.facing.as_deref().is_none_or(|f| FACINGS.contains(&f))
            })
            && self
                .starter_kits
                .iter()
                .all(|(k, v)| k == &v.party_id && COLOR_PROFILES.contains(&v.color_profile.as_str()))
            && self
                .classrooms
                .iter()
                .all(|c| !c.classroom_id.is_empty() && c.fee_krw == 0)
            && self
                .certificates
                .iter()
                .all(|(k, c)| k == &c.certificate_id && is_hex64(&c.sha256_digest))
            && self.guest_links.iter().all(|(k, l)| {
                k == &l.token_hash
                    && is_hex64(k)
                    && matches!(l.status.as_str(), "active" | "revoked")
                    && l.pins.len() <= GUEST_REVIEW_PIN_MAX_ENTRIES
            })
            && self.byok_policies.iter().all(|(k, p)| {
                k == &p.workspace_id
                    && BYOK_PROVIDERS.contains(&p.provider.as_str())
                    && p.platform_token_charge_krw == 0
                    && p.masked_key_hint
                        .as_deref()
                        .is_none_or(|h| h.starts_with("****-") && h.len() == 9)
            })
    }
}
