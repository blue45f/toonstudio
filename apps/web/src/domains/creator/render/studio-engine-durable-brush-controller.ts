/**
 * Durable vNext brush transaction coordinator.
 *
 * `StudioEngineFutureBrushController` deliberately stops at GPU queue acceptance plus atomic
 * in-memory RGBA16F tile authority. This actor inserts an exact persistence boundary between the
 * tile commit and the future controller's acknowledgement. A public success receipt is produced
 * only after the Storage Worker v2 bridge has returned a complete, identity-matched OPFS ACK.
 *
 * There is no Canvas2D, WebGL, RGBA8 or legacy-command fallback.
 */

import {
  STUDIO_ENGINE_DURABLE_BRUSH_CONTROLLER_VERSION,
  commandSequenceFromAuthorityInput,
  commandSequenceFromSubmission,
  durableReceipt,
  futureReceiptMatches,
  nonNegativeSafeInteger,
  positiveSafeInteger,
  sameAuthorityReceipt,
  storageReceiptMatches,
  type CommittedTileResult,
  type DurableParts,
  type StudioEngineDurableBrushAuthorityBoundary,
  type StudioEngineDurableBrushControllerOptions,
  type StudioEngineDurableBrushControllerStats,
  type StudioEngineDurableBrushJobStage,
  type StudioEngineDurableBrushReceipt,
  type StudioEngineDurableBrushRejectionReason,
  type StudioEngineDurableBrushStorageBoundary,
  type StudioEngineDurableBrushSubmissionResult,
} from "./studio-engine-durable-brush-receipts";
import {
  StudioEngineFutureBrushController,
} from "./studio-engine-future-brush-controller";
import {
  StudioEngineTileStorageBridgeError,
} from "./studio-engine-tile-storage-bridge";

import type {
  StudioEngineFutureBrushCancelResult,
  StudioEngineFutureBrushControllerOptions,
  StudioEngineFutureBrushGpuBoundary,
  StudioEngineFutureBrushRejectionReason,
  StudioEngineFutureBrushSubmissionResult,
} from "./studio-engine-future-brush-controller";
import type { StudioEngineTileCommitResult } from "./studio-engine-tile-authority";
import type {
  StudioEngineTileStorageBridgeErrorCode,
  StudioEngineTileStorageDurableReceipt,
} from "./studio-engine-tile-storage-bridge";

export { STUDIO_ENGINE_DURABLE_BRUSH_CONTROLLER_VERSION };
export type {
  StudioEngineDurableBrushAuthorityBoundary,
  StudioEngineDurableBrushControllerOptions,
  StudioEngineDurableBrushControllerStats,
  StudioEngineDurableBrushJobStage,
  StudioEngineDurableBrushReceipt,
  StudioEngineDurableBrushRejectionReason,
  StudioEngineDurableBrushStorageBoundary,
  StudioEngineDurableBrushSubmissionResult,
};

interface BoundaryFailure {
  readonly reason: "durable-receipt-mismatch" | "storage-rejected";
  readonly storageCode?: StudioEngineTileStorageBridgeErrorCode | "unknown";
}

interface PublicDurableReceipt {
  readonly canonicalPlanHash: string;
  readonly receipt: StudioEngineDurableBrushReceipt;
}

interface PendingJob {
  readonly commandSequence: number | null;
  stage: StudioEngineDurableBrushJobStage;
  failure: BoundaryFailure | null;
}

interface PersistingBoundaryOptions {
  readonly authority: StudioEngineDurableBrushAuthorityBoundary;
  readonly storage: StudioEngineDurableBrushStorageBoundary;
  readonly sessionEpoch: number;
  readonly onStage: (
    commandSequence: number,
    stage: "authority" | "storage" | "durable",
  ) => void;
  readonly onFailure: (commandSequence: number, failure: BoundaryFailure) => void;
  readonly onDurable: (commandSequence: number, parts: DurableParts) => void;
}

function storageFailure(error: unknown): BoundaryFailure {
  if (error instanceof StudioEngineTileStorageBridgeError) {
    return Object.freeze({
      reason: "storage-rejected",
      storageCode: error.code,
    });
  }
  return Object.freeze({
    reason: "storage-rejected",
    storageCode: "unknown",
  });
}

class PersistingTileBoundary {
  private readonly authority: StudioEngineDurableBrushAuthorityBoundary;
  private readonly storage: StudioEngineDurableBrushStorageBoundary;
  private readonly sessionEpoch: number;
  private readonly onStage: PersistingBoundaryOptions["onStage"];
  private readonly onFailure: PersistingBoundaryOptions["onFailure"];
  private readonly onDurable: PersistingBoundaryOptions["onDurable"];
  private readonly committedBySequence = new Map<number, CommittedTileResult>();

