use super::*;

#[test]
fn three_peer_concurrent_edits_converge_identically_regardless_of_arrival_order() {
    let mut peer_a = StudioCrdtDocument::new(1);
    let mut peer_b = StudioCrdtDocument::new(2);
    let mut peer_c = StudioCrdtDocument::new(3);

    let op_a = peer_a
        .apply_local_edit(
            "stroke-1".into(),
            "cut-01".into(),
            LayerDomainKind::Lineart,
            Some("ink-a".into()),
            1_000,
        )
        .unwrap();
    let op_b = peer_b
        .apply_local_edit(
            "stroke-1".into(),
            "cut-01".into(),
            LayerDomainKind::Lineart,
            Some("ink-b".into()),
            1_000,
        )
        .unwrap();
    let op_c = peer_c
        .apply_local_edit(
            "balloon-1".into(),
            "cut-01".into(),
            LayerDomainKind::Lettering,
            Some("대사!".into()),
            1_005,
        )
        .unwrap();

    peer_a
        .apply_remote_delta_batch(&[op_b.clone(), op_c.clone(), op_b.clone()], 1_010)
        .unwrap();
    peer_b
        .apply_remote_delta_batch(&[op_c.clone(), op_a.clone()], 1_010)
        .unwrap();
    peer_c
        .apply_remote_delta_batch(&[op_a, op_b], 1_010)
        .unwrap();

    assert_eq!(peer_a.get_live_value("stroke-1"), Some("ink-b"));
    assert_eq!(peer_b.get_live_value("stroke-1"), Some("ink-b"));
    assert_eq!(peer_c.get_live_value("stroke-1"), Some("ink-b"));
    assert_eq!(peer_a.get_live_value("balloon-1"), Some("대사!"));
    assert_eq!(
        peer_a.canonical_state_digest_fnv1a64(),
        peer_b.canonical_state_digest_fnv1a64()
    );
    assert_eq!(
        peer_b.canonical_state_digest_fnv1a64(),
        peer_c.canonical_state_digest_fnv1a64()
    );
}

#[test]
fn remote_peer_edits_never_corrupt_local_user_origin_undo_redo_stack() {
    let mut artist = StudioCrdtDocument::new(10);
    let mut letterer = StudioCrdtDocument::new(20);

    artist
        .apply_local_edit(
            "line-1".into(),
            "cut-02".into(),
            LayerDomainKind::Lineart,
            Some("v-first".into()),
            100,
        )
        .unwrap();
    artist
        .apply_local_edit(
            "line-1".into(),
            "cut-02".into(),
            LayerDomainKind::Lineart,
            Some("v-second".into()),
            200,
        )
        .unwrap();

    let remote_op = letterer
        .apply_local_edit(
            "text-9".into(),
            "cut-02".into(),
            LayerDomainKind::Lettering,
            Some("쾅!".into()),
            250,
        )
        .unwrap();
    artist.apply_remote_delta_batch(&[remote_op], 260).unwrap();

    artist.undo_local(300).unwrap();
    assert_eq!(artist.get_live_value("line-1"), Some("v-first"));
    assert_eq!(artist.get_live_value("text-9"), Some("쾅!"));

    artist.redo_local(310).unwrap();
    assert_eq!(artist.get_live_value("line-1"), Some("v-second"));
}

#[test]
fn scoped_role_guard_blocks_unauthorized_layer_writes_and_delta_sync_sends_only_unseen() {
    let mut doc = StudioCrdtDocument::new(1);
    doc.set_actor_layer_mask(50, LAYER_MASK_LETTERING);

    let unauthorized_lineart = CrdtElementOp {
        element_id: "illegal-stroke".into(),
        cut_id: "cut-01".into(),
        layer_kind: LayerDomainKind::Lineart,
        timestamp: HlcTimestamp::new(500, 0, 50),
        value: Some("hack".into()),
    };
    assert!(doc
        .apply_remote_delta_batch(&[unauthorized_lineart], 510)
        .is_err());

    doc.apply_local_edit(
        "s1".into(),
        "cut-01".into(),
        LayerDomainKind::Coloring,
        Some("base".into()),
        600,
    )
    .unwrap();
    let peer_sv = doc.state_vector().clone();
    doc.apply_local_edit(
        "s2".into(),
        "cut-01".into(),
        LayerDomainKind::Coloring,
        None,
        700,
    )
    .unwrap();

    let delta = doc.encode_delta_since(&peer_sv);
    assert_eq!(delta.len(), 1);
    assert_eq!(delta[0].element_id, "s2");

    assert_eq!(doc.compact_tombstones_before(800), 1);
}

