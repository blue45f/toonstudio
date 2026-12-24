import { deepFreeze, CONTENT_CLASSIFICATIONS, ACTOR_BASES, isCanonicalAttributionText, attestedClassificationValue, boundedAttribution, type StudioVrmAttestedContentClassification, studioVrmEmbeddedCreditIsRetained } from "@toonstudio/contracts/studio-vrm-archive-rights";
import {
  parseStudioVrmLicenseMetadata,
  type StudioVrmLicenseMetadataFailureCode,
  type StudioVrmLicenseMetadataReceipt,
} from "./studio-vrm-license-metadata";
import {
  evaluateStudioVrmLicenseAction,
  type StudioVrmLicenseAction,
  type StudioVrmLicenseActionContext,
  type StudioVrmLicenseActionPolicy,
  type StudioVrmAvatarActorBasis,
  type StudioVrmLicensePolicyReason,
  type StudioVrmPublisherKind,
} from "./studio-vrm-license-policy";

import type { CreatorAssetLicenseId } from "../../../shared/lib/creator-asset-contract";

export { type StudioVrmAttestedContentClassification, type StudioVrmProjectArchiveUseContextReceipt, type StudioVrmProjectArchiveUseContextInput, createStudioVrmProjectArchiveUseContextReceipt, studioVrmProjectArchiveActionContext, studioVrmEmbeddedCreditIsRetained } from "@toonstudio/contracts/studio-vrm-archive-rights";

export type StudioVrmLicenseAuthority =
  | {
      readonly status: "verified";
      readonly receipt: StudioVrmLicenseMetadataReceipt;
    }
  | {
      readonly status: "unknown";
      readonly code: StudioVrmLicenseMetadataFailureCode | "not-inspected" | "receipt-unavailable";
      readonly message: string;
    };

export interface StudioVrmLicensePresentation {
  readonly tone: "positive" | "warning" | "blocking";
  readonly badge: string;
  readonly summary: string;
  readonly details: readonly string[];
  readonly licenseUrl: string | null;
  /** Local preview remains selectable for warning/unknown receipts. */
  readonly localPreviewAllowed: boolean;
}

/** 이용 조건 문구의 한국어 정본. 프로젝트 기록에는 이 글이 남고, 화면은 고른 언어로 읽는다. */
export const STUDIO_VRM_LICENSE_TEXTS = {
  "commercial.allow": "상업 이용 허용",
  "commercial.disallow": "상업 이용 금지",
  "commercial.personal-nonprofit": "개인 비영리 전용",
  "commercial.personal-profit": "개인 수익 활동 허용",
  "commercial.corporation": "법인 상업 이용 허용",
  "commercial.unknown": "상업 이용 미확인",
  "modification.prohibited": "모델 개조 금지",
  "modification.allow-modification": "개조 허용·개조본 재배포 금지",
  "modification.allow-modification-redistribution": "개조 및 개조본 재배포 허용",
  "modification.unknown": "개조 권한 미확인",
  "redistribution.allow": "원본 파일 재배포 허용",
  "redistribution.disallow": "원본 파일 재배포 금지",
  "redistribution.unknown": "재배포 권한 미확인",
  "credit.required": "크레딧 필수",
  "credit.unnecessary": "크레딧 선택",
  "credit.unknown": "크레딧 조건 미확인",
  "badge.unknown": "권리 미확인",
  "badge.invalid": "조건 오류",
  "badge.verified": "이용 조건 확인",
  "badge.restricted": "재배포 제한",
  localOnly: "로컬 미리보기만 가능하며 내보내기, 재배포, 공유는 차단돼요.",
  "terms.vrm1": "VRM 1.0 이용 조건",
  "terms.vrm0": "VRM 0.x 이용 조건",
  noReceipt: "저장된 이용 조건 receipt가 없어요.",
  unverified: "VRM 이용 조건을 확인할 수 없어요.",
  storedTooLarge: "저장된 VRM 이용 조건 receipt가 byte budget을 초과했어요.",
  storedDamaged: "저장된 VRM 이용 조건 receipt JSON이 손상됐어요.",
  storedMismatch: "저장된 VRM 이용 조건 receipt의 schema 또는 콘텐츠 해시가 일치하지 않아요.",
  storedInvalid: "저장된 VRM 이용 조건 source가 올바르지 않아요.",
  "share.checkUnverified": "이 VRM의 이용 조건을 확인할 수 없어 공유 확인 단계를 시작할 수 없어요.",
  "share.avatarScopeUnknown": "이 VRM의 아바타 사용자 범위를 확인할 수 없어 포즈 공유를 차단했어요.",
  "share.creditTooLong": "필수 저작자·라이선스 크레딧을 160자 이내의 공유 정보로 만들 수 없어요.",
  "share.useContextInvalid": "포즈 공유 이용 맥락 receipt가 손상되었거나 지원되지 않는 형식이에요.",
  "share.useContextMissing": "사용자 정체성과 콘텐츠 이용 맥락 확인이 없어 포즈 공유를 차단했어요.",
  "share.unverified": "이 VRM의 이용 조건을 확인할 수 없어 포즈 공유를 차단했어요.",
  "share.creditUnavailable": "필수 저작자·라이선스 크레딧을 포즈 공유 정보로 만들 수 없어요.",
  "share.creditMismatch": "현재 VRM의 정확한 크레딧 문구가 사용자 확인 receipt와 일치하지 않아요.",
  "share.notAllowed": "이 VRM의 상업 게시 또는 파생물 내보내기 조건이 포즈 공유를 허용하지 않아요.",
  "share.licenseUnsupported": "이 VRM의 라이선스를 현재 포즈 마켓의 사용권으로 정확히 표시할 수 없어요.",
} as const;
export type StudioVrmLicenseTextId = keyof typeof STUDIO_VRM_LICENSE_TEXTS;

