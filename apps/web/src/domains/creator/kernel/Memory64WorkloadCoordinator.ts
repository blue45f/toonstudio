import {
  STUDIO_WASM_PAGE_BYTES,
  type StudioWasmLinearMemoryRuntime,
} from "../wasm64/core-runtime/studio-wasm64-memory-governor";

import {
  MEMORY64_CROSS_REALM_PROTOCOL_VERSION,
  createMemory64CrossRealmRelease,
  snapshotMemory64CrossRealmAllocationAck,
  snapshotMemory64CrossRealmRelease,
  snapshotMemory64CrossRealmReservationToken,
  type Memory64CrossRealmRelease,
  type Memory64CrossRealmReservationToken,
} from "./Memory64CrossRealmProtocol";
import {
  EPOCH16_MEMORY64_PRODUCT_WORKLOADS,
  REQUEST_KEYS,
  createDefaultAllocationPort,
  defaultCrossRealmNonce,
  freezeAttempts,
  hasOnlyKeys,
  invalidRequestReceipt,
  isPagedSource,
  isWorkload,
  normalizeCapability,
  rejectedCrossRealmAck,
  reserveActiveResidentBytes,
  sameCrossRealmToken,
  selectedRuntime,
  spillReceipt,
  validTimeout,
  type ActiveCrossRealmReservation,
  type ActiveMemory64Lease,
  type Memory64CrossRealmAckReceipt,
  type Memory64CrossRealmAckRejectionReason,
  type Memory64CrossRealmReservationReceipt,
  type Memory64CrossRealmReservedReceipt,
  type Memory64PagedWorkloadSource,
  type Memory64WorkloadAllocatedReceipt,
  type Memory64WorkloadAllocationPort,
  type Memory64WorkloadAttemptReceipt,
  type Memory64WorkloadBackpressureReceipt,
  type Memory64WorkloadCoordinatorOptions,
  type Memory64WorkloadLease,
  type Memory64WorkloadOpfsSpillReceipt,
  type Memory64WorkloadReceipt,
  type Memory64WorkloadRequest,
} from "./Memory64WorkloadCoordinatorTypes";
import {
  attemptWasmScratchAllocation,
  iterateWasmScratchChunks,
  planWasmScratchWorkingSet,
  probeWasmMemory64Capability,
  WASM_MEMORY64_ACCELERATOR_POLICY,
  type WasmMemory64CapabilityReceipt,
  type WasmScratchAllocationReceipt,
  type WasmScratchCapabilitySelection,
  type WasmScratchWorkingSetPlan,
} from "./WasmMemory64Capability";

export { EPOCH16_MEMORY64_PRODUCT_WORKLOADS };
export type {
  Memory64CrossRealmAckReceipt,
  Memory64CrossRealmAckRejectionReason,
  Memory64CrossRealmReservationReceipt,
  Memory64CrossRealmReservedReceipt,
  Memory64PagedWorkloadSource,
  Memory64WorkloadAllocatedReceipt,
  Memory64WorkloadAllocationPort,
  Memory64WorkloadAttemptReceipt,
  Memory64WorkloadBackpressureReceipt,
  Memory64WorkloadCoordinatorOptions,
  Memory64WorkloadLease,
  Memory64WorkloadOpfsSpillReceipt,
  Memory64WorkloadReceipt,
  Memory64WorkloadRequest,
};

/**
 * Owns the single Epoch16 Memory64 capability decision and bounded scratch leases.
 * Allocation attempts shrink geometrically; neither attempts nor leases contain
 * canonical project payloads.
 */
export class Memory64WorkloadCoordinator {
  public readonly capability: WasmMemory64CapabilityReceipt;

  private readonly allocationPort: Memory64WorkloadAllocationPort;
  private readonly activeLeases = new Map<
    string,
    ActiveMemory64Lease
  >();
  private readonly crossRealmReservations = new Map<
    string,
    ActiveCrossRealmReservation
  >();
  private readonly crossRealmNonceFactory: () => string;
  private readonly now: () => number;
  private readonly crossRealmAcknowledgementTimeoutMs: number;
  private activeResidentBytesValue = BigInt(0);
  private activeResidentPagesValue = BigInt(0);
  private nextLeaseId = BigInt(1);
  private nextCrossRealmReservationId = BigInt(1);
  private closed = false;