  public constructor(options: PersistingBoundaryOptions) {
    this.authority = options.authority;
    this.storage = options.storage;
    this.sessionEpoch = options.sessionEpoch;
    this.onStage = options.onStage;
    this.onFailure = options.onFailure;
    this.onDurable = options.onDurable;
  }

  public async commit(input: unknown): Promise<StudioEngineTileCommitResult> {
    const commandSequence = commandSequenceFromAuthorityInput(input);
    if (!commandSequence) throw new TypeError("Durable tile command sequence is invalid.");
    this.onStage(commandSequence, "authority");
    const authorityResult = await this.authority.commit(input);
    if (authorityResult.status === "rejected") return authorityResult;

    let committed: CommittedTileResult;
    const cached = this.committedBySequence.get(commandSequence);
    if (authorityResult.status === "committed") {
      if (cached && !sameAuthorityReceipt(cached.receipt, authorityResult.receipt)) {
        const failure = Object.freeze<BoundaryFailure>({
          reason: "durable-receipt-mismatch",
        });
        this.onFailure(commandSequence, failure);
        throw new Error("Authority replay receipt changed.");
      }
      committed = authorityResult;
      this.committedBySequence.set(commandSequence, authorityResult);
    } else {
      if (cached) {
        if (!sameAuthorityReceipt(cached.receipt, authorityResult.receipt)) {
          const failure = Object.freeze<BoundaryFailure>({
            reason: "durable-receipt-mismatch",
          });
          this.onFailure(commandSequence, failure);
          throw new Error("Authority duplicate receipt does not match the committed result.");
        }
        committed = cached;
      } else {
        const journalBytes = this.authority.journalRecord?.(
          authorityResult.receipt.journalSequence,
        );
        if (
          !journalBytes
          || journalBytes.byteLength !== authorityResult.receipt.journalByteLength
        ) {
          const failure = Object.freeze<BoundaryFailure>({
            reason: "durable-receipt-mismatch",
          });
          this.onFailure(commandSequence, failure);
          throw new Error("Authority duplicate has no exact journal replay payload.");
        }
        committed = Object.freeze({
          status: "committed",
          receipt: authorityResult.receipt,
          journalBytes: new Uint8Array(journalBytes),
        });
        this.committedBySequence.set(commandSequence, committed);
      }
    }

    this.onStage(commandSequence, "storage");
    let storageReceipt: StudioEngineTileStorageDurableReceipt;
    try {
      storageReceipt = await this.storage.persist(committed);
    } catch (error) {
      const failure = storageFailure(error);
      this.onFailure(commandSequence, failure);
      throw error;
    }
    if (!storageReceiptMatches(storageReceipt, committed.receipt, this.sessionEpoch)) {
      const failure = Object.freeze<BoundaryFailure>({
        reason: "durable-receipt-mismatch",
      });
      this.onFailure(commandSequence, failure);
      throw new Error("Storage receipt does not match the tile authority commit.");
    }

    this.onDurable(commandSequence, Object.freeze({
      authority: committed.receipt,
      storage: storageReceipt,
    }));
    this.onStage(commandSequence, "durable");
    return authorityResult;
  }
}

function rejected(
  reason: StudioEngineDurableBrushRejectionReason,
  details: {
    readonly futureReason?: StudioEngineFutureBrushRejectionReason;
    readonly storageCode?: StudioEngineTileStorageBridgeErrorCode | "unknown";
  } = {},
): StudioEngineDurableBrushSubmissionResult {
  return Object.freeze({
    status: "rejected",
    reason,
    ...details,
  });
}

export class StudioEngineDurableBrushController {
  private readonly sessionEpoch: number;
  private readonly strokeEpoch: number;
  private readonly webGpu: StudioEngineFutureBrushGpuBoundary;
  private readonly specialistGpu:
    | NonNullable<StudioEngineFutureBrushControllerOptions["specialistGpu"]>
    | null;
  private readonly tileAuthority: StudioEngineDurableBrushAuthorityBoundary;
  private readonly storage: StudioEngineDurableBrushStorageBoundary;
  private readonly future: StudioEngineFutureBrushController;
  private readonly durableBySequence = new Map<number, DurableParts>();
  private readonly publicReceiptBySequence = new Map<number, PublicDurableReceipt>();
  private readonly pendingBySequence = new Map<number, Set<PendingJob>>();
  private readonly activePromises = new Set<Promise<unknown>>();

