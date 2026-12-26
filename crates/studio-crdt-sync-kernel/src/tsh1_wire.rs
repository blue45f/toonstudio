#![forbid(unsafe_code)]
//! `TSH1` 64-bit HLC 2차 평면 `ZigZag-LEB128` 단일 스트로크 프레임 및
//! `TSHB` 멀티 스트로크 배치 컨테이너 와이어 검증·무JSON CRDT 병합기.
//!
//! - `TSH1`: 24바이트 고정 헤더(`b"TSH1"`, version=1, flags, hlc_packed, actor_id, sample_count) +
//!   2차 차분 `ZigZag-LEB128` 본문 + IEEE 802.3 CRC-32 트레일러(4바이트).
//! - `TSHB`: 12바이트 배치 헤더(`b"TSHB"`, version=1, flags, frame_count) + N개의 엔트리
//!   (`fencing_epoch: u64`, `domain_len: u16`, `stroke_id_len: u16`, `tsh1_len: u32`, `domain`, `stroke_id`, `tsh1`) +
//!   외곽 IEEE 802.3 CRC-32 트레일러(4바이트). 고속 해칭(200ms 내 다중 획) 네트워크 왕복 및 WAL fsync를 1회로 압축한다.

use crate::{HlcStrokeChunkOp, HlcTimestamp, LayerDomainKind, StudioCrdtDocument};
pub use crate::zigzag_leb128::{
    decode_zigzag_leb128_i64, encode_tsh1_samples_wire, encode_zigzag_leb128_i64,
    verify_and_decode_tsh1_samples_wire, zigzag_decode_u64, zigzag_encode_i64, Tsh1StrokeSample,
};

pub const TSH1_WIRE_MAGIC: [u8; 4] = *b"TSH1";
pub const TSH1_WIRE_VERSION: u16 = 1;
pub const TSH1_HEADER_BYTES: usize = 24;
pub const TSH1_CRC_BYTES: usize = 4;
pub const TSH1_MIN_FRAME_BYTES: usize = TSH1_HEADER_BYTES + TSH1_CRC_BYTES;
pub const TSH1_MAX_SAMPLES: u32 = 131_072;

pub const TSHB_WIRE_MAGIC: [u8; 4] = *b"TSHB";
pub const TSHB_WIRE_VERSION: u16 = 1;
pub const TSHB_HEADER_BYTES: usize = 12;
pub const TSHB_ENTRY_HEADER_BYTES: usize = 16;
pub const TSHB_MIN_FRAME_BYTES: usize = TSHB_HEADER_BYTES + TSH1_CRC_BYTES;
pub const TSHB_MAX_BATCH_FRAMES: u32 = 4_096;

