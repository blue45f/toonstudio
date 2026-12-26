#![forbid(unsafe_code)]
//! 힙 할당 없이 JSON 직렬화 바이트 상한을 즉시 판정하는 `std::io::Write` 카운터.

use std::io;

use serde::Serialize;

pub(crate) struct LimitedByteCounter {
    count: usize,
    limit: usize,
}

impl LimitedByteCounter {
    pub(crate) const fn new(limit: usize) -> Self {
        Self { count: 0, limit }
    }
}

impl io::Write for LimitedByteCounter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let next = self
            .count
            .checked_add(buf.len())
            .filter(|&n| n <= self.limit)
            .ok_or_else(|| io::Error::other("json byte limit exceeded"))?;
        self.count = next;
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub(crate) fn json_within_byte_limit<T: Serialize + ?Sized>(value: &T, limit: usize) -> bool {
    let mut counter = LimitedByteCounter::new(limit);
    serde_json::to_writer(&mut counter, value).is_ok()
}
