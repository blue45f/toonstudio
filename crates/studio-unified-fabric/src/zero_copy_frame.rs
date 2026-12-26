//! 64-bit (8-byte) aligned `TSUF` zero-copy multiplexing binary wire protocol.
//!
//! Wire layout (Big-Endian network byte order, 24-byte header + payload + 0..7 zero pad):
//! - `[0..4]`   : `magic` (`0x5453_5546`, ASCII `"TSUF"`)
//! - `[4]`      : `lane` (`StreamLane`, `1..=5`)
//! - `[5]`      : `flags` (`FrameFlags`, bitmask `0x00..=0x1F`)
//! - `[6..8]`   : `reserved` (`u16`, must be `0x0000`)
//! - `[8..16]`  : `stream_id` (`u64`, naturally 8-byte aligned, must be non-zero)
//! - `[16..20]` : `payload_len` (`u32`, unpadded byte length `<= MAX_FRAME_PAYLOAD_BYTES`)
//! - `[20..24]` : `crc32` (IEEE 802.3 CRC32 over `header[0..20]` followed by `payload`)
//! - `[24..24+N]`: `payload` (starts on a 64-bit boundary, borrowed zero-copy as `&'a [u8]`)
//! - `[24+N..M]` : `0..7` zero padding bytes so `M % 8 == 0`

use core::fmt;

pub const TSUF_MAGIC: u32 = 0x5453_5546;
pub const ALIGNMENT_BYTES: usize = 8;
pub const HEADER_BYTES: usize = 24;
pub const HEADER_CRC_PREFIX_BYTES: usize = 20;
pub const MAX_FRAME_PAYLOAD_BYTES: u32 = 16 * 1024 * 1024;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum StreamLane {
    AiStream = 1,
    CrdtDelta = 2,
    GlbChunk = 3,
    GpuNpuJob = 4,
    HybridDbQuery = 5,
}

impl StreamLane {
    pub const fn from_u8(raw: u8) -> Result<Self, FrameError> {
        match raw {
            1 => Ok(Self::AiStream),
            2 => Ok(Self::CrdtDelta),
            3 => Ok(Self::GlbChunk),
            4 => Ok(Self::GpuNpuJob),
            5 => Ok(Self::HybridDbQuery),
            _ => Err(FrameError::UnknownStreamLane { raw_lane: raw }),
        }
    }

