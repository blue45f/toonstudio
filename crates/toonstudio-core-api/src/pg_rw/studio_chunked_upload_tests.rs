#![forbid(unsafe_code)]
//! `studio-chunked-upload` 단위 테스트.

use super::*;
const SAMPLE_HEX: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

#[test]
fn sql_constants_have_zero_ddl_and_ro_paths_have_zero_locks_or_writes() {
    let ro_sql = [SELECT_SESSION_SQL, SELECT_CHUNKS_SQL, SELECT_CHUNK_SQL, COUNT_ACTIVE_CHUNK_REFS_SQL, SELECT_ORPHANED_CHUNK_REFS_SQL];
    let all_sql = [
        SELECT_SESSION_SQL, SELECT_CHUNKS_SQL, SELECT_CHUNK_SQL, COUNT_ACTIVE_CHUNK_REFS_SQL, SELECT_ORPHANED_CHUNK_REFS_SQL,
        INSERT_SESSION_SQL, LOCK_SESSION_FOR_UPDATE_SQL, INSERT_CHUNK_SQL, TOUCH_SESSION_EXPIRY_SQL, UPDATE_SESSION_STATE_SQL,
        DELETE_SESSION_CHUNKS_SQL, LOCK_EXPIRED_SESSIONS_FOR_UPDATE_SQL, SELECT_CHUNKS_FOR_SESSIONS_SQL,
        DELETE_SESSIONS_CHUNKS_BATCH_SQL, UPDATE_SESSIONS_EXPIRED_BATCH_SQL, INSERT_STORAGE_OBJECT_SQL, LOCK_CHUNK_REF_ADVISORY_SQL,
    ];
    for sql in all_sql {
        let upper = sql.to_ascii_uppercase();
        for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
            assert!(!upper.contains(forbidden), "unexpected DDL {forbidden} in {sql}");
        }
    }
    for sql in ro_sql {
        let upper = sql.to_ascii_uppercase();
        for forbidden in ["FOR SHARE", "FOR UPDATE", "INSERT ", "UPDATE ", "DELETE "] {
            assert!(!upper.contains(forbidden), "non-RO clause {forbidden} in {sql}");
        }
    }
    assert!(INSERT_STORAGE_OBJECT_SQL.contains(r#"("purpose", "digest", "contractVersion", "providerId", "objectPath", "byteLength", "contentType")"#));
    assert!(INSERT_STORAGE_OBJECT_SQL.contains("ON CONFLICT DO NOTHING"));
    assert!(!INSERT_STORAGE_OBJECT_SQL.contains("deleteToken"));
    assert!(LOCK_SESSION_FOR_UPDATE_SQL.contains("FOR UPDATE"));
    assert!(COUNT_ACTIVE_CHUNK_REFS_SQL.contains("s.\"state\" = 'uploading'"));
    assert!(SELECT_ORPHANED_CHUNK_REFS_SQL.contains("s.\"state\" = 'uploading'") && SELECT_ORPHANED_CHUNK_REFS_SQL.contains("p.byte_length > 0"));
    assert!(SELECT_CHUNKS_FOR_SESSIONS_SQL.contains("\"byteLength\"::integer"));
    assert!(LOCK_CHUNK_REF_ADVISORY_SQL.contains("pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('studio-chunk-ref:' || $1::text || ':' || $2::text, 0))"));
}

#[test]
fn sorts_dedups_chunk_refs_and_tracks_max_db_byte_length() {
    let other = "f".repeat(64);
    let raw = vec![
        ("cloudflare-r2".into(), other.clone(), 512), ("backblaze-b2".into(), SAMPLE_HEX.into(), 2048),
        ("cloudflare-r2".into(), other.clone(), 4096), ("backblaze-b2".into(), SAMPLE_HEX.into(), 1024),
    ];
    let candidates = collect_chunk_candidates(raw);
    let sorted = sorted_unique_chunk_refs(candidates.keys().cloned());
    assert_eq!(sorted, vec![(String::from("backblaze-b2"), String::from(SAMPLE_HEX)), (String::from("cloudflare-r2"), other.clone())]);
    assert_eq!(candidates.get(&(String::from("backblaze-b2"), String::from(SAMPLE_HEX))), Some(&2048));
    assert_eq!(candidates.get(&(String::from("cloudflare-r2"), other)), Some(&4096));
}

#[test]
fn validates_hashes_object_path_provider_and_v2_contract() {
    let (digest, upper_hex) = (format!("sha256:{SAMPLE_HEX}"), SAMPLE_HEX.to_ascii_uppercase());
    assert!(is_valid_raw_sha256(SAMPLE_HEX) && !is_valid_raw_sha256(&upper_hex) && !is_valid_raw_sha256(&digest) && !is_valid_raw_sha256(&SAMPLE_HEX[..63]));
    assert!(is_valid_prefixed_sha256(&digest) && !is_valid_prefixed_sha256(SAMPLE_HEX) && !is_valid_prefixed_sha256(&format!("SHA256:{SAMPLE_HEX}")) && !is_valid_prefixed_sha256(&format!("sha256:{upper_hex}")));
    let expected_path = format!("sha256/01/{SAMPLE_HEX}");
    assert_eq!(derive_object_path(SAMPLE_HEX).unwrap(), expected_path);
    assert_eq!(derive_object_path_from_digest(&digest).unwrap(), expected_path);
    assert!(derive_object_path(&digest).is_err() && derive_object_path_from_digest(SAMPLE_HEX).is_err());
    for provider in ["supabase", "cloudflare-r2", "backblaze-b2"] { assert!(is_valid_provider_id(provider)); }
    for bad in ["", "s3", "r2", "SUPABASE", "cloudflare_r2"] { assert!(!is_valid_provider_id(bad)); }
    assert!(is_valid_contract_version("toonspectrum.private-object-storage.v2"));
    assert!(!is_valid_contract_version("toonspectrum.supabase-object-storage.v1") && !is_valid_contract_version("toonstudio.private-object-storage.v2"));
}

#[test]
fn validates_mime_file_name_sizes_and_chunk_bounds() {
    for ok in ["a/b", "image/png", "application/vnd.toon+json", "x-a/b_c.d!#$&^+-"] { assert!(is_valid_content_type(ok), "{ok}"); }
    assert!(is_valid_content_type(&format!("a/{}", "b".repeat(158))) && !is_valid_content_type(&format!("a/{}", "b".repeat(159))));
    for bad in ["a/", "/b", "ab", "Image/png", "image/PNG", "image/png; charset=utf-8", "image/ png", "-a/b", "a/+b", "a/b/c", "그림/png"] {
        assert!(!is_valid_content_type(bad), "{bad}");
    }
    assert_eq!(validate_file_name("  원고_01화.psd  ").unwrap(), "원고_01화.psd");
    assert_eq!(validate_file_name(&"가".repeat(255)).unwrap().chars().count(), 255);
    for bad in [" ".repeat(3), "가".repeat(256), "bad\0name".into(), "bad\nname".into(), "bad\x7fname".into(), "bad\u{0085}name".into()] {
        assert!(validate_file_name(&bad).is_err(), "{bad:?}");
    }
    assert_eq!((validate_total_bytes(1).unwrap(), validate_total_bytes(STUDIO_CHUNK_SIZE_BYTES).unwrap(), validate_total_bytes(STUDIO_CHUNK_SIZE_BYTES + 1).unwrap(), validate_total_bytes(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES).unwrap()), (1, 1, 2, 64));
    assert!(validate_total_bytes(0).is_err() && validate_total_bytes(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES + 1).is_err());
    assert_eq!((expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 2, 0).unwrap(), expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 2, 1).unwrap()), (STUDIO_CHUNK_SIZE_BYTES, 5));
    assert!(expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 2, 2).is_err() && expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 3, 0).is_err());
}

