#![forbid(unsafe_code)]
//! 공유 3D 스테이지 루트·복합 키·fast-path 및 `pg17_crdt_store` 통합 테스트.

use std::collections::BTreeMap;

use super::shared3d_roots::{
    dynamic_root_name_for_test as shared3d_dynamic_root_name, encode_shared3d_composite_key,
    parse_composite_key_for_test as parse_shared3d_composite_key,
    STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT, STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX,
    STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT,
    STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
};
use super::{
    check_shared3d_bg3d_r8_transition, encode_uri_component, update_mentions_shared3d_bg3d_r8,
    validate_shared3d_bg3d_r8_state, Shared3dGuardError,
};
use crate::pg_rw::studio_live::crdt_store::{
    CrdtHydrationState, CrdtSnapshotRecord, CrdtUpdateRecord,
};
use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::decode_yjs_v1_strict;
use crate::realtime::sio::pg17_crdt_store::{
    validate_and_merge_hydration, validate_candidate_against_hydration,
};
use crate::realtime::yjs_protocol_v1::{
    encode_update, merge_updates, ClientStructBlock, DeleteRange, DeleteSet, ItemContent,
    ItemParent, Lib0Any, YjsId, YjsItem, YjsStruct, YjsUpdate,
};

pub(super) const HASH_A: &str =
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
pub(super) const HASH_B: &str =
    "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
pub(super) const HASH_C: &str =
    "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
pub(super) const HEX_A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
pub(super) const HEX_B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
pub(super) const OP_UUID: &str = "550e8400-e29b-41d4-a716-446655440000";

pub(super) fn any_str(s: &str) -> ItemContent {
    ItemContent::Any(vec![Lib0Any::String(s.to_owned())])
}

pub(super) fn any_bool(b: bool) -> ItemContent {
    ItemContent::Any(vec![Lib0Any::Bool(b)])
}

pub(super) fn any_int(n: i64) -> ItemContent {
    ItemContent::Any(vec![Lib0Any::Int {
        negative: n < 0,
        magnitude: n.unsigned_abs(),
    }])
}

pub(super) fn any_null() -> ItemContent {
    ItemContent::Any(vec![Lib0Any::Null])
}

pub(super) struct Builder {
    client: u64,
    clock: u64,
    structs: Vec<YjsStruct>,
    deletes: BTreeMap<u64, Vec<DeleteRange>>,
}

impl Builder {
    pub(super) fn new(client: u64) -> Self {
        Self {
            client,
            clock: 0,
            structs: Vec::new(),
            deletes: BTreeMap::new(),
        }
    }