export interface StudioVrmRenderedPoseUseContextReceipt {
  readonly schema: "toonstudio.vrm-rendered-pose-use-context";
  readonly version: 1;
  /** This receipt is created only after the user explicitly confirms every field in the share UI. */
  readonly confirmedByUser: true;
  readonly actorIdentity: {
    readonly verification: "user-attested";
    readonly avatarPermissionBasis: StudioVrmAvatarActorBasis;
  };
  readonly publisherKind: StudioVrmPublisherKind;
  readonly attribution: {
    readonly verification: "user-attested";
    readonly commitment: "publish-exact-text-unchanged";
    /** Must exactly match the planner's bounded attribution disclosure, including an empty CC0 value. */
    readonly exactText: string;
  };
  readonly containsModifiedModel: boolean;
  readonly content: {
    readonly excessivelyViolent: StudioVrmAttestedContentClassification;
    readonly excessivelySexual: StudioVrmAttestedContentClassification;
    readonly politicalOrReligious: StudioVrmAttestedContentClassification;
    readonly antisocialOrHate: StudioVrmAttestedContentClassification;
  };
  readonly shareAlike: "satisfied" | "not-satisfied" | "unknown";
}

export interface StudioVrmRenderedPoseUseContextInput {
  readonly confirmedByUser: true;
  readonly avatarPermissionBasis: StudioVrmAvatarActorBasis;
  readonly publisherKind: StudioVrmPublisherKind;
  readonly confirmedAttributionText: string;
  readonly containsModifiedModel: boolean;
  readonly excessivelyViolent: StudioVrmAttestedContentClassification;
  readonly excessivelySexual: StudioVrmAttestedContentClassification;
  readonly politicalOrReligious: StudioVrmAttestedContentClassification;
  readonly antisocialOrHate: StudioVrmAttestedContentClassification;
  readonly shareAlike: "satisfied" | "not-satisfied" | "unknown";
}

export type StudioVrmProjectArchiveAttestationPlan =
  | {
      readonly ok: true;
      readonly schema: "toonstudio.vrm-project-archive-attestation-plan";
      readonly version: 1;
      readonly modelCount: number;
      readonly exactAttributionTexts: readonly string[];
      readonly permittedActorBases: readonly Exclude<StudioVrmAvatarActorBasis, "unknown">[];
    }
  | {
      readonly ok: false;
      readonly code:
        | "authority-unknown"
        | "avatar-permission-unrepresentable"
        | "credit-unrepresentable";
      readonly message: string;
    };

