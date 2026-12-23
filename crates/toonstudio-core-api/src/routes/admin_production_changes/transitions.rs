#![forbid(unsafe_code)]
//! 제작 변경 요청 10-상태 전이 머신·신선도·사후 검증 게이트.

use std::collections::HashSet;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4};

use super::workflow::{
    has_resolution_evidence, parse_strict_datetime_ms, validate_data, WorkflowActor,
    PRODUCTION_CHANGE_RECORD_MAX_BYTES,
};

const HOUR_MS: i64 = 3_600_000;

fn scope_slice(data: &Value) -> Value {
    let mut map = data.as_object().cloned().unwrap_or_default();
    for k in ["notes", "nextAction", "links", "application", "verification"] {
        map.remove(k);
    }
    Value::Object(map)
}

fn is_before(a: &str, b: &str) -> bool {
    match (parse_strict_datetime_ms(a), parse_strict_datetime_ms(b)) {
        (Some(am), Some(bm)) => am < bm,
        _ => false,
    }
}

fn str_at<'a>(v: &'a Value, path: &[&str]) -> &'a str {
    let mut cur = v;
    for k in path {
        cur = &cur[*k];
    }
    cur.as_str().unwrap_or("")
}

pub fn allowed_transitions(status: &str) -> &'static [&'static str] {
    match status {
        "draft" => &["submitted"],
        "submitted" => &["analysis", "draft"],
        "analysis" => &["review", "draft"],
        "review" => &["approved", "rejected", "analysis"],
        "approved" => &["scheduled", "applied", "review"],
        "rejected" => &["draft", "closed"],
        "scheduled" => &["applied", "review"],
        "applied" => &["verified"],
        "verified" => &["closed", "applied"],
        _ => &[],
    }
}

fn require_valid_approval(record: &Value) -> Result<(), String> {
    let valid = record["approval"]["valid"].as_bool().unwrap_or(false);
    if !valid || record["approval"]["scopeVersion"].as_u64() != record["scopeVersion"].as_u64() {
        return Err("현재 변경 범위에 맞는 유효한 승인이 필요해요.".into());
    }
    Ok(())
}

fn application_issues(record: &Value) -> Vec<String> {
    let mut issues = Vec::new();
    let data = &record["data"];
    let cs = str_at(data, &["conflictState"]);
    let cf = &data["conflict"];
    let app = &data["application"];
    if matches!(cs, "unknown" | "open") {
        issues.push("충돌 여부를 확인하고 충돌을 해결한 기록이 필요해요.".into());
    }
    if cs == "resolved" {
        if str_at(cf, &["resultRevision"]).is_empty()
            || str_at(cf, &["resolutionNotes"]).is_empty()
            || str_at(cf, &["resolutionEvidence"]).is_empty()
            || str_at(cf, &["resolvedBy"]).is_empty()
            || str_at(cf, &["resolvedAt"]).is_empty()
            || str_at(cf, &["method"]) == "unknown"
        {
            issues.push(
                "충돌 해결 방법·설명·근거·담당자·시각·결과 Revision을 모두 기록해 주세요.".into(),
            );
        }
        if str_at(cf, &["resultRevision"]) != str_at(app, &["resultRevision"]) {
            issues.push("충돌 해결 Revision과 실제 적용 Revision이 일치해야 해요.".into());
        }
    }
    if str_at(app, &["appliedAt"]).is_empty()
        || str_at(app, &["appliedBy"]).is_empty()
        || str_at(app, &["resultRevision"]).is_empty()
        || str_at(app, &["evidenceUrl"]).is_empty()
    {
        issues.push("실제 적용 시각·적용자·결과 Revision·근거 링크가 필요해요.".into());
    }
    if record["approval"].is_object()
        && is_before(
            str_at(app, &["appliedAt"]),
            str_at(record, &["approval", "at"]),
        )
    {
        issues.push("실제 적용 시각은 승인 시각보다 빠를 수 없어요.".into());
    }
    if !str_at(cf, &["resolvedAt"]).is_empty()
        && is_before(str_at(app, &["appliedAt"]), str_at(cf, &["resolvedAt"]))
    {
        issues.push("실제 적용 시각은 충돌 해결 시각보다 빠를 수 없어요.".into());
    }
    issues
}