    pub(super) fn set(&mut self, root: &str, key: &str, content: ItemContent) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::YKey(root.to_owned())),
            parent_sub: Some(key.to_owned()),
            has_parent_sub_bit: true,
            content,
        }));
        self.clock += 1;
        id
    }

    pub(super) fn set_nested(&mut self, parent: YjsId, key: &str, content: ItemContent) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::Id(parent)),
            parent_sub: Some(key.to_owned()),
            has_parent_sub_bit: true,
            content,
        }));
        self.clock += 1;
        id
    }

    pub(super) fn overwrite(&mut self, origin: YjsId, content: ItemContent) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: Some(origin),
            right_origin: None,
            parent: None,
            parent_sub: None,
            has_parent_sub_bit: true,
            content,
        }));
        self.clock += 1;
        self.delete(origin);
        id
    }

    pub(super) fn push_array(&mut self, root: &str, content: ItemContent) -> YjsId {
        let id = YjsId {
            client: self.client,
            clock: self.clock,
        };
        self.structs.push(YjsStruct::Item(YjsItem {
            id,
            origin: None,
            right_origin: None,
            parent: Some(ItemParent::YKey(root.to_owned())),
            parent_sub: None,
            has_parent_sub_bit: false,
            content,
        }));
        self.clock += 1;
        id
    }

    pub(super) fn delete(&mut self, id: YjsId) {
        self.deletes.entry(id.client).or_default().push(DeleteRange {
            clock: id.clock,
            len: 1,
        });
    }

    pub(super) fn add_page(&mut self, page_id: &str) {
        self.set("studio-pages", page_id, any_bool(true));
        let root = format!("studio-page:{}", encode_uri_component(page_id));
        self.set(&root, "id", any_str(page_id));
        self.set(&root, "payloadVersion", any_int(1));
        self.set(&root, "deleted", any_bool(false));
        self.set(&root, "prop:bg", any_str("#ffffff"));
        self.set(&root, "prop:bgGrad", any_null());
        self.set(&root, "prop:canvasH", any_int(1_600));
    }

    fn add_stage(
        &mut self,
        page_id: &str,
        stage_id: &str,
        bundle_id: &str,
        order: i64,
        events: &[&str],
        payload_override: Option<String>,
    ) -> (YjsId, BTreeMap<String, YjsId>) {
        let key = encode_shared3d_composite_key(page_id, stage_id);
        let idx_id = self.set(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT, &key, any_bool(true));
        let root =
            shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, &key);
        let payload = payload_override
            .unwrap_or_else(|| stage_payload_json(stage_id, bundle_id, "character-a", 1, false));
        let mut ids = BTreeMap::new();
        ids.insert("pageId".into(), self.set(&root, "pageId", any_str(page_id)));
        ids.insert("stageId".into(), self.set(&root, "stageId", any_str(stage_id)));
        ids.insert(
            "payloadVersion".into(),
            self.set(&root, "payloadVersion", any_int(1)),
        );
        ids.insert("order".into(), self.set(&root, "order", any_int(order)));
        ids.insert("payload".into(), self.set(&root, "payload", any_str(&payload)));
        for &ev in events {
            ids.insert(ev.to_owned(), self.set(&root, ev, any_bool(true)));
        }
        (idx_id, ids)
    }

    fn add_receipt(&mut self, page_id: &str, element_id: &str, runtime_key: &str, events: &[&str]) {
        let key = encode_shared3d_composite_key(page_id, element_id);
        self.set(
            STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPTS_ROOT,
            &key,
            any_bool(true),
        );
        let root = shared3d_dynamic_root_name(
            STUDIO_CRDT_SHARED_3D_STAGE_VISIBILITY_RECEIPT_ROOT_PREFIX,
            &key,
        );
        self.set(&root, "pageId", any_str(page_id));
        self.set(&root, "elementId", any_str(element_id));
        self.set(&root, "payloadVersion", any_int(1));
        self.set(&root, "modelRuntimeKey", any_str(runtime_key));
        for &ev in events {
            self.set(&root, ev, any_bool(true));
        }
    }

    pub(super) fn build_update(&self) -> YjsUpdate {
        let clients = if self.structs.is_empty() {
            vec![]
        } else {
            vec![ClientStructBlock {
                client: self.client,
                structs: self.structs.clone(),
            }]
        };
        let ds_clients = self
            .deletes
            .iter()
            .rev()
            .map(|(&c, ranges)| {
                let mut sorted = ranges.clone();
                sorted.sort_by_key(|r| (r.clock, r.len));
                (c, sorted)
            })
            .collect();
        YjsUpdate {
            clients,
            delete_set: DeleteSet { clients: ds_clients },
        }
    }

    pub(super) fn encode(&self) -> Vec<u8> {
        encode_update(&self.build_update()).expect("encode")
    }
}

pub(super) fn merge_decoded(parts: &[&[u8]]) -> YjsUpdate {
    let raw = merge_updates(parts).expect("merge");
    decode_yjs_v1_strict(&raw).expect("decode")
}

pub(super) fn hydration_from(snap: Vec<u8>, updates: Vec<(i64, Vec<u8>)>) -> CrdtHydrationState {
    CrdtHydrationState {
        snapshot: Some(CrdtSnapshotRecord {
            work_id: "w-1".into(),
            snapshot: snap,
            compacted_sequence: 1,
            updated_at: "2026-12-28T00:00:00.000Z".into(),
        }),
        updates: updates
            .into_iter()
            .map(|(seq, payload)| CrdtUpdateRecord {
                work_id: "w-1".into(),
                sequence: seq,
                update_id: OP_UUID.into(),
                actor_user_id: Some("u-1".into()),
                payload,
                created_at: "2026-12-28T00:00:00.000Z".into(),
            })
            .collect(),
    }
}

fn stage_payload_json(
    stage_id: &str,
    bundle_id: &str,
    char_prefix: &str,
    char_count: usize,
    with_dcc: bool,
) -> String {
    let mut chars = String::new();
    for i in 0..char_count {
        if i > 0 {
            chars.push(',');
        }
        let el = if char_count == 1 {
            char_prefix.to_owned()
        } else {
            format!("{char_prefix}-{i}")
        };
        chars.push_str(&format!(
            r#"{{"elementId":"{el}","modelRuntimeKey":"{el}:{HASH_B}","sourceHash":"{HASH_B}","placement":{{"position":[{},0,0],"rotationY":0}}}}"#,
            i % 10
        ));
    }
    let dcc = if with_dcc {
        format!(
            r#","dccSource":{{"sourceDocumentId":"doc-1","sourceStateHash":"state-1","sourceWorkspaceHash":"{HASH_A}","sourceBridgeSetHash":"bridge-1","sourceCommandCount":4,"sourceBridgeCommandSequence":2}}"#
        )
    } else {
        String::new()
    };
    format!(
        r#"{{"id":"{stage_id}","capturePolicy":"require-all-linked","background":{{"bundleId":"{bundle_id}","sourceHash":"{HASH_A}"}},"characters":[{chars}]{dcc}}}"#
    )
}

