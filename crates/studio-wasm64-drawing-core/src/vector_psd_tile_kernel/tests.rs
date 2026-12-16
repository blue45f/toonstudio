use super::*;

struct SyntheticPsdSpec {
    version: u16,
    channels: u16,
    width: u32,
    height: u32,
    depth: u16,
    color_mode: u16,
    color_len: u32,
    res_len: u32,
    layer_len: u64,
}

fn build_synthetic_psd_header(spec: &SyntheticPsdSpec) -> Vec<u8> {
    let mut buf = Vec::new();
    buf.extend_from_slice(b"8BPS");
    buf.extend_from_slice(&spec.version.to_be_bytes());
    buf.extend_from_slice(&[0u8; 6]);
    buf.extend_from_slice(&spec.channels.to_be_bytes());
    buf.extend_from_slice(&spec.height.to_be_bytes());
    buf.extend_from_slice(&spec.width.to_be_bytes());
    buf.extend_from_slice(&spec.depth.to_be_bytes());
    buf.extend_from_slice(&spec.color_mode.to_be_bytes());

    buf.extend_from_slice(&spec.color_len.to_be_bytes());
    buf.resize(buf.len() + spec.color_len as usize, 0);

    buf.extend_from_slice(&spec.res_len.to_be_bytes());
    buf.resize(buf.len() + spec.res_len as usize, 0);

    if spec.version == 2 {
        buf.extend_from_slice(&spec.layer_len.to_be_bytes());
    } else {
        buf.extend_from_slice(&(spec.layer_len as u32).to_be_bytes());
    }
    buf
}

#[test]
fn stroke_vectorizer_simplifies_and_fits_cubic_beziers_within_tolerance() {
    let mut pts = Vec::new();
    for i in 0..=80 {
        let t = i as f32 / 80.0;
        let x = t * 240.0;
        let y = 60.0 + (t * std::f32::consts::TAU).sin() * 32.0;
        let pressure = 0.2 + 0.8 * (t * std::f32::consts::PI).sin();
        pts.push(StrokePoint2D { x, y, pressure });
    }

    let result = vectorize_stroke_to_cubic_beziers(&pts, 0.4, 1.25).expect("vectorize ok");
    assert!(!result.segments.is_empty());
    assert!(result.segments.len() < pts.len() / 4);
    assert!(result.max_fit_error <= 1.25);
    assert!(result.compression_ratio > 4.0);
    // 시작/끝점 일치 검증
    let first_seg = result.segments.first().expect("first seg");
    let last_seg = result.segments.last().expect("last seg");
    assert!((first_seg.p0[0] - pts[0].x).abs() < 1e-4);
    assert!((last_seg.p3[0] - pts[pts.len() - 1].x).abs() < 1e-4);
}

#[test]
fn stroke_vectorizer_handles_collinear_and_invalid_inputs() {
    let line: Vec<StrokePoint2D> = (0..30)
        .map(|i| StrokePoint2D {
            x: i as f32 * 5.0,
            y: i as f32 * 2.0,
            pressure: 0.5,
        })
        .collect();
    let res = vectorize_stroke_to_cubic_beziers(&line, 0.5, 0.5).expect("line ok");
    assert_eq!(res.simplified_points.len(), 2);
    assert_eq!(res.segments.len(), 1);
    assert!(res.max_fit_error < 1e-3);

    assert!(vectorize_stroke_to_cubic_beziers(&line, -1.0, 1.0).is_err());
    assert!(vectorize_stroke_to_cubic_beziers(&line, 0.5, 0.0).is_err());
}

#[test]
fn streaming_psd_parser_handles_psd_v1_and_large_psb_v2() {
    let psd = build_synthetic_psd_header(&SyntheticPsdSpec {
        version: 1,
        channels: 4,
        width: 4096,
        height: 8192,
        depth: 8,
        color_mode: 3,
        color_len: 0,
        res_len: 128,
        layer_len: 65536,
    });
    let info = parse_psd_header_streaming(&psd).expect("psd v1 ok");
    assert_eq!(info.version, 1);
    assert!(!info.is_psb);
    assert_eq!(info.width, 4096);
    assert_eq!(info.height, 8192);
    assert_eq!(info.channels, 4);
    assert_eq!(info.depth_bits, 8);
    assert_eq!(info.color_mode, PsdColorMode::Rgb);
    assert_eq!(info.image_resources_offset, 30);
    assert_eq!(info.layer_and_mask_offset, 30 + 4 + 128);
    assert_eq!(info.image_data_offset, 30 + 4 + 128 + 4 + 65536);
    assert!(!info.requires_memory64);

    // 대용량 PSB v2 (40000 x 30000 -> 비압축 RGBA 약 4.8GB, > 4GiB memory64 필수)
    let psb_layer_len = 5_000_000_000u64;
    let psb = build_synthetic_psd_header(&SyntheticPsdSpec {
        version: 2,
        channels: 4,
        width: 40_000,
        height: 30_000,
        depth: 16,
        color_mode: 4,
        color_len: 16,
        res_len: 64,
        layer_len: psb_layer_len,
    });
    let psb_info = parse_psd_header_streaming(&psb).expect("psb v2 ok");
    assert!(psb_info.is_psb);
    assert_eq!(psb_info.color_mode, PsdColorMode::Cmyk);
    assert_eq!(psb_info.layer_and_mask_length, psb_layer_len);
    assert!(psb_info.requires_memory64);
    assert!(psb_info.image_data_offset > WASM32_LIMIT_BYTES);
}

