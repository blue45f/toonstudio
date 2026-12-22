//! 외부 의존성 0개·`#![deny(unsafe_code)]` 기반 `std::thread::scope` 멀티코어 Work-Stealing 병렬 맵 풀.
//!
//! - `std::thread::scope`, `std::thread::available_parallelism()`, `std::sync::atomic::{AtomicUsize, Ordering}`만 사용해
//!   락(Mutex) 경합 없이 유휴 워커가 다음 작업 인덱스를 동적으로 가져가는(Work-Stealing) 결정론적 병렬 맵을 제공한다.
//! - 작은 배치나 단일 스레드 환경은 스레드 생성 오버헤드 없이 호출 스레드에서 즉시 인라인 실행한다.
//! - 다중 코어 실행 중에도 출력 벡터는 입력 인덱스(`0..items.len()`) 순서로 복원되며,
//!   오류 발생 시에도 가장 낮은 입력 인덱스의 오류를 결정론적으로 반환한다.

#![deny(unsafe_code)]

use std::any::Any;
use std::num::NonZeroUsize;
use std::panic;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

/// 멀티코어 병렬 작업 디스패치 계획 요약.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParallelDispatchPlan {
    pub hardware_threads: usize,
    pub worker_threads: usize,
    pub inline_serial: bool,
}

struct WorkerOutcome<R, E> {
    completed: Vec<(usize, R)>,
    earliest_error: Option<(usize, E)>,
}

/// 현재 호스트에서 사용 가능한 논리 CPU 스레드 수를 반환한다(최소 1).
#[must_use]
pub fn hardware_thread_count() -> usize {
    thread::available_parallelism()
        .map(NonZeroUsize::get)
        .unwrap_or(1)
        .max(1)
}

/// 입력 항목 수와 스레드 상한을 바탕으로 인라인/멀티코어 실행 계획을 결정한다.
///
/// 다중 항목 입력의 워커 수는 항상 `1..=min(item_count, hardware_threads)` 범위로 제한된다.
#[must_use]
pub fn plan_parallel_dispatch(
    item_count: usize,
    max_workers: Option<usize>,
    min_items_for_parallel: usize,
) -> ParallelDispatchPlan {
    let hardware_threads = hardware_thread_count();
    let min_items = min_items_for_parallel.max(2);
    if item_count < min_items {
        return ParallelDispatchPlan {
            hardware_threads,
            worker_threads: item_count.min(1),
            inline_serial: true,
        };
    }
    let worker_cap = max_workers.map_or(hardware_threads, |limit| limit.clamp(1, hardware_threads));
    let worker_threads = item_count.min(worker_cap).max(1);
    ParallelDispatchPlan {
        hardware_threads,
        worker_threads,
        inline_serial: worker_threads <= 1,
    }
}

fn run_stealing_worker<T, R, E, F>(
    items: &[T],
    next_index: &AtomicUsize,
    earliest_error_idx: &AtomicUsize,
    per_worker_cap: usize,
    f: &F,
) -> WorkerOutcome<R, E>
where
    T: Sync,
    F: Fn(&T) -> Result<R, E> + Sync,
{
    let mut completed = Vec::with_capacity(per_worker_cap);
    let mut earliest_error: Option<(usize, E)> = None;
    loop {
        let idx = next_index.fetch_add(1, Ordering::Relaxed);
        if idx >= items.len() {
            break;
        }
        if idx >= earliest_error_idx.load(Ordering::Relaxed) {
            break;
        }
        match f(&items[idx]) {
            Ok(value) => completed.push((idx, value)),
            Err(err) => {
                earliest_error_idx.fetch_min(idx, Ordering::Relaxed);
                if earliest_error
                    .as_ref()
                    .is_none_or(|(prev_idx, _)| idx < *prev_idx)
                {
                    earliest_error = Some((idx, err));
                }
                break;
            }
        }
    }
    WorkerOutcome {
        completed,
        earliest_error,
    }
}

