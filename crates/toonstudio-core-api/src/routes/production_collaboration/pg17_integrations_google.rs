#![forbid(unsafe_code)]
//! PG17 직접 연동: Google OAuth 콜백 · Calendar 동기화 · Gmail 초안 · Drive 업로드 (4개 라우트).
//!
//! - `google/callback`은 `consume_oauth_state` 이전에 로그인 계정을 검증해 미인증 소각을 차단한다.
//! - 모든 Google API 호출은 `consume_oauth_state`/`begin_mutation` 커밋 이후 트랜잭션 바깥에서 수행한다.

use bytes::Bytes;
use serde_json::{json, Value};

use crate::crypto::{base64_encode, base64url_encode, sha256_hex};
use crate::http_types::{percent_encode_component, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::integrations_store::{
    self as pg_int, UpsertConnectionInput,
};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::integrations_artifacts_oauth::{
    append_redirect_query, auth_hdr, build_calendar_events, build_calendar_ics,
    build_project_backup, build_provenance, build_tax_invoice_csv, credential_from_token_json,
    encrypt_google_cred, external_fetch_json, google_token_post, gs, load_integration_config,
    parse_email_draft, sha256_prefixed, ExternalCallError, DRIVE_ARTIFACTS,
};
use super::pg17::{
    map_pg_rw_err, parse_json_object_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool, require_uuid_pg, PRIVATE_NO_STORE,
};
use super::pg17_integrations_artifacts::{
    auth_project_pg, load_or_refresh_google_cred_pg, preflight_google_connection_pg, run_fenced_pg,
};

pub(super) fn handle_google_callback(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    // 미인증 요청이 피해자의 OAuth state를 선소각하지 못하도록 로그인 계정을 먼저 검증한다.
    let actor_id = require_actor_id(
        ctx,
        "Google 연결은 시작한 계정으로 로그인한 브라우저에서만 완료할 수 있어요. 다시 로그인한 뒤 연결을 새로 시작해 주세요.",
    )?;
    let raw_state = req
        .query_first("state")
        .filter(|s| (32..=1024).contains(&s.len()))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("Google OAuth state 파라미터가 올바르지 않아요."))
        })?;
    let raw_code = req.query_first("code");
    let raw_err = req.query_first("error");
    if raw_code.is_some() == raw_err.is_some() {
        return Err(private_no_store_err(ApiError::bad_request(
            "Google OAuth callback requires exactly one of code or error",
        )));
    }
    let code = raw_code
        .map(|s| {
            if !s.is_empty() && s.len() <= 4096 {
                Ok(s)
            } else {
                Err(private_no_store_err(ApiError::bad_request(
                    "Google OAuth code가 올바르지 않아요.",
                )))
            }
        })
        .transpose()?;
    let err_param = raw_err
        .map(|s| {
            if !s.is_empty() && s.len() <= 256 {
                Ok(s)
            } else {
                Err(private_no_store_err(ApiError::bad_request(
                    "Google OAuth error가 올바르지 않아요.",
                )))
            }
        })
        .transpose()?;
    let state_hash = sha256_prefixed(raw_state.as_bytes());
    // consume_oauth_state는 actorUserId 조건으로 여기서 커밋되고 반환된다 — 외부 HTTP 호출은 그 이후에만 실행한다.
    let consumed = pg_int::consume_oauth_state(pool, &state_hash, &actor_id)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request(
                "Google 연결 요청이 만료되었거나 이미 사용됐어요.",
            ))
        })?;
    if consumed.actor_user_id != actor_id {
        return Err(private_no_store_err(ApiError::forbidden(
            "Google 연결은 시작한 계정으로 로그인한 브라우저에서만 완료할 수 있어요. 다시 로그인한 뒤 연결을 새로 시작해 주세요.",
        )));
    }
    let see_other = |loc: &str| {
        let mut r = HttpResponse::empty(303);
        r.set_header("Location", loc);
        r.set_header("Cache-Control", PRIVATE_NO_STORE);
        r
    };
    if let Some(err_val) = err_param {
        return Ok(see_other(&append_redirect_query(
            &consumed.redirect_path,
            &[("integration", "google"), ("status", "denied"), ("error", err_val)],
        )));
    }
    let _ = auth_project_pg(pool, ctx, &consumed.project_id, "view")?;
    let cfg = load_integration_config(state);
    let enc_key = cfg
        .google_encryption_key
        .as_ref()
        .filter(|_| cfg.google_configured)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("google_workspace_not_configured"))
        })?;
    let form = format!(
        "code={}&client_id={}&client_secret={}&redirect_uri={}&grant_type=authorization_code",
        percent_encode_component(code.unwrap_or("")),
        percent_encode_component(cfg.google_client_id.as_deref().unwrap_or("")),
        percent_encode_component(cfg.google_client_secret.as_deref().unwrap_or("")),
        percent_encode_component(cfg.google_redirect_uri.as_deref().unwrap_or(""))
    );
    let cred = credential_from_token_json(
        &google_token_post(state, form, cfg.timeout_ms)
            .map_err(|e| private_no_store_err(e.to_api_error()))?,
        None,
    )
    .map_err(|e| private_no_store_err(e.to_api_error()))?;
    let user = external_fetch_json(
        state,
        "GET",
        "https://openidconnect.googleapis.com/v1/userinfo",
        vec![("Authorization".into(), auth_hdr(&cred))],
        None,
        cfg.timeout_ms,
    )
    .map_err(|e| private_no_store_err(e.to_api_error()))?;
    let email = user
        .get("email")
        .or_else(|| user.get("sub"))
        .and_then(Value::as_str)
        .map(str::to_string);
    let encrypted = encrypt_google_cred(&cred, enc_key).map_err(private_no_store_err)?;
    let scopes: Vec<String> = gs(&cred, "scope")
        .split_whitespace()
        .map(str::to_string)
        .collect();
    let expires_at_iso = cred.get("expiresAt").and_then(Value::as_str).map(str::to_string);
    pg_int::upsert_connection(
        pool,
        UpsertConnectionInput {
            project_id: consumed.project_id,
            actor_user_id: actor_id,
            ciphertext: encrypted,
            external_account_id: email,
            scopes,
            expires_at_iso,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(see_other(&append_redirect_query(
        &consumed.redirect_path,
        &[("integration", "google"), ("status", "connected")],
    )))
}

pub(super) fn handle_google_calendar_sync(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, agg) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let body = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    let mutation_id = require_uuid_pg(body.get("mutationId"), "mutationId")?;
    let cfg = load_integration_config(state);
    let events = build_calendar_events(&agg, cfg.public_origin.as_deref());
    if events.len() > 250 {
        return Err(private_no_store_err(ApiError::bad_request(
            "한 번에 Google Calendar로 동기화할 수 있는 일정은 250개 이하예요.",
        )));
    }
    preflight_google_connection_pg(pool, &cfg, &actor_id, &project_id)?;
    let req_val = json!({
        "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)),
        "events": events.iter().map(|e| json!({ "key": e["key"], "startsAt": e["startsAt"], "endsAt": e["endsAt"] })).collect::<Vec<_>>(),
    });
    let res = run_fenced_pg(
        pool,
        &project_id,
        &actor_id,
        &mutation_id,
        "google-calendar",
        "sync-events",
        &req_val,
        Some(cfg.daily_limits.google_calendar_syncs),
        || {
            let auth = auth_hdr(&load_or_refresh_google_cred_pg(
                state,
                pool,
                &cfg,
                &actor_id,
                &project_id,
            )?);
            let mut synced = Vec::with_capacity(events.len());
            for ev in &events {
                let key = gs(ev, "key");
                let ev_id = &sha256_hex(format!("{project_id}:{key}").as_bytes())[..40];
                let payload = Bytes::from(
                    json!({
                        "id": ev_id, "summary": ev["title"],
                        "description": format!("{}\n\n{}", gs(ev, "description"), gs(ev, "url")),
                        "start": { "dateTime": ev["startsAt"], "timeZone": "UTC" },
                        "end": { "dateTime": ev["endsAt"], "timeZone": "UTC" },
                        "extendedProperties": { "private": { "toonstudioProjectId": project_id, "toonstudioEventKey": key } },
                    })
                    .to_string(),
                );
                let hdrs = vec![
                    ("Authorization".into(), auth.clone()),
                    ("Content-Type".into(), "application/json".into()),
                ];
                let item = match external_fetch_json(
                    state,
                    "POST",
                    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
                    hdrs.clone(),
                    Some(payload.clone()),
                    cfg.timeout_ms,
                ) {
                    Ok(v) => v,
                    Err(e) if e.http_status == Some(409) => external_fetch_json(
                        state,
                        "PUT",
                        &format!("https://www.googleapis.com/calendar/v3/calendars/primary/events/{ev_id}"),
                        hdrs,
                        Some(payload),
                        cfg.timeout_ms,
                    )?,
                    Err(e) => return Err(e),
                };
                synced.push(item);
            }
            Ok((json!({ "synced": synced.len(), "events": synced }), None))
        },
    )?;
    Ok(private_no_store_json(201, &res))
}