#[test]
fn shared3d_accepts_canonical_stage_receipt_and_utf16_composite_key() {
    let page_id = "page-가🙂";
    assert_eq!(encode_shared3d_composite_key(page_id, "stage-a"), "8:page-가🙂7:stage-a");
    let parsed = parse_shared3d_composite_key("8:page-가🙂7:stage-a").expect("utf16 key");
    assert_eq!(parsed.page_id, page_id);
    assert_eq!(parsed.id, "stage-a");

    let mut b = Builder::new(10);
    b.add_page(page_id);
    let payload = stage_payload_json("stage-a", "bundle-a", "character-a", 1, true);
    b.add_stage(page_id, "stage-a", "bundle-a", 0, &["activate:0"], Some(payload));
    b.add_receipt(page_id, "character-a", &format!("character-a:{HASH_B}"), &["activate:0"]);
    let upd = b.build_update();
    assert!(update_mentions_shared3d_bg3d_r8(&upd));
    assert_eq!(validate_shared3d_bg3d_r8_state(&upd), Ok(()));
}

#[test]
fn shared3d_keeps_deactivate_0_as_authoritative_initial_tombstone() {
    let mut b = Builder::new(10);
    b.add_page("page-1");
    b.add_stage("page-1", "stage-a", "bundle-a", 0, &["deactivate:0"], None);
    b.add_receipt("page-1", "character-a", &format!("character-a:{HASH_B}"), &["deactivate:0"]);
    assert_eq!(validate_shared3d_bg3d_r8_state(&b.build_update()), Ok(()));
}

#[test]
fn shared3d_rejects_malformed_payloads_and_fields_even_on_tombstones() {
    let valid = stage_payload_json("stage-a", "bundle-a", "character-a", 1, false);
    struct MalformedCase<'a>(&'a str, Option<String>, Option<(&'a str, ItemContent)>);
    let cases = [
        MalformedCase("invalid JSON", Some("{".into()), None),
        MalformedCase("non-canonical whitespace", Some(format!(" {valid}")), None),
        MalformedCase(
            "stageId mismatch",
            Some(stage_payload_json("stage-b", "bundle-a", "character-a", 1, false)),
            None,
        ),
        MalformedCase(
            "background-only with character",
            Some(valid.replace("require-all-linked", "background-only")),
            None,
        ),
        MalformedCase("unknown field", None, Some(("privateState", any_bool(true)))),
        MalformedCase("negative order", None, Some(("order", any_int(-1)))),
    ];
    for MalformedCase(label, bad_payload, extra) in cases {
        let mut b = Builder::new(10);
        b.add_page("page-1");
        let (_, ids) = b.add_stage(
            "page-1",
            "stage-a",
            "bundle-a",
            0,
            &["deactivate:0"],
            bad_payload,
        );
        if let Some((k, val)) = extra {
            if let Some(&orig) = ids.get(k) {
                b.overwrite(orig, val);
            } else {
                let key = encode_shared3d_composite_key("page-1", "stage-a");
                let root = shared3d_dynamic_root_name(
                    STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX,
                    &key,
                );
                b.set(&root, k, val);
            }
        }
        assert_eq!(
            validate_shared3d_bg3d_r8_state(&b.build_update()),
            Err(Shared3dGuardError::InvalidShared3dStageRoot),
            "case={label}"
        );
    }
}

#[test]
fn shared3d_enforces_event_causal_shape_cap_and_reserved_final_slot() {
    for invalid in [
        vec!["activate:1"],
        vec!["deactivate:0", "deactivate:1"],
        vec!["activate:256"],
        vec!["activate:00"],
        vec!["deactivate:0", "restore:0"],
    ] {
        let mut b = Builder::new(10);
        b.add_page("page-1");
        b.add_stage("page-1", "stage-a", "bundle-a", 0, &invalid, None);
        assert_eq!(
            validate_shared3d_bg3d_r8_state(&b.build_update()),
            Err(Shared3dGuardError::InvalidShared3dStageRoot)
        );
    }

    let mut capped_inactive = Vec::new();
    for g in 0..128 {
        capped_inactive.push(format!("activate:{g}"));
        capped_inactive.push(format!("deactivate:{g}"));
    }
    let refs: Vec<&str> = capped_inactive.iter().map(String::as_str).collect();
    let mut b_ok = Builder::new(10);
    b_ok.add_page("page-1");
    b_ok.add_stage("page-1", "stage-a", "bundle-a", 0, &refs, None);
    assert_eq!(validate_shared3d_bg3d_r8_state(&b_ok.build_update()), Ok(()));

    let mut capped_active = vec!["deactivate:0".to_owned()];
    for g in 1..=127 {
        capped_active.push(format!("activate:{g}"));
        capped_active.push(format!("deactivate:{g}"));
    }
    capped_active.push("activate:128".to_owned());
    let active_refs: Vec<&str> = capped_active.iter().map(String::as_str).collect();
    let mut b_bad = Builder::new(10);
    b_bad.add_page("page-1");
    b_bad.add_stage("page-1", "stage-a", "bundle-a", 0, &active_refs, None);
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&b_bad.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );

    let mut b_false = Builder::new(10);
    b_false.add_page("page-1");
    let (_, ids) = b_false.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    b_false.overwrite(ids["activate:0"], any_bool(false));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&b_false.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );
}

