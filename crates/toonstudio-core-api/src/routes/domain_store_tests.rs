use super::*;
use crate::rust_db_adapter::RustDbStorage;
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Default, Serialize, Deserialize)]
struct TestMapLedger {
    entries: HashMap<String, i64>,
    #[serde(skip)]
    ephemeral_counter: usize,
}
impl Ledger for TestMapLedger {
    const NAME: &'static str = Mutex::<AdminWorkspaceLedger>::NAME;
    fn valid(&self) -> bool {
        true
    }
}

#[test]
fn refresh_restore_and_skip_field_write_never_bump_revision_or_reseal() {
    let db = Arc::new(RustDbStorage::open_in_memory().unwrap());
    let cfg = crate::config::ServerConfig::from_env_map(|_| None).unwrap();
    let state = CoreState::with_storage(cfg, db.clone(), db.backend_label());

    let mut entries = HashMap::new();
    for i in 0..24_i64 {
        entries.insert(format!("key_{i:02}"), i * 3);
    }
    let initial = TestMapLedger {
        entries,
        ephemeral_counter: 0,
    };
    let domain = Mutex::new(TestMapLedger::default());
    // Save rev 1 through DomainStore with sorted Value keys (matching refresh path).
    let sorted_payload = serde_json::to_value(&initial).unwrap();
    db.save(
        TestMapLedger::NAME,
        &Snapshot {
            revision: 1,
            payload: sorted_payload,
        },
    )
    .unwrap();

    {
        let mut slot = state.journal.admin_workspace.write().unwrap();
        state.journal.refresh(db.as_ref(), &domain, &mut slot).unwrap();
        assert_eq!(slot.revision, 1);
    }

    // Round-trip via restore_bytes to introduce fresh HashMap key order.
    let fresh_bytes = domain.snapshot_bytes().unwrap();
    domain.restore_bytes(&fresh_bytes).unwrap();

    // No-op write modifying only a #[serde(skip)] field must NOT bump revision or write WAL.
    state
        .journal
        .run(&state, &domain, false, || {
            domain.lock().unwrap().ephemeral_counter += 1;
            Ok(())
        })
        .unwrap();
    assert_eq!(state.journal.admin_workspace.read().unwrap().revision, 1);
    assert_eq!(db.load(TestMapLedger::NAME).unwrap().unwrap().revision, 1);

    // Real mutation DOES bump revision from 1 to 2.
    state
        .journal
        .run(&state, &domain, false, || {
            domain.lock().unwrap().entries.insert("key_00".into(), 999);
            Ok(())
        })
        .unwrap();
    assert_eq!(state.journal.admin_workspace.read().unwrap().revision, 2);
    assert_eq!(db.load(TestMapLedger::NAME).unwrap().unwrap().revision, 2);

    // Verify sealed-domain round-trip also compares semantically equal without re-sealing.
    let sealed_plain = serde_json::to_vec(&serde_json::to_value(&initial).unwrap()).unwrap();
    let sealed_val = seal_bytes(AuthExtendedState::NAME, &sealed_plain, &state.journal.key).unwrap();
    let unsealed = unseal_bytes(AuthExtendedState::NAME, &sealed_val, &state.journal.key).unwrap();
    let reserialized =
        serde_json::to_vec(&serde_json::from_slice::<TestMapLedger>(&unsealed).unwrap()).unwrap();
    assert!(json_bytes_equal(&unsealed, &reserialized).unwrap());
    let mut mutated = initial;
    mutated.entries.insert("key_00".into(), 999);
    assert!(!json_bytes_equal(&unsealed, &serde_json::to_vec(&mutated).unwrap()).unwrap());
    // Fast-path length mismatch, same-length fingerprint mismatch, and same-multiset swap.
    assert!(!json_bytes_equal(br#"{"a":1}"#, br#"{"a":12}"#).unwrap());
    assert!(!json_bytes_equal(br#"{"a":1,"b":2}"#, br#"{"a":1,"b":3}"#).unwrap());
    assert!(!json_bytes_equal(br#"{"a":1,"b":2}"#, br#"{"a":2,"b":1}"#).unwrap());
    assert!(json_bytes_equal(br#"{"a":1,"b":2}"#, br#"{"b":2,"a":1}"#).unwrap());
}

#[test]
fn seal_bytes_uses_fresh_random_iv_and_roundtrips() {
    let key: [u8; 32] = random_bytes(32).unwrap().try_into().unwrap();
    let plain = br#"{"secret":"sample"}"#;
    let first = seal_bytes(AuthExtendedState::NAME, plain, &key).unwrap();
    let second = seal_bytes(AuthExtendedState::NAME, plain, &key).unwrap();
    assert_ne!(first, second);
    assert_eq!(unseal_bytes(AuthExtendedState::NAME, &first, &key).unwrap(), plain);
    assert_eq!(unseal_bytes(AuthExtendedState::NAME, &second, &key).unwrap(), plain);
}
