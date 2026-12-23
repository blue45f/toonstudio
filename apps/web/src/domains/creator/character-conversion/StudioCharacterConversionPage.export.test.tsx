// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import {
  buildCharacterConversionManifestCsv,
  escapeCharacterConversionCsvCell,
  parseConversionKindParam,
  parseConversionQualityParam,
  parseShapeEngineParam,
} from "./character-conversion-csv";
import { DEFAULT_CONVERSION_SETTINGS } from "./conversion-contract";
import { StudioCharacterConversionPage } from "./StudioCharacterConversionPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

vi.mock("@/shared/components/section-art", () => ({
  SectionArt: () => <div data-testid="section-art-stub" />,
}));

vi.mock("../scene-3d/viewport-ui/Studio3dIllustration", () => ({
  Studio3dIllustration: () => <div data-testid="studio-3d-illustration-stub" />,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("character-conversion-csv", () => {
  it("prepends UTF-8 BOM, guards formula injection, and parses URL parameters", () => {
    expect(escapeCharacterConversionCsvCell("@IMPORTXML()")).toBe("'@IMPORTXML()");
    expect(parseConversionKindParam("image")).toBe("image");
    expect(parseConversionKindParam("invalid")).toBe("shape");
    expect(parseShapeEngineParam("trellis")).toBe("trellis");
    expect(parseConversionQualityParam("detail")).toBe("detail");

    const csv = buildCharacterConversionManifestCsv({
      kind: "image",
      engine: "triposr",
      settings: {
        ...DEFAULT_CONVERSION_SETTINGS,
        quality: "detail",
        prompt: "=위험수식 프롬프트, 테스트",
      },
      preparedViews: ["front"],
      activePass: "cel",
      ready: false,
    });

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("3D모델→2D일러스트");
    expect(csv).toContain("\"'=위험수식 프롬프트, 테스트\"");
  });
});

describe("StudioCharacterConversionPage URL sync & CSV export", () => {
  it("hydrates ?kind=image&quality=detail, updates URL on switch, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:char-conv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/character-convert?kind=image&quality=detail"]}>
        <Routes>
          <Route
            path="/studio/character-convert"
            element={
              <>
                <StudioCharacterConversionPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
    openMenu("3D를 그림으로, 변환 방향");
    expect(screen.getByRole("menuitemcheckbox", { name: "3D를 그림으로" }).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("품질") as HTMLSelectElement).value).toBe("detail");

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "그림을 3D로" }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/character-convert?quality=detail");

    fireEvent.change(screen.getByLabelText("AI 종류"), { target: { value: "trellis" } });
    expect(screen.getByTestId("loc-probe").textContent).toBe(
      "/studio/character-convert?quality=detail&engine=trellis",
    );

    openMenu("더보기");
    expect(screen.getByRole("menuitem", { name: "설치 없이 입체로 만들기" }).getAttribute("href")).toBe("/studio/lift3d");
    fireEvent.click(screen.getByRole("menuitem", { name: "설정 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/character-convert?quality=detail&engine=trellis`,
      );
    });
    openMenu("더보기");
    expect(await screen.findByRole("menuitem", { name: "설정 링크 복사됨" })).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사했어요", tone: "success" });
    // 막힌 클립보드도 조용히 끝나지 않는다.
    copyTextMock.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("menuitem", { name: /링크 복사/u }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사하지 못했어요", tone: "error" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "변환 설정표 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
