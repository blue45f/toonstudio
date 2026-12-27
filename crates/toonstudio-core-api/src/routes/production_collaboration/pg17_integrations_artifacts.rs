#![forbid(unsafe_code)]
//! PG17 직접 연동: 공용 연동 펜싱 헬퍼 · 산출물 내보내기 · capabilities · Google 연결/해제 (10개 라우트).
//!
//! - 외부 HTTP 호출은 반드시 DB 트랜잭션 바깥에서 수행한다.
//! - Google OAuth 자격증명 AES-256-GCM 암복호화는 라우트 계층에서만 수행하고 `ciphertext`/토큰을 응답에서 제외한다.

use serde_json::{json, Value};

use crate::crypto::{
    base64url_encode, format_iso8601_utc, next_utc_midnight_ms, parse_iso8601_ms, random_bytes,
};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::integrations_store::{
    self as pg_int, BeginMutationInput, BeginMutationOutcome, CreateOauthStateInput, QuotaScope,
    UpsertConnectionInput,
};
use crate::pg_rw::production_collaboration::projects as pg_projects;
use crate::pg_rw::PgRwPool;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::integrations_artifacts_oauth::{
    attachment_res, build_calendar_events, build_calendar_ics, build_project_backup,
    build_provenance, build_signing_package, build_tax_invoice_csv, credential_from_token_json,
    decrypt_google_cred, encrypt_google_cred, google_token_post, gs, load_integration_config,
    normalize_production_redirect_path, parse_email_draft, sha256_prefixed, ExternalCallError,
    IntegrationConfig, DRIVE_ARTIFACTS, GOOGLE_SCOPES, NATIVE_TOSS_DISABLED_CODE,
};
use super::ledger::{canonical_digest, now_ms};
use super::pg17::{
    map_pg_rw_err, parse_json_object_pg, private_no_store_err, private_no_store_json,
    require_actor_id, require_id_pg, require_pg_pool, PRIVATE_NO_STORE,
};
use super::pg17_integrations_google::{
    handle_gmail_draft, handle_google_calendar_sync, handle_google_callback,
    handle_google_drive_upload,
};

pub(super) fn auth_project_pg(
    pool: &PgRwPool,
    ctx: &RequestContext,
    project_id: &str,
    cap: &str,
) -> Result<(String, Value), ApiError> {
    let actor_id = require_actor_id(ctx, "로그인이 필요해요.")?;
    let rec = pg_projects::get_project(pool, &actor_id, project_id).map_err(map_pg_rw_err)?;
    if !rec.access.view {
        return Err(private_no_store_err(ApiError::forbidden(
            "이 제작 프로젝트를 볼 권한이 없어요.",
        )));
    }
    if cap == "edit" && !rec.access.edit {
        return Err(private_no_store_err(ApiError::forbidden(
            "프로젝트 편집 권한이 필요해요.",
        )));
    }
    if cap == "manage" && !rec.access.manage {
        return Err(private_no_store_err(ApiError::forbidden(
            "프로젝트 운영 권한이 필요해요.",
        )));
    }
    Ok((actor_id, rec.aggregate))
}

