#![forbid(unsafe_code)]
//! `public.creator_custom_voice` PostgreSQL 17 직접 읽기/쓰기 저장소 (`0157_custom_voice.sql` 패리티).
//!
//! - 정본 스키마: `0157_custom_voice.sql` (`UUID` PK, `TIMESTAMPTZ`, `REVOKE ALL FROM PUBLIC`, RLS 없음).
//! - 런타임 DDL(`CREATE`/`ALTER`/`DROP` 등) 금지.
//! - 조회 경로(`list_custom_voices`, `get_custom_voice_for_user`, `get_custom_voice_by_key`,
//!   `recheck_active_voice`)는 순수 `SELECT`만 실행하며 `FOR SHARE`/`FOR UPDATE` 없이
//!   `PgRwPool::with_query_client`를 사용한다.
//! - 등록 선점은 `with_rw_tx` 내부 `pg_advisory_xact_lock(hashtext('custom-voice:' || $1))`로 직렬화하고,
//!   외부 ElevenLabs HTTP 호출 전에 `'creating'` 상태로 커밋한다.
//! - 기능 플래그가 꺼져 있어도 `list_custom_voices`·삭제 경로는 계속 열어 동의 철회를 보장한다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{constant_time_eq, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const CUSTOM_VOICE_CONSENT_POLICY: &str = "own-voice-synthesis-consent";
pub const CUSTOM_VOICE_MAX_PER_USER: i64 = 10;
pub const CUSTOM_VOICE_LIST_LIMIT: i64 = 100;
const USER_ID_MAX_CHARS: usize = 240;
const VOICE_NAME_MAX_CHARS: usize = 80;
const PROVIDER_VOICE_ID_MAX_LEN: usize = 120;

const VOICE_MISSING_MSG: &str = "현재 계정의 복제 음성을 찾을 수 없습니다.";
const VOICE_UNAVAILABLE_MSG: &str = "동의와 공급자 확인이 유효한 음성만 생성에 사용할 수 있습니다.";
const VOICE_INVALID_INPUT_MSG: &str = "복제 음성 입력 형식을 확인해 주세요.";
const VOICE_INVALID_OWNER_MSG: &str = "복제 음성은 유효한 계정에서만 사용할 수 있습니다.";
const VOICE_KEY_REUSED_MSG: &str = "요청 식별자가 다른 녹음에 재사용됐습니다.";
const VOICE_CAPACITY_MSG: &str =
    "복제 음성은 계정당 10개까지 보관할 수 있습니다. 이전 음성 삭제를 먼저 완료하세요.";
const VOICE_CONFLICT_MSG: &str = "이미 처리 중이거나 등록된 복제 음성 요청입니다.";
const STORAGE_UNAVAILABLE_MSG: &str = "복제 음성 저장소를 일시적으로 사용할 수 없습니다.";

const ADVISORY_LOCK_SQL: &str =
    "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('custom-voice:' || $1::text))";

const LIST_CUSTOM_VOICES_SQL: &str = r#"SELECT id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_custom_voice WHERE user_id = $1::text ORDER BY (state = 'deleted'), updated_at DESC LIMIT 100"#;

const SELECT_VOICE_BY_ID_SQL: &str = r#"SELECT id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_custom_voice WHERE user_id = $1::text AND id = $2::text::uuid LIMIT 1"#;

const SELECT_VOICE_BY_ID_FOR_UPDATE_SQL: &str = r#"SELECT id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_custom_voice WHERE user_id = $1::text AND id = $2::text::uuid LIMIT 1 FOR UPDATE"#;

const SELECT_VOICE_BY_KEY_SQL: &str = r#"SELECT id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_custom_voice WHERE user_id = $1::text AND key_hash = $2::text LIMIT 1"#;

const SELECT_ACTIVE_BY_SAMPLE_SQL: &str = r#"SELECT id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_custom_voice WHERE user_id = $1::text AND sample_hash = $2::text AND state <> 'deleted' LIMIT 1"#;