  public constructor(options: Memory64WorkloadCoordinatorOptions = {}) {
    this.capability = (
      options.capabilityProbe
      ?? (() => probeWasmMemory64Capability({
        webAssembly: options.webAssembly,
        selectedRuntime: options.selectedRuntime ?? "memory64",
      }))
    )();
    this.allocationPort = options.allocationPort
      ?? createDefaultAllocationPort(options.webAssembly);
    this.crossRealmNonceFactory = options.crossRealmNonceFactory
      ?? defaultCrossRealmNonce;
    this.now = options.now ?? (() => Date.now());
    this.crossRealmAcknowledgementTimeoutMs =
      options.crossRealmAcknowledgementTimeoutMs ?? 30_000;
    if (!validTimeout(this.crossRealmAcknowledgementTimeoutMs)) {
      throw new RangeError("Cross-realm Memory64 acknowledgement timeout is invalid");
    }
  }

  public get activeLeaseCount(): number {
    return this.activeLeases.size + this.crossRealmReservations.size;
  }

  public get activeCrossRealmReservationCount(): number {
    return this.crossRealmReservations.size;
  }

  public get pendingCrossRealmAcknowledgementCount(): number {
    let count = 0;
    for (const reservation of this.crossRealmReservations.values()) {
      if (reservation.state === "pending-ack") count += 1;
    }
    return count;
  }

  /** Maximum resident bytes reserved by all live leases in this coordinator. */
  public get activeResidentBytes(): bigint {
    return this.activeResidentBytesValue;
  }

  /** Maximum WebAssembly pages reserved by all live leases in this coordinator. */
  public get activeResidentPages(): bigint {
    return this.activeResidentPagesValue;
  }

  public coordinate(request: Memory64WorkloadRequest): Memory64WorkloadReceipt {
    if (this.closed) throw new Error("Memory64 workload coordinator is closed");

    const requestRecord = request as unknown as Record<string, unknown>;
    const workload = isWorkload(requestRecord.workload)
      ? requestRecord.workload
      : null;
    if (
      !hasOnlyKeys(requestRecord, REQUEST_KEYS)
      || !isPagedSource(requestRecord.source)
    ) {
      const terminal = invalidRequestReceipt(workload);
      return this.backpressure(
        terminal,
        normalizeCapability(this.capability),
        [],
      );
    }

    const source = Object.freeze({
      authority: requestRecord.source.authority,
      access: requestRecord.source.access,
      ...(requestRecord.source.objectDigest === undefined
        ? {}
        : { objectDigest: requestRecord.source.objectDigest }),
    });
    const attempts: Memory64WorkloadAttemptReceipt[] = [];
    const capability = normalizeCapability(this.capability);
    let preferredChunkBytes = request.preferredChunkBytes;

    while (true) {
      const plan = planWasmScratchWorkingSet(
        capability,
        reserveActiveResidentBytes(
          request.budget,
          this.activeResidentBytesValue,
        ),
        {
          workload: request.workload,
          logicalByteLength: request.logicalByteLength,
          preferredChunkBytes,
          ...(request.minimumChunkBytes === undefined
            ? {}
            : { minimumChunkBytes: request.minimumChunkBytes }),
        },
      );
      if (!plan.ok) {
        return this.backpressure(
          plan,
          capability,
          attempts,
        );
      }

      let allocatedRuntime: StudioWasmLinearMemoryRuntime | null = null;
      const allocation = attemptWasmScratchAllocation(plan, {
        allocate: (allocationRequest) => {
          allocatedRuntime = this.allocationPort.allocate(allocationRequest);
        },
      });
      attempts.push(Object.freeze({ plan, allocation }));

      if (allocation.ok) {
        if (allocatedRuntime === null) {
          throw new Error("Memory64 allocation port returned no runtime");
        }
        return this.allocated(
          plan,
          allocation,
          allocatedRuntime,
          source,
          attempts,
        );
      }

      if (
        allocation.action === "retry-smaller-working-set"
        && allocation.recommendedPages > BigInt(0)
      ) {
        preferredChunkBytes =
          allocation.recommendedPages * STUDIO_WASM_PAGE_BYTES;
        continue;
      }

      return this.backpressure(
        allocation,
        capability,
        attempts,
      );
    }
  }

