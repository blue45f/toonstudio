// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringVideosPage } from "./EngineeringVideosPage";
import { buildEngineeringVideosStoryboardCsv, escapeEngineeringVideosCsvCell } from "./engineering-videos-csv";
import { openMoreItem } from "./engineering-page-test-helpers";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringVideosPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 영상 스토리보드 CSV를 생성한다", () => {
    expect(escapeEngineeringVideosCsvCell("=VIDEO()")).toBe("'=VIDEO()");
    const csv = buildEngineeringVideosStoryboardCsv(
      [
        {
          id: "scene-1",
          time: "00:00–00:15",
          title: { ko: "오프닝", en: "Opening" },
          body: { ko: "장면 설명", en: "Scene body" },
          points: ["OPFS", "WASM"],
        },
      ],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("순번,장면ID,타임코드,장면제목,장면설명,핵심요점");
  });

  it("더보기에서 스토리보드 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:videos-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/videos"]}>
        <EngineeringVideosPage />
      </MemoryRouter>,
    );

    const exportBtn = openMoreItem("CSV 받기");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