export interface StudioVrmRenderedPoseMarketplaceShareContext {
  readonly useContextReceipt: StudioVrmRenderedPoseUseContextReceipt | null;
  /**
   * Explicit structural grant for the ToonStudio platform license representation. It is valid
   * only for a rendered pose artifact that contains no original/modified VRM binary.
   */
  readonly toonstudioRenderedPoseGrant?: {
    readonly schema: "toonstudio.rendered-pose-platform-grant";
    readonly version: 1;
    readonly renderedPoseOnly: true;
    readonly originalVrmBytesExcluded: true;
  };
}

export type StudioVrmRenderedPoseMarketplaceAttestationPlan =
  | {
      readonly ok: true;
      readonly schema: "toonstudio.vrm-rendered-pose-attestation-plan";
      readonly version: 1;
      /** Exact text the user must see and confirm before creating the use-context receipt. */
      readonly attributionText: string;
      readonly creditRequired: boolean;
      readonly avatarPermission: StudioVrmLicenseMetadataReceipt["avatarPermission"];
      readonly permittedActorBases: readonly Exclude<StudioVrmAvatarActorBasis, "unknown">[];
    }
  | {
      readonly ok: false;
      readonly code:
        | "authority-unknown"
        | "avatar-permission-unrepresentable"
        | "credit-unrepresentable";
      readonly message: string;
    };

export const STUDIO_VRM_RENDERED_POSE_PLATFORM_GRANT = Object.freeze({
  schema: "toonstudio.rendered-pose-platform-grant" as const,
  version: 1 as const,
  renderedPoseOnly: true as const,
  originalVrmBytesExcluded: true as const,
});

export interface StudioVrmRenderedPoseSharePolicyReceipts {
  readonly commercialPublish: StudioVrmLicenseActionPolicy;
  readonly derivativeExport: StudioVrmLicenseActionPolicy;
}

export type StudioVrmRenderedPoseMarketplaceSharePlan =
  | {
      readonly ok: true;
      readonly rightsConfirmed: true;
      readonly policyReceipts: StudioVrmRenderedPoseSharePolicyReceipts;
      readonly license: CreatorAssetLicenseId;
      readonly attributionText: string;
    }
  | {
      readonly ok: false;
      readonly code:
        | "authority-unknown"
        | "use-context-missing"
        | "use-context-invalid"
        | "policy-blocked"
        | "license-unrepresentable"
        | "credit-unrepresentable"
        | "attribution-not-confirmed";
      readonly message: string;
      readonly reasons: readonly string[];
      readonly policyReceipts: StudioVrmRenderedPoseSharePolicyReceipts;
    };

const PUBLISHER_KINDS = new Set<StudioVrmPublisherKind>([
  "individual",
  "corporation",
  "unknown",
]);
const SHARE_ALIKE_ATTESTATIONS = new Set([
  "satisfied",
  "not-satisfied",
  "unknown",
] as const);

/** Creates the only planner input that can turn UI attestations into outgoing-use context. */
export function createStudioVrmRenderedPoseUseContextReceipt(
  input: StudioVrmRenderedPoseUseContextInput,
): StudioVrmRenderedPoseUseContextReceipt {
  if (
    input.confirmedByUser !== true
    || !ACTOR_BASES.has(input.avatarPermissionBasis)
    || !PUBLISHER_KINDS.has(input.publisherKind)
    || !CONTENT_CLASSIFICATIONS.has(input.excessivelyViolent)
    || !CONTENT_CLASSIFICATIONS.has(input.excessivelySexual)
    || !CONTENT_CLASSIFICATIONS.has(input.politicalOrReligious)
    || !CONTENT_CLASSIFICATIONS.has(input.antisocialOrHate)
    || !isCanonicalAttributionText(input.confirmedAttributionText)
    || typeof input.containsModifiedModel !== "boolean"
    || !SHARE_ALIKE_ATTESTATIONS.has(input.shareAlike)
  ) {
    throw new TypeError("VRM 포즈 공유 이용 맥락 확인값이 올바르지 않아요.");
  }
  return deepFreeze({
    schema: "toonstudio.vrm-rendered-pose-use-context" as const,
    version: 1 as const,
    confirmedByUser: true as const,
    actorIdentity: {
      verification: "user-attested" as const,
      avatarPermissionBasis: input.avatarPermissionBasis,
    },
    publisherKind: input.publisherKind,
    attribution: {
      verification: "user-attested" as const,
      commitment: "publish-exact-text-unchanged" as const,
      exactText: input.confirmedAttributionText,
    },
    containsModifiedModel: input.containsModifiedModel,
    content: {
      excessivelyViolent: input.excessivelyViolent,
      excessivelySexual: input.excessivelySexual,
      politicalOrReligious: input.politicalOrReligious,
      antisocialOrHate: input.antisocialOrHate,
    },
    shareAlike: input.shareAlike,
  });
}

