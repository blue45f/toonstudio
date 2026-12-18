#![forbid(unsafe_code)]
//! `TSH1` 64-bit HLC 2차 평면 `ZigZag-LEB128` 바이너리 스트로크 와이어 검증 및 무JSON CRDT 병합기.
//!
//! 24바이트 고정 헤더(`b"TSH1"`, version=1, flags, hlc_packed, actor_id, sample_count)와
//! IEEE 802.3 CRC-32 트레일러(4바이트)를 무할당으로 검증해 JSON 역직렬화 없이 `StudioCrdtDocument`에 병합한다.

use crate::{HlcStrokeChunkOp, HlcTimestamp, LayerDomainKind, StudioCrdtDocument};

pub const TSH1_WIRE_MAGIC: [u8; 4] = *b"TSH1";
pub const TSH1_WIRE_VERSION: u16 = 1;
pub const TSH1_HEADER_BYTES: usize = 24;
pub const TSH1_CRC_BYTES: usize = 4;
pub const TSH1_MIN_FRAME_BYTES: usize = TSH1_HEADER_BYTES + TSH1_CRC_BYTES;
pub const TSH1_MAX_SAMPLES: u32 = 131_072;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tsh1WireHeader {
    pub flags: u16,
    pub hlc_packed: u64,
    pub actor_id: u32,
    pub sample_count: u32,
    pub crc32: u32,
}

const fn build_crc32_lut() -> [[u32; 256]; 8] {
    let mut tables = [[0u32; 256]; 8];
    let mut i = 0usize;
    while i < 256 {
        let mut crc = i as u32;
        let mut bit = 0;
        while bit < 8 {
            crc = if (crc & 1) != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
            bit += 1;
        }
        tables[0][i] = crc;
        i += 1;
    }
    let mut t = 1usize;
    while t < 8 {
        let mut j = 0usize;
        while j < 256 {
            let prev = tables[t - 1][j];
            tables[t][j] = (prev >> 8) ^ tables[0][(prev & 0xFF) as usize];
            j += 1;
        }
        t += 1;
    }
    tables
}

const CRC32_SLICE8: [[u32; 256]; 8] = build_crc32_lut();

#[inline]
pub fn crc32_ieee_tsh1(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFF_u32;
    let (chunks, rem) = bytes.as_chunks::<8>();
    for chunk in chunks {
        let w0 = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) ^ crc;
        let w1 = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        crc = CRC32_SLICE8[7][(w0 & 0xFF) as usize]
            ^ CRC32_SLICE8[6][((w0 >> 8) & 0xFF) as usize]
            ^ CRC32_SLICE8[5][((w0 >> 16) & 0xFF) as usize]
            ^ CRC32_SLICE8[4][(w0 >> 24) as usize]
            ^ CRC32_SLICE8[3][(w1 & 0xFF) as usize]
            ^ CRC32_SLICE8[2][((w1 >> 8) & 0xFF) as usize]
            ^ CRC32_SLICE8[1][((w1 >> 16) & 0xFF) as usize]
            ^ CRC32_SLICE8[0][(w1 >> 24) as usize];
    }
    for &b in rem {
        crc = CRC32_SLICE8[0][((crc ^ u32::from(b)) & 0xFF) as usize] ^ (crc >> 8);
    }
    !crc
}

/// `TSH1` 바이너리 프레임을 O(N) 단일 패스로 검증하고 헤더를 추출한다.
pub fn verify_and_parse_tsh1_wire(bytes: &[u8]) -> Result<Tsh1WireHeader, &'static str> {
    if bytes.len() < TSH1_MIN_FRAME_BYTES {
        return Err("TSH1 프레임이 최소 28바이트보다 짧습니다.");
    }
    if bytes[0..4] != TSH1_WIRE_MAGIC {
        return Err("유효하지 않은 TSH1 매직 헤더입니다.");
    }
    let version = u16::from_le_bytes([bytes[4], bytes[5]]);
    if version != TSH1_WIRE_VERSION {
        return Err("지원하지 않는 TSH1 포맷 버전입니다.");
    }
    let flags = u16::from_le_bytes([bytes[6], bytes[7]]);
    let hlc_packed = u64::from_le_bytes([
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15],
    ]);
    let actor_id = u32::from_le_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let sample_count = u32::from_le_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if sample_count > TSH1_MAX_SAMPLES {
        return Err("TSH1 샘플 개수가 상한(131,072)을 초과했습니다.");
    }
    let payload_end = bytes.len() - TSH1_CRC_BYTES;
    let expected_crc = u32::from_le_bytes([
        bytes[payload_end],
        bytes[payload_end + 1],
        bytes[payload_end + 2],
        bytes[payload_end + 3],
    ]);
    let actual_crc = crc32_ieee_tsh1(&bytes[..payload_end]);
    if actual_crc != expected_crc {
        return Err("TSH1 프레임 CRC-32 무결성 검증에 실패했습니다.");
    }
    Ok(Tsh1WireHeader {
        flags,
        hlc_packed,
        actor_id,
        sample_count,
        crc32: actual_crc,
    })
}

/// 헤더와 CRC-32로부터 충돌 없는 결정론적 스트로크 식별자를 파생한다.
pub fn derive_tsh1_stroke_id(header: &Tsh1WireHeader) -> String {
    format!(
        "tsh1-{}-{:016x}-{:08x}",
        header.actor_id, header.hlc_packed, header.crc32
    )
}

/// 테스트·내부 검증용 최소 유효 `TSH1` 바이너리 프레임을 생성한다 (0샘플 또는 임의 바이트 페이로드).
pub fn encode_raw_tsh1_frame(
    hlc_packed: u64,
    actor_id: u32,
    flags: u16,
    sample_count: u32,
    leb128_body: &[u8],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(TSH1_HEADER_BYTES + leb128_body.len() + TSH1_CRC_BYTES);
    out.extend_from_slice(&TSH1_WIRE_MAGIC);
    out.extend_from_slice(&TSH1_WIRE_VERSION.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&hlc_packed.to_le_bytes());
    out.extend_from_slice(&actor_id.to_le_bytes());
    out.extend_from_slice(&sample_count.to_le_bytes());
    out.extend_from_slice(leb128_body);
    let crc = crc32_ieee_tsh1(&out);
    out.extend_from_slice(&crc.to_le_bytes());
    out
}

impl StudioCrdtDocument {
    /// 원격/로컬 `TSH1` 바이너리 스트로크 청크를 무JSON으로 즉시 검증·병합한다 (`D07`/`T26`).
    pub fn ingest_binary_tsh1_stroke(
        &mut self,
        stroke_id: Option<String>,
        material_domain_id: String,
        layer_kind: LayerDomainKind,
        fencing_epoch: u64,
        tsh1_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<(Tsh1WireHeader, HlcStrokeChunkOp), String> {
        let header = verify_and_parse_tsh1_wire(tsh1_bytes).map_err(str::to_string)?;
        let ts = HlcTimestamp {
            packed: header.hlc_packed,
            actor_id: header.actor_id,
        };
        let resolved_id = stroke_id.unwrap_or_else(|| derive_tsh1_stroke_id(&header));
        let op = HlcStrokeChunkOp {
            stroke_id: resolved_id,
            material_domain_id,
            layer_kind,
            fencing_epoch,
            creation_hlc: ts,
            mutation_hlc: ts,
            payload_leb128: Some(tsh1_bytes.to_vec()),
        };
        self.apply_remote_stroke_batch(std::slice::from_ref(&op), wall_ms)?;
        Ok((header, op))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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

        // 역순 및 중복 주입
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
}
