// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreativeComparisonOutcome, CreativeComparisonRoute, CreativeGenerationCandidate, CreativeGenerationOutcome } from "./creative-generation";
import { CreativeGenerationForm } from "./CreativeGenerationForm";

const state = vi.hoisted(() => ({
  generate: vi.fn<typeof import("./creative-generation").generateCreativeCandidates>(),
  compare: vi.fn<typeof import("./creative-generation").compareCreativeCandidates>(),
  read: vi.fn<typeof import("./creative-generation").readCreativeReferenceFile>(),
  routes: [] as { routeId: string; label: string; imageModel: string }[],
  connected: true,
  english: false,
  account: "owner-a",
  subscribers: new Set<() => void>(),
}));
vi.mock("@/shared/ai/user-ai-store", () => ({ useUserAi: () => ({ configuration: {} }) }));
vi.mock("@/shared/lib/store", () => ({
  useApp: { subscribe: (listener: () => void) => { state.subscribers.add(listener); return () => state.subscribers.delete(listener); } },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string, en: string) => state.english ? en : ko }));
vi.mock("../../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ userId: state.account }),
  studioComicAuthScopeIsCurrent: (scope: { userId: string }) => scope.userId === state.account,
}));
vi.mock("./creative-generation", () => ({
  CREATIVE_PROMPT_LIMIT: 24_000,
  CREATIVE_REFERENCE_LIMIT: 6,
  CREATIVE_COMPARISON_LIMIT: 4,
  creativeCandidateFitsBoard: (image: { width: number; height: number }) => image.width <= 4096 && image.height <= 4096 && image.width * image.height <= 4_194_304,
  creativeGenerationRoutes: () => state.connected ? state.routes : [],
  creativeImageCapabilities: (model: string) => model === "dall-e-2" || model === "dall-e-3" ? {
    referenceLimit: 0, seed: false, sizes: { square: "1024x1024" },
  } : model ? {
    referenceLimit: 6, seed: false,
    sizes: { square: "1024x1024", portrait: "1024x1536", landscape: "1536x1024" },
  } : { referenceLimit: 0, seed: false, sizes: {} },
  generateCreativeCandidates: state.generate,
  compareCreativeCandidates: state.compare,
  readCreativeReferenceFile: state.read,
}));

const candidate: CreativeGenerationCandidate = {
  id: "result-1", ordinal: 1, dataUrl: "data:image/png;base64,aW1hZ2U=", name: "비가 갠 골목 · 1",
  width: 640, height: 480, prompt: "비가 갠 골목", provider: "images.example.test", model: "gpt-image-1",
};
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("not initialized"); };
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function start() {
  fireEvent.change(screen.getByLabelText("만들 이미지 설명"), { target: { value: candidate.prompt } });
  fireEvent.click(screen.getByRole("button", { name: "후보 만들기" }));
}
beforeEach(() => {
  state.connected = true; state.english = false; state.account = "owner-a";
  state.routes = [{ routeId: "image-route", label: "이미지 연결", imageModel: "gpt-image-1" }];
  state.subscribers.clear();
  state.generate.mockReset().mockImplementation(async (_request, options) => {
    options?.onCandidate?.(candidate);
    return { status: "completed", candidates: [candidate] };
  });
  state.compare.mockReset().mockImplementation(async (request, options) => {
    const candidates = request.routeIds.map((routeId, index) => ({
      ...candidate, id: `comparison-${routeId}`, ordinal: index + 1, model: `returned-${routeId}`,
      comparison: { routeId, routeLabel: state.routes.find(item => item.routeId === routeId)?.label ?? routeId, requestedModel: "gpt-image-1" },
    }));
    const routes: CreativeComparisonRoute[] = candidates.map(item => ({
      routeId: item.comparison.routeId, label: item.comparison.routeLabel, model: item.comparison.requestedModel,
      status: "completed", candidateId: item.id,
    }));
    candidates.forEach(item => options?.onCandidate?.(item)); options?.onProgress?.(routes);
    return { status: "completed", candidates, routes };
  });
  state.read.mockReset().mockResolvedValue("data:image/png;base64,cmVmZXJlbmNl");
});
afterEach(() => cleanup());

