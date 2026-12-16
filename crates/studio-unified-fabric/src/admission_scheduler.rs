//! Weighted Fair Queueing (WFQ) + Byte-Budget Admission Scheduler.
//!
//! Isolates sub-millisecond `P0Realtime` traffic (CRDT sync deltas and Stylus NPU
//! lookahead jobs) from large `200 MiB` GLB asset chunks and bulk LanceDB vector
//! indexing bursts without head-of-line blocking or memory starvation.

use std::collections::{BTreeMap, VecDeque};

use crate::zero_copy_frame::{FrameFlags, StreamLane, ZeroCopyFrameView};

pub const MIB_BYTES: u64 = 1024 * 1024;
pub const DEFAULT_TOTAL_INFLIGHT_BUDGET_BYTES: u64 = 512 * MIB_BYTES;
pub const DEFAULT_P0_RESERVED_HEADROOM_BYTES: u64 = 16 * MIB_BYTES;
pub const DEFAULT_MAX_SINGLE_TICKET_BYTES: u64 = 256 * MIB_BYTES;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum PriorityClass {
    P0Realtime = 0,
    P1Interactive = 1,
    P2Bulk = 2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum WorkloadQueue {
    CrdtRealtime = 0,
    StylusNpuRealtime = 1,
    AiInteractiveStream = 2,
    HybridDbInteractive = 3,
    GlbAssetChunk = 4,
    LanceBulkIndex = 5,
}

impl WorkloadQueue {
    pub const ALL: [Self; 6] = [
        Self::CrdtRealtime,
        Self::StylusNpuRealtime,
        Self::AiInteractiveStream,
        Self::HybridDbInteractive,
        Self::GlbAssetChunk,
        Self::LanceBulkIndex,
    ];

    #[inline]
    pub const fn priority_class(self) -> PriorityClass {
        match self {
            Self::CrdtRealtime | Self::StylusNpuRealtime => PriorityClass::P0Realtime,
            Self::AiInteractiveStream | Self::HybridDbInteractive => PriorityClass::P1Interactive,
            Self::GlbAssetChunk | Self::LanceBulkIndex => PriorityClass::P2Bulk,
        }
    }

    #[inline]
    pub const fn default_wfq_weight(self) -> u32 {
        match self {
            Self::CrdtRealtime => 64,
            Self::StylusNpuRealtime => 64,
            Self::AiInteractiveStream => 24,
            Self::HybridDbInteractive => 16,
            Self::GlbAssetChunk => 4,
            Self::LanceBulkIndex => 2,
        }
    }

    #[inline]
    pub const fn classify_frame(lane: StreamLane, flags: FrameFlags) -> Self {
        let boosted = flags.contains(FrameFlags::REALTIME_BOOST);
        match lane {
            StreamLane::CrdtDelta => Self::CrdtRealtime,
            StreamLane::GpuNpuJob => {
                if boosted {
                    Self::StylusNpuRealtime
                } else {
                    Self::AiInteractiveStream
                }
            }
            StreamLane::AiStream => Self::AiInteractiveStream,
            StreamLane::HybridDbQuery => {
                if boosted {
                    Self::HybridDbInteractive
                } else {
                    Self::LanceBulkIndex
                }
            }
            StreamLane::GlbChunk => Self::GlbAssetChunk,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ByteBudgetPolicy {
    pub total_inflight_ceiling_bytes: u64,
    pub p0_reserved_headroom_bytes: u64,
    pub max_single_ticket_bytes: u64,
    pub max_queue_depth_per_lane: usize,
}

impl Default for ByteBudgetPolicy {
    fn default() -> Self {
        Self {
            total_inflight_ceiling_bytes: DEFAULT_TOTAL_INFLIGHT_BUDGET_BYTES,
            p0_reserved_headroom_bytes: DEFAULT_P0_RESERVED_HEADROOM_BYTES,
            max_single_ticket_bytes: DEFAULT_MAX_SINGLE_TICKET_BYTES,
            max_queue_depth_per_lane: 8_192,
        }
    }
}

impl ByteBudgetPolicy {
    #[inline]
    pub const fn non_p0_shared_ceiling_bytes(&self) -> u64 {
        self.total_inflight_ceiling_bytes
            .saturating_sub(self.p0_reserved_headroom_bytes)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AdmissionRejectReason {
    ZeroByteTicket,
    ExceedsSingleTicketCeiling {
        requested_bytes: u64,
        max_single_ticket_bytes: u64,
    },
    LaneQueueDepthExceeded {
        queue: WorkloadQueue,
        max_depth: usize,
    },
    SharedBudgetExhaustedForNonRealtime {
        queue: WorkloadQueue,
        requested_bytes: u64,
        inflight_bytes: u64,
        non_p0_ceiling_bytes: u64,
        p0_reserved_headroom_bytes: u64,
    },
    TotalBudgetExhausted {
        queue: WorkloadQueue,
        requested_bytes: u64,
        inflight_bytes: u64,
        total_ceiling_bytes: u64,
    },
    UnknownTicketId {
        ticket_id: u64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScheduledTicket {
    pub ticket_id: u64,
    pub queue: WorkloadQueue,
    pub priority: PriorityClass,
    pub stream_id: u64,
    pub byte_cost: u64,
    pub virtual_finish_tag: u128,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SchedulerSnapshot {
    pub inflight_total_bytes: u64,
    pub inflight_p0_bytes: u64,
    pub inflight_non_p0_bytes: u64,
    pub queued_ticket_count: usize,
    pub active_leased_count: usize,
    pub admitted_total: u64,
    pub rejected_total: u64,
    pub completed_total: u64,
    pub virtual_time: u128,
}

#[derive(Debug)]
struct LaneState {
    weight: u32,
    last_finish_tag: u128,
    fifo: VecDeque<ScheduledTicket>,
}

impl LaneState {
    fn new(weight: u32) -> Self {
        Self {
            weight: weight.max(1),
            last_finish_tag: 0,
            fifo: VecDeque::new(),
        }
    }
}

#[derive(Debug)]
pub struct AdmissionScheduler {
    policy: ByteBudgetPolicy,
    lanes: [LaneState; 6],
    leased_tickets: BTreeMap<u64, ScheduledTicket>,
    next_ticket_id: u64,
    virtual_time: u128,
    inflight_total_bytes: u64,
    inflight_p0_bytes: u64,
    admitted_total: u64,
    rejected_total: u64,
    completed_total: u64,
}

impl AdmissionScheduler {
    pub fn new(policy: ByteBudgetPolicy) -> Self {
        let lanes = WorkloadQueue::ALL.map(|q| LaneState::new(q.default_wfq_weight()));
        Self {
            policy,
            lanes,
            leased_tickets: BTreeMap::new(),
            next_ticket_id: 1,
            virtual_time: 0,
            inflight_total_bytes: 0,
            inflight_p0_bytes: 0,
            admitted_total: 0,
            rejected_total: 0,
            completed_total: 0,
        }
    }

    #[inline]
    pub const fn policy(&self) -> ByteBudgetPolicy {
        self.policy
    }

    pub fn snapshot(&self) -> SchedulerSnapshot {
        let queued_ticket_count = self.lanes.iter().map(|lane| lane.fifo.len()).sum();
        SchedulerSnapshot {
            inflight_total_bytes: self.inflight_total_bytes,
            inflight_p0_bytes: self.inflight_p0_bytes,
            inflight_non_p0_bytes: self
                .inflight_total_bytes
                .saturating_sub(self.inflight_p0_bytes),
            queued_ticket_count,
            active_leased_count: self.leased_tickets.len(),
            admitted_total: self.admitted_total,
            rejected_total: self.rejected_total,
            completed_total: self.completed_total,
            virtual_time: self.virtual_time,
        }
    }

    pub fn admit_frame(
        &mut self,
        frame: &ZeroCopyFrameView<'_>,
    ) -> Result<ScheduledTicket, AdmissionRejectReason> {
        let queue = WorkloadQueue::classify_frame(frame.lane(), frame.flags());
        self.admit_raw(queue, frame.stream_id(), frame.padded_byte_len() as u64)
    }

    pub fn admit_raw(
        &mut self,
        queue: WorkloadQueue,
        stream_id: u64,
        byte_cost: u64,
    ) -> Result<ScheduledTicket, AdmissionRejectReason> {
        if byte_cost == 0 {
            self.rejected_total += 1;
            return Err(AdmissionRejectReason::ZeroByteTicket);
        }
        if byte_cost > self.policy.max_single_ticket_bytes {
            self.rejected_total += 1;
            return Err(AdmissionRejectReason::ExceedsSingleTicketCeiling {
                requested_bytes: byte_cost,
                max_single_ticket_bytes: self.policy.max_single_ticket_bytes,
            });
        }

        let lane_idx = queue as usize;
        if self.lanes[lane_idx].fifo.len() >= self.policy.max_queue_depth_per_lane {
            self.rejected_total += 1;
            return Err(AdmissionRejectReason::LaneQueueDepthExceeded {
                queue,
                max_depth: self.policy.max_queue_depth_per_lane,
            });
        }

        let priority = queue.priority_class();
        let next_total = self.inflight_total_bytes.saturating_add(byte_cost);

        if priority == PriorityClass::P0Realtime {
            if next_total > self.policy.total_inflight_ceiling_bytes {
                self.rejected_total += 1;
                return Err(AdmissionRejectReason::TotalBudgetExhausted {
                    queue,
                    requested_bytes: byte_cost,
                    inflight_bytes: self.inflight_total_bytes,
                    total_ceiling_bytes: self.policy.total_inflight_ceiling_bytes,
                });
            }
        } else {
            let shared_ceiling = self.policy.non_p0_shared_ceiling_bytes();
            let current_non_p0 = self
                .inflight_total_bytes
                .saturating_sub(self.inflight_p0_bytes);
            if current_non_p0.saturating_add(byte_cost) > shared_ceiling
                || next_total > self.policy.total_inflight_ceiling_bytes
            {
                self.rejected_total += 1;
                return Err(AdmissionRejectReason::SharedBudgetExhaustedForNonRealtime {
                    queue,
                    requested_bytes: byte_cost,
                    inflight_bytes: self.inflight_total_bytes,
                    non_p0_ceiling_bytes: shared_ceiling,
                    p0_reserved_headroom_bytes: self.policy.p0_reserved_headroom_bytes,
                });
            }
        }

        let lane = &mut self.lanes[lane_idx];
        let base_virtual = self.virtual_time.max(lane.last_finish_tag);
        let scaled_cost = ((byte_cost as u128) * 1_024) / (lane.weight as u128);
        let finish_tag = base_virtual.saturating_add(scaled_cost.max(1));
        lane.last_finish_tag = finish_tag;

        let ticket_id = self.next_ticket_id;
        self.next_ticket_id += 1;

        let ticket = ScheduledTicket {
            ticket_id,
            queue,
            priority,
            stream_id,
            byte_cost,
            virtual_finish_tag: finish_tag,
        };
        lane.fifo.push_back(ticket);

        self.inflight_total_bytes = next_total;
        if priority == PriorityClass::P0Realtime {
            self.inflight_p0_bytes = self.inflight_p0_bytes.saturating_add(byte_cost);
        }
        self.admitted_total += 1;

        Ok(ticket)
    }

    pub fn pop_next(&mut self) -> Option<ScheduledTicket> {
        let p0_choice =
            self.pick_lowest_finish_in(|q| q.priority_class() == PriorityClass::P0Realtime);
        let chosen_idx = match p0_choice {
            Some(idx) => idx,
            None => self.pick_lowest_finish_in(|_| true)?,
        };

        let ticket = self.lanes[chosen_idx].fifo.pop_front()?;
        self.virtual_time = self.virtual_time.max(ticket.virtual_finish_tag);
        self.leased_tickets.insert(ticket.ticket_id, ticket);
        Some(ticket)
    }

    pub fn complete_ticket(
        &mut self,
        ticket_id: u64,
    ) -> Result<ScheduledTicket, AdmissionRejectReason> {
        let ticket = self
            .leased_tickets
            .remove(&ticket_id)
            .ok_or(AdmissionRejectReason::UnknownTicketId { ticket_id })?;

        self.inflight_total_bytes = self.inflight_total_bytes.saturating_sub(ticket.byte_cost);
        if ticket.priority == PriorityClass::P0Realtime {
            self.inflight_p0_bytes = self.inflight_p0_bytes.saturating_sub(ticket.byte_cost);
        }
        self.completed_total += 1;
        Ok(ticket)
    }

    fn pick_lowest_finish_in<F>(&self, predicate: F) -> Option<usize>
    where
        F: Fn(WorkloadQueue) -> bool,
    {
        let mut best: Option<(usize, u128, u64)> = None;
        for queue in WorkloadQueue::ALL {
            if !predicate(queue) {
                continue;
            }
            let idx = queue as usize;
            if let Some(head) = self.lanes[idx].fifo.front() {
                match best {
                    None => best = Some((idx, head.virtual_finish_tag, head.ticket_id)),
                    Some((_, best_tag, best_id)) => {
                        if head.virtual_finish_tag < best_tag
                            || (head.virtual_finish_tag == best_tag && head.ticket_id < best_id)
                        {
                            best = Some((idx, head.virtual_finish_tag, head.ticket_id));
                        }
                    }
                }
            }
        }
        best.map(|(idx, _, _)| idx)
    }
}
