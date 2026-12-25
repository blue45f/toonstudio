import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  StudioCodecCertificationAuthoritySignature,
  StudioCodecCertificationAuthorityExecutionVerificationResult,
  StudioCodecCertificationAuthorityExecutionVerifier,
} from "./studio-codec-certification-authority.service";
import {
  MIN_REPLAY_TOMBSTONE_MS,
  MAX_CLOCK_SKEW_MS,
  ADMISSION_LEASE_MS,
  EXECUTION_RESERVATION_LEASE_MS,
  IdentifierSchema,
  StudioCodecCertificationPrincipalBindingSchema,
  type StudioCodecCertificationPrincipalBinding,
  DurableSignatureSchema,
  ExecutionReservationResultSchema,
  ExecutionCompletionResultSchema,
  type StudioCodecCertificationExecutionEvidenceRepository,
  type StudioCodecCertificationImmutableObjectReader,
  AdmissionResultSchema,
  type StudioCodecCertificationDistributedAdmission,
  type StudioCodecCertificationExecutionEvidenceClock,
  StudioCodecCertificationExecutionEvidenceError,
  fail,
  parseStrict,
  sameDigest,
  samePrincipal,
  sameDurableSignature,
  independentlyHashObject,
} from "./studio-codec-certification-execution-evidence-contracts";

export {
  STUDIO_CODEC_CERTIFICATION_EXECUTION_EVIDENCE_VERSION,
  STUDIO_CODEC_CERTIFICATION_EXECUTION_EVIDENCE_KIND,
  StudioCodecCertificationPrincipalBindingSchema,
  StudioCodecCertificationExecutionEvidenceRecordSchema,
  StudioCodecCertificationExecutionEvidenceError,
} from "./studio-codec-certification-execution-evidence-contracts";
export type {
  StudioCodecCertificationPrincipalBinding,
  StudioCodecCertificationExecutionEvidenceRecord,
  StudioCodecCertificationExecutionEvidenceRepository,
  StudioCodecCertificationImmutableObjectReader,
  StudioCodecCertificationDistributedAdmission,
  StudioCodecCertificationExecutionEvidenceClock,
  StudioCodecCertificationExecutionEvidenceErrorCode,
} from "./studio-codec-certification-execution-evidence-contracts";

/**
 * Request-bound verifier for the production authority. The principal binding
 * is supplied by the server authentication layer at construction time, never
 * parsed from the certificate-signing request.
 */
