import { describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { archiveInspectionErrorMessage } from "./studio-archive-inspection-error";

describe("CLIP 문서 검사 오류", () => {
  const detail = { name: "ClipDocumentError", code: "database-invalid" };
  const failure = (code: string, cause?: unknown) =>
    Object.assign(new Error("원래 안내", { cause }), { name: "StudioClipImportError", code });

  it("작품 파일과 페이지를 함께 고르는 방법을 현재 언어로 안내한다", () => {
    const previous = useI18n.getState().lang;
    try {
      for (const lang of ["ko", "en"]) {
        useI18n.setState({ lang });
        const prompt = archiveInspectionErrorMessage(failure("invalid-file"), ".cmc");
        expect(prompt).toContain(".cmc");
        expect(prompt).toContain(".clip");
        expect(prompt).toContain(lang === "ko" ? "같은 폴더" : "same folder");
        expect(archiveInspectionErrorMessage(failure("decode", detail), ".clip")).toContain(".clip");
      }
    } finally {
      useI18n.setState({ lang: previous });
    }
  });

  it("선택한 형식과 실패 원인이 일치할 때만 안내를 바꾼다", () => {
    const unrelated = new Error("CSFCHUNK 컨테이너가 아니다");
    expect(archiveInspectionErrorMessage(unrelated, ".clip")).toBe(unrelated.message);
    expect(archiveInspectionErrorMessage(failure("decode", detail))).toBe("원래 안내");
    expect(archiveInspectionErrorMessage(failure("invalid-file"), ".clip")).toBe("원래 안내");
    for (const error of [
      failure("cancelled", detail),
      failure("limit", detail),
      failure("decode"),
      failure("decode", { ...detail, name: "OtherError" }),
      failure("decode", { ...detail, code: "aborted" }),
      failure("decode", { ...detail, code: "reader-failed" }),
    ]) {
      expect(archiveInspectionErrorMessage(error, ".cmc")).toBe(error.message);
    }
  });
});