pub const TSHT_WIRE_MAGIC: [u8; 4] = *b"TSHT";
pub const TSHT_WIRE_VERSION: u16 = 1;
pub const TSHT_HEADER_BYTES: usize = 32;
pub const TSHT_MIN_FRAME_BYTES: usize = TSHT_HEADER_BYTES + TSH1_CRC_BYTES;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tsh1WireHeader {
    pub flags: u16,
    pub hlc_packed: u64,
    pub actor_id: u32,
    pub sample_count: u32,
    pub crc32: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct TshbBatchEntryInput<'a> {
    pub material_domain_id: &'a str,
    pub stroke_id: &'a str,
    pub fencing_epoch: u64,
    pub tsh1_bytes: &'a [u8],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TshbBatchEntryRef<'a> {
    pub material_domain_id: &'a str,
    pub stroke_id: &'a str,
    pub fencing_epoch: u64,
    pub header: Tsh1WireHeader,
    pub tsh1_bytes: &'a [u8],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TshtTombstoneRef<'a> {
    pub flags: u16,
    pub fencing_epoch: u64,
    pub hlc_packed: u64,
    pub actor_id: u32,
    pub material_domain_id: &'a str,
    pub stroke_id: &'a str,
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

/// 복수의 `TSH1` 프레임을 단일 `TSHB` 멀티 스트로크 바이너리 배치 컨테이너로 무복사 예약 인코딩한다.
pub fn encode_tshb_wire_batch(
    flags: u16,
    entries: &[TshbBatchEntryInput<'_>],
) -> Result<Vec<u8>, &'static str> {
    if entries.len() > TSHB_MAX_BATCH_FRAMES as usize {
        return Err("TSHB 배치 프레임 수가 상한(4,096)을 초과했습니다.");
    }
    let mut total_bytes = TSHB_HEADER_BYTES + TSH1_CRC_BYTES;
    for item in entries {
        let dom_len = item.material_domain_id.len();
        let sid_len = item.stroke_id.len();
        if dom_len > u16::MAX as usize || sid_len > u16::MAX as usize {
            return Err("TSHB 도메인 또는 스트로크 식별자 길이가 65,535바이트를 초과했습니다.");
        }
        let _ = verify_and_parse_tsh1_wire(item.tsh1_bytes)?;
        total_bytes = total_bytes
            .checked_add(TSHB_ENTRY_HEADER_BYTES + dom_len + sid_len + item.tsh1_bytes.len())
            .ok_or("TSHB 배치 총 바이트 크기가 오버플로되었습니다.")?;
    }

    let mut out = Vec::with_capacity(total_bytes);
    out.extend_from_slice(&TSHB_WIRE_MAGIC);
    out.extend_from_slice(&TSHB_WIRE_VERSION.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for item in entries {
        let dom_b = item.material_domain_id.as_bytes();
        let sid_b = item.stroke_id.as_bytes();
        let frame_len = u32::try_from(item.tsh1_bytes.len())
            .map_err(|_| "TSHB 개별 TSH1 프레임 크기가 u32 상한을 초과했습니다.")?;
        out.extend_from_slice(&item.fencing_epoch.to_le_bytes());
        out.extend_from_slice(&(dom_b.len() as u16).to_le_bytes());
        out.extend_from_slice(&(sid_b.len() as u16).to_le_bytes());
        out.extend_from_slice(&frame_len.to_le_bytes());
        out.extend_from_slice(dom_b);
        out.extend_from_slice(sid_b);
        out.extend_from_slice(item.tsh1_bytes);
    }
    let crc = crc32_ieee_tsh1(&out);
    out.extend_from_slice(&crc.to_le_bytes());
    Ok(out)
}

/// `TSHB` 멀티 스트로크 바이너리 배치를 힙 할당 0회로 검증하면서 각 엔트리를 콜백으로 전달한다.
pub fn validate_tshb_wire_batch_with<'a, E, F>(
    bytes: &'a [u8],
    mut on_entry: F,
) -> Result<(u16, usize), E>
where
    E: From<&'static str>,
    F: FnMut(TshbBatchEntryRef<'a>) -> Result<(), E>,
{
    if bytes.len() < TSHB_MIN_FRAME_BYTES {
        return Err("TSHB 배치 프레임이 최소 16바이트보다 짧습니다.".into());
    }
    if bytes[0..4] != TSHB_WIRE_MAGIC {
        return Err("유효하지 않은 TSHB 배치 매직 헤더입니다.".into());
    }
    let version = u16::from_le_bytes([bytes[4], bytes[5]]);
    if version != TSHB_WIRE_VERSION {
        return Err("지원하지 않는 TSHB 배치 포맷 버전입니다.".into());
    }
    let flags = u16::from_le_bytes([bytes[6], bytes[7]]);
    let frame_count = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
    if frame_count > TSHB_MAX_BATCH_FRAMES {
        return Err("TSHB 배치 프레임 수가 상한(4,096)을 초과했습니다.".into());
    }
    let body_end = bytes.len() - TSH1_CRC_BYTES;
    let expected_crc = u32::from_le_bytes([
        bytes[body_end],
        bytes[body_end + 1],
        bytes[body_end + 2],
        bytes[body_end + 3],
    ]);
    let actual_crc = crc32_ieee_tsh1(&bytes[..body_end]);
    if actual_crc != expected_crc {
        return Err("TSHB 외곽 배치 CRC-32 무결성 검증에 실패했습니다.".into());
    }

    let mut cursor = TSHB_HEADER_BYTES;
    for _ in 0..frame_count {
        if cursor + TSHB_ENTRY_HEADER_BYTES > body_end {
            return Err("TSHB 엔트리 고정 헤더가 절단되었습니다.".into());
        }
        let fencing_epoch = u64::from_le_bytes([
            bytes[cursor],
            bytes[cursor + 1],
            bytes[cursor + 2],
            bytes[cursor + 3],
            bytes[cursor + 4],
            bytes[cursor + 5],
            bytes[cursor + 6],
            bytes[cursor + 7],
        ]);
        let dom_len = u16::from_le_bytes([bytes[cursor + 8], bytes[cursor + 9]]) as usize;
        let sid_len = u16::from_le_bytes([bytes[cursor + 10], bytes[cursor + 11]]) as usize;
        let tsh1_len = u32::from_le_bytes([
            bytes[cursor + 12],
            bytes[cursor + 13],
            bytes[cursor + 14],
            bytes[cursor + 15],
        ]) as usize;
        cursor += TSHB_ENTRY_HEADER_BYTES;

        let next_end = cursor
            .checked_add(dom_len)
            .and_then(|v| v.checked_add(sid_len))
            .and_then(|v| v.checked_add(tsh1_len))
            .ok_or_else(|| E::from("TSHB 엔트리 오프셋 오버플로가 발생했습니다."))?;
        if next_end > body_end {
            return Err("TSHB 엔트리 페이로드가 절단되었습니다.".into());
        }
        let dom_str = std::str::from_utf8(&bytes[cursor..cursor + dom_len])
            .map_err(|_| E::from("TSHB 도메인 식별자가 유효한 UTF-8이 아닙니다."))?;
        let sid_start = cursor + dom_len;
        let sid_str = std::str::from_utf8(&bytes[sid_start..sid_start + sid_len])
            .map_err(|_| E::from("TSHB 스트로크 식별자가 유효한 UTF-8이 아닙니다."))?;
        let frame_start = sid_start + sid_len;
        let tsh1_bytes = &bytes[frame_start..next_end];
        let header = verify_and_parse_tsh1_wire(tsh1_bytes).map_err(E::from)?;
        on_entry(TshbBatchEntryRef {
            material_domain_id: dom_str,
            stroke_id: sid_str,
            fencing_epoch,
            header,
            tsh1_bytes,
        })?;
        cursor = next_end;
    }
    if cursor != body_end {
        return Err("TSHB 배치 트레일러 오프셋이 일치하지 않습니다.".into());
    }
    Ok((flags, frame_count as usize))
}

/// `TSHB` 멀티 스트로크 바이너리 배치를 외곽·내부 CRC-32 검증과 함께 제로카피 슬라이스로 디코딩한다.
pub fn verify_and_decode_tshb_wire_batch(
    bytes: &[u8],
) -> Result<(u16, Vec<TshbBatchEntryRef<'_>>), &'static str> {
    if bytes.len() < TSHB_MIN_FRAME_BYTES {
        return Err("TSHB 배치 프레임이 최소 16바이트보다 짧습니다.");
    }
    let frame_count = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]])
        .min(TSHB_MAX_BATCH_FRAMES) as usize;
    let mut entries = Vec::with_capacity(frame_count);
    let (flags, _) = validate_tshb_wire_batch_with::<&'static str, _>(bytes, |entry| {
        entries.push(entry);
        Ok(())
    })?;
    Ok((flags, entries))
}