    pub const fn as_u8(self) -> u8 {
        self as u8
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct FrameFlags(u8);

impl FrameFlags {
    pub const NONE: Self = Self(0x00);
    pub const END_OF_STREAM: Self = Self(0x01);
    pub const COMPRESSED: Self = Self(0x02);
    pub const REALTIME_BOOST: Self = Self(0x04);
    pub const ACK_REQUIRED: Self = Self(0x08);
    pub const HEARTBEAT: Self = Self(0x10);
    pub const VALID_MASK: u8 = 0x1F;

    pub const fn from_bits(raw: u8) -> Result<Self, FrameError> {
        if (raw & !Self::VALID_MASK) != 0 {
            Err(FrameError::UnsupportedFlags { raw_flags: raw })
        } else {
            Ok(Self(raw))
        }
    }

    pub const fn bits(self) -> u8 {
        self.0
    }

    pub const fn union(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }

    pub const fn contains(self, flag: Self) -> bool {
        (self.0 & flag.0) == flag.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FrameError {
    UnalignedMemoryAddress {
        address: usize,
    },
    UnalignedFrameOffset {
        offset: usize,
    },
    UnalignedBufferLength {
        length: usize,
    },
    TruncatedHeader {
        available: usize,
    },
    InvalidMagic {
        found: u32,
    },
    UnknownStreamLane {
        raw_lane: u8,
    },
    UnsupportedFlags {
        raw_flags: u8,
    },
    NonZeroReservedField {
        raw_reserved: u16,
    },
    ZeroStreamId,
    PayloadTooLarge {
        payload_len: u32,
        max_allowed: u32,
    },
    TruncatedFrame {
        required_bytes: usize,
        available_bytes: usize,
    },
    NonZeroAlignmentPadding {
        offset: usize,
        value: u8,
    },
    ChecksumMismatch {
        expected: u32,
        computed: u32,
    },
    TargetSliceTooSmall {
        required_bytes: usize,
        capacity_bytes: usize,
    },
}

impl fmt::Display for FrameError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnalignedMemoryAddress { address } => {
                write!(f, "frame buffer address 0x{address:x} is not 8-byte aligned")
            }
            Self::UnalignedFrameOffset { offset } => {
                write!(f, "frame stream offset {offset} is not 8-byte aligned")
            }
            Self::UnalignedBufferLength { length } => {
                write!(f, "frame buffer length {length} is not a multiple of 8 bytes")
            }
            Self::TruncatedHeader { available } => {
                write!(f, "truncated TSUF header: expected 24 bytes, got {available}")
            }
            Self::InvalidMagic { found } => {
                write!(f, "invalid TSUF magic: expected 0x54535546, got 0x{found:08x}")
            }
            Self::UnknownStreamLane { raw_lane } => {
                write!(f, "unknown TSUF stream lane discriminant: {raw_lane}")
            }
            Self::UnsupportedFlags { raw_flags } => {
                write!(f, "unsupported reserved TSUF flag bits: 0x{raw_flags:02x}")
            }
            Self::NonZeroReservedField { raw_reserved } => {
                write!(f, "non-zero TSUF header reserved field: 0x{raw_reserved:04x}")
            }
            Self::ZeroStreamId => write!(f, "stream_id must be non-zero"),
            Self::PayloadTooLarge {
                payload_len,
                max_allowed,
            } => write!(
                f,
                "payload length {payload_len} exceeds ceiling {max_allowed}"
            ),
            Self::TruncatedFrame {
                required_bytes,
                available_bytes,
            } => write!(
                f,
                "truncated TSUF frame: required {required_bytes} bytes, available {available_bytes}"
            ),
            Self::NonZeroAlignmentPadding { offset, value } => write!(
                f,
                "non-zero tail padding byte 0x{value:02x} at frame offset {offset}"
            ),
            Self::ChecksumMismatch { expected, computed } => write!(
                f,
                "CRC32 mismatch: header declared 0x{expected:08x}, computed 0x{computed:08x}"
            ),
            Self::TargetSliceTooSmall {
                required_bytes,
                capacity_bytes,
            } => write!(
                f,
                "encode buffer too small: required {required_bytes} bytes, capacity {capacity_bytes}"
            ),
        }
    }
}

impl std::error::Error for FrameError {}

const fn build_crc32_slice8_tables() -> [[u32; 256]; 8] {
    let mut tables = [[0u32; 256]; 8];
    let mut idx = 0usize;
    while idx < 256 {
        let mut crc = idx as u32;
        let mut bit = 0;
        while bit < 8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
            bit += 1;
        }
        tables[0][idx] = crc;
        idx += 1;
    }
    let mut t = 1usize;
    while t < 8 {
        let mut i = 0usize;
        while i < 256 {
            let prev = tables[t - 1][i];
            tables[t][i] = (prev >> 8) ^ tables[0][(prev & 0xFF) as usize];
            i += 1;
        }
        t += 1;
    }
    tables
}

const CRC32_SLICE8: [[u32; 256]; 8] = build_crc32_slice8_tables();

#[inline]
pub fn crc32_ieee_update(mut state: u32, data: &[u8]) -> u32 {
    let (chunks, remainder) = data.as_chunks::<8>();
    for chunk in chunks {
        let lo = state ^ u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        let hi = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        state = CRC32_SLICE8[7][(lo & 0xFF) as usize]
            ^ CRC32_SLICE8[6][((lo >> 8) & 0xFF) as usize]
            ^ CRC32_SLICE8[5][((lo >> 16) & 0xFF) as usize]
            ^ CRC32_SLICE8[4][((lo >> 24) & 0xFF) as usize]
            ^ CRC32_SLICE8[3][(hi & 0xFF) as usize]
            ^ CRC32_SLICE8[2][((hi >> 8) & 0xFF) as usize]
            ^ CRC32_SLICE8[1][((hi >> 16) & 0xFF) as usize]
            ^ CRC32_SLICE8[0][((hi >> 24) & 0xFF) as usize];
    }
    for &byte in remainder {
        let lookup_idx = ((state ^ (byte as u32)) & 0xFF) as usize;
        state = (state >> 8) ^ CRC32_SLICE8[0][lookup_idx];
    }
    state
}

