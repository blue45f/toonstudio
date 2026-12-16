use super::*;

// ---------------------------------------------------------------------------
// 3. 256×256 캔버스 타일 64비트 LRU 가상 메모리 스와퍼
// ---------------------------------------------------------------------------

/// 레이어·격자 좌표 기준 캔버스 타일 키.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TileKey {
    pub layer_id: u32,
    pub tile_x: u32,
    pub tile_y: u32,
}

/// 타일의 현재 상주 상태.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TileResidencyState {
    Resident {
        virtual_addr: u64,
        last_access_tick: u64,
    },
    SwappedOut {
        virtual_addr: u64,
        compressed_bytes: usize,
    },
}

/// 가상 타일 스와퍼 계측 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SwapperStats {
    pub resident_tiles: usize,
    pub swapped_out_tiles: usize,
    pub resident_bytes: u64,
    pub budget_bytes: u64,
    pub next_virtual_addr: u64,
    pub swap_outs: u64,
    pub swap_ins: u64,
    pub cache_hits: u64,
    pub cache_misses: u64,
}

struct ResidentTileEntry {
    virtual_addr: u64,
    last_access_tick: u64,
    pixels: Vec<u8>,
}

struct SwappedTileEntry {
    virtual_addr: u64,
    compressed_rle: Vec<u8>,
}

/// RGBA 4바이트 단위 무손실 RLE 압축(스왑 백킹 스토어 시뮬레이션).
fn compress_tile_rle(raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len() / 4);
    let (px_chunks, _) = raw.as_chunks::<4>();
    let mut chunks = px_chunks.iter().peekable();
    while let Some(&px) = chunks.next() {
        let mut run: u16 = 1;
        while run < u16::MAX {
            match chunks.peek() {
                Some(&&next_px) if next_px == px => {
                    let _ = chunks.next();
                    run += 1;
                }
                _ => break,
            }
        }
        out.extend_from_slice(&run.to_le_bytes());
        out.extend_from_slice(&px);
    }
    out
}

/// RGBA 4바이트 단위 무손실 RLE 복원.
fn decompress_tile_rle(
    compressed: &[u8],
    expected_len: usize,
) -> Result<Vec<u8>, DrawingCoreError> {
    if !compressed.len().is_multiple_of(6) {
        return Err(DrawingCoreError::TruncatedInput {
            expected_min: compressed.len() + (6 - compressed.len() % 6),
            actual: compressed.len(),
        });
    }
    let mut out = Vec::with_capacity(expected_len);
    let (entries, _) = compressed.as_chunks::<6>();
    for entry in entries {
        let run = usize::from(u16::from_le_bytes([entry[0], entry[1]]));
        let px = &entry[2..6];
        for _ in 0..run {
            if out.len() + 4 > expected_len {
                return Err(DrawingCoreError::TileSizeMismatch {
                    expected: expected_len,
                    actual: out.len() + 4,
                });
            }
            out.extend_from_slice(px);
        }
    }
    if out.len() != expected_len {
        return Err(DrawingCoreError::TileSizeMismatch {
            expected: expected_len,
            actual: out.len(),
        });
    }
    Ok(out)
}

/// 64비트 글로벌 주소 공간(`u64`)과 상주 메모리 예산 상한을 갖춘 256×256 타일 LRU 가상 스와퍼.
pub struct VirtualTileSwapper64 {
    tile_bytes: usize,
    budget_bytes: u64,
    next_virtual_addr: u64,
    tick: u64,
    resident: HashMap<TileKey, ResidentTileEntry>,
    swapped: HashMap<TileKey, SwappedTileEntry>,
    pinned: HashSet<TileKey>,
    swap_outs: u64,
    swap_ins: u64,
    cache_hits: u64,
    cache_misses: u64,
}

impl VirtualTileSwapper64 {
    /// 기본 256×256 RGBA 타일(256 KiB) 크기로 스와퍼를 생성한다.
    pub fn new(budget_bytes: u64, base_virtual_addr: u64) -> Result<Self, DrawingCoreError> {
        Self::with_tile_bytes(TILE_RGBA_BYTES as usize, budget_bytes, base_virtual_addr)
    }

    /// 테스트 또는 커스텀 타일 크기용 생성자.
    pub fn with_tile_bytes(
        tile_bytes: usize,
        budget_bytes: u64,
        base_virtual_addr: u64,
    ) -> Result<Self, DrawingCoreError> {
        if tile_bytes == 0 || !tile_bytes.is_multiple_of(4) {
            return Err(DrawingCoreError::InvalidParameter { name: "tile_bytes" });
        }
        let min_bytes = tile_bytes as u64;
        if budget_bytes < min_bytes {
            return Err(DrawingCoreError::TileMemoryBudgetTooSmall {
                min_bytes,
                requested: budget_bytes,
            });
        }
        Ok(Self {
            tile_bytes,
            budget_bytes,
            next_virtual_addr: base_virtual_addr,
            tick: 0,
            resident: HashMap::new(),
            swapped: HashMap::new(),
            pinned: HashSet::new(),
            swap_outs: 0,
            swap_ins: 0,
            cache_hits: 0,
            cache_misses: 0,
        })
    }

    fn resident_bytes(&self) -> u64 {
        (self.resident.len() as u64).saturating_mul(self.tile_bytes as u64)
    }