#[test]
fn ten_thousand_seed_randomized_hlc_stroke_chunks_converge_100_percent() {
    let mut rng_state = 0x9E37_79B9_7F4A_7C15_u64;
    let mut next_u64 = || -> u64 {
        rng_state ^= rng_state << 13;
        rng_state ^= rng_state >> 7;
        rng_state ^= rng_state << 17;
        rng_state
    };

    for seed in 0..10_000_u32 {
        let mut p1 = StudioCrdtDocument::new(1);
        let mut p2 = StudioCrdtDocument::new(2);
        let mut p3 = StudioCrdtDocument::new(3);

        let s1 = p1
            .apply_local_stroke_chunk(
                format!("st-a-{seed}"),
                "wet-domain-1".into(),
                LayerDomainKind::Coloring,
                u64::from(seed % 3),
                vec![1, 2, (seed & 0xFF) as u8],
                1_000 + u64::from(seed % 7),
            )
            .unwrap();
        let s2 = p2
            .apply_local_stroke_chunk(
                format!("st-b-{seed}"),
                "wet-domain-1".into(),
                LayerDomainKind::Coloring,
                u64::from((seed + 1) % 3),
                vec![3, 4, ((seed >> 4) & 0xFF) as u8],
                1_000 + u64::from((seed + 3) % 7),
            )
            .unwrap();
        let s3_undo_cand = p3
            .apply_local_stroke_chunk(
                format!("st-c-{seed}"),
                "wet-domain-1".into(),
                LayerDomainKind::Coloring,
                u64::from((seed + 2) % 3),
                vec![5, 6, 7],
                1_002,
            )
            .unwrap();
        let maybe_tombstone = if (seed & 3) == 0 {
            p3.undo_local_stroke(1_009)
        } else {
            None
        };

        let mut pool = vec![s1, s2, s3_undo_cand];
        if let Some(tomb) = maybe_tombstone {
            pool.push(tomb);
        }
        let dup_idx = (next_u64() as usize) % pool.len();
        pool.push(pool[dup_idx].clone());

        for peer in [&mut p1, &mut p2, &mut p3] {
            let mut shuffled = pool.clone();
            for i in (1..shuffled.len()).rev() {
                let j = (next_u64() as usize) % (i + 1);
                shuffled.swap(i, j);
            }
            peer.apply_remote_stroke_batch(&shuffled, 1_020).unwrap();
        }

        let d1 = p1.canonical_state_digest_fnv1a64();
        let d2 = p2.canonical_state_digest_fnv1a64();
        let d3 = p3.canonical_state_digest_fnv1a64();
        assert_eq!(d1, d2, "seed {seed} 에서 peer1/peer2 다이제스트 불일치");
        assert_eq!(d2, d3, "seed {seed} 에서 peer2/peer3 다이제스트 불일치");
    }
}

