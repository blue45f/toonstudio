import { StudioWasmLinearMemoryRuntime } from "../wasm64/core-runtime/studio-wasm64-memory-governor";

import type {
  Memory64CrossRealmReservationToken,
  Memory64CrossRealmRuntime,
} from "./Memory64CrossRealmProtocol";
import {
  WASM_MEMORY64_ACCELERATOR_POLICY,
  type WasmExactMemoryRuntime,
  type WasmMemory64CapabilityReceipt,
  type WasmScratchAllocationReceipt,
  type WasmScratchAllocationRequest,
  type WasmScratchBackpressureReceipt,
  type WasmScratchCapabilitySelection,
  type WasmScratchChunkDescriptor,
  type WasmScratchRuntimeBudget,
  type WasmScratchWorkingSetPlan,
  type WasmScratchWorkingSetRequest,
  type WasmScratchWorkload,
} from "./WasmMemory64Capability";

export const EPOCH16_MEMORY64_PRODUCT_WORKLOADS = Object.freeze([
  "brush",
  "texture",
  "scene3d",
  "physics",
  "vision",
  "project",
  "animation",
] as const satisfies readonly WasmScratchWorkload[]);

/**
 * A workload supplies only an OPFS/CAS range identity. Canonical JSON, project IR,
 * decoded whole-document bytes, and other payload objects are deliberately absent.
 */
export interface Memory64PagedWorkloadSource {
  readonly authority: "opfs-cas-paging";
  readonly access: "paged-range-only";
  readonly objectDigest?: string;
}

export interface Memory64WorkloadRequest
  extends WasmScratchWorkingSetRequest {
  readonly budget: WasmScratchRuntimeBudget;
  readonly source: Memory64PagedWorkloadSource;
}

export interface Memory64WorkloadAllocationPort {
  allocate(request: WasmScratchAllocationRequest): StudioWasmLinearMemoryRuntime;
  release?(runtime: StudioWasmLinearMemoryRuntime): void;
}

export interface Memory64WorkloadCoordinatorOptions {
  /** Exact runtime selected before this coordinator accepts any operation. */
  readonly selectedRuntime?: WasmExactMemoryRuntime;
  /** Test/embedding seam. It is invoked exactly once for one coordinator. */
  readonly capabilityProbe?: () => WasmMemory64CapabilityReceipt;
  /** Used by the default one-probe allocator; omitted resolves the global host. */
  readonly webAssembly?: typeof WebAssembly | null;
  readonly allocationPort?: Memory64WorkloadAllocationPort;
  /** Opaque capability nonce seam. Production uses Web Crypto. */
  readonly crossRealmNonceFactory?: () => string;
  /** Monotonic wall-clock seam used only for the pre-ACK deadline. */
  readonly now?: () => number;
  readonly crossRealmAcknowledgementTimeoutMs?: number;
}

export interface Memory64WorkloadAttemptReceipt {
  readonly plan: WasmScratchWorkingSetPlan;
  readonly allocation: WasmScratchAllocationReceipt;
}

export interface Memory64WorkloadOpfsSpillReceipt {
  readonly disposition: "not-required" | "available" | "required";
  readonly authority: "opfs-cas-paging";
  readonly access: "paged-range-only";
  readonly action:
    | "continue-in-wasm"
    | WasmScratchBackpressureReceipt["action"];
}

export interface Memory64WorkloadLease {
  readonly leaseId: string;
  readonly workload: WasmScratchWorkload;
  readonly runtime: StudioWasmLinearMemoryRuntime;
  readonly plan: WasmScratchWorkingSetPlan;
  readonly source: Memory64PagedWorkloadSource;
  /** Creates descriptors lazily and never accumulates the logical job. */
  chunks(): Generator<WasmScratchChunkDescriptor, void, undefined>;
  release(): boolean;
}

export interface Memory64WorkloadAllocatedReceipt {
  readonly ok: true;
  readonly status: "allocated";
  readonly workload: WasmScratchWorkload;
  readonly selectedRuntime: WasmExactMemoryRuntime;
  readonly capability: WasmMemory64CapabilityReceipt;
  readonly plan: WasmScratchWorkingSetPlan;
  readonly allocation: Extract<
    WasmScratchAllocationReceipt,
    { readonly status: "allocated" }
  >;
  readonly attempts: readonly Memory64WorkloadAttemptReceipt[];
  readonly opfsSpill: Memory64WorkloadOpfsSpillReceipt;
  readonly lease: Memory64WorkloadLease;
  readonly readsCanonicalProjectBytes: false;
  readonly materializesWholeDocument: false;
  readonly materializesWholeJson: false;
  readonly policy: typeof WASM_MEMORY64_ACCELERATOR_POLICY;
}