/// Undo 삭제 Tombstone을 무JSON 바이너리 `TSHT` 프레임으로 인코딩한다.
pub fn encode_tsht_tombstone_wire(
    flags: u16,
    fencing_epoch: u64,
    hlc_packed: u64,
    actor_id: u32,
    material_domain_id: &str,
    stroke_id: &str,
) -> Result<Vec<u8>, &'static str> {
    let dom_b = material_domain_id.as_bytes();
    let sid_b = stroke_id.as_bytes();
    if dom_b.is_empty() || sid_b.is_empty() {
        return Err("TSHT 도메인 및 스트로크 식별자는 비어 있을 수 없습니다.");
    }
    if dom_b.len() > u16::MAX as usize || sid_b.len() > u16::MAX as usize {
        return Err("TSHT 식별자 길이가 65,535바이트를 초과했습니다.");
    }
    let mut out = Vec::with_capacity(TSHT_HEADER_BYTES + dom_b.len() + sid_b.len() + TSH1_CRC_BYTES);
    out.extend_from_slice(&TSHT_WIRE_MAGIC);
    out.extend_from_slice(&TSHT_WIRE_VERSION.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&fencing_epoch.to_le_bytes());
    out.extend_from_slice(&hlc_packed.to_le_bytes());
    out.extend_from_slice(&actor_id.to_le_bytes());
    out.extend_from_slice(&(dom_b.len() as u16).to_le_bytes());
    out.extend_from_slice(&(sid_b.len() as u16).to_le_bytes());
    out.extend_from_slice(dom_b);
    out.extend_from_slice(sid_b);
    let crc = crc32_ieee_tsh1(&out);
    out.extend_from_slice(&crc.to_le_bytes());
    Ok(out)
}

