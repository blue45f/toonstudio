#![forbid(unsafe_code)]
//! 교육 도메인 API 응답 보기(View) 직렬화 함수 모음.

use serde_json::{json, Value};

use crate::crypto::format_iso8601_utc;

use super::model::{
    AssignmentRecord, CanvasConnectionRecord, CanvasFeedbackDeliveryRecord,
    CanvasRubricMappingRecord, ClassInviteRecord, ClassMemberRecord, ClassRecord, GradeRecord,
    InstitutionRecord, LessonPlanRecord, LicenseLedgerRecord, PortfolioExportRecord,
    SubmissionRecord,
};
use super::policy::{class_role_label, institution_kind_label, submission_status_label};

pub(super) fn institution_view(row: &InstitutionRecord) -> Value {
    json!({
        "id": row.id,
        "name": row.name,
        "kind": row.kind,
        "kindLabel": institution_kind_label(&row.kind),
        "region": row.region,
        "contactEmail": row.contact_email,
        "ownerId": row.owner_id,
        "status": row.status,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn class_view(row: &ClassRecord) -> Value {
    json!({
        "id": row.id,
        "institutionId": row.institution_id,
        "name": row.name,
        "templateId": row.template_id,
        "description": row.description,
        "status": row.status,
        "createdBy": row.created_by,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn member_view(row: &ClassMemberRecord) -> Value {
    json!({
        "id": row.id,
        "classId": row.class_id,
        "userId": row.user_id,
        "role": row.role,
        "roleLabel": class_role_label(&row.role),
        "status": row.status,
        "joinedAt": format_iso8601_utc(row.joined_at_ms),
    })
}

pub(super) fn invite_view(row: &ClassInviteRecord) -> Value {
    json!({
        "id": row.id,
        "classId": row.class_id,
        "role": row.role,
        "roleLabel": class_role_label(&row.role),
        "expiresAt": format_iso8601_utc(row.expires_at_ms),
        "maxUses": row.max_uses,
        "usedCount": row.used_count,
        "revokedAt": row.revoked_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(row.created_at_ms),
    })
}

pub(super) fn lesson_plan_view(row: &LessonPlanRecord) -> Value {
    json!({
        "id": row.id,
        "classId": row.class_id,
        "ownerId": row.owner_id,
        "name": row.name,
        "templateId": row.template_id,
        "document": row.document,
        "revision": row.revision,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn assignment_view(row: &AssignmentRecord) -> Value {
    json!({
        "id": row.id,
        "classId": row.class_id,
        "title": row.title,
        "week": row.week,
        "lessonId": row.lesson_id,
        "dueDate": row.due_date,
        "notes": row.notes,
        "status": row.status,
        "createdBy": row.created_by,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn grade_view(row: &GradeRecord) -> Value {
    json!({
        "id": row.id,
        "submissionId": row.submission_id,
        "graderId": row.grader_id,
        "scores": row.scores,
        "totalScore": row.total_score,
        "grade": row.grade,
        "feedback": row.feedback,
        "gradedAt": format_iso8601_utc(row.graded_at_ms),
    })
}

pub(super) fn submission_view(row: &SubmissionRecord, grade: Option<&GradeRecord>) -> Value {
    json!({
        "id": row.id,
        "assignmentId": row.assignment_id,
        "studentId": row.student_id,
        "status": row.status,
        "statusLabel": submission_status_label(&row.status),
        "contentRef": row.content_ref,
        "submittedAt": row.submitted_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
        "grade": grade.map(grade_view),
    })
}

pub(super) fn license_view(row: &LicenseLedgerRecord) -> Value {
    json!({
        "id": row.id,
        "institutionId": row.institution_id,
        "seats": row.seats,
        "amountKrw": row.amount_krw,
        "currency": row.currency,
        "status": row.status,
        "note": row.note,
        "recordedBy": row.recorded_by,
        "recordedAt": format_iso8601_utc(row.recorded_at_ms),
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn canvas_connection_view(row: &CanvasConnectionRecord) -> Value {
    json!({
        "institutionId": row.institution_id,
        "canvasBaseUrl": row.canvas_base_url,
        "status": row.status,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn canvas_rubric_mapping_view(row: &CanvasRubricMappingRecord) -> Value {
    json!({
        "id": row.id,
        "institutionId": row.institution_id,
        "canvasCourseId": row.canvas_course_id,
        "canvasAssignmentId": row.canvas_assignment_id,
        "axis": row.axis,
        "criterionId": row.criterion_id,
        "pointsPossible": row.points_possible,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}

pub(super) fn canvas_delivery_view(row: &CanvasFeedbackDeliveryRecord) -> Value {
    json!({
        "id": row.id,
        "gradeId": row.grade_id,
        "submissionId": row.submission_id,
        "canvasCourseId": row.canvas_course_id,
        "canvasAssignmentId": row.canvas_assignment_id,
        "canvasUserId": row.canvas_user_id,
        "status": row.status,
        "canvasCommentId": row.canvas_comment_id,
        "errorMessage": row.error_message,
        "attemptedAt": format_iso8601_utc(row.attempted_at_ms),
        "sentAt": row.sent_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(row.created_at_ms),
    })
}

pub(super) fn portfolio_export_view(row: &PortfolioExportRecord) -> Value {
    json!({
        "id": row.id,
        "classId": row.class_id,
        "studentId": row.student_id,
        "requestedBy": row.requested_by,
        "kind": row.kind,
        "assignmentIds": row.assignment_ids,
        "fromWeek": row.from_week,
        "toWeek": row.to_week,
        "status": row.status,
        "fileSha256": row.file_sha256,
        "fileSizeBytes": row.file_size_bytes,
        "error": row.error,
        "expiresAt": row.expires_at_ms.map(format_iso8601_utc),
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
    })
}