fn daily_limit_429_at(resets_at: &str) -> ApiError {
    private_no_store_err(ApiError::new(
        429,
        json!({
            "statusCode": 429,
            "error": "Too Many Requests",
            "code": "zero_cost_daily_limit_reached",
            "message": "오늘의 외부 연동 한도에 도달했어요. 무료 운영을 지키려고 정한 한도예요.",
            "resetsAt": resets_at,
        }),
    ))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn run_fenced_pg<F>(
    pool: &PgRwPool,
    project_id: &str,
    actor_user_id: &str,
    mutation_id: &str,
    provider: &str,
    operation: &str,
    request_payload: &Value,
    daily_limit: Option<u64>,
    op: F,
) -> Result<Value, ApiError>
where
    F: FnOnce() -> Result<(Value, Option<String>), ExternalCallError>,
{
    let digest = format!("sha256:{}", canonical_digest(request_payload));
    let quota = daily_limit.map(|lim| (QuotaScope::PerProject, lim as i64, now_ms()));
    match pg_int::begin_mutation(
        pool,
        BeginMutationInput {
            project_id: project_id.to_string(),
            actor_user_id: actor_user_id.to_string(),
            mutation_id: mutation_id.to_string(),
            provider: provider.to_string(),
            operation: operation.to_string(),
            request_digest: digest,
        },
        quota,
    )
    .map_err(map_pg_rw_err)?
    {
        BeginMutationOutcome::Replay { response, .. } => return Ok(response),
        BeginMutationOutcome::DailyQuotaExceeded { reset_at_iso, .. } => {
            return Err(daily_limit_429_at(&reset_at_iso));
        }
        BeginMutationOutcome::Proceed => {}
    }

    // begin_mutation 트랜잭션 커밋 완료 — 외부 HTTP 호출은 DB 트랜잭션 바깥에서 수행한다.
    match op() {
        Ok((resp, ext_id)) => {
            if pg_int::complete_mutation(
                pool,
                project_id,
                actor_user_id,
                mutation_id,
                ext_id.as_deref(),
                resp.clone(),
            )
            .is_err()
            {
                let _ = pg_int::fail_mutation(
                    pool,
                    project_id,
                    actor_user_id,
                    mutation_id,
                    "uncertain",
                    "external_receipt_persistence_failed",
                    ext_id.as_deref(),
                );
                return Err(private_no_store_err(
                    ExternalCallError::uncertain("external_receipt_persistence_failed", ext_id)
                        .to_api_error(),
                ));
            }
            Ok(resp)
        }
        Err(err) => {
            let state_str = if err.uncertain { "uncertain" } else { "failed" };
            let short_code: String = err.code.chars().take(160).collect();
            let _ = pg_int::fail_mutation(
                pool,
                project_id,
                actor_user_id,
                mutation_id,
                state_str,
                &short_code,
                err.external_id.as_deref(),
            );
            Err(private_no_store_err(err.to_api_error()))
        }
    }
}

pub(super) fn preflight_google_connection_pg(
    pool: &PgRwPool,
    cfg: &IntegrationConfig,
    actor_id: &str,
    project_id: &str,
) -> Result<(), ApiError> {
    let key = cfg
        .google_encryption_key
        .as_ref()
        .filter(|_| cfg.google_configured)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("google_workspace_not_configured"))
        })?;
    let rec = pg_int::get_connection_ciphertext(pool, project_id, actor_id)
        .map_err(map_pg_rw_err)?
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("google_workspace_not_connected"))
        })?;
    let cur = decrypt_google_cred(&rec.ciphertext, key)
        .map_err(|e| private_no_store_err(ApiError::bad_request(&e.code)))?;
    if cur["expiresAt"]
        .as_str()
        .and_then(parse_iso8601_ms)
        .unwrap_or(0)
        <= (now_ms() as i64) + 60_000
        && cur["refreshToken"].as_str().is_none()
    {
        return Err(private_no_store_err(ApiError::bad_request(
            "google_refresh_token_missing",
        )));
    }
    Ok(())
}

