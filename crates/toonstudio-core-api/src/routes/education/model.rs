#![forbid(unsafe_code)]
//! 교육 도메인 영속 원장(`EducationLedger`), 레코드 모델, 불변식 검증 및 권한 조회.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::crypto::random_uuid_v4;
use crate::routes::domain_store::Ledger;
use crate::security_middleware::ApiError;

use super::lti_types::{
    LtiAccountLinkRecord, LtiContextRecord, LtiLaunchRecord, LtiPlatformRecord,
    LtiResourceLinkRecord,
};
use super::policy::{
    is_canvas_base_url, is_canvas_criterion_id, is_canvas_id, is_canvas_rubric_points_possible,
    is_class_role, is_classroom_template_id, is_institution_kind, is_rubric_axis,
    MAX_LICENSE_AMOUNT_KRW, MAX_LICENSE_SEATS,
};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub(super) struct RubricScores {
    #[serde(rename = "direction-composition")]
    pub direction_composition: u8,
    #[serde(rename = "perspective-anatomy")]
    pub perspective_anatomy: u8,
    #[serde(rename = "lineart-pressure")]
    pub lineart_pressure: u8,
    #[serde(rename = "balloon-readability")]
    pub balloon_readability: u8,
    #[serde(rename = "finish-polish")]
    pub finish_polish: u8,
}

impl RubricScores {
    pub(super) fn score_for(&self, axis: &str) -> u8 {
        match axis {
            "direction-composition" => self.direction_composition,
            "perspective-anatomy" => self.perspective_anatomy,
            "lineart-pressure" => self.lineart_pressure,
            "balloon-readability" => self.balloon_readability,
            "finish-polish" => self.finish_polish,
            _ => 0,
        }
    }

    pub(super) fn all_valid(&self) -> bool {
        [
            self.direction_composition,
            self.perspective_anatomy,
            self.lineart_pressure,
            self.balloon_readability,
            self.finish_polish,
        ]
        .iter()
        .all(|&v| (1..=5).contains(&v))
    }

