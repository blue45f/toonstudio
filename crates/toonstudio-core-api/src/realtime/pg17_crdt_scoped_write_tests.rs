#![forbid(unsafe_code)]
//! Socket.IO CRDT 프로토콜 `writeContext` 허용/차단 및 `Pg17` GC 소유 앵커 검증 테스트.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc, Mutex,
};

use serde_json::{json, Value};

use super::crdt_protocol::{dispatch_crdt_wire_event_at_ms, STUDIO_CRDT_UPDATE_EVENT};
use super::crdt_state::{
    CrdtApplyUpdateInput, CrdtApplyUpdateOutput, CrdtPersistenceStore, CrdtStoreError,
    CrdtSyncPayload,
};
use crate::realtime::sio::packet::SioPacket;
use super::pg17_crdt_scoped_write::assert_scoped_opaque_gc_admission;
use super::room_types::{ParticipantCapabilities, ParticipantRole, SioHandlerAck};
use super::hub::RealtimeHub;
use super::sink::ClientSink;
use crate::pg_rw::creator::bg3d_bundles_auth::{ScopedAuthorization, ScopedPolicy, ScopedWorkAccess};
use crate::pg_rw::creator::scoped_write_effects::ScopedWriteDeniedCode;
use crate::realtime::ws::handshake::base64_std_encode;
use crate::realtime::yjs_protocol_v1::{
    self, ClientStructBlock, DeleteSet, ItemContent, ItemParent, YjsId, YjsItem, YjsStruct,
    YjsTypeRef, YjsUpdate,
};

const VALID_UUID: &str = "11111111-1111-4111-8111-111111111111";
const BASE_MS: u64 = 1_780_000_000_000;

struct ScopedCapableFakeStore {
    supports_scoped: bool,
    calls: AtomicUsize,
}

impl CrdtPersistenceStore for ScopedCapableFakeStore {
    fn is_durable(&self) -> bool {
        true
    }
    fn supports_scoped_write(&self) -> bool {
        self.supports_scoped
    }
    fn sync_bytes(
        &self,
        _work_id: &str,
        _sv: &[u8],
        _readers: &[String],
    ) -> Result<CrdtSyncPayload, CrdtStoreError> {
        Ok(CrdtSyncPayload {
            diff: vec![0, 0],
            server_state_vector: vec![0],
            server_sequence: 1,
            required_reader_capabilities: vec![],
        })
    }
    fn apply_update(
        &self,
        input: &CrdtApplyUpdateInput,
    ) -> Result<CrdtApplyUpdateOutput, CrdtStoreError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if input.write_context.is_none() {
            return Err(CrdtStoreError::Forbidden);
        }
        Ok(CrdtApplyUpdateOutput {
            update_id: input.update_id.clone(),
            server_sequence: 2,
            server_state_vector: vec![0],
            applied_payload: input.payload.clone(),
            duplicate: false,
            required_reader_capabilities: vec![],
        })
    }
}

fn connect_viewer(hub: &RealtimeHub, eio_sid: &str, user_id: &str, work_id: &str) -> String {
    let sink = ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new())));
    hub.open_eio_session(eio_sid, sink.clone());
    hub.handle_sio_packet(
        eio_sid,
        SioPacket::connect(
            "/studio-live",
            Some(json!({ "userId": user_id, "userName": "Viewer" })),
        ),
        &[],
    );
    let frames = sink.drain_polling_frames().expect("connect frames");
    let pkt = SioPacket::decode(frames[0].strip_prefix('4').expect("eio 4")).expect("sio");
    let conn_id = pkt.data.expect("data")["sid"]
        .as_str()
        .expect("sid")
        .to_string();
    assert!(hub.set_connection_participant_auth(
        &conn_id,
        ParticipantRole::Viewer,
        ParticipantCapabilities {
            view: true,
            comment: false,
            edit: false,
            manage_members: false,
        },
    ));
    hub.handle_sio_packet(
        eio_sid,
        SioPacket::event(
            "/studio-live",
            Some(1),
            "studio:join",
            vec![json!({ "workId": work_id, "clientInstanceId": format!("i-{conn_id}") })],
        ),
        &[],
    );
    let _ = sink.drain_polling_frames();
    conn_id
}