pub fn freshness(record: &Value, now_ms: i64) -> (&'static str, String) {
    let ver = &record["data"]["verification"];
    let app = &record["data"]["application"];
    let tests = ver["tests"].as_array().map_or(&[][..], Vec::as_slice);
    let mut obs_ms = Vec::new();
    for s in [str_at(ver, &["verifiedAt"]), str_at(ver, &["afterCapturedAt"])] {
        if let Some(ms) = parse_strict_datetime_ms(s) {
            obs_ms.push(ms);
        }
    }
    for t in tests {
        if let Some(ms) = parse_strict_datetime_ms(str_at(t, &["ranAt"])) {
            obs_ms.push(ms);
        }
    }
    let Some(&latest_ms) = obs_ms.iter().max() else {
        return ("unknown", "검증 대상 Revision 또는 확인 시각이 미확인이에요.".into());
    };
    let (app_rev, target_rev) = (
        str_at(app, &["resultRevision"]),
        str_at(ver, &["targetRevision"]),
    );
    if app_rev.is_empty() || target_rev.is_empty() {
        return ("unknown", "검증 대상 Revision 또는 확인 시각이 미확인이에요.".into());
    }
    if obs_ms.iter().any(|&ms| ms > now_ms) {
        return ("unknown", "미래의 증빙 시각은 확인 기록으로 사용할 수 없어요.".into());
    }
    let after_rev = str_at(ver, &["afterRevision"]);
    if target_rev != app_rev
        || (!after_rev.is_empty() && after_rev != app_rev)
        || tests
            .iter()
            .any(|t| !str_at(t, &["revision"]).is_empty() && str_at(t, &["revision"]) != app_rev)
    {
        return ("changed", "검증 증빙의 Revision이 실제 적용 Revision과 달라요.".into());
    }
    let required: Vec<&Value> = tests
        .iter()
        .filter(|t| t["required"].as_bool() == Some(true))
        .collect();
    if str_at(ver, &["verifiedAt"]).is_empty()
        || str_at(ver, &["verifiedBy"]).is_empty()
        || str_at(ver, &["afterCaptureUrl"]).is_empty()
        || str_at(ver, &["afterCapturedAt"]).is_empty()
        || after_rev.is_empty()
        || str_at(ver, &["result"]) == "unknown"
        || required.is_empty()
        || required.iter().any(|t| {
            str_at(t, &["name"]).is_empty()
                || str_at(t, &["url"]).is_empty()
                || str_at(t, &["ranAt"]).is_empty()
                || str_at(t, &["revision"]).is_empty()
                || str_at(t, &["result"]) == "unknown"
        })
    {
        return (
            "unknown",
            "검증자·확인 시각·변경 후 캡처 또는 필수 테스트 근거가 미확인이에요.".into(),
        );
    }
    let hours = ver["freshnessHours"].as_i64().unwrap_or(72);
    let limit = now_ms - hours * HOUR_MS;
    let mut req_times = vec![
        parse_strict_datetime_ms(str_at(ver, &["verifiedAt"])).unwrap_or(0),
        parse_strict_datetime_ms(str_at(ver, &["afterCapturedAt"])).unwrap_or(0),
    ];
    for t in &required {
        req_times.push(parse_strict_datetime_ms(str_at(t, &["ranAt"])).unwrap_or(0));
    }
    if latest_ms < limit || req_times.iter().any(|&ms| ms < limit) {
        return (
            "stale",
            format!("최신 증빙 또는 필수 테스트가 {hours}시간의 유효기간을 지났어요."),
        );
    }
    ("fresh", format!("적용 Revision 기준 {hours}시간 이내의 확인 기록이에요."))
}

