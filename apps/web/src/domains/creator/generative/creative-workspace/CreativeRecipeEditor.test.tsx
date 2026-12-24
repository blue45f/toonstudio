// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeRecipeEditor } from "./CreativeRecipeEditor";
import { creativeRecipeResults } from "./creative-recipe-results";
import type { CreativeRecipeAsset } from "./creative-recipes";
import type { CreativeRasterOperation } from "./creative-raster";

const raster = vi.hoisted(() => ({ decode: vi.fn(), apply: vi.fn(), encode: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/shared/ai/user-ai-store", () => ({ useUserAi: () => ({ configuration: { version: 1, connections: [], assignments: {} } }) }));
vi.mock("@/shared/lib/store", () => ({ useApp: { subscribe: () => () => undefined } }));
vi.mock("../../ai/studio-comic-auth-scope", () => ({ captureStudioComicAuthScope: () => ({ userId: "fixture-owner", authGeneration: 1, sessionToken: null }), studioComicAuthScopeIsCurrent: () => true }));
vi.mock("./creative-generation", () => ({ creativeCandidateFitsBoard: (image: { width: number; height: number }) => image.width <= 4096 && image.height <= 4096 && image.width * image.height <= 4_194_304 }));
// 이 파일은 기존 로컬 UI·실제 래스터 실행 계약을 유지한다. AI/인증 통합은 전용 회귀에서 검사한다.
vi.mock("./creative-recipe-generation", async () => ({
  creativeRecipeImageRoutes: () => [], validateCreativeRecipeModels: () => undefined,
  runCreativeRecipeWithGeneration: (await vi.importActual<typeof import("./creative-recipes")>("./creative-recipes")).runCreativeRecipe,
}));
vi.mock("./creative-raster", () => ({
  decodeCreativeRaster: raster.decode, applyCreativeRasterOperation: raster.apply, encodeCreativeRaster: raster.encode,
}));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
function asset(id = "source-image"): CreativeRecipeAsset { return { id, name: id + ".png", dataUrl: PNG, width: 2, height: 1 }; }
type Raster = { width: number; height: number; data: Uint8ClampedArray };
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function addRotate() { fireEvent.click(screen.getByRole("button", { name: "단계 추가" })); }
function run() { fireEvent.click(screen.getByRole("button", { name: "선택 이미지 실행" })); }
function pasteTemplate(value: unknown) {
  fireEvent.click(screen.getByText("작업 템플릿 저장·불러오기"));
  fireEvent.change(screen.getByLabelText("템플릿 JSON"), { target: { value: JSON.stringify(value) } });
  fireEvent.click(screen.getByRole("button", { name: "JSON 적용" }));
}
beforeEach(() => {
  creativeRecipeResults.clearInactive();
  raster.decode.mockReset().mockResolvedValue({ width: 2, height: 1, data: new Uint8ClampedArray(8) });
  raster.apply.mockReset().mockImplementation((source: Raster, operation: CreativeRasterOperation) => {
    if (operation.type === "rotate") return { ...source, width: source.height, height: source.width };
    if (operation.type === "resize") return { ...source, width: operation.width, height: operation.height };
    return source;
  });
  raster.encode.mockReset().mockImplementation((source: Raster) => ({ dataUrl: PNG, width: source.width, height: source.height }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("이미지 작업 그래프 실제 화면", () => {
  it("원본이 없으면 입력 방법을 안내하고 실행을 막는다", () => {
    render(<CreativeRecipeEditor assets={[]} />);
    expect(screen.getByText("이미지를 생성하거나 불러오면 여기에서 선택할 수 있어요.")).toHaveProperty("isConnected", true);
    expect(screen.getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", true);
    expect(raster.decode).not.toHaveBeenCalled();
  });
  it("회전 노드를 원본과 출력에 연결해 실제 래스터 변환 후 결과를 저장한다", async () => {
    const original = asset(); const onSave = vi.fn().mockResolvedValue(undefined);
    render(<CreativeRecipeEditor assets={[original]} onSave={onSave} />);
    addRotate();
    expect(screen.getAllByRole("combobox").every(field => field.hasAttribute("data-select-native"))).toBe(true);
    expect(screen.getByRole("combobox", { name: "입력 연결 2" })).toHaveProperty("value", "source");
    expect(screen.getByRole("combobox", { name: "입력 연결 3" })).toHaveProperty("value", "step-1");
    run();
    await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(raster.decode).toHaveBeenCalledWith(PNG);
    expect(raster.apply).toHaveBeenCalledWith(expect.objectContaining({ width: 2, height: 1 }), { type: "rotate", direction: "clockwise" });
    const output = screen.getByRole("region", { name: "완료한 결과" });
    expect(within(output).getByText("output · 1 × 2")).toHaveProperty("isConnected", true);
    fireEvent.click(within(output).getByRole("button", { name: "작업실에 저장" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ dataUrl: PNG, name: "source-image-output.png", width: 1, height: 2 }));
    expect(original).toEqual(asset());
  });
  it("최대 8개 선택을 허용하고 아홉 번째는 비활성화한다", () => {
    render(<CreativeRecipeEditor assets={Array.from({ length: 9 }, (_, i) => asset("image-" + i))} />);
    const boxes = screen.getAllByRole("checkbox");
    for (let index = 1; index < 8; index += 1) { const box = boxes[index]; if (!box) throw new Error("선택 fixture 누락"); fireEvent.click(box); }
    expect(boxes[8]).toHaveProperty("disabled", true);
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(8);
  });
  it("입력 연결에 순환을 만들면 설명을 보여 주고 실행을 차단한다", () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    addRotate(); addRotate();
    fireEvent.change(screen.getByRole("combobox", { name: "입력 연결 2" }), { target: { value: "step-2" } });
    expect(screen.getByRole("alert")).toHaveProperty("textContent", expect.stringContaining("순환 연결"));
    expect(screen.getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", true);
    expect(raster.decode).not.toHaveBeenCalled();
  });
  it("순환·미지원 템플릿을 가져와도 기존 작업 구성을 덮어쓰지 않는다", () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    pasteTemplate({ version: 1, name: "invalid", nodes: [{ id: "input", kind: "input" },
      { id: "a", kind: "transform", input: "a", operation: { kind: "flip", axis: "horizontal" } }, { id: "out", kind: "output", input: "a" }] });
    expect(screen.getByRole("alert")).toHaveProperty("textContent", expect.stringContaining("순환 연결"));
    expect(screen.getByLabelText("작업 이름")).toHaveProperty("value", "이미지 작업");
    expect(raster.decode).not.toHaveBeenCalled();
  });
  it("JSON 템플릿을 불러오면 지정한 연결과 변환으로 실행한다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    pasteTemplate({ version: 1, name: "상하 반전", nodes: [{ id: "input", kind: "input" },
      { id: "flip", kind: "transform", input: "input", operation: { kind: "flip", axis: "vertical" } }, { id: "out", kind: "output", input: "flip" }] });
    expect(screen.getByLabelText("작업 이름")).toHaveProperty("value", "상하 반전");
    run(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(raster.apply).toHaveBeenCalledWith(expect.objectContaining({ width: 2, height: 1 }), { type: "flip", axis: "vertical" });
  });
  it("변환 중 중단은 늦게 디코딩된 이미지를 적용하지 않는다", async () => {
    const waiting = deferred<Raster>(); raster.decode.mockReturnValueOnce(waiting.promise);
    render(<CreativeRecipeEditor assets={[asset()]} />);
    addRotate(); run();
    await waitFor(() => expect(raster.decode).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "중단" }));
    await act(async () => { waiting.resolve({ width: 2, height: 1, data: new Uint8ClampedArray(8) }); await waiting.promise; });
    await screen.findByText("중단했어요. 이미 완료한 단계는 아래에서 저장할 수 있어요.");
    expect(raster.apply).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull();
  });
  it("실행 중 원본이 사라지면 취소하여 다른 선택에 결과를 붙이지 않는다", async () => {
    const waiting = deferred<Raster>(); raster.decode.mockReturnValueOnce(waiting.promise);
    const view = render(<CreativeRecipeEditor assets={[asset()]} />);
    addRotate(); run();
    await waitFor(() => expect(raster.decode).toHaveBeenCalledOnce());
    view.rerender(<CreativeRecipeEditor assets={[]} />);
    await act(async () => { waiting.resolve({ width: 2, height: 1, data: new Uint8ClampedArray(8) }); await waiting.promise; });
    await screen.findByText("중단했어요. 이미 완료한 단계는 아래에서 저장할 수 있어요.");
    expect(raster.apply).not.toHaveBeenCalled();
  });
  it("메타데이터와 실제 픽셀 크기가 다르면 실패 상태와 원본 보존을 표시한다", async () => {
    raster.decode.mockResolvedValueOnce({ width: 10, height: 10, data: new Uint8ClampedArray(400) });
    const onSave = vi.fn();
    render(<CreativeRecipeEditor assets={[asset()]} onSave={onSave} />);
    addRotate(); run();
    await screen.findByText("일부 단계가 실패했어요. 성공한 결과는 그대로 남아 있어요.");
    expect(screen.getByText("원본 이미지의 형식·크기·이름을 확인해 주세요.")).toHaveProperty("isConnected", true);
    expect(raster.apply).not.toHaveBeenCalled(); expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull();
  });
  it("저장 실패에서도 결과를 유지하여 같은 이미지를 다시 저장할 수 있다", async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error("quota")).mockResolvedValueOnce(undefined);
    render(<CreativeRecipeEditor assets={[asset()]} onSave={onSave} />);
    addRotate(); run(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    const output = screen.getByRole("region", { name: "완료한 결과" });
    fireEvent.click(within(output).getByRole("button", { name: "작업실에 저장" }));
    await screen.findByText("결과를 저장하지 못했어요. 결과는 아래에 남아 있으니 다시 저장하거나 내려받으세요.");
    expect(within(output).getByRole("img")).toHaveProperty("isConnected", true);
    fireEvent.click(within(output).getByRole("button", { name: "작업실에 저장" }));
    await screen.findByText("결과를 작업실에 저장했어요.");
    expect(onSave).toHaveBeenCalledTimes(2); expect(raster.apply).toHaveBeenCalledTimes(1);
  });
});


describe("부분 그래프 편집 화면", () => {
  const fragment = JSON.stringify({ version: 1, name: "반전", nodes: [
    { kind: "input", id: "source" },
    { kind: "transform", id: "step-1", input: "source", operation: { kind: "flip", axis: "vertical" } },
    { kind: "output", id: "output", input: "step-1" },
  ] });
  it("선택한 위치에 끼워 넣은 뒤 실행 버튼으로만 변환한다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />); addRotate();
    fireEvent.click(screen.getByText("부분 그래프 재사용"));
    fireEvent.change(screen.getByLabelText("부분 그래프 JSON"), { target: { value: fragment } });
    const insert = screen.getByRole("button", { name: "부분 그래프 삽입" });
    expect(insert).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("삽입할 위치"), { target: { value: "output" } });
    fireEvent.click(insert);
    expect(screen.getByLabelText("입력 연결 3")).toHaveProperty("value", "step-1");
    expect(screen.getByLabelText("입력 연결 4")).toHaveProperty("value", "part-1");
    expect(screen.getByLabelText("작업 이름")).toHaveProperty("value", "이미지 작업");
    expect(raster.apply).not.toHaveBeenCalled();
    // 두 번째 변환은 앞에서 회전된 1 × 2 이미지를 읽는다.
    raster.decode.mockResolvedValueOnce({ width: 2, height: 1, data: new Uint8ClampedArray(8) })
      .mockResolvedValueOnce({ width: 1, height: 2, data: new Uint8ClampedArray(8) });
    run(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(raster.apply.mock.calls.map((call) => call[1])).toEqual([{ type: "rotate", direction: "clockwise" }, { type: "flip", axis: "vertical" }]);
  });
  it("깨진 JSON과 픽셀 예산 초과는 현재 편집 중인 연결을 보존한다", () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    fireEvent.click(screen.getByText("부분 그래프 재사용"));
    fireEvent.change(screen.getByLabelText("삽입할 위치"), { target: { value: "output" } });
    fireEvent.change(screen.getByLabelText("부분 그래프 JSON"), { target: { value: "[bad" } });
    expect(screen.getByRole("alert").textContent).toContain("올바른 JSON");
    const nodes = Array.from({ length: 4 }, (_, i) => ({ kind: "transform", id: "r" + i, input: i ? "r" + (i - 1) : "input", operation: { kind: "resize", width: 2048, height: 2048 } }));
    fireEvent.change(screen.getByLabelText("부분 그래프 JSON"), { target: { value: JSON.stringify({
      version: 1, name: "초과", nodes: [{ id: "input", kind: "input" }, ...nodes, { id: "out", kind: "output", input: "r3" }],
    }) } });
    fireEvent.click(screen.getByRole("button", { name: "부분 그래프 삽입" }));
    expect(screen.getByRole("alert").textContent).toContain("보존할 이미지");
    expect(screen.getByLabelText("입력 연결 2")).toHaveProperty("value", "source");
    expect(screen.getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", false);
  });
  it("늦게 열린 파일이 붙여 넣은 JSON이나 다른 프로젝트의 초안을 바꾸지 않는다", async () => {
    const sources = [asset()];
    const editor = (projectId: string) => <CreativeRecipeEditor scope={{ ownerId: "fixture-owner", projectId }} assets={sources} />;
    const view = render(editor("p1"));
    fireEvent.click(screen.getByText("부분 그래프 재사용"));
    const read = deferred<string>();
    const file = new File(["late"], "late.json"); Object.defineProperty(file, "text", { value: () => read.promise });
    fireEvent.change(screen.getByLabelText("부분 그래프 파일 열기"), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText("부분 그래프 JSON"), { target: { value: fragment } });
    await act(async () => { read.resolve("{}"); await read.promise; });
    expect(screen.getByLabelText("부분 그래프 JSON")).toHaveProperty("value", fragment);
    view.rerender(editor("p2"));
    expect(screen.getByLabelText("부분 그래프 JSON")).toHaveProperty("value", "");
  });
});
