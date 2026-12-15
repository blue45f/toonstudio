/**
 * C2PA 2.1 호환 Soft-Binding 매니페스트 서명/검증기.
 *
 * - 최소 32바이트(256비트) 비예측 로컬 키 강제 + `honestDisclosureKo` 포함 전체 서명.
 * - `verifyC2paSoftBindingManifest`는 비정형/변조 입력에서 절대 예외를 던지지 않고 fail-closed 검증한다.
 * - `doNotTrainDeclared`는 HMAC 서명 검증 성공 + 4개 학습·마이닝 항목 모두 `notAllowed`일 때만 `true`.
 */

import {
  HONEST_AI_CLOAK_DISCLOSURE_KO,
  MAX_RGBA_PIXELS,
  applyDeterministicAiCloakPerturbation,
  computePerceptualHashes,
  hammingDistanceHex64,
  isValidRgbaBuffer,
  type AiCloakPerturbationInput,
  type AiCloakPerturbationResult,
  type PerceptualSoftBindingHashes,
  type RgbaImageBuffer,
} from "./ai-cloak-perturbation";
import {
  bytesToHex,
  constantTimeEqualHex,
  generateLocalSessionAttestationKeyHex,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
  validateAttestationSecret,
} from "./local-sha256-hmac";

export {
  HONEST_AI_CLOAK_DISCLOSURE_KO,
  MAX_RGBA_PIXELS,
  applyDeterministicAiCloakPerturbation,
  bytesToHex,
  computePerceptualHashes,
  constantTimeEqualHex,
  generateLocalSessionAttestationKeyHex,
  hammingDistanceHex64,
  hmacSha256Hex,
  isValidRgbaBuffer,
  sha256Bytes,
  sha256Hex,
  validateAttestationSecret,
  type AiCloakPerturbationInput,
  type AiCloakPerturbationResult,
  type PerceptualSoftBindingHashes,
  type RgbaImageBuffer,
};

export type C2paActionKind = "c2pa.created" | "c2pa.edited";

export interface C2paTrainingMiningEntry {
  readonly use: "notAllowed" | "allowed";
  readonly constraintInfoKo: string;
}

export interface C2paManifestAssertions {
  readonly "c2pa.actions": readonly {
    readonly action: C2paActionKind;
    readonly when: string;
    readonly softwareAgent: string;
    readonly creatorId: string;
    readonly creatorName: string;
  }[];
  readonly "c2pa.training-mining": {
    readonly entries: {
      readonly "c2pa.ai_training": C2paTrainingMiningEntry;
      readonly "c2pa.ai_generative_training": C2paTrainingMiningEntry;
      readonly "c2pa.data_mining": C2paTrainingMiningEntry;
      readonly "c2pa.ai_inference": C2paTrainingMiningEntry;
    };
  };
  readonly "toonstudio.rights-bom": {
    readonly episodeId: string;
    readonly episodeContentHashHex: string;
    readonly rightsBomHashHex: string;
  };
  readonly "c2pa.soft-binding"?: {
    readonly algorithm: "toonstudio-dhash-ahash-64";
    readonly aHashHex64: string;
    readonly dHashHex64: string;
    readonly imageWidth: number;
    readonly imageHeight: number;
    readonly isLowEntropyFlat?: boolean;
  };
}

export interface C2paSoftBindingManifest {
  readonly specVersion: "2.1";
  readonly manifestId: string;
  readonly title: string;
  readonly signatureMode: "hmac-local-attestation";
  readonly honestDisclosureKo: string;
  readonly assertions: C2paManifestAssertions;
  readonly canonicalPayloadSha256Hex: string;
  readonly hmacSha256Hex: string;
}

export interface CreateC2paManifestInput {
  readonly episodeId: string;
  readonly title: string;
  readonly creatorId: string;
  readonly creatorName: string;
  readonly softwareAgent?: string;
  readonly actionType: C2paActionKind;
  readonly createdAtIso: string;
  /** 원문 페이로드(항상 SHA-256 해시)와 사전 계산된 64자리 SHA-256 해시를 명시적으로 분리 */
  readonly episodePayload?: string;
  readonly episodeContentHashHex?: string;
  readonly rightsBomPayload?: string;
  readonly rightsBomHashHex?: string;
  readonly allowAiTraining?: boolean;
  readonly imageBuffer?: RgbaImageBuffer;
  readonly localAttestationSecret: string;
}

