import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { CreativeImageResult } from "./creative-image-engine";
import type { CreativeImageScope } from "./creative-image-history";

const t = (ko: string, en: string) => translateBilingualPair("studio.creativeImagePending", ko, en);
export const CREATIVE_IMAGE_PENDING_LIMITS = Object.freeze({ scopes: 8, imageBytes: 12 * 1024 * 1024 });

export interface CreativeImagePendingLease {
  readonly remember: (result: CreativeImageResult) => void;
  readonly clear: (id: string) => void;
  readonly release: () => void;
}

interface PendingEntry {
  active: boolean;
  result: CreativeImageResult | undefined;
}

interface PendingStoreDependencies {
  readonly listenBeforeUnload?: (handler: (event: BeforeUnloadEvent) => void) => () => void;
}

function listenBeforeUnload(handler: (event: BeforeUnloadEvent) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("beforeunload", handler);
  return () => window.removeEventListener("beforeunload", handler);
}

function scopeKey(scope: CreativeImageScope): string {
  for (const value of [scope.ownerId, scope.projectId]) {
    if (typeof value !== "string" || !value || value.length > 160 || value.trim() !== value
      || [...value].some((character) => {
        const code = character.codePointAt(0) ?? 0;
        return code < 32 || code === 127;
      })) {
      throw new Error(t("생성 결과의 계정·프로젝트 범위를 확인해 주세요.", "Check the account and project for this result."));
    }
  }
  return JSON.stringify([scope.ownerId, scope.projectId]);
}

/** 픽셀 검증을 통과한 엔진 결과만 받으며 복사본의 문자열 크기도 다시 제한한다. */
function snapshot(result: CreativeImageResult): CreativeImageResult {
  const maxCharacters = 4 * Math.ceil(CREATIVE_IMAGE_PENDING_LIMITS.imageBytes / 3) + 64;
  if (result.dataUrl.length > maxCharacters || !/^data:image\/(?:png|jpeg|webp);base64,/u.test(result.dataUrl)) {
    throw new Error(t("임시 보관할 이미지는 12MiB 이하의 PNG·JPEG·WebP여야 해요.", "Pending images must be PNG, JPEG or WebP files no larger than 12 MiB."));
  }
  const payload = result.dataUrl.slice(result.dataUrl.indexOf(",") + 1);
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(payload) || payload.length % 4 !== 0
    || payload.length * 3 / 4 - padding > CREATIVE_IMAGE_PENDING_LIMITS.imageBytes
    || result.id.length > 160 || result.prompt.length > 10_000 || (result.userPrompt?.length ?? 0) > 4_000
    || result.model.length > 160 || (result.sourceId?.length ?? 0) > 160) {
    throw new Error(t("임시 보관할 생성 결과의 크기·내용을 확인해 주세요.", "Check the size and contents of the pending result."));
  }
  return Object.freeze({
    id: result.id, dataUrl: result.dataUrl, prompt: result.prompt,
    operation: result.operation, model: result.model, createdAt: result.createdAt,
    width: result.width, height: result.height,
    ...(result.userPrompt === undefined ? {} : { userPrompt: result.userPrompt }),
    ...(result.sourceId === undefined ? {} : { sourceId: result.sourceId }),
  });
}

function sameResult(first: CreativeImageResult, second: CreativeImageResult): boolean {
  const fields = ["id", "dataUrl", "prompt", "userPrompt", "operation", "model", "createdAt", "width", "height", "sourceId"] as const;
  return fields.every((field) => first[field] === second[field]);
}

/** 같은 탭의 화면 이동만 보호한다. 새로고침·탭 종료를 견디는 영구 저장소는 아니다. */
export function createCreativeImagePendingStore(dependencies: PendingStoreDependencies = {}) {
  const entries = new Map<string, PendingEntry>();
  let stopBeforeUnload: (() => void) | undefined;
  const updateBeforeUnload = () => {
    const hasPending = [...entries.values()].some((entry) => entry.result !== undefined);
    if (hasPending && !stopBeforeUnload) {
      stopBeforeUnload = (dependencies.listenBeforeUnload ?? listenBeforeUnload)((event) => {
        event.preventDefault();
        event.returnValue = "";
      });
    } else if (!hasPending && stopBeforeUnload) {
      stopBeforeUnload();
      stopBeforeUnload = undefined;
    }
  };
  const removeEmpty = (key: string, entry: PendingEntry) => {
    if (!entry.active && !entry.result && entries.get(key) === entry) entries.delete(key);
  };
  return {
    get(scope: CreativeImageScope): CreativeImageResult | undefined {
      return entries.get(scopeKey(scope))?.result;
    },
    acknowledgeSaved(scope: CreativeImageScope, result: CreativeImageResult): boolean {
      const key = scopeKey(scope);
      const entry = entries.get(key);
      if (!entry?.result || !sameResult(entry.result, result)) return false;
      entry.result = undefined;
      removeEmpty(key, entry);
      updateBeforeUnload();
      return true;
    },
    reserve(scope: CreativeImageScope): CreativeImagePendingLease {
      const key = scopeKey(scope);
      if (entries.has(key)) {
        throw new Error(t("이 프로젝트에서 진행 중인 생성이나 미저장 결과를 먼저 마쳐 주세요.", "Finish the active generation or save the pending result in this project first."));
      }
      if (entries.size >= CREATIVE_IMAGE_PENDING_LIMITS.scopes) {
        throw new Error(t("다른 프로젝트의 미저장 결과를 먼저 저장하거나 정리해 주세요.", "Save or discard pending results in other projects first."));
      }
      const entry: PendingEntry = { active: true, result: undefined };
      entries.set(key, entry);
      let released = false;
      return {
        remember(result) {
          if (released || entries.get(key) !== entry) {
            throw new DOMException("이미지 생성 작업이 이미 종료됐어요.", "AbortError");
          }
          if (entry.result) {
            throw new Error(t("앞선 결과의 저장이 끝나기 전에는 다음 결과를 보관할 수 없어요.", "Wait for the previous result to be saved before retaining another result."));
          }
          entry.result = snapshot(result);
          updateBeforeUnload();
        },
        clear(id) {
          // 화면을 떠난 뒤 도착한 저장 ACK도 자기 결과만 해제한다.
          if (entries.get(key) === entry && entry.result?.id === id) {
            entry.result = undefined;
            removeEmpty(key, entry);
            updateBeforeUnload();
          }
        },
        release() {
          if (released) return;
          released = true;
          entry.active = false;
          removeEmpty(key, entry);
        },
      };
    },
    discard(scope: CreativeImageScope, id: string): void {
      const key = scopeKey(scope);
      const entry = entries.get(key);
      if (!entry || entry.result?.id !== id) return;
      if (entry.active) {
        throw new Error(t("생성 작업이 끝난 뒤 결과를 정리해 주세요.", "Wait for generation to finish before discarding its result."));
      }
      entries.delete(key);
      updateBeforeUnload();
    },
  };
}

export const creativeImagePendingStore = createCreativeImagePendingStore();
