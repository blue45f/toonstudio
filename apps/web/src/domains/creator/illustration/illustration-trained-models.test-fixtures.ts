import { vi } from "vitest";

import { emitSession, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import {
  browserStudioFalSessionStorage, FAL_LORA_TRAINING_MODEL_ID, loadStudioFalApiKey, saveStudioFalApiKey,
  type StudioFalKeyStorage,
} from "../ai/studio-lora-fal";
import { currentStudioLoraAccountScope } from "../ai/studio-lora-job-scope";
import { createStudioLoraJobRecord, saveStudioLoraJobs, type StudioLoraJobStorage, type StudioLoraTrainingJob } from "../ai/studio-lora-training";

import { currentIllustrationTrainedModelScope, loadIllustrationTrainedModels } from "./illustration-trained-models";

export const TRAINED_TEST_FAL_KEY = "test-only-fal-key";
export const TRAINED_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
export const TRAINED_PNG_DATA_URL = "data:image/png;base64," + TRAINED_PNG_BASE64;

export function trainedMemoryStorage(): StudioLoraJobStorage & StudioFalKeyStorage & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  return { values, getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } };
}

/** 실제 인증 publication과 키 변경 알림을 사용한다. Node 전용 저장소 stub은 afterEach에서 복구한다. */
export function connectTrainedModelAccount(actorId = "actor-a", apiKey = TRAINED_TEST_FAL_KEY): string {
  if (getAuthUserId() !== actorId) emitSession({ user: { id: actorId }, token: null });
  let storage = browserStudioFalSessionStorage();
  if (!storage) {
    storage = trainedMemoryStorage();
    vi.stubGlobal("sessionStorage", storage);
  }
  if (loadStudioFalApiKey(storage) !== apiKey.trim() && !saveStudioFalApiKey(storage, apiKey)) {
    throw new Error("테스트 fal 연결 실패");
  }
  const scope = currentIllustrationTrainedModelScope(actorId);
  if (!scope) throw new Error("테스트 소유 범위 없음");
  return scope;
}

export function completedTrainingJob(overrides: Partial<StudioLoraTrainingJob> = {}): StudioLoraTrainingJob {
  const accountScope = currentStudioLoraAccountScope();
  return { ...createStudioLoraJobRecord({ id: "lora-request-one", characterLabel: "내 캐릭터", triggerWord: "MY_CHARACTER",
    kind: "character", providerRequestId: "request-one", statusUrl: null, responseUrl: null,
    trainingImageCount: 8, nowIso: "2026-12-09T00:00:00.000Z" }),
  provider: "fal", providerModelId: FAL_LORA_TRAINING_MODEL_ID, ...(accountScope ? { accountScope } : {}),
  status: "completed", lifecycle: null, resultVerifiedAt: "2026-12-09T00:00:00.000Z",
  loraFileUrl: "https://v3.fal.media/files/my-character.safetensors", ...overrides };
}

export function registerTrainedModel(storage: StudioLoraJobStorage, actorId = "actor-a", apiKey = TRAINED_TEST_FAL_KEY) {
  const scope = connectTrainedModelAccount(actorId, apiKey);
  if (!saveStudioLoraJobs(storage, [completedTrainingJob()], scope)) throw new Error("테스트 모델 기록 실패");
  const model = loadIllustrationTrainedModels(actorId, storage)[0];
  if (!model) throw new Error("테스트 모델 읽기 실패");
  return model;
}

export function pngResponse(): Response {
  return new Response(Uint8Array.from(atob(TRAINED_PNG_BASE64), (character) => character.charCodeAt(0)), { headers: { "content-type": "image/png" } });
}

export function falJson(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}
