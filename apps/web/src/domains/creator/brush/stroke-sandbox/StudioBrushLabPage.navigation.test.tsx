// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import * as favoriteSlotsModule from "../studio-competitor-favorite-slots";
import { StudioBrushLabPage } from "./StudioBrushLabPage";

vi.mock("./StudioBrushIntegratedWorkbench", () => ({
  StudioBrushIntegratedWorkbench: ({ scope }: { scope: string }) => (
    <div data-testid="brush-integrated-workbench">{scope}</div>
  ),
}));
vi.mock("./StudioBrushProductCataloguePanel", () => ({
  StudioBrushProductCataloguePanel: () => <div data-testid="brush-catalogue-panel" />,
}));
vi.mock("../../drawing/StudioTextureToneLab", () => ({
  StudioTextureToneLab: () => <div data-testid="texture-tone-lab" />,
}));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

function renderBrushLab(entry = "/studio/brush-lab") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <StudioBrushLabPage />
      <RouteProbe />
    </MemoryRouter>,
  );
}

function RouteProbe() {
  const location = useLocation(), navigate = useNavigate();
  return <><output data-testid="route">{location.pathname}{location.search}{location.hash}</output><button onClick={() => navigate(-1)}>검증용 뒤로</button></>;
}

describe("StudioBrushLabPage — REA 습식 안료 & 스타일러스 커브 워크벤치", () => {
  it.each([
    ["/studio/work/episode/brush-lab", "work:episode"],
    ["/studio/remix/episode/brush-lab", "remix:episode"],
    ["/studio/assets/brushes/new?context=work&workId=episode", "work:episode"],
    ["/studio/assets/brushes/new?context=remix&sourceWorkId=episode", "remix:episode"],
  ])("범위 진입 후 선택한 레시피가 수신될 때만 편집 작업을 연다 (%s)", (entry, scope) => {
    function OpenRecipe() {
      const { pathname, search } = useLocation();
      const navigate = useNavigate();
      return <button onClick={() => navigate(`${pathname}${search}${search ? "&" : "?"}applyRecipe=1&recipe=csp-real-gpen-aa`)}>검증용 레시피 선택</button>;
    }
    render(<MemoryRouter initialEntries={[entry]}>
      <OpenRecipe /><Routes>
        <Route path="/studio/work/:workId/brush-lab" element={<StudioBrushLabPage />} />
        <Route path="/studio/remix/:sourceWorkId/brush-lab" element={<StudioBrushLabPage />} />
        <Route path="/studio/assets/brushes/new" element={<StudioBrushLabPage />} />
      </Routes>
    </MemoryRouter>);
    expect(screen.queryByTestId("brush-integrated-workbench")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검증용 레시피 선택" }));
    const editor = screen.getByTestId("brush-integrated-workbench");
    expect(editor.textContent).toBe(scope);
    expect(editor.closest("[hidden]")).toBeNull();
  });

  it("엔진 요약 배지와 기본 커널·스타일러스 곡선 상태를 표시한다", () => {
    renderBrushLab("/studio/brush-lab?brushTask=engine");
    const bar = screen.getByTestId("brush-lab-rea-wetmix-wgsl-bar");
    expect(bar.textContent).toContain("듀얼 팁 합성 · 습식 안료 확산");
    expect(bar.textContent).not.toMatch(/Procreate|Clip Studio|Krita|Rebelle/u);

    expect(screen.getByTestId("brush-lab-rea-kernel-dual-tip-multiply").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("brush-lab-rea-curve-scurve-soft-ink").getAttribute("aria-pressed")).toBe("true");

    const status = screen.getByTestId("brush-lab-rea-status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain("듀얼 팁 Multiply 합성");
    expect(status.textContent).toContain("S-커브 소프트 잉크 필압");
  });

  it("커널 모드와 스타일러스 곡선을 전환하면 aria-pressed 와 실시간 상태가 갱신된다", () => {
    renderBrushLab("/studio/brush-lab?brushTask=engine");

    fireEvent.click(screen.getByTestId("brush-lab-rea-kernel-rebelle-wet-pigment"));
    expect(screen.getByTestId("brush-lab-rea-kernel-rebelle-wet-pigment").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("brush-lab-rea-kernel-dual-tip-multiply").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("brush-lab-rea-status").textContent).toContain("모세관 습식 안료 확산");

    fireEvent.click(screen.getByTestId("brush-lab-rea-kernel-gpen-velocity-taper"));
    expect(screen.getByTestId("brush-lab-rea-kernel-gpen-velocity-taper").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("brush-lab-rea-status").textContent).toContain("G펜 속도 감응 칼끝 테이퍼");

    fireEvent.click(screen.getByTestId("brush-lab-rea-curve-linear-precision"));
    expect(screen.getByTestId("brush-lab-rea-curve-linear-precision").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("brush-lab-rea-curve-scurve-soft-ink").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("brush-lab-rea-status").textContent).toContain("선형 정밀 드로잉 응답");

    fireEvent.click(screen.getByTestId("brush-lab-rea-curve-heavy-chisel-tilt"));
    expect(screen.getByTestId("brush-lab-rea-curve-heavy-chisel-tilt").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("brush-lab-rea-status").textContent).toContain("고필압 치즐 기울기 보정");
  });

  it("작업별 URL은 기존 문맥과 hash를 유지하고 뒤로가기·포커스와 미저장 편집 인스턴스를 보존한다", () => {
    renderBrushLab("/studio/brush-lab?project=p1#brush");
    expect(screen.queryByRole("button", { name: /습식 안료/ })).toBeNull();
    const workbench = screen.getByTestId("brush-integrated-workbench");
    expect(workbench.closest("[hidden]")).not.toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "브러시 조절" }));
    expect(screen.getByTestId("route").textContent).toBe("/studio/brush-lab?project=p1&brushTask=edit#brush");
    expect(workbench.closest("[hidden]")).toBeNull();
    expect(document.activeElement?.textContent).toBe("브러시 조절");
    fireEvent.keyDown(screen.getByRole("button", { name: "브러시 조절, 브러시 작업 선택" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "입력·엔진" }));
    expect(workbench.closest("[hidden]")).not.toBeNull();
    expect(screen.getByTestId("brush-lab-rea-wetmix-wgsl-bar").closest("[hidden]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검증용 뒤로" }));
    expect(screen.getByTestId("route").textContent).toContain("brushTask=edit#brush");
    expect(screen.getByTestId("brush-integrated-workbench")).toBe(workbench);
    expect(workbench.closest("[hidden]")).toBeNull();
  });

  it("대표 6종 레시피 키보드(방향키·숫자키 1~6) 전환 및 빠른 선반 고정·순서 복원이 동작한다", async () => {
    renderBrushLab();
    const firstRecipeBtn = screen.getByTestId("brush-lab-wave37-recipe-csp-real-gpen-aa");
    expect(firstRecipeBtn.tabIndex).toBe(0);
    expect(screen.getByTestId("brush-lab-wave37-recipe-csp-dual-chalk-ink-liner").tabIndex).toBe(-1);

    fireEvent.keyDown(firstRecipeBtn, { key: "ArrowRight" });
    expect(
      screen.getByTestId("brush-lab-wave37-recipe-csp-dual-chalk-ink-liner").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.keyDown(screen.getByTestId("brush-lab-wave37-recipe-csp-dual-chalk-ink-liner"), {
      key: "3",
    });
    expect(
      screen.getByTestId("brush-lab-wave37-recipe-calligraphy-barrel-twist-nib").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByTestId("brush-lab-wave37-metrics").textContent).toContain(
      "배럴 트위스트 납작 닙",
    );

    fireEvent.click(screen.getByTestId("brush-lab-pin-favorites-btn"));
    const pinnedStatus = await screen.findByTestId(
      "brush-lab-pin-favorites-status",
      undefined,
      { timeout: 5000 },
    );
    expect(pinnedStatus.getAttribute("role")).toBe("status");
    expect(pinnedStatus.textContent).toContain("6종 고정 완료");

    const spy = vi.spyOn(favoriteSlotsModule, "pinStudioCompetitorFavoritesToProductRepository");
    fireEvent.click(screen.getByTestId("brush-lab-restore-favorites-order-btn"));
    await screen.findByTestId("brush-lab-pin-favorites-status", undefined, { timeout: 5000 });
    expect(spy).toHaveBeenCalledWith(undefined, { resetCustomizations: true });
  });

  it("저장소 영속화 실패(memory-only) 시 영구 저장 완료로 가장하지 않고 role=alert 복구 안내를 표시한다", async () => {
    vi.spyOn(
      favoriteSlotsModule,
      "pinStudioCompetitorFavoritesToProductRepository",
    ).mockResolvedValueOnce({
      status: "memory-only",
      durable: false,
      pinnedCount: 6,
      collapsedDuplicateCount: 0,
      quickShelfIds: [],
      brushes: favoriteSlotsModule.buildStudioCompetitorFavoriteSlotBrushes(),
      failureCode: "storage-error",
    });

    renderBrushLab();
    fireEvent.click(screen.getByTestId("brush-lab-pin-favorites-btn"));
    const alertNode = await screen.findByTestId(
      "brush-lab-pin-favorites-status",
      undefined,
      { timeout: 5000 },
    );
    expect(alertNode.getAttribute("role")).toBe("alert");
    expect(alertNode.textContent).toContain("영구 저장하지 못하고");
  });

  it("en 로케일에서는 정상·오류 상태 모두 한글이 전혀 포함되지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    vi.spyOn(
      favoriteSlotsModule,
      "pinStudioCompetitorFavoritesToProductRepository",
    ).mockResolvedValueOnce({
      status: "memory-only",
      durable: false,
      pinnedCount: 6,
      collapsedDuplicateCount: 0,
      quickShelfIds: [],
      brushes: favoriteSlotsModule.buildStudioCompetitorFavoriteSlotBrushes(),
      failureCode: "storage-error",
    });

    renderBrushLab("/studio/brush-lab?context=remix&sourceWorkId=src-42");
    const bar = screen.getByTestId("brush-lab-rea-wetmix-wgsl-bar");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("brush-lab-rea-status").textContent).toContain("Kernel:");

    fireEvent.click(screen.getByTestId("brush-lab-pin-favorites-btn"));
    await screen.findByTestId("brush-lab-pin-favorites-status", undefined, { timeout: 5000 });

    const wave37Panel = screen.getByTestId("brush-lab-wave37-stroke-refinement-panel");
    expect(wave37Panel.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("brush-lab-wave37-metrics").textContent).toContain("Recipe:");

    const livePad = screen.getByTestId("brush-lab-live-stroke-pad");
    expect(livePad.textContent).not.toMatch(/[가-힣]/u);

    const pageRoot = livePad.parentElement as HTMLElement;
    expect(pageRoot.textContent).not.toMatch(/[가-힣]/u);
    for (const el of pageRoot.querySelectorAll<HTMLElement>("[aria-label],[alt]")) {
      expect(el.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
      expect(el.getAttribute("alt") ?? "").not.toMatch(/[가-힣]/u);
    }
  });

  it("브러시 랩의 모든 커널·곡선·플래그십·선반 고정·라이브 패드 버튼이 44px(min-h-11) 터치 타깃을 만족한다", () => {
    renderBrushLab("/studio/brush-lab");
    const requiredMinH11TestIds = [
      "brush-lab-rea-kernel-dual-tip-multiply",
      "brush-lab-rea-kernel-rebelle-wet-pigment",
      "brush-lab-rea-kernel-gpen-velocity-taper",
      "brush-lab-rea-curve-scurve-soft-ink",
      "brush-lab-rea-curve-linear-precision",
      "brush-lab-rea-curve-heavy-chisel-tilt",
      "brush-lab-wave37-recipe-csp-real-gpen-aa",
      "brush-lab-wave37-recipe-krita-impasto-fan-bristle",
      "brush-lab-pin-favorites-btn",
      "brush-lab-restore-favorites-order-btn",
      "brush-lab-live-pad-replay-btn",
      "brush-lab-live-pad-clear-btn",
    ] as const;

    for (const testId of requiredMinH11TestIds) {
      expect(screen.getByTestId(testId).className).toContain("min-h-11");
    }
    // 붓 고르기는 44px 이상으로 고정된 공용 이름표 단추다.
    expect(screen.getByRole("button", { name: "마스터 면도날 G펜, 붓 고르기" }).className).toContain("more-menu__trigger");
  });
});