function isStudioVrmRenderedPoseUseContextReceipt(
  value: unknown,
): value is StudioVrmRenderedPoseUseContextReceipt {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = value as Partial<StudioVrmRenderedPoseUseContextReceipt>;
  const actorIdentity = receipt.actorIdentity;
  const attribution = receipt.attribution;
  const content = receipt.content;
  return receipt.schema === "toonstudio.vrm-rendered-pose-use-context"
    && receipt.version === 1
    && receipt.confirmedByUser === true
    && actorIdentity?.verification === "user-attested"
    && ACTOR_BASES.has(actorIdentity.avatarPermissionBasis)
    && PUBLISHER_KINDS.has(receipt.publisherKind as StudioVrmPublisherKind)
    && attribution?.verification === "user-attested"
    && attribution.commitment === "publish-exact-text-unchanged"
    && isCanonicalAttributionText(attribution.exactText)
    && typeof receipt.containsModifiedModel === "boolean"
    && content !== undefined
    && CONTENT_CLASSIFICATIONS.has(content.excessivelyViolent)
    && CONTENT_CLASSIFICATIONS.has(content.excessivelySexual)
    && CONTENT_CLASSIFICATIONS.has(content.politicalOrReligious)
    && CONTENT_CLASSIFICATIONS.has(content.antisocialOrHate)
    && SHARE_ALIKE_ATTESTATIONS.has(
      receipt.shareAlike as StudioVrmRenderedPoseUseContextReceipt["shareAlike"],
    );
}

export function inspectStudioVrmLicenseAuthority(
  gltfJson: unknown,
): StudioVrmLicenseAuthority {
  const parsed = parseStudioVrmLicenseMetadata(gltfJson);
  return parsed.ok
    ? deepFreeze({ status: "verified" as const, receipt: parsed.receipt })
    : deepFreeze({
        status: "unknown" as const,
        code: parsed.code,
        message: parsed.message,
      });
}

export function unknownStudioVrmLicenseAuthority(
  code: Extract<StudioVrmLicenseAuthority, { status: "unknown" }>["code"] = "not-inspected",
  message: string = STUDIO_VRM_LICENSE_TEXTS.unverified,
): StudioVrmLicenseAuthority {
  return deepFreeze({ status: "unknown" as const, code, message: message.slice(0, 500) });
}

function unknownPolicy(
  action: StudioVrmLicenseAction,
  authority: Extract<StudioVrmLicenseAuthority, { status: "unknown" }>,
): StudioVrmLicenseActionPolicy {
  const failClosed = action === "derivative-export"
    || action === "project-archive-redistribution"
    || action === "marketplace-share";
  const local = action === "local-preview" || action === "internal-edit";
  const reason: StudioVrmLicensePolicyReason = failClosed
    ? {
        code: "fail-closed-unknown-authority",
        effect: "restriction",
        message: `VRM 이용 조건이 확인되지 않아 내보내기, 재배포, 공유를 차단했어요: ${authority.message}`,
      }
    : local
      ? {
          code: "additional-terms-review",
          effect: "warning",
          message: `로컬 작업은 계속할 수 있지만 이용 조건을 확인해야 해요: ${authority.message}`,
        }
      : {
          code: "commercial-publisher-unknown",
          effect: "uncertainty",
          message: `상업 게시 권한을 확인할 수 없어요: ${authority.message}`,
        };
  const decision = failClosed ? "block" as const : local ? "warn" as const : "unknown" as const;
  return deepFreeze({
    schema: "toonstudio.vrm-license-action-policy" as const,
    version: 1 as const,
    action,
    decision,
    authorized: false,
    reasons: Object.freeze([Object.freeze(reason)]),
  });
}