pub(super) fn handle_gmail_draft(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, _) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    let d = parse_email_draft(&map).map_err(private_no_store_err)?;
    let cfg = load_integration_config(state);
    preflight_google_connection_pg(pool, &cfg, &actor_id, &project_id)?;
    let req_val = Value::Object(map);
    let res = run_fenced_pg(
        pool,
        &project_id,
        &actor_id,
        &d.mutation_id,
        "google-gmail",
        "create-draft",
        &req_val,
        Some(cfg.daily_limits.gmail_drafts),
        || {
            let cred =
                load_or_refresh_google_cred_pg(state, pool, &cfg, &actor_id, &project_id)?;
            let mut lines = vec![format!("To: {}", d.to.join(", "))];
            if !d.cc.is_empty() {
                lines.push(format!("Cc: {}", d.cc.join(", ")));
            }
            lines.extend([
                format!("Subject: =?UTF-8?B?{}?=", base64_encode(d.subject.as_bytes())),
                "MIME-Version: 1.0".into(),
                "Content-Type: text/plain; charset=\"UTF-8\"".into(),
                "Content-Transfer-Encoding: base64".into(),
                String::new(),
                base64_encode(d.body.as_bytes()),
            ]);
            let out = external_fetch_json(
                state,
                "POST",
                "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
                vec![
                    ("Authorization".into(), auth_hdr(&cred)),
                    ("Content-Type".into(), "application/json".into()),
                ],
                Some(Bytes::from(
                    json!({ "message": { "raw": base64url_encode(lines.join("\r\n").as_bytes()) } })
                        .to_string(),
                )),
                cfg.timeout_ms,
            )?;
            let ext_id = out.get("id").and_then(Value::as_str).map(str::to_string);
            Ok((out, ext_id))
        },
    )?;
    Ok(private_no_store_json(201, &res))
}

