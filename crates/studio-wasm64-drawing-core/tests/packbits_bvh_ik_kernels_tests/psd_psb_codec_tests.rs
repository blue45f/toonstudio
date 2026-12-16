use studio_wasm64_drawing_core::wasm_ffi::{FFI_ERR_BUFFER_LENGTH, FFI_ERR_NULL_OR_ALIAS};
use studio_wasm64_drawing_core::{
    decode_packbits_rle, decode_packbits_rle_into, decode_psd_layer_channel_8bit,
    encode_packbits_rle, encode_packbits_rle_into, packbits_max_encoded_len,
    parse_psd_header_streaming, parse_psd_psb_layers_metadata, wasm_packbits_rle_decode,
    wasm_packbits_rle_encode, write_psd_psb_header_and_channels, DrawingCoreError, PsdColorMode,
    PsdCompression, PsdDocumentWriteSpec, PsdFormatVersion, PsdLayerChannelInput,
    PsdLayerWriteSpec, PSD_CHANNEL_ALPHA, PSD_CHANNEL_BLUE, PSD_CHANNEL_GREEN, PSD_CHANNEL_RED,
};

#[test]
fn packbits_rle_zero_diff_roundtrip_across_patterns() {
    let mut samples: Vec<Vec<u8>> = vec![
        vec![],
        vec![42],
        vec![7, 7],
        vec![7, 7, 7],
        vec![0xAB; 128],
        vec![0xCD; 300],
        (0..=255u8).collect(),
        vec![1, 2, 2, 2, 3, 4, 4, 5, 5, 5, 6, 7, 7, 8],
    ];
    // 128바이트 경계 전후 혼합 패턴 및 결정적 PRNG 스캔라인
    let mut mixed = (0u8..127).collect::<Vec<_>>();
    mixed.extend_from_slice(&[99, 99, 100, 100, 100, 101]);
    samples.push(mixed);

    let mut seed = 0x1234_5678u32;
    for len in [127usize, 128, 129, 256, 513, 1024] {
        let mut row = Vec::with_capacity(len);
        for i in 0..len {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            if (i / 17) % 3 == 0 {
                row.push((i / 17) as u8);
            } else {
                row.push((seed >> 24) as u8);
            }
        }
        samples.push(row);
    }

    for input in samples {
        let encoded = encode_packbits_rle(&input);
        let max_len = packbits_max_encoded_len(input.len()).expect("max len");
        assert!(
            encoded.len() <= max_len,
            "인코딩 길이 {} > 상한 {} (원본 {}B)",
            encoded.len(),
            max_len,
            input.len()
        );
        let decoded = decode_packbits_rle(&encoded, input.len()).expect("roundtrip decode");
        assert_eq!(decoded, input, "PackBits RLE 0-diff 왕복 불일치");
    }

    // 단색 4096바이트 스캔라인 고압축 확인 (32개 128-반복 런 = 64바이트)
    let solid = vec![255u8; 4096];
    let encoded_solid = encode_packbits_rle(&solid);
    assert_eq!(encoded_solid.len(), 64);
    assert_eq!(decode_packbits_rle(&encoded_solid, 4096).unwrap(), solid);
}

#[test]
fn packbits_rle_handles_noop_and_blocks_overrun_and_truncation() {
    // 0x80(-128) no-op 제어 바이트는 페이로드 소비 없이 무시해야 한다.
    let stream = [0x80u8, 0x01, b'A', b'B', 0x80, 0xFE, b'Z', 0x80];
    let decoded = decode_packbits_rle(&stream, 5).expect("noop skip");
    assert_eq!(decoded, b"ABZZZ");

    // 출력 버퍼 오버런 차단 (리터럴 및 반복 런 모두)
    let mut tiny = [0u8; 3];
    assert!(matches!(
        decode_packbits_rle_into(&stream, &mut tiny),
        Err(DrawingCoreError::BufferLengthMismatch { .. })
    ));
    let literal_overrun = [0x04u8, 1, 2, 3, 4, 5];
    assert!(matches!(
        decode_packbits_rle_into(&literal_overrun, &mut tiny),
        Err(DrawingCoreError::BufferLengthMismatch { .. })
    ));

    // 잘린 입력 스트림 차단
    let truncated_lit = [0x05u8, 1, 2];
    assert!(matches!(
        decode_packbits_rle_into(&truncated_lit, &mut [0u8; 16]),
        Err(DrawingCoreError::TruncatedInput { .. })
    ));
    let truncated_run = [0xFEu8]; // 반복 값 누락
    assert!(matches!(
        decode_packbits_rle_into(&truncated_run, &mut [0u8; 16]),
        Err(DrawingCoreError::TruncatedInput { .. })
    ));

    // 인코더 출력 버퍼 부족 차단
    assert!(matches!(
        encode_packbits_rle_into(&[1, 2, 3, 4, 5], &mut [0u8; 2]),
        Err(DrawingCoreError::BufferLengthMismatch { .. })
    ));
}

