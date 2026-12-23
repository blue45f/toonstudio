import { studioCompositePathOf } from "./studio-clip-base";
import { isStudioEraseStroke, isStudioLayerScattered, studioErasedLayerPatch } from "./studio-layer-erase-scope";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

const NOTICES = {
  ungrouped: () => translateBilingualPair("studio.eraseNotice", "«{name}» 묶음을 풀어서 지우개 획이 아래 그림까지 지워요. 원래대로 두려면 실행 취소하세요.", "“{name}” is ungrouped, so its eraser strokes now erase the drawing below. Undo to keep it as it was."),
  "erases-below-fixed": () => translateBilingualPair("studio.eraseNotice", "«{name}» 레이어를 지우면 아래 레이어까지 지워져요.", "Erasing on “{name}” also erases the layers below."),
  "nothing-here": () => translateBilingualPair("studio.eraseNotice", "«{name}» 레이어에는 지울 그림이 없어요. 지울 그림이 있는 레이어를 고르세요.", "Nothing to erase on “{name}”. Pick the layer that holds the drawing."),
  "erases-below": () => translateBilingualPair("studio.eraseNotice", "«{name}» 레이어를 지우면 아래 레이어까지 지워져요. 레이어 메뉴의 «폴더 혼합 모드»를 «보통»으로 바꾸면 이 레이어만 지워요.", "Erasing on “{name}” also erases the layers below. Set its folder blend mode to Normal to erase only this layer."),
  // 폴더로 합쳐도 토막마다 따로 지워지므로 폴더를 권하지 않는다.
  "erases-below-scattered": () => translateBilingualPair("studio.eraseNotice", "«{name}» 레이어는 다른 레이어의 그림과 순서가 섞여 있어서, 지우면 아래 레이어까지 지워져요.", "“{name}” is interleaved with other layers, so erasing on it also erases the layers below."),
} as const;

interface ErasedPage {
  readonly groups?: readonly LayerGroup[] | undefined;
  readonly elements: readonly El[];
}

interface EraseContext {
  /** 아직 문서에 들어가지 않은 획. */
  readonly waiting: readonly El[];
  /** 레이어 설정을 바꿀 수 있는지. 맡은 범위에만 쓰는 참여자는 바꾸지 못한다. */
  readonly canPatchLayers: boolean;
}

/** 고른 레이어를 지웠을 때 작가가 뜻밖이라고 느낄 결과. */
export function studioEraseSurprise(
  { groups, elements }: ErasedPage, stroke: El, { waiting, canPatchLayers }: EraseContext,
): { readonly layer: LayerGroup; readonly surprise: keyof typeof NOTICES } | null {
  const layer = isStudioEraseStroke(stroke) ? groups?.find(({ id }) => id === stroke.groupId) : undefined;
  if (!layer) return null;
  const lowest = [...elements, ...waiting].findIndex((element) => element.groupId === layer.id && !isStudioEraseStroke(element));
  if (lowest < 0) return { layer, surprise: "nothing-here" };
  const patched = canPatchLayers ? studioErasedLayerPatch(groups, elements, [...waiting, stroke])?.groups : undefined;
  if (lowest === 0 || studioCompositePathOf(patched?.find(({ id }) => id === layer.id) ?? layer)) return null;
  if (!canPatchLayers) return { layer, surprise: "erases-below-fixed" };
  return { layer, surprise: isStudioLayerScattered(layer.id, elements) ? "erases-below-scattered" : "erases-below" };
}

/** 같은 이야기를 획마다 되풀이하지 않도록, 레이어마다 한 번만 알린다. */
const told = new Set<string>();

export function announceStudioErase(
  page: ErasedPage, stroke: El, context: EraseContext, announce: (message: string) => void,
): void {
  const result = studioEraseSurprise(page, stroke, context);
  if (!result) return;
  const { layer: { id, name }, surprise } = result;
  if (told.has(`${surprise}:${id}`)) return;
  told.add(`${surprise}:${id}`);
  announce(formatI18nTemplate(NOTICES[surprise](), { name }));
}

/** 그룹을 풀어 지우개 획이 아래 그림까지 지우게 됐으면, 그 안내. */
export function studioUngroupedEraseNotice({ groups, elements }: ErasedPage, groupId: string): string | null {
  const layer = groups?.find(({ id }) => id === groupId);
  const lowest = elements.findIndex((element) => element.groupId === groupId);
  if (!layer || lowest <= 0 || !studioCompositePathOf(layer)) return null;
  if (!elements.some((element) => element.groupId === groupId && isStudioEraseStroke(element))) return null;
  return formatI18nTemplate(NOTICES.ungrouped(), { name: layer.name });
}