export interface C2paVerificationResult {
  readonly valid: boolean;
  readonly signatureModeVerified: boolean;
  readonly payloadDigestMatched: boolean;
  readonly hmacMatched: boolean;
  readonly doNotTrainDeclared: boolean;
  readonly softBindingChecked: boolean;
  readonly softBindingMatched: boolean;
  readonly dHashDistance: number | null;
  readonly aHashDistance: number | null;
  readonly lowEntropyWarningKo?: string;
  readonly reasonsKo: readonly string[];
}

const LOCAL_ATTESTATION_DISCLOSURE_KO =
  "브라우저 로컬 HMAC-SHA256 무결성 증명(hmac-local-attestation)입니다. 외부 인증기관(CA) X.509 또는 HSM 하드웨어 서명이 아닙니다.";

const TRAINING_ENTRY_KEYS = [
  "c2pa.ai_training",
  "c2pa.ai_generative_training",
  "c2pa.data_mining",
  "c2pa.ai_inference",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** NFC 정규화 + 비유한 수·비순수 객체·순환 참조를 거부하는 엄격한 결정론적 JSON 직렬화. */
export function canonicalizeJson(value: unknown, seen: WeakSet<object> = new WeakSet()): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return JSON.stringify(value.normalize("NFC"));
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("C2PA 정규 직렬화는 비유한 숫자(NaN/Infinity)를 허용하지 않습니다.");
    }
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError("순환 참조 배열은 직렬화할 수 없습니다.");
    seen.add(value);
    const out = `[${value.map((item) => canonicalizeJson(item, seen)).join(",")}]`;
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) throw new TypeError("순환 참조 객체는 직렬화할 수 없습니다.");
    seen.add(value);
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    const out = `{${keys.map((k) => `${JSON.stringify(k.normalize("NFC"))}:${canonicalizeJson(value[k], seen)}`).join(",")}}`;
    seen.delete(value);
    return out;
  }
  throw new TypeError("C2PA 정규 직렬화는 순수 JSON 객체·배열·원시값만 허용합니다.");
}

function resolveExplicitHash(payload: string | undefined, hashHex: string | undefined, fieldLabel: string): string {
  if (hashHex !== undefined) {
    const trimmed = hashHex.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(trimmed)) {
      throw new Error(`${fieldLabel} 해시는 64자리 16진수 SHA-256이어야 합니다.`);
    }
    return trimmed;
  }
  if (typeof payload === "string") {
    return sha256Hex(payload.normalize("NFC"));
  }
  throw new Error(`${fieldLabel}의 원문(payload) 또는 사전 계산 해시(hashHex) 중 하나가 필수입니다.`);
}

