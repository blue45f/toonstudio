import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";

import { FAL_LORA_TRAINING_MODEL_ID, loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import {
  browserStudioLoraJobStorage, loadStudioLoraJobs, STUDIO_LORA_JOBS_CHANGED_EVENT,
  type StudioLoraJobStorage,
} from "../ai/studio-lora-job-storage";
import { isStudioLoraWeightsFile } from "../ai/studio-lora-protocol";
import { isUsableStudioLoraModel } from "../ai/studio-lora-training";

export interface IllustrationTrainedModel {
  readonly id: string;
  readonly actorId: string;
  readonly accountScope: string;
  readonly label: string;
  readonly kind: "character" | "style";
  readonly baseModel: "flux1-dev";
  readonly trainingModelId: typeof FAL_LORA_TRAINING_MODEL_ID;
  readonly loraFileUrl: string;
  readonly triggerWord: string;
  readonly scale: number;
}

export interface IllustrationTrainedSelectionState {
  readonly model: IllustrationTrainedModel | null;
  /** 구형·손상 기록을 기본 생성 선택으로 해석하지 않는다. */
  readonly requiresReselection: boolean;
}

const SELECTION_PREFIX = "toonstudio:illustration:trained-selection:";
const EMPTY_SELECTION: IllustrationTrainedSelectionState = Object.freeze({ model: null, requiresReselection: false });
const UNAVAILABLE_SELECTION: IllustrationTrainedSelectionState = Object.freeze({ model: null, requiresReselection: true });

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isIllustrationModelActor(actorId: unknown): actorId is string {
  return typeof actorId === "string" && actorId.trim() === actorId && actorId.length > 0
    && actorId.length <= 200 && Array.from(actorId).every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
}

/** 실제 로그인 계정과 현재 탭 fal 키가 일치하는 범위만 반환한다. */
export function currentIllustrationTrainedModelScope(actorId: string | null | undefined): string | null {
  if (!isIllustrationModelActor(actorId) || actorId !== getAuthUserId()) return null;
  return studioLoraAccountScope(loadStudioFalApiKey(), actorId);
}

export function isIllustrationTrainedWeightsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password && !url.hash;
  } catch { return false; }
}

/** 새 학습 관리자의 검증 원장만 읽는다. 소유 범위 없는 기존 기록은 이관하지 않는다. */
export function loadIllustrationTrainedModels(
  actorId: string | null | undefined,
  storage: StudioLoraJobStorage | null = browserStudioLoraJobStorage(),
): readonly IllustrationTrainedModel[] {
  const accountScope = currentIllustrationTrainedModelScope(actorId);
  if (!isIllustrationModelActor(actorId) || !accountScope) return [];
  return loadStudioLoraJobs(storage, accountScope).flatMap((job): IllustrationTrainedModel[] => {
    if (job.provider !== "fal" || job.accountScope !== accountScope || job.providerModelId !== FAL_LORA_TRAINING_MODEL_ID
      || !isUsableStudioLoraModel(job) || !job.resultVerifiedAt || !Number.isFinite(Date.parse(job.resultVerifiedAt))
      || !isIllustrationTrainedWeightsUrl(job.loraFileUrl) || !job.triggerWord.trim() || job.triggerWord.length > 200) return [];
    return [Object.freeze({
      id: job.id, actorId, accountScope, label: job.characterLabel, kind: job.kind, baseModel: "flux1-dev",
      trainingModelId: FAL_LORA_TRAINING_MODEL_ID, loraFileUrl: job.loraFileUrl,
      triggerWord: job.triggerWord.trim(), scale: 1,
    })];
  });
}

export function subscribeIllustrationTrainedModels(actorId: string | null | undefined, listener: () => void): () => void {
  if (!isIllustrationModelActor(actorId)) return () => undefined;
  // 연결 변경은 A→B→A도 각각 통지하여 이전 요청을 무효화할 수 있게 한다.
  const unsubscribeConnection = subscribeStudioLoraConnection(listener);
  const onJobs = () => { if (currentIllustrationTrainedModelScope(actorId)) listener(); };
  if (typeof window !== "undefined") window.addEventListener(STUDIO_LORA_JOBS_CHANGED_EVENT, onJobs);
  return () => {
    unsubscribeConnection();
    if (typeof window !== "undefined") window.removeEventListener(STUDIO_LORA_JOBS_CHANGED_EVENT, onJobs);
  };
}

export function validateIllustrationTrainedModel(model: IllustrationTrainedModel): void {
  if (!model || !isIllustrationModelActor(model.actorId) || typeof model.id !== "string" || !model.id
    || typeof model.accountScope !== "string" || !/^fal:[a-f0-9]{64}$/u.test(model.accountScope)
    || typeof model.label !== "string" || !model.label.trim() || (model.kind !== "character" && model.kind !== "style")
    || model.baseModel !== "flux1-dev" || model.trainingModelId !== FAL_LORA_TRAINING_MODEL_ID
    || !isIllustrationTrainedWeightsUrl(model.loraFileUrl) || !isStudioLoraWeightsFile({ url: model.loraFileUrl })
    || typeof model.triggerWord !== "string" || !model.triggerWord.trim() || model.triggerWord.length > 200
    || !Number.isFinite(model.scale) || model.scale < 0 || model.scale > 2) {
    throw new Error("사용할 학습 모델과 적용 강도를 다시 선택해 주세요.");
  }
}