#[test]
fn cached_digest_invalidates_on_every_mutation_and_matches_fresh_recompute() {
    let mut doc = StudioCrdtDocument::new(1);
    let d_empty = doc.canonical_state_digest_fnv1a64();
    assert!(doc.cached_digest.is_valid());
    assert_eq!(doc.canonical_state_digest_fnv1a64(), d_empty);

    doc.apply_local_edit(
        "e1".into(),
        "c1".into(),
        LayerDomainKind::Lineart,
        Some("a".into()),
        10,
    )
    .unwrap();
    assert!(!doc.cached_digest.is_valid());
    let d1 = doc.canonical_state_digest_fnv1a64();
    assert_ne!(d1, d_empty);

    doc.apply_local_stroke_chunk(
        "s1".into(),
        "dom-b".into(),
        LayerDomainKind::Coloring,
        2,
        vec![1, 2],
        20,
    )
    .unwrap();
    doc.apply_local_stroke_chunk(
        "s2".into(),
        "dom-a".into(),
        LayerDomainKind::Coloring,
        1,
        vec![3],
        21,
    )
    .unwrap();
    assert!(!doc.cached_digest.is_valid());
    let d2 = doc.canonical_state_digest_fnv1a64();
    let d2_fresh =
        compute_canonical_digest_fnv1a64(&doc.elements, &doc.stroke_chunks, &doc.stroke_order);
    assert_eq!(d2, d2_fresh);
    assert!(doc.cached_digest.is_valid());

    // 오래된 원격 op는 캐시를 무효화하지 않아야 한다.
    let stale = HlcStrokeChunkOp {
        stroke_id: "s1".into(),
        material_domain_id: "dom-b".into(),
        layer_kind: LayerDomainKind::Coloring,
        fencing_epoch: 99,
        creation_hlc: HlcTimestamp::new(1, 0, 2),
        mutation_hlc: HlcTimestamp::new(1, 0, 2),
        payload_leb128: Some(vec![9]),
    };
    assert_eq!(doc.apply_remote_stroke_batch(&[stale], 25).unwrap(), 0);
    assert!(doc.cached_digest.is_valid());
    assert_eq!(doc.canonical_state_digest_fnv1a64(), d2);

    // 기존 stroke_id의 정렬 키(도메인·에포크·생성 HLC)가 바뀌면 stroke_order를 갱신하고 캐시를 무효화한다.
    let moved = HlcStrokeChunkOp {
        stroke_id: "s1".into(),
        material_domain_id: "dom-c".into(),
        layer_kind: LayerDomainKind::Coloring,
        fencing_epoch: 5,
        creation_hlc: HlcTimestamp::new(50, 0, 2),
        mutation_hlc: HlcTimestamp::new(50, 0, 2),
        payload_leb128: Some(vec![7, 8]),
    };
    assert_eq!(doc.apply_remote_stroke_batch(&[moved], 55).unwrap(), 1);
    assert!(!doc.cached_digest.is_valid());
    let d3 = doc.canonical_state_digest_fnv1a64();
    assert_eq!(
        d3,
        compute_canonical_digest_fnv1a64(&doc.elements, &doc.stroke_chunks, &doc.stroke_order)
    );

    // 툼스톤 정리 역시 캐시를 무효화한다.
    doc.apply_local_edit(
        "e2".into(),
        "c1".into(),
        LayerDomainKind::Lineart,
        None,
        30,
    )
    .unwrap();
    let _ = doc.canonical_state_digest_fnv1a64();
    assert_eq!(doc.compact_tombstones_before(100), 1);
    assert!(!doc.cached_digest.is_valid());
    assert_eq!(
        doc.canonical_state_digest_fnv1a64(),
        compute_canonical_digest_fnv1a64(&doc.elements, &doc.stroke_chunks, &doc.stroke_order)
    );
}