const COUNT_ACTIVE_VOICES_SQL: &str =
    "SELECT count(*)::bigint FROM public.creator_custom_voice WHERE user_id = $1::text AND state <> 'deleted'";

const INSERT_CREATING_VOICE_SQL: &str = r#"INSERT INTO public.creator_custom_voice (id, user_id, key_hash, request_hash, sample_hash, name, consent_policy, state) VALUES ($1::text::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, 'creating') RETURNING id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const ATTACH_CUSTOM_VOICE_SQL: &str = r#"UPDATE public.creator_custom_voice SET provider_voice_id = $3::text, state = CASE WHEN revoked_at IS NOT NULL THEN 'delete-pending' ELSE $4::text END, updated_at = clock_timestamp() WHERE user_id = $1::text AND id = $2::text::uuid AND state <> 'deleted' RETURNING id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const MARK_AMBIGUOUS_SQL: &str = "UPDATE public.creator_custom_voice SET state = 'ambiguous', updated_at = clock_timestamp() WHERE user_id = $1::text AND id = $2::text::uuid AND state = 'creating'";

const REVOKE_CUSTOM_VOICE_SQL: &str = r#"UPDATE public.creator_custom_voice SET revoked_at = COALESCE(revoked_at, clock_timestamp()), state = CASE WHEN state = 'deleted' THEN 'deleted' ELSE 'delete-pending' END, updated_at = clock_timestamp() WHERE user_id = $1::text AND id = $2::text::uuid RETURNING id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const MARK_DELETED_CUSTOM_VOICE_SQL: &str = r#"UPDATE public.creator_custom_voice SET state = 'deleted', revoked_at = COALESCE(revoked_at, clock_timestamp()), updated_at = clock_timestamp() WHERE user_id = $1::text AND id = $2::text::uuid RETURNING id::text, user_id::text, key_hash::text, request_hash::text, sample_hash::text, name::text, provider_voice_id::text, state::text, consent_policy::text, to_char((consent_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN revoked_at IS NOT NULL THEN to_char((revoked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CustomVoiceState {
    Creating,
    Ready,
    VerificationRequired,
    Ambiguous,
    DeletePending,
    Deleted,
}

