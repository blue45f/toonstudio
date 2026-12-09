// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreativeGenerationCandidate, CreativeGenerationOutcome } from "./creative-generation";
import { CreativeGenerationForm } from "./CreativeGenerationForm";

const state = vi.hoisted(() => ({
  generate: vi.fn<typeof import("./creative-generation").generateCreativeCandidates>(),
  read: vi.fn<typeof import("./creative-generation").readCreativeReferenceFile>(),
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
  creativeCandidateFitsBoard: (image: { width: number; height: number }) => image.width <= 4096 && image.height <= 4096 && image.width * image.height <= 4_194_304,
  creativeGenerationRoutes: () => state.connected ? [{ routeId: "image-route", label: "이미지 연결", imageModel: "gpt-image-1" }] : [],
  creativeImageCapabilities: (model: string) => model ? {
    referenceLimit: 6, seed: false,
    sizes: { square: "1024x1024", portrait: "1024x1536", landscape: "1536x1024" },
  } : { referenceLimit: 0, seed: false, sizes: {} },
  generateCreativeCandidates: state.generate,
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
  state.subscribers.clear();
  state.generate.mockReset().mockImplementation(async (_request, options) => {
    options?.onCandidate?.(candidate);
    return { status: "completed", candidates: [candidate] };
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
});

