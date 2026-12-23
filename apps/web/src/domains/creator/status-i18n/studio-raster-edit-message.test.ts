import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioVectorReferenceError, type StudioVectorFillDetailCode } from "../drawing/vector-fill-reference-error";
import { StudioRasterEditError } from "../render/studio-raster-edit-error";
import { resolveStudioRasterEditErrorFromCause, resolveStudioRasterEditReason } from "./studio-producer-error-i18n-exports-raster";

describe("필터와 픽셀 편집이 안 될 때 보여 주는 말", () => {
  let previous: string;
  beforeEach(() => { previous = useI18n.getState().lang; });
  afterEach(() => { useI18n.setState({ lang: previous }); });

  it("페이지를 그림으로 바꾸다 난 오류를 내부 코드 대신 말로 알린다", () => {
    const codes: StudioVectorFillDetailCode[] = ["offscreenWorkerIncomplete", "offscreenRunFailed", "offscreenWorkerUnavailable", "pngTooLarge", "sourceTooLarge"];
    for (const lang of ["ko", "en"]) {
      useI18n.setState({ lang });
      for (const code of codes) {
        const message = resolveStudioRasterEditErrorFromCause(new StudioVectorReferenceError("raster-unavailable", code, { detail: "worker says no" }));
        expect(message, `${lang} ${code}`).toMatch(lang === "ko" ? /요\.$/u : /^[A-Z].*\.$/u);
        expect(message).not.toMatch(/Offscreen|Worker|worker says no|\{/u);
      }
    }
    useI18n.setState({ lang: "ko" });
    expect(resolveStudioRasterEditErrorFromCause(new Error("다른 오류"))).toBeNull();
    expect(resolveStudioRasterEditErrorFromCause(new StudioRasterEditError("filterStale"))).toContain("페이지 내용이 바뀌었어요");
  });

  it("폭도 worker 한도를 넘으면 양 언어에서 실제 너비와 한도를 표시한다", () => {
    const reason = { code: "invalidDimensions.width", params: { width: "20,000", maxWidth: "16,384" } } as const;
    for (const lang of ["ko", "en"]) {
      useI18n.setState({ lang });
      expect(resolveStudioRasterEditReason(reason)).toMatch(/20,000.*16,384/u);
    }
  });

  it("너무 긴 페이지에는 이 기기에서 되는 높이를 적는다", () => {
    const reason = { code: "invalidDimensions.source", params: { height: "20,000", maxHeight: "16,384" } } as const;
    useI18n.setState({ lang: "ko" });
    expect(resolveStudioRasterEditReason(reason)).toBe("페이지 높이가 20,000px예요. 이 기기에서는 16,384px까지 필터와 픽셀 편집을 할 수 있어요. 페이지를 나눠 주세요.");
    useI18n.setState({ lang: "en" });
    expect(resolveStudioRasterEditReason(reason)).toBe("This page is 20,000px tall. On this device, filters and pixel edits work up to 16,384px. Please split the page.");
  });
});