#[test]
fn shared3d_rejects_receipt_only_and_keeps_unmatched_receipt_dormant() {
    let mut unmanaged = Builder::new(10);
    unmanaged.add_page("page-1");
    unmanaged.add_receipt("page-1", "character-a", &format!("character-a:{HASH_B}"), &["deactivate:0"]);
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&unmanaged.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );

    let mut dormant = Builder::new(10);
    dormant.add_page("page-1");
    dormant.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    dormant.add_receipt("page-1", "character-a", &format!("character-a:{HASH_C}"), &["activate:0"]);
    assert_eq!(validate_shared3d_bg3d_r8_state(&dormant.build_update()), Ok(()));
}

#[test]
fn shared3d_rejects_duplicate_active_bundle_and_allows_inactive_history() {
    let mut dup = Builder::new(10);
    dup.add_page("page-1");
    dup.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    dup.add_stage("page-1", "stage-b", "bundle-a", 1, &["activate:0"], None);
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&dup.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );

    let mut hist = Builder::new(10);
    hist.add_page("page-1");
    hist.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    hist.add_stage("page-1", "stage-b", "bundle-a", 1, &["deactivate:0"], None);
    assert_eq!(validate_shared3d_bg3d_r8_state(&hist.build_update()), Ok(()));
}

#[test]
fn shared3d_rejects_orphan_page_unknown_roots_orphan_dynamic_and_wrong_root_types() {
    let mut orphan_page = Builder::new(10);
    orphan_page.add_page("page-1");
    orphan_page.add_stage("missing-page", "stage-a", "bundle-a", 0, &["activate:0"], None);
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&orphan_page.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );

    for unknown in ["studio-shared-3d-unknown", "shared-3d-unknown:x"] {
        let mut b = Builder::new(10);
        b.set(unknown, "k", any_bool(true));
        assert_eq!(
            validate_shared3d_bg3d_r8_state(&b.build_update()),
            Err(Shared3dGuardError::UnknownShared3dRoot)
        );
    }

    let mut orphan_dyn = Builder::new(10);
    let key = encode_shared3d_composite_key("page-1", "stage-a");
    let dyn_name = shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, &key);
    orphan_dyn.set(&dyn_name, "poison", any_bool(true));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&orphan_dyn.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );

    let mut wrong_idx = Builder::new(10);
    wrong_idx.push_array(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT, any_str("poison"));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&wrong_idx.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );

    let mut wrong_dyn = Builder::new(10);
    wrong_dyn.add_page("page-1");
    wrong_dyn.set(STUDIO_CRDT_SHARED_3D_STAGE_RECORDS_ROOT, &key, any_bool(true));
    wrong_dyn.push_array(&dyn_name, any_str("poison"));
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&wrong_dyn.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );
}

#[test]
fn shared3d_rejects_aggregate_exceeding_1mib_budget() {
    let mut b = Builder::new(10);
    b.add_page("page-1");
    for i in 0..360 {
        let payload = stage_payload_json(
            &format!("stage-{i}"),
            &format!("bundle-{i}"),
            &format!("character-{i}"),
            12,
            false,
        );
        b.add_stage(
            "page-1",
            &format!("stage-{i}"),
            &format!("bundle-{i}"),
            i as i64,
            &["activate:0"],
            Some(payload),
        );
    }
    assert_eq!(
        validate_shared3d_bg3d_r8_state(&b.build_update()),
        Err(Shared3dGuardError::InvalidShared3dStageRoot)
    );
}

