#![forbid(unsafe_code)]

use studio_unified_fabric::{
    crc32_ieee, encode_frame_aligned, AdmissionScheduler, ByteBudgetPolicy, FrameFlags,
    OutboxEvent, OutboxMutationOp, OutboxRelayPolicy, StreamLane, TransactionalOutboxRelay,
    WorkloadQueue, ZeroCopyFrameView, MIB_BYTES,
};

fn main() {
    let pointer_bits = usize::BITS;
    let crc32_self_test = crc32_ieee(b"123456789");
    assert_eq!(
        crc32_self_test, 0xCBF4_3926,
        "IEEE 802.3 CRC32 self-test failed"
    );

    let slab = encode_frame_aligned(
        StreamLane::GpuNpuJob,
        FrameFlags::REALTIME_BOOST.union(FrameFlags::ACK_REQUIRED),
        7_001,
        b"TSUF-DAEMON-BOOT-PROBE",
    )
    .expect("TSUF boot frame encode failed");
    let parsed = ZeroCopyFrameView::parse_strict_aligned(slab.as_slice())
        .expect("TSUF strict aligned zero-copy decode failed");

    let mut scheduler = AdmissionScheduler::new(ByteBudgetPolicy::default());
    let p0_ticket = scheduler
        .admit_frame(&parsed)
        .expect("P0 frame admission failed");
    let _glb_ticket = scheduler
        .admit_raw(WorkloadQueue::GlbAssetChunk, 9_001, 200 * MIB_BYTES)
        .expect("200 MiB GLB admission failed");
    let dispatched = scheduler.pop_next().expect("scheduler pop failed");
    assert_eq!(dispatched.ticket_id, p0_ticket.ticket_id);
    scheduler
        .complete_ticket(dispatched.ticket_id)
        .expect("ticket completion failed");

    let mut relay = TransactionalOutboxRelay::new(OutboxRelayPolicy::default(), 0);
    relay
        .enqueue_event(OutboxEvent {
            outbox_seq: 1,
            project_id: "studio-boot".to_string(),
            branch_id: "main".to_string(),
            node_id: "boot-probe-node".to_string(),
            op: OutboxMutationOp::UpsertNode,
            payload_crc32: parsed.crc32(),
            arrow_payload_bytes: parsed.padded_byte_len(),
        })
        .expect("outbox enqueue failed");
    let batch = relay
        .lease_next_batch(1)
        .expect("outbox lease failed")
        .expect("outbox batch missing");
    relay
        .ack_leased_batch(batch.lease_epoch)
        .expect("outbox ack failed");

    println!(
        "{{\"service\":\"studio-unified-fabric-daemon\",\"status\":\"ok\",\"pointerBits\":{},\"crc32SelfTest\":\"0x{:08x}\",\"bootFrameBytes\":{},\"ackedSeq\":{}}}",
        pointer_bits,
        crc32_self_test,
        parsed.padded_byte_len(),
        relay.telemetry().acked_outbox_seq
    );
}