pub fn verification_issues(record: &Value, now_ms: i64) -> Vec<String> {
    if let Err(err) = validate_data(&record["data"], now_ms) {
        return vec![err];
    }
    let data = &record["data"];
    let ver = &data["verification"];
    let app = &data["application"];
    let (base_rev, app_rev, applied_at) = (
        str_at(data, &["baseRevision"]),
        str_at(app, &["resultRevision"]),
        str_at(app, &["appliedAt"]),
    );
    let mut issues = application_issues(record);
    if str_at(ver, &["beforeCaptureUrl"]).is_empty()
        || str_at(ver, &["beforeCapturedAt"]).is_empty()
        || str_at(ver, &["beforeRevision"]).is_empty()
    {
        issues.push("변경 전 캡처·촬영 시각·Revision이 필요해요.".into());
    }
    if str_at(ver, &["afterCaptureUrl"]).is_empty()
        || str_at(ver, &["afterCapturedAt"]).is_empty()
        || str_at(ver, &["afterRevision"]).is_empty()
    {
        issues.push("변경 후 캡처·촬영 시각·Revision이 필요해요.".into());
    }
    if !base_rev.is_empty()
        && !str_at(ver, &["beforeRevision"]).is_empty()
        && str_at(ver, &["beforeRevision"]) != base_rev
    {
        issues.push("변경 전 캡처 Revision은 요청의 기준 Revision과 일치해야 해요.".into());
    }
    if !applied_at.is_empty()
        && !str_at(ver, &["beforeCapturedAt"]).is_empty()
        && is_before(applied_at, str_at(ver, &["beforeCapturedAt"]))
    {
        issues.push("변경 전 캡처 시각은 실제 적용 시각보다 늦을 수 없어요.".into());
    }
    if is_before(str_at(ver, &["afterCapturedAt"]), applied_at) {
        issues.push("변경 후 캡처는 적용 이후에 확인해야 해요.".into());
    }
    if str_at(ver, &["targetRevision"]).is_empty()
        || str_at(ver, &["targetRevision"]) != app_rev
        || str_at(ver, &["afterRevision"]) != app_rev
    {
        issues.push("검증 대상·변경 후 캡처·실제 적용 Revision이 일치해야 해요.".into());
    }
    let tests = ver["tests"].as_array().map_or(&[][..], Vec::as_slice);
    let required: Vec<&Value> = tests
        .iter()
        .filter(|t| t["required"].as_bool() == Some(true))
        .collect();
    if required.is_empty() {
        issues.push("최소 1개의 필수 테스트가 필요해요.".into());
    }
    for t in &required {
        let label = match str_at(t, &["name"]) {
            "" => "이름 미확인",
            n => n,
        };
        if str_at(t, &["name"]).is_empty()
            || str_at(t, &["result"]) != "pass"
            || str_at(t, &["url"]).is_empty()
            || str_at(t, &["ranAt"]).is_empty()
            || str_at(t, &["revision"]) != app_rev
        {
            issues.push(format!(
                "필수 테스트 ‘{label}’의 이름·통과 결과·근거·실행 시각·대상 Revision을 확인해 주세요."
            ));
        }
        if is_before(str_at(t, &["ranAt"]), applied_at) {
            issues.push(format!("필수 테스트 ‘{label}’는 적용 이후에 실행해야 해요."));
        }
    }
    for t in tests.iter().filter(|t| t["required"].as_bool() != Some(true)) {
        let label = match str_at(t, &["name"]) {
            "" => "이름 미확인",
            n => n,
        };
        match str_at(t, &["result"]) {
            "fail" => issues.push(format!(
                "선택 테스트 ‘{label}’가 실패했어요. 해결을 확인한 뒤 검증을 완료해 주세요."
            )),
            "unknown" | "partial" => {
                issues.push(format!("선택 테스트 ‘{label}’의 미확인 결과가 남아 있어요."));
            }
            _ => {}
        }
    }
    if str_at(ver, &["result"]) != "pass" {
        issues.push("검증 결과가 통과여야 해요.".into());
    }
    let reg = str_at(ver, &["regression"]);
    if !matches!(reg, "none" | "resolved") {
        issues.push("회귀가 없거나 해결되었음을 확인해 주세요.".into());
    }
    if reg == "resolved" && !has_resolution_evidence(str_at(ver, &["summary"])) {
        issues.push("회귀를 해결한 경우 검증 요약에 해결 근거 링크를 남겨 주세요.".into());
    }
    if str_at(ver, &["verifiedBy"]).is_empty()
        || str_at(ver, &["verifiedAt"]).is_empty()
        || str_at(ver, &["summary"]).is_empty()
    {
        issues.push("검증자·확인 시각·검증 요약이 필요해요.".into());
    }
    let verified_at = str_at(ver, &["verifiedAt"]);
    if is_before(verified_at, applied_at) {
        issues.push("검증 확인 시각은 실제 적용 이후여야 해요.".into());
    }
    if is_before(verified_at, str_at(ver, &["afterCapturedAt"]))
        || required
            .iter()
            .any(|t| is_before(verified_at, str_at(t, &["ranAt"])))
    {
        issues.push("검증 확인 시각은 변경 후 캡처와 필수 테스트 이후여야 해요.".into());
    }
    if ver["unknownsReviewed"].as_bool() != Some(true)
        || !str_at(ver, &["unknowns"]).trim().is_empty()
    {
        issues.push("남은 미확인 항목을 모두 확인하고 미확인 검토 완료를 체크해 주세요.".into());
    }
    let (key, reason) = freshness(record, now_ms);
    if key != "fresh" {
        issues.push(reason);
    }
    let mut seen = HashSet::new();
    issues.retain(|m| seen.insert(m.clone()));
    issues
}

