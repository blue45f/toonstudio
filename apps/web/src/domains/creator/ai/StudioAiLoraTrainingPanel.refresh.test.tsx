// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emitSession } from "@/domains/auth/public/session/auth-session-state";

import { createStudioLoraJobManager } from "./studio-lora-job-manager";
import { currentStudioLoraAccountScope, studioLoraAccountScope } from "./studio-lora-job-scope";
import { loadStudioLoraJobs, saveStudioLoraJobs, studioLoraJobsStorageKey } from "./studio-lora-job-storage";
import { FAL_LORA_TRAINING_MODEL_ID, FAL_QUEUE_BASE_URL, saveStudioFalApiKey, type StudioLoraFetch } from "./studio-lora-fal";
import * as training from "./studio-lora-training";
import { StudioAiLoraTrainingPanel } from "./StudioAiLoraTrainingPanel";

const KEY = "fixture-fal-key-not-a-credential";
const NOW = "2026-12-09T00:00:00.000Z";
const REQUEST = `${FAL_QUEUE_BASE_URL}/${FAL_LORA_TRAINING_MODEL_ID}/requests/request-one`;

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

function connect(actorId: string) {
  emitSession({ user: { id: actorId, name: "검증 작가", email: null, image: null, role: "creator" }, token: null });
}

function scope(): string {
  const value = currentStudioLoraAccountScope();
  if (!value) throw new Error("검증용 계정 범위가 없어요.");
  return value;
}

function result(): Response {
  return json({ diffusers_lora_file: { url: "https://v3.fal.media/files/completed.safetensors" } });
}

function completedProvider(): StudioLoraFetch {
  return async (url, init) => {
    if (init?.method && init.method !== "GET") throw new Error("상태 확인은 새 작업을 접수하지 않아요.");
    if (url === `${REQUEST}/status`) return json({ status: "COMPLETED" });
    if (url === REQUEST) return result();
    throw new Error(`정의하지 않은 검증 요청: ${url}`);
  };
}

function olderProvider(status: Promise<Response>) {
  return vi.fn<StudioLoraFetch>(async (url, init) => {
    if (init?.method && init.method !== "GET") throw new Error("상태 확인은 새 작업을 접수하지 않아요.");
    if (url === `${REQUEST}/status`) return status;
    if (url === REQUEST) return result();
    throw new Error(`정의하지 않은 검증 요청: ${url}`);
  });
}

function otherManager() {
  return createStudioLoraJobManager({ scope: scope(), apiKey: KEY, storage: localStorage,
    deps: { fetchImpl: completedProvider(), now: () => Date.parse(NOW) } });
}

function panel(fetchImpl: StudioLoraFetch) {
  return <MemoryRouter><StudioAiLoraTrainingPanel selectedImageSrc={null}
    onInsertImage={vi.fn()} clientDeps={{ fetchImpl, now: () => Date.parse(NOW) }} /></MemoryRouter>;
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); connect("actor-a");
  saveStudioFalApiKey(sessionStorage, KEY);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  expect(saveStudioLoraJobs(localStorage, [training.createStudioLoraJobRecord({
    id: "lora-request-one", characterLabel: "내 캐릭터", triggerWord: "MY_CHARACTER", kind: "character",
    providerRequestId: "request-one", statusUrl: null, responseUrl: null, trainingImageCount: 8, nowIso: NOW,
  })], scope())).toBe(true);
});
afterEach(() => { cleanup(); emitSession(null); vi.restoreAllMocks(); });

describe("학습 상태의 늦은 응답 보호", () => {
  it("다른 관리자가 완료한 기록을 화면에서 삭제하면 이전 완료 응답이 모델을 부활시키지 않는다", async () => {
    const older = deferred<Response>(); const refresh = vi.spyOn(training, "refreshStudioLoraJob");
    const fetchImpl = olderProvider(older.promise); const account = scope();
    render(panel(fetchImpl));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    const other = otherManager();
    try {
      await act(async () => { await other.refresh("lora-request-one"); });
      expect(loadStudioLoraJobs(localStorage, account)[0]?.status).toBe("completed");
      fireEvent.click(screen.getByRole("button", { name: "내 캐릭터 학습 기록 지우기" }));
      expect(loadStudioLoraJobs(localStorage, account)).toEqual([]);
      await act(async () => {
        older.resolve(json({ status: "COMPLETED" }));
        const first = refresh.mock.results[0];
        if (!first || first.type !== "return") throw new Error("첫 조회가 실행되지 않았어요.");
        await first.value;
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(loadStudioLoraJobs(localStorage, account)).toEqual([]);
      expect(localStorage.getItem(studioLoraJobsStorageKey(account))).toBe("[]");
      expect(screen.queryByText("내 캐릭터")).toBeNull();
      expect(screen.queryByRole("button", { name: "이 모델로 생성" })).toBeNull();
    } finally { other.dispose(); }
  });

  it("먼저 시작한 진행 응답이 늦게 와도 공유 원장의 완료 모델과 화면 배지를 유지한다", async () => {
    const older = deferred<Response>(); const refresh = vi.spyOn(training, "refreshStudioLoraJob");
    const fetchImpl = olderProvider(older.promise); const account = scope();
    render(panel(fetchImpl));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    const other = otherManager();
    try {
      await act(async () => { await other.refresh("lora-request-one"); });
      const completed = loadStudioLoraJobs(localStorage, account);
      expect(completed[0]).toMatchObject({ status: "completed", resultVerifiedAt: NOW,
        loraFileUrl: "https://v3.fal.media/files/completed.safetensors" });
      await act(async () => {
        older.resolve(json({ status: "IN_PROGRESS" }));
        const first = refresh.mock.results[0];
        if (!first || first.type !== "return") throw new Error("첫 조회가 실행되지 않았어요.");
        await first.value;
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(loadStudioLoraJobs(localStorage, account)).toEqual(completed);
      expect(screen.getByText("완료")).toBeTruthy();
      expect(screen.getByRole("button", { name: "이 모델로 생성" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "상태 새로고침" })).toBeNull();
    } finally { other.dispose(); }
  });

  it("계정 전환으로 종료된 패널의 조회 응답은 기존 원장과 새 계정 화면을 바꾸지 않는다", async () => {
    const older = deferred<Response>(); const refresh = vi.spyOn(training, "refreshStudioLoraJob");
    const fetchImpl = olderProvider(older.promise); const account = scope();
    const original = localStorage.getItem(studioLoraJobsStorageKey(account));
    render(panel(fetchImpl));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    act(() => { connect("actor-b"); });
    await act(async () => {
      older.resolve(json({ status: "COMPLETED" }));
      const first = refresh.mock.results[0];
      if (!first || first.type !== "return") throw new Error("첫 조회가 실행되지 않았어요.");
      await first.value;
    });
    expect(localStorage.getItem(studioLoraJobsStorageKey(account))).toBe(original);
    expect(loadStudioLoraJobs(localStorage, account)[0]?.status).toBe("queued");
    expect(loadStudioLoraJobs(localStorage, studioLoraAccountScope(KEY, "actor-b"))).toEqual([]);
    expect(screen.queryByText("내 캐릭터")).toBeNull();
    expect(screen.queryByRole("button", { name: "이 모델로 생성" })).toBeNull();
    expect(fetchImpl.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });
});
