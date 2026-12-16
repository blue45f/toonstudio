use super::*;
// ---------------------------------------------------------------------------
// 1. PackBits RLE 스트리밍 인코더 & 디코더 (버퍼 오버런 차단)
// ---------------------------------------------------------------------------

/// `input_len`바이트를 PackBits RLE로 인코딩할 때 필요한 최악의 출력 버퍼 길이를 계산한다.
pub fn packbits_max_encoded_len(input_len: usize) -> Result<usize, DrawingCoreError> {
    if input_len == 0 {
        return Ok(0);
    }
    let header_overhead = input_len.div_ceil(MAX_PACKBITS_RUN);
    input_len
        .checked_add(header_overhead)
        .ok_or(DrawingCoreError::InvalidParameter { name: "input_len" })
}

#[inline]
fn count_identical_run(input: &[u8], start: usize) -> usize {
    let first = input[start];
    let limit = (input.len() - start).min(MAX_PACKBITS_RUN);
    let mut len = 1usize;
    while len < limit && input[start + len] == first {
        len += 1;
    }
    len
}

/// 입력 바이트 슬라이스를 Apple/Adobe PackBits RLE 규격으로 `out` 버퍼에 직접 인코딩한다.
///
/// 출력 버퍼가 부족하면 부분 쓰기 중 패닉 없이 `DrawingCoreError::BufferLengthMismatch`를 반환한다.
pub fn encode_packbits_rle_into(input: &[u8], out: &mut [u8]) -> Result<usize, DrawingCoreError> {
    let n = input.len();
    if n == 0 {
        return Ok(0);
    }
    let mut i = 0usize;
    let mut out_pos = 0usize;

    while i < n {
        let run = count_identical_run(input, i);
        // 3바이트 이상 반복은 항상 압축 이득이 있고, 2바이트 반복은 뒤에 또 반복이 오거나 입력 끝일 때만 분리한다.
        let emit_repeat =
            run >= 3 || (run == 2 && (i + 2 == n || count_identical_run(input, i + 2) >= 3));

        if emit_repeat {
            let need = out_pos
                .checked_add(2)
                .ok_or(DrawingCoreError::BufferLengthMismatch {
                    expected: usize::MAX,
                    actual: out.len(),
                })?;
            if need > out.len() {
                return Err(DrawingCoreError::BufferLengthMismatch {
                    expected: need,
                    actual: out.len(),
                });
            }
            let header = (1i16 - run as i16) as i8 as u8;
            out[out_pos] = header;
            out[out_pos + 1] = input[i];
            out_pos = need;
            i += run;
            continue;
        }

        // 리터럴 구간 수집(최대 128바이트, 3바이트 이상 반복이 나오면 즉시 중단)
        let lit_start = i;
        let mut lit_len = 0usize;
        while i < n && lit_len < MAX_PACKBITS_RUN {
            let next_run = count_identical_run(input, i);
            if next_run >= 3 {
                break;
            }
            // 리터럴에 남은 여유가 1바이트인데 2바이트 반복이 나오면 그대로 1바이트만 담거나 분리
            let step = if next_run == 2 && lit_len + 2 <= MAX_PACKBITS_RUN {
                2
            } else {
                1
            };
            i += step;
            lit_len += step;
        }

        let need =
            out_pos
                .checked_add(1 + lit_len)
                .ok_or(DrawingCoreError::BufferLengthMismatch {
                    expected: usize::MAX,
                    actual: out.len(),
                })?;
        if need > out.len() {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: need,
                actual: out.len(),
            });
        }
        out[out_pos] = (lit_len - 1) as u8;
        out[out_pos + 1..need].copy_from_slice(&input[lit_start..lit_start + lit_len]);
        out_pos = need;
    }

    Ok(out_pos)
}

/// 입력 바이트 슬라이스를 PackBits RLE로 무손실 인코딩해 새 `Vec<u8>`로 반환한다.
#[must_use]
pub fn encode_packbits_rle(input: &[u8]) -> Vec<u8> {
    if input.is_empty() {
        return Vec::new();
    }
    let cap = packbits_max_encoded_len(input.len()).unwrap_or(input.len());
    let mut out = vec![0u8; cap];
    let written = encode_packbits_rle_into(input, &mut out).unwrap_or(0);
    out.truncate(written);
    out
}

/// PackBits RLE 스트림을 `out` 버퍼로 디코딩한다(버퍼 오버런 및 잘린 입력 안전 차단).
///
/// 정상 디코딩 시 실제 출력된 바이트 수를 반환한다.
pub fn decode_packbits_rle_into(encoded: &[u8], out: &mut [u8]) -> Result<usize, DrawingCoreError> {
    let mut src = 0usize;
    let mut dst = 0usize;

    while src < encoded.len() {
        let header = encoded[src] as i8;
        src += 1;

        if header == -128 {
            // Adobe/Apple PackBits 규격: -128(0x80)은 no-op
            continue;
        }

        if header >= 0 {
            let count = (header as usize) + 1;
            let src_end = src
                .checked_add(count)
                .ok_or(DrawingCoreError::TruncatedInput {
                    expected_min: usize::MAX,
                    actual: encoded.len(),
                })?;
            if src_end > encoded.len() {
                return Err(DrawingCoreError::TruncatedInput {
                    expected_min: src_end,
                    actual: encoded.len(),
                });
            }
            let dst_end = dst
                .checked_add(count)
                .ok_or(DrawingCoreError::BufferLengthMismatch {
                    expected: usize::MAX,
                    actual: out.len(),
                })?;
            if dst_end > out.len() {
                return Err(DrawingCoreError::BufferLengthMismatch {
                    expected: dst_end,
                    actual: out.len(),
                });
            }
            out[dst..dst_end].copy_from_slice(&encoded[src..src_end]);
            src = src_end;
            dst = dst_end;
        } else {
            let count = (-(i16::from(header)) as usize) + 1;
            if src >= encoded.len() {
                return Err(DrawingCoreError::TruncatedInput {
                    expected_min: src + 1,
                    actual: encoded.len(),
                });
            }
            let val = encoded[src];
            src += 1;
            let dst_end = dst
                .checked_add(count)
                .ok_or(DrawingCoreError::BufferLengthMismatch {
                    expected: usize::MAX,
                    actual: out.len(),
                })?;
            if dst_end > out.len() {
                return Err(DrawingCoreError::BufferLengthMismatch {
                    expected: dst_end,
                    actual: out.len(),
                });
            }
            out[dst..dst_end].fill(val);
            dst = dst_end;
        }
    }

    Ok(dst)
}

/// PackBits RLE 스트림을 `expected_len`바이트 출력으로 정확히 디코딩한다.
pub fn decode_packbits_rle(
    encoded: &[u8],
    expected_len: usize,
) -> Result<Vec<u8>, DrawingCoreError> {
    let mut out = vec![0u8; expected_len];
    let decoded = decode_packbits_rle_into(encoded, &mut out)?;
    if decoded != expected_len {
        return Err(DrawingCoreError::TruncatedInput {
            expected_min: expected_len,
            actual: decoded,
        });
    }
    Ok(out)
}
