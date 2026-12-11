import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { browserStudioLoraJobStorage, type StudioLoraJobStorage } from "../ai/studio-lora-training";

import {
  buildIllustrationPrompt,
  snapshotIllustrationGenerationInput,
  type IllustrationGenerationInput,
  type IllustrationGenerationResult,
} from "./illustration-generation";
import { inspectIllustrationDataUrl } from "./illustration-raster";
import { readIllustrationFalGeneratedImage } from "./illustration-fal-image";
import {
  checkIllustrationFalAborted,
  createIllustrationFalScopeGuard,
  IllustrationFalQueueError,
  runIllustrationFalQueue,
  type IllustrationFalFetch,
  type IllustrationFalModelId,
} from "./illustration-fal-queue";
import {
  assertRegisteredIllustrationTrainedModel,
  illustrationTrainedCapabilityProblem,
  type IllustrationTrainedModel,
} from "./illustration-trained-models";

export { readIllustrationFalGeneratedImage } from "./illustration-fal-image";

export interface IllustrationTrainedGenerationInput extends IllustrationGenerationInput {
  readonly model: IllustrationTrainedModel;
}

/** 모의 HTTP와 저장소 주입용이다. 제품에서는 현재 탭의 BYOK 키와 계정별 기록을 사용한다. */
export interface IllustrationTrainedGenerationDependencies {
  readonly fetchImpl?: IllustrationFalFetch;
  readonly storage?: StudioLoraJobStorage | null;
  readonly loadApiKey?: () => string;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly maxPolls?: number;
}

async function sourceSize(dataUrl: string, signal?: AbortSignal): Promise<{ width: number; height: number }> {
  const input = inspectIllustrationDataUrl(dataUrl);
  checkIllustrationFalAborted(signal);
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(input.bytes)], { type: input.contentType }));
  try {
    checkIllustrationFalAborted(signal);
    if (bitmap.width !== input.width || bitmap.height !== input.height) throw new Error("원본 이미지의 실제 크기가 헤더와 달라요.");
  } finally { bitmap.close(); }
  const ratio = Math.min(1, 2048 / input.width, 2048 / input.height);
  return { width: Math.max(64, Math.round(input.width * ratio / 8) * 8), height: Math.max(64, Math.round(input.height * ratio / 8) * 8) };
}

/** 선택한 모델의 실제 가중치를 보낸다. 실패·미지원 입력을 관리형 생성으로 바꾸지 않는다. */
export async function runIllustrationTrainedGeneration(
  input: IllustrationTrainedGenerationInput,
  deps: IllustrationTrainedGenerationDependencies = {},
): Promise<IllustrationGenerationResult> {
  checkIllustrationFalAborted(input.signal);
  const snapshot = snapshotIllustrationGenerationInput(input);
  const model = Object.freeze({ ...input.model });
  const storage = deps.storage === undefined ? browserStudioLoraJobStorage() : deps.storage;
  assertRegisteredIllustrationTrainedModel(model, storage);
  const references = [snapshot.sourceDataUrl, snapshot.secondaryDataUrl, ...snapshot.additionalDataUrls]
    .filter((value): value is string => Boolean(value));
  const capabilityProblem = illustrationTrainedCapabilityProblem(references.length);
  if (capabilityProblem) throw new IllustrationFalQueueError("unsupported-references", capabilityProblem);
  const apiKey = (deps.loadApiKey ?? loadStudioFalApiKey)();
  if (!apiKey.trim()) throw new IllustrationFalQueueError("not-configured", "내 AI 키 설정에서 fal 키를 등록해 주세요. 생성 요청은 보내지 않았어요.");
  const scope = createIllustrationFalScopeGuard({ actorId: model.actorId, accountScope: model.accountScope, signal: snapshot.signal }, apiKey);
  try {
    const prompt = model.triggerWord + "\n" + buildIllustrationPrompt(snapshot);
    const source = references[0];
    const modelId: IllustrationFalModelId = source ? "fal-ai/flux-lora/image-to-image" : "fal-ai/flux-lora";
    const imageSize = source ? await sourceSize(source, scope.signal) : undefined;
    scope.assertCurrent();
    assertRegisteredIllustrationTrainedModel(model, storage);
    const body = JSON.stringify({
      prompt, loras: [{ path: model.loraFileUrl, scale: model.scale }],
      output_format: "png", num_images: 1, enable_safety_checker: true,
      ...(snapshot.options.seed === null ? {} : { seed: snapshot.options.seed }),
      // 검증된 충실도 0~1을 strength 0.01~1로 변환한다.
      // https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/flux-lora/image-to-image
      ...(source ? { image_url: source, strength: Math.max(0.01, 1 - snapshot.options.fidelity), image_size: imageSize } : {}),
    });
    const fetchImpl = deps.fetchImpl ?? ((url: string, init?: RequestInit) => globalThis.fetch(url, init));
    const payload = await runIllustrationFalQueue({ actorId: model.actorId, accountScope: model.accountScope,
      operationId: snapshot.operationId, modelId, body, signal: scope.signal },
    { fetchImpl, apiKey, storage, sleep: deps.sleep, maxPolls: deps.maxPolls });
    scope.assertCurrent();
    const image = await readIllustrationFalGeneratedImage(payload, fetchImpl, scope);
    // 다운로드 중 모델 삭제·계정별 저장소 변경이 일어난 결과도 적용하지 않는다.
    assertRegisteredIllustrationTrainedModel(model, storage);
    scope.assertCurrent();
    return { ...image, model: `${modelId} · ${model.label} · LoRA ${model.scale}` };
  } catch (error) { scope.assertCurrent(); throw error; }
  finally { scope.dispose(); }
}
