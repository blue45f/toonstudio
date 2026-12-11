// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emitSession } from "@/domains/auth/public/session/auth-session-state";
import { saveStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope } from "../ai/studio-lora-job-scope";
import { saveStudioLoraJobs, STUDIO_LORA_JOBS_STORAGE_KEY, studioLoraJobsStorageKey } from "../ai/studio-lora-job-storage";
import {
  assertRegisteredIllustrationTrainedModel, currentIllustrationTrainedModelScope, loadIllustrationTrainedModels,
  loadIllustrationTrainedSelection, loadIllustrationTrainedSelectionState, saveIllustrationTrainedSelection, subscribeIllustrationTrainedModels,
} from "./illustration-trained-models";
import {
  completedTrainingJob, connectTrainedModelAccount, registerTrainedModel, trainedMemoryStorage, TRAINED_TEST_FAL_KEY,
} from "./illustration-trained-models.test-fixtures";

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); emitSession(null);
  connectTrainedModelAccount();
});
afterEach(() => { emitSession(null); vi.unstubAllGlobals(); });

describe("계정과 fal 키별 실제 학습 모델 목록", () => {
  it("소유자 없는 공용 기록과 구형 actor 원장을 자동 승격하지 않는다", () => {
    const storage = trainedMemoryStorage();
    const legacy = { ...completedTrainingJob(), provider: undefined, accountScope: undefined, providerModelId: undefined, resultVerifiedAt: undefined };
    storage.setItem(STUDIO_LORA_JOBS_STORAGE_KEY, JSON.stringify([legacy]));
    const actorKey = "toonstudio:illustration:trained-jobs:actor-a";
    const envelope = JSON.stringify({ version: 1, actorId: "actor-a", baseModel: "flux1-dev", trainingModelId: "fal-ai/flux-lora-fast-training", jobs: [legacy] });
    storage.setItem(actorKey, envelope);
    expect(loadIllustrationTrainedModels("actor-a", storage)).toEqual([]);
    expect(loadIllustrationTrainedModels(null, storage)).toEqual([]);
    expect(storage.getItem(actorKey)).toBe(envelope);
    expect(storage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).not.toBeNull();
  });

  it("새 관리자의 검증된 원장을 읽고 키 원문을 모델이나 저장값에 넣지 않는다", () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const scope = studioLoraAccountScope(TRAINED_TEST_FAL_KEY, "actor-a");
    expect(model).toMatchObject({ actorId: "actor-a", accountScope: scope, baseModel: "flux1-dev", trainingModelId: "fal-ai/flux-lora-fast-training" });
    expect(loadIllustrationTrainedModels("actor-b", storage)).toEqual([]);
    expect(JSON.parse(storage.getItem(studioLoraJobsStorageKey(scope)) ?? "null")).toEqual([
      expect.objectContaining({ provider: "fal", accountScope: scope, resultVerifiedAt: "2026-12-09T00:00:00.000Z" }),
    ]);
    expect(storage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBeNull();
    expect(JSON.stringify([...storage.values.values()])).not.toContain(TRAINED_TEST_FAL_KEY);
    expect(JSON.stringify(model)).not.toContain(TRAINED_TEST_FAL_KEY);
  });

  it("내장·미완료·미검증·다른 trainer·안전하지 않은 가중치를 제외한다", () => {
    const storage = trainedMemoryStorage();
    const scope = currentIllustrationTrainedModelScope("actor-a");
    expect(saveStudioLoraJobs(storage, [
      completedTrainingJob({ id: "builtin", loraFileUrl: "lora://builtin-style/test.safetensors" }),
      completedTrainingJob({ id: "queued", status: "queued" }),
      completedTrainingJob({ id: "unverified", resultVerifiedAt: null }),
      completedTrainingJob({ id: "restoring", lifecycle: "unverified" }),
      completedTrainingJob({ id: "wrong-family", providerModelId: "fal-ai/flux-2-trainer" }),
      completedTrainingJob({ id: "http", loraFileUrl: "http://example.test/model.safetensors" }),
      completedTrainingJob({ id: "secret-in-url", loraFileUrl: "https://user:password@example.test/model.safetensors" }),
      completedTrainingJob({ id: "not-weights", loraFileUrl: "https://example.test/image.png" }),
      completedTrainingJob(),
    ], scope)).toBe(true);
    expect(loadIllustrationTrainedModels("actor-a", storage).map((model) => model.id)).toEqual(["lora-request-one"]);
  });

  it("현재 로그인과 다른 actor 또는 변조된 원장 scope를 신뢰하지 않는다", () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    connectTrainedModelAccount("actor-b");
    expect(currentIllustrationTrainedModelScope("actor-a")).toBeNull();
    expect(loadIllustrationTrainedModels("actor-a", storage)).toEqual([]);
    expect(() => assertRegisteredIllustrationTrainedModel(model, storage)).toThrow("다시 선택");
    connectTrainedModelAccount();
    storage.setItem(studioLoraJobsStorageKey(model.accountScope), JSON.stringify([
      completedTrainingJob({ accountScope: studioLoraAccountScope(TRAINED_TEST_FAL_KEY, "actor-b") ?? "" }),
    ]));
    expect(loadIllustrationTrainedModels("actor-a", storage)).toEqual([]);
  });

  it("사용자가 고른 모델과 강도만 복원하며 기본 모델에서 자동 유료 선택하지 않는다", () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    expect(loadIllustrationTrainedSelection("actor-a", storage)).toBeNull();
    expect(saveIllustrationTrainedSelection("actor-a", { ...model, scale: 0.65 }, storage)).toBe(true);
    expect(loadIllustrationTrainedSelection("actor-a", storage)).toMatchObject({ id: model.id, accountScope: model.accountScope, scale: 0.65 });
    expect(loadIllustrationTrainedSelection("actor-b", storage)).toBeNull();
    expect(saveIllustrationTrainedSelection("actor-b", model, storage)).toBe(false);
    expect(saveIllustrationTrainedSelection("actor-a", null, storage)).toBe(true);
    expect(loadIllustrationTrainedSelectionState("actor-a", storage)).toEqual({ model: null, requiresReselection: false });
  });

  it("삭제된 선택은 표시용으로 남기지만 실행 권한을 복원하지 않는다", () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    saveIllustrationTrainedSelection("actor-a", model, storage);
    saveStudioLoraJobs(storage, [], model.accountScope);
    expect(loadIllustrationTrainedSelection("actor-a", storage)).toEqual(model);
    expect(loadIllustrationTrainedModels("actor-a", storage)).toEqual([]);
    expect(() => assertRegisteredIllustrationTrainedModel(model, storage)).toThrow("다시 선택");
    expect(saveIllustrationTrainedSelection("actor-a", model, storage)).toBe(false);
  });

  it("같은 actor의 키 변경과 같은 모델 ID도 이전 선택의 소유 범위를 바꾸지 않는다", () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    saveIllustrationTrainedSelection("actor-a", model, storage);
    const other = registerTrainedModel(storage, "actor-a", "test-only-other-fal-key");
    expect(other.id).toBe(model.id);
    expect(other.accountScope).not.toBe(model.accountScope);
    expect(loadIllustrationTrainedSelection("actor-a", storage)).toEqual(model);
    expect(loadIllustrationTrainedModels("actor-a", storage)).toEqual([other]);
    expect(() => assertRegisteredIllustrationTrainedModel(model, storage)).toThrow("다시 선택");
    expect(() => assertRegisteredIllustrationTrainedModel(other, storage)).not.toThrow();
  });

  it("scope 없는 구형 선택이나 손상된 선택은 기본 생성 대신 재선택을 요구한다", () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const key = "toonstudio:illustration:trained-selection:actor-a";
    storage.setItem(key, JSON.stringify({ actorId: "actor-a", modelId: model.id, scale: 1 }));
    expect(loadIllustrationTrainedSelectionState("actor-a", storage)).toEqual({ model: null, requiresReselection: true });
    expect(loadIllustrationTrainedSelection("actor-a", storage)).toBeNull();
    storage.setItem(key, "{broken");
    expect(loadIllustrationTrainedSelectionState("actor-a", storage).requiresReselection).toBe(true);
    expect(saveIllustrationTrainedSelection("actor-a", null, storage)).toBe(true);
    expect(loadIllustrationTrainedSelectionState("actor-a", storage).requiresReselection).toBe(false);
  });

  it("같은 창의 새 원장 저장을 현재 계정 구독자에 반영하고 구독을 해제한다", () => {
    const storage = trainedMemoryStorage();
    const own = vi.fn();
    const other = vi.fn();
    const unsubscribe = subscribeIllustrationTrainedModels("actor-a", own);
    const unsubscribeOther = subscribeIllustrationTrainedModels("actor-b", other);
    registerTrainedModel(storage);
    expect(own).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    unsubscribe(); unsubscribeOther();
    registerTrainedModel(storage);
    expect(own).toHaveBeenCalledOnce();
  });

  it("키를 바꿨다가 되돌린 경우와 로그아웃을 각각 통지한다", () => {
    const before = currentIllustrationTrainedModelScope("actor-a");
    const seen: (string | null)[] = [];
    const unsubscribe = subscribeIllustrationTrainedModels("actor-a", () => { seen.push(currentIllustrationTrainedModelScope("actor-a")); });
    saveStudioFalApiKey(sessionStorage, "test-only-other-fal-key");
    saveStudioFalApiKey(sessionStorage, TRAINED_TEST_FAL_KEY);
    emitSession(null);
    expect(seen).toEqual([studioLoraAccountScope("test-only-other-fal-key", "actor-a"), before, null]);
    unsubscribe();
  });

  it("다른 창의 원장 변경과 focus 재확인을 구독한다", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeIllustrationTrainedModels("actor-a", listener);
    window.dispatchEvent(new StorageEvent("storage", { key: studioLoraJobsStorageKey(currentIllustrationTrainedModelScope("actor-a")) }));
    window.dispatchEvent(new Event("focus"));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    window.dispatchEvent(new Event("focus"));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