export function evaluateStudioVrmLicenseAuthority(
  authority: StudioVrmLicenseAuthority | null | undefined,
  action: StudioVrmLicenseAction,
  context: StudioVrmLicenseActionContext = {},
): StudioVrmLicenseActionPolicy {
  const resolved = authority ?? unknownStudioVrmLicenseAuthority("receipt-unavailable");
  return resolved.status === "verified"
    ? evaluateStudioVrmLicenseAction(resolved.receipt, action, context)
    : unknownPolicy(action, resolved);
}

function sharePolicyContext(
  receipt: StudioVrmRenderedPoseUseContextReceipt,
  expectedAttributionText: string | null,
): StudioVrmLicenseActionContext {
  return {
    avatarActorBasis: receipt.actorIdentity.avatarPermissionBasis,
    publisherKind: receipt.publisherKind,
    creditProvided: expectedAttributionText !== null
      && receipt.attribution.exactText === expectedAttributionText,
    containsModifiedModel: receipt.containsModifiedModel,
    containsViolentContent: attestedClassificationValue(receipt.content.excessivelyViolent),
    containsSexualContent: attestedClassificationValue(receipt.content.excessivelySexual),
    containsPoliticalOrReligiousContent: attestedClassificationValue(
      receipt.content.politicalOrReligious,
    ),
    containsAntisocialOrHateContent: attestedClassificationValue(
      receipt.content.antisocialOrHate,
    ),
    shareAlikeSatisfied: receipt.shareAlike === "satisfied"
      ? true
      : receipt.shareAlike === "not-satisfied"
        ? false
        : null,
  };
}

function platformLicenseForRenderedPose(
  receipt: StudioVrmLicenseMetadataReceipt,
  context: StudioVrmRenderedPoseMarketplaceShareContext,
): CreatorAssetLicenseId | null {
  if (receipt.licenseIdentifier === "CC0") return "cc0-1.0";
  if (receipt.licenseIdentifier === "CC_BY") return "cc-by-4.0";
  if (receipt.licenseIdentifier === "CC_BY_NC") return "cc-by-nc-4.0";
  // CC BY-SA/ND variants cannot be represented by the current marketplace contract. VRM 1.0's
  // public license can use the narrower platform grant only when the caller explicitly guarantees
  // that the shared artifact is a rendered pose and contains no VRM bytes.
  if (
    receipt.licenseIdentifier === "VRM-Public-License-1.0"
    && context.toonstudioRenderedPoseGrant?.schema
      === "toonstudio.rendered-pose-platform-grant"
    && context.toonstudioRenderedPoseGrant.version === 1
    && context.toonstudioRenderedPoseGrant.renderedPoseOnly === true
    && context.toonstudioRenderedPoseGrant.originalVrmBytesExcluded === true
  ) {
    return "toonspectrum-standard";
  }
  return null;
}

function permittedActorBases(
  permission: StudioVrmLicenseMetadataReceipt["avatarPermission"],
): readonly Exclude<StudioVrmAvatarActorBasis, "unknown">[] {
  if (permission === "only-author") return Object.freeze(["author"] as const);
  if (permission === "only-separately-licensed-person") {
    return Object.freeze(["separately-licensed-person"] as const);
  }
  if (permission === "everyone") {
    return Object.freeze(["author", "separately-licensed-person", "other"] as const);
  }
  return Object.freeze([]);
}

/**
 * Builds the exact multi-model disclosure shown before a portable archive redistributes VRM
 * binaries. Actor choices are the intersection allowed by every referenced model.
 */
export function prepareStudioVrmProjectArchiveAttestation(
  authorities: readonly (StudioVrmLicenseAuthority | null | undefined)[],
): StudioVrmProjectArchiveAttestationPlan {
  const exactAttributionTexts: string[] = [];
  let permitted = new Set<Exclude<StudioVrmAvatarActorBasis, "unknown">>([
    "author",
    "separately-licensed-person",
    "other",
  ]);
  for (const authority of authorities) {
    if (!authority || authority.status !== "verified") {
      return deepFreeze({
        ok: false as const,
        code: "authority-unknown" as const,
        message: "프로젝트의 VRM 이용 조건을 모두 확인할 수 없어 archive 확인 단계를 시작할 수 없어요.",
      });
    }
    const modelActors = new Set(permittedActorBases(authority.receipt.avatarPermission));
    permitted = new Set([...permitted].filter((actor) => modelActors.has(actor)));
    if (permitted.size === 0) {
      return deepFreeze({
        ok: false as const,
        code: "avatar-permission-unrepresentable" as const,
        message: "프로젝트 VRM들의 허용 아바타 사용자 범위가 서로 양립하지 않아요.",
      });
    }
    const attribution = boundedAttribution(authority.receipt);
    if (attribution === null) {
      return deepFreeze({
        ok: false as const,
        code: "credit-unrepresentable" as const,
        message: "필수 VRM 저작자·라이선스 크레딧을 160자 이내의 archive 고지로 만들 수 없어요.",
      });
    }
    if (!exactAttributionTexts.includes(attribution)) exactAttributionTexts.push(attribution);
  }
  return deepFreeze({
    ok: true as const,
    schema: "toonstudio.vrm-project-archive-attestation-plan" as const,
    version: 1 as const,
    modelCount: authorities.length,
    exactAttributionTexts,
    permittedActorBases: [...permitted],
  });
}