pub(super) fn load_or_refresh_google_cred_pg(
    state: &CoreState,
    pool: &PgRwPool,
    cfg: &IntegrationConfig,
    actor_id: &str,
    project_id: &str,
) -> Result<Value, ExternalCallError> {
    let key = cfg
        .google_encryption_key
        .as_ref()
        .filter(|_| cfg.google_configured)
        .ok_or_else(|| ExternalCallError::deterministic("google_workspace_not_configured"))?;
    let conn = pg_int::get_connection_ciphertext(pool, project_id, actor_id)
        .map_err(|_| ExternalCallError::uncertain("store_unavailable", None))?
        .ok_or_else(|| ExternalCallError::deterministic("google_workspace_not_connected"))?;
    let cur = decrypt_google_cred(&conn.ciphertext, key)?;
    if cur["expiresAt"]
        .as_str()
        .and_then(parse_iso8601_ms)
        .unwrap_or(0)
        > (now_ms() as i64) + 60_000
    {
        return Ok(cur);
    }
    let refresh = cur["refreshToken"]
        .as_str()
        .ok_or_else(|| ExternalCallError::deterministic("google_refresh_token_missing"))?;
    let form = format!(
        "client_id={}&client_secret={}&refresh_token={}&grant_type=refresh_token",
        percent_encode_component(cfg.google_client_id.as_deref().unwrap_or("")),
        percent_encode_component(cfg.google_client_secret.as_deref().unwrap_or("")),
        percent_encode_component(refresh),
    );
    let next = credential_from_token_json(
        &google_token_post(state, form, cfg.timeout_ms)?,
        Some(refresh),
    )?;
    let re_enc = encrypt_google_cred(&next, key)
        .map_err(|_| ExternalCallError::uncertain("credential_encrypt_failed", None))?;
    let scopes: Vec<String> = gs(&next, "scope")
        .split_whitespace()
        .map(str::to_string)
        .collect();
    let expires_at_iso = next.get("expiresAt").and_then(Value::as_str).map(str::to_string);
    let _ = pg_int::upsert_connection(
        pool,
        UpsertConnectionInput {
            project_id: project_id.to_string(),
            actor_user_id: actor_id.to_string(),
            ciphertext: re_enc,
            external_account_id: conn.external_account_id,
            scopes,
            expires_at_iso,
        },
    );
    Ok(next)
}