#[test]
fn zero_alloc_batch_prevalidation_prevents_partial_mutation_and_tracks_o1_counts() {
    let mut doc = StudioCrdtDocument::new(1);
    doc.set_actor_layer_mask(50, LAYER_MASK_LETTERING);
    assert_eq!(doc.live_element_count(), 0);
    assert_eq!(doc.tombstone_element_count(), 0);
    assert_eq!(doc.live_stroke_count(), 0);
    assert_eq!(doc.tombstone_stroke_count(), 0);
    // 툼스톤이 0개이면 O(1) 즉시 반환
    assert_eq!(doc.compact_tombstones_before(u64::MAX), 0);

    let initial_digest = doc.canonical_state_digest_fnv1a64();
    // 1번 op는 정상, 2번 op는 권한 거부 -> 전체 배치 거부 및 문서 무변이 확인
    let mixed_element_batch = vec![
        CrdtElementOp {
            element_id: "ok-1".into(),
            cut_id: "cut-1".into(),
            layer_kind: LayerDomainKind::Lineart,
            timestamp: HlcTimestamp::new(1_000, 0, 1),
            value: Some("good".into()),
        },
        CrdtElementOp {
            element_id: "bad-2".into(),
            cut_id: "cut-1".into(),
            layer_kind: LayerDomainKind::Lineart,
            timestamp: HlcTimestamp::new(1_001, 0, 50),
            value: Some("blocked".into()),
        },
    ];
    assert!(doc
        .apply_remote_delta_batch(&mixed_element_batch, 1_010)
        .is_err());
    assert_eq!(doc.live_element_count(), 0);
    assert_eq!(doc.get_live_value("ok-1"), None);
    assert!(doc.state_vector().is_empty());
    assert_eq!(doc.canonical_state_digest_fnv1a64(), initial_digest);

    // 스트로크 배치 역시 혼합 권한 거부 시 문서 무변이
    let f_ok = encode_raw_tsh1_frame(2_000 << 16, 1, 0, 4, &[0x02, 0x04]);
    let f_bad = encode_raw_tsh1_frame(2_001 << 16, 50, 0, 4, &[0x06, 0x08]);
    let mixed_tshb = encode_tshb_wire_batch(
        0,
        &[
            TshbBatchEntryInput {
                material_domain_id: "dom-1",
                stroke_id: "st-ok",
                fencing_epoch: 1,
                tsh1_bytes: &f_ok,
            },
            TshbBatchEntryInput {
                material_domain_id: "dom-1",
                stroke_id: "st-bad",
                fencing_epoch: 1,
                tsh1_bytes: &f_bad,
            },
        ],
    )
    .unwrap();
    assert!(doc
        .ingest_binary_tshb_batch("dom-1", LayerDomainKind::Coloring, &mixed_tshb, 2_010)
        .is_err());
    assert!(doc
        .ingest_binary_tshb_batch_compact("dom-1", LayerDomainKind::Coloring, &mixed_tshb, 2_010)
        .is_err());
    assert_eq!(doc.live_stroke_count(), 0);
    assert_eq!(doc.tombstone_stroke_count(), 0);
    assert_eq!(doc.canonical_state_digest_fnv1a64(), initial_digest);

    // O(1) live/tombstone 전이(추가 -> 삭제 -> 부활 -> 삭제 -> 컴팩션) 검증
    doc.apply_local_edit(
        "e1".into(),
        "c1".into(),
        LayerDomainKind::Lineart,
        Some("v1".into()),
        100,
    )
    .unwrap();
    assert_eq!((doc.live_element_count(), doc.tombstone_element_count()), (1, 0));
    doc.apply_local_edit("e1".into(), "c1".into(), LayerDomainKind::Lineart, None, 200)
        .unwrap();
    assert_eq!((doc.live_element_count(), doc.tombstone_element_count()), (0, 1));
    doc.undo_local(250).unwrap();
    assert_eq!((doc.live_element_count(), doc.tombstone_element_count()), (1, 0));
    doc.redo_local(300).unwrap();
    assert_eq!((doc.live_element_count(), doc.tombstone_element_count()), (0, 1));
    assert_eq!(doc.compact_tombstones_before(400), 1);
    assert_eq!((doc.live_element_count(), doc.tombstone_element_count()), (0, 0));

    // 스트로크 live/tombstone 전이 검증
    doc.apply_local_stroke_chunk(
        "s1".into(),
        "wet-1".into(),
        LayerDomainKind::Coloring,
        1,
        vec![1, 2],
        500,
    )
    .unwrap();
    assert_eq!((doc.live_stroke_count(), doc.tombstone_stroke_count()), (1, 0));
    doc.undo_local_stroke(600).unwrap();
    assert_eq!((doc.live_stroke_count(), doc.tombstone_stroke_count()), (0, 1));
    doc.redo_local_stroke(700).unwrap();
    assert_eq!((doc.live_stroke_count(), doc.tombstone_stroke_count()), (1, 0));
    assert_eq!(doc.ordered_material_domain_strokes("wet-1").len(), 1);
}