impl CustomVoiceState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Creating => "creating",
            Self::Ready => "ready",
            Self::VerificationRequired => "verification-required",
            Self::Ambiguous => "ambiguous",
            Self::DeletePending => "delete-pending",
            Self::Deleted => "deleted",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, PgRwError> {
        match raw {
            "creating" => Ok(Self::Creating),
            "ready" => Ok(Self::Ready),
            "verification-required" => Ok(Self::VerificationRequired),
            "ambiguous" => Ok(Self::Ambiguous),
            "delete-pending" => Ok(Self::DeletePending),
            "deleted" => Ok(Self::Deleted),
            _ => Err(storage_unavailable()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CustomVoiceRecord {
    pub id: String,
    pub owner_id: String,
    pub key_hash: String,
    pub request_hash: String,
    pub sample_hash: String,
    pub name: String,
    pub provider_voice_id: Option<String>,
    pub state: CustomVoiceState,
    pub consent_policy: String,
    pub consent_at_iso: String,
    pub revoked_at_iso: Option<String>,
    pub created_at_iso: String,
    pub updated_at_iso: String,
}

impl CustomVoiceRecord {
    /// 외부 공개 JSON (`provider_voice_id`·`owner_id`·해시 필드를 절대 노출하지 않는다).
    pub fn to_public_json(&self) -> Value {
        json!({
            "id": self.id,
            "name": self.name,
            "provider": "elevenlabs",
            "state": self.state.as_str(),
            "consentPolicy": self.consent_policy,
            "consentAtIso": self.consent_at_iso,
            "revokedAtIso": self.revoked_at_iso,
            "createdAtIso": self.created_at_iso,
            "updatedAtIso": self.updated_at_iso,
        })
    }

    pub fn is_usable_for_synthesis(&self) -> bool {
        self.state == CustomVoiceState::Ready
            && self.revoked_at_iso.is_none()
            && self.consent_policy == CUSTOM_VOICE_CONSENT_POLICY
            && self
                .provider_voice_id
                .as_deref()
                .is_some_and(is_valid_provider_voice_id)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BeginCreateCustomVoiceInput<'a> {
    pub voice_id: Option<&'a str>,
    pub user_id: &'a str,
    pub key_hash: &'a str,
    pub request_hash: &'a str,
    pub sample_hash: &'a str,
    pub name: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BeginCreateCustomVoiceOutcome {
    Created(CustomVoiceRecord),
    Existing(CustomVoiceRecord),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FinalizeCreateOutcome {
    Ready { provider_voice_id: String },
    VerificationRequired { provider_voice_id: String },
    Ambiguous,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveVoiceGrant {
    pub voice: CustomVoiceRecord,
    pub provider_voice_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RefreshAction {
    KeepCurrent,
    Attach(&'static str),
}

fn storage_unavailable() -> PgRwError {
    PgRwError::Unavailable(STORAGE_UNAVAILABLE_MSG.into())
}

fn map_pg_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => PgRwError::Conflict {
            code: Some("custom_voice_conflict".into()),
            message: VOICE_CONFLICT_MSG.into(),
            details: None,
        },
        "22P02" | "23514" => PgRwError::BadRequest(VOICE_INVALID_INPUT_MSG.into()),
        "23503" => PgRwError::Unauthorized(VOICE_INVALID_OWNER_MSG.into()),
        _ => storage_unavailable(),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code());
    }
    storage_unavailable()
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    storage_unavailable()
}

fn is_lower_hex_sha256(raw: &str) -> bool {
    raw.len() == 64
        && raw
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_valid_provider_voice_id(raw: &str) -> bool {
    (1..=PROVIDER_VOICE_ID_MAX_LEN).contains(&raw.len())
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn normalize_uuid(raw: &str) -> Result<String, PgRwError> {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return Err(PgRwError::BadRequest(VOICE_INVALID_INPUT_MSG.into()));
    }
    let ok = bytes.iter().enumerate().all(|(idx, &b)| {
        if matches!(idx, 8 | 13 | 18 | 23) {
            b == b'-'
        } else {
            b.is_ascii_hexdigit()
        }
    });
    if !ok {
        return Err(PgRwError::BadRequest(VOICE_INVALID_INPUT_MSG.into()));
    }
    Ok(raw.to_ascii_lowercase())
}

fn validate_user_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.chars().count() > USER_ID_MAX_CHARS
    {
        return Err(PgRwError::Unauthorized(VOICE_INVALID_OWNER_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn validate_voice_name(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > VOICE_NAME_MAX_CHARS || trimmed.contains('\0') {
        return Err(PgRwError::BadRequest(VOICE_INVALID_INPUT_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn validate_hash64(raw: &str) -> Result<String, PgRwError> {
    if !is_lower_hex_sha256(raw) {
        return Err(PgRwError::BadRequest(VOICE_INVALID_INPUT_MSG.into()));
    }
    Ok(raw.to_string())
}

fn validate_provider_voice_id(raw: &str) -> Result<String, PgRwError> {
    if !is_valid_provider_voice_id(raw) {
        return Err(PgRwError::BadRequest(VOICE_INVALID_INPUT_MSG.into()));
    }
    Ok(raw.to_string())
}

fn row_to_voice(row: &Row) -> Result<CustomVoiceRecord, PgRwError> {
    let raw_state: String = row.try_get(7).map_err(decode_err)?;
    Ok(CustomVoiceRecord {
        id: row.try_get(0).map_err(decode_err)?,
        owner_id: row.try_get(1).map_err(decode_err)?,
        key_hash: row.try_get(2).map_err(decode_err)?,
        request_hash: row.try_get(3).map_err(decode_err)?,
        sample_hash: row.try_get(4).map_err(decode_err)?,
        name: row.try_get(5).map_err(decode_err)?,
        provider_voice_id: row.try_get(6).map_err(decode_err)?,
        state: CustomVoiceState::parse(&raw_state)?,
        consent_policy: row.try_get(8).map_err(decode_err)?,
        consent_at_iso: row.try_get(9).map_err(decode_err)?,
        revoked_at_iso: row.try_get(10).map_err(decode_err)?,
        created_at_iso: row.try_get(11).map_err(decode_err)?,
        updated_at_iso: row.try_get(12).map_err(decode_err)?,
    })
}

fn resolve_attach_target_state(verification_required: bool) -> &'static str {
    if verification_required {
        CustomVoiceState::VerificationRequired.as_str()
    } else {
        CustomVoiceState::Ready.as_str()
    }
}

fn resolve_refresh_action(current: &CustomVoiceRecord, verification_required: bool) -> RefreshAction {
    if current.revoked_at_iso.is_some() {
        return RefreshAction::KeepCurrent;
    }
    match current.state {
        CustomVoiceState::Creating
        | CustomVoiceState::VerificationRequired
        | CustomVoiceState::Ambiguous => {
            RefreshAction::Attach(resolve_attach_target_state(verification_required))
        }
        CustomVoiceState::Ready
        | CustomVoiceState::DeletePending
        | CustomVoiceState::Deleted => RefreshAction::KeepCurrent,
    }
}

fn evaluate_active_voice(row: Option<CustomVoiceRecord>) -> Result<ActiveVoiceGrant, PgRwError> {
    let Some(voice) = row else {
        return Err(PgRwError::NotFound(VOICE_MISSING_MSG.into()));
    };
    if !voice.is_usable_for_synthesis() {
        return Err(PgRwError::Forbidden(VOICE_UNAVAILABLE_MSG.into()));
    }
    let Some(provider_voice_id) = voice.provider_voice_id.clone() else {
        return Err(PgRwError::Forbidden(VOICE_UNAVAILABLE_MSG.into()));
    };
    Ok(ActiveVoiceGrant {
        voice,
        provider_voice_id,
    })
}

fn check_existing_key(existing: CustomVoiceRecord, request_hash: &str) -> Result<BeginCreateCustomVoiceOutcome, PgRwError> {
    if !constant_time_eq(existing.request_hash.as_bytes(), request_hash.as_bytes()) {
        return Err(PgRwError::Conflict {
            code: Some("custom_voice_key_reused".into()),
            message: VOICE_KEY_REUSED_MSG.into(),
            details: None,
        });
    }
    Ok(BeginCreateCustomVoiceOutcome::Existing(existing))
}

/// 계정의 복제 음성 목록을 조회한다(공급자 비활성 중에도 동의 조회·철회를 위해 호출 가능).
pub fn list_custom_voices(pool: &PgRwPool, user_id: &str) -> Result<Vec<CustomVoiceRecord>, PgRwError> {
    let owner = validate_user_id(user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_CUSTOM_VOICES_SQL, &[&owner])
                .await
                .map_err(map_pg_error)?;
            rows.iter().map(row_to_voice).collect()
        })
    })
}

/// 계정 소유권 조건으로 단건 복제 음성을 조회한다(순수 `SELECT`, 잠금 없음).
pub fn get_custom_voice_for_user(
    pool: &PgRwPool,
    user_id: &str,
    voice_id: &str,
) -> Result<Option<CustomVoiceRecord>, PgRwError> {
    let owner = validate_user_id(user_id)?;
    let id = normalize_uuid(voice_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_VOICE_BY_ID_SQL, &[&owner, &id])
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_voice).transpose()
        })
    })
}

/// 멱등성 `key_hash`로 기존 등록 기록을 사전 조회한다(순수 `SELECT`, 잠금 없음).
pub fn get_custom_voice_by_key(
    pool: &PgRwPool,
    user_id: &str,
    key_hash: &str,
) -> Result<Option<CustomVoiceRecord>, PgRwError> {
    let owner = validate_user_id(user_id)?;
    let key = validate_hash64(key_hash)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_VOICE_BY_KEY_SQL, &[&owner, &key])
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_voice).transpose()
        })
    })
}

