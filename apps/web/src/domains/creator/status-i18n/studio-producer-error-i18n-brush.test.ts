import { describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioBrushPackPreserveOnlyError, StudioBrushProgramImportError } from "../brush/studio-brush-pack-import-types";
import { resolveStudioBrushPackErrorFromCause } from "./studio-producer-error-i18n-brush";

describe("브러시를 불러오지 못했을 때의 안내", () => {
  const rejectedBrush = (code: string) => new StudioBrushPackPreserveOnlyError({
    format: "sut", brushes: [], warnings: [], unmapped: [],
    unsupported: [{ scope: "container", code, message: "SQLite catalog" }],
  });

  it.each(["ko", "en"])("%s에서 잘못된 브러시 파일을 다시 고르는 방법을 알려 준다", (lang) => {
    const previous = useI18n.getState().lang;
    try {
      useI18n.setState({ lang });
      const message = resolveStudioBrushPackErrorFromCause(rejectedBrush("sut-container-unverified"));
      expect(message).toContain(".sut");
      expect(message).toContain(".sutg");
      expect(message).toContain(lang === "ko" ? "골라 주세요" : "Choose");
      expect(message).not.toMatch(/SQLite|sut-container-unverified|catalog|카탈로그/u);
      if (lang === "en") expect(message).not.toMatch(/[가-힣]/u);
    } finally {
      useI18n.setState({ lang: previous });
    }
  });

  it("다른 보존 사유와 가져오기 취소는 기존 안내를 유지한다", () => {
    expect(resolveStudioBrushPackErrorFromCause(rejectedBrush("opaque-state"))).toContain("opaque-state");
    expect(resolveStudioBrushPackErrorFromCause(new StudioBrushProgramImportError("cancelled", "sut")))
      .toMatch(/취소|cancelled/u);
    expect(resolveStudioBrushPackErrorFromCause(new Error("sut-container-unverified"))).toBeNull();
  });
});
