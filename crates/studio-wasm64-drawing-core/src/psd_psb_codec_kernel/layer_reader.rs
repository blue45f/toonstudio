use super::*;
fn try_extract_luni_name(extra_tail: &[u8], is_psb: bool) -> Option<String> {
    let mut pos = 0usize;
    while pos + 12 <= extra_tail.len() {
        let sig = &extra_tail[pos..pos + 4];
        if sig != b"8BIM" && sig != b"8B64" {
            break;
        }
        let key = &extra_tail[pos + 4..pos + 8];
        let is_64_key = is_psb
            && matches!(
                key,
                b"LMsk"
                    | b"Lr16"
                    | b"Lr32"
                    | b"Layr"
                    | b"Mt16"
                    | b"Mt32"
                    | b"Mtrn"
                    | b"Alph"
                    | b"FMsk"
                    | b"lnk2"
                    | b"FEid"
                    | b"FXid"
                    | b"PxSD"
            );
        let (data_len, len_size) = if is_64_key {
            if pos + 16 > extra_tail.len() {
                break;
            }
            let len = u64::from_be_bytes(extra_tail[pos + 8..pos + 16].try_into().ok()?);
            (usize::try_from(len).ok()?, 8usize)
        } else {
            let len = u32::from_be_bytes(extra_tail[pos + 8..pos + 12].try_into().ok()?);
            (len as usize, 4usize)
        };
        let data_start = pos + 8 + len_size;
        let data_end = data_start.checked_add(data_len)?;
        if data_end > extra_tail.len() {
            break;
        }
        if key == b"luni" && data_len >= 4 {
            let char_count =
                u32::from_be_bytes(extra_tail[data_start..data_start + 4].try_into().ok()?)
                    as usize;
            let utf16_bytes_end = data_start
                .checked_add(4)?
                .checked_add(char_count.checked_mul(2)?)?;
            if utf16_bytes_end <= data_end {
                let mut units = Vec::with_capacity(char_count);
                for &chunk in extra_tail[data_start + 4..utf16_bytes_end]
                    .as_chunks::<2>()
                    .0
                {
                    units.push(u16::from_be_bytes(chunk));
                }
                return Some(String::from_utf16_lossy(&units));
            }
        }
        // 추가 블록은 2바이트(일부 4바이트) 정렬될 수 있으므로 짝수 정렬 보정
        let padded = if data_len & 1 == 1 {
            data_len + 1
        } else {
            data_len
        };
        pos = data_start.checked_add(padded)?;
    }
    None
}