#[test]
fn psd_v1_and_psb_v2_multilayer_roundtrip_raw_and_rle() {
    let w = 16u32;
    let h = 12u32;
    let bg_r: Vec<u8> = (0..(w * h)).map(|i| (i % 251) as u8).collect();
    let bg_g = vec![200u8; (w * h) as usize];
    let bg_b = vec![40u8; (w * h) as usize];
    let bg_a = vec![255u8; (w * h) as usize];

    // 부분 영역 레이어 (8×6)
    let fg_r: Vec<u8> = (0..48).map(|i| ((i * 11) % 256) as u8).collect();
    let fg_g = vec![90u8; 48];
    let fg_b = vec![180u8; 48];
    let fg_a: Vec<u8> = (0..48)
        .map(|i| if i % 2 == 0 { 255 } else { 128 })
        .collect();

    let bg_channels = [
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_ALPHA,
            data: &bg_a,
        },
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_RED,
            data: &bg_r,
        },
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_GREEN,
            data: &bg_g,
        },
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_BLUE,
            data: &bg_b,
        },
    ];
    let fg_channels = [
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_ALPHA,
            data: &fg_a,
        },
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_RED,
            data: &fg_r,
        },
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_GREEN,
            data: &fg_g,
        },
        PsdLayerChannelInput {
            channel_id: PSD_CHANNEL_BLUE,
            data: &fg_b,
        },
    ];

    let layers = [
        PsdLayerWriteSpec {
            name: "Background",
            top: 0,
            left: 0,
            bottom: h as i32,
            right: w as i32,
            blend_mode: *b"norm",
            opacity: 255,
            clipping: 0,
            visible: true,
            transparency_protected: true,
            channels: &bg_channels,
        },
        PsdLayerWriteSpec {
            name: "배경_선화_레이어",
            top: 2,
            left: 4,
            bottom: 8,
            right: 12,
            blend_mode: *b"mul ",
            opacity: 180,
            clipping: 1,
            visible: false,
            transparency_protected: false,
            channels: &fg_channels,
        },
    ];
    let composite = [
        bg_r.as_slice(),
        bg_g.as_slice(),
        bg_b.as_slice(),
        bg_a.as_slice(),
    ];

    for version in [PsdFormatVersion::PsdV1, PsdFormatVersion::PsbV2] {
        for compression in [PsdCompression::Raw, PsdCompression::RlePackBits] {
            let spec = PsdDocumentWriteSpec {
                version,
                width: w,
                height: h,
                channels: 4,
                depth_bits: 8,
                color_mode: PsdColorMode::Rgb,
                compression,
                layers: &layers,
                composite_channels: &composite,
            };
            let bytes = write_psd_psb_header_and_channels(&spec).expect("write psd/psb");

            // 기존 스트리밍 헤더 파서 호환성 검증
            let hdr = parse_psd_header_streaming(&bytes).expect("parse header");
            assert_eq!(hdr.version, version.as_u16());
            assert_eq!(hdr.is_psb, version.is_psb());
            assert_eq!(hdr.width, w);
            assert_eq!(hdr.height, h);

            // 신규 다중 레이어 메타데이터 파서 + 0-diff 채널 픽셀 복원 검증
            let parsed = parse_psd_psb_layers_metadata(&bytes).expect("parse layers");
            assert_eq!(parsed.layers.len(), 2);
            assert_eq!(parsed.layers[0].name, "Background");
            assert!(parsed.layers[0].visible);
            assert!(parsed.layers[0].transparency_protected);
            assert_eq!(parsed.layers[0].blend_mode, *b"norm");

            assert_eq!(parsed.layers[1].name, "배경_선화_레이어");
            assert!(!parsed.layers[1].visible);
            assert_eq!(parsed.layers[1].clipping, 1);
            assert_eq!(parsed.layers[1].opacity, 180);
            assert_eq!(parsed.layers[1].blend_mode, *b"mul ");
            assert_eq!(parsed.layers[1].width(), 8);
            assert_eq!(parsed.layers[1].height(), 6);

            let dec_bg_r =
                decode_psd_layer_channel_8bit(&bytes, version.is_psb(), &parsed.layers[0], 1)
                    .expect("decode bg R");
            assert_eq!(dec_bg_r, bg_r);
            let dec_fg_a =
                decode_psd_layer_channel_8bit(&bytes, version.is_psb(), &parsed.layers[1], 0)
                    .expect("decode fg A");
            assert_eq!(dec_fg_a, fg_a);
            let dec_fg_r =
                decode_psd_layer_channel_8bit(&bytes, version.is_psb(), &parsed.layers[1], 1)
                    .expect("decode fg R");
            assert_eq!(dec_fg_r, fg_r);
        }
    }
}

