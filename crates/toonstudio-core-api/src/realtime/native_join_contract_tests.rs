#![forbid(unsafe_code)]

use std::sync::Arc;

use serde_json::json;

use crate::pg_rw::studio_live::locks_and_ops::{
    AcquireLiveLockInput, AcquireLiveLockResult, LiveLockRecord, LiveLockSnapshot,
    ReleaseLiveLockInput,
};
use crate::realtime::hub::RealtimeHub;
use crate::realtime::lock_leases::{LiveLockStore, LockStoreError};
use crate::realtime::room_crdt_lock_tests::Peer;
use crate::realtime::room_types::{is_valid_rfc_uuid, ParticipantRole};

#[test]
fn native_join_envelope_and_reconnect_preserve_admitted_identity_and_wire_epoch() {
    let hub = RealtimeHub::new();
    let editor = Peer::connect(&hub, "e-native-ed", "u-native-ed", "Ed");
    editor.set_auth(&hub, ParticipantRole::Editor, true);
    let join = editor.join(&hub, "w-native");
    let data = &join["data"];
    assert_eq!(data["self"]["connectionId"], json!(editor.conn_id));
    assert_eq!(
        data["self"]["clientInstanceId"],
        json!(format!("i-{}", editor.conn_id))
    );
    assert_eq!(data["self"]["role"], json!("editor"));
    assert_eq!(data["self"]["capabilities"]["edit"], json!(true));
    assert_eq!(data["participants"], json!([data["self"].clone()]));
    assert_eq!(data["locks"], join["locks"]);
    assert_eq!(data["lockSnapshotRevision"], json!("0"));
    assert_eq!(data["lockRevisionVersion"], json!(1));
    assert_eq!(data["lockProtocolVersion"], json!(2));
    assert_eq!(data["crdtWireFormats"], json!(["binary-v1", "base64-v4"]));
    assert_eq!(
        data["crdtWireSelectionEpoch"],
        join["crdtWireSelectionEpoch"]
    );
    assert!(is_valid_rfc_uuid(
        data["crdtWireSelectionEpoch"].as_str().expect("epoch")
    ));
    assert_eq!(data["voiceMembers"], json!([]));
    assert_eq!(data["screenShares"], json!([]));

    let viewer = Peer::connect(&hub, "e-native-vw", "u-native-vw", "Viewer");
    let viewer_join = viewer.join(&hub, "w-native");
    assert_eq!(viewer_join["data"]["self"]["role"], json!("viewer"));
    assert_eq!(
        viewer_join["data"]["self"]["capabilities"]["edit"],
        json!(false)
    );
    assert_eq!(
        viewer_join["data"]["participants"]
            .as_array()
            .expect("members")
            .len(),
        2
    );
    hub.close_live_session(&viewer.eio_sid);
    let reconnected = Peer::connect(&hub, "e-native-vw-re", "u-native-vw", "Viewer");
    let rejoin = reconnected.join(&hub, "w-native");
    assert_eq!(
        rejoin["data"]["self"]["connectionId"],
        json!(reconnected.conn_id)
    );
    assert_ne!(
        rejoin["data"]["self"]["connectionId"],
        json!(viewer.conn_id)
    );
    assert_eq!(rejoin["data"]["self"]["role"], json!("viewer"));
    assert!(!rejoin["data"]["participants"]
        .as_array()
        .expect("members")
        .iter()
        .any(|p| p["connectionId"] == json!(viewer.conn_id)));
    assert_ne!(
        rejoin["data"]["crdtWireSelectionEpoch"],
        viewer_join["data"]["crdtWireSelectionEpoch"]
    );
}

#[test]
fn native_join_refuses_unavailable_lock_snapshot_before_membership_or_epoch() {
    struct UnavailableLockStore;
    impl LiveLockStore for UnavailableLockStore {
        fn is_durable(&self) -> bool {
            true
        }
        fn acquire(
            &self,
            _: &AcquireLiveLockInput,
            _: u64,
        ) -> Result<AcquireLiveLockResult, LockStoreError> {
            Err(LockStoreError::Internal)
        }
        fn release(
            &self,
            _: &ReleaseLiveLockInput,
            _: u64,
        ) -> Result<Option<LiveLockRecord>, LockStoreError> {
            Err(LockStoreError::Internal)
        }
        fn release_connection(
            &self,
            _: &str,
            _: &str,
            _: u64,
        ) -> Result<Vec<LiveLockRecord>, LockStoreError> {
            Err(LockStoreError::Internal)
        }
        fn snapshot(&self, _: &str, _: u64) -> Result<LiveLockSnapshot, LockStoreError> {
            Err(LockStoreError::Internal)
        }
    }
    let hub = RealtimeHub::new();
    hub.set_lock_store(Arc::new(UnavailableLockStore));
    let peer = Peer::connect(&hub, "e-lock-down", "u-lock-down", "Ed");
    peer.set_auth(&hub, ParticipantRole::Editor, true);
    let ack = peer.join(&hub, "w-lock-down");
    assert_eq!(ack["ok"], json!(false));
    assert_eq!(ack["code"], json!("lock_snapshot_unavailable"));
    assert!(ack.get("data").is_none());
    assert!(ack.get("locks").is_none());
    let guard = hub.inner.lock().expect("lock");
    assert!(guard.rooms.is_empty());
    let connection = guard.connections.get(&peer.conn_id).expect("connection");
    assert!(connection.rooms.is_empty());
    assert!(connection.meta.joined_at.is_none());
    assert!(!guard.crdt_wire.selections.contains_key(&peer.conn_id));
}
