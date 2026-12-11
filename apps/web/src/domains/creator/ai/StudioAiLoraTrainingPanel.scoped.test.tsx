// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emitSession } from "@/domains/auth/public/session/auth-session-state";

import { IllustrationTrainedModelSelector } from "../illustration/IllustrationTrainedModelSelector";
import { loadIllustrationTrainedModels } from "../illustration/illustration-trained-models";
import { TRAINED_PNG_BASE64, TRAINED_PNG_DATA_URL } from "../illustration/illustration-trained-models.test-fixtures";
import * as fal from "./studio-lora-fal";
import { studioLoraAccountScope } from "./studio-lora-job-scope";
import { loadStudioLoraJobs, saveStudioLoraJobs, STUDIO_LORA_JOBS_STORAGE_KEY, studioLoraJobsStorageKey } from "./studio-lora-job-storage";
import { createStudioLoraJobRecord, DEFAULT_STUDIO_ARTIST_STYLE_TRAIT, type StudioLoraTrainingJob } from "./studio-lora-training";
import { StudioAiLoraTrainingPanel } from "./StudioAiLoraTrainingPanel";

const KEY = "fixture-fal-key-not-a-credential";
const NEXT_KEY = "fixture-next-fal-key-not-a-credential";
const NOW = "2026-12-09T00:00:00.000Z";
const GENERATION = `${fal.FAL_QUEUE_BASE_URL}/${fal.FAL_LORA_GENERATION_MODEL_ID}`;
const REQUEST = `${GENERATION}/requests/generation-one`;
const IMAGE_URL = "https://v3.fal.media/files/generated.png";

function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve(value: T) {
    if (!complete) throw new Error("검증용 지연 응답 콜백이 없어요.");
    complete(value);
  } };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

function connect(actorId: string, apiKey = KEY) {
  emitSession({ user: { id: actorId, name: "검증 작가", email: null, image: null, role: "creator" }, token: null });
  fal.saveStudioFalApiKey(sessionStorage, apiKey);
}

function accountScope(actorId: string, apiKey = KEY): string {
  const scope = studioLoraAccountScope(apiKey, actorId);
  if (!scope) throw new Error("검증용 계정 범위가 없어요.");
  return scope;
}

function seedJob(id: string, label: string, actorId: string, apiKey = KEY, overrides: Partial<StudioLoraTrainingJob> = {}) {
  const scope = accountScope(actorId, apiKey);
  const job: StudioLoraTrainingJob = {
    ...createStudioLoraJobRecord({ id, characterLabel: label, triggerWord: "MY_CHARACTER", kind: "character",
      providerRequestId: id, statusUrl: null, responseUrl: null, trainingImageCount: 8, nowIso: NOW }),
    status: "completed", loraFileUrl: `https://v3.fal.media/files/${id}.safetensors`, resultVerifiedAt: NOW,
    provider: "fal", providerModelId: fal.FAL_LORA_TRAINING_MODEL_ID, accountScope: scope, ...overrides,
  };
  expect(saveStudioLoraJobs(localStorage, [job], scope)).toBe(true);
  return job;
}

function value(label: string | RegExp): string {
  const field = screen.getByLabelText(label);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) throw new Error("입력 요소가 아니에요.");
  return field.value;
}

function panel(fetchImpl: fal.StudioLoraFetch, insert = vi.fn()) {
  return <MemoryRouter><StudioAiLoraTrainingPanel selectedImageSrc={TRAINED_PNG_DATA_URL}
    onInsertImage={insert} clientDeps={{ fetchImpl, sleep: () => Promise.resolve() }} /></MemoryRouter>;
}

function generationProvider(status?: Promise<Response>, image?: Promise<Response>) {
  return vi.fn<fal.StudioLoraFetch>(async (url, init) => {
    if (url === GENERATION && init?.method === "POST") return json({ request_id: "generation-one" });
    if (url === `${REQUEST}/status` && (!init?.method || init.method === "GET")) return status ?? json({ status: "COMPLETED" });
    if (url === REQUEST && (!init?.method || init.method === "GET")) return json({ images: [{ url: IMAGE_URL, width: 1, height: 1 }] });
    if (url === IMAGE_URL && (!init?.method || init.method === "GET") && image) return image;
    throw new Error(`정의하지 않은 검증 요청: ${url}`);
  });
}

function changeScope(change: "account" | "key") {
  if (change === "account") connect("actor-b");
  else fal.saveStudioFalApiKey(sessionStorage, NEXT_KEY);
}

function seedScopes(change: "account" | "key") {
  seedJob("model-a", "내 캐릭터", "actor-a");
  seedJob("model-next", "다음 계정 모델", change === "account" ? "actor-b" : "actor-a", change === "account" ? KEY : NEXT_KEY);
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); connect("actor-a");
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
});
afterEach(() => { cleanup(); emitSession(null); vi.restoreAllMocks(); });