#[test]
fn psb_v2_parses_over_4gib_64bit_section_and_channel_offsets_without_alloc() {
    // >4 GiB PSB(v2) 프리픽스(헤더 + 1개 레이어 레코드만 포함, 채널 픽셀 5.5 GiB는 스트림 후속)
    let mut buf = Vec::new();
    buf.extend_from_slice(b"8BPS");
    buf.extend_from_slice(&2u16.to_be_bytes()); // PSB v2
    buf.extend_from_slice(&[0u8; 6]);
    buf.extend_from_slice(&4u16.to_be_bytes()); // 4 channels
    buf.extend_from_slice(&40_000u32.to_be_bytes()); // height
    buf.extend_from_slice(&50_000u32.to_be_bytes()); // width
    buf.extend_from_slice(&8u16.to_be_bytes());
    buf.extend_from_slice(&3u16.to_be_bytes()); // RGB
    buf.extend_from_slice(&0u32.to_be_bytes()); // Color mode len
    buf.extend_from_slice(&0u32.to_be_bytes()); // Image resources len

    let lm_len: u64 = 6_000_000_000; // > 4 GiB!
    let li_len: u64 = 5_999_999_900;
    let ch0_len: u64 = 5_000_000_000; // > 4 GiB!
    let ch1_len: u64 = 500_000_000;

    buf.extend_from_slice(&lm_len.to_be_bytes());
    buf.extend_from_slice(&li_len.to_be_bytes());
    buf.extend_from_slice(&(-1i16).to_be_bytes()); // 1 layer + merged alpha flag

    // Layer Record
    buf.extend_from_slice(&0i32.to_be_bytes());
    buf.extend_from_slice(&0i32.to_be_bytes());
    buf.extend_from_slice(&40_000i32.to_be_bytes());
    buf.extend_from_slice(&50_000i32.to_be_bytes());
    buf.extend_from_slice(&2u16.to_be_bytes()); // 2 channels
    buf.extend_from_slice(&0i16.to_be_bytes());
    buf.extend_from_slice(&ch0_len.to_be_bytes());
    buf.extend_from_slice(&1i16.to_be_bytes());
    buf.extend_from_slice(&ch1_len.to_be_bytes());
    buf.extend_from_slice(b"8BIMnorm");
    buf.extend_from_slice(&[255, 0, 0, 0]);
    // Extra data: mask(4) + blend(4) + pascal("Mega" -> [4,'M','e','g','a',0,0,0] = 8) = 16 bytes
    buf.extend_from_slice(&16u32.to_be_bytes());
    buf.extend_from_slice(&0u32.to_be_bytes());
    buf.extend_from_slice(&0u32.to_be_bytes());
    buf.extend_from_slice(&[4, b'M', b'e', b'g', b'a', 0, 0, 0]);

    let parsed = parse_psd_psb_layers_metadata(&buf).expect("parse >4GiB PSB prefix");
    assert!(parsed.header.is_psb);
    assert!(parsed.header.requires_memory64);
    assert!(parsed.has_merged_alpha);
    assert_eq!(parsed.header.layer_and_mask_length, lm_len);
    assert_eq!(parsed.layer_info_length, li_len);
    assert_eq!(parsed.layers.len(), 1);
    assert_eq!(parsed.layers[0].name, "Mega");
    assert_eq!(parsed.layers[0].channels[0].data_length, ch0_len);
    assert_eq!(parsed.layers[0].channels[1].data_length, ch1_len);
    assert_eq!(
        parsed.layers[0].channels[1].data_offset,
        parsed.layers[0].channels[0].data_offset + ch0_len
    );
    assert_eq!(parsed.layers[0].channels[0].compression, None);
}