export function assertRegisteredIllustrationTrainedModel(
  model: IllustrationTrainedModel,
  storage: StudioLoraJobStorage | null = browserStudioLoraJobStorage(),
): void {
  validateIllustrationTrainedModel(model);
  const registered = loadIllustrationTrainedModels(model.actorId, storage).find((entry) => entry.id === model.id);
  if (currentIllustrationTrainedModelScope(model.actorId) !== model.accountScope || !registered
    || registered.accountScope !== model.accountScope || registered.loraFileUrl !== model.loraFileUrl
    || registered.triggerWord !== model.triggerWord) {
    throw new Error("이 계정과 fal 키의 완료된 학습 모델을 다시 선택해 주세요. 삭제되거나 소유자가 확인되지 않은 모델은 실행하지 않아요.");
  }
}

export function illustrationTrainedCapabilityProblem(referenceCount: number): string | null {
  return !Number.isSafeInteger(referenceCount) || referenceCount < 0 || referenceCount > 1
    ? "이 학습 모델은 텍스트 또는 이미지 한 장을 지원해요. 여러 참고 이미지가 필요한 도구에서는 기본 모델을 선택해 주세요."
    : null;
}

function selectedModel(value: unknown): IllustrationTrainedModel | null {
  if (!record(value) || typeof value["id"] !== "string" || typeof value["actorId"] !== "string"
    || typeof value["accountScope"] !== "string" || typeof value["label"] !== "string"
    || (value["kind"] !== "character" && value["kind"] !== "style") || value["baseModel"] !== "flux1-dev"
    || value["trainingModelId"] !== FAL_LORA_TRAINING_MODEL_ID || typeof value["loraFileUrl"] !== "string"
    || typeof value["triggerWord"] !== "string" || typeof value["scale"] !== "number") return null;
  const model: IllustrationTrainedModel = {
    id: value["id"], actorId: value["actorId"], accountScope: value["accountScope"], label: value["label"],
    kind: value["kind"], baseModel: value["baseModel"], trainingModelId: value["trainingModelId"],
    loraFileUrl: value["loraFileUrl"], triggerWord: value["triggerWord"], scale: value["scale"],
  };
  try { validateIllustrationTrainedModel(model); return Object.freeze(model); }
  catch { return null; }
}

/** 삭제·키 변경 뒤에도 표시용 선택은 남기며, 실행 권한은 검증 원장에서 다시 확인한다. */
export function loadIllustrationTrainedSelectionState(
  actorId: string | null | undefined,
  storage: StudioLoraJobStorage | null = browserStudioLoraJobStorage(),
): IllustrationTrainedSelectionState {
  if (!isIllustrationModelActor(actorId) || actorId !== getAuthUserId()) return EMPTY_SELECTION;
  if (!storage) return UNAVAILABLE_SELECTION;
  try {
    const raw = storage.getItem(SELECTION_PREFIX + encodeURIComponent(actorId));
    if (!raw) return EMPTY_SELECTION;
    if (raw.length > 8192) return UNAVAILABLE_SELECTION;
    const value: unknown = JSON.parse(raw);
    if (!record(value) || value["actorId"] !== actorId) return UNAVAILABLE_SELECTION;
    if (value["version"] !== 2) return value["version"] === undefined && value["modelId"] === null ? EMPTY_SELECTION : UNAVAILABLE_SELECTION;
    if (value["model"] === null) return EMPTY_SELECTION;
    const model = selectedModel(value["model"]);
    return model?.actorId === actorId ? { model, requiresReselection: false } : UNAVAILABLE_SELECTION;
  } catch { return UNAVAILABLE_SELECTION; }
}

export function loadIllustrationTrainedSelection(
  actorId: string | null | undefined,
  storage: StudioLoraJobStorage | null = browserStudioLoraJobStorage(),
): IllustrationTrainedModel | null {
  return loadIllustrationTrainedSelectionState(actorId, storage).model;
}

export function saveIllustrationTrainedSelection(
  actorId: string | null | undefined,
  model: IllustrationTrainedModel | null,
  storage: StudioLoraJobStorage | null = browserStudioLoraJobStorage(),
): boolean {
  if (!isIllustrationModelActor(actorId) || actorId !== getAuthUserId() || !storage || model && model.actorId !== actorId) return false;
  try {
    if (model) assertRegisteredIllustrationTrainedModel(model, storage);
    const snapshot = model ? selectedModel(model) : null;
    if (model && !snapshot) return false;
    const raw = JSON.stringify({ version: 2, actorId, model: snapshot });
    if (raw.length > 8192) return false;
    const key = SELECTION_PREFIX + encodeURIComponent(actorId);
    storage.setItem(key, raw);
    return storage.getItem(key) === raw;
  } catch { return false; }
}