#[test]
fn shared3d_preserves_history_and_admits_concurrent_and_causal_transitions() {
    let mut base = Builder::new(10);
    base.add_page("page-1");
    let (idx_id, ids) = base.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    let base_bytes = base.encode();
    let base_upd = base.build_update();
    let key = encode_shared3d_composite_key("page-1", "stage-a");
    let dyn_name = shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, &key);

    let mut suffix = Builder::new(20);
    for ev in ["deactivate:0", "activate:1", "deactivate:1", "activate:2"] {
        suffix.set(&dyn_name, ev, any_bool(true));
    }
    let merged_ok = merge_decoded(&[&base_bytes, &suffix.encode()]);
    assert_eq!(check_shared3d_bg3d_r8_transition(&base_upd, &merged_ok), Ok(()));

    let mut del_idx = Builder::new(20);
    del_idx.delete(idx_id);
    assert!(
        check_shared3d_bg3d_r8_transition(&base_upd, &merge_decoded(&[&base_bytes, &del_idx.encode()]))
            .is_err()
    );

    let mut del_ev = Builder::new(20);
    del_ev.set(&dyn_name, "deactivate:0", any_bool(true));
    del_ev.delete(ids["activate:0"]);
    assert_eq!(
        check_shared3d_bg3d_r8_transition(&base_upd, &merge_decoded(&[&base_bytes, &del_ev.encode()])),
        Err(Shared3dGuardError::Shared3dHistoryMutation)
    );

    let mut rewrite = Builder::new(20);
    rewrite.overwrite(ids["stageId"], any_str("stage-b"));
    assert!(
        check_shared3d_bg3d_r8_transition(&base_upd, &merge_decoded(&[&base_bytes, &rewrite.encode()]))
            .is_err()
    );

    let mut page_only = Builder::new(1);
    page_only.add_page("page-1");
    let page_bytes = page_only.encode();
    let page_upd = page_only.build_update();
    let mut connect = Builder::new(10);
    connect.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    let mut unlink = Builder::new(20);
    unlink.add_stage("page-1", "stage-a", "bundle-a", 0, &["deactivate:0"], None);
    let (c_bytes, u_bytes) = (connect.encode(), unlink.encode());
    assert_eq!(
        check_shared3d_bg3d_r8_transition(&page_upd, &merge_decoded(&[&page_bytes, &c_bytes, &u_bytes])),
        Ok(())
    );
    assert_eq!(
        check_shared3d_bg3d_r8_transition(&page_upd, &merge_decoded(&[&page_bytes, &u_bytes, &c_bytes])),
        Ok(())
    );
}

#[test]
fn shared3d_fast_path_and_store_hydration_candidate_integration() {
    let mut plain = Builder::new(10);
    plain.set("meta", "title", any_str("에피소드 1"));
    plain.set("scene-element:txt-1", "prop:text", any_str("안녕하세요"));
    assert!(!update_mentions_shared3d_bg3d_r8(&plain.build_update()));

    let mut s3d = Builder::new(10);
    s3d.add_page("page-1");
    let (_, ids) = s3d.add_stage("page-1", "stage-a", "bundle-a", 0, &["activate:0"], None);
    let s3d_snap = s3d.encode();
    let s3d_hyd = hydration_from(s3d_snap.clone(), vec![]);
    assert!(validate_and_merge_hydration(&s3d_hyd).is_ok());

    let key = encode_shared3d_composite_key("page-1", "stage-a");
    let dyn_name = shared3d_dynamic_root_name(STUDIO_CRDT_SHARED_3D_STAGE_RECORD_ROOT_PREFIX, &key);
    let mut unlink = Builder::new(20);
    unlink.set(&dyn_name, "deactivate:0", any_bool(true));
    assert!(validate_candidate_against_hydration(&s3d_hyd, &unlink.encode(), &[], "u-1").is_ok());

    let mut del_ev = Builder::new(20);
    del_ev.delete(ids["activate:0"]);
    assert_eq!(
        validate_candidate_against_hydration(&s3d_hyd, &del_ev.encode(), &[], "u-1"),
        Err(CrdtStoreError::InvalidPayload)
    );
    assert_eq!(
        validate_and_merge_hydration(&hydration_from(s3d_snap, vec![(2, del_ev.encode())])),
        Err(CrdtStoreError::StorageCorruption)
    );
}