/**
 * First pass for share UI. The returned attribution must be shown verbatim and passed back through
 * `createStudioVrmRenderedPoseUseContextReceipt`; the planner rejects any different text.
 */
export function prepareStudioVrmRenderedPoseMarketplaceAttestation(
  authority: StudioVrmLicenseAuthority | null | undefined,
): StudioVrmRenderedPoseMarketplaceAttestationPlan {
  if (!authority || authority.status !== "verified") {
    return deepFreeze({
      ok: false as const,
      code: "authority-unknown" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.checkUnverified"],
    });
  }
  const actors = permittedActorBases(authority.receipt.avatarPermission);
  if (actors.length === 0) {
    return deepFreeze({
      ok: false as const,
      code: "avatar-permission-unrepresentable" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.avatarScopeUnknown"],
    });
  }
  const attributionText = boundedAttribution(authority.receipt);
  if (attributionText === null) {
    return deepFreeze({
      ok: false as const,
      code: "credit-unrepresentable" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.creditTooLong"],
    });
  }
  return deepFreeze({
    ok: true as const,
    schema: "toonstudio.vrm-rendered-pose-attestation-plan" as const,
    version: 1 as const,
    attributionText,
    creditRequired: authority.receipt.credit === "required",
    avatarPermission: authority.receipt.avatarPermission,
    permittedActorBases: actors,
  });
}

/**
 * Plans marketplace publication of a rendered pose only. It deliberately does not evaluate the
 * binary-redistribution action: a successful caller must publish only the rendered pose payload
 * and must pass the returned license/attribution/rightsConfirmed fields without substitution.
 */
export function planStudioVrmRenderedPoseMarketplaceShare(
  authority: StudioVrmLicenseAuthority | null | undefined,
  context: StudioVrmRenderedPoseMarketplaceShareContext,
): StudioVrmRenderedPoseMarketplaceSharePlan {
  const suppliedUseContextReceipt = context.useContextReceipt;
  const useContextReceipt = isStudioVrmRenderedPoseUseContextReceipt(suppliedUseContextReceipt)
    ? suppliedUseContextReceipt
    : null;
  const expectedAttributionText = authority?.status === "verified"
    ? boundedAttribution(authority.receipt)
    : null;
  const actionContext = useContextReceipt
    ? sharePolicyContext(useContextReceipt, expectedAttributionText)
    : {};
  const policyReceipts = deepFreeze({
    commercialPublish: evaluateStudioVrmLicenseAuthority(
      authority,
      "commercial-publish",
      actionContext,
    ),
    derivativeExport: evaluateStudioVrmLicenseAuthority(
      authority,
      "derivative-export",
      actionContext,
    ),
  });
  const reasons = Object.freeze([
    ...policyReceipts.commercialPublish.reasons.map(({ message }) => message),
    ...policyReceipts.derivativeExport.reasons.map(({ message }) => message),
  ]);
  if (suppliedUseContextReceipt !== null && !useContextReceipt) {
    return deepFreeze({
      ok: false as const,
      code: "use-context-invalid" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.useContextInvalid"],
      reasons,
      policyReceipts,
    });
  }
  if (!useContextReceipt) {
    return deepFreeze({
      ok: false as const,
      code: "use-context-missing" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.useContextMissing"],
      reasons,
      policyReceipts,
    });
  }
  if (!authority || authority.status !== "verified") {
    return deepFreeze({
      ok: false as const,
      code: "authority-unknown" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.unverified"],
      reasons,
      policyReceipts,
    });
  }
  if (expectedAttributionText === null) {
    return deepFreeze({
      ok: false as const,
      code: "credit-unrepresentable" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.creditUnavailable"],
      reasons,
      policyReceipts,
    });
  }
  if (useContextReceipt.attribution.exactText !== expectedAttributionText) {
    return deepFreeze({
      ok: false as const,
      code: "attribution-not-confirmed" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.creditMismatch"],
      reasons,
      policyReceipts,
    });
  }
  if (!policyReceipts.commercialPublish.authorized || !policyReceipts.derivativeExport.authorized) {
    return deepFreeze({
      ok: false as const,
      code: "policy-blocked" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.notAllowed"],
      reasons,
      policyReceipts,
    });
  }
  const license = platformLicenseForRenderedPose(authority.receipt, context);
  if (!license) {
    return deepFreeze({
      ok: false as const,
      code: "license-unrepresentable" as const,
      message: STUDIO_VRM_LICENSE_TEXTS["share.licenseUnsupported"],
      reasons,
      policyReceipts,
    });
  }
  return deepFreeze({
    ok: true as const,
    rightsConfirmed: true as const,
    policyReceipts,
    license,
    attributionText: expectedAttributionText,
  });
}

