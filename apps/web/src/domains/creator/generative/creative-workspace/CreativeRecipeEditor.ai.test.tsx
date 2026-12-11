// @vitest-environment jsdom
import { act, cleanup, fireEvent, render as renderView, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import type { CreativeGenerationCandidate, CreativeGenerationOutcome, CreativeGenerationRequest } from "./creative-generation";
import { CreativeRecipeEditor } from "./CreativeRecipeEditor";
import { CREATIVE_RECIPE_LIMITS, parseCreativeRecipeJson, type CreativeRecipeAsset } from "./creative-recipes";
import { creativeRecipeResults } from "./creative-recipe-results";

const state = vi.hoisted(() => ({
  generate: vi.fn(), ownerId: "owner-a" as string | null, generation: 1, sessionToken: "fixture-session-a" as string | null,
  listeners: new Set<() => void>(), settings: new Set<() => void>(),
  routes: [] as UserAiResolvedConnection[], files: [] as Blob[],
  snapshot: { revision: 1, configuration: { version: 1 as const, connections: [], assignments: { text: null, image: null, inference: null, "three-d": null } } },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => state.snapshot, getUserAiSnapshot: () => state.snapshot,
  subscribeUserAi: (listener: () => void) => { state.settings.add(listener); return () => state.settings.delete(listener); },
}));
vi.mock("@/shared/lib/store", () => ({ useApp: { subscribe: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); } } }));
vi.mock("../../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ userId: state.ownerId, authGeneration: state.generation, sessionToken: state.sessionToken }),
  studioComicAuthScopeIsCurrent: (owner: { userId: string | null; authGeneration: number; sessionToken: string | null }) => owner.userId === state.ownerId && owner.authGeneration === state.generation && owner.sessionToken === state.sessionToken,
  abortOnStudioComicAuthScopeChange: (owner: { userId: string | null; authGeneration: number; sessionToken: string | null }, controller: AbortController) => {
    const check = () => { if (owner.userId !== state.ownerId || owner.authGeneration !== state.generation || owner.sessionToken !== state.sessionToken) controller.abort(); }; state.listeners.add(check); check();
    return () => state.listeners.delete(check);
  },
}));
vi.mock("./creative-generation", () => ({
  generateCreativeCandidates: state.generate,
  creativeGenerationRoutes: () => state.routes,
  creativeImageCapabilities: (model: string) => ({ referenceLimit: model.startsWith("gpt-image-") ? 1 : 0, sizes: { square: "1024x1024" } }),
  creativeCandidateFitsBoard: (image: { width: number; height: number }) => image.width <= 4096 && image.height <= 4096 && image.width * image.height <= 4_194_304,
}));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const PROMPT = "구도를 참고해 수채화로 그려 주세요";
const route: UserAiResolvedConnection = {
  id: "connection", routeId: "image-route", label: "검증용 이미지 모델", apiKeyProfileId: "fixture-key", modelProfileId: "fixture-model",
  apiKey: "fixture-only", baseUrl: "https://images.example.test/v1", imageModel: "gpt-image-1", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
  costPolicy: "user-funded-byok", enabled: true, paidAutoUse: true,
};
const asset = (id = "source"): CreativeRecipeAsset => ({ id, dataUrl: PNG, name: id + ".png", width: 2, height: 1 });
const candidate = (overrides: Partial<CreativeGenerationCandidate> = {}): CreativeGenerationCandidate => ({
  id: "generated", ordinal: 1, dataUrl: PNG, width: 2, height: 1, name: "AI original.png", prompt: PROMPT, provider: "images.example.test", model: "observed-image-model", ...overrides,
});
type Options = { readonly onCandidate?: (candidate: CreativeGenerationCandidate) => void; readonly signal?: AbortSignal };
function render(element: ReactNode) { return renderView(<MemoryRouter>{element}</MemoryRouter>); }
async function changeIdentity(userId: string | null, sessionToken: string | null) {
  await act(async () => { state.ownerId = userId; state.sessionToken = sessionToken; state.generation += 1; for (const listener of [...state.listeners]) listener(); });
}
function addAi() {
  fireEvent.change(screen.getByRole("combobox", { name: "추가할 단계" }), { target: { value: "ai-image" } });
  fireEvent.click(screen.getByRole("button", { name: "단계 추가" }));
  fireEvent.change(screen.getByRole("textbox", { name: "AI 지시문 2" }), { target: { value: PROMPT } });
}
function runAi(count = 1) { fireEvent.click(screen.getByRole("button", { name: `AI 포함 실행 · 최대 ${count}회 요청` })); }
beforeEach(() => {
  creativeRecipeResults.clearInactive();
  state.ownerId = "owner-a"; state.generation = 1; state.sessionToken = "fixture-session-a";
  state.listeners.clear(); state.settings.clear(); state.routes = [{ ...route }]; state.files = [];
  state.snapshot = { ...state.snapshot, revision: 1 };
  state.generate.mockReset().mockImplementation(async (_request: CreativeGenerationRequest, options: Options): Promise<CreativeGenerationOutcome> => {
    const result = candidate(); options.onCandidate?.(result); return { status: "completed", candidates: [result] };
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob: Blob) { state.files.push(blob); return "blob:recipe-fixture"; }
    static revokeObjectURL() {}
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AI 그래프의 명시적 실행 화면", () => {
  it("65,536자 이내 한국어 템플릿을 UTF8 파일로 내려받고 다시 불러올 수 있다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    const nodes = [
      { id: "input", kind: "input" },
      ...Array.from({ length: 6 }, (_, index) => ({ id: "ai-" + index, kind: "ai-image", input: index ? "ai-" + (index - 1) : "input", routeId: route.routeId, prompt: "한".repeat(4_000) })),
      { id: "output", kind: "output", input: "ai-5" },
    ];
    const template = { version: 1, name: "한국어 왕복 검증", nodes };
    fireEvent.click(screen.getByText("작업 템플릿 저장·불러오기"));
    fireEvent.change(screen.getByLabelText("템플릿 JSON"), { target: { value: JSON.stringify(template) } });
    fireEvent.click(screen.getByRole("button", { name: "JSON 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "JSON 내려받기" }));
    const exported = state.files.at(-1); if (!exported) throw new Error("내보낸 템플릿 없음");
    expect(exported.size).toBeGreaterThan(CREATIVE_RECIPE_LIMITS.templateCharacters);
    expect(exported.size).toBeLessThan(CREATIVE_RECIPE_LIMITS.templateBytes);
    const text = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsText(exported); });
    expect(text.length).toBeLessThan(CREATIVE_RECIPE_LIMITS.templateCharacters);
    expect(parseCreativeRecipeJson(text)).toEqual(template);
    fireEvent.change(screen.getByLabelText("작업 이름"), { target: { value: "불러오기 전 이름" } });
    const file = new File([exported], "korean-recipe.json", { type: "application/json" });
    // jsdom File의 미구현 text만 보완하고 실제 Blob 바이트·File 크기는 그대로 검사한다.
    Object.defineProperty(file, "text", { value: async () => text });
    fireEvent.change(screen.getByLabelText("JSON 파일 불러오기"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText("작업 이름")).toHaveProperty("value", template.name));
    expect(screen.getAllByRole("textbox", { name: /AI 지시문/u })).toHaveLength(6);
    expect(state.generate).not.toHaveBeenCalled();
  });

  it("파일 바이트 상한은 읽기 전에 막고 읽은 텍스트에도 기존 문자 상한을 적용한다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    fireEvent.click(screen.getByText("작업 템플릿 저장·불러오기"));
    const readLarge = vi.fn();
    const large = new File(["x".repeat(CREATIVE_RECIPE_LIMITS.templateBytes + 1)], "large.json");
    Object.defineProperty(large, "text", { value: readLarge });
    fireEvent.change(screen.getByLabelText("JSON 파일 불러오기"), { target: { files: [large] } });
    expect(readLarge).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("작업 이름"), { target: { value: "문자 한도 검증" } });
    expect(screen.queryByRole("alert")).toBeNull();
    const valid = JSON.stringify({ version: 1, name: "적용되면 안 되는 이름", nodes: [{ id: "in", kind: "input" }, { id: "out", kind: "output", input: "in" }] });
    const text = valid + " ".repeat(CREATIVE_RECIPE_LIMITS.templateCharacters + 1 - valid.length);
    const file = new File([text], "long-text.json");
    Object.defineProperty(file, "text", { value: async () => text });
    fireEvent.change(screen.getByLabelText("JSON 파일 불러오기"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveProperty("textContent", expect.stringContaining("올바른 JSON")));
    expect(screen.getByLabelText("작업 이름")).toHaveProperty("value", "문자 한도 검증");
    expect(state.generate).not.toHaveBeenCalled();
  });

  it("AI 노드 추가·지시문 편집은 요청하지 않고 모델 설정과 정확한 요청 수를 표시한다", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<CreativeRecipeEditor assets={[asset(), asset("second")]} onSave={onSave} />);
    addAi(); expect(state.generate).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "AI 설정 열기" }).getAttribute("href")).toBe("/settings/ai");
    expect(screen.getByRole("combobox", { name: "AI 이미지 모델 2" })).toHaveProperty("value", route.routeId);
    const boxes = screen.getAllByRole("checkbox"); if (!boxes[1]) throw new Error("두 번째 선택 누락"); fireEvent.click(boxes[1]);
    expect(screen.getByText(/예상 AI 요청: 최대 2회/u)).toHaveProperty("isConnected", true);
    runAi(2); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(state.generate).toHaveBeenCalledTimes(2);
    expect(state.generate.mock.calls[0]?.[0]).toMatchObject({ routeId: route.routeId, prompt: PROMPT, count: 1, aspect: "square", references: [{ dataUrl: PNG, role: "method" }] });
    const originals = screen.getByRole("region", { name: "받은 AI 원본" });
    expect(within(originals).getAllByRole("img")).toHaveLength(2);
    const save = within(originals).getAllByRole("button", { name: "작업실에 저장" })[0]; if (!save) throw new Error("저장 버튼 누락"); fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0]?.[0]).toEqual({ dataUrl: PNG, width: 2, height: 1, name: "AI original-step-1.png", prompt: PROMPT, provider: "images.example.test", model: "observed-image-model" });
  });

  it("재실행 실패가 앞서 받은 유료 원본과 완료 출력을 삭제하지 않는다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />); addAi(); runAi(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    state.generate.mockResolvedValueOnce({ status: "failed", candidates: [], error: "provider failed" });
    runAi(); await screen.findByText("일부 단계가 실패했어요. 성공한 결과는 그대로 남아 있어요.");
    expect(within(screen.getByRole("region", { name: "받은 AI 원본" })).getAllByRole("img")).toHaveLength(1);
    expect(within(screen.getByRole("region", { name: "완료한 결과" })).getAllByRole("img")).toHaveLength(1);
    expect(state.generate).toHaveBeenCalledTimes(2);
  });

  it("참조 미지원 모델은 선택 목록에서 제외하고 해당 모델의 가져온 템플릿도 실행하지 않는다", () => {
    state.routes.push({ ...route, routeId: "unsupported", imageModel: "dall-e-3" });
    render(<CreativeRecipeEditor assets={[asset()]} />); addAi();
    expect(screen.queryByRole("option", { name: /dall-e-3/u })).toBeNull();
    fireEvent.click(screen.getByText("작업 템플릿 저장·불러오기"));
    fireEvent.change(screen.getByLabelText("템플릿 JSON"), { target: { value: JSON.stringify({ version: 1, name: "미지원 모델", nodes: [
      { id: "in", kind: "input" }, { id: "ai", kind: "ai-image", input: "in", routeId: "unsupported", prompt: PROMPT }, { id: "out", kind: "output", input: "ai" },
    ] }) } });
    fireEvent.click(screen.getByRole("button", { name: "JSON 적용" }));
    expect(screen.getByRole("button", { name: "AI 포함 실행 · 최대 1회 요청" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("alert").textContent).toContain("선택한 AI 연결을 사용할 수 없어요"); expect(state.generate).not.toHaveBeenCalled();
  });

  it("유료 원본의 저장 실패는 생성 재요청 없이 같은 원본·출처로 다시 저장할 수 있다", async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error("storage failed")).mockResolvedValueOnce(undefined);
    render(<CreativeRecipeEditor assets={[asset()]} onSave={onSave} />); addAi(); runAi(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    const originals = screen.getByRole("region", { name: "받은 AI 원본" });
    fireEvent.click(within(originals).getByRole("button", { name: "작업실에 저장" }));
    await screen.findByText("결과를 저장하지 못했어요. 결과는 아래에 남아 있으니 다시 저장하거나 내려받으세요.");
    expect(within(originals).getByRole("button", { name: "내려받기" })).toHaveProperty("disabled", false);
    fireEvent.click(within(originals).getByRole("button", { name: "작업실에 저장" })); await screen.findByText("결과를 작업실에 저장했어요.");
    expect(state.generate).toHaveBeenCalledOnce(); expect(onSave).toHaveBeenCalledTimes(2); expect(onSave.mock.calls[1]?.[0]).toEqual(onSave.mock.calls[0]?.[0]);
  });

  it("그래프 용량 밖 원본도 내려받을 수 있고 잘못된 보드 저장은 비활성화한다", async () => {
    state.generate.mockImplementationOnce(async (_request: CreativeGenerationRequest, options: Options) => {
      const result = candidate({ width: 4096, height: 2048 }); options.onCandidate?.(result); return { status: "completed", candidates: [result] };
    });
    render(<CreativeRecipeEditor assets={[asset()]} onSave={vi.fn()} />); addAi(); runAi();
    await screen.findByText("일부 단계가 실패했어요. 성공한 결과는 그대로 남아 있어요.");
    const originals = screen.getByRole("region", { name: "받은 AI 원본" });
    expect(within(originals).getByRole("button", { name: "작업실에 저장" })).toHaveProperty("disabled", true);
    const download = within(originals).getByRole("button", { name: "내려받기" }); expect(download).toHaveProperty("disabled", false); fireEvent.click(download);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    fireEvent.click(within(originals).getByRole("button", { name: "생성 정보 내려받기" }));
    const file = state.files[0]; if (!file) throw new Error("생성 정보 fixture 누락");
    const details = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsText(file); });
    expect(details).toContain("observed-image-model"); expect(details).toContain("gpt-image-1"); expect(details).not.toContain("fixture-only"); expect(details).not.toContain("fixture-session"); expect(details).not.toContain(PNG);
  });

  it("응답 수신 뒤 중단해도 유료 원본을 보존하며 설정 변경 이후 이어서 요청하지 않는다", async () => {
    const pending = Promise.withResolvers<CreativeGenerationOutcome>();
    state.generate.mockImplementationOnce((_request: CreativeGenerationRequest, options: Options) => { options.onCandidate?.(candidate()); return pending.promise; });
    render(<CreativeRecipeEditor assets={[asset()]} />); addAi(); runAi();
    await waitFor(() => expect(state.generate).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "중단" }));
    await act(async () => { state.snapshot = { ...state.snapshot, revision: 2 }; for (const listener of [...state.settings]) listener(); pending.resolve({ status: "cancelled", candidates: [candidate()] }); await pending.promise; });
    await screen.findByText("중단했어요. 이미 완료한 단계는 아래에서 저장할 수 있어요.");
    expect(screen.getByRole("region", { name: "받은 AI 원본" })).toHaveProperty("isConnected", true);
    expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull(); expect(state.generate).toHaveBeenCalledOnce();
  });

  it("다른 계정으로 바뀐 뒤 늦게 도착한 후보를 새 계정에 표시하거나 저장하지 않는다", async () => {
    const pending = Promise.withResolvers<CreativeGenerationOutcome>();
    const deferred: { options?: Options } = {};
    state.generate.mockImplementationOnce((_request: CreativeGenerationRequest, options: Options) => { deferred.options = options; return pending.promise; });
    const onSave = vi.fn(); render(<CreativeRecipeEditor assets={[asset()]} onSave={onSave} />); addAi(); runAi();
    await waitFor(() => expect(state.generate).toHaveBeenCalledOnce());
    await changeIdentity("owner-b", "fixture-session-b");
    await act(async () => { deferred.options?.onCandidate?.(candidate()); pending.resolve({ status: "completed", candidates: [candidate()] }); await pending.promise; });
    await waitFor(() => expect(screen.queryByRole("button", { name: "작업 중" })).toBeNull());
    expect(screen.queryByRole("region", { name: "받은 AI 원본" })).toBeNull(); expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull(); expect(onSave).not.toHaveBeenCalled();
    await changeIdentity("owner-a", "fixture-session-a-new");
    expect(screen.getByRole("region", { name: "받은 AI 원본" })).toHaveProperty("isConnected", true);
    expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull(); expect(state.generate).toHaveBeenCalledOnce();
  });

  it("A→B에서는 원본을 숨기고 새 토큰으로 A에 재인증하면 다운로드·정리 권한을 복원한다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />); addAi(); runAi(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    await changeIdentity("owner-b", "fixture-session-b");
    expect(screen.queryByRole("region", { name: "받은 AI 원본" })).toBeNull(); expect(screen.queryByRole("button", { name: "이 화면 결과 비우기" })).toBeNull();
    await changeIdentity("owner-a", "fixture-session-a-new");
    const originals = screen.getByRole("region", { name: "받은 AI 원본" });
    fireEvent.click(within(originals).getByRole("button", { name: "내려받기" })); expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "이 화면 결과 비우기" }));
    expect(screen.queryByRole("region", { name: "받은 AI 원본" })).toBeNull(); expect(screen.getByRole("button", { name: "AI 포함 실행 · 최대 1회 요청" })).toHaveProperty("disabled", false);
    expect(state.generate).toHaveBeenCalledOnce();
  });

  it("같은 계정의 토큰 갱신은 완료 원본 접근을 막지 않고 저장 시 새 인증 범위를 사용한다", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<CreativeRecipeEditor assets={[asset()]} onSave={onSave} />); addAi(); runAi(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    await changeIdentity("owner-a", "fixture-session-refreshed");
    const originals = screen.getByRole("region", { name: "받은 AI 원본" });
    fireEvent.click(within(originals).getByRole("button", { name: "작업실에 저장" })); await screen.findByText("결과를 작업실에 저장했어요.");
    expect(onSave).toHaveBeenCalledOnce(); expect(state.generate).toHaveBeenCalledOnce();
    fireEvent.click(within(originals).getByRole("button", { name: "내려받기" })); expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
  });

  it("실행 기록 한도에 도달한 A의 결과는 재인증 뒤 비워서 메모리와 실행 용량을 해제할 수 있다", async () => {
    render(<CreativeRecipeEditor assets={Array.from({ length: 8 }, (_, index) => asset("source-" + index))} />);
    for (const checkbox of screen.getAllByRole("checkbox").slice(1)) fireEvent.click(checkbox);
    fireEvent.click(screen.getByText("작업 템플릿 저장·불러오기"));
    fireEvent.change(screen.getByLabelText("템플릿 JSON"), { target: { value: JSON.stringify({ version: 1, name: "메모리 해제 fixture", nodes: [
      { id: "in", kind: "input" }, ...Array.from({ length: 31 }, (_, index) => ({ id: "out-" + index, kind: "output", input: "in" })),
    ] }) } });
    fireEvent.click(screen.getByRole("button", { name: "JSON 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 실행" })); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(screen.getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", true);
    await changeIdentity("owner-b", "fixture-session-b"); expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull();
    await changeIdentity("owner-a", "fixture-session-a-new"); expect(screen.getByRole("region", { name: "완료한 결과" })).toHaveProperty("isConnected", true);
    fireEvent.click(screen.getByRole("button", { name: "이 화면 결과 비우기" }));
    expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull(); expect(screen.getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", false); expect(state.generate).not.toHaveBeenCalled();
  });

  it("이전 게스트 인증 세대의 결과는 새 게스트에게 넘기지 않고 보관 메모리에서 해제한다", async () => {
    state.ownerId = null; state.sessionToken = null;
    render(<CreativeRecipeEditor assets={[asset()]} />); fireEvent.click(screen.getByRole("button", { name: "선택 이미지 실행" })); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    await changeIdentity(null, null);
    expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull(); expect(screen.queryByRole("button", { name: "이 화면 결과 비우기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 실행" })); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(within(screen.getByRole("region", { name: "완료한 결과" })).getAllByRole("img")).toHaveLength(1);
  });

  it("연결에서 빠진 AI 템플릿 노드는 실행 요청에 포함하지 않는다", async () => {
    state.routes = []; render(<CreativeRecipeEditor assets={[asset()]} />);
    fireEvent.click(screen.getByText("작업 템플릿 저장·불러오기"));
    fireEvent.change(screen.getByLabelText("템플릿 JSON"), { target: { value: JSON.stringify({ version: 1, name: "분리된 AI", nodes: [
      { id: "in", kind: "input" }, { id: "unused", kind: "ai-image", input: "in", routeId: route.routeId, prompt: PROMPT }, { id: "out", kind: "output", input: "in" },
    ] }) } });
    fireEvent.click(screen.getByRole("button", { name: "JSON 적용" }));
    expect(screen.getByText(/예상 AI 요청: 0회/u)).toHaveProperty("isConnected", true);
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 실행" })); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(state.generate).not.toHaveBeenCalled();
  });

  it("결과를 비우는 별도 사용자 동작 전까지 원본을 유지한다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />); addAi(); runAi(); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    fireEvent.click(screen.getByRole("button", { name: "이 화면 결과 비우기" }));
    expect(screen.queryByRole("region", { name: "받은 AI 원본" })).toBeNull(); expect(screen.queryByRole("region", { name: "완료한 결과" })).toBeNull();
    expect(state.generate).toHaveBeenCalledOnce();
  });
});