#[test]
fn psd_psb_rejects_malformed_inputs() {
    let bad_dim_spec = PsdDocumentWriteSpec {
        version: PsdFormatVersion::PsdV1,
        width: 30_001, // PSD v1 상한 초과
        height: 16,
        channels: 3,
        depth_bits: 8,
        color_mode: PsdColorMode::Rgb,
        compression: PsdCompression::Raw,
        layers: &[],
        composite_channels: &[],
    };
    assert!(matches!(
        write_psd_psb_header_and_channels(&bad_dim_spec),
        Err(DrawingCoreError::InvalidDimensions { .. })
    ));

    let bad_layer_bounds = PsdLayerWriteSpec {
        name: "Bad",
        top: 20,
        left: 0,
        bottom: 10, // bottom < top
        right: 10,
        blend_mode: *b"norm",
        opacity: 255,
        clipping: 0,
        visible: true,
        transparency_protected: false,
        channels: &[PsdLayerChannelInput {
            channel_id: 0,
            data: &[],
        }],
    };
    let bad_layer_spec = PsdDocumentWriteSpec {
        version: PsdFormatVersion::PsbV2,
        width: 32,
        height: 32,
        channels: 3,
        depth_bits: 8,
        color_mode: PsdColorMode::Rgb,
        compression: PsdCompression::Raw,
        layers: &[bad_layer_bounds],
        composite_channels: &[],
    };
    assert!(matches!(
        write_psd_psb_header_and_channels(&bad_layer_spec),
        Err(DrawingCoreError::InvalidParameter {
            name: "layer_bounds"
        })
    ));
    assert!(matches!(
        parse_psd_psb_layers_metadata(b"NOT_PSD_DATA_00000000000000000000"),
        Err(DrawingCoreError::InvalidPsdSignature)
    ));
}

#[test]
fn packbits_ffi_sizing_roundtrip_and_error_guards() {
    let mut src = Vec::with_capacity(512);
    src.extend_from_slice(&[0x77; 140]);
    for i in 0..200u8 {
        src.push(i);
    }
    src.extend_from_slice(&[0xEE; 172]);

    // 2-pass 크기 질의 (dst == null, cap == 0)
    let max_cap = unsafe {
        wasm_packbits_rle_encode(src.as_ptr(), src.len() as u32, std::ptr::null_mut(), 0)
    };
    assert!(max_cap >= src.len() as i32);

    let mut enc = vec![0u8; max_cap as usize];
    let enc_len = unsafe {
        wasm_packbits_rle_encode(
            src.as_ptr(),
            src.len() as u32,
            enc.as_mut_ptr(),
            enc.len() as u32,
        )
    };
    assert!(enc_len > 0 && (enc_len as usize) < src.len());

    let mut dec = vec![0u8; src.len()];
    let dec_len = unsafe {
        wasm_packbits_rle_decode(
            enc.as_ptr(),
            enc_len as u32,
            dec.as_mut_ptr(),
            dec.len() as u32,
        )
    };
    assert_eq!(dec_len as usize, src.len());
    assert_eq!(dec, src);

    // 버퍼 오버런 차단
    let mut small = [0u8; 4];
    let overrun = unsafe {
        wasm_packbits_rle_decode(
            enc.as_ptr(),
            enc_len as u32,
            small.as_mut_ptr(),
            small.len() as u32,
        )
    };
    assert_eq!(overrun, FFI_ERR_BUFFER_LENGTH);

    // null / 중첩 포인터 차단
    let mut overlap = vec![1u8; 32];
    assert_eq!(
        unsafe { wasm_packbits_rle_encode(overlap.as_ptr(), 16, overlap.as_mut_ptr().add(4), 24) },
        FFI_ERR_NULL_OR_ALIAS
    );
    assert_eq!(
        unsafe { wasm_packbits_rle_decode(std::ptr::null(), 8, small.as_mut_ptr(), 4) },
        FFI_ERR_NULL_OR_ALIAS
    );
}

#[test]
fn psd_v1_and_psb_v2_empty_layers_and_16bit_roundtrip() {
    let plane16 = vec![0x12u8; 8 * 4 * 2];
    let comp = [plane16.as_slice(), plane16.as_slice(), plane16.as_slice()];
    for version in [PsdFormatVersion::PsdV1, PsdFormatVersion::PsbV2] {
        let spec = PsdDocumentWriteSpec {
            version,
            width: 8,
            height: 4,
            channels: 3,
            depth_bits: 16,
            color_mode: PsdColorMode::Rgb,
            compression: PsdCompression::RlePackBits,
            layers: &[],
            composite_channels: &comp,
        };
        let bytes = write_psd_psb_header_and_channels(&spec).expect("write flat 16-bit");
        let parsed = parse_psd_psb_layers_metadata(&bytes).expect("parse flat 16-bit");
        assert_eq!(parsed.header.depth_bits, 16);
        assert!(parsed.layers.is_empty());
    }
}