#[test]
fn enforces_computed_expiry_storage_ref_validation_and_redacted_dtos() {
    assert_eq!((effective_session_state("uploading", 1_000, 999), effective_session_state("uploading", 1_000, 1_000), effective_session_state("completed", 1_000, 9_999), effective_session_state("aborted", 1_000, 9_999), effective_session_state("unknown", 9_999, 1)), ("uploading", "expired", "completed", "aborted", "expired"));
    let digest = format!("sha256:{SAMPLE_HEX}");
    let session = SessionRow {
        id: "sess-1".into(), owner_user_id: "user-1".into(), file_name: "page.psd".into(), content_type: "application/octet-stream".into(),
        total_bytes: STUDIO_CHUNK_SIZE_BYTES + 10, chunk_size_bytes: STUDIO_CHUNK_SIZE_BYTES, total_chunks: 2,
        expected_sha256: Some(digest.clone()), state: "uploading".into(), expires_at_ms: 5_000,
    };
    let chunk = ChunkRow { chunk_index: 0, byte_length: STUDIO_CHUNK_SIZE_BYTES, sha256: SAMPLE_HEX.into(), provider_id: "cloudflare-r2".into() };
    let dto = build_session_dto(&session, &[chunk], 5_000);
    assert_eq!((dto.state.as_str(), dto.next_missing_chunk_index, dto.received_bytes, dto.percent), ("expired", Some(1), STUDIO_CHUNK_SIZE_BYTES, 99));
    let chunk_dto = PutChunkOutcome { session_id: "sess-1".into(), chunk_index: 0, byte_length: 10, sha256: SAMPLE_HEX.into(), already_received: false, received_chunks: 1, total_chunks: 2 };
    let complete_dto = CompleteSessionDto { session_id: "sess-1".into(), file_name: "page.psd".into(), content_type: "application/octet-stream".into(), digest: digest.clone(), byte_length: session.total_bytes };
    for payload in [serde_json::to_string(&dto).unwrap(), serde_json::to_string(&chunk_dto).unwrap(), serde_json::to_string(&complete_dto).unwrap()] {
        for leaked in ["providerId", "objectPath", "ownerUserId", "cloudflare-r2", "expectedSha256"] { assert!(!payload.contains(leaked), "leaked {leaked}"); }
    }
    let good_ref = StorageObjectRef {
        purpose: "source".into(), digest, contract_version: PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION.into(),
        provider_id: "backblaze-b2".into(), object_path: format!("sha256/01/{SAMPLE_HEX}"), byte_length: session.total_bytes, content_type: session.content_type.clone(),
    };
    assert!(validate_storage_object_ref(&session, &good_ref).is_ok());
    let mut v1_ref = good_ref.clone(); v1_ref.contract_version = "toonspectrum.supabase-object-storage.v1".into();
    let mut bad_path = good_ref.clone(); bad_path.object_path = format!("sha256/02/{SAMPLE_HEX}");
    assert!(validate_storage_object_ref(&session, &v1_ref).is_err() && validate_storage_object_ref(&session, &bad_path).is_err());
    let mut mismatch = good_ref;
    let other_hex = "f".repeat(64);
    mismatch.digest = format!("sha256:{other_hex}"); mismatch.object_path = format!("sha256/ff/{other_hex}");
    assert!(matches!(validate_storage_object_ref(&session, &mismatch), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "digest_mismatch"));
}
