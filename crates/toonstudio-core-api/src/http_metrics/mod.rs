//! 고정 경로별 1분 집계. 요청 스레드는 네트워크나 로그 입출력을 하지 않는다.
mod routes;
use crate::http_types::{HttpMethod, HttpRequest};
use serde_json::json;
use std::cell::Cell;
use std::collections::{BTreeMap, HashMap};
use std::io::Write;
use std::sync::{mpsc, LazyLock, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
struct Key {
    method: &'static str,
    path: &'static str,
    lane: &'static str,
    status: u16,
}

#[derive(Default)]
struct Window {
    us: BTreeMap<u64, u64>,
    count: u64,
    sum: u64,
    maximum: u64,
    write_errors: u64,
    received: u64,
    sent: u64,
}

impl Window {
    fn add(&mut self, elapsed: Duration, failed: bool, received: u64, sent: u64) {
        let us = elapsed.as_micros().min(u64::MAX as u128) as u64;
        // 2배 구간마다 8개 버킷. 경계에 올림하고 실제 최댓값도 보존한다.
        let step = 1 << us.checked_ilog2().unwrap_or(0).saturating_sub(3);
        let ceiling = us.div_ceil(step).saturating_mul(step);
        *self.us.entry(ceiling).or_default() += 1;
        self.count += 1;
        self.sum = self.sum.saturating_add(us);
        self.maximum = self.maximum.max(us);
        self.write_errors += u64::from(failed);
        self.received += received;
        self.sent += sent;
    }
    fn percentile(&self, pct: u64) -> u64 {
        let rank = (self.count * pct).div_ceil(100);
        let mut seen = 0;
        for (&ceiling, &n) in &self.us {
            seen += n;
            if seen >= rank {
                return ceiling.min(self.maximum);
            }
        }
        self.maximum
    }
}

static WINDOWS: LazyLock<Mutex<HashMap<Key, Window>>> = LazyLock::new(Default::default);
static ENABLED: LazyLock<bool> =
    LazyLock::new(|| std::env::var("CORE_API_METRICS_DISABLED").as_deref() != Ok("true"));

fn record(mut key: Key, elapsed: Duration, failed: bool, received: u64, sent: u64) {
    if !*ENABLED {
        return;
    }
    if let Ok(mut windows) = WINDOWS.lock() {
        if windows.len() >= 8192 && !windows.contains_key(&key) {
            key = Key {
                method: "-",
                path: "/overflow",
                lane: key.lane,
                status: 0,
            };
        }
        windows
            .entry(key)
            .or_default()
            .add(elapsed, failed, received, sent);
    }
}

fn flush() {
    let Ok(mut lock) = WINDOWS.lock() else { return };
    let batch = std::mem::take(&mut *lock);
    drop(lock);
    let end = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let sha = std::env::var("RELEASE_SHA")
        .ok()
        .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()));
    for (key, w) in batch {
        let row = json!({
            "event":"core_api_latency","end":end,"release":sha,"lane":key.lane,
            "method":key.method,"route":key.path,"count":w.count,"status":key.status,
            "writeErrors":w.write_errors,"receivedBytes":w.received,"sentBytes":w.sent,
            "p50Us":w.percentile(50),"p95Us":w.percentile(95),"p99Us":w.percentile(99),
            "sumUs":w.sum,"maxUs":w.maximum,"bucketsUs":w.us,
        });
        if writeln!(std::io::stdout().lock(), "{row}").is_err() {
            eprintln!("core_api_metrics_output_failed");
            break;
        }
    }
}

pub struct Reporter {
    done: mpsc::Sender<()>,
    thread: Option<thread::JoinHandle<()>>,
}
pub fn start() -> Option<Reporter> {
    if !*ENABLED {
        return None;
    }
    let (done, rx) = mpsc::channel();
    let thread = thread::Builder::new()
        .name("api-metrics".into())
        .spawn(move || {
            while matches!(
                rx.recv_timeout(Duration::from_secs(60)),
                Err(mpsc::RecvTimeoutError::Timeout)
            ) {
                flush();
            }
            flush();
        })
        .map_err(|_| eprintln!("core_api_metrics_start_failed"))
        .ok()?;
    Some(Reporter {
        done,
        thread: Some(thread),
    })
}
impl Drop for Reporter {
    fn drop(&mut self) {
        let _ = self.done.send(());
        if let Some(handle) = self.thread.take() {
            if handle.join().is_err() {
                eprintln!("core_api_metrics_thread_failed");
            }
        }
    }
}