describe("이미지 생성 화면", () => {
  it("보관 상한을 넘는 생성 원본은 다운로드로 보존하고 저장 불가 이유를 표시한다", async () => {
    const large = { ...candidate, width: 4096, height: 2048 };
    state.generate.mockImplementation(async (_request, options) => {
      options?.onCandidate?.(large);
      return { status: "completed", candidates: [large] };
    });
    const save = vi.fn();
    render(<CreativeGenerationForm onSave={save} />); start();
    expect((await screen.findByRole("link", { name: "내려받기" })).getAttribute("href")).toBe(large.dataUrl);
    expect(screen.getByText(/원본은 내려받을 수 있어요/).textContent).toContain("4096px");
    const button = screen.getByRole("button", { name: "보드에 저장" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.click(button); expect(save).not.toHaveBeenCalled();
    expect(state.generate).toHaveBeenCalledTimes(1);
  });

  it("설정되지 않은 이미지 API를 사용 가능으로 표시하지 않는다", () => {
    state.connected = false;
    render(<CreativeGenerationForm />);
    expect(screen.getByText(/사용 가능한 이미지 AI 연결이 없어요/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "AI 설정 열기" }).getAttribute("href")).toBe("/settings/ai");
    expect(screen.getByRole("button", { name: "후보 만들기" })).toHaveProperty("disabled", true);
    expect(state.generate).not.toHaveBeenCalled();
  });

  it("선택된 경로·프롬프트·후보 수와 지원되는 크기를 소비 경계로 전달한다", async () => {
    render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("만들 이미지 설명"), { target: { value: candidate.prompt } });
    expect(screen.getAllByRole("combobox").every(field => field.hasAttribute("data-select-native"))).toBe(true);
    fireEvent.change(screen.getByLabelText("후보 수"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("크기"), { target: { value: "portrait" } });
    fireEvent.click(screen.getByRole("button", { name: "후보 만들기" }));
    await waitFor(() => expect(state.generate).toHaveBeenCalledTimes(1));
    expect(state.generate.mock.calls[0]?.[0]).toEqual({
      routeId: "image-route", prompt: candidate.prompt, count: 4, aspect: "portrait", references: [],
    });
    expect(state.generate.mock.calls[0]?.[0]).not.toHaveProperty("seed");
    await waitFor(() => expect(screen.getByRole("link", { name: "내려받기" })).toBeTruthy());
  });

  it("실제 후보를 내려받고 보드 저장 콜백에 원본과 분리한 자산을 전달한다", async () => {
    const save = vi.fn();
    render(<CreativeGenerationForm onSave={save} />);
    start();
    const download = await screen.findByRole("link", { name: "내려받기" });
    expect(download.getAttribute("href")).toBe(candidate.dataUrl);
    expect(screen.getByText(/640×480/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "보드에 저장" }));
    await screen.findByRole("button", { name: "다시 저장" });
    expect(save).toHaveBeenCalledWith({
      dataUrl: candidate.dataUrl, name: candidate.name, width: 640, height: 480,
      prompt: candidate.prompt, provider: candidate.provider, model: candidate.model,
    });
    expect(candidate.dataUrl).toBe("data:image/png;base64,aW1hZ2U=");
    expect(screen.getByRole("img", { name: candidate.prompt })).toBeTruthy();
  });


  it("비동기 저장이 끝나기 전에는 성공을 표시하지 않고 중복 저장을 막는다", async () => {
    const pending = deferred<void>();
    const save = vi.fn(() => pending.promise);
    render(<CreativeGenerationForm onSave={save} />);
    start();
    fireEvent.click(await screen.findByRole("button", { name: "보드에 저장" }));
    expect(screen.getByRole("button", { name: "저장 중…" })).toHaveProperty("disabled", true);
    expect(screen.queryByRole("button", { name: "다시 저장" })).toBeNull();
    expect(screen.queryByText("선택한 이미지를 보드에 저장했어요.")).toBeNull();
    await act(async () => { pending.resolve(); });
    expect(screen.getByRole("button", { name: "다시 저장" })).toHaveProperty("disabled", false);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("기존 저장이 삭제되거나 되돌려져도 원본 후보를 유료 생성 없이 다시 저장할 수 있다", async () => {
    const savedAssets: string[] = [];
    const save = vi.fn((asset: { dataUrl: string }) => { savedAssets.push(asset.dataUrl); });
    render(<CreativeGenerationForm onSave={save} />); start();
    fireEvent.click(await screen.findByRole("button", { name: "보드에 저장" }));
    const saveAgain = await screen.findByRole("button", { name: "다시 저장" });
    expect(saveAgain).toHaveProperty("disabled", false);
    savedAssets.length = 0;
    fireEvent.click(saveAgain);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(savedAssets).toEqual([candidate.dataUrl]);
    expect(state.generate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "내려받기" }).getAttribute("href")).toBe(candidate.dataUrl);
  });

  it("비동기 저장 실패 후 후보를 보존하고 명시적으로 다시 저장할 수 있다", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("storage full")).mockResolvedValueOnce(undefined);
    render(<CreativeGenerationForm onSave={save} />);
    start();
    fireEvent.click(await screen.findByRole("button", { name: "보드에 저장" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "storage full");
    expect(screen.getByRole("link", { name: "내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "보드에 저장" })).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "보드에 저장" }));
    await screen.findByRole("button", { name: "다시 저장" });
    expect(save).toHaveBeenCalledTimes(2);
    expect(state.generate).toHaveBeenCalledTimes(1);
  });

  it("저장 중 계정이 바뀌면 늦은 성공 메시지를 새 계정에 표시하지 않는다", async () => {
    const pending = deferred<void>();
    render(<CreativeGenerationForm onSave={() => pending.promise} />);
    start();
    fireEvent.click(await screen.findByRole("button", { name: "보드에 저장" }));
    act(() => { state.account = "owner-b"; state.subscribers.forEach(listener => listener()); });
    await act(async () => { pending.resolve(); });
    expect(screen.queryByRole("button", { name: "다시 저장" })).toBeNull();
    expect(screen.queryByText("선택한 이미지를 보드에 저장했어요.")).toBeNull();
  });

  it("즐겨찾기와 후보 제거는 기존 결과를 다시 생성하지 않는다", async () => {
    render(<CreativeGenerationForm />);
    start();
    const favorite = await screen.findByRole("button", { name: "즐겨찾기" });
    fireEvent.click(favorite);
    expect(favorite.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "즐겨찾기만 보기" }));
    expect(screen.getByRole("img", { name: candidate.prompt })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "후보 제거" }));
    expect(screen.queryByRole("img", { name: candidate.prompt })).toBeNull();
    expect(state.generate).toHaveBeenCalledTimes(1);
  });

  it("부분 실패해도 후보를 보존하고 재요청 비용을 명확히 표시한다", async () => {
    state.generate.mockImplementation(async (_request, options) => {
      options?.onCandidate?.(candidate);
      return { status: "failed", candidates: [candidate], error: "provider timeout" };
    });
    render(<CreativeGenerationForm />);
    start();
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "provider timeout");
    expect(screen.getByRole("link", { name: "내려받기" })).toBeTruthy();
    expect(screen.getByText(/다시 만들기는 새 요청이며 비용/)).toBeTruthy();
    expect(state.generate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "새 후보 만들기" })).toHaveProperty("disabled", false);
  });

  it("취소가 신호에 연결되고 이미 만든 후보는 유지된다", async () => {
    const pending = deferred<CreativeGenerationOutcome>();
    state.generate.mockImplementation((_request, options) => {
      options?.onCandidate?.(candidate);
      return pending.promise;
    });
    render(<CreativeGenerationForm />);
    start();
    fireEvent.click(await screen.findByRole("button", { name: "남은 생성 취소" }));
    expect(state.generate.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => { pending.resolve({ status: "cancelled", candidates: [candidate] }); });
    expect(screen.getByRole("link", { name: "내려받기" })).toBeTruthy();
    expect(screen.getByText(/남은 생성을 중단했어요/)).toBeTruthy();
    expect(state.generate).toHaveBeenCalledTimes(1);
  });

  it("업로드 검증 후 역할을 유지하고 잘못된 참조는 전송하지 않는다", async () => {
    render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("추가할 참조 역할"), { target: { value: "method" } });
    fireEvent.change(screen.getByLabelText("이미지 추가"), { target: { files: [new File(["png"], "layout.png", { type: "image/png" })] } });
    await screen.findByRole("img", { name: "layout.png" });
    start();
    await waitFor(() => expect(state.generate).toHaveBeenCalledTimes(1));
    expect(state.generate.mock.calls[0]?.[0].references).toEqual([
      expect.objectContaining({ role: "method", label: "layout.png", dataUrl: "data:image/png;base64,cmVmZXJlbmNl" }),
    ]);
  });

  it("업로드 실패를 표시하고 이미 있는 후보는 지우지 않는다", async () => {
    render(<CreativeGenerationForm />);
    start();
    await screen.findByRole("link", { name: "내려받기" });
    state.read.mockRejectedValueOnce(new Error("invalid reference"));
    fireEvent.change(screen.getByLabelText("이미지 추가"), { target: { files: [new File(["bad"], "bad.png", { type: "image/png" })] } });
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "invalid reference");
    expect(screen.getByRole("link", { name: "내려받기" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "bad.png" })).toBeNull();
  });

  it("계정 변경 때 후보·참조·프롬프트를 비우고 늦은 응답을 무시한다", async () => {
    const pending = deferred<CreativeGenerationOutcome>();
    let deliver: ((value: CreativeGenerationCandidate) => void) | undefined;
    state.generate.mockImplementation((_request, options) => {
      deliver = options?.onCandidate;
      options?.onCandidate?.(candidate);
      return pending.promise;
    });
    render(<CreativeGenerationForm />);
    start();
    await screen.findByRole("link", { name: "내려받기" });
    act(() => { state.account = "owner-b"; state.subscribers.forEach(listener => listener()); });
    expect(state.generate.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(screen.queryByRole("link", { name: "내려받기" })).toBeNull();
    expect(screen.getByLabelText("만들 이미지 설명")).toHaveProperty("value", "");
    await act(async () => {
      deliver?.({ ...candidate, id: "late" });
      pending.resolve({ status: "completed", candidates: [candidate] });
    });
    expect(screen.queryByRole("link", { name: "내려받기" })).toBeNull();
  });

  it("계정 변경 전에 시작한 파일 읽기를 취소하고 새 계정에 참조를 넣지 않는다", async () => {
    const pending = deferred<string>();
    state.read.mockReturnValue(pending.promise);
    render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("이미지 추가"), { target: { files: [new File(["png"], "private.png", { type: "image/png" })] } });
    act(() => { state.account = "owner-b"; state.subscribers.forEach(listener => listener()); });
    expect(state.read.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => { pending.resolve("data:image/png;base64,cmVmZXJlbmNl"); });
    expect(screen.queryByRole("img", { name: "private.png" })).toBeNull();
  });

  it("화면을 닫으면 진행 중인 생성 요청을 취소한다", async () => {
    const pending = deferred<CreativeGenerationOutcome>();
    state.generate.mockReturnValue(pending.promise);
    const view = render(<CreativeGenerationForm />);
    start();
    view.unmount();
    expect(state.generate.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    pending.resolve({ status: "cancelled", candidates: [] });
    await pending.promise;
  });

  it("한국어 문구의 영어 대체 문구도 표시한다", () => {
    state.connected = false; state.english = true;
    render(<CreativeGenerationForm />);
    expect(screen.getByRole("heading", { name: "Create images" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open AI settings" })).toBeTruthy();
    expect(screen.getByLabelText("Describe your image")).toBeTruthy();
  });

  it("응답 모델 정보가 제외돼도 이유를 알리고 원본 내려받기와 보드 저장을 유지한다", async () => {
    const unavailable: CreativeGenerationCandidate = { ...candidate, model: "", modelMetadataOmitted: true };
    state.generate.mockImplementation(async (_request, options) => {
      options?.onCandidate?.(unavailable); return { status: "completed", candidates: [unavailable] };
    });
    const save = vi.fn(); render(<CreativeGenerationForm onSave={save} />); start();
    expect(await screen.findByText(/제공자가 보낸 모델 ID가 길이 한도/)).toBeTruthy();
    expect(screen.getByText("640×480 · 모델 정보 없음")).toBeTruthy();
    expect(screen.getByRole("link", { name: "내려받기" }).getAttribute("href")).toBe(candidate.dataUrl);
    fireEvent.click(screen.getByRole("button", { name: "보드에 저장" }));
    await screen.findByRole("button", { name: "다시 저장" });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ dataUrl: candidate.dataUrl, model: "", provider: candidate.provider }));
    expect(state.generate).toHaveBeenCalledTimes(1);
  });
});