  /**
   * Reserves the main-realm budget without allocating memory in the wrong realm.
   * The Dedicated Worker must echo the opaque token with its exact resident
   * allocation before work begins.
   */
  public reserveCrossRealm(
    request: Memory64WorkloadRequest,
  ): Memory64CrossRealmReservationReceipt {
    if (this.closed) throw new Error("Memory64 workload coordinator is closed");
    const requestRecord = request as unknown as Record<string, unknown>;
    const workload = isWorkload(requestRecord.workload)
      ? requestRecord.workload
      : null;
    const capability = normalizeCapability(this.capability);
    if (
      !hasOnlyKeys(requestRecord, REQUEST_KEYS)
      || !isPagedSource(requestRecord.source)
    ) {
      return this.backpressure(
        invalidRequestReceipt(workload),
        capability,
        [],
      );
    }

    const plan = planWasmScratchWorkingSet(
      capability,
      reserveActiveResidentBytes(request.budget, this.activeResidentBytesValue),
      request,
    );
    if (!plan.ok) return this.backpressure(plan, capability, []);

    const now = this.now();
    const deadline = now + this.crossRealmAcknowledgementTimeoutMs;
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(deadline) || now < 0) {
      throw new Error("Cross-realm Memory64 clock is invalid");
    }
    const nonce = this.crossRealmNonceFactory();
    const reservationId = `epoch16-xrealm-${this.nextCrossRealmReservationId.toString()}`;
    this.nextCrossRealmReservationId += BigInt(1);
    const token = snapshotMemory64CrossRealmReservationToken({
      kind: "epoch16-memory64/cross-realm-reservation",
      version: MEMORY64_CROSS_REALM_PROTOCOL_VERSION,
      reservationId,
      nonce,
      workload: plan.workload,
      selectedRuntime: plan.runtime,
      authorizedResidentBytes: plan.workingSetBytes.toString(),
      authorizedResidentPages: plan.workingSetPages.toString(),
      minimumResidentPages: plan.minimumWorkingSetPages.toString(),
      acknowledgementDeadlineMilliseconds: deadline,
      source: request.source,
      canonicalWritesAllowed: false,
      persistenceWritesAllowed: false,
    });
    if (!token) throw new Error("Cross-realm Memory64 token generation failed closed");