fn append_audit(
    mut record: Value,
    actor: &WorkflowActor,
    action: &str,
    from: &str,
    note: &str,
    at: &str,
) -> Result<Value, String> {
    let to = str_at(&record, &["status"]).to_string();
    let version = record["version"].as_u64().unwrap_or(1);
    record["updatedAt"] = json!(at);
    if let Some(hist) = record["history"].as_array_mut() {
        hist.push(json!({
            "id": random_uuid_v4(),
            "at": at,
            "actor": actor.display_name,
            "action": action,
            "from": from,
            "to": to,
            "note": note,
            "version": version,
        }));
    }
    if serde_json::to_vec(&record).map_or(usize::MAX, |b| b.len())
        > PRODUCTION_CHANGE_RECORD_MAX_BYTES
    {
        return Err(
            "변경 요청과 이력이 2MiB 저장 한도를 넘어요. 원본을 보존하고 후속 요청을 만들어 주세요."
                .into(),
        );
    }
    Ok(record)
}

pub fn create_record(input: &Value, actor: &WorkflowActor, now_ms: u64) -> Result<Value, String> {
    let at = format_iso8601_utc(now_ms);
    let data = validate_data(input, now_ms as i64)?;
    let id = random_uuid_v4();
    let code = format!("CR-{}", id[..8].to_ascii_uppercase());
    let record = json!({
        "id": id, "code": code, "status": "draft", "version": 1, "scopeVersion": 1,
        "createdAt": at, "updatedAt": at, "createdBy": actor.display_name,
        "data": data, "approval": Value::Null, "history": [],
    });
    append_audit(record, actor, "요청 생성", "draft", "초안으로 생성", &at)
}

pub fn update_record(
    record: &Value,
    input: &Value,
    actor: &WorkflowActor,
    now_ms: u64,
) -> Result<Value, String> {
    let at = format_iso8601_utc(now_ms);
    let data = validate_data(input, now_ms as i64)?;
    let status = str_at(record, &["status"]);
    let scope_changed = scope_slice(&record["data"]) != scope_slice(&data);
    if scope_changed && matches!(status, "applied" | "verified" | "closed") {
        return Err(
            "적용 또는 종료된 요청의 변경 범위는 수정할 수 없어요. 후속 요청을 만들어 주세요."
                .into(),
        );
    }
    if matches!(status, "applied" | "verified" | "closed")
        && record["data"]["application"] != data["application"]
    {
        return Err(
            "이미 적용된 결과 스냅샷은 수정할 수 없어요. 추가 내용은 메모에 남겨 주세요.".into(),
        );
    }
    if record["data"] == data {
        return Ok(record.clone());
    }
    let mut updated = record.clone();
    updated["data"] = data;
    updated["version"] = json!(record["version"].as_u64().unwrap_or(1) + 1);
    updated["scopeVersion"] =
        json!(record["scopeVersion"].as_u64().unwrap_or(1) + u64::from(scope_changed));
    let (mut action, mut note) = ("요청 수정", "입력 내용 저장");
    if scope_changed && updated["approval"].is_object() {
        updated["approval"]["valid"] = json!(false);
        if matches!(status, "approved" | "scheduled") {
            updated["status"] = json!("review");
        }
        action = "승인 범위 변경";
        note = "변경 범위가 수정되어 이전 승인을 무효화했습니다. 재검토가 필요합니다.";
    }
    if status == "verified" && !verification_issues(&updated, now_ms as i64).is_empty() {
        updated["status"] = json!("applied");
        action = "재검증 필요";
        note = "검증 근거 또는 확인 상태가 변경되어 적용 상태로 되돌렸습니다.";
    }
    if status == "closed"
        && record["data"]["verification"] != updated["data"]["verification"]
        && !verification_issues(&updated, now_ms as i64).is_empty()
    {
        return Err(
            "종료된 요청의 검증 근거를 무효화할 수 없어요. 후속 요청에 재검증 내용을 남겨 주세요."
                .into(),
        );
    }
    append_audit(updated, actor, action, status, note, &at)
}