/// PSD(v1) 및 대용량 PSB(v2) 바이너리에서 헤더와 다중 레이어 메타데이터·64비트 채널 오프셋을 스트리밍 파싱한다.
///
/// >4 GiB PSB의 선두 헤더+레이어 레코드 프리픽스만 전달되어도 64비트 오프셋 산술로 메타데이터를 안전 추출한다.
pub fn parse_psd_psb_layers_metadata(
    bytes: &[u8],
) -> Result<PsdDocumentLayersMetadata, DrawingCoreError> {
    let header = parse_psd_header_streaming(bytes)?;
    let is_psb = header.is_psb;
    let lm_len_field = if is_psb { 8u64 } else { 4u64 };
    let layer_info_offset = header
        .layer_and_mask_offset
        .checked_add(lm_len_field)
        .ok_or(DrawingCoreError::InvalidParameter {
            name: "layer_info_offset",
        })?;

    if header.layer_and_mask_length == 0 {
        return Ok(PsdDocumentLayersMetadata {
            header,
            has_merged_alpha: false,
            layer_info_offset,
            layer_info_length: 0,
            layers: Vec::new(),
        });
    }

    let li_off =
        usize::try_from(layer_info_offset).map_err(|_| DrawingCoreError::TruncatedInput {
            expected_min: usize::MAX,
            actual: bytes.len(),
        })?;
    let (layer_info_length, li_len_size) = read_section_len(bytes, li_off, is_psb)?;
    if layer_info_length == 0 {
        return Ok(PsdDocumentLayersMetadata {
            header,
            has_merged_alpha: false,
            layer_info_offset,
            layer_info_length: 0,
            layers: Vec::new(),
        });
    }

    let mut cursor = li_off + li_len_size;
    let raw_count = read_be_i16(bytes, cursor)?;
    cursor += 2;
    let has_merged_alpha = raw_count < 0;
    let layer_count = usize::from(raw_count.unsigned_abs());
    if layer_count > MAX_PSD_LAYERS_PER_DOC {
        return Err(DrawingCoreError::InvalidParameter {
            name: "layer_count",
        });
    }

    let mut layers = Vec::with_capacity(layer_count);
    for _ in 0..layer_count {
        let top = read_be_i32(bytes, cursor)?;
        let left = read_be_i32(bytes, cursor + 4)?;
        let bottom = read_be_i32(bytes, cursor + 8)?;
        let right = read_be_i32(bytes, cursor + 12)?;
        if bottom < top || right < left {
            return Err(DrawingCoreError::InvalidParameter {
                name: "layer_bounds",
            });
        }
        let ch_count = usize::from(read_be_u16(bytes, cursor + 16)?);
        cursor += 18;
        if ch_count > MAX_CHANNELS_PER_LAYER {
            return Err(DrawingCoreError::InvalidParameter {
                name: "layer_channels",
            });
        }

        let mut channels = Vec::with_capacity(ch_count);
        for _ in 0..ch_count {
            let channel_id = read_be_i16(bytes, cursor)?;
            cursor += 2;
            let (data_length, sz) = read_section_len(bytes, cursor, is_psb)?;
            cursor += sz;
            channels.push(PsdChannelMetadata {
                channel_id,
                data_length,
                data_offset: 0,
                compression: None,
            });
        }

        let sig = bytes
            .get(cursor..cursor + 4)
            .ok_or(DrawingCoreError::TruncatedInput {
                expected_min: cursor + 4,
                actual: bytes.len(),
            })?;
        if sig != b"8BIM" {
            return Err(DrawingCoreError::InvalidParameter {
                name: "blend_signature",
            });
        }
        let bm = bytes
            .get(cursor + 4..cursor + 8)
            .ok_or(DrawingCoreError::TruncatedInput {
                expected_min: cursor + 8,
                actual: bytes.len(),
            })?;
        let blend_mode = [bm[0], bm[1], bm[2], bm[3]];
        let meta_tail =
            bytes
                .get(cursor + 8..cursor + 12)
                .ok_or(DrawingCoreError::TruncatedInput {
                    expected_min: cursor + 12,
                    actual: bytes.len(),
                })?;
        let opacity = meta_tail[0];
        let clipping = meta_tail[1];
        let flags = meta_tail[2];
        cursor += 12;

        let extra_len = read_be_u32(bytes, cursor)? as usize;
        cursor += 4;
        let extra_end = cursor
            .checked_add(extra_len)
            .ok_or(DrawingCoreError::TruncatedInput {
                expected_min: usize::MAX,
                actual: bytes.len(),
            })?;
        if extra_end > bytes.len() {
            return Err(DrawingCoreError::TruncatedInput {
                expected_min: extra_end,
                actual: bytes.len(),
            });
        }

        // Extra Data: Layer mask + Layer blending ranges + Pascal name + optional Additional Info
        let mask_len = read_be_u32(bytes, cursor)? as usize;
        let mut extra_cur = cursor
            .checked_add(4)
            .and_then(|v| v.checked_add(mask_len))
            .ok_or(DrawingCoreError::InvalidParameter { name: "mask_len" })?;
        if extra_cur + 4 > extra_end {
            return Err(DrawingCoreError::TruncatedInput {
                expected_min: extra_cur + 4,
                actual: extra_end,
            });
        }
        let blend_ranges_len = read_be_u32(bytes, extra_cur)? as usize;
        extra_cur = extra_cur
            .checked_add(4)
            .and_then(|v| v.checked_add(blend_ranges_len))
            .ok_or(DrawingCoreError::InvalidParameter {
                name: "blend_ranges_len",
            })?;
        if extra_cur >= extra_end {
            return Err(DrawingCoreError::TruncatedInput {
                expected_min: extra_cur + 1,
                actual: extra_end,
            });
        }

        let name_len = usize::from(bytes[extra_cur]);
        let name_end =
            extra_cur
                .checked_add(1 + name_len)
                .ok_or(DrawingCoreError::TruncatedInput {
                    expected_min: usize::MAX,
                    actual: extra_end,
                })?;
        if name_end > extra_end {
            return Err(DrawingCoreError::TruncatedInput {
                expected_min: name_end,
                actual: extra_end,
            });
        }
        let pascal_name = String::from_utf8_lossy(&bytes[extra_cur + 1..name_end]).into_owned();
        let padded_pascal_len = (1 + name_len + 3) & !3;
        let tail_start = (extra_cur + padded_pascal_len).min(extra_end);
        let name =
            try_extract_luni_name(&bytes[tail_start..extra_end], is_psb).unwrap_or(pascal_name);

        cursor = extra_end;
        layers.push(PsdLayerMetadata {
            name,
            top,
            left,
            bottom,
            right,
            blend_mode,
            opacity,
            clipping,
            flags,
            visible: (flags & 0x02) == 0,
            transparency_protected: (flags & 0x01) != 0,
            channels,
        });
    }

    // 모든 레이어 레코드 바로 뒤에서 시작하는 64비트 채널 데이터 오프셋 계산
    let mut channel_offset_u64 = cursor as u64;
    let total_bytes_u64 = bytes.len() as u64;
    for layer in &mut layers {
        for ch in &mut layer.channels {
            ch.data_offset = channel_offset_u64;
            if ch.data_length >= 2 && channel_offset_u64.saturating_add(2) <= total_bytes_u64 {
                if let Ok(off) = usize::try_from(channel_offset_u64) {
                    ch.compression = read_be_u16(bytes, off).ok();
                }
            }
            channel_offset_u64 = channel_offset_u64.checked_add(ch.data_length).ok_or(
                DrawingCoreError::InvalidParameter {
                    name: "channel_data_offset",
                },
            )?;
        }
    }

    Ok(PsdDocumentLayersMetadata {
        header,
        has_merged_alpha,
        layer_info_offset,
        layer_info_length,
        layers,
    })
}

