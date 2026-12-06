// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESOURCE_SOURCES } from "./sources";
import {
  buildResourceSourcesCsv,
  parseCommercialStatusParam,
} from "./sources-directory-csv";
import { SourcesPage } from "./SourcesPage";

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="sources-location">{location.pathname}{location.search}</output>;
}

function renderSources(entry = "/insights/resources") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <SourcesPage />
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

describe("데이터 출처 상업 판정 URL 필터 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 데이터 출처 디렉터리 CSV를 생성한다", () => {
    const csv = buildResourceSourcesCsv([
      {
        ...RESOURCE_SOURCES[0]!,
        name: "=Test Source",
        category: "@복식·배경",
        status: "+연결 완료",
      },
    ]);

    expect(csv.startsWith("\uFEFF제공처명,분야,상태,비용구분,상업판정,연동상태,인증방식,권리판정,제품반입,약관검토일,기능경로,공식URL\r\n")).toBe(true);
    expect(csv).toContain("'=Test Source");
    expect(csv).toContain("'@복식·배경");
    expect(csv).toContain("'+연결 완료");

    expect(parseCommercialStatusParam("상업 핵심 후보")).toBe("상업 핵심 후보");
    expect(parseCommercialStatusParam("unknown")).toBe("all");
  });

  it("상업 이용 상태 버튼과 체크박스를 URL과 동기화하고 링크 복사 및 CSV 내보내기를 지원한다", async () => {
    const createUrl = vi.fn(() => "blob:sources-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderSources("/insights/resources?live=1");
    expect((screen.getByRole("checkbox", { name: "실제 검색 연결만 보기" }) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "상업 핵심 후보" }));
    expect(decodeURIComponent(screen.getByTestId("sources-location").textContent ?? "")).toContain("commercial=상업");

    fireEvent.click(screen.getByRole("button", { name: "필터 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("live=1");
    expect(screen.getByRole("button", { name: "필터 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "제공처 목록 CSV 내보내기" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-resource-sources.csv");
  });
});