function configureComparison(count = 3) {
  state.routes = Array.from({ length: count }, (_, index) => ({
    routeId: `route-${index + 1}`, label: `비교 모델 ${index + 1}`, imageModel: "gpt-image-1",
  }));
}
function selectComparison(models = [1, 2]) {
  fireEvent.change(screen.getByLabelText("만들 이미지 설명"), { target: { value: candidate.prompt } });
  fireEvent.click(screen.getByRole("radio", { name: "모델 비교" }));
  for (const model of models) fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`비교 모델 ${model}`) }));
}
function comparisonProgress(): CreativeComparisonRoute[] {
  return [
    { routeId: "route-1", label: "비교 모델 1", model: "gpt-image-1", status: "completed", candidateId: candidate.id },
    { routeId: "route-2", label: "비교 모델 2", model: "gpt-image-1", status: "running" },
    { routeId: "route-3", label: "비교 모델 3", model: "gpt-image-1", status: "pending" },
  ];
}

describe("모델을 선택해 비교하는 화면", () => {
  it("자동 선택 없이 두 개 이상을 직접 고르고 선택 순서·요청 수를 전달한다", async () => {
    configureComparison(); render(<CreativeGenerationForm />);
    selectComparison([2]);
    expect(screen.getByRole("button", { name: "모델 비교 · 1회 요청" })).toHaveProperty("disabled", true);
    expect(state.compare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /비교 모델 1/ }));
    expect(screen.getByText(/모델마다 1회, 총 2회 요청/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 2회 요청" }));
    await waitFor(() => expect(state.compare).toHaveBeenCalledTimes(1));
    expect(state.compare.mock.calls[0]?.[0]).toEqual({
      routeIds: ["route-2", "route-1"], prompt: candidate.prompt, aspect: "auto", references: [],
    });
    expect(state.generate).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("후보 수")).toBeNull();
    await waitFor(() => expect(screen.getAllByRole("link", { name: "내려받기" })).toHaveLength(2));
    const status = screen.getByRole("region", { name: "모델별 비교 상태" });
    expect(within(status).getAllByRole("listitem").map(item => item.textContent)).toEqual([
      expect.stringContaining("비교 모델 2"), expect.stringContaining("비교 모델 1"),
    ]);
    expect(within(status).getAllByText("완료")).toHaveLength(2);
  });

  it("비교 후보의 요청 모델과 실제 모델을 표시하고 기존 보드 저장 경로로 원본을 전달한다", async () => {
    configureComparison(); const save = vi.fn(); render(<CreativeGenerationForm onSave={save} />);
    selectComparison([2, 1]); fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 2회 요청" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "보드에 저장" })).toHaveLength(2));
    expect(screen.getByText("요청 모델: 비교 모델 2 · gpt-image-1")).toBeTruthy();
    expect(screen.getByText("640×480 · returned-route-2")).toBeTruthy();
    const firstSave = screen.getAllByRole("button", { name: "보드에 저장" })[0];
    if (!firstSave) throw new Error("비교 후보 저장 버튼이 없습니다.");
    fireEvent.click(firstSave);
    await screen.findByRole("button", { name: "다시 저장" });
    expect(save).toHaveBeenCalledWith({
      dataUrl: candidate.dataUrl, name: candidate.name, width: 640, height: 480,
      prompt: candidate.prompt, provider: candidate.provider, model: "returned-route-2",
    });
    expect(state.compare).toHaveBeenCalledTimes(1);
  });

  it("최대 네 개를 선택하며 해제하면 다른 모델을 다시 선택할 수 있다", () => {
    configureComparison(5); render(<CreativeGenerationForm />); selectComparison([1, 2, 3, 4]);
    const fifth = screen.getByRole("checkbox", { name: /비교 모델 5/ });
    expect(fifth).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "모델 비교 · 4회 요청" })).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("checkbox", { name: /비교 모델 2/ }));
    expect(fifth).toHaveProperty("disabled", false);
    fireEvent.click(fifth);
    expect(screen.getByRole("button", { name: "모델 비교 · 4회 요청" })).toHaveProperty("disabled", false);
    expect(state.compare).not.toHaveBeenCalled();
  });

  it("참조를 지원하지 않는 모델을 함께 선택하면 기존 참조를 남기고 비교를 차단한다", async () => {
    configureComparison(2);
    state.routes = state.routes.map((item, index) => index === 1 ? { ...item, imageModel: "dall-e-3" } : item);
    render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("이미지 추가"), { target: { files: [new File(["png"], "style.png", { type: "image/png" })] } });
    await screen.findByRole("img", { name: "style.png" }); selectComparison();
    expect(screen.getByText(/선택한 모델에 참조가 너무 많아요/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "모델 비교 · 2회 요청" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("img", { name: "style.png" })).toBeTruthy();
    expect(state.compare).not.toHaveBeenCalled();
  });

  it("공통 지원 크기가 아니면 조용히 변경하지 않고 사용자가 크기를 다시 고르게 한다", async () => {
    configureComparison(2);
    state.routes = state.routes.map((item, index) => index === 1 ? { ...item, imageModel: "dall-e-2" } : item);
    render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("크기"), { target: { value: "portrait" } }); selectComparison();
    expect(screen.getByLabelText("크기")).toHaveProperty("value", "portrait");
    expect(screen.getByText(/모델 모두가 지원하는 크기/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "모델 비교 · 2회 요청" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("크기"), { target: { value: "auto" } });
    fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 2회 요청" }));
    await waitFor(() => expect(state.compare).toHaveBeenCalledTimes(1));
    expect(state.compare.mock.calls[0]?.[0].aspect).toBe("auto");
  });

  it("모델별 실패와 미실행을 구분하고 완료한 후보를 저장할 수 있게 남긴다", async () => {
    configureComparison();
    const routes = comparisonProgress().map((item): CreativeComparisonRoute => item.routeId === "route-2"
      ? { ...item, status: "failed", error: "provider timeout" } : item.routeId === "route-3" ? { ...item, status: "not-run" } : item);
    state.compare.mockImplementation(async (_request, options) => {
      options?.onCandidate?.(candidate); options?.onProgress?.(routes);
      return { status: "failed", candidates: [candidate], routes, error: "provider timeout" };
    });
    render(<CreativeGenerationForm onSave={vi.fn()} />); selectComparison([1, 2, 3]);
    fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 3회 요청" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "provider timeout");
    const status = screen.getByRole("region", { name: "모델별 비교 상태" });
    expect(within(status).getByText("완료")).toBeTruthy(); expect(within(status).getByText("실패")).toBeTruthy();
    expect(within(status).getByText("실행하지 않음")).toBeTruthy();
    expect(screen.getByRole("button", { name: "보드에 저장" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("link", { name: "내려받기" })).toBeTruthy();
    expect(screen.getByText(/다시 만들기는 새 요청이며 비용/)).toBeTruthy();
    expect(state.compare).toHaveBeenCalledTimes(1);
  });

  it("남은 비교 취소를 공통 신호로 전달하고 늦은 후보는 받지 않는다", async () => {
    configureComparison(); const pending = deferred<CreativeComparisonOutcome>();
    let callbacks: Parameters<typeof import("./creative-generation").compareCreativeCandidates>[1];
    state.compare.mockImplementation((_request, options) => {
      callbacks = options; options?.onCandidate?.(candidate); options?.onProgress?.(comparisonProgress());
      return pending.promise;
    });
    render(<CreativeGenerationForm />); selectComparison([1, 2, 3]);
    fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 3회 요청" }));
    fireEvent.click(await screen.findByRole("button", { name: "남은 생성 취소" }));
    expect(state.compare.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    const routes = comparisonProgress().map((item): CreativeComparisonRoute => item.status === "completed" ? item
      : { ...item, status: item.status === "running" ? "cancelled" : "not-run" });
    await act(async () => {
      callbacks?.onCandidate?.({ ...candidate, id: "late" }); callbacks?.onProgress?.(routes);
      pending.resolve({ status: "cancelled", candidates: [candidate], routes });
    });
    expect(screen.getAllByRole("link", { name: "내려받기" })).toHaveLength(1);
    expect(screen.getByText("취소됨")).toBeTruthy(); expect(screen.getByText("실행하지 않음")).toBeTruthy();
    expect(screen.getByText(/남은 생성을 중단했어요/)).toBeTruthy();
  });

  it("계정 전환은 비교 선택·진행 상태·후보를 지우고 이전 콜백을 무시한다", async () => {
    configureComparison(); const pending = deferred<CreativeComparisonOutcome>();
    let callbacks: Parameters<typeof import("./creative-generation").compareCreativeCandidates>[1];
    state.compare.mockImplementation((_request, options) => {
      callbacks = options; options?.onCandidate?.(candidate); options?.onProgress?.(comparisonProgress()); return pending.promise;
    });
    render(<CreativeGenerationForm />); selectComparison([1, 2, 3]);
    fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 3회 요청" }));
    await screen.findByRole("region", { name: "모델별 비교 상태" });
    act(() => { state.account = "owner-b"; state.subscribers.forEach(listener => listener()); });
    expect(state.compare.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => {
      callbacks?.onCandidate?.(candidate); callbacks?.onProgress?.(comparisonProgress());
      pending.resolve({ status: "cancelled", candidates: [candidate], routes: comparisonProgress() });
    });
    expect(screen.queryByRole("region", { name: "모델별 비교 상태" })).toBeNull();
    expect(screen.queryByRole("link", { name: "내려받기" })).toBeNull();
    expect(screen.getByRole("button", { name: "모델 비교 · 0회 요청" })).toHaveProperty("disabled", true);
    expect(screen.getByLabelText("만들 이미지 설명")).toHaveProperty("value", "");
  });

  it("프로젝트 세션이 바뀌어 다시 마운트되면 이전 비교를 취소하고 결과를 넘기지 않는다", async () => {
    configureComparison(2); const pending = deferred<CreativeComparisonOutcome>();
    let callbacks: Parameters<typeof import("./creative-generation").compareCreativeCandidates>[1];
    state.compare.mockImplementation((_request, options) => { callbacks = options; return pending.promise; });
    const view = render(<CreativeGenerationForm key="project-a" />); selectComparison();
    fireEvent.click(screen.getByRole("button", { name: "모델 비교 · 2회 요청" }));
    view.rerender(<CreativeGenerationForm key="project-b" />);
    expect(state.compare.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => {
      callbacks?.onCandidate?.(candidate); callbacks?.onProgress?.(comparisonProgress());
      pending.resolve({ status: "cancelled", candidates: [candidate], routes: [] });
    });
    expect(screen.queryByRole("link", { name: "내려받기" })).toBeNull();
    expect(screen.queryByRole("region", { name: "모델별 비교 상태" })).toBeNull();
    expect(screen.getByRole("radio", { name: "한 모델로 생성" })).toHaveProperty("checked", true);
  });

  it("설정에서 사라진 선택을 다른 모델로 대체하지 않고 선택을 초기화할 수 있다", () => {
    configureComparison(); const view = render(<CreativeGenerationForm />); selectComparison();
    state.routes = state.routes.filter(item => item.routeId !== "route-2"); view.rerender(<CreativeGenerationForm />);
    expect(screen.getByText(/선택한 모델 구성이 바뀌었어요/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "모델 비교 · 2회 요청" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "비교 선택 지우기" }));
    expect(screen.queryByText(/선택한 모델 구성이 바뀌었어요/)).toBeNull();
    expect(screen.getByRole("button", { name: "모델 비교 · 0회 요청" })).toHaveProperty("disabled", true);
    expect(state.compare).not.toHaveBeenCalled();
  });

  it("비교할 전체 후보 수를 포함해 화면 보관 한도를 검사한다", async () => {
    configureComparison(4); let ordinal = 0;
    state.generate.mockImplementation(async (request, options) => {
      const candidates = Array.from({ length: request.count }, () => ({ ...candidate, id: `single-${++ordinal}` }));
      candidates.forEach(item => options?.onCandidate?.(item)); return { status: "completed", candidates };
    });
    render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("후보 수"), { target: { value: "3" } });
    for (let batch = 1; batch <= 3; batch += 1) {
      start(); await waitFor(() => expect(screen.getAllByRole("link", { name: "내려받기" })).toHaveLength(batch * 3));
      await waitFor(() => expect(screen.getByRole("button", { name: "후보 만들기" })).toHaveProperty("disabled", false));
    }
    selectComparison([1, 2, 3, 4]);
    expect(screen.getByRole("button", { name: "모델 비교 · 4회 요청" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("checkbox", { name: /비교 모델 4/ }));
    expect(screen.getByRole("button", { name: "모델 비교 · 3회 요청" })).toHaveProperty("disabled", false);
    expect(state.compare).not.toHaveBeenCalled();
  });

  it("비교 선택·비용·진행 상태에 영어 대체 문구를 제공한다", async () => {
    configureComparison(2); state.english = true; render(<CreativeGenerationForm />);
    fireEvent.change(screen.getByLabelText("Describe your image"), { target: { value: candidate.prompt } });
    fireEvent.click(screen.getByRole("radio", { name: "Compare models" }));
    for (const model of [1, 2]) fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`비교 모델 ${model}`) }));
    expect(screen.getByText(/Each may incur a charge/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Compare models · 2 requests" }));
    const status = await screen.findByRole("region", { name: "Comparison status by model" });
    expect(within(status).getByRole("heading", { name: "Latest model comparison" })).toBeTruthy();
    expect(within(status).getAllByText("Completed")).toHaveLength(2);
  });
});