  private disposed = false;
  private disposePromise: Promise<void> | null = null;
  private storageRetryBlocked = false;

  public constructor(options: StudioEngineDurableBrushControllerOptions) {
    if (
      !positiveSafeInteger(options.sessionEpoch)
      || !positiveSafeInteger(options.strokeEpoch)
      || !positiveSafeInteger(options.resizeEpoch)
      || !positiveSafeInteger(options.deviceEpoch)
      || (
        options.initialCommandSequence !== undefined
        && !nonNegativeSafeInteger(options.initialCommandSequence)
      )
      || (
        options.initialGpuRequestSequence !== undefined
        && !nonNegativeSafeInteger(options.initialGpuRequestSequence)
      )
      || !options.webGpu
      || typeof options.webGpu.execute !== "function"
      || (
        options.specialistGpu !== undefined
        && (
          !options.specialistGpu
          || typeof options.specialistGpu.execute !== "function"
        )
      )
      || !options.tileAuthority
      || typeof options.tileAuthority.commit !== "function"
      || !options.storage
      || typeof options.storage.persist !== "function"
    ) {
      throw new TypeError("Durable brush controller options are invalid.");
    }
    this.sessionEpoch = options.sessionEpoch;
    this.strokeEpoch = options.strokeEpoch;
    this.webGpu = options.webGpu;
    this.specialistGpu = options.specialistGpu ?? null;
    this.tileAuthority = options.tileAuthority;
    this.storage = options.storage;

    const boundary = new PersistingTileBoundary({
      authority: this.tileAuthority,
      storage: this.storage,
      sessionEpoch: this.sessionEpoch,
      onStage: (sequence, stage) => this.markStage(sequence, stage),
      onFailure: (sequence, failure) => this.recordFailure(sequence, failure),
      onDurable: (sequence, parts) => {
        this.durableBySequence.set(sequence, parts);
        this.storageRetryBlocked = false;
      },
    });
    this.future = new StudioEngineFutureBrushController({
      sessionEpoch: options.sessionEpoch,
      strokeEpoch: options.strokeEpoch,
      resizeEpoch: options.resizeEpoch,
      deviceEpoch: options.deviceEpoch,
      // Resource disposal is owned below so the async Storage Worker closes before authority/GPU.
      webGpu: {
        execute: (frame) => this.webGpu.execute(frame),
      },
      ...(this.specialistGpu
        ? {
          specialistGpu: {
            execute: (request, signal) => this.specialistGpu!.execute(
              request,
              signal,
            ),
            notifyDeviceLoss: (reason) => (
              this.specialistGpu!.notifyDeviceLoss?.(reason)
            ),
          },
        }
        : {}),
      tileAuthority: {
        commit: (input) => boundary.commit(input),
      },
      initialCommandSequence: options.initialCommandSequence,
      initialGpuRequestSequence: options.initialGpuRequestSequence,
      maximumDabs: options.maximumDabs,
      lower: options.lower,
      adapt: options.adapt,
    });
  }

  public stats(): StudioEngineDurableBrushControllerStats {
    const activeStages: Record<StudioEngineDurableBrushJobStage, number> = {
      future: 0,
      authority: 0,
      storage: 0,
      durable: 0,
      done: 0,
    };
    for (const jobs of this.pendingBySequence.values()) {
      for (const job of jobs) activeStages[job.stage] += 1;
    }
    return Object.freeze({
      disposed: this.disposed,
      activeSubmissions: this.activePromises.size,
      durableReceiptCount: this.publicReceiptBySequence.size,
      storageRetryBlocked: this.storageRetryBlocked,
      activeStages: Object.freeze(activeStages),
    });
  }

  public submit(input: unknown): Promise<StudioEngineDurableBrushSubmissionResult> {
    if (this.disposed) return Promise.resolve(rejected("disposed"));
    const commandSequence = commandSequenceFromSubmission(input);
    const job: PendingJob = {
      commandSequence,
      stage: "future",
      failure: null,
    };
    this.register(job);
    const run = this.future.submit(input).then(
      (result) => this.finalize(result, job),
      () => rejected("tile-authority-rejected"),
    ).finally(() => {
      job.stage = "done";
      this.unregister(job);
    });
    this.activePromises.add(run);
    void run.then(
      () => this.activePromises.delete(run),
      () => this.activePromises.delete(run),
    );
    return run;
  }