#[test]
fn verifies_tsh1_crc32_and_converges_across_out_of_order_binary_ingest() {
    let f1 = encode_raw_tsh1_frame((1_005_u64 << 16) | 1, 11, 0, 3, &[0x02, 0x04, 0x06]);
    let f2 = encode_raw_tsh1_frame(1_001_u64 << 16, 22, 1, 2, &[0x10, 0x20]);

    let mut tampered = f1.clone();
    tampered[24] ^= 0xFF;
    assert!(verify_and_parse_tsh1_wire(&tampered).is_err());

    let mut doc_a = StudioCrdtDocument::new(1);
    let mut doc_b = StudioCrdtDocument::new(2);

    doc_a
        .ingest_binary_tsh1_stroke(
            None,
            "wet-oil-01".into(),
            LayerDomainKind::Coloring,
            2,
            &f1,
            1_010,
        )
        .unwrap();
    doc_a
        .ingest_binary_tsh1_stroke(
            None,
            "wet-oil-01".into(),
            LayerDomainKind::Coloring,
            1,
            &f2,
            1_010,
        )
        .unwrap();

    doc_b
        .ingest_binary_tsh1_stroke(
            None,
            "wet-oil-01".into(),
            LayerDomainKind::Coloring,
            1,
            &f2,
            1_010,
        )
        .unwrap();
    doc_b
        .ingest_binary_tsh1_stroke(
            None,
            "wet-oil-01".into(),
            LayerDomainKind::Coloring,
            2,
            &f1,
            1_010,
        )
        .unwrap();
    doc_b
        .ingest_binary_tsh1_stroke(
            None,
            "wet-oil-01".into(),
            LayerDomainKind::Coloring,
            2,
            &f1,
            1_010,
        )
        .unwrap();

    assert_eq!(
        doc_a.canonical_state_digest_fnv1a64(),
        doc_b.canonical_state_digest_fnv1a64()
    );
    let ordered = doc_a.ordered_material_domain_strokes("wet-oil-01");
    assert_eq!(ordered.len(), 2);
    assert_eq!(ordered[0].fencing_epoch, 1);
    assert_eq!(ordered[1].fencing_epoch, 2);
}

#[test]
fn tshb_multi_stroke_batch_roundtrips_and_converges_with_individual_tsh1_ingest() {
    let f1 = encode_raw_tsh1_frame((3_000_u64 << 16) | 2, 101, 0, 14, &[0x01, 0x03, 0x05]);
    let f2 = encode_raw_tsh1_frame((2_990_u64 << 16) | 1, 202, 1, 8, &[0x11, 0x22]);

    let batch_bytes = encode_tshb_wire_batch(
        0,
        &[
            TshbBatchEntryInput {
                material_domain_id: "cut-07:wet",
                stroke_id: "st-batch-2",
                fencing_epoch: 2,
                tsh1_bytes: &f1,
            },
            TshbBatchEntryInput {
                material_domain_id: "cut-07:wet",
                stroke_id: "st-batch-1",
                fencing_epoch: 1,
                tsh1_bytes: &f2,
            },
        ],
    )
    .unwrap();
    assert_eq!(&batch_bytes[0..4], b"TSHB");

    let mut corrupt = batch_bytes.clone();
    corrupt[16] ^= 0x40;
    assert!(verify_and_decode_tshb_wire_batch(&corrupt).is_err());

    let mut doc_batch = StudioCrdtDocument::new(1);
    let ingested = doc_batch
        .ingest_binary_tshb_batch("default-dom", LayerDomainKind::Coloring, &batch_bytes, 3_010)
        .unwrap();
    assert_eq!(ingested.len(), 2);

    let mut doc_compact = StudioCrdtDocument::new(3);
    let (compact_count, compact_samples) = doc_compact
        .ingest_binary_tshb_batch_compact(
            "default-dom",
            LayerDomainKind::Coloring,
            &batch_bytes,
            3_010,
        )
        .unwrap();
    assert_eq!((compact_count, compact_samples), (2, 22));

    let mut doc_single = StudioCrdtDocument::new(2);
    doc_single
        .ingest_binary_tsh1_stroke(
            Some("st-batch-1".into()),
            "cut-07:wet".into(),
            LayerDomainKind::Coloring,
            1,
            &f2,
            3_010,
        )
        .unwrap();
    doc_single
        .ingest_binary_tsh1_stroke(
            Some("st-batch-2".into()),
            "cut-07:wet".into(),
            LayerDomainKind::Coloring,
            2,
            &f1,
            3_010,
        )
        .unwrap();

    assert_eq!(
        doc_batch.canonical_state_digest_fnv1a64(),
        doc_single.canonical_state_digest_fnv1a64()
    );
    assert_eq!(
        doc_compact.canonical_state_digest_fnv1a64(),
        doc_single.canonical_state_digest_fnv1a64()
    );
    let ordered = doc_batch.ordered_material_domain_strokes("cut-07:wet");
    assert_eq!(ordered.len(), 2);
    assert_eq!(ordered[0].stroke_id, "st-batch-1");
    assert_eq!(ordered[1].stroke_id, "st-batch-2");
}
