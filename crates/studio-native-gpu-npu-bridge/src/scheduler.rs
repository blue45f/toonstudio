//! Zero-Copy 링버퍼 프레임 스케줄러, GPU/NPU 백엔드 우선순위 선택기 및 지연 시간 히스토그램.
//!
//! - 힙 재할당 없는 고정 슬롯 링버퍼로 Zero-Copy 공유 메모리 프레임을 추적한다.
//! - 6대 벤더 프로브와 열·배터리 압력 수준에 따라 Metal/Vulkan/D3D12/WebGPU 및 NPU 우선순위를 계산한다.
//! - 고정 버킷 히스토그램으로 p50/p95/p99 및 프레임 예산 초과율(ppm)을 즉시 집계한다.

use crate::ipc_protocol::SharedMemoryHandleMeta;
use crate::vendors::{
    negotiate_native_bridge_session, GraphicsBackend, HostHardwareProbe, HostOs, NpuBackend,
    ZeroCopyTransport,
};
use crate::BridgeError;

pub const HISTOGRAM_BUCKET_UPPER_US: [u32; 15] = [
    250, 500, 1_000, 2_000, 4_000, 6_000, 8_333, 11_111, 16_667, 25_000, 33_333, 50_000, 75_000,
    100_000, 250_000,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThermalPressureTier {
    Nominal,
    Fair,
    Serious,
    Critical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RingSlotState {
    Free,
    Reserved,
    InFlightGpu,
    Completed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RingSlot {
    pub index: usize,
    pub state: RingSlotState,
    pub generation: u64,
    pub sequence: u64,
    pub shm: SharedMemoryHandleMeta,
    pub submit_timestamp_us: u64,
    pub deadline_us: u64,
    pub completed_timestamp_us: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RingAcquireRejectReason {
    BackpressureRingFull,
    InvalidSequenceRegression,
    InvalidSharedMemory,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RingSchedulerStats {
    pub capacity: usize,
    pub free_slots: usize,
    pub reserved_slots: usize,
    pub in_flight_slots: usize,
    pub completed_slots: usize,
    pub total_acquired: u64,
    pub total_completed: u64,
    pub total_dropped_deadline: u64,
    pub total_backpressure_rejects: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameCompletionReport {
    pub slot_index: usize,
    pub sequence: u64,
    pub latency_us: u32,
    pub missed_deadline: bool,
}

/// 프레임별 추가 힙 할당 없이 Zero-Copy 공유 메모리 슬롯을 순환 스케줄링한다.
#[derive(Debug, Clone)]
pub struct ZeroCopyRingScheduler {
    slots: Vec<RingSlot>,
    next_cursor: usize,
    last_sequence: u64,
    total_acquired: u64,
    total_completed: u64,
    total_dropped_deadline: u64,
    total_backpressure_rejects: u64,
}

impl ZeroCopyRingScheduler {
    pub fn new(capacity: usize) -> Self {
        let cap = capacity.clamp(2, 64);
        let mut slots = Vec::with_capacity(cap);
        for index in 0..cap {
            slots.push(RingSlot {
                index,
                state: RingSlotState::Free,
                generation: 0,
                sequence: 0,
                shm: SharedMemoryHandleMeta::default(),
                submit_timestamp_us: 0,
                deadline_us: 0,
                completed_timestamp_us: 0,
            });
        }
        Self {
            slots,
            next_cursor: 0,
            last_sequence: 0,
            total_acquired: 0,
            total_completed: 0,
            total_dropped_deadline: 0,
            total_backpressure_rejects: 0,
        }
    }

    pub fn sweep_expired(&mut self, now_us: u64) -> usize {
        let mut dropped = 0usize;
        for slot in &mut self.slots {
            if matches!(
                slot.state,
                RingSlotState::Reserved | RingSlotState::InFlightGpu
            ) && slot.deadline_us > 0
                && now_us > slot.deadline_us
            {
                slot.state = RingSlotState::Free;
                slot.generation = slot.generation.saturating_add(1);
                dropped += 1;
                self.total_dropped_deadline = self.total_dropped_deadline.saturating_add(1);
            }
        }
        dropped
    }

    pub fn try_acquire_slot(
        &mut self,
        sequence: u64,
        shm: SharedMemoryHandleMeta,
        now_us: u64,
        frame_budget_us: u32,
    ) -> Result<usize, RingAcquireRejectReason> {
        if sequence == 0 || sequence <= self.last_sequence {
            return Err(RingAcquireRejectReason::InvalidSequenceRegression);
        }
        if shm.validate(true).is_err() {
            return Err(RingAcquireRejectReason::InvalidSharedMemory);
        }

        let _ = self.sweep_expired(now_us);
        let cap = self.slots.len();
        for offset in 0..cap {
            let idx = (self.next_cursor + offset) % cap;
            if self.slots[idx].state == RingSlotState::Free {
                let budget = (frame_budget_us.max(100)) as u64;
                let slot = &mut self.slots[idx];
                slot.state = RingSlotState::Reserved;
                slot.generation = slot.generation.saturating_add(1);
                slot.sequence = sequence;
                slot.shm = shm;
                slot.submit_timestamp_us = now_us;
                slot.deadline_us = now_us.saturating_add(budget);
                slot.completed_timestamp_us = 0;
                self.last_sequence = sequence;
                self.next_cursor = (idx + 1) % cap;
                self.total_acquired = self.total_acquired.saturating_add(1);
                return Ok(idx);
            }
        }

        self.total_backpressure_rejects = self.total_backpressure_rejects.saturating_add(1);
        Err(RingAcquireRejectReason::BackpressureRingFull)
    }

    pub fn mark_submitted_gpu(
        &mut self,
        slot_index: usize,
        sequence: u64,
    ) -> Result<(), BridgeError> {
        let slot = self
            .slots
            .get_mut(slot_index)
            .ok_or(BridgeError::InvalidSequenceNumber { sequence })?;
        if slot.state != RingSlotState::Reserved || slot.sequence != sequence {
            return Err(BridgeError::InvalidSequenceNumber { sequence });
        }
        slot.state = RingSlotState::InFlightGpu;
        Ok(())
    }

    pub fn complete_slot(
        &mut self,
        slot_index: usize,
        sequence: u64,
        now_us: u64,
        budget_us: u32,
        histogram: &mut LatencyHistogram,
    ) -> Result<FrameCompletionReport, BridgeError> {
        let slot = self
            .slots
            .get_mut(slot_index)
            .ok_or(BridgeError::InvalidSequenceNumber { sequence })?;
        if !matches!(
            slot.state,
            RingSlotState::Reserved | RingSlotState::InFlightGpu
        ) || slot.sequence != sequence
        {
            return Err(BridgeError::InvalidSequenceNumber { sequence });
        }
        let elapsed = now_us.saturating_sub(slot.submit_timestamp_us);
        let latency_us = elapsed.min(u32::MAX as u64) as u32;
        let missed_deadline = slot.deadline_us > 0 && now_us > slot.deadline_us;

        slot.state = RingSlotState::Completed;
        slot.completed_timestamp_us = now_us;
        self.total_completed = self.total_completed.saturating_add(1);
        histogram.record(latency_us, budget_us.max(1));

        Ok(FrameCompletionReport {
            slot_index,
            sequence,
            latency_us,
            missed_deadline,
        })
    }

    pub fn reclaim_presented_slot(
        &mut self,
        slot_index: usize,
        sequence: u64,
    ) -> Result<(), BridgeError> {
        let slot = self
            .slots
            .get_mut(slot_index)
            .ok_or(BridgeError::InvalidSequenceNumber { sequence })?;
        if slot.state != RingSlotState::Completed || slot.sequence != sequence {
            return Err(BridgeError::InvalidSequenceNumber { sequence });
        }
        slot.state = RingSlotState::Free;
        slot.generation = slot.generation.saturating_add(1);
        Ok(())
    }

    pub fn stats(&self) -> RingSchedulerStats {
        let mut free_slots = 0usize;
        let mut reserved_slots = 0usize;
        let mut in_flight_slots = 0usize;
        let mut completed_slots = 0usize;
        for slot in &self.slots {
            match slot.state {
                RingSlotState::Free => free_slots += 1,
                RingSlotState::Reserved => reserved_slots += 1,
                RingSlotState::InFlightGpu => in_flight_slots += 1,
                RingSlotState::Completed => completed_slots += 1,
            }
        }
        RingSchedulerStats {
            capacity: self.slots.len(),
            free_slots,
            reserved_slots,
            in_flight_slots,
            completed_slots,
            total_acquired: self.total_acquired,
            total_completed: self.total_completed,
            total_dropped_deadline: self.total_dropped_deadline,
            total_backpressure_rejects: self.total_backpressure_rejects,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LatencyHistogramSnapshot {
    pub sample_count: u64,
    pub overrun_count: u64,
    pub overrun_ratio_ppm: u32,
    pub min_us: u32,
    pub max_us: u32,
    pub mean_us: u32,
    pub p50_us: u32,
    pub p95_us: u32,
    pub p99_us: u32,
    pub buckets: [u64; 16],
}

/// 16구간 로그-선형 고정 버킷 마이크로초 지연 시간 히스토그램.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LatencyHistogram {
    buckets: [u64; 16],
    sample_count: u64,
    overrun_count: u64,
    min_us: u32,
    max_us: u32,
    sum_us: u128,
}

impl Default for LatencyHistogram {
    fn default() -> Self {
        Self::new()
    }
}

impl LatencyHistogram {
    pub const fn new() -> Self {
        Self {
            buckets: [0; 16],
            sample_count: 0,
            overrun_count: 0,
            min_us: u32::MAX,
            max_us: 0,
            sum_us: 0,
        }
    }

    pub fn record(&mut self, latency_us: u32, frame_budget_us: u32) {
        let mut bucket_idx = HISTOGRAM_BUCKET_UPPER_US.len();
        for (idx, &upper) in HISTOGRAM_BUCKET_UPPER_US.iter().enumerate() {
            if latency_us <= upper {
                bucket_idx = idx;
                break;
            }
        }
        self.buckets[bucket_idx] = self.buckets[bucket_idx].saturating_add(1);
        self.sample_count = self.sample_count.saturating_add(1);
        if latency_us > frame_budget_us {
            self.overrun_count = self.overrun_count.saturating_add(1);
        }
        if latency_us < self.min_us {
            self.min_us = latency_us;
        }
        if latency_us > self.max_us {
            self.max_us = latency_us;
        }
        self.sum_us = self.sum_us.saturating_add(latency_us as u128);
    }

    pub fn percentile_us(&self, permille: u32) -> u32 {
        if self.sample_count == 0 {
            return 0;
        }
        let clamped = permille.clamp(1, 1000) as u128;
        let target_rank = ((self.sample_count as u128) * clamped).div_ceil(1000);
        let mut cumulative = 0u128;
        for (idx, &count) in self.buckets.iter().enumerate() {
            cumulative += count as u128;
            if cumulative >= target_rank {
                return if idx < HISTOGRAM_BUCKET_UPPER_US.len() {
                    HISTOGRAM_BUCKET_UPPER_US[idx]
                        .min(self.max_us.max(HISTOGRAM_BUCKET_UPPER_US[idx]))
                } else {
                    self.max_us
                };
            }
        }
        self.max_us
    }

    pub fn snapshot(&self) -> LatencyHistogramSnapshot {
        let overrun_ratio_ppm = if self.sample_count == 0 {
            0
        } else {
            (((self.overrun_count as u128) * 1_000_000) / (self.sample_count as u128)) as u32
        };
        let mean_us = if self.sample_count == 0 {
            0
        } else {
            (self.sum_us / (self.sample_count as u128)).min(u32::MAX as u128) as u32
        };
        LatencyHistogramSnapshot {
            sample_count: self.sample_count,
            overrun_count: self.overrun_count,
            overrun_ratio_ppm,
            min_us: if self.sample_count == 0 {
                0
            } else {
                self.min_us
            },
            max_us: self.max_us,
            mean_us,
            p50_us: self.percentile_us(500),
            p95_us: self.percentile_us(950),
            p99_us: self.percentile_us(990),
            buckets: self.buckets,
        }
    }

    pub fn reset(&mut self) {
        *self = Self::new();
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackendPriorityInput {
    pub thermal_pressure: ThermalPressureTier,
    pub battery_saver: bool,
    pub prefer_npu_offload: bool,
}

impl Default for BackendPriorityInput {
    fn default() -> Self {
        Self {
            thermal_pressure: ThermalPressureTier::Nominal,
            battery_saver: false,
            prefer_npu_offload: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScoredGpuBackend {
    pub backend: GraphicsBackend,
    pub score: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScoredNpuBackend {
    pub backend: NpuBackend,
    pub score: u16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackendPriorityPlan {
    pub ordered_gpu_backends: Vec<ScoredGpuBackend>,
    pub ordered_npu_backends: Vec<ScoredNpuBackend>,
    pub selected_gpu: GraphicsBackend,
    pub selected_npu: NpuBackend,
    pub selected_zero_copy: ZeroCopyTransport,
    pub fallback_reason: Option<String>,
}

/// 호스트 하드웨어 프로브와 열·전력 제약을 종합해 GPU/NPU 백엔드 우선순위 목록을 산출한다.
pub fn select_backend_priority_plan(
    probe: &HostHardwareProbe,
    policy: BackendPriorityInput,
) -> Result<BackendPriorityPlan, BridgeError> {
    let session = negotiate_native_bridge_session(probe)?;
    let mut gpu_candidates: Vec<ScoredGpuBackend> = Vec::with_capacity(4);

    if probe.os == HostOs::BrowserSandbox {
        gpu_candidates.push(ScoredGpuBackend {
            backend: GraphicsBackend::WebGpuWgsl,
            score: 100,
        });
    } else {
        match probe.os {
            HostOs::MacOs | HostOs::Ios => {
                if probe.supports_metal3 {
                    gpu_candidates.push(ScoredGpuBackend {
                        backend: GraphicsBackend::Metal3,
                        score: if probe.unified_memory { 100 } else { 94 },
                    });
                }
                gpu_candidates.push(ScoredGpuBackend {
                    backend: GraphicsBackend::WebGpuWgsl,
                    score: 72,
                });
            }
            HostOs::Windows => {
                gpu_candidates.push(ScoredGpuBackend {
                    backend: GraphicsBackend::DirectX12,
                    score: 96,
                });
                gpu_candidates.push(ScoredGpuBackend {
                    backend: GraphicsBackend::Vulkan13,
                    score: 90,
                });
                gpu_candidates.push(ScoredGpuBackend {
                    backend: GraphicsBackend::WebGpuWgsl,
                    score: 70,
                });
            }
            HostOs::Linux | HostOs::Android => {
                gpu_candidates.push(ScoredGpuBackend {
                    backend: GraphicsBackend::Vulkan13,
                    score: 96,
                });
                gpu_candidates.push(ScoredGpuBackend {
                    backend: GraphicsBackend::WebGpuWgsl,
                    score: 72,
                });
            }
            HostOs::BrowserSandbox => unreachable!(),
        }
    }

    let mut fallback_reason = session.fallback_reason.clone();
    if policy.thermal_pressure == ThermalPressureTier::Critical {
        // 치명적 발열 상태에서는 WebGPU 저전력 폴백 점수를 상향해 GPU 부하를 낮춘다.
        for item in &mut gpu_candidates {
            if item.backend == GraphicsBackend::WebGpuWgsl {
                item.score = item.score.saturating_add(40);
            } else {
                item.score = item.score.saturating_sub(35);
            }
        }
        fallback_reason.get_or_insert_with(|| {
            String::from("열 압력(Critical) 감지로 WebGPU 저전력 폴백을 최우선으로 전환했어요.")
        });
    } else if policy.battery_saver && policy.thermal_pressure == ThermalPressureTier::Serious {
        fallback_reason.get_or_insert_with(|| {
            String::from("절전·고발열 상태여서 경량 프레임 스케줄링 모드로 낮춰 유지해요.")
        });
    }

    gpu_candidates.sort_by_key(|a| std::cmp::Reverse(a.score));

    let mut npu_candidates: Vec<ScoredNpuBackend> = Vec::with_capacity(3);
    if policy.prefer_npu_offload && session.npu_backend.is_native_npu() {
        let base_npu_score = match policy.thermal_pressure {
            ThermalPressureTier::Nominal => 98,
            ThermalPressureTier::Fair => 92,
            ThermalPressureTier::Serious => 84,
            ThermalPressureTier::Critical => 55,
        };
        npu_candidates.push(ScoredNpuBackend {
            backend: session.npu_backend,
            score: base_npu_score,
        });
    }
    npu_candidates.push(ScoredNpuBackend {
        backend: NpuBackend::WebGpuComputeShaderFallback,
        score: if policy.thermal_pressure == ThermalPressureTier::Critical {
            85
        } else {
            64
        },
    });
    npu_candidates.sort_by_key(|a| std::cmp::Reverse(a.score));

    let selected_gpu = gpu_candidates[0].backend;
    let selected_npu = npu_candidates[0].backend;
    let selected_zero_copy =
        if selected_gpu == GraphicsBackend::WebGpuWgsl && probe.os == HostOs::BrowserSandbox {
            ZeroCopyTransport::BrowserArrayBufferCopy
        } else {
            session.transport
        };

    Ok(BackendPriorityPlan {
        ordered_gpu_backends: gpu_candidates,
        ordered_npu_backends: npu_candidates,
        selected_gpu,
        selected_npu,
        selected_zero_copy,
        fallback_reason,
    })
}
