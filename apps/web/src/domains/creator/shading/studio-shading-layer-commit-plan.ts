/**
 * 자동 명암 결과를 문서에 넣는 계획(순수) + 얇은 적용(REA 9회차).
 *
 * - layers: 그림자 레이어(곱하기·일반, 아래 그림으로 클리핑)를 대상 바로 위에, 빛 레이어(스크린, 클리핑 없음 — 알파가
 *   이미 원본 알파로 잘려 있다)를 그 위에 넣는다. 클리핑은 바로 아래 요소 하나에만 걸리고 PSD는 사슬로 묶여서, 빛까지
 *   클리핑하면 화면과 PSD 결과가 달라진다. 회전·반전·기울이기·그룹·컷 클립을 모두 복사한다(예전에는 반전·기울이기를
 *   옮기지 않아 반전된 그림에서 음영이 거울상으로 어긋났다).
 * - bake(현재 레이어에 바로 합성): 같은 레이어의 src를 바꾸고, 원본을 숨김·잠금 백업으로 바로 아래에 한 번만 넣는다
 *   (REA 7·8과 같은 관례). 아래로 클리핑된 그림은 백업이 클리핑 기준을 바꾸므로 거절한다.
 * - 대상 바로 위에 이미 대상에 클리핑된 레이어들이 있으면, 두 레이어를 그 묶음 위에 넣는다(사이에 끼우면 기존 클리핑
 *   레이어가 새 레이어를 기준으로 잘려 거의 사라진다). 이때 그림자는 클리핑하지 않는다(알파가 이미 원본 알파로 잘려 있다).
 * - 대상이 아래로 클리핑된 그림이면 두 레이어가 클리핑 밖까지 보이므로 거절한다(clippedTarget). 대상의 레이어 마스크
 *   (maskSrc·maskEnabled)는 두 레이어에도 복사해 같은 곳만 보이게 한다. 넣은 뒤에도 대상을 선택한 채로 둔다(패널이
 *   그대로 남아 결과 문구를 보이고, 광원을 바꿔 다시 만들 수 있다).
 * - 어느 쪽이든 요소 목록을 commit 한 번으로 반영해 되돌리기 한 번으로 모두 돌아온다. 마스터 편집 중 커밋에는
 *   히스토리가 없어 거절한다. 그림을 만든 뒤 src가 바뀌었으면 덮어쓰지 않는다.
 * - 출처는 AI 입체(기기 안 깊이 추정)일 때만 action "edited"로 남긴다(페이지 aiGenerated를 켜지 않는다). 원래 AI 생성
 *   그림에 합성하면 "generated"를 낮추지 않는다. 평면·실루엣은 결정적 계산이라 출처를 남기지 않는다.
 */
import { planStudioNormalLightingCommit } from "./studio-normal-lighting-commit";
import type { StudioNormalLightingCommitAttachment } from "./studio-normal-lighting-document";
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";

import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../filter/filters";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { ShadingAssistBlendMode } from "../studio-shading-assist";

type ImageLayer = Extract<El, { type: "image" }>;

export const STUDIO_SHADING_BACKUP_SUFFIX = "-shading-original";

export type StudioShadingCommitRequest =
  | {
      readonly kind: "layers";
      readonly targetId: string;
      /** 그림자·빛을 만든 때의 src. 지금 src가 다르면 넣지 않는다. */
      readonly expectedSrc: string;
      readonly shadow: { readonly dataUrl: string; readonly blendMode: "multiply" | "source-over"; readonly name: string };
      readonly light: { readonly dataUrl: string; readonly name: string } | null;
      readonly provenance?: StudioPublishAiProvenance;
      readonly normalLighting?: StudioNormalLightingCommitAttachment;
    }
  | {
      readonly kind: "bake";
      readonly targetId: string;
      readonly expectedSrc: string;
      readonly bakedSrc: string;
      readonly backupName: string;
      readonly provenance?: StudioPublishAiProvenance;
      readonly normalLighting?: StudioNormalLightingCommitAttachment;
    };

export type StudioShadingCommitRefusal = "missing" | "notImage" | "changed" | "masterEdit" | "clipped" | "clippedTarget" | "locked";