export interface Memory64WorkloadBackpressureReceipt {
  readonly ok: false;
  readonly status: "backpressure";
  readonly workload: WasmScratchWorkload | null;
  readonly selectedRuntime:
    | "memory64"
    | "memory32-requested"
    | "unavailable";
  readonly capability: WasmMemory64CapabilityReceipt;
  readonly attempts: readonly Memory64WorkloadAttemptReceipt[];
  /** Exact planner/allocation receipt; no failure or recommended action is erased. */
  readonly terminal:
    | WasmScratchBackpressureReceipt
    | Extract<
        WasmScratchAllocationReceipt,
        { readonly status: "backpressure" }
      >;
  readonly opfsSpill: Memory64WorkloadOpfsSpillReceipt;
  readonly readsCanonicalProjectBytes: false;
  readonly materializesWholeDocument: false;
  readonly materializesWholeJson: false;
  readonly policy: typeof WASM_MEMORY64_ACCELERATOR_POLICY;
}

export type Memory64WorkloadReceipt =
  | Memory64WorkloadAllocatedReceipt
  | Memory64WorkloadBackpressureReceipt;

export interface Memory64CrossRealmReservedReceipt {
  readonly ok: true;
  readonly status: "reserved";
  readonly workload: WasmScratchWorkload;
  readonly selectedRuntime: Memory64CrossRealmRuntime;
  readonly capability: WasmMemory64CapabilityReceipt;
  readonly plan: WasmScratchWorkingSetPlan;
  readonly token: Memory64CrossRealmReservationToken;
  readonly opfsSpill: Memory64WorkloadOpfsSpillReceipt;
  readonly readsCanonicalProjectBytes: false;
  readonly materializesWholeDocument: false;
  readonly materializesWholeJson: false;
  readonly policy: typeof WASM_MEMORY64_ACCELERATOR_POLICY;
  release(): boolean;
}

export type Memory64CrossRealmReservationReceipt =
  | Memory64CrossRealmReservedReceipt
  | Memory64WorkloadBackpressureReceipt;

export type Memory64CrossRealmAckRejectionReason =
  | "invalid-token"
  | "forged-token"
  | "stale-token"
  | "acknowledgement-expired"
  | "invalid-ack"
  | "duplicate-ack";

export type Memory64CrossRealmAckReceipt =
  | Readonly<{
      readonly ok: true;
      readonly status: "acknowledged";
      readonly reservationId: string;
      readonly workload: WasmScratchWorkload;
      readonly runtime: Memory64CrossRealmRuntime;
      readonly residentBytes: bigint;
      readonly residentPages: bigint;
      readonly authority: "main-realm-memory64-workload-coordinator";
    }>
  | Readonly<{
      readonly ok: false;
      readonly status: "rejected";
      readonly reason: Memory64CrossRealmAckRejectionReason;
    }>;

interface StudioMemory64Descriptor {
  readonly address: "i64";
  readonly initial: bigint;
  readonly maximum: bigint;
}

interface StudioMemory32Descriptor {
  readonly address: "i32";
  readonly initial: number;
  readonly maximum: number;
}

type StudioMemoryConstructor = new (
  descriptor: StudioMemory64Descriptor | StudioMemory32Descriptor,
) => WebAssembly.Memory;

export interface ActiveMemory64Lease {
  readonly runtime: StudioWasmLinearMemoryRuntime;
  readonly residentBytes: bigint;
  readonly residentPages: bigint;
}

export interface ActiveCrossRealmReservation {
  readonly token: Memory64CrossRealmReservationToken;
  readonly plan: WasmScratchWorkingSetPlan;
  state: "pending-ack" | "acknowledged";
  residentBytes: bigint;
  residentPages: bigint;
}