/// `TSHT` 바이너리 Undo Tombstone 프레임을 CRC-32 검증과 함께 제로카피 디코딩한다.
pub fn verify_and_decode_tsht_tombstone_wire(
    bytes: &[u8],
) -> Result<TshtTombstoneRef<'_>, &'static str> {
    if bytes.len() < TSHT_MIN_FRAME_BYTES {
        return Err("TSHT 프레임이 최소 36바이트보다 짧습니다.");
    }
    if bytes[0..4] != TSHT_WIRE_MAGIC {
        return Err("유효하지 않은 TSHT 매직 헤더입니다.");
    }
    let version = u16::from_le_bytes([bytes[4], bytes[5]]);
    if version != TSHT_WIRE_VERSION {
        return Err("지원하지 않는 TSHT 포맷 버전입니다.");
    }
    let flags = u16::from_le_bytes([bytes[6], bytes[7]]);
    let fencing_epoch = u64::from_le_bytes([
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15],
    ]);
    let hlc_packed = u64::from_le_bytes([
        bytes[16], bytes[17], bytes[18], bytes[19], bytes[20], bytes[21], bytes[22], bytes[23],
    ]);
    let actor_id = u32::from_le_bytes([bytes[24], bytes[25], bytes[26], bytes[27]]);
    let dom_len = u16::from_le_bytes([bytes[28], bytes[29]]) as usize;
    let sid_len = u16::from_le_bytes([bytes[30], bytes[31]]) as usize;
    let body_end = bytes.len() - TSH1_CRC_BYTES;
    if TSHT_HEADER_BYTES.saturating_add(dom_len).saturating_add(sid_len) != body_end {
        return Err("TSHT 식별자 길이 합계가 프레임 크기와 일치하지 않습니다.");
    }
    let expected_crc = u32::from_le_bytes([
        bytes[body_end],
        bytes[body_end + 1],
        bytes[body_end + 2],
        bytes[body_end + 3],
    ]);
    if crc32_ieee_tsh1(&bytes[..body_end]) != expected_crc {
        return Err("TSHT 프레임 CRC-32 무결성 검증에 실패했습니다.");
    }
    let dom_end = TSHT_HEADER_BYTES + dom_len;
    let material_domain_id = std::str::from_utf8(&bytes[TSHT_HEADER_BYTES..dom_end])
        .map_err(|_| "TSHT 도메인 식별자가 유효한 UTF-8이 아닙니다.")?;
    let stroke_id = std::str::from_utf8(&bytes[dom_end..body_end])
        .map_err(|_| "TSHT 스트로크 식별자가 유효한 UTF-8이 아닙니다.")?;
    Ok(TshtTombstoneRef {
        flags,
        fencing_epoch,
        hlc_packed,
        actor_id,
        material_domain_id,
        stroke_id,
    })
}

