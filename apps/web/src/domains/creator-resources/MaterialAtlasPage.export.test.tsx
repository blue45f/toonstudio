// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import snapshot from "./material-atlas/catalog.json";
import { parseMaterialCatalog } from "./material-atlas/model";
import {
  buildMaterialAtlasCsv,
  parseShaderPassParam,
  parseTileScaleParam,
} from "./material-atlas-csv";
import { MaterialAtlasPage } from "./MaterialAtlasPage";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("./ResourceLayout", () => ({
  ResourceLayout: ({ title, children }: { title: string; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));

vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => undefined) };
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="atlas-location">{location.pathname}{location.search}</output>;
}

function openAtlas(search = "") {
  return render(
    <MemoryRouter initialEntries={[`/research/materials${search}`]}>
      <MaterialAtlasPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

describe("무료 배경·소품 소재 도감 URL 패스·배율 동기화 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 소재 보드 CSV를 생성한다", () => {
    const baseAsset = parseMaterialCatalog(snapshot)!.assets[0]!;
    const sampleAsset = {
      ...baseAsset,
      title: "=Red Brick Wall",
      tags: ["brick", "@alley"],
      authors: ["+Studio Author"],
    };

    const csv = buildMaterialAtlasCsv([sampleAsset], {
      selectedIds: [baseAsset.id],
      shaderPassLabel: "2단 셀 음영 툰 패스",
      tileScaleLabel: "2K 웹툰 원고 표준",
      studyTitle: "골목 배경의 세 가지 질감",
    });

    expect(csv.startsWith("\uFEFF자산ID,제공처,종류,제목,태그,제작자크레딧,보드선택,셰이더패스,타일배율,제작가이드,라이선스,원문URL\r\n")).toBe(true);
    expect(csv).toContain("'=Red Brick Wall");
    expect(csv).toContain("'+Studio Author");
    expect(csv).toContain("선택됨");

    expect(parseShaderPassParam("pbr-wet-specular")).toBe("pbr-wet-specular");
    expect(parseShaderPassParam("unknown")).toBe("cel-step-2tone");
    expect(parseTileScaleParam("4k-print-master")).toBe("4k-print-master");
    expect(parseTileScaleParam("bad")).toBe("1k-mobile-fast");
  });

  it("셰이더 패스와 타일 배율을 URL 쿼리로 복원·갱신하고 선택 소재 CSV를 다운로드한다", () => {
    const createUrl = vi.fn(() => "blob:atlas-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const firstId = snapshot.assets[0]!.id;
    openAtlas(`?items=${encodeURIComponent(firstId)}&pass=hatching-screentone-lt&scale=4k-print-master`);

    expect(screen.getByTestId("material-rea-pass-hatching-screentone-lt").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("material-rea-scale-4k-print-master").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("material-rea-pass-pbr-wet-specular"));
    expect(screen.getByTestId("atlas-location").textContent).toContain("pass=pbr-wet-specular");

    fireEvent.click(screen.getByRole("button", { name: "선택 소재 CSV 내보내기" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-material-board.csv");
  });
});
