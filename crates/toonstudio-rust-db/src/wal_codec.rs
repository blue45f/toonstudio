#![forbid(unsafe_code)]
//! 무손실 Zero-Run + Repeat RLE 압축기 (`ZeroRunLz`, `TSLZ` 컨테이너).

use crate::checksum_crypto::crc32_ieee;
use crate::storage_traits::ToonDbError;

const ZERO_RUN_MAGIC: &[u8; 4] = b"TSLZ";
const MAX_DEFAULT_DECODED_BYTES: usize = 128 * 1024 * 1024;

pub struct ZeroRunLz;

impl ZeroRunLz {
    pub fn compress(input: &[u8]) -> Result<Vec<u8>, ToonDbError> {
        Self::compress_with_crc(input, crc32_ieee(input))
    }

    /// 호출자가 이미 계산한 입력 데이터의 IEEE CRC32를 재사용해 이중 CRC 패스를 제거한다.
    pub fn compress_with_crc(input: &[u8], crc: u32) -> Result<Vec<u8>, ToonDbError> {
        let len_u32 = u32::try_from(input.len()).map_err(|_| {
            ToonDbError::Serialization("압축 입력 크기가 4GiB를 초과했습니다".into())
        })?;
        let mut out = Vec::with_capacity(12 + input.len() / 2);
        out.extend_from_slice(ZERO_RUN_MAGIC);
        out.extend_from_slice(&len_u32.to_le_bytes());

        let mut idx = 0usize;
        while idx < input.len() {
            let cur = input[idx];
            if cur == 0 {
                let run = count_zero_run(&input[idx..]);
                out.push(0x00);
                out.push((run - 1) as u8);
                idx += run;
                continue;
            }
            let same = count_repeat_run(&input[idx..], cur, 129);
            if same >= 3 {
                out.push(0x80 | ((same - 2) as u8));
                out.push(cur);
                idx += same;
                continue;
            }
            let start = idx;
            let lit_end = input.len().min(start + 127);
            while idx < lit_end {
                let b = input[idx];
                if b == 0 {
                    break;
                }
                if idx + 2 < input.len() && input[idx + 1] == b && input[idx + 2] == b {
                    break;
                }
                idx += 1;
            }
            let lit_len = idx - start;
            out.push(lit_len as u8);
            out.extend_from_slice(&input[start..idx]);
        }
        out.extend_from_slice(&crc.to_le_bytes());
        Ok(out)
    }

    pub fn decompress(encoded: &[u8], max_decoded_bytes: usize) -> Result<Vec<u8>, ToonDbError> {
        Self::decompress_with_crc(encoded, max_decoded_bytes, None).map(|(out, _)| out)
    }

    /// TSLZ 트레일러 CRC32를 1회만 계산·검증하고, `expected_crc`가 주어지면 추가 일치 검증 후 `(복원 바이트, CRC32)`를 반환한다.
    pub fn decompress_with_crc(
        encoded: &[u8],
        max_decoded_bytes: usize,
        expected_crc: Option<u32>,
    ) -> Result<(Vec<u8>, u32), ToonDbError> {
        if encoded.len() < 12 || &encoded[0..4] != ZERO_RUN_MAGIC {
            return Err(ToonDbError::Corrupted {
                context: "유효하지 않은 TSLZ 압축 헤더입니다".into(),
            });
        }
        let expected_len =
            u32::from_le_bytes([encoded[4], encoded[5], encoded[6], encoded[7]]) as usize;
        let limit = max_decoded_bytes.min(MAX_DEFAULT_DECODED_BYTES);
        if expected_len > limit {
            return Err(ToonDbError::Serialization(format!(
                "TSLZ 압축 해제 크기 제한 초과: {expected_len} > {limit}"
            )));
        }
        let trailer_crc = u32::from_le_bytes([
            encoded[encoded.len() - 4],
            encoded[encoded.len() - 3],
            encoded[encoded.len() - 2],
            encoded[encoded.len() - 1],
        ]);
        let stream = &encoded[8..encoded.len() - 4];
        let mut out = Vec::with_capacity(expected_len);
        let mut pos = 0usize;
        while pos < stream.len() {
            let tag = stream[pos];
            pos += 1;
            if tag == 0x00 {
                let count = *stream.get(pos).ok_or_else(|| ToonDbError::Corrupted {
                    context: "TSLZ 0-런 길이 바이트가 누락되었습니다".into(),
                })? as usize
                    + 1;
                pos += 1;
                ensure_decoded_room(&out, count, expected_len)?;
                out.resize(out.len() + count, 0);
            } else if tag & 0x80 != 0 {
                let count = ((tag & 0x7F) as usize) + 2;
                let byte = *stream.get(pos).ok_or_else(|| ToonDbError::Corrupted {
                    context: "TSLZ 반복 바이트가 누락되었습니다".into(),
                })?;
                pos += 1;
                ensure_decoded_room(&out, count, expected_len)?;
                out.resize(out.len() + count, byte);
            } else {
                let count = tag as usize;
                let end = pos + count;
                if end > stream.len() {
                    return Err(ToonDbError::Corrupted {
                        context: "TSLZ 리터럴 구간이 잘렸습니다".into(),
                    });
                }
                ensure_decoded_room(&out, count, expected_len)?;
                out.extend_from_slice(&stream[pos..end]);
                pos = end;
            }
        }
        if out.len() != expected_len {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "TSLZ 압축 해제 길이 불일치: {} != {expected_len}",
                    out.len()
                ),
            });
        }
        let actual_crc = crc32_ieee(&out);
        if actual_crc != trailer_crc {
            return Err(ToonDbError::ChecksumMismatch {
                expected: trailer_crc,
                actual: actual_crc,
            });
        }
        if let Some(hdr_crc) = expected_crc {
            if actual_crc != hdr_crc {
                return Err(ToonDbError::ChecksumMismatch {
                    expected: hdr_crc,
                    actual: actual_crc,
                });
            }
        }
        Ok((out, actual_crc))
    }
}