/// ElevenLabs 호출 전에 자문 잠금·멱등성·중복 샘플·계정당 10개 상한을 검사하고 `'creating'` 행을 커밋한다.
pub fn begin_create_custom_voice(
    pool: &PgRwPool,
    input: &BeginCreateCustomVoiceInput<'_>,
) -> Result<BeginCreateCustomVoiceOutcome, PgRwError> {
    let owner = validate_user_id(input.user_id)?;
    let key_hash = validate_hash64(input.key_hash)?;
    let request_hash = validate_hash64(input.request_hash)?;
    let sample_hash = validate_hash64(input.sample_hash)?;
    let name = validate_voice_name(input.name)?;
    let voice_id = match input.voice_id {
        Some(raw) => normalize_uuid(raw)?,
        None => random_uuid_v4(),
    };
    let consent_policy = CUSTOM_VOICE_CONSENT_POLICY.to_string();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_SQL, &[&owner])
                .await
                .map_err(map_pg_error)?;

            if let Some(prev_row) = tx
                .query_opt(SELECT_VOICE_BY_KEY_SQL, &[&owner, &key_hash])
                .await
                .map_err(map_pg_error)?
            {
                return check_existing_key(row_to_voice(&prev_row)?, &request_hash);
            }

            if let Some(same_row) = tx
                .query_opt(SELECT_ACTIVE_BY_SAMPLE_SQL, &[&owner, &sample_hash])
                .await
                .map_err(map_pg_error)?
            {
                return Ok(BeginCreateCustomVoiceOutcome::Existing(row_to_voice(&same_row)?));
            }

            let active_count: i64 = tx
                .query_one(COUNT_ACTIVE_VOICES_SQL, &[&owner])
                .await
                .map_err(map_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if active_count >= CUSTOM_VOICE_MAX_PER_USER {
                return Err(PgRwError::Conflict {
                    code: Some("custom_voice_capacity".into()),
                    message: VOICE_CAPACITY_MSG.into(),
                    details: None,
                });
            }

            let inserted = tx
                .query_one(
                    INSERT_CREATING_VOICE_SQL,
                    &[
                        &voice_id,
                        &owner,
                        &key_hash,
                        &request_hash,
                        &sample_hash,
                        &name,
                        &consent_policy,
                    ],
                )
                .await
                .map_err(map_pg_error)?;
            Ok(BeginCreateCustomVoiceOutcome::Created(row_to_voice(&inserted)?))
        })
    })
}