    this.crossRealmReservations.set(reservationId, {
      token,
      plan,
      state: "pending-ack",
      residentBytes: plan.workingSetBytes,
      residentPages: plan.workingSetPages,
    });
    this.activeResidentBytesValue += plan.workingSetBytes;
    this.activeResidentPagesValue += plan.workingSetPages;
    return Object.freeze({
      ok: true,
      status: "reserved",
      workload: plan.workload,
      selectedRuntime: plan.runtime,
      capability: this.capability,
      plan,
      token,
      opfsSpill: spillReceipt("continue-in-wasm"),
      readsCanonicalProjectBytes: false,
      materializesWholeDocument: false,
      materializesWholeJson: false,
      policy: WASM_MEMORY64_ACCELERATOR_POLICY,
      release: () => this.releaseCrossRealmReservation(
        createMemory64CrossRealmRelease(token),
      ),
    });
  }

  public acknowledgeCrossRealmReservation(
    tokenCandidate: unknown,
    acknowledgementCandidate: unknown,
  ): Memory64CrossRealmAckReceipt {
    const token = snapshotMemory64CrossRealmReservationToken(tokenCandidate);
    if (!token) return rejectedCrossRealmAck("invalid-token");
    const reservation = this.crossRealmReservations.get(token.reservationId);
    if (!reservation) return rejectedCrossRealmAck("stale-token");
    if (!sameCrossRealmToken(reservation.token, token)) {
      return rejectedCrossRealmAck("forged-token");
    }
    if (
      reservation.state === "pending-ack"
      && this.now() > token.acknowledgementDeadlineMilliseconds
    ) {
      this.releaseCrossRealmReservation(createMemory64CrossRealmRelease(token));
      return rejectedCrossRealmAck("acknowledgement-expired");
    }
    if (reservation.state === "acknowledged") {
      this.releaseCrossRealmReservation(createMemory64CrossRealmRelease(token));
      return rejectedCrossRealmAck("duplicate-ack");
    }

    const acknowledgement = snapshotMemory64CrossRealmAllocationAck(
      acknowledgementCandidate,
    );
    if (
      !acknowledgement
      || acknowledgement.reservationId !== token.reservationId
      || acknowledgement.nonce !== token.nonce
    ) {
      this.releaseCrossRealmReservation(createMemory64CrossRealmRelease(token));
      return rejectedCrossRealmAck("invalid-ack");
    }
    const residentBytes = BigInt(acknowledgement.residentBytes);
    const residentPages = BigInt(acknowledgement.residentPages);
    const authorizedBytes = BigInt(token.authorizedResidentBytes);
    const authorizedPages = BigInt(token.authorizedResidentPages);
    const minimumPages = BigInt(token.minimumResidentPages);
    const runtimeAllowed = acknowledgement.runtime === token.selectedRuntime;
    const addressMatchesRuntime = acknowledgement.runtime === "memory64"
      ? acknowledgement.addressType === "i64"
      : acknowledgement.addressType === "i32";
    if (
      !runtimeAllowed
      || !addressMatchesRuntime
      || residentPages < minimumPages
      || residentPages > authorizedPages
      || residentBytes > authorizedBytes
      || residentBytes !== residentPages * STUDIO_WASM_PAGE_BYTES
    ) {
      this.releaseCrossRealmReservation(createMemory64CrossRealmRelease(token));
      return rejectedCrossRealmAck("invalid-ack");
    }

    this.activeResidentBytesValue -= reservation.residentBytes;
    this.activeResidentPagesValue -= reservation.residentPages;
    reservation.residentBytes = residentBytes;
    reservation.residentPages = residentPages;
    reservation.state = "acknowledged";
    this.activeResidentBytesValue += residentBytes;
    this.activeResidentPagesValue += residentPages;
    return Object.freeze({
      ok: true,
      status: "acknowledged",
      reservationId: token.reservationId,
      workload: token.workload,
      runtime: acknowledgement.runtime,
      residentBytes,
      residentPages,
      authority: "main-realm-memory64-workload-coordinator",
    });
  }

  public releaseCrossRealmReservation(
    candidate: Memory64CrossRealmReservationToken | Memory64CrossRealmRelease | unknown,
  ): boolean {
    const token = snapshotMemory64CrossRealmReservationToken(candidate);
    const release = token
      ? createMemory64CrossRealmRelease(token)
      : snapshotMemory64CrossRealmRelease(candidate);
    if (!release) return false;
    const reservation = this.crossRealmReservations.get(release.reservationId);
    if (!reservation || reservation.token.nonce !== release.nonce) return false;
    this.crossRealmReservations.delete(release.reservationId);
    this.activeResidentBytesValue -= reservation.residentBytes;
    this.activeResidentPagesValue -= reservation.residentPages;
    return true;
  }

  /** Releases only never-ACKed reservations whose Worker handshake timed out. */
  public expireCrossRealmReservations(now = this.now()): number {
    if (!Number.isSafeInteger(now) || now < 0) return 0;
    let released = 0;
    for (const reservation of Array.from(this.crossRealmReservations.values())) {
      if (
        reservation.state === "pending-ack"
        && now > reservation.token.acknowledgementDeadlineMilliseconds
        && this.releaseCrossRealmReservation(
          createMemory64CrossRealmRelease(reservation.token),
        )
      ) released += 1;
    }
    return released;
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const leaseId of Array.from(this.activeLeases.keys())) this.releaseLease(leaseId);
    for (const reservation of Array.from(this.crossRealmReservations.values())) {
      this.releaseCrossRealmReservation(
        createMemory64CrossRealmRelease(reservation.token),
      );
    }
  }

  private allocated(
    plan: WasmScratchWorkingSetPlan,
    allocation: Extract<
      WasmScratchAllocationReceipt,
      { readonly status: "allocated" }
    >,
    runtime: StudioWasmLinearMemoryRuntime,
    source: Memory64PagedWorkloadSource,
    attempts: readonly Memory64WorkloadAttemptReceipt[],
  ): Memory64WorkloadAllocatedReceipt {
    const leaseId = `epoch16-wasm-${this.nextLeaseId.toString()}`;
    this.nextLeaseId += BigInt(1);
    this.activeLeases.set(leaseId, Object.freeze({
      runtime,
      residentBytes: plan.workingSetBytes,
      residentPages: plan.workingSetPages,
    }));
    this.activeResidentBytesValue += plan.workingSetBytes;
    this.activeResidentPagesValue += plan.workingSetPages;
    const lease = Object.freeze({
      leaseId,
      workload: plan.workload,
      runtime,
      plan,
      source,
      chunks: () => iterateWasmScratchChunks(plan),
      release: () => this.releaseLease(leaseId),
    });
    return Object.freeze({
      ok: true,
      status: "allocated",
      workload: plan.workload,
      selectedRuntime: plan.runtime,
      capability: this.capability,
      plan,
      allocation,
      attempts: freezeAttempts(attempts),
      opfsSpill: spillReceipt("continue-in-wasm"),
      lease,
      readsCanonicalProjectBytes: false,
      materializesWholeDocument: false,
      materializesWholeJson: false,
      policy: WASM_MEMORY64_ACCELERATOR_POLICY,
    });
  }

  private backpressure(
    terminal: Memory64WorkloadBackpressureReceipt["terminal"],
    capability: WasmScratchCapabilitySelection,
    attempts: readonly Memory64WorkloadAttemptReceipt[],
  ): Memory64WorkloadBackpressureReceipt {
    return Object.freeze({
      ok: false,
      status: "backpressure",
      workload: terminal.status === "backpressure"
        && "workload" in terminal
        ? terminal.workload
        : attempts.at(-1)?.plan.workload ?? null,
      selectedRuntime: selectedRuntime(capability),
      capability: this.capability,
      attempts: freezeAttempts(attempts),
      terminal,
      opfsSpill: spillReceipt(terminal.action),
      readsCanonicalProjectBytes: false,
      materializesWholeDocument: false,
      materializesWholeJson: false,
      policy: WASM_MEMORY64_ACCELERATOR_POLICY,
    });
  }

  private releaseLease(leaseId: string): boolean {
    const active = this.activeLeases.get(leaseId);
    if (!active) return false;
    this.activeLeases.delete(leaseId);
    this.activeResidentBytesValue -= active.residentBytes;
    this.activeResidentPagesValue -= active.residentPages;
    try {
      this.allocationPort.release?.(active.runtime);
    } catch {
      // The lease is no longer resident even if a custom cleanup hook fails.
    }
    return true;
  }
}

export function createMemory64WorkloadCoordinator(
  options: Memory64WorkloadCoordinatorOptions = {},
): Memory64WorkloadCoordinator {
  return new Memory64WorkloadCoordinator(options);
}

let mainRealmMemory64WorkloadCoordinator: Memory64WorkloadCoordinator | null = null;

/**
 * App-lifetime main-realm budget authority. Dedicated Workers receive only
 * reservation tokens and must never instantiate this singleton themselves.
 */
export function getMainRealmMemory64WorkloadCoordinator(): Memory64WorkloadCoordinator {
  mainRealmMemory64WorkloadCoordinator ??= new Memory64WorkloadCoordinator();
  return mainRealmMemory64WorkloadCoordinator;
}
