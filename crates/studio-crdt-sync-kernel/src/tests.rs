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