    fn evict_one_lru(&mut self) -> Result<TileKey, DrawingCoreError> {
        let victim = self
            .resident
            .iter()
            .filter(|(key, _)| !self.pinned.contains(*key))
            .min_by_key(|(key, entry)| (entry.last_access_tick, *key))
            .map(|(key, _)| *key)
            .ok_or(DrawingCoreError::AllResidentTilesPinned)?;

        if let Some(entry) = self.resident.remove(&victim) {
            let compressed_rle = compress_tile_rle(&entry.pixels);
            self.swapped.insert(
                victim,
                SwappedTileEntry {
                    virtual_addr: entry.virtual_addr,
                    compressed_rle,
                },
            );
            self.swap_outs += 1;
        }
        Ok(victim)
    }

    fn ensure_room_for_one_more(&mut self) -> Result<(), DrawingCoreError> {
        let step = self.tile_bytes as u64;
        while self.resident_bytes().saturating_add(step) > self.budget_bytes {
            let _ = self.evict_one_lru()?;
        }
        Ok(())
    }

    /// 타일을 상주 메모리에 고정(pin)해 LRU 퇴거에서 제외한다.
    pub fn pin_tile(&mut self, key: TileKey) {
        self.pinned.insert(key);
    }

    /// 타일 고정을 해제한다.
    pub fn unpin_tile(&mut self, key: TileKey) {
        self.pinned.remove(&key);
    }

    /// 타일 RGBA 데이터를 기록하고 할당된 64비트 글로벌 가상 주소를 반환한다.
    pub fn write_tile(&mut self, key: TileKey, pixels: &[u8]) -> Result<u64, DrawingCoreError> {
        if pixels.len() != self.tile_bytes {
            return Err(DrawingCoreError::TileSizeMismatch {
                expected: self.tile_bytes,
                actual: pixels.len(),
            });
        }
        self.tick = self.tick.saturating_add(1);

        if let Some(entry) = self.resident.get_mut(&key) {
            entry.pixels.copy_from_slice(pixels);
            entry.last_access_tick = self.tick;
            self.cache_hits += 1;
            return Ok(entry.virtual_addr);
        }

        let virtual_addr = if let Some(swapped_entry) = self.swapped.remove(&key) {
            swapped_entry.virtual_addr
        } else {
            let addr = self.next_virtual_addr;
            self.next_virtual_addr = addr
                .checked_add(self.tile_bytes as u64)
                .ok_or(DrawingCoreError::VirtualAddressSpaceExhausted)?;
            addr
        };

        self.ensure_room_for_one_more()?;
        self.resident.insert(
            key,
            ResidentTileEntry {
                virtual_addr,
                last_access_tick: self.tick,
                pixels: pixels.to_vec(),
            },
        );
        Ok(virtual_addr)
    }

    /// 타일 RGBA 데이터를 조회한다. 스왑아웃된 타일은 무손실 복원하여 자동 스왑인한다.
    pub fn read_tile(&mut self, key: TileKey) -> Result<Option<&[u8]>, DrawingCoreError> {
        self.tick = self.tick.saturating_add(1);
        if let Some(entry) = self.resident.get_mut(&key) {
            self.cache_hits += 1;
            entry.last_access_tick = self.tick;
            return Ok(self.resident.get(&key).map(|e| e.pixels.as_slice()));
        }

        if let Some(swapped_entry) = self.swapped.remove(&key) {
            self.cache_misses += 1;
            let pixels = decompress_tile_rle(&swapped_entry.compressed_rle, self.tile_bytes)?;
            if let Err(err) = self.ensure_room_for_one_more() {
                // 롤백: 스왑인 실패 시 스왑 백킹 엔트리 복원
                self.swapped.insert(key, swapped_entry);
                return Err(err);
            }
            self.swap_ins += 1;
            self.resident.insert(
                key,
                ResidentTileEntry {
                    virtual_addr: swapped_entry.virtual_addr,
                    last_access_tick: self.tick,
                    pixels,
                },
            );
            return Ok(self.resident.get(&key).map(|e| e.pixels.as_slice()));
        }

        self.cache_misses += 1;
        Ok(None)
    }

    /// 특정 타일의 현재 상주 상태를 조회한다.
    #[must_use]
    pub fn tile_state(&self, key: TileKey) -> Option<TileResidencyState> {
        if let Some(e) = self.resident.get(&key) {
            return Some(TileResidencyState::Resident {
                virtual_addr: e.virtual_addr,
                last_access_tick: e.last_access_tick,
            });
        }
        self.swapped
            .get(&key)
            .map(|e| TileResidencyState::SwappedOut {
                virtual_addr: e.virtual_addr,
                compressed_bytes: e.compressed_rle.len(),
            })
    }

    /// 현재 스와퍼 통계 스냅샷을 반환한다.
    #[must_use]
    pub fn stats(&self) -> SwapperStats {
        SwapperStats {
            resident_tiles: self.resident.len(),
            swapped_out_tiles: self.swapped.len(),
            resident_bytes: self.resident_bytes(),
            budget_bytes: self.budget_bytes,
            next_virtual_addr: self.next_virtual_addr,
            swap_outs: self.swap_outs,
            swap_ins: self.swap_ins,
            cache_hits: self.cache_hits,
            cache_misses: self.cache_misses,
        }
    }
}
