export const STUDIO_CODEC_PROVIDER_CONTRACT_VERSION = 1 as const;

export const STUDIO_CODEC_PROVIDER_LIMITS = Object.freeze({
  maxProviders: 32,
  maxIdentifierCodeUnits: 128,
  maxMimeTypes: 16,
  maxExtensions: 16,
  maxLicenseScopes: 16,
  maxInputBytes: 1024 * 1024 * 1024,
  maxOutputBytes: 1024 * 1024 * 1024,
} as const);

export type StudioCodecProviderMode =
  | "browser-runtime"
  | "licensed-sdk"
  | "public-clean-room"
  | "remote-provider";

export type StudioCodecDirection = "decode" | "encode";

export type StudioCodecLicenseScope =
  | StudioCodecDirection
  | StudioCodecProviderMode
  | "commercial-use";

export interface StudioCodecLicenseGrant {
  readonly id: string;
  readonly scope: readonly StudioCodecLicenseScope[];
  readonly expiresAt: string | null;
}

export interface StudioCodecOfficialClaimPolicy {
  readonly requiresVerifiedExternalAttestation: true;
  readonly maySelfAssertCertification: false;
  readonly maySelfAssertTrademark: false;
}

export interface StudioCodecProviderManifest {
  readonly schemaVersion: typeof STUDIO_CODEC_PROVIDER_CONTRACT_VERSION;
  readonly providerId: string;
  readonly mode: StudioCodecProviderMode;
  readonly format: string;
  readonly profile: string;
  readonly version: string;
  readonly encode: boolean;
  readonly decode: boolean;
  readonly mimeTypes: readonly string[];
  readonly extensions: readonly string[];
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
  readonly deterministic: boolean;
  readonly licenseGrant: StudioCodecLicenseGrant;
  readonly officialClaimPolicy: StudioCodecOfficialClaimPolicy;
}

export interface StudioCodecExecutionRequest {
  readonly schemaVersion: typeof STUDIO_CODEC_PROVIDER_CONTRACT_VERSION;
  readonly direction: StudioCodecDirection;
  readonly format: string;
  readonly profile: string;
  readonly version: string;
  readonly mimeType: string;
  readonly extension: string;
  /** Preference order. A provider mode not listed here cannot be selected. */
  readonly allowedModes: readonly StudioCodecProviderMode[];
  readonly requireDeterministic: boolean;
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
}

export interface StudioCodecProviderExecution {
  readonly request: StudioCodecExecutionRequest;
  /**
   * A provider-owned working copy. The boundary rejects the result if the provider mutates it.
   * Providers that need mutable scratch storage must allocate their own buffer.
   */
  readonly inputBytes: Uint8Array;
  readonly inputSha256: `sha256:${string}`;
}

export interface StudioCodecProviderRawResult {
  readonly schemaVersion: typeof STUDIO_CODEC_PROVIDER_CONTRACT_VERSION;
  readonly providerId: string;
  readonly direction: StudioCodecDirection;
  readonly format: string;
  readonly profile: string;
  readonly version: string;
  readonly mimeType: string;
  readonly extension: string;
  readonly inputSha256: `sha256:${string}`;
  readonly outputSha256: `sha256:${string}`;
  readonly bytes: Uint8Array;
}

export interface StudioCodecProvider {
  readonly manifest: StudioCodecProviderManifest;
  readonly execute: (
    execution: StudioCodecProviderExecution
  ) => unknown | Promise<unknown>;
}

export interface StudioCodecExecutionReceipt {
  readonly schemaVersion: typeof STUDIO_CODEC_PROVIDER_CONTRACT_VERSION;
  readonly kind: "toonstudio-codec-provider-execution";
  readonly providerId: string;
  readonly mode: StudioCodecProviderMode;
  readonly direction: StudioCodecDirection;
  readonly format: string;
  readonly profile: string;
  readonly version: string;
  readonly mimeType: string;
  readonly extension: string;
  readonly deterministic: boolean;
  readonly input: {
    readonly byteLength: number;
    readonly sha256: `sha256:${string}`;
  };
  readonly output: {
    readonly byteLength: number;
    readonly sha256: `sha256:${string}`;
  };
  readonly licenseGrant: StudioCodecLicenseGrant;
  readonly officialClaims: {
    readonly externalAttestationAccepted: false;
    readonly officialCodec: false;
    readonly certified: false;
    readonly trademarkAuthorized: false;
  };
}

export type StudioCodecProviderFailureCode =
  | "ambiguous-provider"
  | "input-budget-exceeded"
  | "input-mutated"
  | "invalid-manifest"
  | "invalid-provider"
  | "invalid-registry"
  | "invalid-request"
  | "license-expired"
  | "no-provider"
  | "output-budget-exceeded"
  | "provider-result-invalid"
  | "provider-runtime-error"
  | "receipt-mismatch";

export type StudioCodecProviderFailureStage =
  | "execution"
  | "input"
  | "negotiation"
  | "output"
  | "registry";