#[inline]
pub fn crc32_ieee(data: &[u8]) -> u32 {
    !crc32_ieee_update(0xFFFF_FFFF, data)
}

#[inline]
pub fn compute_frame_crc32(header_prefix: &[u8; HEADER_CRC_PREFIX_BYTES], payload: &[u8]) -> u32 {
    let after_header = crc32_ieee_update(0xFFFF_FFFF, header_prefix);
    !crc32_ieee_update(after_header, payload)
}

#[inline]
pub const fn alignment_padding_len(payload_len: usize) -> usize {
    let rem = payload_len % ALIGNMENT_BYTES;
    if rem == 0 {
        0
    } else {
        ALIGNMENT_BYTES - rem
    }
}

#[inline]
pub const fn padded_frame_len(payload_len: usize) -> Option<usize> {
    let pad = alignment_padding_len(payload_len);
    match HEADER_BYTES.checked_add(payload_len) {
        Some(header_and_payload) => header_and_payload.checked_add(pad),
        None => None,
    }
}

#[derive(Debug, Clone)]
pub struct AlignedFrameSlab {
    backing: Vec<u8>,
    aligned_start: usize,
    active_len: usize,
}

impl AlignedFrameSlab {
    pub fn zeroed_aligned(byte_len: usize) -> Result<Self, FrameError> {
        if !byte_len.is_multiple_of(ALIGNMENT_BYTES) {
            return Err(FrameError::UnalignedBufferLength { length: byte_len });
        }
        let backing = vec![0u8; byte_len + ALIGNMENT_BYTES];
        let misalign = (backing.as_ptr() as usize) % ALIGNMENT_BYTES;
        let aligned_start = if misalign == 0 {
            0
        } else {
            ALIGNMENT_BYTES - misalign
        };
        Ok(Self {
            backing,
            aligned_start,
            active_len: byte_len,
        })
    }

    #[inline]
    pub fn as_slice(&self) -> &[u8] {
        &self.backing[self.aligned_start..self.aligned_start + self.active_len]
    }

    #[inline]
    pub fn as_mut_slice(&mut self) -> &mut [u8] {
        &mut self.backing[self.aligned_start..self.aligned_start + self.active_len]
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.active_len
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.active_len == 0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameHeader {
    pub lane: StreamLane,
    pub flags: FrameFlags,
    pub stream_id: u64,
    pub payload_len: u32,
    pub crc32: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ZeroCopyFrameView<'a> {
    header: FrameHeader,
    payload: &'a [u8],
    raw_frame: &'a [u8],
}

impl<'a> ZeroCopyFrameView<'a> {
    pub fn parse(buf: &'a [u8]) -> Result<Self, FrameError> {
        if !buf.len().is_multiple_of(ALIGNMENT_BYTES) {
            return Err(FrameError::UnalignedBufferLength { length: buf.len() });
        }
        Self::parse_prefix(buf, false)
    }

    pub fn parse_strict_aligned(buf: &'a [u8]) -> Result<Self, FrameError> {
        if !buf.len().is_multiple_of(ALIGNMENT_BYTES) {
            return Err(FrameError::UnalignedBufferLength { length: buf.len() });
        }
        Self::parse_prefix(buf, true)
    }

    pub fn parse_at_offset(
        slab: &'a [u8],
        offset: usize,
        enforce_memory_alignment: bool,
    ) -> Result<Self, FrameError> {
        if !slab.len().is_multiple_of(ALIGNMENT_BYTES) {
            return Err(FrameError::UnalignedBufferLength { length: slab.len() });
        }
        if !offset.is_multiple_of(ALIGNMENT_BYTES) {
            return Err(FrameError::UnalignedFrameOffset { offset });
        }
        if offset > slab.len() {
            return Err(FrameError::TruncatedHeader { available: 0 });
        }
        Self::parse_prefix(&slab[offset..], enforce_memory_alignment)
    }

    fn parse_prefix(buf: &'a [u8], enforce_memory_alignment: bool) -> Result<Self, FrameError> {
        if enforce_memory_alignment {
            let address = buf.as_ptr() as usize;
            if !address.is_multiple_of(ALIGNMENT_BYTES) {
                return Err(FrameError::UnalignedMemoryAddress { address });
            }
        }

        if buf.len() < HEADER_BYTES {
            return Err(FrameError::TruncatedHeader {
                available: buf.len(),
            });
        }

        let magic = u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]]);
        if magic != TSUF_MAGIC {
            return Err(FrameError::InvalidMagic { found: magic });
        }

