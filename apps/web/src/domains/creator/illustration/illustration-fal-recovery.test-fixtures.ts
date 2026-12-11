import type { IllustrationFalStoredReceipt } from "./illustration-fal-queue";
import { illustrationFalReceiptKey } from "./illustration-fal-queue";
import type { IllustrationFalRecoveryScope } from "./illustration-fal-recovery";
import { connectTrainedModelAccount, trainedMemoryStorage, TRAINED_TEST_FAL_KEY } from "./illustration-trained-models.test-fixtures";

export const RECOVERY_REQUEST_ID = "existing-request-one";
export const RECOVERY_STATUS_URL = `https://queue.fal.run/fal-ai/flux-lora/requests/${RECOVERY_REQUEST_ID}/status`;
export const RECOVERY_RESULT_URL = `https://queue.fal.run/fal-ai/flux-lora/requests/${RECOVERY_REQUEST_ID}`;
export const RECOVERY_OUTPUT_URL = "https://v3.fal.media/files/recovered-original.png";
export const RECOVERY_OUTPUT = { images: [{ url: RECOVERY_OUTPUT_URL, content_type: "image/png", width: 1, height: 1 }] };

export function enumerableReceiptStorage() {
  const storage = trainedMemoryStorage();
  return { ...storage, get length() { return storage.values.size; },
    key: (index: number) => [...storage.values.keys()][index] ?? null };
}

export function recoveryFixture() {
  const scope: IllustrationFalRecoveryScope = { actorId: "actor-a", accountScope: connectTrainedModelAccount() };
  const receipt: IllustrationFalStoredReceipt = {
    version: 2, ...scope, operationId: "existing-operation-one", modelId: "fal-ai/flux-lora/image-to-image",
    fingerprint: "a".repeat(64), state: "submitted", requestId: RECOVERY_REQUEST_ID,
    statusUrl: RECOVERY_STATUS_URL, responseUrl: RECOVERY_RESULT_URL,
  };
  const key = illustrationFalReceiptKey(receipt);
  const raw = JSON.stringify(receipt);
  const storage = enumerableReceiptStorage();
  storage.values.set(key, raw);
  return { scope, receipt, key, raw, storage, deps: { storage, loadApiKey: () => TRAINED_TEST_FAL_KEY } };
}

export function replaceFixtureReceipt(fixture: ReturnType<typeof recoveryFixture>, patch: Readonly<Record<string, unknown>>): string {
  const raw = JSON.stringify({ ...fixture.receipt, ...patch });
  fixture.storage.values.set(fixture.key, raw);
  return raw;
}

export function deferredRecovery<T>() {
  let resolve: (value: T) => void = () => { throw new Error("복구 응답 대기가 준비되지 않았어요."); };
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}