/// ElevenLabs 등록 결과를 반영한다. 생성 도중 철회된 행은 `'delete-pending'`을 유지한다.
pub fn finalize_create_custom_voice(
    pool: &PgRwPool,
    user_id: &str,
    voice_id: &str,
    outcome: FinalizeCreateOutcome,
) -> Result<CustomVoiceRecord, PgRwError> {
    let owner = validate_user_id(user_id)?;
    let id = normalize_uuid(voice_id)?;
    let validated = match outcome {
        FinalizeCreateOutcome::Ready { provider_voice_id } => Some((
            validate_provider_voice_id(&provider_voice_id)?,
            resolve_attach_target_state(false),
        )),
        FinalizeCreateOutcome::VerificationRequired { provider_voice_id } => Some((
            validate_provider_voice_id(&provider_voice_id)?,
            resolve_attach_target_state(true),
        )),
        FinalizeCreateOutcome::Ambiguous => None,
    };

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            match validated {
                Some((provider_id, target_state)) => {
                    let updated = tx
                        .query_opt(
                            ATTACH_CUSTOM_VOICE_SQL,
                            &[&owner, &id, &provider_id, &target_state],
                        )
                        .await
                        .map_err(map_pg_error)?;
                    let Some(row) = updated else {
                        return Err(PgRwError::NotFound(VOICE_MISSING_MSG.into()));
                    };
                    row_to_voice(&row)
                }
                None => {
                    tx.execute(MARK_AMBIGUOUS_SQL, &[&owner, &id])
                        .await
                        .map_err(map_pg_error)?;
                    let current = tx
                        .query_opt(SELECT_VOICE_BY_ID_SQL, &[&owner, &id])
                        .await
                        .map_err(map_pg_error)?;
                    let Some(row) = current else {
                        return Err(PgRwError::NotFound(VOICE_MISSING_MSG.into()));
                    };
                    row_to_voice(&row)
                }
            }
        })
    })
}