    pub(super) fn sum(&self) -> u8 {
        self.direction_composition
            + self.perspective_anatomy
            + self.lineart_pressure
            + self.balloon_readability
            + self.finish_polish
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct InstitutionRecord {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub region: String,
    pub contact_email: String,
    pub owner_id: String,
    pub status: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClassRecord {
    pub id: String,
    pub institution_id: String,
    pub name: String,
    pub template_id: String,
    pub description: String,
    pub status: String,
    pub created_by: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClassMemberRecord {
    pub id: String,
    pub class_id: String,
    pub user_id: String,
    pub role: String,
    pub status: String,
    pub joined_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClassInviteRecord {
    pub id: String,
    pub class_id: String,
    pub role: String,
    pub code_hash: String,
    pub created_by: String,
    pub expires_at_ms: u64,
    pub max_uses: u32,
    pub used_count: u32,
    pub revoked_at_ms: Option<u64>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LessonPlanRecord {
    pub id: String,
    pub class_id: String,
    pub owner_id: String,
    pub name: String,
    pub template_id: String,
    pub document: Value,
    pub revision: u32,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct AssignmentRecord {
    pub id: String,
    pub class_id: String,
    pub title: String,
    pub week: u8,
    pub lesson_id: Option<String>,
    pub due_date: String,
    pub notes: String,
    pub status: String,
    pub created_by: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct SubmissionRecord {
    pub id: String,
    pub assignment_id: String,
    pub student_id: String,
    pub status: String,
    pub content_ref: String,
    pub submitted_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct GradeRecord {
    pub id: String,
    pub submission_id: String,
    pub grader_id: String,
    pub scores: RubricScores,
    pub total_score: u8,
    pub grade: String,
    pub feedback: String,
    pub graded_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LicenseLedgerRecord {
    pub id: String,
    pub institution_id: String,
    pub seats: i64,
    pub amount_krw: i64,
    pub currency: String,
    pub status: String,
    pub note: String,
    pub recorded_by: String,
    pub recorded_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct CanvasConnectionRecord {
    pub id: String,
    pub institution_id: String,
    pub canvas_base_url: String,
    pub api_token_encrypted: String,
    pub status: String,
    pub created_by: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct CanvasRubricMappingRecord {
    pub id: String,
    pub institution_id: String,
    pub canvas_course_id: String,
    pub canvas_assignment_id: String,
    pub axis: String,
    pub criterion_id: String,
    pub points_possible: f64,
    pub created_by: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct CanvasFeedbackDeliveryRecord {
    pub id: String,
    pub grade_id: String,
    pub submission_id: String,
    pub canvas_course_id: String,
    pub canvas_assignment_id: String,
    pub canvas_user_id: String,
    pub feedback_hash: String,
    pub status: String,
    pub canvas_comment_id: Option<String>,
    pub error_message: String,
    pub attempted_at_ms: u64,
    pub sent_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct PortfolioExportRecord {
    pub id: String,
    pub class_id: String,
    pub student_id: Option<String>,
    pub requested_by: String,
    pub kind: String,
    pub assignment_ids: Option<Vec<String>>,
    pub from_week: Option<u8>,
    pub to_week: Option<u8>,
    pub status: String,
    pub file_sha256: Option<String>,
    pub file_size_bytes: Option<usize>,
    #[serde(default)]
    pub file_bytes_b64: Option<String>,
    pub error: String,
    pub expires_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ConversationMessageRecord {
    pub id: String,
    pub role: String,
    pub speaker: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ConversationRecord {
    pub id: String,
    pub class_id: String,
    pub student_id: String,
    pub student_membership_id: String,
    pub membership_joined_at_ms: u64,
    pub request_id: String,
    pub request_digest: Option<String>,
    pub title: String,
    pub messages: Vec<ConversationMessageRecord>,
    pub status: String,
    pub revision: i64,
    pub consent_version: u8,
    pub consented_at_ms: u64,
    pub revoked_at_ms: Option<u64>,
    pub reviewed_at_ms: Option<u64>,
    pub reviewed_by: Option<String>,
    pub review_reason: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Default, Serialize, Deserialize, Clone, PartialEq)]
pub(crate) struct EducationLedger {
    #[serde(default)]
    pub(super) institutions: BTreeMap<String, InstitutionRecord>,
    #[serde(default)]
    pub(super) classes: BTreeMap<String, ClassRecord>,
    #[serde(default)]
    pub(super) members: BTreeMap<String, ClassMemberRecord>,
    #[serde(default)]
    pub(super) invites: BTreeMap<String, ClassInviteRecord>,
    #[serde(default)]
    pub(super) lesson_plans: BTreeMap<String, LessonPlanRecord>,
    #[serde(default)]
    pub(super) assignments: BTreeMap<String, AssignmentRecord>,
    #[serde(default)]
    pub(super) submissions: BTreeMap<String, SubmissionRecord>,
    #[serde(default)]
    pub(super) grades: BTreeMap<String, GradeRecord>,
    #[serde(default)]
    pub(super) licenses: BTreeMap<String, LicenseLedgerRecord>,
    #[serde(default)]
    pub(super) canvas_connections: BTreeMap<String, CanvasConnectionRecord>,
    #[serde(default)]
    pub(super) canvas_rubric_mappings: BTreeMap<String, CanvasRubricMappingRecord>,
    #[serde(default)]
    pub(super) canvas_deliveries: BTreeMap<String, CanvasFeedbackDeliveryRecord>,
    #[serde(default)]
    pub(super) portfolio_exports: BTreeMap<String, PortfolioExportRecord>,
    #[serde(default)]
    pub(super) conversations: BTreeMap<String, ConversationRecord>,
    #[serde(default)]
    pub(super) lti_platforms: BTreeMap<String, LtiPlatformRecord>,
    #[serde(default)]
    pub(super) lti_contexts: BTreeMap<String, LtiContextRecord>,
    #[serde(default)]
    pub(super) lti_resource_links: BTreeMap<String, LtiResourceLinkRecord>,
    #[serde(default)]
    pub(super) lti_launches: BTreeMap<String, LtiLaunchRecord>,
    #[serde(default)]
    pub(super) lti_account_links: BTreeMap<String, LtiAccountLinkRecord>,
    #[serde(default)]
    pub lti_used_nonces: BTreeMap<String, u64>,
}

impl Ledger for EducationLedger {
    const NAME: &'static str = "education";

    fn valid(&self) -> bool {
        self.valid_core() && self.valid_integrations_and_conversations() && self.valid_lti()
    }
}

impl EducationLedger {
    fn valid_core(&self) -> bool {
        let institutions_ok = self.institutions.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && !r.owner_id.is_empty()
                && is_institution_kind(&r.kind)
                && matches!(r.status.as_str(), "active" | "suspended")
        });
        let classes_ok = self.classes.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.institutions.contains_key(&r.institution_id)
                && is_classroom_template_id(&r.template_id)
                && matches!(r.status.as_str(), "active" | "archived")
                && !r.created_by.is_empty()
        });
        let mut member_keys = HashSet::new();
        let members_ok = self.members.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.classes.contains_key(&r.class_id)
                && !r.user_id.is_empty()
                && is_class_role(&r.role)
                && matches!(r.status.as_str(), "active" | "removed")
                && member_keys.insert((r.class_id.as_str(), r.user_id.as_str()))
        });
        let mut invite_hashes = HashSet::new();
        let invites_ok = self.invites.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.classes.contains_key(&r.class_id)
                && is_class_role(&r.role)
                && r.code_hash.len() == 64
                && r.code_hash.bytes().all(|b| b.is_ascii_hexdigit())
                && invite_hashes.insert(r.code_hash.as_str())
                && r.max_uses > 0
                && r.used_count <= r.max_uses
        });
        let mut plan_classes = HashSet::new();
        let plans_ok = self.lesson_plans.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.classes.contains_key(&r.class_id)
                && plan_classes.insert(r.class_id.as_str())
                && is_classroom_template_id(&r.template_id)
                && r.revision >= 1
        });
        let assignments_ok = self.assignments.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.classes.contains_key(&r.class_id)
                && (1..=24).contains(&r.week)
                && matches!(r.status.as_str(), "open" | "closed")
        });
        let mut sub_keys = HashSet::new();
        let submissions_ok = self.submissions.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.assignments.contains_key(&r.assignment_id)
                && !r.student_id.is_empty()
                && sub_keys.insert((r.assignment_id.as_str(), r.student_id.as_str()))
                && matches!(
                    r.status.as_str(),
                    "assigned" | "submitted" | "critiqued" | "revised" | "passed"
                )
        });
        let mut grade_subs = HashSet::new();
        let grades_ok = self.grades.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.submissions.contains_key(&r.submission_id)
                && grade_subs.insert(r.submission_id.as_str())
                && r.scores.all_valid()
                && r.scores.sum() == r.total_score
                && (5..=25).contains(&r.total_score)
                && matches!(r.grade.as_str(), "S" | "A" | "B" | "C")
        });
        let licenses_ok = self.licenses.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.institutions.contains_key(&r.institution_id)
                && (1..=MAX_LICENSE_SEATS).contains(&r.seats)
                && (0..=MAX_LICENSE_AMOUNT_KRW).contains(&r.amount_krw)
                && r.currency == "KRW"
                && matches!(r.status.as_str(), "recorded" | "voided")
        });
        institutions_ok
            && classes_ok
            && members_ok
            && invites_ok
            && plans_ok
            && assignments_ok
            && submissions_ok
            && grades_ok
            && licenses_ok
    }

    fn valid_integrations_and_conversations(&self) -> bool {
        let mut conn_insts = HashSet::new();
        let conns_ok = self.canvas_connections.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.institutions.contains_key(&r.institution_id)
                && conn_insts.insert(r.institution_id.as_str())
                && matches!(r.status.as_str(), "active" | "disabled")
                && r.api_token_encrypted.starts_with("v1.")
                && is_canvas_base_url(&r.canvas_base_url)
        });
        let mut map_keys = HashSet::new();
        let maps_ok = self.canvas_rubric_mappings.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.institutions.contains_key(&r.institution_id)
                && is_canvas_id(&r.canvas_course_id)
                && is_canvas_id(&r.canvas_assignment_id)
                && is_rubric_axis(&r.axis)
                && is_canvas_criterion_id(&r.criterion_id)
                && is_canvas_rubric_points_possible(r.points_possible)
                && map_keys.insert((
                    r.institution_id.as_str(),
                    r.canvas_course_id.as_str(),
                    r.canvas_assignment_id.as_str(),
                    r.axis.as_str(),
                ))
        });
        let mut sent_keys = HashSet::new();
        let delivs_ok = self.canvas_deliveries.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.grades.contains_key(&r.grade_id)
                && self.submissions.contains_key(&r.submission_id)
                && matches!(r.status.as_str(), "sent" | "failed")
                && (r.status != "sent"
                    || sent_keys.insert((r.grade_id.as_str(), r.feedback_hash.as_str())))
        });
        let exports_ok = self.portfolio_exports.iter().all(|(id, r)| {
            let weeks_ok = r.from_week.is_none_or(|w| (1..=24).contains(&w))
                && r.to_week.is_none_or(|w| (1..=24).contains(&w))
                && match (r.from_week, r.to_week) {
                    (Some(a), Some(b)) => a <= b,
                    _ => true,
                };
            let ready_ok = r.status != "ready"
                || (r.file_bytes_b64.is_some()
                    && r.file_sha256.is_some()
                    && r.file_size_bytes.is_some()
                    && r.expires_at_ms.is_some());
            r.id == *id
                && !id.is_empty()
                && self.classes.contains_key(&r.class_id)
                && matches!(r.kind.as_str(), "personal" | "class")
                && matches!(r.status.as_str(), "pending" | "ready" | "failed" | "expired")
                && (r.kind != "personal" || r.student_id.is_some())
                && weeks_ok
                && ready_ok
        });
        let mut conv_req_keys = HashSet::new();
        let convs_ok = self.conversations.iter().all(|(id, r)| {
            let msg_ok = if r.status == "revoked" {
                r.messages.is_empty()
            } else {
                !r.messages.is_empty()
            };
            r.id == *id
                && !id.is_empty()
                && self.classes.contains_key(&r.class_id)
                && !r.student_id.is_empty()
                && !r.student_membership_id.is_empty()
                && conv_req_keys.insert((
                    r.class_id.as_str(),
                    r.student_id.as_str(),
                    r.request_id.as_str(),
                ))
                && matches!(
                    r.status.as_str(),
                    "pending" | "approved" | "rejected" | "revoked"
                )
                && r.revision >= 1
                && r.consent_version == 1
                && msg_ok
        });
        conns_ok && maps_ok && delivs_ok && exports_ok && convs_ok
    }

    pub(super) fn require_institution(&self, id: &str) -> Result<&InstitutionRecord, ApiError> {
        self.institutions
            .get(id)
            .ok_or_else(|| ApiError::not_found("교육 기관을 찾을 수 없어요."))
    }

    pub(super) fn require_institution_owner(
        &self,
        actor_id: &str,
        institution: &InstitutionRecord,
    ) -> Result<(), ApiError> {
        if institution.owner_id != actor_id {
            return Err(ApiError::forbidden("기관 관리자만 할 수 있어요."));
        }
        Ok(())
    }

    pub(super) fn require_class(&self, id: &str) -> Result<&ClassRecord, ApiError> {
        self.classes
            .get(id)
            .ok_or_else(|| ApiError::not_found("반을 찾을 수 없어요."))
    }

    pub(super) fn find_class_member(
        &self,
        class_id: &str,
        user_id: &str,
    ) -> Option<&ClassMemberRecord> {
        self.members
            .values()
            .find(|row| row.class_id == class_id && row.user_id == user_id)
    }

    pub(super) fn find_active_class_member(
        &self,
        class_id: &str,
        user_id: &str,
    ) -> Option<&ClassMemberRecord> {
        self.find_class_member(class_id, user_id)
            .filter(|m| m.status == "active")
    }

    pub(super) fn require_class_access<'a>(
        &'a self,
        actor_id: &str,
        class_row: &ClassRecord,
    ) -> Result<(&'a InstitutionRecord, Option<&'a ClassMemberRecord>), ApiError> {
        let institution = self.require_institution(&class_row.institution_id)?;
        if institution.owner_id == actor_id {
            return Ok((institution, None));
        }
        let member = self
            .find_active_class_member(&class_row.id, actor_id)
            .ok_or_else(|| ApiError::forbidden("이 반의 구성원만 볼 수 있어요."))?;
        Ok((institution, Some(member)))
    }

    pub(super) fn require_class_instructor<'a>(
        &'a self,
        actor_id: &str,
        class_row: &ClassRecord,
    ) -> Result<(&'a InstitutionRecord, Option<&'a ClassMemberRecord>), ApiError> {
        let (institution, member) = self.require_class_access(actor_id, class_row)?;
        if institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor") {
            return Ok((institution, member));
        }
        Err(ApiError::forbidden("강사 또는 기관 관리자만 할 수 있어요."))
    }

    pub(super) fn require_student_member<'a>(
        &'a self,
        actor_id: &str,
        class_row: &ClassRecord,
    ) -> Result<&'a ClassMemberRecord, ApiError> {
        self.find_active_class_member(&class_row.id, actor_id)
            .filter(|m| m.role == "student")
            .ok_or_else(|| ApiError::forbidden("이 반의 학생만 제출할 수 있어요."))
    }

    pub(super) fn can_manage_class(&self, class_id: &str, actor_id: &str) -> bool {
        let Some(group) = self.classes.get(class_id) else {
            return false;
        };
        if group.status != "active" {
            return false;
        }
        let Some(school) = self.institutions.get(&group.institution_id) else {
            return false;
        };
        school.status == "active"
            && (school.owner_id == actor_id
                || self.members.values().any(|row| {
                    row.class_id == class_id
                        && row.user_id == actor_id
                        && row.status == "active"
                        && row.role == "instructor"
                }))
    }

    pub(super) fn require_canvas_connection_access(
        &self,
        actor_id: &str,
        institution: &InstitutionRecord,
    ) -> Result<(), ApiError> {
        if institution.owner_id == actor_id {
            return Ok(());
        }
        let is_instructor = self
            .classes
            .values()
            .filter(|c| c.institution_id == institution.id)
            .any(|c| {
                self.find_active_class_member(&c.id, actor_id)
                    .is_some_and(|m| m.role == "instructor")
            });
        if is_instructor {
            Ok(())
        } else {
            Err(ApiError::not_found("Canvas 연결을 찾을 수 없어요."))
        }
    }

    pub(super) fn active_student_ids(&self, class_id: &str) -> Vec<String> {
        let mut rows: Vec<&ClassMemberRecord> = self
            .members
            .values()
            .filter(|m| m.class_id == class_id && m.role == "student" && m.status == "active")
            .collect();
        rows.sort_by_key(|m| m.joined_at_ms);
        rows.into_iter().map(|m| m.user_id.clone()).collect()
    }

    pub(super) fn ensure_assigned_submissions(
        &mut self,
        assignment_id: &str,
        student_ids: &[String],
        now_ms: u64,
    ) {
        for student_id in student_ids {
            let exists = self
                .submissions
                .values()
                .any(|s| s.assignment_id == assignment_id && s.student_id == *student_id);
            if exists {
                continue;
            }
            let id = random_uuid_v4();
            self.submissions.insert(
                id.clone(),
                SubmissionRecord {
                    id,
                    assignment_id: assignment_id.to_string(),
                    student_id: student_id.clone(),
                    status: "assigned".to_string(),
                    content_ref: String::new(),
                    submitted_at_ms: None,
                    created_at_ms: now_ms,
                    updated_at_ms: now_ms,
                },
            );
        }
    }

    pub(super) fn find_grade_by_submission(&self, submission_id: &str) -> Option<&GradeRecord> {
        self.grades
            .values()
            .find(|g| g.submission_id == submission_id)
    }

    pub(super) fn list_assignments_sorted(&self, class_id: &str) -> Vec<AssignmentRecord> {
        let mut rows: Vec<AssignmentRecord> = self
            .assignments
            .values()
            .filter(|a| a.class_id == class_id)
            .cloned()
            .collect();
        rows.sort_by(|a, b| {
            a.week
                .cmp(&b.week)
                .then_with(|| a.created_at_ms.cmp(&b.created_at_ms))
        });
        rows
    }
}