fn call_update(hub: &RealtimeHub, conn_id: &str, payload: Value, now_ms: u64) -> Value {
    let mut broadcasts = Vec::new();
    let ack = {
        let mut guard = hub.inner.lock().expect("lock");
        dispatch_crdt_wire_event_at_ms(
            &mut guard,
            conn_id,
            STUDIO_CRDT_UPDATE_EVENT,
            &payload,
            &[],
            now_ms,
            &mut broadcasts,
        )
    };
    match ack {
        SioHandlerAck::Json(v) => v,
        _ => panic!("expected json ack"),
    }
}

fn valid_write_context() -> Value {
    json!({
        "version": 1,
        "policyVersion": 2,
        "grantIds": ["grant-1"],
        "creations": [],
        "restorations": [],
    })
}

#[test]
fn protocol_routes_scoped_viewer_with_valid_write_context_and_rejects_bad_or_absent_context() {
    let empty_b64 = base64_std_encode(&yjs_protocol_v1::empty_update());
    let store = Arc::new(ScopedCapableFakeStore {
        supports_scoped: true,
        calls: AtomicUsize::new(0),
    });
    let hub = RealtimeHub::new();
    hub.set_crdt_store(store.clone());
    let conn_id = connect_viewer(&hub, "e-vw1", "u-vw", "w-scoped");

    // 1) writeContext 없는 viewer는 프로토콜 경계에서 즉시 forbidden(store 호출 0회).
    let no_ctx = call_update(
        &hub,
        &conn_id,
        json!({
            "protocolVersion": 8,
            "workId": "w-scoped",
            "updateId": VALID_UUID,
            "clientSequence": 1,
            "update": empty_b64,
        }),
        BASE_MS,
    );
    assert_eq!(no_ctx["code"], json!("forbidden"));
    assert_eq!(store.calls.load(Ordering::SeqCst), 0);

    // 2) 잘못된 writeContext는 invalid_payload로 fail-closed 차단(store 호출 0회).
    let bad_ctx = call_update(
        &hub,
        &conn_id,
        json!({
            "protocolVersion": 8,
            "workId": "w-scoped",
            "updateId": VALID_UUID,
            "clientSequence": 2,
            "update": empty_b64,
            "writeContext": { "version": 99 },
        }),
        BASE_MS + 100,
    );
    assert_eq!(bad_ctx["code"], json!("invalid_payload"));
    assert_eq!(store.calls.load(Ordering::SeqCst), 0);

    // 3) 유효한 writeContext를 실은 viewer는 store admission까지 통과해야 한다.
    let ok_ctx = call_update(
        &hub,
        &conn_id,
        json!({
            "protocolVersion": 8,
            "workId": "w-scoped",
            "updateId": VALID_UUID,
            "clientSequence": 3,
            "update": empty_b64,
            "writeContext": valid_write_context(),
        }),
        BASE_MS + 200,
    );
    assert_eq!(ok_ctx["ok"], json!(true));
    assert_eq!(ok_ctx["data"]["serverSequence"], json!("2"));
    assert_eq!(store.calls.load(Ordering::SeqCst), 1);

    // 4) scoped 미지원 저장소에서는 writeContext 요청을 forbidden으로 차단한다.
    let legacy_store = Arc::new(ScopedCapableFakeStore {
        supports_scoped: false,
        calls: AtomicUsize::new(0),
    });
    let legacy_hub = RealtimeHub::new();
    legacy_hub.set_crdt_store(legacy_store.clone());
    let conn_id2 = connect_viewer(&legacy_hub, "e-vw2", "u-vw", "w-legacy");
    let blocked = call_update(
        &legacy_hub,
        &conn_id2,
        json!({
            "protocolVersion": 8,
            "workId": "w-legacy",
            "updateId": VALID_UUID,
            "clientSequence": 1,
            "update": empty_b64,
            "writeContext": valid_write_context(),
        }),
        BASE_MS,
    );
    assert_eq!(blocked["code"], json!("forbidden"));
    assert_eq!(legacy_store.calls.load(Ordering::SeqCst), 0);
}