/// 공급자 조회로 복구된 음성 상태를 반영한다. 이미 `ready`·`deleted`이거나 철회된 행은 되돌리지 않는다.
pub fn refresh_custom_voice_state(
    pool: &PgRwPool,
    user_id: &str,
    voice_id: &str,
    provider_voice_id: &str,
    verification_required: bool,
) -> Result<CustomVoiceRecord, PgRwError> {
    let owner = validate_user_id(user_id)?;
    let id = normalize_uuid(voice_id)?;
    let provider_id = validate_provider_voice_id(provider_voice_id)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(SELECT_VOICE_BY_ID_FOR_UPDATE_SQL, &[&owner, &id])
                .await
                .map_err(map_pg_error)?
            else {
                return Err(PgRwError::NotFound(VOICE_MISSING_MSG.into()));
            };
            let current = row_to_voice(&row)?;
            match resolve_refresh_action(&current, verification_required) {
                RefreshAction::KeepCurrent => Ok(current),
                RefreshAction::Attach(target_state) => {
                    let Some(updated) = tx
                        .query_opt(
                            ATTACH_CUSTOM_VOICE_SQL,
                            &[&owner, &id, &provider_id, &target_state],
                        )
                        .await
                        .map_err(map_pg_error)?
                    else {
                        return Err(PgRwError::NotFound(VOICE_MISSING_MSG.into()));
                    };
                    row_to_voice(&updated)
                }
            }
        })
    })
}

/// 동의 철회 및 삭제 대기(`'delete-pending'`) 상태를 커밋한다(공급자 삭제 HTTP 호출 전 단계).
pub fn begin_delete_custom_voice(
    pool: &PgRwPool,
    user_id: &str,
    voice_id: &str,
) -> Result<Option<CustomVoiceRecord>, PgRwError> {
    let owner = validate_user_id(user_id)?;
    let id = normalize_uuid(voice_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(REVOKE_CUSTOM_VOICE_SQL, &[&owner, &id])
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_voice).transpose()
        })
    })
}

/// 공급자 삭제 완료 후 영구 `'deleted'` 상태를 확정한다.
pub fn finalize_delete_custom_voice(
    pool: &PgRwPool,
    user_id: &str,
    voice_id: &str,
) -> Result<CustomVoiceRecord, PgRwError> {
    let owner = validate_user_id(user_id)?;
    let id = normalize_uuid(voice_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(MARK_DELETED_CUSTOM_VOICE_SQL, &[&owner, &id])
                .await
                .map_err(map_pg_error)?
            else {
                return Err(PgRwError::NotFound(VOICE_MISSING_MSG.into()));
            };
            row_to_voice(&row)
        })
    })
}

