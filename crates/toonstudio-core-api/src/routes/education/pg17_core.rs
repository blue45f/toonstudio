#![forbid(unsafe_code)]
//! 교육 도메인 핵심 25개 엔드포인트(기관·반·초대·구성원 13 + 과제·제출·채점·통과·수업계획·이용권·관리자 12)
//! PostgreSQL 17 직접 읽기/쓰기 라우트 핸들러.

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::education::{assignments as pg_assignments, institutions as pg_institutions};
use crate::pg_rw::PgRwError;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::{
    collapsed_orig_segments, kw, map_pg_rw_err, parse_json_value_no_store, pg_rw_unavailable_503,
    private_no_store_json, require_user_id_no_store, EDUCATION_DOMAIN,
};

#[derive(Debug, Clone, PartialEq, Eq)]
enum CoreRoute<'a> {
    CreateInstitution,
    ListMyInstitutions,
    CreateClass(&'a str),
    ListClasses(&'a str),
    ListMyClasses,
    CreateInvite(&'a str),
    CreateStudentInvites(&'a str),
    RevokeInvite(&'a str, &'a str),
    ListInvites(&'a str),
    JoinClass,
    Enrollment(&'a str),
    RemoveStudent(&'a str, &'a str),
    ListClassMembers(&'a str),
    CreateAssignment(&'a str),
    ListAssignments(&'a str),
    SubmitAssignment(&'a str),
    ListSubmissions(&'a str),
    GradeSubmission(&'a str),
    MarkSubmissionPassed(&'a str),
    GetLessonPlan(&'a str),
    SaveLessonPlan(&'a str),
    RecordLicense(&'a str),
    ListLicenses(&'a str),
    VoidLicense(&'a str, &'a str),
    ListAdminLicenses,
}

fn match_route<'a>(method: &HttpMethod, segs: &[&'a str]) -> Option<CoreRoute<'a>> {
    use HttpMethod::{Get, Head, Post, Put};
    match (method, segs) {
        // 1. 기관·반·초대·구성원 (13 routes)
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") => {
            Some(CoreRoute::CreateInstitution)
        }
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") => {
            Some(CoreRoute::ListMyInstitutions)
        }
        (Post, [a, b, c, inst_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "classes") =>
        {
            Some(CoreRoute::CreateClass(inst_id))
        }
        (Get | Head, [a, b, c, inst_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "classes") =>
        {
            Some(CoreRoute::ListClasses(inst_id))
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(d, "me") =>
        {
            Some(CoreRoute::ListMyClasses)
        }
        (Post, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "invites") =>
        {
            Some(CoreRoute::CreateInvite(class_id))
        }
        (Post, [a, b, c, class_id, e, f])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "classes")
                && kw(e, "invites")
                && kw(f, "students") =>
        {
            Some(CoreRoute::CreateStudentInvites(class_id))
        }
        (Post, [a, b, c, class_id, e, invite_id, g])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "classes")
                && kw(e, "invites")
                && kw(g, "revoke") =>
        {
            Some(CoreRoute::RevokeInvite(class_id, invite_id))
        }
        (Get | Head, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "invites") =>
        {
            Some(CoreRoute::ListInvites(class_id))
        }
        (Post, [a, b, c, d])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(d, "join") =>
        {
            Some(CoreRoute::JoinClass)
        }
        (Get | Head, [a, b, c, inst_id, e])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "institutions")
                && kw(e, "enrollment") =>
        {
            Some(CoreRoute::Enrollment(inst_id))
        }
        (Post, [a, b, c, class_id, e, member_id, g])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "classes")
                && kw(e, "members")
                && kw(g, "remove") =>
        {
            Some(CoreRoute::RemoveStudent(class_id, member_id))
        }
        (Get | Head, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "members") =>
        {
            Some(CoreRoute::ListClassMembers(class_id))
        }

        // 2. 과제·제출·채점·통과 (6 routes)
        (Post, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "assignments") =>
        {
            Some(CoreRoute::CreateAssignment(class_id))
        }
        (Get | Head, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "assignments") =>
        {
            Some(CoreRoute::ListAssignments(class_id))
        }
        (Post, [a, b, c, assignment_id, e])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "assignments")
                && kw(e, "submissions") =>
        {
            Some(CoreRoute::SubmitAssignment(assignment_id))
        }
        (Get | Head, [a, b, c, assignment_id, e])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "assignments")
                && kw(e, "submissions") =>
        {
            Some(CoreRoute::ListSubmissions(assignment_id))
        }
        (Post, [a, b, c, submission_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "submissions") && kw(e, "grades") =>
        {
            Some(CoreRoute::GradeSubmission(submission_id))
        }
        (Post, [a, b, c, submission_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "submissions") && kw(e, "pass") =>
        {
            Some(CoreRoute::MarkSubmissionPassed(submission_id))
        }

        // 3. 수업 계획·이용권 장부·관리자 이용권 조회 (6 routes)
        (Get | Head, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "lesson-plan") =>
        {
            Some(CoreRoute::GetLessonPlan(class_id))
        }
        (Put, [a, b, c, class_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "lesson-plan") =>
        {
            Some(CoreRoute::SaveLessonPlan(class_id))
        }
        (Post, [a, b, c, inst_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "licenses") =>
        {
            Some(CoreRoute::RecordLicense(inst_id))
        }
        (Get | Head, [a, b, c, inst_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "licenses") =>
        {
            Some(CoreRoute::ListLicenses(inst_id))
        }
        (Post, [a, b, c, inst_id, e, license_id, g])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "institutions")
                && kw(e, "licenses")
                && kw(g, "void") =>
        {
            Some(CoreRoute::VoidLicense(inst_id, license_id))
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "admin") && kw(c, "education") && kw(d, "licenses") =>
        {
            Some(CoreRoute::ListAdminLicenses)
        }
        _ => None,
    }
}

fn map_err(err: PgRwError) -> ApiError {
    map_pg_rw_err(EDUCATION_DOMAIN, err)
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_orig_segments(req);
    let Some(route) = match_route(&req.method, &segs) else {
        return Ok(None);
    };
    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(pg_rw_unavailable_503(EDUCATION_DOMAIN));
    };

    // 미인증 요청은 본문 파싱보다 먼저 403("로그인이 필요해요.")으로 차단한다.
    let actor_id = require_user_id_no_store(ctx)?;
    let (status, payload) = match route {
        CoreRoute::CreateInstitution => {
            let body = parse_json_value_no_store(req)?;
            (201, pg_institutions::create_institution(pool, actor_id, &body).map_err(map_err)?)
        }
        CoreRoute::ListMyInstitutions => {
            (200, pg_institutions::list_my_institutions(pool, actor_id).map_err(map_err)?)
        }
        CoreRoute::CreateClass(inst_id) => {
            let body = parse_json_value_no_store(req)?;
            (201, pg_institutions::create_class(pool, actor_id, inst_id, &body).map_err(map_err)?)
        }
        CoreRoute::ListClasses(inst_id) => {
            (200, pg_institutions::list_classes(pool, actor_id, inst_id).map_err(map_err)?)
        }
        CoreRoute::ListMyClasses => {
            (200, pg_institutions::list_my_classes(pool, actor_id).map_err(map_err)?)
        }
        CoreRoute::CreateInvite(class_id) => {
            let body = parse_json_value_no_store(req)?;
            (201, pg_institutions::create_invite(pool, actor_id, class_id, &body).map_err(map_err)?)
        }
        CoreRoute::CreateStudentInvites(class_id) => {
            let body = parse_json_value_no_store(req)?;
            (
                201,
                pg_institutions::create_student_invites(pool, actor_id, class_id, &body)
                    .map_err(map_err)?,
            )
        }
        CoreRoute::RevokeInvite(class_id, invite_id) => (
            200,
            pg_institutions::revoke_invite(pool, actor_id, class_id, invite_id).map_err(map_err)?,
        ),
        CoreRoute::ListInvites(class_id) => {
            (200, pg_institutions::list_invites(pool, actor_id, class_id).map_err(map_err)?)
        }
        CoreRoute::JoinClass => {
            let body = parse_json_value_no_store(req)?;
            (200, pg_institutions::join_class_with_invite(pool, actor_id, &body).map_err(map_err)?)
        }
        CoreRoute::Enrollment(inst_id) => {
            (200, pg_institutions::enrollment(pool, actor_id, inst_id).map_err(map_err)?)
        }
        CoreRoute::RemoveStudent(class_id, member_id) => {
            let body = parse_json_value_no_store(req)?;
            (
                200,
                pg_institutions::remove_student(pool, actor_id, class_id, member_id, &body)
                    .map_err(map_err)?,
            )
        }
        CoreRoute::ListClassMembers(class_id) => {
            (200, pg_institutions::list_class_members(pool, actor_id, class_id).map_err(map_err)?)
        }
        CoreRoute::CreateAssignment(class_id) => {
            let body = parse_json_value_no_store(req)?;
            (
                201,
                pg_assignments::create_assignment(pool, actor_id, class_id, &body)
                    .map_err(map_err)?,
            )
        }
        CoreRoute::ListAssignments(class_id) => {
            (200, pg_assignments::list_assignments(pool, actor_id, class_id).map_err(map_err)?)
        }
        CoreRoute::SubmitAssignment(assignment_id) => {
            let body = parse_json_value_no_store(req)?;
            (
                200,
                pg_assignments::submit_assignment(pool, actor_id, assignment_id, &body)
                    .map_err(map_err)?,
            )
        }
        CoreRoute::ListSubmissions(assignment_id) => (
            200,
            pg_assignments::list_submissions(pool, actor_id, assignment_id).map_err(map_err)?,
        ),
        CoreRoute::GradeSubmission(submission_id) => {
            let body = parse_json_value_no_store(req)?;
            (
                200,
                pg_assignments::grade_submission(pool, actor_id, submission_id, &body)
                    .map_err(map_err)?,
            )
        }
        CoreRoute::MarkSubmissionPassed(submission_id) => (
            200,
            pg_assignments::mark_submission_passed(pool, actor_id, submission_id)
                .map_err(map_err)?,
        ),
        CoreRoute::GetLessonPlan(class_id) => {
            (200, pg_assignments::get_lesson_plan(pool, actor_id, class_id).map_err(map_err)?)
        }
        CoreRoute::SaveLessonPlan(class_id) => {
            let body = parse_json_value_no_store(req)?;
            (
                200,
                pg_assignments::save_lesson_plan(pool, actor_id, class_id, &body)
                    .map_err(map_err)?,
            )
        }
        CoreRoute::RecordLicense(inst_id) => {
            let body = parse_json_value_no_store(req)?;
            (201, pg_assignments::record_license(pool, actor_id, inst_id, &body).map_err(map_err)?)
        }
        CoreRoute::ListLicenses(inst_id) => {
            (200, pg_assignments::list_licenses(pool, actor_id, inst_id).map_err(map_err)?)
        }
        CoreRoute::VoidLicense(inst_id, license_id) => (
            200,
            pg_assignments::void_license(pool, actor_id, inst_id, license_id).map_err(map_err)?,
        ),
        CoreRoute::ListAdminLicenses => (
            200,
            pg_assignments::list_admin_licenses(pool, actor_id, req.query_first("limit"))
                .map_err(map_err)?,
        ),
    };
    Ok(Some(private_no_store_json(status, &payload)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::education::tests::{ctx_for, header_val, make_state, req};
    use crate::routes::education::{handle as edu_handle, is_education_lti_path, matches_path};
    use bytes::Bytes;
    use serde_json::json;

    fn err_cache_control(err: &ApiError) -> Option<&str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn collapses_double_slashes_and_preserves_case_sensitive_ids() {
        let r = req(
            HttpMethod::Post,
            "//api//EDUCATION//Classes//Cls_AbC//Invites//Inv_9X//REVOKE",
            None,
        );
        assert!(matches_path(&r.path));
        assert!(!is_education_lti_path(&r.path));
        let segs = collapsed_orig_segments(&r);
        assert_eq!(
            match_route(&r.method, &segs),
            Some(CoreRoute::RevokeInvite("Cls_AbC", "Inv_9X"))
        );

        let r2 = req(
            HttpMethod::Post,
            "/api//Education/INSTITUTIONS/Inst_MiXeD/LICENSES/Lic_42/VOID/",
            None,
        );
        assert_eq!(
            match_route(&r2.method, &collapsed_orig_segments(&r2)),
            Some(CoreRoute::VoidLicense("Inst_MiXeD", "Lic_42"))
        );

        let cases = [
            (HttpMethod::Post, "/api/education/institutions", CoreRoute::CreateInstitution),
            (HttpMethod::Get, "/api/education/institutions", CoreRoute::ListMyInstitutions),
            (HttpMethod::Post, "/api/education/institutions/I1/classes", CoreRoute::CreateClass("I1")),
            (HttpMethod::Get, "/api/education/institutions/I1/classes", CoreRoute::ListClasses("I1")),
            (HttpMethod::Get, "/api/education/classes/me", CoreRoute::ListMyClasses),
            (HttpMethod::Post, "/api/education/classes/C1/invites", CoreRoute::CreateInvite("C1")),
            (HttpMethod::Post, "/api/education/classes/C1/invites/students", CoreRoute::CreateStudentInvites("C1")),
            (HttpMethod::Get, "/api/education/classes/C1/invites", CoreRoute::ListInvites("C1")),
            (HttpMethod::Post, "/api/education/classes/join", CoreRoute::JoinClass),
            (HttpMethod::Get, "/api/education/institutions/I1/enrollment", CoreRoute::Enrollment("I1")),
            (HttpMethod::Post, "/api/education/classes/C1/members/M1/remove", CoreRoute::RemoveStudent("C1", "M1")),
            (HttpMethod::Get, "/api/education/classes/C1/members", CoreRoute::ListClassMembers("C1")),
            (HttpMethod::Post, "/api/education/classes/C1/assignments", CoreRoute::CreateAssignment("C1")),
            (HttpMethod::Get, "/api/education/classes/C1/assignments", CoreRoute::ListAssignments("C1")),
            (HttpMethod::Post, "/api/education/assignments/A1/submissions", CoreRoute::SubmitAssignment("A1")),
            (HttpMethod::Get, "/api/education/assignments/A1/submissions", CoreRoute::ListSubmissions("A1")),
            (HttpMethod::Post, "/api/education/submissions/S1/grades", CoreRoute::GradeSubmission("S1")),
            (HttpMethod::Post, "/api/education/submissions/S1/pass", CoreRoute::MarkSubmissionPassed("S1")),
            (HttpMethod::Get, "/api/education/classes/C1/lesson-plan", CoreRoute::GetLessonPlan("C1")),
            (HttpMethod::Put, "/api/education/classes/C1/lesson-plan", CoreRoute::SaveLessonPlan("C1")),
            (HttpMethod::Post, "/api/education/institutions/I1/licenses", CoreRoute::RecordLicense("I1")),
            (HttpMethod::Get, "/api/education/institutions/I1/licenses", CoreRoute::ListLicenses("I1")),
            (HttpMethod::Get, "/api/admin/education/licenses", CoreRoute::ListAdminLicenses),
        ];
        for (method, path, expected) in cases {
            let r = req(method, path, None);
            assert_eq!(match_route(&r.method, &collapsed_orig_segments(&r)), Some(expected));
        }
        assert!(match_route(&HttpMethod::Delete, &["api", "education", "institutions"]).is_none());
    }

    #[test]
    fn fails_closed_503_without_pg_rw_and_maps_gone_410_and_flag_fallback() {
        let (state, ledger) = make_state(None);
        assert!(!state.config.is_pg17_domain_enabled(EDUCATION_DOMAIN));

        // pg_rw 미설정 시 모든 핵심·관리자 경로는 503 DATABASE_UNAVAILABLE + private, no-store, max-age=0
        for (method, path) in [
            (HttpMethod::Post, "/api/education/institutions"),
            (HttpMethod::Get, "//api//EDUCATION//institutions"),
            (HttpMethod::Get, "/api/admin/education/licenses"),
            (HttpMethod::Put, "/api/education/classes/Cls_1/lesson-plan"),
        ] {
            let Err(err) = handle(&state, &req(method, path, None), &ctx_for(Some("u-1"))) else {
                panic!("expected 503 for {path}");
            };
            assert_eq!(err.status, 503);
            assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
            assert_eq!(err_cache_control(&err), Some("private, no-store, max-age=0"));
        }

        // GONE -> 410, Unavailable -> 503 DATABASE_UNAVAILABLE (원시 오류/DSN 비노출)
        let gone_err = map_err(PgRwError::Conflict {
            code: Some("GONE".into()),
            message: "만료되었어요.".into(),
            details: None,
        });
        assert_eq!(gone_err.status, 410);
        assert_eq!(gone_err.body["error"], json!("Gone"));
        assert_eq!(err_cache_control(&gone_err), Some("private, no-store, max-age=0"));

        let unavail_err = map_err(PgRwError::Unavailable(
            "postgres://secret:pw@host/db SQLSTATE 42P01".into(),
        ));
        assert_eq!(unavail_err.status, 503);
        let serialized = unavail_err.body.to_string();
        assert!(!serialized.contains("postgres://") && !serialized.contains("SQLSTATE"));
        assert_eq!(err_cache_control(&unavail_err), Some("private, no-store, max-age=0"));

        // 미인증 요청은 잘못된 JSON 본문이어도 본문 파싱 전에 403("로그인이 필요해요.")
        let mut bad_json_req = req(HttpMethod::Post, "/api/education/institutions", None);
        bad_json_req.body = Bytes::from_static(b"{not-json");
        let auth_err = require_user_id_no_store(&ctx_for(None)).unwrap_err();
        assert_eq!(auth_err.status, 403);
        assert_eq!(auth_err.body["message"], json!("로그인이 필요해요."));
        assert_eq!(err_cache_control(&auth_err), Some("private, no-store, max-age=0"));
        let json_err = parse_json_value_no_store(&bad_json_req).unwrap_err();
        assert_eq!(json_err.status, 400);
        assert_eq!(err_cache_control(&json_err), Some("private, no-store, max-age=0"));

        // 플래그 비활성 시 기존 원장 경로로 정상 폴백
        let fallback_res = edu_handle(
            &state,
            &ledger,
            &req(HttpMethod::Get, "/api/education/institutions", None),
            &ctx_for(Some("u-1")),
        )
        .unwrap()
        .unwrap();
        assert_eq!(fallback_res.status, 200);
        assert_eq!(
            header_val(&fallback_res, "cache-control"),
            Some("private, no-store, max-age=0")
        );
    }
}