#[derive(Clone, Copy)]
struct Request {
    key: Key,
    started: Instant,
    received: u64,
    stream_bytes: u64,
}

// std::net 워커가 한 번에 한 요청만 동기 처리한다. 연결·유휴 시간은 요청에 포함하지 않는다.
thread_local! { static CURRENT: Cell<Option<Request>> = const { Cell::new(None) }; }

pub(crate) struct Guard;
pub(crate) fn begin(req: &HttpRequest, started: Instant) -> Guard {
    if *ENABLED {
        let method = match req.method {
            HttpMethod::Get => "GET",
            HttpMethod::Head => "HEAD",
            HttpMethod::Post => "POST",
            HttpMethod::Put => "PUT",
            HttpMethod::Delete => "DELETE",
            HttpMethod::Patch => "PATCH",
            HttpMethod::Options => "OPTIONS",
            HttpMethod::Other(_) => "OTHER",
        };
        let key = Key {
            method,
            path: routes::template(method, &req.normalized_lower_path, &req.raw_target),
            lane: "rust",
            status: 0,
        };
        CURRENT.set(Some(Request {
            key,
            started,
            received: req.body.len() as u64,
            stream_bytes: 0,
        }));
    }
    Guard
}
impl Drop for Guard {
    fn drop(&mut self) {
        // 처리 도중 unwind되거나 응답하지 못한 연결도 누락하지 않는다.
        finish(0, true, 0);
    }
}
pub(crate) fn lane(lane: &'static str) {
    if let Some(mut req) = CURRENT.get() {
        req.key.lane = lane;
        CURRENT.set(Some(req));
    }
}
// 첫 비어 있지 않은 프레임을 전송한 시각과 완료된 프레임의 본문 크기만 집계한다.
pub(crate) fn streamed(bytes: usize) {
    if bytes == 0 {
        return;
    }
    if let Some(mut req) = CURRENT.get() {
        if req.stream_bytes == 0 {
            record(
                Key {
                    lane: "sse_first_frame",
                    ..req.key
                },
                req.started.elapsed(),
                false,
                0,
                0,
            );
        }
        req.stream_bytes = req.stream_bytes.saturating_add(bytes as u64);
        CURRENT.set(Some(req));
    }
}
pub(crate) fn finish(status: u16, failed: bool, sent: u64) {
    if let Some(req) = CURRENT.take() {
        record(
            Key { status, ..req.key },
            req.started.elapsed(),
            failed,
            req.received,
            sent.saturating_add(req.stream_bytes),
        );
    }
}
pub(crate) fn boundary(lane: &'static str, elapsed: Duration, status: u16, failed: bool) {
    record(
        Key {
            method: "-",
            path: "-",
            lane,
            status,
        },
        elapsed,
        failed,
        0,
        0,
    );
}
pub(crate) struct Stage(&'static str, Instant);
pub(crate) fn stage(name: &'static str) -> Stage {
    Stage(name, Instant::now())
}
impl Drop for Stage {
    fn drop(&mut self) {
        if let Some(req) = CURRENT.get() {
            record(
                Key {
                    lane: self.0,
                    ..req.key
                },
                self.1.elapsed(),
                false,
                0,
                0,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn histogram_is_bounded_and_preserves_counts() {
        let mut w = Window::default();
        for i in 1..=100 {
            w.add(Duration::from_micros(i), i == 1, 3, 4);
        }
        assert_eq!(
            (
                w.count,
                w.sum,
                w.maximum,
                w.write_errors,
                w.received,
                w.sent
            ),
            (100, 5050, 100, 1, 300, 400)
        );
        assert_eq!(w.us.values().sum::<u64>(), 100);
        assert!(w.us.len() < 100);
        assert_eq!(
            (w.percentile(50), w.percentile(95), w.percentile(99)),
            (52, 96, 100)
        );
    }
}