  public cancel(commandSequence: number): StudioEngineFutureBrushCancelResult {
    if (!positiveSafeInteger(commandSequence)) {
      return Object.freeze({ status: "not-found", commandSequence });
    }
    if (this.disposed) return Object.freeze({ status: "disposed", commandSequence });
    if (this.durableBySequence.has(commandSequence)) {
      return Object.freeze({ status: "already-committed", commandSequence });
    }
    const jobs = this.pendingBySequence.get(commandSequence);
    if (jobs && [...jobs].some((job) => (
      job.stage === "authority"
      || job.stage === "storage"
      || job.stage === "durable"
    ))) {
      return Object.freeze({ status: "too-late", commandSequence });
    }
    return this.future.cancel(commandSequence);
  }

  public notifyDeviceLost(): void {
    this.future.notifyDeviceLost();
  }

  /**
   * Explicit terminal order:
   * 1. stop/cancel the future transaction actor;
   * 2. abort and drain Storage Worker persistence;
   * 3. wait for public submissions to settle;
   * 4. dispose document authority;
   * 5. dispose the GPU mirror.
   */
  public dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.future.dispose();
    this.disposePromise = (async () => {
      try {
        await this.storage.dispose?.();
      } catch {
        // The durability boundary remains terminal even when transport teardown fails.
      }
      await Promise.allSettled([...this.activePromises]);
      try {
        await this.tileAuthority.dispose?.();
      } catch {
        // Authority ownership is terminal.
      }
      try {
        await this.specialistGpu?.dispose?.();
      } catch {
        // Specialist GPU ownership is terminal.
      }
      try {
        this.webGpu.dispose?.();
      } catch {
        // GPU ownership is terminal.
      }
      this.pendingBySequence.clear();
    })();
    return this.disposePromise;
  }

  private finalize(
    result: StudioEngineFutureBrushSubmissionResult,
    job: PendingJob,
  ): StudioEngineDurableBrushSubmissionResult {
    if (result.status === "rejected") {
      if (job.failure) {
        this.storageRetryBlocked = job.failure.reason === "storage-rejected";
        return rejected(job.failure.reason, {
          futureReason: result.reason,
          storageCode: job.failure.storageCode,
        });
      }
      return rejected(result.reason, { futureReason: result.reason });
    }
    const commandSequence = result.receipt.commandSequence;
    const parts = this.durableBySequence.get(commandSequence);
    if (
      !parts
      || !futureReceiptMatches(
        result.receipt,
        parts.authority,
        this.sessionEpoch,
        this.strokeEpoch,
      )
      || !storageReceiptMatches(parts.storage, parts.authority, this.sessionEpoch)
    ) {
      return rejected("durable-receipt-mismatch");
    }
    const cached = this.publicReceiptBySequence.get(commandSequence);
    if (cached) {
      if (cached.canonicalPlanHash !== result.receipt.canonicalPlanHash) {
        return rejected("durable-receipt-mismatch");
      }
      job.stage = "durable";
      return Object.freeze({
        status: result.status,
        receipt: cached.receipt,
      });
    }
    const receipt = durableReceipt(result.receipt, parts);
    this.publicReceiptBySequence.set(commandSequence, Object.freeze({
      canonicalPlanHash: result.receipt.canonicalPlanHash,
      receipt,
    }));
    job.stage = "durable";
    return Object.freeze({
      status: result.status,
      receipt,
    });
  }

  private register(job: PendingJob): void {
    if (job.commandSequence === null) return;
    const jobs = this.pendingBySequence.get(job.commandSequence) ?? new Set();
    jobs.add(job);
    this.pendingBySequence.set(job.commandSequence, jobs);
  }

  private unregister(job: PendingJob): void {
    if (job.commandSequence === null) return;
    const jobs = this.pendingBySequence.get(job.commandSequence);
    jobs?.delete(job);
    if (jobs?.size === 0) this.pendingBySequence.delete(job.commandSequence);
  }

  private activeJob(commandSequence: number): PendingJob | null {
    const jobs = this.pendingBySequence.get(commandSequence);
    if (!jobs) return null;
    return [...jobs].find((job) => job.stage !== "done") ?? null;
  }

  private markStage(
    commandSequence: number,
    stage: "authority" | "storage" | "durable",
  ): void {
    const job = this.activeJob(commandSequence);
    if (job) job.stage = stage;
  }

  private recordFailure(commandSequence: number, failure: BoundaryFailure): void {
    const job = this.activeJob(commandSequence);
    if (job) job.failure = failure;
    if (failure.reason === "storage-rejected") this.storageRetryBlocked = true;
  }
}