describe("학습 패널과 계정별 작화 모델 목록 연결", () => {
  it.each(["account", "key"] as const)("%s 전환 때 기존 모델·학습 데이터·프롬프트·복구 ID와 화풍 설정을 격리한다", (change) => {
    const original = seedJob("model-a", "내 캐릭터", "actor-a");
    seedJob("model-next", "다음 계정 모델", change === "account" ? "actor-b" : "actor-a", change === "account" ? KEY : NEXT_KEY);
    expect(saveStudioLoraJobs(localStorage, [{ ...original, characterLabel: "소유자 없는 이전 모델", accountScope: undefined }], null)).toBe(true);
    const stored = localStorage.getItem(studioLoraJobsStorageKey(accountScope("actor-a")));
    const fetchImpl = vi.fn<fal.StudioLoraFetch>(async () => { throw new Error("입력 전환 검증은 공급자를 호출하지 않아요."); });
    render(panel(fetchImpl));
    expect(screen.getByText("내 캐릭터")).toBeTruthy();
    expect(screen.queryByText("소유자 없는 이전 모델")).toBeNull();
    expect(screen.queryByText("다음 계정 모델")).toBeNull();
    fireEvent.change(screen.getByLabelText(/캐릭터\(또는 화풍\) 이름/u), { target: { value: "이전 원고의 이름" } });
    fireEvent.change(screen.getByLabelText(/트리거 워드/u), { target: { value: "PRIVATE_TRIGGER" } });
    fireEvent.change(screen.getByLabelText("기존 fal 학습 요청 ID"), { target: { value: "private-request-a" } });
    fireEvent.change(screen.getByLabelText("만들 장면"), { target: { value: "이전 계정의 비공개 장면" } });
    fireEvent.click(screen.getByRole("button", { name: "화풍 학습" }));
    fireEvent.change(screen.getByLabelText("선화 굵기·터치"), { target: { value: "brush" } });
    fireEvent.change(screen.getByLabelText("채색·명암 방식"), { target: { value: "hatching" } });
    fireEvent.change(screen.getByLabelText("색감 무드"), { target: { value: "noir" } });
    fireEvent.click(screen.getByLabelText(/본인 창작 그림체 데이터/u));
    fireEvent.click(screen.getByRole("button", { name: "선택한 이미지 담기" }));
    expect(screen.getByAltText("학습 이미지 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "선택한 이미지 담기" }));
    expect(screen.getByRole("alert").textContent).toContain("이미 학습 세트에 담긴 이미지");

    act(() => { changeScope(change); });
    expect(screen.queryByText("내 캐릭터")).toBeNull();
    expect(screen.getByText("다음 계정 모델")).toBeTruthy();
    expect(value(/캐릭터\(또는 화풍\) 이름/u)).toBe("");
    expect(value(/트리거 워드/u)).toBe("");
    expect(value("기존 fal 학습 요청 ID")).toBe("");
    expect(value("만들 장면")).toBe("");
    expect(value("사용할 학습 모델")).toBe("model-next");
    expect(screen.getByRole("button", { name: "캐릭터 학습" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByAltText("학습 이미지 1")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "화풍 학습" }));
    expect(value("선화 굵기·터치")).toBe(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.lineWeight);
    expect(value("채색·명암 방식")).toBe(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.shadingMode);
    expect(value("색감 무드")).toBe(DEFAULT_STUDIO_ARTIST_STYLE_TRAIT.paletteMood);
    const ownership = screen.getByLabelText(/본인 창작 그림체 데이터/u);
    if (!(ownership instanceof HTMLInputElement)) throw new Error("소유 확인 체크박스가 없어요.");
    expect(ownership.checked).toBe(false);
    fireEvent.change(screen.getByLabelText(/캐릭터\(또는 화풍\) 이름/u), { target: { value: "new artist" } });
    expect(value(/트리거 워드/u)).not.toBe("");
    expect(value(/트리거 워드/u)).not.toBe("PRIVATE_TRIGGER");
    expect(localStorage.getItem(studioLoraJobsStorageKey(accountScope("actor-a")))).toBe(stored);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("실제 형태의 완료 응답을 저장하면 같은 화면의 모델 선택 목록에 즉시 나타난다", async () => {
    const pending = deferred<Response>();
    const job = seedJob("request-one", "내 캐릭터", "actor-a", KEY, { status: "queued", resultVerifiedAt: null, loraFileUrl: null });
    const requestUrl = `${fal.FAL_QUEUE_BASE_URL}/${fal.FAL_LORA_TRAINING_MODEL_ID}/requests/${job.providerRequestId}`;
    const fetchImpl = vi.fn<fal.StudioLoraFetch>(async (url) => {
      if (url === `${requestUrl}/status`) return pending.promise;
      if (url === requestUrl) return json({ diffusers_lora_file: { url: "https://v3.fal.media/files/completed.safetensors" } });
      throw new Error(`정의하지 않은 검증 요청: ${url}`);
    });
    render(<MemoryRouter>
      <IllustrationTrainedModelSelector actorId="actor-a" value={null} onChange={vi.fn()} referenceCount={0} />
      <StudioAiLoraTrainingPanel selectedImageSrc={null} onInsertImage={vi.fn()} clientDeps={{ fetchImpl }} />
    </MemoryRouter>);
    const selector = within(screen.getByRole("group", { name: "사용할 생성 모델" }));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(selector.queryByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeNull();
    await act(async () => { pending.resolve(json({ status: "COMPLETED" })); });
    await waitFor(() => expect(selector.getByRole("option", { name: "내 캐릭터 · 캐릭터" })).toBeTruthy());
    expect(loadIllustrationTrainedModels("actor-a")[0]?.loraFileUrl).toBe("https://v3.fal.media/files/completed.safetensors");
    expect(loadIllustrationTrainedModels("actor-b")).toEqual([]);
    expect(localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });

  it.each(["account", "key"] as const)("%s 전환 뒤 도착한 이전 생성 응답은 새 화면에 노출하거나 자동 재접수하지 않는다", async (change) => {
    seedScopes(change);
    const status = deferred<Response>(); const fetchImpl = generationProvider(status.promise);
    const generate = vi.spyOn(fal, "generateStudioLoraImage"); const insert = vi.fn();
    render(panel(fetchImpl, insert));
    fireEvent.change(screen.getByLabelText("만들 장면"), { target: { value: "이전 계정의 장면" } });
    fireEvent.click(screen.getByRole("button", { name: "학습 모델로 생성 (fal 과금)" }));
    await waitFor(() => expect(fetchImpl.mock.calls.some(([url]) => url === `${REQUEST}/status`)).toBe(true));
    const signal = fetchImpl.mock.calls.find(([url]) => url === `${REQUEST}/status`)?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    act(() => { changeScope(change); });
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      status.resolve(json({ status: "COMPLETED" }));
      const first = generate.mock.results[0];
      if (!first || first.type !== "return") throw new Error("이전 생성 요청이 없어요.");
      await first.value;
    });
    expect(screen.queryByAltText("학습 모델 생성 결과")).toBeNull();
    expect(screen.queryByRole("button", { name: "캔버스에 추가" })).toBeNull();
    expect(value("만들 장면")).toBe("");
    expect(screen.getByRole("button", { name: "학습 모델로 생성 (fal 과금)" }).getAttribute("disabled")).toBeNull();
    expect(insert).not.toHaveBeenCalled();
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(loadStudioLoraJobs(localStorage, accountScope("actor-a"))[0]?.status).toBe("completed");
  });

  it.each(["account", "key"] as const)("%s 전환 중 이전 이미지 다운로드가 끝나도 새 원고에 삽입하지 않는다", async (change) => {
    seedScopes(change);
    const image = deferred<Response>(); const loaded = deferred<void>();
    const originalRead = FileReader.prototype.readAsDataURL;
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (this: FileReader, blob: Blob) {
      this.addEventListener("loadend", () => loaded.resolve(undefined), { once: true });
      originalRead.call(this, blob);
    });
    const fetchImpl = generationProvider(undefined, image.promise); const insert = vi.fn();
    render(panel(fetchImpl, insert));
    fireEvent.change(screen.getByLabelText("만들 장면"), { target: { value: "이전 계정의 장면" } });
    fireEvent.click(screen.getByRole("button", { name: "학습 모델로 생성 (fal 과금)" }));
    expect(await screen.findByAltText("학습 모델 생성 결과")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "캔버스에 추가" }));
    await waitFor(() => expect(fetchImpl.mock.calls.some(([url]) => url === IMAGE_URL)).toBe(true));
    const signal = fetchImpl.mock.calls.find(([url]) => url === IMAGE_URL)?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    act(() => { changeScope(change); });
    expect(signal?.aborted).toBe(true);
    const response = new Response(null, { headers: { "Content-Type": "image/png" } });
    const bytes = Uint8Array.from(atob(TRAINED_PNG_BASE64), (character) => character.charCodeAt(0));
    vi.spyOn(response, "blob").mockResolvedValue(new Blob([bytes], { type: "image/png" }));
    await act(async () => { image.resolve(response); await loaded.promise; });
    expect(insert).not.toHaveBeenCalled();
    expect(screen.queryByAltText("학습 모델 생성 결과")).toBeNull();
    expect(screen.queryByRole("button", { name: "캔버스에 추가" })).toBeNull();
    expect(screen.queryByText("생성 이미지를 캔버스에 추가했어요.")).toBeNull();
    expect(value("만들 장면")).toBe("");
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });
});
