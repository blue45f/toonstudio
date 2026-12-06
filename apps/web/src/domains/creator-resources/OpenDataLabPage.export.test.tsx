// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildOpenDataProvidersCsv,
  matchesOpenDataAccessFilter,
  parseOpenDataAccessFilter,
} from "./open-data-providers-csv";
import { OpenDataLabPage } from "./OpenDataLabPage";

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="open-data-location">{location.pathname}{location.search}</output>;
}

function renderOpenData(entry = "/research/open-data") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <OpenDataLabPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("공개 데이터 창작실 연동 방식 필터 및 카탈로그 CSV", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 제공처 카탈로그 CSV를 생성한다", () => {
    const csv = buildOpenDataProvidersCsv([
      {
        providerId: "ambientcg",
        providerLabel: "=ambientCG",
        workflow: "@배경 재질·HDRI",
        keyless: true,
        rightsTier: "studio-cc0",
        commercialFastTrack: true,
        rightsBadge: "CC0 직접 반입 허용",
        tagline: "+PBR 텍스처 카탈로그",
        searchPath: "/research/open-data/ambientcg",
      },
    ]);

    expect(csv.startsWith("\uFEFF제공처ID,제공처명,창작활용,접근방식,권리등급,상업빠른트랙,권리배지,한줄소개,검색경로\r\n")).toBe(true);
    expect(csv).toContain("'=ambientCG");
    expect(csv).toContain("'@배경 재질·HDRI");
    expect(csv).toContain("'+PBR 텍스처 카탈로그");

    expect(parseOpenDataAccessFilter("keyed")).toBe("keyed");
    expect(parseOpenDataAccessFilter("invalid")).toBe("all");
    expect(matchesOpenDataAccessFilter(true, "keyless")).toBe(true);
    expect(matchesOpenDataAccessFilter(true, "keyed")).toBe(false);
  });

  it("access URL 쿼리로 무키·서버키 제공처를 필터링하고 필터 링크 복사 및 CSV 내보내기를 수행한다", async () => {
    const createUrl = vi.fn(() => "blob:open-data-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const { container } = renderOpenData("/research/open-data?access=keyed");
    expect(container.querySelectorAll("article.research-source")).toHaveLength(6);

    fireEvent.click(screen.getByRole("button", { name: /무키 즉시 연동/u }));
    expect(container.querySelectorAll("article.research-source")).toHaveLength(8);
    expect(screen.getByTestId("open-data-location").textContent).toContain("access=keyless");

    fireEvent.click(screen.getByRole("button", { name: "필터 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("access=keyless");
    expect(screen.getByRole("button", { name: "필터 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "제공처 권리표 CSV 내보내기" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-open-data-providers.csv");
  });
});