export type StudioShadingCommitPlan =
  | { readonly ok: true; readonly elements: El[]; readonly selectId: string; readonly backupAdded: boolean }
  | { readonly ok: false; readonly reason: StudioShadingCommitRefusal };

/** 적용 결과. refused는 문서가 지금 고칠 수 없는 상태(저장 중·검토 잠금·공동 작업 잠금)라 commit이 거절한 것이다. */
export type StudioShadingCommitOutcome =
  | { readonly ok: true; readonly kind: StudioShadingCommitRequest["kind"] }
  | { readonly ok: false; readonly reason: StudioShadingCommitRefusal | "refused" };

export interface StudioShadingCommitContext {
  readonly masterEditMode: boolean;
  readonly groups: readonly LayerGroup[];
  readonly newId: () => string;
}

export function studioShadingBackupId(elementId: string): string {
  return `${elementId}${STUDIO_SHADING_BACKUP_SUFFIX}`;
}

/** 원래 AI 생성 그림이면 "generated"를 유지하고 제공자·모델·시각만 이번 편집으로 바꾼다(REA 8과 같은 규칙). */
export function mergeStudioShadingProvenance(
  existing: StudioPublishAiProvenance | undefined,
  edit: StudioPublishAiProvenance,
): StudioPublishAiProvenance {
  if (existing?.action !== "generated") return edit;
  return { ...edit, action: "generated", ...(existing.assetId ? { assetId: existing.assetId } : {}) };
}

/** 대상 그림의 표시 변형(위치·크기·회전·반전·기울이기·그룹·컷 클립·레이어 마스크). */
function displayTransform(target: ImageLayer) {
  return {
    x: target.x,
    y: target.y,
    width: target.width,
    height: target.height,
    rotation: target.rotation ?? 0,
    ...(target.flipped !== undefined ? { flipped: target.flipped } : {}),
    ...(target.flippedY !== undefined ? { flippedY: target.flippedY } : {}),
    ...(target.skewX !== undefined ? { skewX: target.skewX } : {}),
    ...(target.skewY !== undefined ? { skewY: target.skewY } : {}),
    ...(target.groupId !== undefined ? { groupId: target.groupId } : {}),
    ...(target.frameClipId !== undefined ? { frameClipId: target.frameClipId } : {}),
    ...(target.maskSrc !== undefined ? { maskSrc: target.maskSrc } : {}),
    ...(target.maskEnabled !== undefined ? { maskEnabled: target.maskEnabled } : {}),
  };
}

/** 커밋 계획(설계 9절). 거절이면 요소 목록을 돌려주지 않는다(부분 반영 없음). */
export function planStudioShadingCommit(
  elements: readonly El[],
  request: StudioShadingCommitRequest,
  context: StudioShadingCommitContext,
): StudioShadingCommitPlan {
  if (request.normalLighting) return planStudioNormalLightingCommit(elements, request, request.normalLighting, context, planStudioShadingCommit);
  const index = elements.findIndex((el) => el.id === request.targetId);
  const target = elements[index];
  if (index < 0 || !target) return { ok: false, reason: "missing" };
  if (target.type !== "image") return { ok: false, reason: "notImage" };
  if (target.src !== request.expectedSrc) return { ok: false, reason: "changed" };
  if (context.masterEditMode) return { ok: false, reason: "masterEdit" };
  const next = [...elements];

  if (request.kind === "layers") {
    if (target.clipBelow === true) return { ok: false, reason: "clippedTarget" };
    // 대상에 이미 클리핑된 레이어 묶음(바로 위부터 이어진 clipBelow)의 끝.
    let runEnd = index;
    while (next[runEnd + 1]?.clipBelow === true) runEnd += 1;
    // 같은 그룹의 묶음이면 그림자도 묶음에 들어가 대상의 알파로 잘린다. 다른 그룹의 요소가 끼면 그 요소가 기준이 되므로 클리핑하지 않는다.
    const joinsRun = next.slice(index + 1, runEnd + 1).every((el) => el.groupId === target.groupId);
    const provenance = request.provenance ? { aiProvenance: request.provenance } : {};
    const shadowId = context.newId();
    const shadow: El = {
      id: shadowId,
      type: "image",
      src: request.shadow.dataUrl,
      ...displayTransform(target),
      opacity: 1,
      name: request.shadow.name,
      blendMode: request.shadow.blendMode,
      ...(joinsRun ? { clipBelow: true } : {}),
      ...provenance,
    };
    const inserted: El[] = [shadow];
    if (request.light) {
      inserted.push({
        id: context.newId(),
        type: "image",
        src: request.light.dataUrl,
        ...displayTransform(target),
        opacity: 1,
        name: request.light.name,
        blendMode: "screen",
        ...provenance,
      });
    }
    next.splice(runEnd + 1, 0, ...inserted);
    return { ok: true, elements: next, selectId: target.id, backupAdded: false };
  }

  if (isEffectivelyLocked(target, [...context.groups])) return { ok: false, reason: "locked" };
  // 백업을 바로 아래에 끼우면 아래로 클리핑하는 기준 레이어가 바뀐다(REA 7과 같은 이유).
  if (target.clipBelow === true) return { ok: false, reason: "clipped" };
  const backupId = studioShadingBackupId(target.id);
  const backupAdded = !elements.some((el) => el.id === backupId);
  const baked: El = {
    ...target,
    src: request.bakedSrc,
    ...(request.provenance ? { aiProvenance: mergeStudioShadingProvenance(target.aiProvenance, request.provenance) } : {}),
  };
  if (backupAdded) {
    // Living Ink 영수증은 정본 하나만 찾으므로 숨긴 사본에서 뺀다.
    const { livingInkReceipt: _livingInkReceipt, normalLighting: _normalLighting, normalLightingAttachment: _normalLightingAttachment, autoColorLayerPair: _autoColorLayerPair, ...rest } = target;
    const backup: El = { ...rest, id: backupId, name: request.backupName, hidden: true, locked: true };
    next.splice(index, 1, backup, baked);
  } else {
    next.splice(index, 1, baked);
  }
  return { ok: true, elements: next, selectId: target.id, backupAdded };
}

