// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AnchorLabPage } from "./AnchorLabPage";
import {
  buildAnchorLabPresetsCsv,
  escapeAnchorLabCsvCell,
  parseAnchorLabSearch,
} from "./anchor-lab-csv";
import { createFakeDecoder, createFakeExport, stubObjectUrls } from "./anchor-lab-test-kit";

let urls: ReturnType<typeof stubObjectUrls>;
let previousLanguage = "";

beforeEach(() => {
  previousLanguage = useI18n.getState().lang;
  useI18n.setState({ lang: "ko" });
  window.history.replaceState(null, "", "/studio/labs/anchor");
  urls = stubObjectUrls();
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/studio/labs/anchor");
  urls.restore();
  useI18n.setState({ lang: previousLanguage });
  vi.restoreAllMocks();
});

describe("AnchorLabPage CSV & Preset URL", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 적용해 앵커 가드 규격 CSV를 생성하고 URL 프리셋을 파싱한다", () => {
    expect(escapeAnchorLabCsvCell("+ANCHOR()")).toBe("'+ANCHOR()");
    expect(
      parseAnchorLabSearch("?angle=3quarter-expression-sheet&guard=costume-palette-lock"),
    ).toEqual({
      angle: "3quarter-expression-sheet",
      guard: "costume-palette-lock",
    });
    const csv = buildAnchorLabPresetsCsv({
      activeAngle: "3quarter-expression-sheet",
      activeGuard: "costume-palette-lock",
      frameCount: 4,
      shotCount: 2,
      isKo: true,
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("분류,식별자,명칭,기준유사도,선택여부");
    expect(csv).toContain("angle,3quarter-expression-sheet,반측면 6종 표정 시트,0.948,selected,4,2");
  });

  it("초기 쿼리 프리셋을 복원하고 44px 이상의 프리셋 링크 복사·CSV 버튼을 제공한다", () => {
    window.history.replaceState(
      null,
      "",
      "/studio/labs/anchor?angle=dynamic-action-turnaround&guard=prop-silhouette-pin",
    );
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const decoder = createFakeDecoder();
    const exporter = createFakeExport();

    render(<AnchorLabPage deps={{ candidates: decoder.deps, export: exporter.deps }} />);

    expect(screen.getByTestId("anchor-lab-rea-status").textContent).toContain("dynamic-action-turnaround");
    expect(screen.getByTestId("anchor-lab-rea-status").textContent).toContain("prop-silhouette-pin");

    const exportBtn = screen.getByTestId("anchor-lab-export-csv");
    const copyBtn = screen.getByTestId("anchor-lab-copy-link");
    expect(exportBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(exportBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
