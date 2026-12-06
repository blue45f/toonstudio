// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { saveOpenReference, type OpenReference } from "./open-creation";
import {
  buildOpenCreationBoardCsv,
  parseKitFormatParam,
  parseOpenProviderParam,
  parseOpenTabParam,
} from "./open-creation-board-csv";
import { OpenCreationPage } from "./OpenCreationPage";

const request = vi.fn<typeof fetch>();
const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

const SAMPLE_REFERENCE: OpenReference = {
  id: "artic:101",
  provider: "artic",
  title: "=Joseon Armor Suit",
  creator: "@Unknown Artisan",
  date: "19th century",
  sourceUrl: "https://www.artic.edu/artworks/101",
  imageUrl: "",
  rights: "CC0",
  credit: "+Museum Collection",
  fetchedAt: "2026-09-10T08:00:00.000Z",
};

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="open-creation-location">{location.pathname}{location.search}</output>;
}

function renderOpenCreation(entry = "/research/open-creation") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <OpenCreationPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  request.mockReset();
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("무료 창작 재료실 URL 초기화·44px 보드·CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 재료 보드 출처 CSV를 생성한다", () => {
    const csv = buildOpenCreationBoardCsv([SAMPLE_REFERENCE], ["artic:101"]);
    expect(csv.startsWith("\uFEFF순번,자료ID,제공처,제목,저작자,시대날짜,권리표시,브리프선택,크레딧,원문URL,조회시각\r\n")).toBe(true);
    expect(csv).toContain("'=Joseon Armor Suit");
    expect(csv).toContain("'@Unknown Artisan");
    expect(csv).toContain("'+Museum Collection");
    expect(csv).toContain("선택됨");

    expect(parseOpenProviderParam("cleveland")).toBe("cleveland");
    expect(parseOpenProviderParam("unknown")).toBe("artic");
    expect(parseKitFormatParam("world")).toBe("world");
    expect(parseKitFormatParam("bad")).toBe("comic");
    expect(parseOpenTabParam("board")).toBe("board");
    expect(parseOpenTabParam("bad")).toBe("results");
  });

  it("네트워크 자동 호출 없이 URL 초기 상태를 복원하고 구성 링크 복사 및 보드 CSV를 내보낸다", async () => {
    saveOpenReference(window.localStorage, SAMPLE_REFERENCE, false);
    const createUrl = vi.fn(() => "blob:open-board-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderOpenCreation("/research/open-creation?provider=cleveland&format=world&tab=board&q=갑옷");
    expect(request).not.toHaveBeenCalled();
    expect((screen.getByLabelText("무료 제공처") as HTMLSelectElement).value).toBe("cleveland");
    expect((screen.getByLabelText("찾을 소재") as HTMLInputElement).value).toBe("갑옷");
    expect(screen.getByRole("button", { name: /세계관·배경 시트/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "=Joseon Armor Suit" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "구성 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("provider=cleveland");
    expect(clipboardWrite.mock.calls[0]![0]).toContain("format=world");

    fireEvent.click(screen.getByRole("button", { name: "보드 출처 CSV 내보내기" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-material-board-sources.csv");
  });
});