/** 계획 → commit 한 번 → 선택. 인스펙터 모델에서 최신 요소 목록을 읽는다. */
export function applyStudioShadingCommit(
  model: {
    readonly elements: readonly El[];
    readonly groups: readonly LayerGroup[];
    readonly masterEditMode: boolean;
    readonly commit: (next: El[]) => boolean;
    readonly setSelectedId: (id: string) => void;
  },
  request: StudioShadingCommitRequest,
  newId: () => string,
): StudioShadingCommitOutcome {
  const plan = planStudioShadingCommit(model.elements, request, { masterEditMode: model.masterEditMode, groups: model.groups, newId });
  if (!plan.ok) return plan;
  if (!model.commit(plan.elements)) return { ok: false, reason: "refused" };
  model.setSelectedId(plan.selectId);
  return { ok: true, kind: request.kind };
}

function screenChannel(base: number, light: number, alpha01: number): number {
  return base + light * alpha01 - base * light * alpha01;
}

/**
 * 바로 합성 픽셀(설계 7.3절): 그림자(곱하기·선형 번·일반) → 빛(스크린). 색은 0..1로 계산하고 알파는 그대로 둔다.
 * shadow는 그림자 색 + 그림자 알파, light는 빛 색 + 빛 알파(없으면 null)다.
 */
export function composeStudioShadingBake(
  source: StudioImageDataLike,
  shadow: StudioImageDataLike,
  light: StudioImageDataLike | null,
  blendMode: ShadingAssistBlendMode,
): StudioImageDataLike {
  const out = new Uint8ClampedArray(source.data);
  for (let offset = 0; offset < out.length; offset += 4) {
    const shadowAlpha = shadow.data[offset + 3] / 255;
    const lightAlpha = light ? light.data[offset + 3] / 255 : 0;
    if (shadowAlpha <= 0 && lightAlpha <= 0) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      const c = source.data[offset + channel] / 255;
      const s = shadow.data[offset + channel] / 255;
      const shaded = blendMode === "multiply" ? c * s : blendMode === "linear-burn" ? Math.max(0, c + s - 1) : s;
      const c1 = c * (1 - shadowAlpha) + shaded * shadowAlpha;
      const c2 = light && lightAlpha > 0 ? screenChannel(c1, light.data[offset + channel] / 255, lightAlpha) : c1;
      out[offset + channel] = Math.round(c2 * 255);
    }
  }
  return { data: out, width: source.width, height: source.height };
}