#[test]
fn streaming_psd_parser_rejects_bad_signature_version_and_truncation() {
    assert_eq!(
        parse_psd_header_streaming(b"PNG\r\n"),
        Err(DrawingCoreError::TruncatedInput {
            expected_min: 26,
            actual: 5
        })
    );
    let mut bad_sig = vec![0u8; 40];
    bad_sig[0..4].copy_from_slice(b"XXXX");
    assert_eq!(
        parse_psd_header_streaming(&bad_sig),
        Err(DrawingCoreError::InvalidPsdSignature)
    );
    let mut bad_ver = vec![0u8; 40];
    bad_ver[0..4].copy_from_slice(b"8BPS");
    bad_ver[4..6].copy_from_slice(&3u16.to_be_bytes());
    assert_eq!(
        parse_psd_header_streaming(&bad_ver),
        Err(DrawingCoreError::UnsupportedPsdVersion(3))
    );
}

#[test]
fn virtual_tile_swapper64_enforces_budget_and_roundtrips_above_4gib() {
    // 4 GiB 경계를 넘는 64비트 가상 주소 공간에서 256×256 타일 2개 상한(512 KiB)으로 검증
    let base_addr = WASM32_LIMIT_BYTES + 0x10_0000;
    let budget = TILE_RGBA_BYTES * 2;
    let mut swapper = VirtualTileSwapper64::new(budget, base_addr).expect("swapper init");

    let make_tile = |seed: u8| -> Vec<u8> {
        let mut v = vec![0u8; TILE_RGBA_BYTES as usize];
        let (chunks, _) = v.as_chunks_mut::<4>();
        for (i, px) in chunks.iter_mut().enumerate() {
            px[0] = seed;
            px[1] = (i % 251) as u8;
            px[2] = ((i / 256) % 255) as u8;
            px[3] = 255;
        }
        v
    };

    let k0 = TileKey {
        layer_id: 1,
        tile_x: 0,
        tile_y: 0,
    };
    let k1 = TileKey {
        layer_id: 1,
        tile_x: 1,
        tile_y: 0,
    };
    let k2 = TileKey {
        layer_id: 1,
        tile_x: 2,
        tile_y: 0,
    };

    let t0 = make_tile(17);
    let t1 = make_tile(89);
    let t2 = make_tile(203);

    let a0 = swapper.write_tile(k0, &t0).expect("write k0");
    let a1 = swapper.write_tile(k1, &t1).expect("write k1");
    let a2 = swapper.write_tile(k2, &t2).expect("write k2");

    assert!(a0 >= WASM32_LIMIT_BYTES);
    assert_eq!(a1, a0 + TILE_RGBA_BYTES);
    assert_eq!(a2, a1 + TILE_RGBA_BYTES);

    // 예산 상한 엄수: k0이 LRU로 자동 스왑아웃되어야 한다.
    let stats = swapper.stats();
    assert!(stats.resident_bytes <= stats.budget_bytes);
    assert_eq!(stats.resident_tiles, 2);
    assert_eq!(stats.swapped_out_tiles, 1);
    assert_eq!(stats.swap_outs, 1);
    assert!(matches!(
        swapper.tile_state(k0),
        Some(TileResidencyState::SwappedOut { .. })
    ));

    // k0 재조회 시 무손실 복원 + 스왑인 확인
    let restored = swapper.read_tile(k0).expect("read k0").expect("k0 exists");
    assert_eq!(restored, t0.as_slice());
    assert_eq!(swapper.stats().swap_ins, 1);
    assert!(swapper.stats().resident_bytes <= budget);
}

#[test]
fn virtual_tile_swapper64_respects_pinned_tiles_and_rejects_bad_budget() {
    assert!(VirtualTileSwapper64::new(TILE_RGBA_BYTES - 1, 0).is_err());

    let mut swapper =
        VirtualTileSwapper64::with_tile_bytes(64, 128, 0x2_0000_0000).expect("small swapper");
    let k0 = TileKey {
        layer_id: 0,
        tile_x: 0,
        tile_y: 0,
    };
    let k1 = TileKey {
        layer_id: 0,
        tile_x: 1,
        tile_y: 0,
    };
    let k2 = TileKey {
        layer_id: 0,
        tile_x: 2,
        tile_y: 0,
    };
    let tile = vec![42u8; 64];

    swapper.write_tile(k0, &tile).expect("k0");
    swapper.pin_tile(k0);
    swapper.write_tile(k1, &tile).expect("k1");
    // k0이 핀 고정되어 있으므로 k1이 퇴거되어야 한다.
    swapper.write_tile(k2, &tile).expect("k2");
    assert!(matches!(
        swapper.tile_state(k0),
        Some(TileResidencyState::Resident { .. })
    ));
    assert!(matches!(
        swapper.tile_state(k1),
        Some(TileResidencyState::SwappedOut { .. })
    ));

    // 모든 상주 타일 고정 시 안전 오류 반환
    swapper.pin_tile(k2);
    let k3 = TileKey {
        layer_id: 0,
        tile_x: 3,
        tile_y: 0,
    };
    assert_eq!(
        swapper.write_tile(k3, &tile),
        Err(DrawingCoreError::AllResidentTilesPinned)
    );
}