pub(super) fn handle_google_drive_upload(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    // 본문 파싱 전에 최소 view 권한을 선확인한다.
    let (actor_id, agg) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    let mutation_id = require_uuid_pg(map.get("mutationId"), "mutationId")?;
    let artifact = map
        .get("artifact")
        .and_then(Value::as_str)
        .filter(|a| DRIVE_ARTIFACTS.contains(a))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request(
                "지원하지 않는 Google Drive 산출물 종류예요.",
            ))
        })?;
    let folder_id = match map.get("folderId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty()
                || t.len() > 200
                || !t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                return Err(private_no_store_err(ApiError::bad_request(
                    "folderId 형식이 올바르지 않아요.",
                )));
            }
            Some(t.to_string())
        }
        _ => {
            return Err(private_no_store_err(ApiError::bad_request(
                "folderId는 문자열이어야 해요.",
            )))
        }
    };
    if artifact == "project-backup" || artifact.starts_with("tax-invoice-") {
        let _ = auth_project_pg(pool, ctx, &project_id, "manage")?;
    }
    let cfg = load_integration_config(state);
    let sid: String = project_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let (file_name, src_mime, google_mime, content) = match artifact {
        "project-backup" => (
            format!("toonstudio-production-{sid}-backup.json"),
            "application/json",
            None,
            format!("{}\n", serde_json::to_string_pretty(&build_project_backup(&agg)).unwrap_or_default()),
        ),
        "calendar-ics" => (
            format!("toonstudio-production-{sid}-calendar.ics"),
            "text/calendar",
            None,
            build_calendar_ics(&agg, cfg.public_origin.as_deref()),
        ),
        "provenance-json" => (
            format!("toonstudio-production-{sid}-provenance.json"),
            "application/json",
            None,
            format!("{}\n", serde_json::to_string_pretty(&build_provenance(&agg)).unwrap_or_default()),
        ),
        "tax-invoice-csv" => (
            format!("toonstudio-production-{sid}-tax-invoices.csv"),
            "text/csv",
            None,
            build_tax_invoice_csv(&agg),
        ),
        _ => (
            format!("toonstudio-production-{sid}-tax-invoices"),
            "text/csv",
            Some("application/vnd.google-apps.spreadsheet"),
            build_tax_invoice_csv(&agg),
        ),
    };
    if content.is_empty() || content.len() > 5 * 1_024 * 1_024 {
        return Err(private_no_store_err(ApiError::bad_request(
            "google_drive_artifact_size_exceeded",
        )));
    }
    preflight_google_connection_pg(pool, &cfg, &actor_id, &project_id)?;
    let digest = sha256_prefixed(content.as_bytes());
    let req_val = json!({
        "aggregateRevision": agg.get("revision").cloned().unwrap_or_else(|| json!(0)),
        "artifact": artifact, "folderId": folder_id, "digest": digest,
    });
    let res = run_fenced_pg(
        pool,
        &project_id,
        &actor_id,
        &mutation_id,
        "google-drive",
        "upload-artifact",
        &req_val,
        Some(cfg.daily_limits.drive_uploads),
        || {
            let auth = auth_hdr(&load_or_refresh_google_cred_pg(
                state,
                pool,
                &cfg,
                &actor_id,
                &project_id,
            )?);
            let esc = |s: &str| s.replace('\\', "\\\\").replace('\'', "\\'");
            let mut preds = vec![
                "trashed = false".into(),
                format!("appProperties has {{ key='toonstudioProjectId' and value='{}' }}", esc(&project_id)),
                format!("appProperties has {{ key='toonstudioArtifact' and value='{}' }}", esc(artifact)),
            ];
            if google_mime.is_some() {
                preds.push(format!("appProperties has {{ key='toonstudioContentDigest' and value='{}' }}", esc(&digest)));
            }
            if let Some(ref fid) = folder_id {
                preds.push(format!("'{}' in parents", esc(fid)));
            }
            let list_url = format!(
                "https://www.googleapis.com/drive/v3/files?q={}&spaces=drive&pageSize=2&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,webViewLink,createdTime,modifiedTime,size)",
                percent_encode_component(&preds.join(" and "))
            );
            let existing = external_fetch_json(
                state,
                "GET",
                &list_url,
                vec![("Authorization".into(), auth.clone())],
                None,
                cfg.timeout_ms,
            )?
            .get("files")
            .and_then(Value::as_array)
            .and_then(|a| a.first())
            .cloned();
            let make_out = |f: &Value, created: bool| {
                let id = gs(f, "id").to_string();
                (
                    json!({
                        "id": id, "name": f["name"], "mimeType": f["mimeType"],
                        "webViewLink": f.get("webViewLink").cloned().unwrap_or(Value::Null),
                        "created": created, "digest": digest, "artifact": artifact,
                    }),
                    Some(id),
                )
            };
            if let Some(ref ex) = existing {
                if google_mime.is_some() {
                    return Ok(make_out(ex, false));
                }
            }
            let boundary = format!(
                "toonspectrum_{}",
                &sha256_hex(format!("{project_id}:{artifact}:{}", content.len()).as_bytes())[..24]
            );
            let mut meta = json!({
                "name": file_name,
                "mimeType": google_mime.unwrap_or(src_mime),
                "appProperties": {
                    "toonstudioProjectId": project_id,
                    "toonstudioArtifact": artifact,
                    "toonstudioContentDigest": digest,
                },
            });
            if existing.is_none() {
                if let (Some(ref fid), Value::Object(ref mut m)) = (&folder_id, &mut meta) {
                    m.insert("parents".into(), json!([fid]));
                }
            }
            let payload = format!(
                "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: {src_mime}; charset=UTF-8\r\nContent-Transfer-Encoding: binary\r\n\r\n{content}\r\n--{boundary}--\r\n"
            );
            let fields = "id,name,mimeType,webViewLink,createdTime,modifiedTime,size";
            let (method, upload_url, created) = match &existing {
                Some(ex) => (
                    "PATCH",
                    format!(
                        "https://www.googleapis.com/upload/drive/v3/files/{}?uploadType=multipart&fields={}",
                        percent_encode_component(gs(ex, "id")),
                        percent_encode_component(fields)
                    ),
                    false,
                ),
                None => (
                    "POST",
                    format!(
                        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields={}",
                        percent_encode_component(fields)
                    ),
                    true,
                ),
            };
            let file = external_fetch_json(
                state,
                method,
                &upload_url,
                vec![
                    ("Authorization".into(), auth),
                    ("Content-Type".into(), format!("multipart/related; boundary={boundary}")),
                ],
                Some(Bytes::from(payload)),
                cfg.timeout_ms,
            )?;
            if gs(&file, "id").is_empty() {
                return Err(ExternalCallError::deterministic("invalid_google_drive_file_response"));
            }
            Ok(make_out(&file, created))
        },
    )?;
    Ok(private_no_store_json(201, &res))
}