/// 합성·변환 전후로 음성의 활성·미철회 상태를 재확인해 철회된 음성의 오디오 유출을 차단한다.
pub fn recheck_active_voice(
    pool: &PgRwPool,
    user_id: &str,
    voice_id: &str,
) -> Result<ActiveVoiceGrant, PgRwError> {
    evaluate_active_voice(get_custom_voice_for_user(pool, user_id, voice_id)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RO_SQL: [&str; 4] = [
        LIST_CUSTOM_VOICES_SQL,
        SELECT_VOICE_BY_ID_SQL,
        SELECT_VOICE_BY_KEY_SQL,
        SELECT_ACTIVE_BY_SAMPLE_SQL,
    ];

    const ALL_SQL: [&str; 12] = [
        ADVISORY_LOCK_SQL,
        LIST_CUSTOM_VOICES_SQL,
        SELECT_VOICE_BY_ID_SQL,
        SELECT_VOICE_BY_ID_FOR_UPDATE_SQL,
        SELECT_VOICE_BY_KEY_SQL,
        SELECT_ACTIVE_BY_SAMPLE_SQL,
        COUNT_ACTIVE_VOICES_SQL,
        INSERT_CREATING_VOICE_SQL,
        ATTACH_CUSTOM_VOICE_SQL,
        MARK_AMBIGUOUS_SQL,
        REVOKE_CUSTOM_VOICE_SQL,
        MARK_DELETED_CUSTOM_VOICE_SQL,
    ];

    fn has_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1]))
                && (end == bytes.len() || !is_ident(bytes[end]))
            {
                return true;
            }
            offset = end;
        }
        false
    }

    fn sample_voice(state: CustomVoiceState, revoked: Option<&str>, provider: Option<&str>) -> CustomVoiceRecord {
        CustomVoiceRecord {
            id: "11111111-2222-4333-8444-555555555555".into(),
            owner_id: "user-1".into(),
            key_hash: "a".repeat(64),
            request_hash: "b".repeat(64),
            sample_hash: "c".repeat(64),
            name: "내 목소리".into(),
            provider_voice_id: provider.map(str::to_string),
            state,
            consent_policy: CUSTOM_VOICE_CONSENT_POLICY.into(),
            consent_at_iso: "2026-12-27T00:00:00.000Z".into(),
            revoked_at_iso: revoked.map(str::to_string),
            created_at_iso: "2026-12-27T00:00:00.000Z".into(),
            updated_at_iso: "2026-12-27T00:00:00.000Z".into(),
        }
    }

    #[test]
    fn sql_constants_have_zero_ddl_and_ro_queries_have_zero_locks() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(!sql.contains(';'), "must be single statement: {sql}");
            for forbidden in [
                "CREATE",
                "ALTER",
                "DROP",
                "TRUNCATE",
                "GRANT",
                "REVOKE",
                "SET LOCAL",
                "SET ROLE",
                "SET SESSION",
                "SET SEARCH_PATH",
            ] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in {sql}");
            }
            if sql != ADVISORY_LOCK_SQL {
                assert!(sql.contains("public.creator_custom_voice"), "missing table: {sql}");
            }
        }
        for sql in RO_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "RO query must SELECT: {sql}");
            for forbidden in ["INSERT", "UPDATE", "DELETE", "SET", "FOR SHARE", "FOR UPDATE"] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in RO SQL: {sql}");
            }
        }
        assert!(ADVISORY_LOCK_SQL.contains("pg_advisory_xact_lock(pg_catalog.hashtext('custom-voice:' || $1::text))"));
        assert!(ATTACH_CUSTOM_VOICE_SQL.contains("CASE WHEN revoked_at IS NOT NULL THEN 'delete-pending' ELSE $4::text END"));
        assert!(MARK_AMBIGUOUS_SQL.contains("state = 'creating'"));
        assert!(REVOKE_CUSTOM_VOICE_SQL.contains("COALESCE(revoked_at, clock_timestamp())"));
        assert!(LIST_CUSTOM_VOICES_SQL.contains("ORDER BY (state = 'deleted'), updated_at DESC LIMIT 100"));
    }

    #[test]
    fn validates_hashes_uuids_names_and_provider_ids() {
        let valid_hash = "0123456789abcdef".repeat(4);
        assert!(validate_hash64(&valid_hash).is_ok());
        assert!(validate_hash64(&valid_hash.to_ascii_uppercase()).is_err());
        assert!(validate_hash64("abc").is_err());
        assert_eq!(
            normalize_uuid("11111111-2222-4333-8444-555555555555").unwrap(),
            "11111111-2222-4333-8444-555555555555"
        );
        assert_eq!(
            normalize_uuid("11111111-2222-4333-8444-55555555555A").unwrap(),
            "11111111-2222-4333-8444-55555555555a"
        );
        assert!(normalize_uuid("not-a-uuid").is_err());
        assert!(validate_voice_name("  내 목소리  ").is_ok());
        assert!(validate_voice_name("   ").is_err());
        assert!(validate_voice_name(&"가".repeat(81)).is_err());
        assert!(validate_voice_name(&"가".repeat(80)).is_ok());
        assert!(validate_provider_voice_id("voice_abc-123").is_ok());
        assert!(validate_provider_voice_id("").is_err());
        assert!(validate_provider_voice_id("voice/bad").is_err());
    }

    #[test]
    fn enforces_state_transitions_active_checks_and_public_projection() {
        for raw in ["creating", "ready", "verification-required", "ambiguous", "delete-pending", "deleted"] {
            assert_eq!(CustomVoiceState::parse(raw).unwrap().as_str(), raw);
        }
        assert!(matches!(CustomVoiceState::parse("unknown"), Err(PgRwError::Unavailable(_))));

        assert_eq!(resolve_attach_target_state(false), "ready");
        assert_eq!(resolve_attach_target_state(true), "verification-required");

        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::Creating, None, None), false), RefreshAction::Attach("ready"));
        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::Ambiguous, None, None), true), RefreshAction::Attach("verification-required"));
        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::VerificationRequired, None, Some("pv1")), false), RefreshAction::Attach("ready"));
        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::Ready, None, Some("pv1")), true), RefreshAction::KeepCurrent);
        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::Creating, Some("2026-12-27T00:01:00.000Z"), None), false), RefreshAction::KeepCurrent);
        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::DeletePending, None, Some("pv1")), false), RefreshAction::KeepCurrent);
        assert_eq!(resolve_refresh_action(&sample_voice(CustomVoiceState::Deleted, Some("2026-12-27T00:01:00.000Z"), Some("pv1")), false), RefreshAction::KeepCurrent);

        let ready = sample_voice(CustomVoiceState::Ready, None, Some("pv_123"));
        assert_eq!(evaluate_active_voice(Some(ready.clone())).unwrap().provider_voice_id, "pv_123");
        assert!(matches!(evaluate_active_voice(None), Err(PgRwError::NotFound(_))));
        assert!(matches!(evaluate_active_voice(Some(sample_voice(CustomVoiceState::Ready, Some("2026-12-27T00:01:00.000Z"), Some("pv_123")))), Err(PgRwError::Forbidden(_))));
        assert!(matches!(evaluate_active_voice(Some(sample_voice(CustomVoiceState::VerificationRequired, None, Some("pv_123")))), Err(PgRwError::Forbidden(_))));
        assert!(matches!(evaluate_active_voice(Some(sample_voice(CustomVoiceState::Ready, None, None))), Err(PgRwError::Forbidden(_))));

        let public = ready.to_public_json();
        assert_eq!(public["provider"], "elevenlabs");
        assert_eq!(public["state"], "ready");
        assert!(public.get("providerVoiceId").is_none() && public.get("keyHash").is_none() && public.get("ownerId").is_none());

        assert!(matches!(
            check_existing_key(ready.clone(), &"d".repeat(64)),
            Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "custom_voice_key_reused"
        ));
        assert!(matches!(
            check_existing_key(ready.clone(), &ready.request_hash),
            Ok(BeginCreateCustomVoiceOutcome::Existing(_))
        ));
        assert!(matches!(map_pg_sqlstate("23505"), PgRwError::Conflict { .. }));
        assert!(matches!(map_pg_sqlstate("23514"), PgRwError::BadRequest(_)));
        assert!(matches!(map_pg_sqlstate("23503"), PgRwError::Unauthorized(_)));
        assert!(matches!(map_pg_sqlstate("42P01"), PgRwError::Unavailable(_)));
    }
}
