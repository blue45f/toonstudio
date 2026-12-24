import { parseStudioProceduralSvgSource, studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import type { StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import type { StudioSmartEditorAsset } from "./studio-smart-editor-insertion";
import { createFrameFolderGroupForNewFrame } from "../studio-frame-folder";
import type { El, ImageEl } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioEditableFrameBuilder = typeof import("./studio-editable-frame-builder").buildStudioEditableFrame;

export function withStudioProceduralSvgSource(element: ImageEl, asset: StudioSmartEditorAsset): Extract<El, { type: "image" }> {
  if (!asset.proceduralSvg) return element;
  const source = parseStudioProceduralSvgSource(asset.proceduralSvg);
  if (!source) throw new Error("벡터 편집 원본을 확인하지 못했어요.");
  return { ...element, proceduralSvg: source, src: studioProceduralSvgRenderUri(source), name: asset.label };
}

/** 지연 로드된 패널의 생성기로 컷과 폴더를 같은 원고 이력에서 동기 삽입한다. */
export function insertStudioEditableFrame(input: {
  readonly source: StudioEditableFrameSource;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly center: { readonly x: number; readonly y: number };
  readonly allocateId: () => string;
  readonly disabled: boolean;
  readonly commit: (elements: El[], patch: { groups: LayerGroup[] }) => boolean;
  readonly select: (id: string) => void;
  readonly setError: (message: string | null) => void;
}, buildFrame: StudioEditableFrameBuilder): boolean {
  if (input.disabled) return false;
  const built = buildFrame({ id: input.allocateId(), source: input.source });
  if (!built.ok) { input.setError(built.reason); return false; }
  const frame = { ...built.frame, editableFrame: built.source, name: translateBilingualPair("studio.frameFolder", "다각형 컷", "Polygon cut"),
    x: Math.max(0, input.center.x - built.frame.width / 2), y: Math.max(0, input.center.y - built.frame.height / 2) };
  const folder = createFrameFolderGroupForNewFrame({ frameLabel: frame.id, groupId: input.allocateId() });
  if (!folder || !input.commit([...input.elements, frame], { groups: [...input.groups, folder] })) return false;
  input.select(frame.id); input.setError(null);
  return true;
}