export interface StudioCodecProviderFailure {
  readonly ok: false;
  readonly code: StudioCodecProviderFailureCode;
  readonly stage: StudioCodecProviderFailureStage;
  readonly providerId: string | null;
  /** Stable product-owned text. Provider-thrown messages are never exposed. */
  readonly message: string;
}

export interface StudioCodecProviderNegotiationSuccess {
  readonly ok: true;
  readonly provider: StudioCodecProvider;
  readonly manifest: StudioCodecProviderManifest;
}

export type StudioCodecProviderNegotiationResult =
  | StudioCodecProviderFailure
  | StudioCodecProviderNegotiationSuccess;

export type StudioCodecProviderExecutionResult =
  | StudioCodecProviderFailure
  | Readonly<{
      ok: true;
      bytes: Uint8Array;
      receipt: StudioCodecExecutionReceipt;
    }>;

/**
 * Product core intentionally trusts no codec implementation by default. Deployments and callers
 * must supply every provider explicitly after their own distribution and procurement review.
 */
export const STUDIO_CODEC_DEFAULT_PROVIDERS:
  readonly StudioCodecProvider[] = Object.freeze([]);

export const STUDIO_CODEC_OFFICIAL_CLAIM_BOUNDARY = Object.freeze({
  codecExecutionReceiptIsCertification: false,
  codecExecutionReceiptIsTrademarkAuthorization: false,
  externalAttestationVerificationOwnedByThisModule: false,
  officialClaimsWithoutVerifiedExternalAttestation: false,
} as const);

export const MODES = Object.freeze([
  "public-clean-room",
  "browser-runtime",
  "licensed-sdk",
  "remote-provider",
] as const satisfies readonly StudioCodecProviderMode[]);
export const MODE_SET = new Set<StudioCodecProviderMode>(MODES);
export const DIRECTIONS = new Set<StudioCodecDirection>(["decode", "encode"]);
export const LICENSE_SCOPES = new Set<StudioCodecLicenseScope>([
  "browser-runtime",
  "commercial-use",
  "decode",
  "encode",
  "licensed-sdk",
  "public-clean-room",
  "remote-provider",
]);
export const MANIFEST_KEYS = [
  "schemaVersion",
  "providerId",
  "mode",
  "format",
  "profile",
  "version",
  "encode",
  "decode",
  "mimeTypes",
  "extensions",
  "maxInputBytes",
  "maxOutputBytes",
  "deterministic",
  "licenseGrant",
  "officialClaimPolicy",
] as const;
export const LICENSE_GRANT_KEYS = ["id", "scope", "expiresAt"] as const;
export const OFFICIAL_POLICY_KEYS = [
  "requiresVerifiedExternalAttestation",
  "maySelfAssertCertification",
  "maySelfAssertTrademark",
] as const;
export const REQUEST_KEYS = [
  "schemaVersion",
  "direction",
  "format",
  "profile",
  "version",
  "mimeType",
  "extension",
  "allowedModes",
  "requireDeterministic",
  "maxInputBytes",
  "maxOutputBytes",
] as const;
export const PROVIDER_KEYS = ["manifest", "execute"] as const;
export const RAW_RESULT_KEYS = [
  "schemaVersion",
  "providerId",
  "direction",
  "format",
  "profile",
  "version",
  "mimeType",
  "extension",
  "inputSha256",
  "outputSha256",
  "bytes",
] as const;
export const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]*$/u;
export const MIME_TYPE =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u;
export const EXTENSION = /^\.[a-z0-9][a-z0-9._+-]{0,31}$/u;
export const SHA256 = /^sha256:[0-9a-f]{64}$/u;
export const UTC_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

export const FAILURE_MESSAGES: Readonly<Record<StudioCodecProviderFailureCode, string>> =
  Object.freeze({
    "ambiguous-provider": "동일한 codec provider identity가 중복됐어요.",
    "input-budget-exceeded": "코덱 입력이 요청 또는 공급자 예산을 초과했어요.",
    "input-mutated": "코덱 공급자가 경계 입력을 변경했어요.",
    "invalid-manifest": "코덱 공급자 capability manifest가 유효하지 않아요.",
    "invalid-provider": "코덱 공급자 계약이 유효하지 않아요.",
    "invalid-registry": "코덱 공급자 registry가 유효하지 않아요.",
    "invalid-request": "코덱 실행 요청이 유효하지 않아요.",
    "license-expired": "코덱 공급자의 명시적 라이선스 grant가 만료됐어요.",
    "no-provider": "요청을 정확히 충족하는 명시적 코덱 공급자가 없어요.",
    "output-budget-exceeded": "코덱 출력이 요청 또는 공급자 예산을 초과했어요.",
    "provider-result-invalid": "코덱 공급자 결과 envelope가 유효하지 않아요.",
    "provider-runtime-error": "코덱 공급자 실행이 안전하게 완료되지 않았어요.",
    "receipt-mismatch": "코덱 공급자 결과와 경계에서 재계산한 영수증이 일치하지 않아요.",
  });
