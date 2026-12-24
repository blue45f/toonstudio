/** 켜도 좋다고 확인된 엔진의 발급 장부. 증거를 따져 발급하는 일은 `manifest.ts`가 한다. */

import { providerDescriptorSchema } from "./descriptor";

import type { ProviderDescriptor } from "./descriptor";
import type { CandidateEntry, ProviderActivationEvidence } from "./manifest";

export interface VerifiedProviderActivation {
  readonly status: "verified-activation";
  readonly candidate: CandidateEntry;
  readonly descriptor: ProviderDescriptor;
  readonly evidence: ProviderActivationEvidence;
  readonly promotionScope: ProviderActivationEvidence["promotion"];
}

interface VerifiedProviderActivationIssuance {
  readonly candidate: CandidateEntry;
  readonly descriptor: ProviderDescriptor;
  readonly evidence: ProviderActivationEvidence;
  readonly promotionScope: ProviderActivationEvidence["promotion"];
  readonly descriptorFingerprint: string;
}

/**
 * Runtime issuance ledger for activation capabilities.
 *
 * VerifiedProviderActivation is intentionally not trusted structurally. A
 * caller can deserialize or cast an object with the same public fields, but it
 * cannot add that object to this WeakMap: the package barrel does not export it
 * and only validateProviderActivationEvidence() writes to it. The registry consumes
 * activation objects through resolveVerifiedProviderActivationDescriptor(),
 * which checks both issuance identity and the frozen descriptor snapshot.
 */
export const verifiedProviderActivationIssuances = new WeakMap<
  object,
  VerifiedProviderActivationIssuance
>();

export class ProviderActivationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`provider activation rejected: ${issues.join("; ")}`);
    this.name = "ProviderActivationError";
    this.issues = [...issues];
  }
}

export function descriptorIntegrityFingerprint(descriptor: ProviderDescriptor): string {
  return JSON.stringify(descriptor);
}

/**
 * Resolves an activation capability issued by
 * validateProviderActivationEvidence(). Structural lookalikes, clones,
 * proxies, and objects whose descriptor reference or capability snapshot was
 * swapped all fail closed.
 */
export function resolveVerifiedProviderActivationDescriptor(
  input: unknown,
): ProviderDescriptor {
  if (input === null || typeof input !== "object") {
    throw new ProviderActivationError([
      "activation capability was not issued by validateProviderActivationEvidence",
    ]);
  }

  const issuance = verifiedProviderActivationIssuances.get(input);
  if (issuance === undefined) {
    throw new ProviderActivationError([
      "activation capability was not issued by validateProviderActivationEvidence",
    ]);
  }

  const activation = input as VerifiedProviderActivation;
  const descriptorResult = providerDescriptorSchema.safeParse(activation.descriptor);
  const integrityMatches =
    activation.status === "verified-activation" &&
    activation.candidate === issuance.candidate &&
    activation.descriptor === issuance.descriptor &&
    activation.evidence === issuance.evidence &&
    activation.promotionScope === issuance.promotionScope &&
    descriptorResult.success &&
    descriptorIntegrityFingerprint(activation.descriptor) ===
      issuance.descriptorFingerprint &&
    Object.isFrozen(activation) &&
    Object.isFrozen(activation.descriptor) &&
    Object.isFrozen(activation.descriptor.capabilities);

  if (!integrityMatches) {
    throw new ProviderActivationError([
      "issued activation capability failed descriptor identity or integrity verification",
    ]);
  }

  return issuance.descriptor;
}