        let lane = StreamLane::from_u8(buf[4])?;
        let flags = FrameFlags::from_bits(buf[5])?;
        let reserved = u16::from_be_bytes([buf[6], buf[7]]);
        if reserved != 0 {
            return Err(FrameError::NonZeroReservedField {
                raw_reserved: reserved,
            });
        }

        let stream_id = u64::from_be_bytes([
            buf[8], buf[9], buf[10], buf[11], buf[12], buf[13], buf[14], buf[15],
        ]);
        if stream_id == 0 {
            return Err(FrameError::ZeroStreamId);
        }

        let payload_len = u32::from_be_bytes([buf[16], buf[17], buf[18], buf[19]]);
        if payload_len > MAX_FRAME_PAYLOAD_BYTES {
            return Err(FrameError::PayloadTooLarge {
                payload_len,
                max_allowed: MAX_FRAME_PAYLOAD_BYTES,
            });
        }

        let declared_crc32 = u32::from_be_bytes([buf[20], buf[21], buf[22], buf[23]]);
        let payload_usize = payload_len as usize;
        let total_frame_bytes =
            padded_frame_len(payload_usize).ok_or(FrameError::PayloadTooLarge {
                payload_len,
                max_allowed: MAX_FRAME_PAYLOAD_BYTES,
            })?;

        if buf.len() < total_frame_bytes {
            return Err(FrameError::TruncatedFrame {
                required_bytes: total_frame_bytes,
                available_bytes: buf.len(),
            });
        }

        let payload_end = HEADER_BYTES + payload_usize;
        for (pad_idx, &pad_byte) in buf[payload_end..total_frame_bytes].iter().enumerate() {
            if pad_byte != 0 {
                return Err(FrameError::NonZeroAlignmentPadding {
                    offset: payload_end + pad_idx,
                    value: pad_byte,
                });
            }
        }

        let mut header_prefix = [0u8; HEADER_CRC_PREFIX_BYTES];
        header_prefix.copy_from_slice(&buf[..HEADER_CRC_PREFIX_BYTES]);
        let payload_slice = &buf[HEADER_BYTES..payload_end];
        let computed_crc32 = compute_frame_crc32(&header_prefix, payload_slice);
        if computed_crc32 != declared_crc32 {
            return Err(FrameError::ChecksumMismatch {
                expected: declared_crc32,
                computed: computed_crc32,
            });
        }

        Ok(Self {
            header: FrameHeader {
                lane,
                flags,
                stream_id,
                payload_len,
                crc32: declared_crc32,
            },
            payload: payload_slice,
            raw_frame: &buf[..total_frame_bytes],
        })
    }

    #[inline]
    pub const fn header(&self) -> FrameHeader {
        self.header
    }

    #[inline]
    pub const fn lane(&self) -> StreamLane {
        self.header.lane
    }

    #[inline]
    pub const fn flags(&self) -> FrameFlags {
        self.header.flags
    }

    #[inline]
    pub const fn stream_id(&self) -> u64 {
        self.header.stream_id
    }

    #[inline]
    pub const fn payload_len(&self) -> u32 {
        self.header.payload_len
    }

    #[inline]
    pub const fn crc32(&self) -> u32 {
        self.header.crc32
    }

    #[inline]
    pub const fn payload(&self) -> &'a [u8] {
        self.payload
    }

    #[inline]
    pub const fn raw_frame(&self) -> &'a [u8] {
        self.raw_frame
    }

    #[inline]
    pub const fn padded_byte_len(&self) -> usize {
        self.raw_frame.len()
    }
}

