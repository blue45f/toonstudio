// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_DATA_MISSING_ERROR, STUDIO_VRM_HTML_FALLBACK_ERROR, StudioVrmAssetMissingError } from "./studio-vrm-asset-runtime";
import { canvasDropNotice } from "./studio-vrm-canvas-drop-i18n";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { studioVrmLicenseMessageNow, useStudioVrmLicenseText } from "./studio-vrm-license-i18n";
import {
  prepareStudioVrmRenderedPoseMarketplaceAttestation,
  presentStudioVrmLicenseAuthority,
  STUDIO_VRM_LICENSE_TEXTS,
  unknownStudioVrmLicenseAuthority,
} from "./studio-vrm-license-product-gate";
import { STUDIO_VRM_PHOTO_POSE_ERROR_MESSAGES, StudioVrmPhotoPoseError } from "./studio-vrm-photo-pose";
import { photoPoseErrorNow } from "./studio-vrm-photo-pose-i18n";
import { getVrmLoadErrorMessage } from "./studio-vrm-poser-helpers";
import { surfacePaintErrorNow } from "./studio-vrm-surface-paint-error-i18n";
import { parseStudioVrmaFirstFramePose } from "./studio-vrm-vrma-drop-import";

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
    const noVrm = new Error(STUDIO_VRM_DATA_MISSING_ERROR);
    expect(getVrmLoadErrorMessage(missing)).toBe(missing.message);
    expect(getVrmLoadErrorMessage(page)).toBe(STUDIO_VRM_HTML_FALLBACK_ERROR);
    expect(getVrmLoadErrorMessage(noVrm)).toBe(STUDIO_VRM_DATA_MISSING_ERROR);
    setTestLanguage("en");
    expect(getVrmLoadErrorMessage(missing)).toBe("The VRM file was not found. (404)");
    expect(getVrmLoadErrorMessage(page)).toMatch(/^A web page was returned/u);
    expect(getVrmLoadErrorMessage(noVrm)).toBe("No VRM data was found in the file.");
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

  it("표면 채색을 저장하거나 다시 여는 모듈이 내는 오류를 모두 읽는다", () => {
    const thrown = ["library", "persistence", "presentation"].flatMap((name) =>
      (readFileSync(resolve(__dirname, `studio-vrm-texture-paint-${name}.ts`), "utf8").match(/"[^"\n]*[가-힣][^"\n]*\."/gu) ?? [])
        .map((literal) => literal.slice(1, -1)));
    expect(thrown.length).toBeGreaterThanOrEqual(19);
    for (const message of thrown) {
      setTestLanguage("ko");
      expect(surfacePaintErrorNow(new Error(message)), message).toBe(message);
      setTestLanguage("en");
      expect(surfacePaintErrorNow(new Error(message)), message).not.toMatch(/[가-힣]/u);
    }
    expect(surfacePaintErrorNow(new Error("from elsewhere"))).toBeNull();
    expect(surfacePaintErrorNow(null)).toBeNull();
  });

  it("끌어 놓은 모션을 읽지 못한 까닭을 고른 언어로 알린다", async () => {
    const parsed = await parseStudioVrmaFirstFramePose(new File(["not-a-glb-file"], "corrupt.vrma"));
    if (parsed.ok) throw new Error("깨진 모션을 읽었다");
    expect(canvasDropNotice(parsed.errorId)).toMatch(/^VRMA 모션 파일/u);
    setTestLanguage("en");
    expect(canvasDropNotice(parsed.errorId)).toMatch(/VRMA motion file/u);
    expect(canvasDropNotice("motionApplied", { file: "greeting.vrma", count: 2 }))
      .toBe("The first frame of the dropped motion (greeting.vrma) was applied to the pose. Joints: 2.");
  });

  it("포즈 공유를 막은 까닭도 고른 언어로 알리고, 다른 모듈의 문장은 그대로 둔다", () => {
    const unknown = unknownStudioVrmLicenseAuthority("receipt-unavailable", STUDIO_VRM_LICENSE_TEXTS.unverified);
    const attestation = prepareStudioVrmRenderedPoseMarketplaceAttestation(unknown);
    if (attestation.ok) throw new Error("확인되지 않은 이용 조건으로 공유했다");
    expect(studioVrmLicenseMessageNow(attestation.message)).toBe(attestation.message);
    setTestLanguage("en");
    expect(studioVrmLicenseMessageNow(attestation.message)).toBe("The sharing check could not start because the terms of use of this VRM could not be confirmed.");
    const refusals = Object.entries(STUDIO_VRM_LICENSE_TEXTS).filter(([id]) => id.startsWith("share."));
    expect(refusals).toHaveLength(10);
    for (const [id, message] of refusals) expect(studioVrmLicenseMessageNow(message), id).not.toMatch(/[가-힣]/u);
    expect(studioVrmLicenseMessageNow("Rendering is not permitted.")).toBe("Rendering is not permitted.");
  });
});