export class StudioCodecCertificationExecutionEvidenceVerifier
implements StudioCodecCertificationAuthorityExecutionVerifier {
  private readonly principalBinding: StudioCodecCertificationPrincipalBinding;

  constructor(
    private readonly repository:
      StudioCodecCertificationExecutionEvidenceRepository,
    private readonly objectReader:
      StudioCodecCertificationImmutableObjectReader,
    private readonly admission: StudioCodecCertificationDistributedAdmission,
    principalBinding: unknown,
    private readonly clock: StudioCodecCertificationExecutionEvidenceClock = {
      now: () => Date.now(),
    }
  ) {
    this.principalBinding = parseStrict(
      StudioCodecCertificationPrincipalBindingSchema,
      principalBinding,
      "INVALID_CONFIGURATION"
    );
  }

  private async releaseAdmissionLease(
    leaseId: string,
    outcome: "rejected" | "reserved"
  ): Promise<void> {
    try {
      await this.admission.release({
        leaseId,
        outcome,
        // Admission cleanup is server-owned and must survive caller abort.
        signal: new AbortController().signal,
      });
    } catch {
      fail("ADMISSION_FAILED");
    }
  }

  async complete(
    request: Parameters<
      NonNullable<
        StudioCodecCertificationAuthorityExecutionVerifier["complete"]
      >
    >[0]
  ): Promise<boolean> {
    const executionId = parseStrict(
      IdentifierSchema,
      request.executionId,
      "EVIDENCE_REPOSITORY_FAILED"
    );
    const reservationId = parseStrict(
      IdentifierSchema,
      request.reservationId,
      "EVIDENCE_REPOSITORY_FAILED"
    );
    const attemptId = parseStrict(
      IdentifierSchema,
      request.attemptId,
      "EVIDENCE_REPOSITORY_FAILED"
    );
    const admissionLeaseId = parseStrict(
      IdentifierSchema,
      request.admissionLeaseId,
      "EVIDENCE_REPOSITORY_FAILED"
    );
    const outcome = parseStrict(
      z.enum(["consume", "reject", "release"]),
      request.outcome,
      "EVIDENCE_REPOSITORY_FAILED"
    );
    const signature = outcome === "consume"
      ? parseStrict(
          DurableSignatureSchema,
          "signature" in request ? request.signature : undefined,
          "EVIDENCE_REPOSITORY_FAILED"
        )
      : null;
    if (outcome !== "consume" && "signature" in request) {
      fail("EVIDENCE_REPOSITORY_FAILED");
    }
    if (
      signature
      && signature.executionId !== executionId
    ) {
      fail("EVIDENCE_REPOSITORY_FAILED");
    }
    if (request.signal.aborted) {
      await this.releaseAdmissionLease(admissionLeaseId, "rejected");
      fail("ABORTED");
    }
    let nowEpochMs: number;
    try {
      nowEpochMs = this.clock.now();
    } catch {
      await this.releaseAdmissionLease(admissionLeaseId, "rejected");
      return fail("INVALID_CONFIGURATION");
    }
    if (!Number.isSafeInteger(nowEpochMs) || nowEpochMs < 0) {
      await this.releaseAdmissionLease(admissionLeaseId, "rejected");
      fail("INVALID_CONFIGURATION");
    }
    const finalizedAt = new Date(nowEpochMs).toISOString();
    const minimumReplayTombstoneExpiresAt = new Date(
      nowEpochMs + MIN_REPLAY_TOMBSTONE_MS
    ).toISOString();
    let completionFailed = false;
    try {
      let rawCompletion: unknown;
      try {
        const completionRequest = outcome === "consume"
          ? {
              executionId,
              reservationId,
              attemptId,
              principalBinding: this.principalBinding,
              outcome,
              signature:
                signature as StudioCodecCertificationAuthoritySignature,
              finalizedAt,
              minimumReplayTombstoneExpiresAt,
              signal: request.signal,
            } as const
          : {
              executionId,
              reservationId,
              attemptId,
              principalBinding: this.principalBinding,
              outcome,
              finalizedAt,
              minimumReplayTombstoneExpiresAt,
              signal: request.signal,
            } as const;
        rawCompletion = await this.repository.completeOneUse(
          completionRequest
        );
      } catch {
        if (request.signal.aborted) fail("ABORTED");
        fail("EVIDENCE_REPOSITORY_FAILED");
      }
      const completion = parseStrict(
        ExecutionCompletionResultSchema,
        rawCompletion,
        "EVIDENCE_REPOSITORY_FAILED"
      );
      if (outcome === "release") {
        if (
          completion.status !== "released"
          || completion.executionId !== executionId
          || completion.reservationId !== reservationId
          || completion.attemptId !== attemptId
        ) {
          fail("EXECUTION_UNAVAILABLE");
        }
        return true;
      }
      if (
        outcome === "consume"
        && completion.status !== "consumed"
        && completion.status !== "already-consumed"
      ) {
        fail("EXECUTION_UNAVAILABLE");
      }
      if (
        outcome === "reject"
        && completion.status !== "rejected"
        && completion.status !== "already-rejected"
      ) {
        fail("EXECUTION_UNAVAILABLE");
      }
      if (
        !("executionId" in completion)
        || completion.executionId !== executionId
        || completion.reservationId !== reservationId
        || completion.attemptId !== attemptId
      ) {
        fail("EXECUTION_UNAVAILABLE");
      }
      if (!("consumedAt" in completion)) {
        fail("EXECUTION_UNAVAILABLE");
      }
      const consumedAtEpochMs = Date.parse(completion.consumedAt);
      if (
        (
          (
            completion.status === "consumed"
            || completion.status === "rejected"
          )
          && Math.abs(consumedAtEpochMs - nowEpochMs) > MAX_CLOCK_SKEW_MS
        )
        || Date.parse(completion.replayTombstoneExpiresAt)
          < consumedAtEpochMs + MIN_REPLAY_TOMBSTONE_MS
        || (
          outcome === "consume"
          && (
            !("signature" in completion)
            || !sameDurableSignature(
              completion.signature,
              signature as StudioCodecCertificationAuthoritySignature
            )
          )
        )
      ) {
        fail("EVIDENCE_REPOSITORY_FAILED");
      }
      return true;
    } catch (error) {
      completionFailed = true;
      throw error;
    } finally {
      if (completionFailed) {
        try {
          await this.releaseAdmissionLease(
            admissionLeaseId,
            outcome === "consume" ? "reserved" : "rejected"
          );
        } catch {
          // Preserve the primary repository/fencing failure.
        }
      } else {
        await this.releaseAdmissionLease(
          admissionLeaseId,
          outcome === "consume" ? "reserved" : "rejected"
        );
      }
    }
  }

  async verify(
    request: Parameters<
      StudioCodecCertificationAuthorityExecutionVerifier["verify"]
    >[0]
  ): Promise<StudioCodecCertificationAuthorityExecutionVerificationResult> {
    if (request.signal.aborted) fail("ABORTED");
    let nowEpochMs: number;
    try {
      nowEpochMs = this.clock.now();
    } catch {
      return fail("INVALID_CONFIGURATION");
    }
    if (!Number.isSafeInteger(nowEpochMs) || nowEpochMs < 0) {
      fail("INVALID_CONFIGURATION");
    }
    const reservedAt = new Date(nowEpochMs).toISOString();
    const reservationExpiresAt = new Date(
      nowEpochMs + EXECUTION_RESERVATION_LEASE_MS
    ).toISOString();
    const minimumReplayTombstoneExpiresAt = new Date(
      nowEpochMs + MIN_REPLAY_TOMBSTONE_MS
    ).toISOString();

    let rawAdmission: unknown;
    try {
      rawAdmission = await this.admission.acquire({
        tenantId: this.principalBinding.tenantId,
        subjectId: this.principalBinding.subjectId,
        executionId: request.executionId,
        scope: request.scope,
        leaseTtlMs: ADMISSION_LEASE_MS,
        signal: request.signal,
      });
    } catch {
      if (request.signal.aborted) fail("ABORTED");
      fail("ADMISSION_FAILED");
    }
    const admission = parseStrict(
      AdmissionResultSchema,
      rawAdmission,
      "ADMISSION_FAILED"
    );
    if (!admission.granted) fail("ADMISSION_DENIED");
    const attemptId = randomUUID();
    let outcome: "rejected" | "reserved" = "rejected";
    let heldReservation:
      | Readonly<{ reservationId: string; attemptId: string }>
      | null = null;
    let admissionHeldForAuthority = false;
    let admissionReleasedByCompletion = false;
    try {
      const admissionExpiry = Date.parse(admission.expiresAt);
      if (
        admissionExpiry
          < nowEpochMs + ADMISSION_LEASE_MS - MAX_CLOCK_SKEW_MS
        || admissionExpiry > nowEpochMs + ADMISSION_LEASE_MS + MAX_CLOCK_SKEW_MS
      ) {
        fail("ADMISSION_FAILED");
      }
      let rawReservation: unknown;
      try {
        rawReservation = await this.repository.reserveOneUse({
          executionId: request.executionId,
          attemptId,
          principalBinding: this.principalBinding,
          reservedAt,
          reservationExpiresAt,
          minimumReplayTombstoneExpiresAt,
          signal: request.signal,
        });
      } catch {
        if (request.signal.aborted) fail("ABORTED");
        fail("EVIDENCE_REPOSITORY_FAILED");
      }
      const reservation = parseStrict(
        ExecutionReservationResultSchema,
        rawReservation,
        "EVIDENCE_REPOSITORY_FAILED"
      );
      if (
        reservation.status !== "reserved"
        && reservation.status !== "completed"
      ) {
        fail("EXECUTION_UNAVAILABLE");
      }
      if (reservation.status === "reserved") {
        if (reservation.attemptId !== attemptId) {
          fail("EVIDENCE_INTEGRITY_FAILED");
        }
        heldReservation = {
          reservationId: reservation.reservationId,
          attemptId: reservation.attemptId,
        };
      }

      const record = reservation.record;
      const createdAt = Date.parse(record.createdAt);
      const expiresAt = Date.parse(record.expiresAt);
      if (
        record.executionId !== request.executionId
        || record.scope !== request.scope
        || !samePrincipal(record.principalBinding, this.principalBinding)
        || createdAt > nowEpochMs + MAX_CLOCK_SKEW_MS
        || expiresAt <= nowEpochMs
        || record.provenance.providerId !== request.providerId
        || record.provenance.mode !== request.mode
        || record.provenance.direction !== request.direction
        || record.provenance.format !== request.format
        || record.provenance.profile !== request.profile
        || record.provenance.version !== request.version
        || record.provenance.mimeType !== request.mimeType
        || record.provenance.extension !== request.extension
      ) {
        fail("EVIDENCE_INTEGRITY_FAILED");
      }
      if (reservation.status === "reserved") {
        const repositoryReservedAt = Date.parse(reservation.reservedAt);
        const repositoryReservationExpiresAt = Date.parse(
          reservation.reservationExpiresAt
        );
        if (
          Math.abs(repositoryReservedAt - nowEpochMs) > MAX_CLOCK_SKEW_MS
          || repositoryReservationExpiresAt
            < nowEpochMs
              + EXECUTION_RESERVATION_LEASE_MS
              - MAX_CLOCK_SKEW_MS
          || repositoryReservationExpiresAt > expiresAt
        ) {
          fail("EVIDENCE_INTEGRITY_FAILED");
        }
      } else {
        const consumedAt = Date.parse(reservation.consumedAt);
        const replayTombstoneExpiresAt = Date.parse(
          reservation.replayTombstoneExpiresAt
        );
        if (
          reservation.executionId !== request.executionId
          || consumedAt > nowEpochMs + MAX_CLOCK_SKEW_MS
          || replayTombstoneExpiresAt <= nowEpochMs
          || replayTombstoneExpiresAt
            < consumedAt + MIN_REPLAY_TOMBSTONE_MS
          || reservation.signature.executionId !== record.executionId
          || reservation.signature.scope !== record.scope
          || reservation.signature.canonicalByteLength
            !== record.objects.canonical.byteLength
          || !sameDigest(
            reservation.signature.canonicalSha256,
            record.objects.canonical.sha256
          )
        ) {
          fail("EVIDENCE_INTEGRITY_FAILED");
        }
      }

      await independentlyHashObject(
        this.objectReader,
        record.objects.canonical,
        request.signal
      );
      await independentlyHashObject(
        this.objectReader,
        record.objects.receipt,
        request.signal
      );
      await independentlyHashObject(
        this.objectReader,
        record.objects.input,
        request.signal
      );
      await independentlyHashObject(
        this.objectReader,
        record.objects.output,
        request.signal
      );
      await independentlyHashObject(
        this.objectReader,
        record.objects.evidence,
        request.signal
      );
      outcome = "reserved";
      if (reservation.status === "reserved") {
        admissionHeldForAuthority = true;
      }
      return {
        verified: true,
        executionId: record.executionId,
        canonicalByteLength: record.objects.canonical.byteLength,
        canonicalSha256: record.objects.canonical.sha256,
        receiptByteLength: record.objects.receipt.byteLength,
        receiptSha256: record.objects.receipt.sha256,
        outputByteLength: record.objects.output.byteLength,
        outputSha256: record.objects.output.sha256,
        evidenceByteLength: record.objects.evidence.byteLength,
        evidenceSha256: record.objects.evidence.sha256,
        evidenceMediaType: record.provenance.evidenceMediaType,
        providerId: record.provenance.providerId,
        mode: record.provenance.mode,
        direction: record.provenance.direction,
        format: record.provenance.format,
        profile: record.provenance.profile,
        version: record.provenance.version,
        mimeType: record.provenance.mimeType,
        extension: record.provenance.extension,
        deterministic: record.provenance.deterministic,
        inputByteLength: record.objects.input.byteLength,
        inputSha256: record.objects.input.sha256,
        licenseGrantId: record.provenance.licenseGrantId,
        licenseGrantScopes: [...record.provenance.licenseGrantScopes],
        licenseGrantExpiresAt: record.provenance.licenseGrantExpiresAt,
        authorization: reservation.status === "reserved"
          ? {
              status: "reserved",
              reservationId: reservation.reservationId,
              attemptId: reservation.attemptId,
              admissionLeaseId: admission.leaseId,
              expiresAt: reservation.reservationExpiresAt,
            }
          : {
              status: "completed",
              signature: reservation.signature,
            },
      };
    } catch (error) {
      if (heldReservation) {
        const completionOutcome =
          error instanceof StudioCodecCertificationExecutionEvidenceError
          && error.code === "EVIDENCE_INTEGRITY_FAILED"
            ? "reject"
            : "release";
        admissionReleasedByCompletion = true;
        try {
          await this.complete({
            executionId: request.executionId,
            reservationId: heldReservation.reservationId,
            attemptId: heldReservation.attemptId,
            admissionLeaseId: admission.leaseId,
            outcome: completionOutcome,
            // Reservation cleanup must remain possible after caller abort.
            signal: new AbortController().signal,
          });
        } catch {
          if (
            error instanceof StudioCodecCertificationExecutionEvidenceError
            && error.code === "ABORTED"
          ) {
            throw error;
          }
          fail("EVIDENCE_REPOSITORY_FAILED");
        }
      }
      throw error;
    } finally {
      if (
        !admissionHeldForAuthority
        && !admissionReleasedByCompletion
      ) {
        await this.releaseAdmissionLease(admission.leaseId, outcome);
      }
    }
  }
}