fn no_store_attachment(ct: &str, filename: &str, body: String) -> HttpResponse {
    let mut res = attachment_res(ct, filename, body);
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && segs.len() == 3
        && segs[0].eq_ignore_ascii_case("integrations")
        && segs[1].eq_ignore_ascii_case("google")
        && segs[2].eq_ignore_ascii_case("callback")
    {
        return handle_google_callback(state, req, ctx).map(Some);
    }
    if segs.len() < 4
        || !segs[0].eq_ignore_ascii_case("projects")
        || !segs[2].eq_ignore_ascii_case("integrations")
    {
        return Ok(None);
    }
    let tail = &segs[3..];
    match (&req.method, tail) {
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("capabilities") => {
            handle_capabilities(state, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("calendar") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (_, agg) = auth_project_pg(pool, ctx, &pid, "view")?;
            let cfg = load_integration_config(state);
            Ok(Some(private_no_store_json(
                200,
                &json!({ "events": build_calendar_events(&agg, cfg.public_origin.as_deref()) }),
            )))
        }
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("calendar.ics") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (_, agg) = auth_project_pg(pool, ctx, &pid, "view")?;
            let cfg = load_integration_config(state);
            Ok(Some(no_store_attachment(
                "text/calendar; charset=utf-8",
                &format!("production-{pid}.ics"),
                build_calendar_ics(&agg, cfg.public_origin.as_deref()),
            )))
        }
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("provenance") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (_, agg) = auth_project_pg(pool, ctx, &pid, "view")?;
            Ok(Some(private_no_store_json(200, &build_provenance(&agg))))
        }
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("project-backup") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (_, agg) = auth_project_pg(pool, ctx, &pid, "manage")?;
            Ok(Some(private_no_store_json(200, &build_project_backup(&agg))))
        }
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("signing-package") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (_, agg) = auth_project_pg(pool, ctx, &pid, "manage")?;
            Ok(Some(private_no_store_json(200, &build_signing_package(&agg))))
        }
        (HttpMethod::Get | HttpMethod::Head, [a]) if a.eq_ignore_ascii_case("tax-invoices.csv") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (_, agg) = auth_project_pg(pool, ctx, &pid, "manage")?;
            Ok(Some(no_store_attachment(
                "text/csv; charset=utf-8",
                &format!("tax-invoices-{pid}.csv"),
                build_tax_invoice_csv(&agg),
            )))
        }
        (HttpMethod::Post, [a, b])
            if a.eq_ignore_ascii_case("email") && b.eq_ignore_ascii_case("mailto") =>
        {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let _ = auth_project_pg(pool, ctx, &pid, "view")?;
            let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
            let d = parse_email_draft(&map).map_err(private_no_store_err)?;
            let to = d
                .to
                .iter()
                .map(|e| percent_encode_component(e))
                .collect::<Vec<_>>()
                .join(",");
            let mut qs = format!(
                "subject={}&body={}",
                percent_encode_component(&d.subject),
                percent_encode_component(&d.body)
            );
            if !d.cc.is_empty() {
                qs.push_str(&format!("&cc={}", percent_encode_component(&d.cc.join(","))));
            }
            Ok(Some(private_no_store_json(
                201,
                &json!({ "url": format!("mailto:{to}?{qs}"), "mode": "local-client" }),
            )))
        }
        (HttpMethod::Get | HttpMethod::Head, [a, b])
            if a.eq_ignore_ascii_case("google") && b.eq_ignore_ascii_case("connect") =>
        {
            handle_google_connect(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Delete, [a]) if a.eq_ignore_ascii_case("google") => {
            let pool = require_pg_pool(state)?;
            let pid = require_id_pg(segs[1], "projectId")?;
            let (actor_id, _) = auth_project_pg(pool, ctx, &pid, "view")?;
            let _ = pg_int::delete_connection(pool, &pid, &actor_id).map_err(map_pg_rw_err)?;
            Ok(Some(private_no_store_json(
                200,
                &json!({ "disconnected": true }),
            )))
        }
        (HttpMethod::Post, [a, b, c])
            if a.eq_ignore_ascii_case("google")
                && b.eq_ignore_ascii_case("calendar")
                && c.eq_ignore_ascii_case("sync") =>
        {
            handle_google_calendar_sync(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Post, [a, b, c])
            if a.eq_ignore_ascii_case("google")
                && b.eq_ignore_ascii_case("gmail")
                && c.eq_ignore_ascii_case("drafts") =>
        {
            handle_gmail_draft(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Post, [a, b, c])
            if a.eq_ignore_ascii_case("google")
                && b.eq_ignore_ascii_case("drive")
                && c.eq_ignore_ascii_case("files") =>
        {
            handle_google_drive_upload(state, req, ctx, segs[1]).map(Some)
        }
        _ => Ok(None),
    }
}

fn handle_capabilities(
    state: &CoreState,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, _) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let (cfg, now) = (load_integration_config(state), now_ms());
    let day_start_iso = format_iso8601_utc((now / 86_400_000) * 86_400_000);
    let status = pg_int::get_connection_status(pool, &project_id, &actor_id)
        .map_err(map_pg_rw_err)?;
    let conn = status.connected;
    let count = |op: &str| -> Result<u64, ApiError> {
        let v = pg_int::count_project_mutations_since(pool, &project_id, op, &day_start_iso)
            .map_err(map_pg_rw_err)?;
        Ok(v.max(0) as u64)
    };
    let (uc, ug, ud, un, ue) = (
        count("sync-events")?,
        count("create-draft")?,
        count("upload-artifact")?,
        count("send-notification")?,
        count("create-envelope")?,
    );
    let l = cfg.daily_limits;
    let toss_mode = if state.config.is_production() || !cfg.toss_configured {
        "disabled"
    } else if cfg.toss_test_mode {
        "test"
    } else if cfg.toss_live_allowed {
        "live-explicitly-enabled"
    } else {
        "live-blocked"
    };
    Ok(private_no_store_json(
        200,
        &json!({
            "version": 1, "zeroCostFirst": true, "costPolicy": cfg.cost_policy,
            "budget": {
                "resetsAt": format_iso8601_utc(next_utc_midnight_ms(now)),
                "limits": { "googleCalendarSyncs": l.google_calendar_syncs, "gmailDrafts": l.gmail_drafts, "googleDriveUploads": l.drive_uploads, "notifications": l.notifications, "documensoEnvelopes": l.documenso_envelopes },
                "used": { "googleCalendarSyncs": uc, "gmailDrafts": ug, "googleDriveUploads": ud, "notifications": un, "documensoEnvelopes": ue },
                "remaining": { "googleCalendarSyncs": l.google_calendar_syncs.saturating_sub(uc), "gmailDrafts": l.gmail_drafts.saturating_sub(ug), "googleDriveUploads": l.drive_uploads.saturating_sub(ud), "notifications": l.notifications.saturating_sub(un), "documensoEnvelopes": l.documenso_envelopes.saturating_sub(ue) },
            },
            "calendar": { "icsExport": true, "googleTemplateLinks": true, "googleApiConfigured": cfg.google_configured, "googleConnected": conn },
            "email": { "mailtoDraft": true, "gmailApiConfigured": cfg.google_configured, "googleConnected": conn },
            "drive": { "googleApiConfigured": cfg.google_configured, "googleConnected": conn, "scope": "drive.file", "artifacts": DRIVE_ARTIFACTS },
            "notifications": {
                "webPush": cfg.vapid_subject.is_some() && cfg.vapid_public_key.is_some() && cfg.vapid_private_key.is_some(),
                "vapidPublicKey": cfg.vapid_public_key,
                "genericWebhook": cfg.generic_webhook_url.is_some() && cfg.generic_webhook_secret.is_some(),
                "discord": cfg.discord_webhook_url.is_some(),
                "ntfy": cfg.ntfy_base_url.is_some() && cfg.ntfy_topic.is_some(),
            },
            "signatures": { "documensoConfigured": cfg.documenso_configured, "selfHosted": cfg.documenso_self_hosted, "hostedAllowed": cfg.documenso_hosted_allowed, "manualSigningPackage": true, "fallback": "download-pdf-and-sign-manually" },
            "payments": { "tossConfigured": cfg.toss_configured && !state.config.is_production(), "mode": toss_mode, "disabledReason": state.config.is_production().then_some(NATIVE_TOSS_DISABLED_CODE) },
            "taxInvoice": { "csvExport": true, "googleSheetExport": cfg.google_configured, "automaticIssuance": false },
            "provenance": { "hashManifest": true, "c2paDraft": true, "trustedCertificateSigning": false },
        }),
    ))
}

