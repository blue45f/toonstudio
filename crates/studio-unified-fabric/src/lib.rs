#![forbid(unsafe_code)]
//! 100% Safe Rust Native64 Unified Data & Control Fabric (`studio-unified-fabric`).

pub mod admission_scheduler;
pub mod zero_copy_frame;

use std::collections::{BTreeSet, VecDeque};

pub use admission_scheduler::{
    AdmissionRejectReason, AdmissionScheduler, ByteBudgetPolicy, PriorityClass, ScheduledTicket,
    SchedulerSnapshot, WorkloadQueue, DEFAULT_MAX_SINGLE_TICKET_BYTES,
    DEFAULT_P0_RESERVED_HEADROOM_BYTES, DEFAULT_TOTAL_INFLIGHT_BUDGET_BYTES, MIB_BYTES,
};
pub use zero_copy_frame::{
    alignment_padding_len, compute_frame_crc32, crc32_ieee, crc32_ieee_update,
    encode_frame_aligned, encode_frame_into, padded_frame_len, AlignedFrameSlab, FrameError,
    FrameFlags, FrameHeader, StreamLane, ZeroCopyFrameView, ZeroCopyMultiplexIter, ALIGNMENT_BYTES,
    HEADER_BYTES, HEADER_CRC_PREFIX_BYTES, MAX_FRAME_PAYLOAD_BYTES, TSUF_MAGIC,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutboxMutationOp {
    UpsertNode,
    SoftDeleteNode,
    BranchSnapshotPromote,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutboxEvent {
    pub outbox_seq: u64,
    pub project_id: String,
    pub branch_id: String,
    pub node_id: String,
    pub op: OutboxMutationOp,
    pub payload_crc32: u32,
    pub arrow_payload_bytes: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RelayCircuitState {
    Closed,
    Open { reopen_at_ms: u64 },
    HalfOpen,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OutboxRelayPolicy {
    pub max_batch_events: usize,
    pub max_batch_bytes: usize,
    pub compaction_fragment_threshold: u32,
    pub failure_threshold: u32,
    pub open_cooldown_ms: u64,
}

impl Default for OutboxRelayPolicy {
    fn default() -> Self {
        Self {
            max_batch_events: 256,
            max_batch_bytes: 16 * 1024 * 1024,
            compaction_fragment_threshold: 16,
            failure_threshold: 3,
            open_cooldown_ms: 5_000,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeasedOutboxBatch {
    pub lease_epoch: u64,
    pub min_seq: u64,
    pub max_seq: u64,
    pub total_bytes: usize,
    pub events: Vec<OutboxEvent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OutboxRelayTelemetry {
    pub acked_outbox_seq: u64,
    pub pending_queue_len: usize,
    pub deduplicated_skips: u64,
    pub committed_batches: u64,
    pub uncompacted_fragments: u32,
    pub compactions_triggered: u64,
    pub consecutive_failures: u32,
    pub circuit_state: RelayCircuitState,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OutboxRelayError {
    NonMonotonicEnqueue {
        received_seq: u64,
        last_enqueued_seq: u64,
    },
    CircuitOpen {
        reopen_at_ms: u64,
        now_ms: u64,
    },
    BatchAlreadyLeased {
        lease_epoch: u64,
    },
    StaleLeaseEpoch {
        expected_epoch: Option<u64>,
        provided_epoch: u64,
    },
}

#[derive(Debug)]
pub struct TransactionalOutboxRelay {
    policy: OutboxRelayPolicy,
    acked_outbox_seq: u64,
    last_enqueued_seq: u64,
    pending: VecDeque<OutboxEvent>,
    seen_unacked_seqs: BTreeSet<u64>,
    active_lease: Option<LeasedOutboxBatch>,
    next_lease_epoch: u64,
    deduplicated_skips: u64,
    committed_batches: u64,
    uncompacted_fragments: u32,
    compactions_triggered: u64,
    consecutive_failures: u32,
    circuit_state: RelayCircuitState,
}

impl TransactionalOutboxRelay {
    pub fn new(policy: OutboxRelayPolicy, initial_acked_seq: u64) -> Self {
        Self {
            policy,
            acked_outbox_seq: initial_acked_seq,
            last_enqueued_seq: initial_acked_seq,
            pending: VecDeque::new(),
            seen_unacked_seqs: BTreeSet::new(),
            active_lease: None,
            next_lease_epoch: 1,
            deduplicated_skips: 0,
            committed_batches: 0,
            uncompacted_fragments: 0,
            compactions_triggered: 0,
            consecutive_failures: 0,
            circuit_state: RelayCircuitState::Closed,
        }
    }

    pub fn telemetry(&self) -> OutboxRelayTelemetry {
        OutboxRelayTelemetry {
            acked_outbox_seq: self.acked_outbox_seq,
            pending_queue_len: self.pending.len(),
            deduplicated_skips: self.deduplicated_skips,
            committed_batches: self.committed_batches,
            uncompacted_fragments: self.uncompacted_fragments,
            compactions_triggered: self.compactions_triggered,
            consecutive_failures: self.consecutive_failures,
            circuit_state: self.circuit_state,
        }
    }

    pub fn enqueue_event(&mut self, event: OutboxEvent) -> Result<bool, OutboxRelayError> {
        if event.outbox_seq <= self.acked_outbox_seq
            || self.seen_unacked_seqs.contains(&event.outbox_seq)
        {
            self.deduplicated_skips += 1;
            return Ok(false);
        }
        if event.outbox_seq < self.last_enqueued_seq {
            return Err(OutboxRelayError::NonMonotonicEnqueue {
                received_seq: event.outbox_seq,
                last_enqueued_seq: self.last_enqueued_seq,
            });
        }
        self.last_enqueued_seq = event.outbox_seq;
        self.seen_unacked_seqs.insert(event.outbox_seq);
        self.pending.push_back(event);
        Ok(true)
    }

    pub fn lease_next_batch(
        &mut self,
        now_ms: u64,
    ) -> Result<Option<LeasedOutboxBatch>, OutboxRelayError> {
        if let Some(active) = &self.active_lease {
            return Err(OutboxRelayError::BatchAlreadyLeased {
                lease_epoch: active.lease_epoch,
            });
        }

        match self.circuit_state {
            RelayCircuitState::Open { reopen_at_ms } => {
                if now_ms < reopen_at_ms {
                    return Err(OutboxRelayError::CircuitOpen {
                        reopen_at_ms,
                        now_ms,
                    });
                }
                self.circuit_state = RelayCircuitState::HalfOpen;
            }
            RelayCircuitState::Closed | RelayCircuitState::HalfOpen => {}
        }

        if self.pending.is_empty() {
            return Ok(None);
        }

        let max_events = if self.circuit_state == RelayCircuitState::HalfOpen {
            1
        } else {
            self.policy.max_batch_events.max(1)
        };

        let mut events = Vec::new();
        let mut total_bytes = 0usize;

        while events.len() < max_events {
            let Some(front) = self.pending.front() else {
                break;
            };
            let next_bytes = total_bytes.saturating_add(front.arrow_payload_bytes);
            if !events.is_empty() && next_bytes > self.policy.max_batch_bytes {
                break;
            }
            let ev = self.pending.pop_front().expect("checked non-empty");
            total_bytes = next_bytes;
            events.push(ev);
        }

        let min_seq = events.first().map(|e| e.outbox_seq).unwrap_or(0);
        let max_seq = events.last().map(|e| e.outbox_seq).unwrap_or(0);
        let lease_epoch = self.next_lease_epoch;
        self.next_lease_epoch += 1;

        let batch = LeasedOutboxBatch {
            lease_epoch,
            min_seq,
            max_seq,
            total_bytes,
            events,
        };
        self.active_lease = Some(batch.clone());
        Ok(Some(batch))
    }

    pub fn ack_leased_batch(&mut self, lease_epoch: u64) -> Result<bool, OutboxRelayError> {
        let Some(active) = self.active_lease.take() else {
            return Err(OutboxRelayError::StaleLeaseEpoch {
                expected_epoch: None,
                provided_epoch: lease_epoch,
            });
        };
        if active.lease_epoch != lease_epoch {
            let expected = active.lease_epoch;
            self.active_lease = Some(active);
            return Err(OutboxRelayError::StaleLeaseEpoch {
                expected_epoch: Some(expected),
                provided_epoch: lease_epoch,
            });
        }

        for ev in &active.events {
            self.seen_unacked_seqs.remove(&ev.outbox_seq);
        }
        self.acked_outbox_seq = self.acked_outbox_seq.max(active.max_seq);
        self.committed_batches += 1;
        self.consecutive_failures = 0;
        self.circuit_state = RelayCircuitState::Closed;

        self.uncompacted_fragments += 1;
        if self.uncompacted_fragments >= self.policy.compaction_fragment_threshold {
            self.uncompacted_fragments = 0;
            self.compactions_triggered += 1;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    pub fn nack_leased_batch(
        &mut self,
        lease_epoch: u64,
        now_ms: u64,
    ) -> Result<RelayCircuitState, OutboxRelayError> {
        let Some(active) = self.active_lease.take() else {
            return Err(OutboxRelayError::StaleLeaseEpoch {
                expected_epoch: None,
                provided_epoch: lease_epoch,
            });
        };
        if active.lease_epoch != lease_epoch {
            let expected = active.lease_epoch;
            self.active_lease = Some(active);
            return Err(OutboxRelayError::StaleLeaseEpoch {
                expected_epoch: Some(expected),
                provided_epoch: lease_epoch,
            });
        }

        for ev in active.events.into_iter().rev() {
            self.pending.push_front(ev);
        }

        self.consecutive_failures += 1;
        if self.consecutive_failures >= self.policy.failure_threshold
            || self.circuit_state == RelayCircuitState::HalfOpen
        {
            self.circuit_state = RelayCircuitState::Open {
                reopen_at_ms: now_ms.saturating_add(self.policy.open_cooldown_ms),
            };
        }
        Ok(self.circuit_state)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ieee_crc32_matches_canonical_check_value() {
        assert_eq!(crc32_ieee(b"123456789"), 0xCBF4_3926);
        assert_eq!(crc32_ieee(b""), 0x0000_0000);
        let ref_crc = |data: &[u8]| -> u32 {
            let mut state = 0xFFFF_FFFFu32;
            for &b in data {
                state ^= u32::from(b);
                for _ in 0..8 {
                    let mask = (state & 1).wrapping_neg();
                    state = (state >> 1) ^ (0xEDB8_8320 & mask);
                }
            }
            !state
        };
        let buf: Vec<u8> = (0..4101usize).map(|i| ((i * 37 + 13) & 0xFF) as u8).collect();
        for len in (0..=64).chain([127, 255, 1024, 4096, 4101]) {
            assert_eq!(crc32_ieee(&buf[..len]), ref_crc(&buf[..len]), "len={len}");
        }
        let split = !crc32_ieee_update(
            crc32_ieee_update(0xFFFF_FFFF, &buf[..1337]),
            &buf[1337..],
        );
        assert_eq!(split, crc32_ieee(&buf));
    }

    #[test]
    fn zero_copy_frame_roundtrip_and_strict_8_byte_alignment() {
        let payload = b"ToonStudio-64bit-ZeroCopy-Multiplex";
        let slab = encode_frame_aligned(
            StreamLane::CrdtDelta,
            FrameFlags::REALTIME_BOOST.union(FrameFlags::ACK_REQUIRED),
            0x0102_0304_0506_0708,
            payload,
        )
        .expect("aligned encode succeeds");

        assert!(slab.len().is_multiple_of(ALIGNMENT_BYTES));
        assert!((slab.as_slice().as_ptr() as usize).is_multiple_of(ALIGNMENT_BYTES));

        let view = ZeroCopyFrameView::parse_strict_aligned(slab.as_slice())
            .expect("strict aligned zero-copy parse succeeds");
        assert_eq!(view.lane(), StreamLane::CrdtDelta);
        assert!(view.flags().contains(FrameFlags::REALTIME_BOOST));
        assert!(view.flags().contains(FrameFlags::ACK_REQUIRED));
        assert_eq!(view.stream_id(), 0x0102_0304_0506_0708);
        assert_eq!(view.payload(), payload);
        assert_eq!(
            view.payload().as_ptr(),
            slab.as_slice()[HEADER_BYTES..].as_ptr(),
            "payload slice must borrow backing slab with zero allocation"
        );
    }

    #[test]
    fn fail_closed_on_nonzero_padding_and_crc_tampering() {
        let mut slab = encode_frame_aligned(StreamLane::AiStream, FrameFlags::NONE, 42, b"abc")
            .expect("encode 3-byte payload with 5-byte zero pad");

        let last_idx = slab.len() - 1;
        slab.as_mut_slice()[last_idx] = 0xAA;
        assert!(matches!(
            ZeroCopyFrameView::parse(slab.as_slice()),
            Err(FrameError::NonZeroAlignmentPadding { value: 0xAA, .. })
        ));

        slab.as_mut_slice()[last_idx] = 0x00;
        slab.as_mut_slice()[HEADER_BYTES] ^= 0xFF;
        assert!(matches!(
            ZeroCopyFrameView::parse(slab.as_slice()),
            Err(FrameError::ChecksumMismatch { .. })
        ));
    }

    #[test]
    fn multiplex_iterator_walks_back_to_back_aligned_frames() {
        let payloads: [&[u8]; 4] = [b"a", b"ab", b"abcdefgh", b"korean-toon-crdt-delta"];
        let total_len: usize = payloads
            .iter()
            .map(|p| padded_frame_len(p.len()).unwrap())
            .sum();
        let mut multi = AlignedFrameSlab::zeroed_aligned(total_len).unwrap();

        let mut offset = 0usize;
        for (idx, payload) in payloads.iter().enumerate() {
            let written = encode_frame_into(
                StreamLane::GpuNpuJob,
                FrameFlags::REALTIME_BOOST,
                (idx as u64) + 100,
                payload,
                &mut multi.as_mut_slice()[offset..],
            )
            .unwrap();
            offset += written;
        }
        assert_eq!(offset, total_len);

        let decoded: Vec<Vec<u8>> = ZeroCopyMultiplexIter::new(multi.as_slice(), true)
            .map(|res| res.expect("valid multiplexed frame").payload().to_vec())
            .collect();
        assert_eq!(decoded.len(), 4);
        for (idx, expected) in payloads.iter().enumerate() {
            assert_eq!(decoded[idx].as_slice(), *expected);
        }
    }

    #[test]
    fn admission_scheduler_protects_p0_realtime_against_200mib_glb_burst() {
        let policy = ByteBudgetPolicy {
            total_inflight_ceiling_bytes: 216 * MIB_BYTES,
            p0_reserved_headroom_bytes: 16 * MIB_BYTES,
            max_single_ticket_bytes: 256 * MIB_BYTES,
            max_queue_depth_per_lane: 128,
        };
        let mut sched = AdmissionScheduler::new(policy);

        let glb_ticket = sched
            .admit_raw(WorkloadQueue::GlbAssetChunk, 1, 200 * MIB_BYTES)
            .expect("200 MiB GLB fits exact non-P0 ceiling");

        let bulk_reject = sched.admit_raw(WorkloadQueue::LanceBulkIndex, 2, 1024);
        assert!(matches!(
            bulk_reject,
            Err(AdmissionRejectReason::SharedBudgetExhaustedForNonRealtime { .. })
        ));

        let crdt_ticket = sched
            .admit_raw(WorkloadQueue::CrdtRealtime, 3, 4096)
            .expect("P0 CRDT uses reserved headroom");
        let npu_ticket = sched
            .admit_raw(WorkloadQueue::StylusNpuRealtime, 4, 4096)
            .expect("P0 Stylus NPU uses reserved headroom");

        let first = sched.pop_next().unwrap();
        let second = sched.pop_next().unwrap();
        let third = sched.pop_next().unwrap();

        assert_eq!(first.ticket_id, crdt_ticket.ticket_id);
        assert_eq!(second.ticket_id, npu_ticket.ticket_id);
        assert_eq!(third.ticket_id, glb_ticket.ticket_id);

        sched.complete_ticket(first.ticket_id).unwrap();
        sched.complete_ticket(second.ticket_id).unwrap();
        sched.complete_ticket(third.ticket_id).unwrap();
        assert_eq!(sched.snapshot().inflight_total_bytes, 0);
    }

    #[test]
    fn wfq_prevents_interactive_starvation_against_bulk_streams() {
        let mut sched = AdmissionScheduler::new(ByteBudgetPolicy::default());
        sched
            .admit_raw(WorkloadQueue::GlbAssetChunk, 10, 64 * 1024)
            .unwrap();
        sched
            .admit_raw(WorkloadQueue::AiInteractiveStream, 11, 64 * 1024)
            .unwrap();

        let first = sched.pop_next().unwrap();
        assert_eq!(first.queue, WorkloadQueue::AiInteractiveStream);
    }

    #[test]
    fn transactional_outbox_relay_handles_idempotency_circuit_breaker_and_compaction() {
        let policy = OutboxRelayPolicy {
            max_batch_events: 2,
            max_batch_bytes: 1024 * 1024,
            compaction_fragment_threshold: 2,
            failure_threshold: 2,
            open_cooldown_ms: 1_000,
        };
        let mut relay = TransactionalOutboxRelay::new(policy, 100);

        let skipped = relay
            .enqueue_event(OutboxEvent {
                outbox_seq: 99,
                project_id: "proj-1".into(),
                branch_id: "main".into(),
                node_id: "node-old".into(),
                op: OutboxMutationOp::UpsertNode,
                payload_crc32: 1,
                arrow_payload_bytes: 512,
            })
            .unwrap();
        assert!(!skipped);

        for seq in 101..=103 {
            assert!(relay
                .enqueue_event(OutboxEvent {
                    outbox_seq: seq,
                    project_id: "proj-1".into(),
                    branch_id: "main".into(),
                    node_id: format!("node-{seq}"),
                    op: OutboxMutationOp::UpsertNode,
                    payload_crc32: seq as u32,
                    arrow_payload_bytes: 1024,
                })
                .unwrap());
        }

        assert!(!relay
            .enqueue_event(OutboxEvent {
                outbox_seq: 102,
                project_id: "proj-1".into(),
                branch_id: "main".into(),
                node_id: "node-102".into(),
                op: OutboxMutationOp::UpsertNode,
                payload_crc32: 102,
                arrow_payload_bytes: 1024,
            })
            .unwrap());

        let b1 = relay.lease_next_batch(1_000).unwrap().unwrap();
        relay.nack_leased_batch(b1.lease_epoch, 1_010).unwrap();
        let b2 = relay.lease_next_batch(1_020).unwrap().unwrap();
        let state = relay.nack_leased_batch(b2.lease_epoch, 1_050).unwrap();
        assert_eq!(
            state,
            RelayCircuitState::Open {
                reopen_at_ms: 2_050
            }
        );

        assert!(matches!(
            relay.lease_next_batch(1_500),
            Err(OutboxRelayError::CircuitOpen { .. })
        ));

        let probe = relay.lease_next_batch(2_050).unwrap().unwrap();
        assert_eq!(probe.events.len(), 1);
        assert_eq!(probe.max_seq, 101);
        let compact_1 = relay.ack_leased_batch(probe.lease_epoch).unwrap();
        assert!(!compact_1);

        let final_batch = relay.lease_next_batch(2_060).unwrap().unwrap();
        assert_eq!(final_batch.events.len(), 2);
        assert_eq!(final_batch.max_seq, 103);
        let compact_2 = relay.ack_leased_batch(final_batch.lease_epoch).unwrap();
        assert!(compact_2);

        let snap = relay.telemetry();
        assert_eq!(snap.acked_outbox_seq, 103);
        assert_eq!(snap.pending_queue_len, 0);
        assert_eq!(snap.deduplicated_skips, 2);
        assert_eq!(snap.compactions_triggered, 1);
    }
}
