#![forbid(unsafe_code)]
//! 무손실 Zero-Run + Repeat RLE 압축기 (`ZeroRunLz`, `TSLZ` 컨테이너).

use crate::checksum_crypto::crc32_ieee;
use crate::storage_traits::ToonDbError;

const ZERO_RUN_MAGIC: &[u8; 4] = b"TSLZ";
const MAX_DEFAULT_DECODED_BYTES: usize = 128 * 1024 * 1024;

pub struct ZeroRunLz;

impl ZeroRunLz {
    pub fn compress(input: &[u8]) -> Result<Vec<u8>, ToonDbError> {
        let len_u32 = u32::try_from(input.len()).map_err(|_| {
            ToonDbError::Serialization("압축 입력 크기가 4GiB를 초과했습니다".into())
        })?;
        let mut out = Vec::with_capacity(12 + input.len() / 2);
        out.extend_from_slice(ZERO_RUN_MAGIC);
        out.extend_from_slice(&len_u32.to_le_bytes());

        let mut idx = 0usize;
        while idx < input.len() {
            if input[idx] == 0 {
                let run = input[idx..]
                    .iter()
                    .take(256)
                    .take_while(|&&b| b == 0)
                    .count();
                out.push(0x00);
                out.push((run - 1) as u8);
                idx += run;
                continue;
            }
            let same = input[idx..]
                .iter()
                .take(129)
                .take_while(|&&b| b == input[idx])
                .count();
            if same >= 3 {
                out.push(0x80 | ((same - 2) as u8));
                out.push(input[idx]);
                idx += same;
                continue;
            }
            let start = idx;
            while idx < input.len() && idx - start < 127 {
                if input[idx] == 0 {
                    break;
                }
                let run_ahead = input[idx..]
                    .iter()
                    .take(3)
                    .take_while(|&&b| b == input[idx])
                    .count();
                if run_ahead >= 3 {
                    break;
                }
                idx += 1;
            }
            let lit_len = idx - start;
            out.push(lit_len as u8);
            out.extend_from_slice(&input[start..idx]);
        }
        let crc = crc32_ieee(input);
        out.extend_from_slice(&crc.to_le_bytes());
        Ok(out)
    }

    pub fn decompress(encoded: &[u8], max_decoded_bytes: usize) -> Result<Vec<u8>, ToonDbError> {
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
        let expected_crc = u32::from_le_bytes([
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
        if actual_crc != expected_crc {
            return Err(ToonDbError::ChecksumMismatch {
                expected: expected_crc,
                actual: actual_crc,
            });
        }
        Ok(out)
    }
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
}