fn handle_google_connect(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, _) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let safe_redirect =
        normalize_production_redirect_path(req.query_first("redirectPath").unwrap_or("/production"))
            .ok_or_else(|| {
                private_no_store_err(ApiError::bad_request(
                    "redirectPath는 /production 안의 경로여야 해요.",
                ))
            })?;
    let cfg = load_integration_config(state);
    if !cfg.google_configured {
        return Err(private_no_store_err(ApiError::bad_request(
            "google_workspace_not_configured",
        )));
    }
    let oauth_state = base64url_encode(&random_bytes(32).map_err(|_| {
        private_no_store_err(ApiError::new(
            503,
            json!({ "statusCode": 503, "code": "entropy_error" }),
        ))
    })?);
    let state_hash = sha256_prefixed(oauth_state.as_bytes());
    let expires_at_ms = now_ms().saturating_add(10 * 60 * 1_000);
    let expires_at_iso = format_iso8601_utc(expires_at_ms);
    pg_int::create_oauth_state(
        pool,
        CreateOauthStateInput {
            state_hash,
            project_id,
            actor_user_id: actor_id,
            redirect_path: safe_redirect,
            expires_at_iso: expires_at_iso.clone(),
        },
    )
    .map_err(map_pg_rw_err)?;
    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&access_type=offline&prompt=consent&include_granted_scopes=true&scope={}&state={}",
        percent_encode_component(cfg.google_client_id.as_deref().unwrap_or("")),
        percent_encode_component(cfg.google_redirect_uri.as_deref().unwrap_or("")),
        percent_encode_component(&GOOGLE_SCOPES.join(" ")),
        percent_encode_component(&oauth_state)
    );
    Ok(private_no_store_json(
        200,
        &json!({ "authorizationUrl": auth_url, "expiresAt": expires_at_iso }),
    ))
}

