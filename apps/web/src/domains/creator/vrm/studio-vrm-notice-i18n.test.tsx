// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_HTML_FALLBACK_ERROR, StudioVrmAssetMissingError } from "./studio-vrm-asset-runtime";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { useStudioVrmLicenseText } from "./studio-vrm-license-i18n";
import {
  presentStudioVrmLicenseAuthority,
  STUDIO_VRM_LICENSE_TEXTS,
  unknownStudioVrmLicenseAuthority,
} from "./studio-vrm-license-product-gate";
import { STUDIO_VRM_PHOTO_POSE_ERROR_MESSAGES, StudioVrmPhotoPoseError } from "./studio-vrm-photo-pose";
import { photoPoseErrorNow } from "./studio-vrm-photo-pose-i18n";
import { getVrmLoadErrorMessage } from "./studio-vrm-poser-helpers";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

describe("화면 밖 모듈이 낸 까닭을 고른 언어로 알린다", () => {
  it("모델 파일이 없거나 웹 페이지가 대신 오면 그 까닭을 알린다", () => {
    const missing = new StudioVrmAssetMissingError(404);
    const page = new Error(STUDIO_VRM_HTML_FALLBACK_ERROR);
    expect(getVrmLoadErrorMessage(missing)).toBe(missing.message);
    expect(getVrmLoadErrorMessage(page)).toBe(STUDIO_VRM_HTML_FALLBACK_ERROR);
    setTestLanguage("en");
    expect(getVrmLoadErrorMessage(missing)).toBe("The VRM file was not found. (404)");
    expect(getVrmLoadErrorMessage(page)).toMatch(/^A web page was returned/u);
    expect(getVrmLoadErrorMessage(null)).toBe("The VRM could not be loaded.");
  });

  it("사진 포즈 오류는 코드로 문구를 고른다", () => {
    for (const code of Object.keys(STUDIO_VRM_PHOTO_POSE_ERROR_MESSAGES) as (keyof typeof STUDIO_VRM_PHOTO_POSE_ERROR_MESSAGES)[]) {
      setTestLanguage("ko");
      expect(photoPoseErrorNow(code)).toBe(new StudioVrmPhotoPoseError(code).message);
      setTestLanguage("en");
      expect(photoPoseErrorNow(code)).not.toMatch(/[가-힣]/u);
    }
  });

  it("이용 조건은 화면에서만 번역하고, 프로젝트 기록에 쓰는 정본은 한국어로 남긴다", () => {
    const { result } = renderHook(() => useStudioVrmLicenseText());
    setTestLanguage("en");
    for (const stored of ["unverified", "storedTooLarge", "storedDamaged", "storedMismatch", "storedInvalid"] as const) {
      const authority = unknownStudioVrmLicenseAuthority("receipt-unavailable", STUDIO_VRM_LICENSE_TEXTS[stored]);
      const shown = presentStudioVrmLicenseAuthority(authority, result.current);
      expect(JSON.stringify([shown.badge, shown.summary, shown.details])).not.toMatch(/[가-힣]/u);
      expect(presentStudioVrmLicenseAuthority(authority)).toMatchObject({
        badge: STUDIO_VRM_LICENSE_TEXTS["badge.unknown"],
        details: [STUDIO_VRM_LICENSE_TEXTS[stored]],
      });
    }
    expect(presentStudioVrmLicenseAuthority(null, result.current).details).toEqual(["There is no saved record of the terms of use."]);
  });
});
