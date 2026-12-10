import type { StudioAiImageSize } from "../ai/studio-ai-client";

export interface ModelerImageHandoffScope {
  readonly ownerId: string;
  readonly projectId: string;
  readonly authGeneration: number;
  readonly authSessionRevision: number;
}
export interface ModelerImageHandoff {
  readonly id: string;
  readonly scope: ModelerImageHandoffScope;
  readonly prompt: string;
  readonly size: StudioAiImageSize;
  readonly expiresAt: number;
}
export interface ModelerImageActionReceipt {
  readonly stage: "prompt-prepared" | "generation-submitted" | "result-saved";
  readonly receiptId: string;
  readonly href?: string;
}
export const MODELER_IMAGE_HANDOFF_TTL_MS = 5 * 60 * 1000;
let pending: ModelerImageHandoff | null = null;

export function sameModelerImageHandoffScope(left: ModelerImageHandoffScope, right: ModelerImageHandoffScope): boolean {
  return left.ownerId === right.ownerId && left.projectId === right.projectId
    && left.authGeneration === right.authGeneration && left.authSessionRevision === right.authSessionRevision;
}

/** 같은 SPA에서 한 번 적용하는 짧은 준비물이다. 원고·생성 결과·제공자 작업은 저장하지 않는다. */
export function prepareModelerImageHandoff(input: Pick<ModelerImageHandoff, "prompt" | "size">, scope: ModelerImageHandoffScope, now = Date.now()): ModelerImageHandoff {
  if (!scope.ownerId.trim() || !scope.projectId.trim() || scope.ownerId.length > 240 || scope.projectId.length > 240
    || !Number.isSafeInteger(scope.authGeneration) || scope.authGeneration < 0
    || !Number.isSafeInteger(scope.authSessionRevision) || scope.authSessionRevision < 0) throw new Error("계정과 작품을 확인한 뒤 프롬프트를 다시 준비해 주세요.");
  if (!input.prompt.trim() || input.prompt.length > 4000) throw new Error("생성 지시는 1~4000자여야 해요. 배경 설명이나 캐릭터 수를 줄여 다시 준비해 주세요.");
  if (!["1024x1024", "1024x1792", "1792x1024"].includes(input.size) || !Number.isFinite(now)) throw new Error("이미지 생성 크기를 확인해 주세요.");
  pending = Object.freeze({ id: crypto.randomUUID(), scope: Object.freeze({ ...scope }), prompt: input.prompt, size: input.size, expiresAt: now + MODELER_IMAGE_HANDOFF_TTL_MS });
  return pending;
}

export function readModelerImageHandoff(id: string, scope: ModelerImageHandoffScope, now = Date.now()): ModelerImageHandoff | null {
  if (!pending || pending.id !== id || !sameModelerImageHandoffScope(pending.scope, scope)) return null;
  if (!Number.isFinite(now) || pending.expiresAt <= now) { pending = null; return null; }
  return pending;
}

export function acknowledgeModelerImageHandoff(handoff: ModelerImageHandoff, scope: ModelerImageHandoffScope): boolean {
  if (readModelerImageHandoff(handoff.id, scope) !== handoff) return false;
  pending = null;
  return true;
}

export function modelerImageHandoffHref(handoff: ModelerImageHandoff): string {
  const query = new URLSearchParams({ view: "images", projectId: handoff.scope.projectId, modelerBrief: handoff.id });
  return `/studio/generate?${query.toString()}`;
}
