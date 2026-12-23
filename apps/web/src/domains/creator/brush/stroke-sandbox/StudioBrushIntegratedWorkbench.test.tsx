// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { StudioBrushIntegratedWorkbench } from "./StudioBrushIntegratedWorkbench";
import { serializeBrushStudioV6Authoring } from "./brush-studio-authoring-document";
import { createBrushStudioV6Program, type BrushStudioV6Program } from "./brush-studio-engine";

const { load, bridgeProps } = vi.hoisted(() => ({ load: vi.fn(), bridgeProps: vi.fn() }));
vi.mock("./brush-studio-saved-material-loader", () => ({ loadBrushStudioSavedMaterial: load }));
vi.mock("../../assets/MarketplaceBrushStudioBridge", () => ({
  MarketplaceBrushStudioBridge: (props: { snapshot?: unknown; visible?: boolean }) => {
    bridgeProps(props);
    return null;
  },
}));
vi.mock("./StudioBrushWorkbench", () => ({
  StudioBrushV6Workbench: ({ scope, initialProgram }: { scope: string; initialProgram?: BrushStudioV6Program }) =>
    <output data-testid="editor">{scope} · {initialProgram?.name ?? "stored-draft"}</output>,
}));
beforeEach(() => { localStorage.clear(); load.mockReset(); bridgeProps.mockReset(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const view = (scope: string) => <MemoryRouter><StudioBrushIntegratedWorkbench scope={scope} /></MemoryRouter>;

function TaskNavigation() {
  const navigate = useNavigate(), location = useLocation();
  return <><button onClick={() => navigate(`${location.pathname}${location.search}&brushTask=engine`)}>입력 작업</button><button onClick={() => navigate(-1)}>작업 뒤로</button></>;
}

describe("saved material editor routing", () => {
  it("범위 레시피 요청은 현재 바이트를 보존하고 이어 쓰기 후 같은 경로·검색 조건·앵커를 유지한다", () => {
    const key = "toonstudio.brush-program-v6:work%3Aepisode";
    const original = serializeBrushStudioV6Authoring({ ...createBrushStudioV6Program(), name: "작품 연필" });
    localStorage.setItem(key, original);
    function LocationProbe() {
      const { pathname, search, hash } = useLocation();
      return <output data-testid="recipe-location">{pathname}{search}{hash}</output>;
    }
    render(<MemoryRouter initialEntries={["/studio/work/episode/brush-lab?tab=bookmarked&applyRecipe=1&recipe=csp-real-gpen-aa#focus"]}>
      <LocationProbe /><StudioBrushIntegratedWorkbench scope="work:episode" />
    </MemoryRouter>);
    expect(localStorage.getItem(key)).toBe(original);
    expect(screen.queryByTestId("editor")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "현재 설정 이어 쓰기" }));
    expect(screen.getByTestId("recipe-location").textContent).toBe("/studio/work/episode/brush-lab?tab=bookmarked&brushTask=edit#focus");
    expect(screen.getByTestId("editor").textContent).toBe("work:episode · stored-draft");
    expect(localStorage.getItem(key)).toBe(original);
  });

  it("범위 레시피를 다시 확인할 때 최신 바이트를 보존하고 저장 실패도 복구한다", () => {
    const key = "toonstudio.brush-program-v6:remix%3Aepisode";
    const workKey = "toonstudio.brush-program-v6:work%3Aepisode";
    const original = serializeBrushStudioV6Authoring(createBrushStudioV6Program());
    const newer = serializeBrushStudioV6Authoring({ ...createBrushStudioV6Program(), name: "다른 탭 변경" });
    localStorage.setItem(key, original);
    localStorage.setItem(workKey, "다른 작업 범위");
    render(<MemoryRouter initialEntries={["/studio/remix/episode/brush-lab?applyRecipe=1&recipe=csp-real-gpen-aa"]}>
      <StudioBrushIntegratedWorkbench scope="remix:episode" />
    </MemoryRouter>);
    expect(localStorage.getItem(key)).toBe(original);
    const replace = screen.getByRole("button", { name: "선택한 레시피로 바꾸기" });
    localStorage.setItem(key, newer);
    fireEvent.click(replace);
    expect(screen.getByRole("alert").textContent).toContain("저장된 설정이 바뀌었어요");
    expect(localStorage.getItem(key)).toBe(newer);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota"); });
    fireEvent.click(replace);
    write.mockRestore();
    expect(screen.getByRole("alert").textContent).toContain("새 레시피를 저장하지 못했어요");
    expect(localStorage.getItem(key)).toBe(newer);
    fireEvent.click(replace);
    expect(screen.getByTestId("editor").textContent).toBe("remix:episode · stored-draft");
    expect(localStorage.getItem(key)).toContain("csp-real-gpen-aa");
    expect(localStorage.getItem(workKey)).toBe("다른 작업 범위");
  });

  it("작업 페이지만 오가면 선택 레시피를 다시 적용하거나 편집기를 교체하지 않는다", () => {
    render(<MemoryRouter initialEntries={["/studio/assets/brushes/new?applyRecipe=1&recipe=csp-real-gpen-aa"]}><TaskNavigation /><StudioBrushIntegratedWorkbench scope="new" /></MemoryRouter>);
    const editor = screen.getByTestId("editor");
    localStorage.setItem("toonstudio.brush-program-v6:new", "사용자가 조절한 초안");
    fireEvent.click(screen.getByRole("button", { name: "입력 작업" }));
    expect(screen.getByTestId("editor")).toBe(editor);
    expect(localStorage.getItem("toonstudio.brush-program-v6:new")).toBe("사용자가 조절한 초안");
    fireEvent.click(screen.getByRole("button", { name: "작업 뒤로" }));
    expect(screen.getByTestId("editor")).toBe(editor);
    expect(localStorage.getItem("toonstudio.brush-program-v6:new")).toBe("사용자가 조절한 초안");
  });
  it("waits for the exact saved brush instead of mounting an autosaving default", async () => {
    let finish!: (value: { program: BrushStudioV6Program; persistent: boolean }) => void;
    load.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(view("brush:saved"));
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(load).toHaveBeenCalledWith("saved");
    const program = { ...createBrushStudioV6Program(), name: "정확한 원본" };
    await act(async () => { finish({ program, persistent: true }); });
    expect(screen.getByTestId("editor").textContent).toContain("정확한 원본");
  });
  it("reports missing originals without substituting a recipe", async () => {
    load.mockRejectedValue(new Error("원본 없음"));
    render(view("brush:missing"));
    expect((await screen.findByRole("alert")).textContent).toContain("원본 없음");
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(localStorage.length).toBe(0);
  });
  it("leaves existing draft validation to the guarded editor", () => {
    localStorage.setItem("toonstudio.brush-program-v6:brush%3Aexisting", "corrupt-original");
    render(view("brush:existing"));
    expect(load).not.toHaveBeenCalled();
    expect(screen.getByTestId("editor")).toBeTruthy();
    expect(localStorage.getItem("toonstudio.brush-program-v6:brush%3Aexisting")).toBe("corrupt-original");
  });
  it("ignores a late original after navigating to a different editor", async () => {
    let finish!: (value: { program: BrushStudioV6Program; persistent: boolean }) => void;
    load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const opened = render(view("brush:first"));
    opened.rerender(view("draft"));
    await act(async () => { finish({ program: { ...createBrushStudioV6Program(), name: "오래된 원본" }, persistent: true }); });
    expect(screen.getByTestId("editor").textContent).toBe("draft · stored-draft");
  });
  it("preserves a newer draft that appeared while the library read was pending", async () => {
    let finish!: (value: { program: BrushStudioV6Program; persistent: boolean }) => void;
    load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    render(view("brush:saved"));
    localStorage.setItem("toonstudio.brush-program-v6:brush%3Asaved", "new-draft");
    await act(async () => { finish({ program: createBrushStudioV6Program(), persistent: true }); });
    expect(screen.getByTestId("editor").textContent).toBe("brush:saved · stored-draft");
    expect(localStorage.getItem("toonstudio.brush-program-v6:brush%3Asaved")).toBe("new-draft");
  });
  it("기존 외부 안료의 원본은 사용자 이주 선택 전까지 편집기에 넘기지 않는다", async () => {
    const program = { ...createBrushStudioV6Program("mixbox-pigment-spray"), name: "이전 원본" };
    load.mockResolvedValue({ program, persistent: true, migration: { sourceSavedBrush: "original-source" } });
    render(view("brush:saved"));
    const migrate = await screen.findByRole("button", { name: "자체 안료로 가져오기" });
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(screen.getByRole("button", { name: "원본 파일 내려받기" })).toBeTruthy();
    fireEvent.click(migrate);
    expect(screen.getByTestId("editor").textContent).toContain("이전 원본");
    expect(screen.getAllByRole("status").some((status) => status.textContent?.includes("자체 잠재 안료"))).toBe(true);
  });

  it("이주 확인 중 생긴 새 초안을 이전 브러시로 덮어쓰지 않는다", async () => {
    load.mockResolvedValue({ program: createBrushStudioV6Program("mixbox-pigment-spray"), persistent: true,
      migration: { sourceSavedBrush: "original-source" } });
    render(view("brush:saved"));
    const migrate = await screen.findByRole("button", { name: "자체 안료로 가져오기" });
    localStorage.setItem("toonstudio.brush-program-v6:brush%3Asaved", "newer-draft");
    fireEvent.click(migrate);
    expect(screen.getByTestId("editor").textContent).toBe("brush:saved · stored-draft");
    expect(localStorage.getItem("toonstudio.brush-program-v6:brush%3Asaved")).toBe("newer-draft");
  });

  it("카탈로그에서 현재 선택된 제품 브러시 카드를 aria-current=true로 표시하고 다시 클릭하면 변경된 초안을 해당 레시피로 다시 초기화한다", async () => {
    const { StudioBrushProductCataloguePanel } = await import("./StudioBrushProductCataloguePanel");
    const { BRUSH_QUALITY_CATALOG } = await import("./brush-studio-quality-catalog");
    const { resolveProductBrushV6RecipeId } = await import("./brush-studio-version-integration");
    const first = BRUSH_QUALITY_CATALOG.find((item) => resolveProductBrushV6RecipeId(item))!;
    const recipeId = resolveProductBrushV6RecipeId(first)!;
    render(
      <MemoryRouter initialEntries={[`/studio/assets/brushes/new?applyRecipe=1&productBrush=${first.id}&recipe=${recipeId}`]}>
        <StudioBrushProductCataloguePanel baseHref="/studio/assets/brushes/new" />
        <StudioBrushIntegratedWorkbench scope="new" />
      </MemoryRouter>,
    );
    const card = document.querySelector(`[data-studio-brush-product-target="${first.id}"]`) as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.getAttribute("aria-current")).toBe("true");
    localStorage.setItem("toonstudio.brush-program-v6:new", "modified-by-user");
    fireEvent.click(card);
    expect(localStorage.getItem("toonstudio.brush-program-v6:new")).not.toBe("modified-by-user");
    expect(localStorage.getItem("toonstudio.brush-program-v6:new")).toContain(recipeId);
  });

  it("MarketplaceBrushStudioBridge에 V6 레시피에서 변환한 18키 StudioBrushSnapshot을 전달한다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/assets/brushes/new?applyRecipe=1&recipe=csp-real-gpen-aa"]}>
        <StudioBrushIntegratedWorkbench scope="new" />
      </MemoryRouter>,
    );
    const lastVisibleCall = [...bridgeProps.mock.calls]
      .reverse()
      .find(([props]) => props?.visible === true)?.[0] as
      | { snapshot?: Record<string, unknown>; visible?: boolean }
      | undefined;

    expect(lastVisibleCall?.visible).toBe(true);
    expect(lastVisibleCall?.snapshot).toBeTruthy();
    expect(lastVisibleCall?.snapshot?.brushId).toBe("brush");
    expect(typeof lastVisibleCall?.snapshot?.strokeWidth).toBe("number");
    expect(typeof lastVisibleCall?.snapshot?.brushOpacity).toBe("number");
    expect(typeof lastVisibleCall?.snapshot?.color).toBe("string");
    expect(lastVisibleCall?.snapshot?.brushDynamics).toBeTruthy();
    expect(lastVisibleCall?.snapshot?.enginePrograms).toBeTruthy();
    expect(String(lastVisibleCall?.snapshot?.sourcePresetId ?? "")).not.toContain(":");
  });
});
