#![forbid(unsafe_code)]
//! WAL·PITR 타임라인 식별자 생성.

pub fn generate_timeline_id() -> [u8; 16] {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQ: AtomicU64 = AtomicU64::new(1);
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    let mut h1 = RandomState::new().build_hasher();
    h1.write_u64(n);
    h1.write_u64(crate::txn_clock::current_wall_epoch_ms());
    let a = h1.finish().to_le_bytes();
    let mut h2 = RandomState::new().build_hasher();
    h2.write_u64(n.wrapping_mul(0x9E37_79B9_7F4A_7C15));
    let b = h2.finish().to_le_bytes();
    let mut out = [0u8; 16];
    out[..8].copy_from_slice(&a);
    out[8..].copy_from_slice(&b);
    out
}
