// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CreateGalleryPage } from "./CreateGalleryPage";
import { buildCreateGalleryViewCsv, escapeCreateGalleryCsvCell } from "./create-gallery-csv";
import { parseGalleryView } from "./publishing/gallery-query";

vi.mock("@/platform/creator-client", () => ({
  listWorks: vi.fn().mockResolvedValue([]),
  listSeries: vi.fn().mockResolvedValue([]),
  listFollowingFeed: vi.fn().mockResolvedValue([]),
  listChallenges: vi.fn().mockResolvedValue([]),
  createSeries: vi.fn(),
  challengeDday: () => null,
  updateSeries: vi.fn(),
}));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("@/shared/components/public-creative", () => ({ CreativeJourneyLinks: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreateGalleryPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 갤러리 보기 조건 CSV를 생성한다", () => {
    expect(escapeCreateGalleryCsvCell("=GAL()")).toBe("'=GAL()");
    const view = parseGalleryView(new URLSearchParams("tab=series&tag=판타지"));
    const csv = buildCreateGalleryViewCsv(view);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("항목,선택값");
    expect(csv).toContain("판타지");
  });

  it("44px 이상의 보기 링크 복사 및 조건 CSV 다운로드 버튼을 제공한다", () => {
    const createObjectURL = vi.fn(() => "blob:gal-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/showcase?tab=works"]}>
        <CreateGalleryPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("create-gallery-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
