// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildReferenceAssetsCsv } from "./reference-assets-csv";
import { ReferenceAssetsPage } from "./ReferenceAssetsPage";

import type { CreatorResource } from "@/shared/lib/creator-resources";

vi.mock("./ProviderStatus", () => ({ ProviderStatus: () => null }));

const request = vi.fn<typeof fetch>();
const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);
const fetchedAt = "2026-09-12T10:00:00.000Z";

function makeMetAsset(idSuffix: string, title: string): CreatorResource {
  return {
    id: `met:${idSuffix}`,
    provider: "met",
    title,
    creator: "=Unknown Master",
    description: "Public domain armor study",
    sourceUrl: `https://www.metmuseum.org/art/collection/search/${idSuffix}`,
    license: "CC0",
    licenseUrl: "",
    credit: "+Met Collection",
    fetchedAt,
    dateLabel: "1520",
    asset: {
      objectName: "Armor",
      department: "Arms and Armor",
      culture: "@German",
      period: "16th century",
      dynasty: "",
      medium: "Steel, leather",
      dimensions: "180 cm",
      classification: "Armor-Complete",
      country: "Germany",
      isHighlight: true,
      tags: ["Armor", "Knight"],
      additionalImageUrls: [],
    },
  };
}

function renderReferencePage(entry = "/research/assets?q=armor&page=1") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ReferenceAssetsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  request.mockReset().mockImplementation(async () =>
    Response.json({
      provider: "met",
      status: "ready",
      items: [makeMetAsset("101", "Maximilian Field Armor")],
      page: 1,
      hasMore: false,
      fetchedAt,
      message: "",
      total: 1,
    }),
  );
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
    locks: { request: async (_key: string, _opts: unknown, op: () => unknown) => op() },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("창작 레퍼런스 아틀라스 링크 공유 및 출처 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 Met 레퍼런스 CSV를 생성한다", () => {
    const item = makeMetAsset("202", "=Formula Helmet");
    const csv = buildReferenceAssetsCsv([item], new Set(["met:202"]));
    expect(csv.startsWith("\uFEFF자료ID,제목,제작자,부서,문화권,분류,시대연도,재료기법,대표작여부,보드저장,권리표시,원문URL,조회시각\r\n")).toBe(true);
    expect(csv).toContain("'=Formula Helmet");
    expect(csv).toContain("'=Unknown Master");
    expect(csv).toContain("'@German");
    expect(csv).toContain("대표작");
    expect(csv).toContain("저장됨");
  });

  it("검색 조건 링크 복사와 레퍼런스·비교 CSV 다운로드를 실행한다", async () => {
    const createUrl = vi.fn(() => "blob:ref-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderReferencePage("/research/assets?q=armor&page=1");
    expect(await screen.findByText("Maximilian Field Armor")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "검색 조건 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("/research/assets?q=armor");
    expect(screen.getByRole("button", { name: "검색 조건 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "레퍼런스 출처 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-reference-assets.csv");

    fireEvent.click(screen.getByRole("button", { name: "비교에 추가" }));
    fireEvent.click(await screen.findByRole("button", { name: "비교 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(anchorClick.mock.instances[1]).toHaveProperty("download", "toonstudio-reference-comparison.csv");
  });
});
