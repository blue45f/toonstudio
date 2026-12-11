// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emitSession } from "@/domains/auth/public/session/auth-session-state";

import { StudioAiLoraTrainingPanel } from "./StudioAiLoraTrainingPanel";
import { saveStudioFalApiKey, type StudioLoraFetch } from "./studio-lora-fal";
import { currentStudioLoraAccountScope } from "./studio-lora-job-scope";
import { loadStudioLoraJobs, saveStudioLoraJobs, STUDIO_LORA_JOBS_STORAGE_KEY, studioLoraJobsStorageKey } from "./studio-lora-job-storage";
import { createStudioLoraJobRecord, type StudioLoraTrainingJob } from "./studio-lora-training";

const KEY = "fixture-fal-key-not-a-credential";
const NOW = "2026-12-09T00:00:00.000Z";

function completedJob(id: string, label: string, url: string): StudioLoraTrainingJob {
  return {
    ...createStudioLoraJobRecord({ id, characterLabel: label, triggerWord: id, kind: "character",
      providerRequestId: id, statusUrl: null, responseUrl: null, trainingImageCount: 6, nowIso: NOW }),
    status: "completed", loraFileUrl: url, resultVerifiedAt: NOW,
  };
}

function seedCompletedJob(): string {
  saveStudioFalApiKey(sessionStorage, KEY);
  const scope = currentStudioLoraAccountScope();
  if (!scope) throw new Error("검증용 계정 범위가 없어요.");
  expect(saveStudioLoraJobs(localStorage, [completedJob("trained", "실제 학습 기록", "https://cdn.example/trained.safetensors")], scope)).toBe(true);
  return scope;
}

function panel(fetchImpl: StudioLoraFetch, onInsertImage = vi.fn()) {
  return <MemoryRouter><StudioAiLoraTrainingPanel selectedImageSrc={null}
    onInsertImage={onInsertImage} clientDeps={{ fetchImpl }} /></MemoryRouter>;
}

function forbiddenProvider() {
  return vi.fn<StudioLoraFetch>(async () => { throw new Error("이 검증에서는 공급자를 호출하지 않아요."); });
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  emitSession({ user: { id: "actor-a", name: "검증 작가", email: null, image: null, role: "creator" }, token: null });
});
afterEach(() => { cleanup(); emitSession(null); vi.restoreAllMocks(); });

describe("실제 학습만 허용하는 작화 패널", () => {
  it("기본 화면도 키가 없으면 내장 엔진으로 가짜 학습을 시작하지 않는다", () => {
    const fetchImpl = forbiddenProvider(); const insert = vi.fn();
    render(panel(fetchImpl, insert));
    expect(screen.queryByTestId("enable-builtin-style-engine-btn")).toBeNull();
    expect(screen.queryByRole("button", { name: /학습 시작/u })).toBeNull();
    expect(screen.getByText(/fal\.ai 키가 없어 학습 기능이 꺼져 있어요/u)).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled(); expect(insert).not.toHaveBeenCalled();
    expect(loadStudioLoraJobs(localStorage)).toEqual([]);
  });

  it("키 없는 화면에서는 저장된 완료 기록이 있어도 학습과 생성을 열지 않는다", () => {
    const scope = seedCompletedJob(); const stored = localStorage.getItem(studioLoraJobsStorageKey(scope));
    saveStudioFalApiKey(sessionStorage, "");
    const fetchImpl = forbiddenProvider(); render(panel(fetchImpl));
    expect(screen.queryByTestId("enable-builtin-style-engine-btn")).toBeNull();
    expect(screen.queryByRole("button", { name: /학습 시작/u })).toBeNull();
    expect(screen.queryByRole("button", { name: /학습 모델로 생성/u })).toBeNull();
    expect(screen.getByRole("link", { name: /fal\.ai 키 등록하기/u }).getAttribute("href")).toBe("/settings/api-keys");
    expect(localStorage.getItem(studioLoraJobsStorageKey(scope))).toBe(stored);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("계정 없는 내장 미리보기 이력은 완료 모델에서 제외하고 원래 저장값은 보존한다", () => {
    expect(saveStudioLoraJobs(localStorage, [completedJob("builtin", "내장 미리보기 기록", "lora://builtin-style/sample.safetensors")], null)).toBe(true);
    const legacy = localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY);
    const scope = seedCompletedJob(); const fetchImpl = forbiddenProvider(); render(panel(fetchImpl));
    expect(screen.queryByText("내장 미리보기 기록")).toBeNull();
    expect(screen.queryByRole("option", { name: /내장 미리보기 기록/u })).toBeNull();
    expect(screen.getByText("실제 학습 기록")).toBeTruthy();
    expect(screen.getByRole("option", { name: /실제 학습 기록/u })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "이 모델로 생성" })).toHaveLength(1);
    expect(loadStudioLoraJobs(localStorage, scope)).toHaveLength(1);
    expect(loadStudioLoraJobs(localStorage, null).map((job) => job.id)).toEqual(["builtin"]);
    expect(localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBe(legacy);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("활성 화면에서 키를 해제하면 내장 모드로 대체하지 않고 학습 폼과 모델 실행을 닫는다", () => {
    const scope = seedCompletedJob(); const stored = localStorage.getItem(studioLoraJobsStorageKey(scope));
    const fetchImpl = forbiddenProvider(); const insert = vi.fn(); render(panel(fetchImpl, insert));
    expect(screen.getByRole("button", { name: /학습 시작/u })).toBeTruthy();
    act(() => { saveStudioFalApiKey(sessionStorage, ""); });
    expect(screen.queryByRole("button", { name: /학습 시작/u })).toBeNull();
    expect(screen.queryByRole("button", { name: /학습 모델로 생성/u })).toBeNull();
    expect(screen.queryByTestId("enable-builtin-style-engine-btn")).toBeNull();
    expect(screen.getByText(/fal\.ai 키가 없어 학습 기능이 꺼져 있어요/u)).toBeTruthy();
    expect(localStorage.getItem(studioLoraJobsStorageKey(scope))).toBe(stored);
    expect(fetchImpl).not.toHaveBeenCalled(); expect(insert).not.toHaveBeenCalled();
  });

  it("학습 전용 화면은 검증된 완료 모델이 있어도 별도 생성 버튼 없이 작화 실행으로 안내한다", () => {
    const scope = seedCompletedJob(); const fetchImpl = forbiddenProvider();
    expect(loadStudioLoraJobs(localStorage, scope)[0]).toMatchObject({ status: "completed", resultVerifiedAt: NOW });
    render(<MemoryRouter><StudioAiLoraTrainingPanel trainingOnly selectedImageSrc={null} clientDeps={{ fetchImpl }} /></MemoryRouter>);
    expect(screen.getByText("실제 학습 기록")).toBeTruthy();
    expect(screen.getByRole("button", { name: /학습 시작/u })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "학습 모델로 생성 (fal 과금)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "이 모델로 생성" })).toBeNull();
    expect(screen.queryByLabelText("만들 장면")).toBeNull();
    expect(screen.getByText("완료한 모델은 위 생성 모델에서 선택한 뒤 작화 실행으로 사용할 수 있어요.")).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