pub struct ZeroCopyMultiplexIter<'a> {
    slab: &'a [u8],
    cursor: usize,
    enforce_memory_alignment: bool,
    failed: bool,
}

impl<'a> ZeroCopyMultiplexIter<'a> {
    pub fn new(slab: &'a [u8], enforce_memory_alignment: bool) -> Self {
        Self {
            slab,
            cursor: 0,
            enforce_memory_alignment,
            failed: false,
        }
    }
}

impl<'a> Iterator for ZeroCopyMultiplexIter<'a> {
    type Item = Result<ZeroCopyFrameView<'a>, FrameError>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.failed || self.cursor >= self.slab.len() {
            return None;
        }
        match ZeroCopyFrameView::parse_at_offset(
            self.slab,
            self.cursor,
            self.enforce_memory_alignment,
        ) {
            Ok(view) => {
                self.cursor += view.padded_byte_len();
                Some(Ok(view))
            }
            Err(err) => {
                self.failed = true;
                Some(Err(err))
            }
        }
    }
}

pub fn encode_frame_into(
    lane: StreamLane,
    flags: FrameFlags,
    stream_id: u64,
    payload: &[u8],
    target: &mut [u8],
) -> Result<usize, FrameError> {
    let _validated_flags = FrameFlags::from_bits(flags.bits())?;
    if stream_id == 0 {
        return Err(FrameError::ZeroStreamId);
    }
    if payload.len() > (MAX_FRAME_PAYLOAD_BYTES as usize) {
        return Err(FrameError::PayloadTooLarge {
            payload_len: u32::MAX,
            max_allowed: MAX_FRAME_PAYLOAD_BYTES,
        });
    }

    let payload_u32 = payload.len() as u32;
    let total_bytes = padded_frame_len(payload.len()).ok_or(FrameError::PayloadTooLarge {
        payload_len: payload_u32,
        max_allowed: MAX_FRAME_PAYLOAD_BYTES,
    })?;

    if target.len() < total_bytes {
        return Err(FrameError::TargetSliceTooSmall {
            required_bytes: total_bytes,
            capacity_bytes: target.len(),
        });
    }

    let mut header_prefix = [0u8; HEADER_CRC_PREFIX_BYTES];
    header_prefix[0..4].copy_from_slice(&TSUF_MAGIC.to_be_bytes());
    header_prefix[4] = lane.as_u8();
    header_prefix[5] = flags.bits();
    header_prefix[6..8].copy_from_slice(&0u16.to_be_bytes());
    header_prefix[8..16].copy_from_slice(&stream_id.to_be_bytes());
    header_prefix[16..20].copy_from_slice(&payload_u32.to_be_bytes());

    let checksum = compute_frame_crc32(&header_prefix, payload);

    target[0..HEADER_CRC_PREFIX_BYTES].copy_from_slice(&header_prefix);
    target[20..HEADER_BYTES].copy_from_slice(&checksum.to_be_bytes());

    let payload_end = HEADER_BYTES + payload.len();
    target[HEADER_BYTES..payload_end].copy_from_slice(payload);
    for pad_slot in &mut target[payload_end..total_bytes] {
        *pad_slot = 0;
    }

    Ok(total_bytes)
}

pub fn encode_frame_aligned(
    lane: StreamLane,
    flags: FrameFlags,
    stream_id: u64,
    payload: &[u8],
) -> Result<AlignedFrameSlab, FrameError> {
    if payload.len() > (MAX_FRAME_PAYLOAD_BYTES as usize) {
        return Err(FrameError::PayloadTooLarge {
            payload_len: u32::MAX,
            max_allowed: MAX_FRAME_PAYLOAD_BYTES,
        });
    }
    let total_bytes = padded_frame_len(payload.len()).ok_or(FrameError::PayloadTooLarge {
        payload_len: payload.len() as u32,
        max_allowed: MAX_FRAME_PAYLOAD_BYTES,
    })?;
    let mut slab = AlignedFrameSlab::zeroed_aligned(total_bytes)?;
    encode_frame_into(lane, flags, stream_id, payload, slab.as_mut_slice())?;
    Ok(slab)
}