/// 파싱된 레이어의 단일 8비트 채널(Raw 또는 PackBits RLE) 픽셀 데이터를 무손실 복원한다.
pub fn decode_psd_layer_channel_8bit(
    bytes: &[u8],
    is_psb: bool,
    layer: &PsdLayerMetadata,
    channel_index: usize,
) -> Result<Vec<u8>, DrawingCoreError> {
    let ch = layer
        .channels
        .get(channel_index)
        .ok_or(DrawingCoreError::InvalidParameter {
            name: "channel_index",
        })?;
    let w = layer.width() as usize;
    let h = layer.height() as usize;
    let expected = w
        .checked_mul(h)
        .ok_or(DrawingCoreError::InvalidDimensions {
            width: layer.width(),
            height: layer.height(),
        })?;

    let start = usize::try_from(ch.data_offset).map_err(|_| DrawingCoreError::TruncatedInput {
        expected_min: usize::MAX,
        actual: bytes.len(),
    })?;
    let len = usize::try_from(ch.data_length).map_err(|_| DrawingCoreError::TruncatedInput {
        expected_min: usize::MAX,
        actual: bytes.len(),
    })?;
    let end = start
        .checked_add(len)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: usize::MAX,
            actual: bytes.len(),
        })?;
    if end > bytes.len() || len < 2 {
        return Err(DrawingCoreError::TruncatedInput {
            expected_min: end.max(start + 2),
            actual: bytes.len(),
        });
    }

    let compression = read_be_u16(bytes, start)?;
    let payload = &bytes[start + 2..end];
    match compression {
        0 => {
            if payload.len() < expected {
                return Err(DrawingCoreError::TruncatedInput {
                    expected_min: expected,
                    actual: payload.len(),
                });
            }
            Ok(payload[..expected].to_vec())
        }
        1 => {
            let count_entry_bytes = if is_psb { 4usize } else { 2usize };
            let table_bytes =
                h.checked_mul(count_entry_bytes)
                    .ok_or(DrawingCoreError::InvalidDimensions {
                        width: layer.width(),
                        height: layer.height(),
                    })?;
            if payload.len() < table_bytes {
                return Err(DrawingCoreError::TruncatedInput {
                    expected_min: table_bytes,
                    actual: payload.len(),
                });
            }
            let mut out = vec![0u8; expected];
            let mut rle_pos = table_bytes;
            for row in 0..h {
                let row_rle_len = if is_psb {
                    read_be_u32(payload, row * 4)? as usize
                } else {
                    usize::from(read_be_u16(payload, row * 2)?)
                };
                let rle_end =
                    rle_pos
                        .checked_add(row_rle_len)
                        .ok_or(DrawingCoreError::TruncatedInput {
                            expected_min: usize::MAX,
                            actual: payload.len(),
                        })?;
                if rle_end > payload.len() {
                    return Err(DrawingCoreError::TruncatedInput {
                        expected_min: rle_end,
                        actual: payload.len(),
                    });
                }
                let decoded = decode_packbits_rle_into(
                    &payload[rle_pos..rle_end],
                    &mut out[row * w..(row + 1) * w],
                )?;
                if decoded != w {
                    return Err(DrawingCoreError::TruncatedInput {
                        expected_min: w,
                        actual: decoded,
                    });
                }
                rle_pos = rle_end;
            }
            Ok(out)
        }
        _ => Err(DrawingCoreError::InvalidParameter {
            name: "compression",
        }),
    }
}