/// 가용 CPU 코어 전체를 활용해 Work-Stealing 병렬 맵을 수행하고 입력 인덱스 순서대로 결과를 반환한다.
pub fn parallel_map_deterministic<T, R, E, F>(items: &[T], f: F) -> Result<Vec<R>, E>
where
    T: Sync,
    R: Send,
    E: Send,
    F: Fn(&T) -> Result<R, E> + Sync,
{
    parallel_map_deterministic_with_limit(items, None, f)
}

/// 최대 워커 스레드 상한을 지정해 Work-Stealing 병렬 맵을 수행하고 입력 인덱스 순서대로 결과를 반환한다.
///
/// - 항목 수가 0~1개이거나 실효 워커 수가 1 이하이면 스레드를 생성하지 않고 즉시 인라인 실행한다.
/// - 호출 스레드 자신이 워커 0으로 참여해 OS 스레드 생성 비용을 1개 줄이며,
///   OS가 추가 스레드 생성을 거부하더라도 이미 생성된 워커와 호출 스레드가 남은 작업을 안전하게 완료한다.
pub fn parallel_map_deterministic_with_limit<T, R, E, F>(
    items: &[T],
    max_workers: Option<usize>,
    f: F,
) -> Result<Vec<R>, E>
where
    T: Sync,
    R: Send,
    E: Send,
    F: Fn(&T) -> Result<R, E> + Sync,
{
    if items.is_empty() {
        return Ok(Vec::new());
    }
    let plan = plan_parallel_dispatch(items.len(), max_workers, 2);
    if plan.inline_serial {
        let mut results = Vec::with_capacity(items.len());
        for item in items {
            results.push(f(item)?);
        }
        return Ok(results);
    }

    let worker_count = plan.worker_threads;
    let next_index = AtomicUsize::new(0);
    let earliest_error_idx = AtomicUsize::new(usize::MAX);
    let per_worker_cap = (items.len() / worker_count).saturating_add(2);

    let mut outcomes = thread::scope(|scope| {
        let mut handles = Vec::with_capacity(worker_count.saturating_sub(1));
        for worker_idx in 1..worker_count {
            let next_ref = &next_index;
            let err_ref = &earliest_error_idx;
            let f_ref = &f;
            let spawned = thread::Builder::new()
                .name(format!("ts-batch3d-w{worker_idx}"))
                .spawn_scoped(scope, move || {
                    run_stealing_worker(items, next_ref, err_ref, per_worker_cap, f_ref)
                });
            match spawned {
                Ok(handle) => handles.push(handle),
                Err(_) => break,
            }
        }

        let main_outcome =
            run_stealing_worker(items, &next_index, &earliest_error_idx, per_worker_cap, &f);

        let mut collected = Vec::with_capacity(handles.len() + 1);
        collected.push(main_outcome);
        let mut first_panic: Option<Box<dyn Any + Send>> = None;
        for handle in handles {
            match handle.join() {
                Ok(outcome) => collected.push(outcome),
                Err(payload) => {
                    if first_panic.is_none() {
                        first_panic = Some(payload);
                    }
                }
            }
        }
        if let Some(payload) = first_panic {
            panic::resume_unwind(payload);
        }
        collected
    });

    let mut best_error: Option<(usize, E)> = None;
    for outcome in &mut outcomes {
        if let Some((idx, err)) = outcome.earliest_error.take() {
            if best_error
                .as_ref()
                .is_none_or(|(prev_idx, _)| idx < *prev_idx)
            {
                best_error = Some((idx, err));
            }
        }
    }
    if let Some((_, err)) = best_error {
        return Err(err);
    }

    let mut ordered: Vec<Option<R>> = Vec::with_capacity(items.len());
    ordered.resize_with(items.len(), || None);
    for outcome in outcomes {
        for (idx, value) in outcome.completed {
            ordered[idx] = Some(value);
        }
    }
    let result: Vec<R> = ordered.into_iter().flatten().collect();
    debug_assert_eq!(result.len(), items.len());
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug, PartialEq, Eq)]
    struct NonCloneResult {
        index: usize,
        checksum: u64,
    }

    fn mix_work(seed: usize, rounds: usize) -> u64 {
        let mut acc = (seed as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0xA5A5_5A5A;
        for step in 0..rounds {
            acc = acc
                .rotate_left(13)
                .wrapping_mul(0xBF58_476D_1CE4_E5B9)
                .wrapping_add(step as u64 + 1);
        }
        acc
    }

    #[test]
    fn small_batches_plan_inline_and_clamp_workers_to_available_parallelism() {
        let hw = hardware_thread_count();
        assert!(hw >= 1);

        let empty_plan = plan_parallel_dispatch(0, None, 2);
        assert!(empty_plan.inline_serial);
        assert_eq!(empty_plan.worker_threads, 0);

        let single_plan = plan_parallel_dispatch(1, None, 2);
        assert!(single_plan.inline_serial);
        assert_eq!(single_plan.worker_threads, 1);

        let limited_plan = plan_parallel_dispatch(32, Some(1), 2);
        assert!(limited_plan.inline_serial);
        assert_eq!(limited_plan.worker_threads, 1);

        let multi_plan = plan_parallel_dispatch(64, None, 2);
        assert_eq!(multi_plan.worker_threads, 64usize.min(hw));
        assert_eq!(multi_plan.inline_serial, hw <= 1);

        let empty: Vec<u32> = parallel_map_deterministic::<u32, u32, &'static str, _>(&[], |&x| {
            Ok(x * 2)
        })
        .expect("빈 입력");
        assert!(empty.is_empty());

        let single = parallel_map_deterministic::<u32, u32, &'static str, _>(&[42], |&x| {
            Ok(x + 1)
        })
        .expect("단일 항목 인라인 실행");
        assert_eq!(single, vec![43]);
    }

    #[test]
    fn work_stealing_preserves_exact_input_order_under_skewed_workloads() {
        let inputs: Vec<(usize, usize)> = (0..64usize)
            .map(|idx| {
                let rounds = if idx.is_multiple_of(7) {
                    4_000
                } else if idx.is_multiple_of(3) {
                    900
                } else {
                    40
                };
                (idx, rounds)
            })
            .collect();

        let serial = parallel_map_deterministic_with_limit::<_, _, &'static str, _>(
            &inputs,
            Some(1),
            |&(idx, rounds)| {
                Ok(NonCloneResult {
                    index: idx,
                    checksum: mix_work(idx, rounds),
                })
            },
        )
        .expect("단일 스레드 기준");

        let parallel =
            parallel_map_deterministic::<_, _, &'static str, _>(&inputs, |&(idx, rounds)| {
                Ok(NonCloneResult {
                    index: idx,
                    checksum: mix_work(idx, rounds),
                })
            })
            .expect("멀티코어 실행");

        assert_eq!(parallel.len(), inputs.len());
        assert_eq!(parallel, serial);
        for (expected_idx, item) in parallel.iter().enumerate() {
            assert_eq!(item.index, expected_idx);
        }
    }

    #[test]
    fn concurrent_errors_return_lowest_index_error_deterministically() {
        let items: Vec<usize> = (0..32).collect();
        for _ in 0..8 {
            let err = parallel_map_deterministic(&items, |&idx| {
                // 더 빠른 뒷 인덱스가 먼저 실패하더라도 가장 낮은 실패 인덱스(5)가 반환되어야 한다.
                if idx == 5 {
                    let _ = mix_work(idx, 3_500);
                    return Err(idx);
                }
                if idx == 11 || idx == 23 {
                    return Err(idx);
                }
                Ok(mix_work(idx, 200))
            })
            .expect_err("오류 전파 검증");
            assert_eq!(err, 5);
        }
    }
}