export const REQUEST_KEYS = new Set([
  "workload",
  "logicalByteLength",
  "preferredChunkBytes",
  "minimumChunkBytes",
  "budget",
  "source",
]);
const SOURCE_KEYS = new Set(["authority", "access", "objectDigest"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isWorkload(value: unknown): value is WasmScratchWorkload {
  return WASM_MEMORY64_ACCELERATOR_POLICY.workloads.some(
    (candidate) => candidate === value,
  );
}

export function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): boolean {
  return Object.keys(value).every((key) => allowed.has(key));
}

export function isPagedSource(value: unknown): value is Memory64PagedWorkloadSource {
  if (!isRecord(value) || !hasOnlyKeys(value, SOURCE_KEYS)) return false;
  if (
    value.authority !== "opfs-cas-paging"
    || value.access !== "paged-range-only"
  ) return false;
  return value.objectDigest === undefined
    || (
      typeof value.objectDigest === "string"
      && value.objectDigest.trim().length > 0
      && value.objectDigest.length <= 512
    );
}

export function freezeAttempts(
  attempts: readonly Memory64WorkloadAttemptReceipt[],
): readonly Memory64WorkloadAttemptReceipt[] {
  return Object.freeze(attempts.slice());
}

export function spillReceipt(
  action: Memory64WorkloadOpfsSpillReceipt["action"],
): Memory64WorkloadOpfsSpillReceipt {
  return Object.freeze({
    disposition: action === "continue-in-wasm"
      ? "not-required"
      : action === "stream-through-opfs"
        ? "required"
        : "available",
    authority: "opfs-cas-paging",
    access: "paged-range-only",
    action,
  });
}

export function invalidRequestReceipt(
  workload: WasmScratchWorkload | null,
): WasmScratchBackpressureReceipt {
  return Object.freeze({
    ok: false,
    status: "backpressure",
    workload,
    reason: "invalid-request",
    action: "stream-through-opfs",
    message:
      "Memory64 workloads accept only bounded OPFS/CAS range descriptors; whole JSON, IR, or payload objects are forbidden.",
    recommendedPages: BigInt(0),
    policy: WASM_MEMORY64_ACCELERATOR_POLICY,
  });
}

export function normalizeCapability(
  capability: WasmMemory64CapabilityReceipt,
): WasmScratchCapabilitySelection {
  return Object.freeze({
    selectedRuntime: capability.selectedRuntime,
  });
}

export function createDefaultAllocationPort(
  override: typeof WebAssembly | null | undefined,
): Memory64WorkloadAllocationPort {
  return Object.freeze({
    allocate(request: WasmScratchAllocationRequest) {
      const webAssembly = override === undefined
        ? globalThis.WebAssembly
        : override;
      if (!webAssembly) throw new Error("WebAssembly is unavailable");
      const MemoryConstructor =
        webAssembly.Memory as unknown as StudioMemoryConstructor;
      const memory = request.addressType === "i64"
        ? new MemoryConstructor({
            address: "i64",
            initial: request.initialPages,
            maximum: request.maximumPages,
          })
        : new MemoryConstructor({
            address: "i32",
            initial: Number(request.initialPages),
            maximum: Number(request.maximumPages),
          });
      return new StudioWasmLinearMemoryRuntime({
        memory,
        addressType: request.addressType,
        selection: request.addressType === "i64"
          ? "memory64"
          : "memory32-requested",
        maximumPages: request.maximumPages,
      });
    },
  });
}

export function selectedRuntime(
  selection: WasmScratchCapabilitySelection,
): Memory64WorkloadBackpressureReceipt["selectedRuntime"] {
  return selection.selectedRuntime;
}

function nonNegativeBudgetValue(value: number | bigint | undefined): bigint | null {
  if (value === undefined) return BigInt(0);
  if (typeof value === "bigint") return value >= BigInt(0) ? value : null;
  return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
}

export function reserveActiveResidentBytes(
  budget: WasmScratchRuntimeBudget,
  activeResidentBytes: bigint,
): WasmScratchRuntimeBudget {
  const hostReservedBytes = nonNegativeBudgetValue(budget.reservedBytes);
  if (hostReservedBytes === null) return budget;
  return Object.freeze({
    availableBytes: budget.availableBytes,
    availablePages: budget.availablePages,
    reservedBytes: hostReservedBytes + activeResidentBytes,
  });
}

export function defaultCrossRealmNonce(): string {
  const crypto = globalThis.crypto;
  if (typeof crypto?.getRandomValues !== "function") {
    throw new Error("Web Crypto is required for cross-realm Memory64 reservations");
  }
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function validTimeout(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function sameCrossRealmToken(
  left: Memory64CrossRealmReservationToken,
  right: Memory64CrossRealmReservationToken,
): boolean {
  return left.kind === right.kind
    && left.version === right.version
    && left.reservationId === right.reservationId
    && left.nonce === right.nonce
    && left.workload === right.workload
    && left.selectedRuntime === right.selectedRuntime
    && left.authorizedResidentBytes === right.authorizedResidentBytes
    && left.authorizedResidentPages === right.authorizedResidentPages
    && left.minimumResidentPages === right.minimumResidentPages
    && left.acknowledgementDeadlineMilliseconds
      === right.acknowledgementDeadlineMilliseconds
    && left.source.authority === right.source.authority
    && left.source.access === right.source.access
    && left.source.objectDigest === right.source.objectDigest
    && left.canonicalWritesAllowed === right.canonicalWritesAllowed
    && left.persistenceWritesAllowed === right.persistenceWritesAllowed;
}

export function rejectedCrossRealmAck(
  reason: Memory64CrossRealmAckRejectionReason,
): Memory64CrossRealmAckReceipt {
  return Object.freeze({ ok: false, status: "rejected", reason });
}