#[test]
fn opaque_gc_allows_owned_stroke_child_and_denies_foreign_stroke_child() {
    let before = yjs_protocol_v1::decode_update_strict(
        &yjs_protocol_v1::encode_update(&YjsUpdate {
            clients: vec![ClientStructBlock {
                client: 1,
                structs: vec![
                    YjsStruct::Item(YjsItem {
                        id: YjsId { client: 1, clock: 0 },
                        origin: None,
                        right_origin: None,
                        parent: Some(ItemParent::YKey("strokes".into())),
                        parent_sub: Some("s-owned".into()),
                        has_parent_sub_bit: true,
                        content: ItemContent::Type(YjsTypeRef::Map),
                    }),
                    YjsStruct::Item(YjsItem {
                        id: YjsId { client: 1, clock: 1 },
                        origin: None,
                        right_origin: None,
                        parent: Some(ItemParent::Id(YjsId { client: 1, clock: 0 })),
                        parent_sub: Some("id".into()),
                        has_parent_sub_bit: true,
                        content: ItemContent::Json(vec!["\"s-owned\"".into()]),
                    }),
                ],
            }],
            delete_set: DeleteSet::default(),
        })
        .expect("encode before"),
    )
    .expect("decode before");

    let candidate_owned = yjs_protocol_v1::decode_update_strict(
        &yjs_protocol_v1::encode_update(&YjsUpdate {
            clients: vec![ClientStructBlock {
                client: 2,
                structs: vec![YjsStruct::Item(YjsItem {
                    id: YjsId { client: 2, clock: 0 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::Id(YjsId { client: 1, clock: 0 })),
                    parent_sub: Some("tmp".into()),
                    has_parent_sub_bit: true,
                    content: ItemContent::Deleted(1),
                })],
            }],
            delete_set: DeleteSet::default(),
        })
        .expect("encode cand"),
    )
    .expect("decode cand");
    let merged_gc = yjs_protocol_v1::decode_update_strict(
        &yjs_protocol_v1::encode_update(&YjsUpdate {
            clients: vec![
                before.clients[0].clone(),
                ClientStructBlock {
                    client: 2,
                    structs: vec![YjsStruct::Gc {
                        id: YjsId { client: 2, clock: 0 },
                        len: 1,
                    }],
                },
            ],
            delete_set: DeleteSet::default(),
        })
        .expect("encode merged"),
    )
    .expect("decode merged");

    let mk_auth = |owned: bool| ScopedAuthorization {
        work: ScopedWorkAccess {
            view: true,
            edit: false,
            authorization_expires_at_ms: None,
            owner_user_id: "owner".into(),
            revision: 1,
            work_doc: json!({ "pagesList": [] }),
            work_now_ms: 1000,
        },
        policy: ScopedPolicy {
            version: 1,
            targets: vec![],
            grants: vec![],
            ownership: if owned {
                BTreeMap::from([("stroke:s-owned".into(), "t-1".into())])
            } else {
                BTreeMap::from([("stroke:s-owned".into(), "t-other".into())])
            },
            role_pipeline: None,
        },
        targets: vec![],
        target_ids: BTreeSet::from(["t-1".into()]),
        grants: vec![],
        context: Some(valid_write_context()),
        mapped_full: None,
        now_ms: 1000,
    };

    assert!(
        assert_scoped_opaque_gc_admission(&before, &candidate_owned, &merged_gc, &mk_auth(true), &BTreeMap::new())
            .is_ok()
    );
    assert_eq!(
        assert_scoped_opaque_gc_admission(&before, &candidate_owned, &merged_gc, &mk_auth(false), &BTreeMap::new()),
        Err(ScopedWriteDeniedCode::Scope)
    );
}

#[test]
fn map_store_error_preserves_policy_changed_version_and_conflict() {
    use super::crdt_state::map_store_error;
    let ack = map_store_error(CrdtStoreError::PolicyChanged { policy_version: Some(9) });
    assert_eq!(ack["ok"], json!(false));
    assert_eq!(ack["code"], json!("forbidden"));
    assert_eq!(ack["policyCode"], json!("studio_scoped_policy_changed"));
    assert_eq!(ack["policyVersion"], json!(9));
    let conflict_ack = map_store_error(CrdtStoreError::Conflict);
    assert_eq!(conflict_ack["code"], json!("forbidden"));
}

#[test]
fn actor_lock_sql_blocks_soft_deleted_and_merged_accounts() {
    let sql = crate::pg_rw::creator::bg3d_bundles_auth::LOCK_ACTOR_STATUS_SQL;
    assert!(sql.contains(r#""deletedAt" IS NULL"#));
    assert!(sql.contains(r#""mergedIntoUserId" IS NULL"#));
    assert!(sql.contains("FOR SHARE"));
}