/** 전체 assertions SHA-256 해시에서 결정론적 RFC 4122 v5 형식 UUID URN을 유도한다. */
function buildRfc4122ManifestUrn(assertionsCanonical: string): string {
  const hashBytes = sha256Bytes(`toonstudio-c2pa-v21-uuid|${assertionsCanonical}`);
  const u = new Uint8Array(hashBytes.slice(0, 16));
  u[6] = (u[6] & 0x0f) | 0x50; // RFC 4122 version 5 (SHA-based)
  u[8] = (u[8] & 0x3f) | 0x80; // RFC 4122 variant 10xx
  const hex = bytesToHex(u);
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function buildManifestSigningPayload(
  manifest: Pick<
    C2paSoftBindingManifest,
    "specVersion" | "manifestId" | "title" | "signatureMode" | "honestDisclosureKo" | "assertions"
  >,
): string {
  return canonicalizeJson({
    specVersion: manifest.specVersion,
    manifestId: manifest.manifestId,
    title: manifest.title,
    signatureMode: manifest.signatureMode,
    honestDisclosureKo: manifest.honestDisclosureKo,
    assertions: manifest.assertions,
  });
}

/** C2PA 2.1 호환 Soft-Binding 매니페스트와 로컬 HMAC-SHA256 무결성 증명을 생성한다. */
export function createC2paSoftBindingManifest(input: CreateC2paManifestInput): C2paSoftBindingManifest {
  const keyCheck = validateAttestationSecret(input.localAttestationSecret);
  if (!keyCheck.ok) {
    throw new Error(keyCheck.reasonKo ?? "로컬 무결성 서명 키 검증에 실패했습니다.");
  }

  const allowTraining = input.allowAiTraining === true;
  const trainingUse: "allowed" | "notAllowed" = allowTraining ? "allowed" : "notAllowed";
  const trainingNote = allowTraining
    ? "창작자가 명시적으로 학습 활용을 허용했습니다."
    : "창작자가 AI 학습·데이터 마이닝 금지(Do-Not-Train)를 선언했습니다.";

  const softBinding = input.imageBuffer ? computePerceptualHashes(input.imageBuffer) : undefined;
  const episodeContentHashHex = resolveExplicitHash(input.episodePayload, input.episodeContentHashHex, "에피소드");
  const rightsBomHashHex = resolveExplicitHash(input.rightsBomPayload, input.rightsBomHashHex, "Rights BOM");

  const assertions: C2paManifestAssertions = {
    "c2pa.actions": [
      {
        action: input.actionType,
        when: input.createdAtIso,
        softwareAgent: input.softwareAgent ?? "ToonStudio Local Authoring Runtime",
        creatorId: input.creatorId,
        creatorName: input.creatorName,
      },
    ],
    "c2pa.training-mining": {
      entries: {
        "c2pa.ai_training": { use: trainingUse, constraintInfoKo: trainingNote },
        "c2pa.ai_generative_training": { use: trainingUse, constraintInfoKo: trainingNote },
        "c2pa.data_mining": { use: trainingUse, constraintInfoKo: trainingNote },
        "c2pa.ai_inference": { use: trainingUse, constraintInfoKo: trainingNote },
      },
    },
    "toonstudio.rights-bom": { episodeId: input.episodeId, episodeContentHashHex, rightsBomHashHex },
    ...(softBinding
      ? {
          "c2pa.soft-binding": {
            algorithm: "toonstudio-dhash-ahash-64" as const,
            aHashHex64: softBinding.aHashHex64,
            dHashHex64: softBinding.dHashHex64,
            imageWidth: softBinding.width,
            imageHeight: softBinding.height,
            isLowEntropyFlat: softBinding.isLowEntropyFlat,
          },
        }
      : {}),
  };

  const manifestId = buildRfc4122ManifestUrn(canonicalizeJson(assertions));
  const unsigned = {
    specVersion: "2.1" as const,
    manifestId,
    title: input.title,
    signatureMode: "hmac-local-attestation" as const,
    honestDisclosureKo: LOCAL_ATTESTATION_DISCLOSURE_KO,
    assertions,
  };
  const canonical = buildManifestSigningPayload(unsigned);

  return {
    ...unsigned,
    canonicalPayloadSha256Hex: sha256Hex(canonical),
    hmacSha256Hex: hmacSha256Hex(input.localAttestationSecret, canonical),
  };
}

function validateManifestStructure(raw: unknown): raw is C2paSoftBindingManifest {
  if (!isPlainObject(raw)) return false;
  if (
    typeof raw.specVersion !== "string" ||
    typeof raw.manifestId !== "string" ||
    typeof raw.title !== "string" ||
    typeof raw.signatureMode !== "string" ||
    typeof raw.honestDisclosureKo !== "string" ||
    typeof raw.canonicalPayloadSha256Hex !== "string" ||
    typeof raw.hmacSha256Hex !== "string"
  ) {
    return false;
  }
  const assertions = raw.assertions;
  if (!isPlainObject(assertions)) return false;
  if (!Array.isArray(assertions["c2pa.actions"])) return false;
  const tm = assertions["c2pa.training-mining"];
  if (!isPlainObject(tm) || !isPlainObject(tm.entries)) return false;
  for (const key of TRAINING_ENTRY_KEYS) {
    const entry = tm.entries[key];
    if (!isPlainObject(entry) || (entry.use !== "allowed" && entry.use !== "notAllowed")) return false;
  }
  const bom = assertions["toonstudio.rights-bom"];
  if (!isPlainObject(bom) || typeof bom.episodeId !== "string") return false;
  return true;
}

/**
 * C2PA Soft-Binding 매니페스트 변조 여부와 지각 해시 연속성을 예외 없이 fail-closed 검증한다.
 * `doNotTrainDeclared`는 HMAC 서명이 통과하고 4개 항목 모두가 `notAllowed`일 때만 `true`다.
 */
export function verifyC2paSoftBindingManifest(
  manifest: unknown,
  localAttestationSecret: string,
  options: { readonly currentImage?: RgbaImageBuffer; readonly maxHammingDistance?: number } = {},
): C2paVerificationResult {
  if (!validateManifestStructure(manifest)) {
    return {
      valid: false,
      signatureModeVerified: false,
      payloadDigestMatched: false,
      hmacMatched: false,
      doNotTrainDeclared: false,
      softBindingChecked: false,
      softBindingMatched: false,
      dHashDistance: null,
      aHashDistance: null,
      reasonsKo: ["매니페스트 구조가 손상되었거나 필수 C2PA 2.1 필드가 누락되었습니다."],
    };
  }

  const reasonsKo: string[] = [];
  const signatureModeVerified = manifest.specVersion === "2.1" && manifest.signatureMode === "hmac-local-attestation";
  if (!signatureModeVerified) {
    reasonsKo.push("지원되지 않는 C2PA 규격 버전 또는 서명 모드입니다.");
  }

  let canonical: string;
  try {
    canonical = buildManifestSigningPayload(manifest);
  } catch {
    return {
      valid: false,
      signatureModeVerified,
      payloadDigestMatched: false,
      hmacMatched: false,
      doNotTrainDeclared: false,
      softBindingChecked: false,
      softBindingMatched: false,
      dHashDistance: null,
      aHashDistance: null,
      reasonsKo: ["매니페스트 직렬화 중 비유한 값 또는 비허용 객체가 감지되어 검증을 중단했습니다."],
    };
  }

  const payloadDigestMatched = constantTimeEqualHex(sha256Hex(canonical), manifest.canonicalPayloadSha256Hex);
  if (!payloadDigestMatched) {
    reasonsKo.push("매니페스트 본문·고지문(assertions/disclosure)의 SHA-256 해시가 일치하지 않아 변조가 감지되었습니다.");
  }

  const keyCheck = validateAttestationSecret(localAttestationSecret);
  const recomputedHmac = keyCheck.ok ? hmacSha256Hex(localAttestationSecret, canonical) : "";
  const hmacMatched = recomputedHmac.length === 64 && constantTimeEqualHex(recomputedHmac, manifest.hmacSha256Hex);
  if (!hmacMatched) {
    reasonsKo.push(
      keyCheck.ok
        ? "HMAC-SHA256 무결성 서명이 일치하지 않거나 검증 키가 다릅니다."
        : (keyCheck.reasonKo ?? "유효하지 않은 검증 키입니다."),
    );
  }

  const entries = manifest.assertions["c2pa.training-mining"].entries;
  const allFourNotAllowed = TRAINING_ENTRY_KEYS.every((key) => entries[key].use === "notAllowed");
  // 미인증 매니페스트의 Do-Not-Train 주장은 절대 신뢰하지 않음!
  const doNotTrainDeclared = signatureModeVerified && payloadDigestMatched && hmacMatched && allFourNotAllowed;

  let softBindingChecked = false;
  let softBindingMatched = true;
  let dHashDistance: number | null = null;
  let aHashDistance: number | null = null;
  let lowEntropyWarningKo: string | undefined;

  if (options.currentImage) {
    softBindingChecked = true;
    const binding = manifest.assertions["c2pa.soft-binding"];
    if (!binding || typeof binding.dHashHex64 !== "string" || typeof binding.aHashHex64 !== "string") {
      softBindingMatched = false;
      reasonsKo.push("매니페스트에 유효한 Soft-Binding 지각 해시가 등록되어 있지 않습니다.");
    } else if (!isValidRgbaBuffer(options.currentImage)) {
      softBindingMatched = false;
      reasonsKo.push("비교 대상 이미지 버퍼 규격이 잘못되어 Soft-Binding 검증을 중단했습니다.");
    } else {
      const currentHashes = computePerceptualHashes(options.currentImage);
      lowEntropyWarningKo = currentHashes.lowEntropyWarningKo;
      const rawMaxDist = options.maxHammingDistance;
      const maxDist =
        typeof rawMaxDist === "number" && Number.isFinite(rawMaxDist)
          ? Math.min(16, Math.max(0, Math.floor(rawMaxDist)))
          : 8;
      dHashDistance = hammingDistanceHex64(binding.dHashHex64, currentHashes.dHashHex64);
      aHashDistance = hammingDistanceHex64(binding.aHashHex64, currentHashes.aHashHex64);
      softBindingMatched = Number.isFinite(dHashDistance) && Number.isFinite(aHashDistance) && dHashDistance <= maxDist && aHashDistance <= maxDist;
      if (!softBindingMatched) {
        reasonsKo.push(`이미지 지각 해시 거리가 허용치(${maxDist}비트)를 초과했거나 해시 형식이 잘못되었습니다.`);
      }
    }
  }

  return {
    valid: signatureModeVerified && payloadDigestMatched && hmacMatched && softBindingMatched,
    signatureModeVerified,
    payloadDigestMatched,
    hmacMatched,
    doNotTrainDeclared,
    softBindingChecked,
    softBindingMatched,
    dHashDistance,
    aHashDistance,
    lowEntropyWarningKo,
    reasonsKo,
  };
}
