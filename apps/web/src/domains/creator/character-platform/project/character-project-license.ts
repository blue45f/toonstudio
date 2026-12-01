/**
 * 프로젝트 파일에 남기는 모델 이용 조건 — 저장소의 VRM 라이선스 권위를 그대로 쓴다.
 *
 * - receipt는 VRM meta를 읽는 기존 파서(`inspectStudioVrmLicenseAuthority`)의 결과다.
 * - 재배포 판정은 기존 정책의 `project-archive-redistribution` 동작으로 평가한다. 프로젝트 파일은 원본 VRM
 *   바이트를 그대로 담으므로(수정본 아님) `containsModifiedModel: false`, 내장 크레딧 보존 여부는 receipt로 판정한다.
 *   사용 맥락 확인(attestation) 단계가 없으므로 항상 허락이 아닌 판정이 나오고, 화면은 이 파일을 본인 기기 간
 *   이동용으로 안내한다.
 * - 글은 매니페스트 파서와 같은 한도(`CHARACTER_PROJECT_TEXT_LIMITS`)로 맞춘다. VRM 제목은 512바이트까지 허용되므로
 *   요약(`제목 · VRM 0.x`)은 제목 부분만 코드 포인트 경계에서 줄이고 버전 꼬리는 남긴다.
 */
import {
  evaluateStudioVrmLicenseAuthority,
  inspectStudioVrmLicenseAuthority,
  presentStudioVrmLicenseAuthority,
  studioVrmEmbeddedCreditIsRetained,
  unknownStudioVrmLicenseAuthority,
  type StudioVrmLicenseAuthority,
} from "../../vrm/studio-vrm-license-product-gate";

import { CHARACTER_PROJECT_TEXT_LIMITS, clampCharacterProjectText, type CharacterProjectModelLicense } from "./character-project-format";

import type { BundledVrmLicenseNotice } from "../../vrm/vrm-library";

const LIMITS = CHARACTER_PROJECT_TEXT_LIMITS;
/** 요약 끝의 ` · VRM 0.x` 같은 꼬리로 볼 최대 길이. 이보다 길면 꼬리 없는 글로 보고 통째로 줄인다. */
const SUMMARY_TAIL_MAX = 24;

/** 요약을 한도 안으로 줄인다. 마지막 ` · ` 뒤의 짧은 꼬리(버전 표시)는 그대로 두고 앞부분(제목)만 줄인다. */
function clampSummary(summary: string): string {
  const cleaned = clampCharacterProjectText(summary, Number.MAX_SAFE_INTEGER, { multiline: true });
  if (cleaned.length <= LIMITS.licenseSummary) return cleaned;
  const separator = cleaned.lastIndexOf(" · ");
  const tail = separator > 0 ? cleaned.slice(separator) : "";
  if (!tail || tail.length > SUMMARY_TAIL_MAX) return clampCharacterProjectText(cleaned, LIMITS.licenseSummary, { multiline: true });
  return `${clampCharacterProjectText(cleaned.slice(0, separator), LIMITS.licenseSummary - tail.length, { multiline: true })}${tail}`;
}

/** URL은 자르면 다른 주소가 되므로 한도를 넘거나 제어 문자가 있으면 버린다. */
function boundedUrl(value: string | null): string | null {
  return value && value.length <= LIMITS.licenseUrl && clampCharacterProjectText(value, LIMITS.licenseUrl) === value ? value : null;
}

/** 번들 카탈로그 고지를 매니페스트 한도로 맞춘다(고지 URL이 쓸 수 없으면 고지를 싣지 않는다). */
export function characterProjectBundledNotice(notice: BundledVrmLicenseNotice | null | undefined): CharacterProjectModelLicense["bundledNotice"] {
  const licenseUrl = notice ? boundedUrl(notice.licenseUrl) : null;
  if (!notice || !licenseUrl) return null;
  return Object.freeze({
    label: clampCharacterProjectText(notice.label, LIMITS.bundledNoticeLabel) || "라이선스 고지",
    summary: clampCharacterProjectText(notice.summary, LIMITS.bundledNoticeSummary, { multiline: true }) || notice.label.slice(0, LIMITS.bundledNoticeSummary),
    licenseUrl,
  });
}

export function describeCharacterProjectModelLicense(input: {
  /** 모델 바이트의 glTF JSON. 있으면 VRM meta를 다시 읽는다. */
  readonly gltfJson?: unknown;
  /** 바이트가 없을 때 쓸, 라이브러리가 이미 검증해 둔 권위. */
  readonly authority?: StudioVrmLicenseAuthority | null;
  readonly bundledNotice?: BundledVrmLicenseNotice | null;
  readonly unknownReason?: string;
}): CharacterProjectModelLicense {
  const authority = input.gltfJson !== null && input.gltfJson !== undefined
    ? inspectStudioVrmLicenseAuthority(input.gltfJson)
    : input.authority ?? unknownStudioVrmLicenseAuthority("not-inspected", input.unknownReason ?? "모델 원본을 읽지 못해 이용 조건을 확인하지 못했어요.");
  const receipt = authority.status === "verified" ? authority.receipt : null;
  const policy = evaluateStudioVrmLicenseAuthority(authority, "project-archive-redistribution", receipt ? {
    containsModifiedModel: false,
    creditProvided: studioVrmEmbeddedCreditIsRetained(receipt),
    shareAlikeSatisfied: receipt.shareAlike === "required" ? true : null,
  } : {});
  const presentation = presentStudioVrmLicenseAuthority(authority);
  return Object.freeze({
    authority: authority.status,
    receipt,
    unknownReason: authority.status === "unknown"
      ? clampCharacterProjectText(authority.message, LIMITS.licenseUnknownReason, { multiline: true }) || null
      : null,
    badge: clampCharacterProjectText(presentation.badge, LIMITS.licenseBadge) || "권리 미확인",
    summary: clampSummary(presentation.summary) || "이용 조건",
    details: Object.freeze(presentation.details.slice(0, LIMITS.licenseDetails)
      .map((detail) => clampCharacterProjectText(detail, LIMITS.licenseDetail, { multiline: true }))),
    licenseUrl: boundedUrl(presentation.licenseUrl),
    bundledNotice: characterProjectBundledNotice(input.bundledNotice),
    redistribution: Object.freeze({
      decision: policy.decision,
      reasons: Object.freeze(policy.reasons.slice(0, LIMITS.redistributionReasons)
        .map((reason) => clampCharacterProjectText(reason.message, LIMITS.redistributionReason, { multiline: true }))),
    }),
  });
}

/** 다른 사람과 공유해도 되는지 분명하지 않으면 true. */
export function characterProjectLicenseNeedsPersonalUseNotice(license: CharacterProjectModelLicense): boolean {
  return license.redistribution.decision !== "allow";
}
