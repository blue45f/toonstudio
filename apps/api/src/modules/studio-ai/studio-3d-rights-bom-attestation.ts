import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { MESHY_3D_PROVIDER_ID } from "./studio-meshy-provider";
import { TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";

export const RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION = "toonstudio.rights-bom.3d.attestation/1" as const;

export type RightsBom3dLicenseTier = "paid-api-commercial" | "non-commercial-restricted";

export type RightsBom3dProviderId =
  | typeof MESHY_3D_PROVIDER_ID
  | typeof TRIPO_3D_PROVIDER_ID
  | "local-parametric"
  | "r2-semantic-cache"
  | "hyper3d-rodin"
  | "varco-3d";

export interface RightsBom3dAttestationInput {
  readonly jobId?: string;
  readonly assetId: string;
  readonly providerId: RightsBom3dProviderId;
  readonly licenseTier: RightsBom3dLicenseTier;
  readonly sourceArtworkSha256: string;
  readonly outputGlbSha256: string;
  readonly no3dAiTrainingClause: boolean;
  readonly c2paManifestDigest?: string;
  readonly issuedAtIso?: string;
  readonly creatorId?: string;
}

export interface RightsBom3dAttestationSigningOptions {
  readonly hmacSecret?: string;
  readonly verifiedJobId?: string;
  readonly verifiedTransport?: "server" | "byok";
}

export interface RightsBom3dAttestationVerifyOptions {
  readonly hmacSecret?: string;
  readonly requireHmacSignature?: boolean;
}

export interface RightsBom3dAttestation {
  readonly schemaVersion: typeof RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION;
  readonly assetId: string;
  readonly providerId: RightsBom3dProviderId;
  readonly licenseTier: RightsBom3dLicenseTier;
  readonly commercialExportAllowed: boolean;
  readonly clearanceStatus: "cleared" | "blocked";
  readonly sourceArtworkSha256: string;
  readonly outputGlbSha256: string;
  readonly no3dAiTrainingClause: boolean;
  readonly c2paManifestDigest: string;
  readonly issuedAtIso: string;
  readonly creatorId: string;
  readonly digestAlgorithm: "SHA-256";
  readonly attestationDigestSha256: string;
  readonly signatureAlgorithm?: "HMAC-SHA256" | "SHA-256";
  readonly attestationHmacSha256?: string;
  readonly verifiedJobId?: string;
  readonly verifiedTransport?: "server" | "byok";
  readonly blockReasonsKo: readonly string[];
  readonly summaryKo: string;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/u;
const PREFIXED_SHA256_REGEX = /^sha256:([a-f0-9]{64})$/u;

export function computeSha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

export function computeRightsBomHmacSha256Hex(canonicalPayload: string, secret: string): string {
  if (typeof secret !== "string" || secret.length < 16) {
    throw new RangeError("Rights BOM HMAC 서명 비밀키는 16자 이상이어야 합니다.");
  }
  return createHmac("sha256", secret).update(canonicalPayload).digest("hex");
}

function constantTimeHexEquals(expectedHex: string, suppliedHex: string): boolean {
  if (!SHA256_HEX_REGEX.test(expectedHex) || !SHA256_HEX_REGEX.test(suppliedHex)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(expectedHex, "hex"), Buffer.from(suppliedHex, "hex"));
}

function buildServerHmacEnvelope(
  canonicalPayload: string,
  verifiedJobId: string | undefined,
  verifiedTransport: "server" | "byok" | undefined,
): string {
  if (!verifiedJobId && !verifiedTransport) {
    return canonicalPayload;
  }
  return JSON.stringify([canonicalPayload, verifiedJobId ?? null, verifiedTransport ?? null]);
}

function assertSha256Digest(value: string, fieldName: string): string {
  if (typeof value !== "string") {
    throw new RangeError(`${fieldName}는 64자리 소문자 SHA-256 16진 문자열이어야 합니다.`);
  }
  const normalized = value.trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(normalized)) {
    throw new RangeError(`${fieldName} 형식이 올바른 SHA-256 해시가 아닙니다(Fail-Closed).`);
  }
  return normalized;
}

function normalizeC2paDigest(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (SHA256_HEX_REGEX.test(trimmed)) return `sha256:${trimmed}`;
  if (PREFIXED_SHA256_REGEX.test(trimmed)) return trimmed;
  throw new RangeError("c2paManifestDigest 형식이 올바른 SHA-256 다이제스트가 아닙니다(Fail-Closed).");
}

function buildAttestationCanonicalPayload(fields: {
  readonly assetId: string;
  readonly providerId: RightsBom3dProviderId;
  readonly licenseTier: RightsBom3dLicenseTier;
  readonly commercialExportAllowed: boolean;
  readonly clearanceStatus: "cleared" | "blocked";
  readonly sourceArtworkSha256: string;
  readonly outputGlbSha256: string;
  readonly no3dAiTrainingClause: boolean;
  readonly c2paManifestDigest: string;
  readonly issuedAtIso: string;
  readonly creatorId: string;
}): string {
  return JSON.stringify([
    RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
    fields.assetId,
    fields.providerId,
    fields.licenseTier,
    fields.commercialExportAllowed,
    fields.clearanceStatus,
    fields.sourceArtworkSha256,
    fields.outputGlbSha256,
    fields.no3dAiTrainingClause,
    fields.c2paManifestDigest,
    fields.issuedAtIso,
    fields.creatorId,
  ]);
}

export function build3dAssetRightsBomAttestation(
  input: RightsBom3dAttestationInput,
  options?: RightsBom3dAttestationSigningOptions,
): RightsBom3dAttestation {
  const assetId = typeof input.assetId === "string" ? input.assetId.trim() : "";
  if (!assetId || assetId.length > 180) {
    throw new RangeError("assetId는 1~180자의 비어 있지 않은 문자열이어야 합니다.");
  }
  if (input.licenseTier !== "paid-api-commercial" && input.licenseTier !== "non-commercial-restricted") {
    throw new RangeError(`허용되지 않은 라이선스 등급입니다: ${String(input.licenseTier)}`);
  }
  const sourceArtworkSha256 = assertSha256Digest(input.sourceArtworkSha256, "sourceArtworkSha256");
  const outputGlbSha256 = assertSha256Digest(input.outputGlbSha256, "outputGlbSha256");
  const issuedAtIso = input.issuedAtIso?.trim() || new Date().toISOString();
  if (Number.isNaN(Date.parse(issuedAtIso))) {
    throw new RangeError("issuedAtIso는 유효한 ISO-8601 시각 문자열이어야 합니다.");
  }
  const creatorId = ((input.creatorId ?? "").trim() || "anonymous-creator").slice(0, 128);
  const no3dAiTrainingClause = input.no3dAiTrainingClause === true;

  const c2paManifestDigest = input.c2paManifestDigest
    ? normalizeC2paDigest(input.c2paManifestDigest)
    : `sha256:${computeSha256Hex(
        JSON.stringify([
          "c2pa.manifest.3d/1",
          assetId,
          input.providerId,
          input.licenseTier,
          sourceArtworkSha256,
          outputGlbSha256,
          no3dAiTrainingClause,
          issuedAtIso,
        ]),
      )}`;

  const blockReasonsKo: string[] = [];
  if (input.licenseTier === "non-commercial-restricted") {
    blockReasonsKo.push(
      input.providerId === "varco-3d"
        ? "VARCO 3D 상업 이용 자격을 확인할 수 없어 상업 출고를 승인할 수 없습니다."
        : "무료 티어(non-commercial-restricted) 생성 에셋은 비상업 제약으로 상업 연재·굿즈 출고가 차단됩니다(Fail-Closed).",
    );
  }
  if (!no3dAiTrainingClause) {
    blockReasonsKo.push("3D AI 학습 금지 조항(no3dAiTrainingClause: true)이 확인되지 않아 상업 출고가 차단됩니다.");
  }

  const commercialExportAllowed = blockReasonsKo.length === 0;
  const clearanceStatus: "cleared" | "blocked" = commercialExportAllowed ? "cleared" : "blocked";

  const canonical = buildAttestationCanonicalPayload({
    assetId,
    providerId: input.providerId,
    licenseTier: input.licenseTier,
    commercialExportAllowed,
    clearanceStatus,
    sourceArtworkSha256,
    outputGlbSha256,
    no3dAiTrainingClause,
    c2paManifestDigest,
    issuedAtIso,
    creatorId,
  });
  const attestationDigestSha256 = computeSha256Hex(canonical);
  const verifiedJobId = options?.verifiedJobId?.trim() || undefined;
  const verifiedTransport = options?.verifiedTransport;
  const hmacSecret = options?.hmacSecret?.trim();
  const attestationHmacSha256 = hmacSecret
    ? computeRightsBomHmacSha256Hex(
        buildServerHmacEnvelope(canonical, verifiedJobId, verifiedTransport),
        hmacSecret,
      )
    : undefined;

  return Object.freeze({
    schemaVersion: RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
    assetId,
    providerId: input.providerId,
    licenseTier: input.licenseTier,
    commercialExportAllowed,
    clearanceStatus,
    sourceArtworkSha256,
    outputGlbSha256,
    no3dAiTrainingClause,
    c2paManifestDigest,
    issuedAtIso,
    creatorId,
    digestAlgorithm: "SHA-256",
    attestationDigestSha256,
    ...(attestationHmacSha256
      ? {
          signatureAlgorithm: "HMAC-SHA256" as const,
          attestationHmacSha256,
          ...(verifiedJobId ? { verifiedJobId } : {}),
          ...(verifiedTransport ? { verifiedTransport } : {}),
        }
      : { signatureAlgorithm: "SHA-256" as const }),
    blockReasonsKo: Object.freeze(blockReasonsKo),
    summaryKo: commercialExportAllowed
      ? "유료 API 상업 라이선스·Rights BOM 무결성 서명·3D AI 학습 금지 조항이 봉인되어 상업 출고가 승인되었습니다."
      : `상업 출고 검증 실패(${blockReasonsKo.length}건): ${blockReasonsKo[0]}`,
  });
}

export function resolveRightsBomSigningKey(ephemeralFallbackKey: string): string | null {
  const secret =
    process.env.RIGHTS_BOM_ATTESTATION_SECRET?.trim()
    || process.env.STUDIO_3D_JOB_SECRET?.trim()
    || process.env.AUTH_SESSION_SECRET?.trim()
    || process.env.SESSION_SECRET?.trim()
    || process.env.AUTH_SECRET?.trim();
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") return null;
  return ephemeralFallbackKey;
}

export function verify3dRightsBomContractResult(
  attestation: RightsBom3dAttestation,
  hmacSecret: string,
): {
  readonly valid: boolean;
  readonly signatureAlgorithm: "HMAC-SHA256" | "SHA-256";
  readonly schemaVersion: typeof RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION;
} {
  const valid =
    typeof attestation.attestationDigestSha256 === "string"
    && verify3dAssetRightsBomAttestation(attestation, {
      hmacSecret,
      requireHmacSignature: true,
    });
  return Object.freeze({
    valid,
    signatureAlgorithm: attestation.signatureAlgorithm === "HMAC-SHA256" ? "HMAC-SHA256" : "SHA-256",
    schemaVersion: RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
  });
}

export function verify3dAssetRightsBomAttestation(
  attestation: RightsBom3dAttestation,
  options?: RightsBom3dAttestationVerifyOptions,
): boolean {
  if (!attestation || typeof attestation !== "object") return false;
  if (attestation.schemaVersion !== RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION) return false;
  if (typeof attestation.attestationDigestSha256 !== "string") return false;
  const canonical = buildAttestationCanonicalPayload(attestation);
  const expectedDigest = computeSha256Hex(canonical);
  if (!constantTimeHexEquals(expectedDigest, attestation.attestationDigestSha256)) {
    return false;
  }
  const requiresHmac =
    options?.requireHmacSignature === true
    || attestation.signatureAlgorithm === "HMAC-SHA256"
    || attestation.attestationHmacSha256 !== undefined;
  if (!requiresHmac) {
    return true;
  }
  const hmacSecret = options?.hmacSecret?.trim();
  if (!hmacSecret || hmacSecret.length < 16 || typeof attestation.attestationHmacSha256 !== "string") {
    return false;
  }
  const expectedHmac = computeRightsBomHmacSha256Hex(
    buildServerHmacEnvelope(canonical, attestation.verifiedJobId, attestation.verifiedTransport),
    hmacSecret,
  );
  return constantTimeHexEquals(expectedHmac, attestation.attestationHmacSha256);
}
