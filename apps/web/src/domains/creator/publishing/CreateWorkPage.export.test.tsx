// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { WorkDetail } from "@/platform/creator-client";

import { CreateWorkPage } from "../CreateWorkPage";
import { buildCreateWorkMetadataCsv, escapeCreateWorkCsvCell } from "./create-work-csv";

const sampleWork: WorkDetail = {
  id: "work-101",
  title: "별빛 정거장",
  description: "첫 번째 단편",
  cover: "",
  tags: ["판타지", "단편"],
  format: "cuttoon",
  titleId: null,
  status: "published",
  author: { id: "u-1", name: "은하작가", avatar: "" },
  likes: 12,
  comments: 3,
  views: 240,
  liked: false,
  bookmarks: 5,
  bookmarked: false,
  createdAt: "2026-10-01T00:00:00.000Z",
  pages: ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="],
  doc: {},
  isOwner: false,
};

vi.mock("@/platform/creator-client", () => ({
  getWork: vi.fn().mockImplementation(async () => sampleWork),
  toggleWorkLike: vi.fn(),
  toggleWorkBookmark: vi.fn(),
  deleteWork: vi.fn(),
}));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("../PublishedWorkReader", () => ({ PublishedWorkReader: () => <div data-testid="mock-work-reader" /> }));
vi.mock("./CreateWorkPageSections", () => ({
  WorkComments: () => null,
  WorkCommunityPanel: () => null,
  WorkInspector: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreateWorkPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 적용해 작품 공개 메타데이터 CSV를 생성한다", () => {
    expect(escapeCreateWorkCsvCell("@WORK()")).toBe("'@WORK()");
    const csv = buildCreateWorkMetadataCsv(sampleWork, "/works/work-101");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("작품ID,제목,작가명");
    expect(csv).toContain("work-101,별빛 정거장,은하작가,cuttoon,published,1,12,5,240");
  });

  it("44px 이상의 작품 링크 복사 및 작품 메타 CSV 버튼을 제공한다", async () => {
    const createObjectURL = vi.fn(() => "blob:work-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/works/work-101"]}>
        <Routes>
          <Route path="/works/:id" element={<CreateWorkPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // 더보기 항목의 44px 높이는 scene.css의 .more-menu__item이 정한다.
    const sceneCss = readFileSync(`${process.cwd()}/apps/web/src/shared/components/scene/scene.css`, "utf8");
    expect(/\.more-menu__item \{[^}]*min-block-size: 2\.75rem/u.test(sceneCss)).toBe(true);
    fireEvent.keyDown(await screen.findByRole("button", { name: "더보기" }), { key: "Enter" });
    const exportBtn = await screen.findByRole("menuitem", { name: "작품 메타 CSV" });
    const copyBtn = screen.getByRole("menuitem", { name: "작품 링크 복사" });
    expect(exportBtn.className).toContain("more-menu__item");
    expect(copyBtn.className).toContain("more-menu__item");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