pub fn transition_record(
    record: &Value,
    target_status: &str,
    raw_note: &str,
    actor: &WorkflowActor,
    now_ms: u64,
) -> Result<Value, String> {
    let at = format_iso8601_utc(now_ms);
    let note = raw_note.trim();
    validate_data(&record["data"], now_ms as i64)?;
    let from = str_at(record, &["status"]);
    if !allowed_transitions(from).contains(&target_status) {
        return Err("현재 상태에서 선택한 상태로 이동할 수 없어요.".into());
    }
    let data = &record["data"];
    if target_status == "submitted"
        && (str_at(data, &["title"]).is_empty()
            || str_at(data, &["description"]).is_empty()
            || str_at(data, &["nextAction"]).is_empty())
    {
        return Err("제출하려면 제목·변경 목적·다음 조치를 입력해 주세요.".into());
    }
    if target_status == "approved" {
        if str_at(data, &["title"]).is_empty()
            || str_at(data, &["description"]).is_empty()
            || str_at(data, &["nextAction"]).is_empty()
            || str_at(data, &["conflict", "impactScope"]).is_empty()
        {
            return Err("승인하려면 제목·변경 목적·다음 조치·영향 범위를 입력해 주세요.".into());
        }
        if str_at(data, &["impact"]) == "unknown"
            || str_at(data, &["conflictState"]) == "unknown"
            || str_at(data, &["conflict", "publishingImpact"]) == "unknown"
        {
            return Err("영향도·충돌 여부·퍼블리싱 영향을 확인한 뒤 승인해 주세요.".into());
        }
        if note.is_empty() {
            return Err("승인 결정 메모를 입력해 주세요.".into());
        }
    }
    if target_status == "rejected" && note.is_empty() {
        return Err("반려 사유를 입력해 주세요.".into());
    }
    if target_status == "scheduled" {
        require_valid_approval(record)?;
        let sched = str_at(data, &["application", "scheduledAt"]);
        if parse_strict_datetime_ms(sched).is_none_or(|ms| ms <= now_ms as i64) {
            return Err("예약 시각은 현재보다 미래로 지정해 주세요.".into());
        }
    }
    if target_status == "applied" && from != "verified" {
        require_valid_approval(record)?;
        let issues = application_issues(record);
        if !issues.is_empty() {
            return Err(issues.join(" "));
        }
    }
    if target_status == "verified" || (target_status == "closed" && from == "verified") {
        require_valid_approval(record)?;
        let issues = verification_issues(record, now_ms as i64);
        if !issues.is_empty() {
            return Err(issues.join(" "));
        }
    }
    if target_status == "closed" && note.is_empty() {
        return Err("종료 이유를 입력해 주세요.".into());
    }
    let mut updated = record.clone();
    updated["status"] = json!(target_status);
    updated["version"] = json!(record["version"].as_u64().unwrap_or(1) + 1);
    if target_status == "approved" {
        updated["approval"] = json!({
            "by": actor.display_name,
            "userId": actor.user_id,
            "at": at,
            "scopeVersion": record["scopeVersion"],
            "note": note,
            "valid": true,
        });
    }
    if matches!(target_status, "review" | "rejected" | "draft" | "analysis")
        && updated["approval"].is_object()
    {
        updated["approval"]["valid"] = json!(false);
    }
    let audit_note = if note.is_empty() { "상태 변경 기록" } else { note };
    append_audit(updated, actor, "상태 변경", from, audit_note, &at)
}