/// 이미 `validate_tshb_wire_batch_with`로 외곽·내부 무결성이 검증된 `TSHB` 바이트에서
/// CRC-32를 재계산하지 않고 엔트리 슬라이스만 순회한다.
fn for_each_verified_tshb_entry<'a, F>(bytes: &'a [u8], frame_count: usize, mut f: F)
where
    F: FnMut(TshbBatchEntryRef<'a>),
{
    let mut cursor = TSHB_HEADER_BYTES;
    for _ in 0..frame_count {
        let fencing_epoch = u64::from_le_bytes([
            bytes[cursor],
            bytes[cursor + 1],
            bytes[cursor + 2],
            bytes[cursor + 3],
            bytes[cursor + 4],
            bytes[cursor + 5],
            bytes[cursor + 6],
            bytes[cursor + 7],
        ]);
        let dom_len = u16::from_le_bytes([bytes[cursor + 8], bytes[cursor + 9]]) as usize;
        let sid_len = u16::from_le_bytes([bytes[cursor + 10], bytes[cursor + 11]]) as usize;
        let tsh1_len = u32::from_le_bytes([
            bytes[cursor + 12],
            bytes[cursor + 13],
            bytes[cursor + 14],
            bytes[cursor + 15],
        ]) as usize;
        cursor += TSHB_ENTRY_HEADER_BYTES;
        let dom_str = std::str::from_utf8(&bytes[cursor..cursor + dom_len]).unwrap_or("");
        let sid_start = cursor + dom_len;
        let sid_str = std::str::from_utf8(&bytes[sid_start..sid_start + sid_len]).unwrap_or("");
        let frame_start = sid_start + sid_len;
        let frame_end = frame_start + tsh1_len;
        let frame = &bytes[frame_start..frame_end];
        let crc_off = frame.len() - TSH1_CRC_BYTES;
        let header = Tsh1WireHeader {
            flags: u16::from_le_bytes([frame[6], frame[7]]),
            hlc_packed: u64::from_le_bytes([
                frame[8], frame[9], frame[10], frame[11], frame[12], frame[13], frame[14],
                frame[15],
            ]),
            actor_id: u32::from_le_bytes([frame[16], frame[17], frame[18], frame[19]]),
            sample_count: u32::from_le_bytes([frame[20], frame[21], frame[22], frame[23]]),
            crc32: u32::from_le_bytes([
                frame[crc_off],
                frame[crc_off + 1],
                frame[crc_off + 2],
                frame[crc_off + 3],
            ]),
        };
        f(TshbBatchEntryRef {
            material_domain_id: dom_str,
            stroke_id: sid_str,
            fencing_epoch,
            header,
            tsh1_bytes: frame,
        });
        cursor = frame_end;
    }
}

fn entry_ref_to_stroke_op(
    entry: TshbBatchEntryRef<'_>,
    default_domain_id: &str,
    layer_kind: LayerDomainKind,
) -> HlcStrokeChunkOp {
    let ts = HlcTimestamp {
        packed: entry.header.hlc_packed,
        actor_id: entry.header.actor_id,
    };
    let stroke_id = if entry.stroke_id.is_empty() {
        derive_tsh1_stroke_id(&entry.header)
    } else {
        entry.stroke_id.to_string()
    };
    let domain = if entry.material_domain_id.is_empty() {
        default_domain_id.to_string()
    } else {
        entry.material_domain_id.to_string()
    };
    HlcStrokeChunkOp {
        stroke_id,
        material_domain_id: domain,
        layer_kind,
        fencing_epoch: entry.fencing_epoch,
        creation_hlc: ts,
        mutation_hlc: ts,
        payload_leb128: Some(entry.tsh1_bytes.to_vec()),
    }
}

impl StudioCrdtDocument {
    /// 이미 `verify_and_parse_tsh1_wire`로 무결성 검증을 마친 `TSH1` 스트로크를 재해싱 없이 병합한다.
    #[allow(clippy::too_many_arguments)]
    pub fn apply_prevalidated_tsh1_stroke(
        &mut self,
        header: Tsh1WireHeader,
        stroke_id: Option<String>,
        material_domain_id: String,
        layer_kind: LayerDomainKind,
        fencing_epoch: u64,
        tsh1_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<HlcStrokeChunkOp, String> {
        if !self.is_authorized(header.actor_id, layer_kind) {
            return Err(format!(
                "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                header.actor_id, layer_kind
            ));
        }
        let ts = HlcTimestamp {
            packed: header.hlc_packed,
            actor_id: header.actor_id,
        };
        let resolved_id = stroke_id
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| derive_tsh1_stroke_id(&header));
        let op = HlcStrokeChunkOp {
            stroke_id: resolved_id,
            material_domain_id,
            layer_kind,
            fencing_epoch,
            creation_hlc: ts,
            mutation_hlc: ts,
            payload_leb128: Some(tsh1_bytes.to_vec()),
        };
        self.apply_verified_remote_stroke_op(&op, wall_ms);
        Ok(op)
    }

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
        let op = self.apply_prevalidated_tsh1_stroke(
            header,
            stroke_id,
            material_domain_id,
            layer_kind,
            fencing_epoch,
            tsh1_bytes,
            wall_ms,
        )?;
        Ok((header, op))
    }

    /// `TSHB` 멀티 스트로크 바이너리 배치를 무할당 사전 검증 후 단일 원자 배치로 병합한다.
    pub fn ingest_binary_tshb_batch(
        &mut self,
        default_domain_id: &str,
        layer_kind: LayerDomainKind,
        tshb_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<Vec<(Tsh1WireHeader, HlcStrokeChunkOp)>, String> {
        let (_, frame_count) = validate_tshb_wire_batch_with::<String, _>(tshb_bytes, |entry| {
            if !self.is_authorized(entry.header.actor_id, layer_kind) {
                return Err(format!(
                    "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                    entry.header.actor_id, layer_kind
                ));
            }
            Ok(())
        })?;
        let mut results = Vec::with_capacity(frame_count);
        for_each_verified_tshb_entry(tshb_bytes, frame_count, |entry| {
            let op = entry_ref_to_stroke_op(entry, default_domain_id, layer_kind);
            self.apply_verified_remote_stroke_op(&op, wall_ms);
            results.push((entry.header, op));
        });
        Ok(results)
    }

    /// 이미 디코딩·검증된 `TSHB` 엔트리 슬라이스를 무할당 권한 검증 후 직접 병합한다.
    pub fn apply_prevalidated_tshb_entries(
        &mut self,
        default_domain_id: &str,
        layer_kind: LayerDomainKind,
        entries: &[TshbBatchEntryRef<'_>],
        wall_ms: u64,
    ) -> Result<(usize, u32), String> {
        let mut total_samples = 0_u32;
        for entry in entries {
            if !self.is_authorized(entry.header.actor_id, layer_kind) {
                return Err(format!(
                    "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                    entry.header.actor_id, layer_kind
                ));
            }
            total_samples = total_samples.saturating_add(entry.header.sample_count);
        }
        for &entry in entries {
            let op = entry_ref_to_stroke_op(entry, default_domain_id, layer_kind);
            self.apply_verified_remote_stroke_op(&op, wall_ms);
        }
        Ok((entries.len(), total_samples))
    }

    /// `TSHB` 멀티 스트로크 배치를 결과 Vec 할당 없이 직접 병합하고 `(적용 건수, 총 샘플 수)`를 반환한다.
    pub fn ingest_binary_tshb_batch_compact(
        &mut self,
        default_domain_id: &str,
        layer_kind: LayerDomainKind,
        tshb_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<(usize, u32), String> {
        let mut total_samples = 0_u32;
        let (_, frame_count) = validate_tshb_wire_batch_with::<String, _>(tshb_bytes, |entry| {
            if !self.is_authorized(entry.header.actor_id, layer_kind) {
                return Err(format!(
                    "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                    entry.header.actor_id, layer_kind
                ));
            }
            total_samples = total_samples.saturating_add(entry.header.sample_count);
            Ok(())
        })?;
        for_each_verified_tshb_entry(tshb_bytes, frame_count, |entry| {
            let op = entry_ref_to_stroke_op(entry, default_domain_id, layer_kind);
            self.apply_verified_remote_stroke_op(&op, wall_ms);
        });
        Ok((frame_count, total_samples))
    }

    /// `TSHT` 바이너리 Undo Tombstone 프레임을 무JSON으로 검증·병합한다.
    pub fn ingest_binary_tsht_tombstone(
        &mut self,
        layer_kind: LayerDomainKind,
        tsht_bytes: &[u8],
        wall_ms: u64,
    ) -> Result<HlcStrokeChunkOp, String> {
        let tomb = verify_and_decode_tsht_tombstone_wire(tsht_bytes).map_err(str::to_string)?;
        if !self.is_authorized(tomb.actor_id, layer_kind) {
            return Err(format!(
                "원격 스트로크 권한 거부: actor {}의 {:?} 차단",
                tomb.actor_id, layer_kind
            ));
        }
        let ts = HlcTimestamp {
            packed: tomb.hlc_packed,
            actor_id: tomb.actor_id,
        };
        let op = HlcStrokeChunkOp {
            stroke_id: tomb.stroke_id.to_string(),
            material_domain_id: tomb.material_domain_id.to_string(),
            layer_kind,
            fencing_epoch: tomb.fencing_epoch,
            creation_hlc: ts,
            mutation_hlc: ts,
            payload_leb128: None,
        };
        self.apply_verified_remote_stroke_op(&op, wall_ms);
        Ok(op)
    }
}