describe("AI 부분 그래프의 명시적 삽입", () => {
  it("선택한 AI 단계를 파일로 저장하고 다시 연결해도 실행 전에는 결제 요청을 보내지 않는다", async () => {
    render(<CreativeRecipeEditor assets={[asset()]} />); addAi();
    fireEvent.click(screen.getByText("부분 그래프 재사용"));
    fireEvent.change(screen.getByLabelText("저장할 마지막 단계"), { target: { value: "step-1" } });
    fireEvent.click(screen.getByRole("button", { name: "부분 그래프 내려받기" }));
    const blob = state.files[0]; if (!blob) throw new Error("부분 그래프 파일 없음");
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsText(blob);
    });
    expect(text).not.toContain(route.apiKey);
    expect(text).not.toContain(PNG);
    expect(text).toContain(PROMPT);
    const file = new File([blob], "subgraph.json"); Object.defineProperty(file, "text", { value: async () => text });
    fireEvent.change(screen.getByLabelText("부분 그래프 파일 열기"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText("부분 그래프 JSON")).toHaveProperty("value", text));
    expect(screen.getByText(/예상 AI 요청: 최대 1회/u)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("삽입할 위치"), { target: { value: "output" } });
    fireEvent.click(screen.getByRole("button", { name: "부분 그래프 삽입" }));
    expect(screen.getByText(/예상 AI 요청: 최대 2회/u)).toBeTruthy();
    expect(screen.getByLabelText("AI 지시문 3")).toHaveProperty("value", PROMPT);
    expect(state.generate).not.toHaveBeenCalled();
    runAi(2); await screen.findByText("모든 이미지 작업을 마쳤어요.");
    expect(state.generate).toHaveBeenCalledTimes(2);
  });
  it("없는 모델을 넣으려 하면 원래 그래프와 연결을 그대로 유지한다", () => {
    render(<CreativeRecipeEditor assets={[asset()]} />);
    fireEvent.click(screen.getByText("부분 그래프 재사용"));
    const text = JSON.stringify({ version: 1, name: "미연결", nodes: [
      { kind: "input", id: "input" }, { kind: "ai-image", id: "gen", routeId: "unknown", prompt: PROMPT, input: "input" },
      { kind: "output", id: "out", input: "gen" },
    ] });
    fireEvent.change(screen.getByLabelText("부분 그래프 JSON"), { target: { value: text } });
    fireEvent.change(screen.getByLabelText("삽입할 위치"), { target: { value: "output" } });
    fireEvent.click(screen.getByRole("button", { name: "부분 그래프 삽입" }));
    expect(screen.getByRole("alert").textContent).toContain("모델");
    expect(screen.getByLabelText("입력 연결 2")).toHaveProperty("value", "source");
    expect(screen.getByRole("button", { name: "선택 이미지 실행" })).toHaveProperty("disabled", false);
    expect(state.generate).not.toHaveBeenCalled();
  });
});
