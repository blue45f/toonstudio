/** `.clip` 레이어를 Studio 요소로 바꾸는 모듈들이 함께 쓰는 레이어 메타와 색 표기. */
import type { StudioLayerRole } from "../layer/studio-layer-role-color";

/** 요소에 직접 붙는 레이어 메타(ORA 가져오기와 같은 평탄한 형태). */
export interface ClipElementMeta {
  readonly name?: string;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly opacity?: number;
  readonly blendMode?: string;
  readonly groupId?: string;
  /** 요소를 자르는 컷의 ID. */
  readonly frameClipId?: string;
  /** 어느 컷으로도 자르지 않는다. 적지 않으면 Studio가 자리로 컷을 정한다. */
  readonly noClip?: boolean;
  readonly clipBelow?: boolean;
  readonly alphaLocked?: boolean;
  readonly layerRole?: StudioLayerRole;
}

export function clipHexColor(color: { readonly r: number; readonly g: number; readonly b: number }): string {
  const channel = (value: number): string =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

/** 레이어 불투명도에 요소 자신의 불투명도를 곱한 메타. 불투명도를 뺀 나머지 칸은 그대로다. */
export function withClipOpacity(meta: ClipElementMeta, own: number): ClipElementMeta {
  if (own >= 1) return meta;
  return { ...meta, opacity: Math.round((meta.opacity ?? 1) * Math.max(0, own) * 1000) / 1000 };
}