const LICENSE_TEXT_IDS = new Map(
  Object.entries(STUDIO_VRM_LICENSE_TEXTS).map(([id, message]) => [message as string, id as StudioVrmLicenseTextId]),
);

/** 정본 문구의 id. 다른 모듈이 만든 문장이면 undefined다. */
export const studioVrmLicenseTextId = (message: string): StudioVrmLicenseTextId | undefined => LICENSE_TEXT_IDS.get(message);

/** `text`를 주지 않으면 한국어 정본을 낸다. 화면은 고른 언어의 문구를 읽는 함수를 넘긴다. */
export function presentStudioVrmLicenseAuthority(
  authority: StudioVrmLicenseAuthority | null | undefined,
  text: (id: StudioVrmLicenseTextId) => string = (id) => STUDIO_VRM_LICENSE_TEXTS[id],
): StudioVrmLicensePresentation {
  const localPolicy = evaluateStudioVrmLicenseAuthority(authority, "local-preview");
  if (!authority || authority.status === "unknown") {
    const reasonId = authority ? studioVrmLicenseTextId(authority.message) : "noReceipt";
    return deepFreeze({
      tone: "warning" as const,
      badge: text("badge.unknown"),
      summary: text("localOnly"),
      details: Object.freeze([reasonId ? text(reasonId) : authority?.message ?? ""]),
      licenseUrl: null,
      localPreviewAllowed: true,
    });
  }
  const receipt = authority.receipt;
  const redistributionPolicy = evaluateStudioVrmLicenseAuthority(
    authority,
    "project-archive-redistribution",
    {
      containsModifiedModel: false,
      creditProvided: studioVrmEmbeddedCreditIsRetained(receipt),
      shareAlikeSatisfied: receipt.shareAlike === "required" ? true : null,
    },
  );
  const tone = localPolicy.decision === "allow" && redistributionPolicy.decision === "allow"
    ? "positive" as const
    : localPolicy.decision === "block" || redistributionPolicy.decision === "block"
      ? "blocking" as const
      : "warning" as const;
  return deepFreeze({
    tone,
    badge: receipt.conformance !== "conformant"
      ? text("badge.invalid")
      : redistributionPolicy.authorized
        ? text("badge.verified")
        : text("badge.restricted"),
    summary: receipt.title
      ? `${receipt.title} · ${receipt.spec === "vrm1" ? "VRM 1.0" : "VRM 0.x"}`
      : text(receipt.spec === "vrm1" ? "terms.vrm1" : "terms.vrm0"),
    details: Object.freeze([
      text(`commercial.${receipt.commercial}`),
      text(`modification.${receipt.modification}`),
      text(`redistribution.${receipt.redistribution}`),
      text(`credit.${receipt.credit}`),
    ]),
    licenseUrl: receipt.additionalLicenseUrl ?? receipt.licenseUrl,
    localPreviewAllowed: localPolicy.decision !== "block",
  });
}