#[inline]
fn first_nonzero_byte(word: u64) -> usize {
    if cfg!(target_endian = "little") {
        (word.trailing_zeros() / 8) as usize
    } else {
        (word.leading_zeros() / 8) as usize
    }
}

#[inline]
fn count_zero_run(slice: &[u8]) -> usize {
    let capped = &slice[..slice.len().min(256)];
    let (chunks, rem) = capped.as_chunks::<8>();
    let mut count = 0usize;
    for &chunk in chunks {
        let word = u64::from_ne_bytes(chunk);
        if word != 0 {
            return count + first_nonzero_byte(word);
        }
        count += 8;
    }
    count + rem.iter().take_while(|&&b| b == 0).count()
}

#[inline]
fn count_repeat_run(slice: &[u8], byte: u8, max_len: usize) -> usize {
    let capped = &slice[..slice.len().min(max_len)];
    let splat = u64::from_ne_bytes([byte; 8]);
    let (chunks, rem) = capped.as_chunks::<8>();
    let mut count = 0usize;
    for &chunk in chunks {
        let diff = u64::from_ne_bytes(chunk) ^ splat;
        if diff != 0 {
            return count + first_nonzero_byte(diff);
        }
        count += 8;
    }
    count + rem.iter().take_while(|&&b| b == byte).count()
}

fn ensure_decoded_room(out: &[u8], add: usize, expected_len: usize) -> Result<(), ToonDbError> {
    if out.len().saturating_add(add) > expected_len {
        return Err(ToonDbError::Corrupted {
            context: "TSLZ 압축 해제 스트림이 선언 길이를 초과했습니다".into(),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sparse_page_compresses_and_roundtrips() {
        let mut sparse = vec![0u8; 4096];
        sparse[0..8].copy_from_slice(b"TSDB_PAG");
        sparse[512..540].fill(0xAB);
        sparse[4000..4096].copy_from_slice(&[7u8; 96]);
        let compressed = ZeroRunLz::compress(&sparse).unwrap();
        assert!(compressed.len() < sparse.len() / 4);
        let decoded = ZeroRunLz::decompress(&compressed, 8192).unwrap();
        assert_eq!(decoded, sparse);
    }

    #[test]
    fn corrupt_or_oversized_payload_fails_closed() {
        let mut encoded = ZeroRunLz::compress(&[1u8, 2, 3, 4]).unwrap();
        assert!(matches!(
            ZeroRunLz::decompress(&encoded, 2),
            Err(ToonDbError::Serialization(_))
        ));
        encoded[8] ^= 0x01;
        assert!(ZeroRunLz::decompress(&encoded, 64).is_err());
    }

    #[test]
    fn single_crc_api_and_chunked_runs_match_boundaries() {
        let mut data = Vec::new();
        for zlen in [1usize, 7, 8, 9, 255, 256, 257, 600] {
            data.extend(std::iter::repeat_n(0u8, zlen));
            data.push(0x42);
        }
        for rlen in [2usize, 3, 7, 8, 9, 128, 129, 130] {
            data.extend(std::iter::repeat_n(0x5A, rlen));
            data.push(0x11);
        }
        for i in 0u8..140 {
            data.push((i % 250).wrapping_add(1));
        }
        let crc = crc32_ieee(&data);
        let c1 = ZeroRunLz::compress(&data).unwrap();
        let c2 = ZeroRunLz::compress_with_crc(&data, crc).unwrap();
        assert_eq!(c1, c2);
        let (decoded, out_crc) = ZeroRunLz::decompress_with_crc(&c2, data.len(), Some(crc)).unwrap();
        assert_eq!(decoded, data);
        assert_eq!(out_crc, crc);
        assert!(matches!(
            ZeroRunLz::decompress_with_crc(&c2, data.len(), Some(crc ^ 1)),
            Err(ToonDbError::ChecksumMismatch { .. })
        ));
    }
}
