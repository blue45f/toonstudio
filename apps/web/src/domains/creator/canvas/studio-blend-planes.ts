/**
 * 캔버스에 없는 합성 모드를 캔버스에 있는 연산으로 그린다.
 *
 * 격리한 장에 레이어를 다 그린 뒤, 바탕과 레이어의 색을 저마다 불투명한 판에 편다(`flattenStudioPlane`). 바탕의 판을 모드의 식대로 바꾸고, 바탕이 있는
 * 만큼만 남겨 레이어의 모양 안에 얹는다. 그러면 장에는 `αs·(αb·f(Cb, Cs) + (1 − αb)·Cs)`가 남고, 그 한 장을 보통으로 얹은 결과가 W3C 합성 명세의
 * 식과 같다. 캔버스가 스스로 하는 합성 모드도 같은 식이라, 반투명하거나 비어 있는 바탕에서도 다른 모드와 똑같이 움직인다.
 *
 * 식은 채널마다 0~1로 적었다. `B`는 바탕, `C`는 레이어의 색이다.
 */
import { flattenStudioPlane, layStudioPlane, studioPlaneAreaOf } from "./studio-canvas-planes";

import type { StudioExtendedBlendModeId } from "../studio-extended-blend";
import type { Canvas, SceneCanvas } from "konva/lib/Canvas";
import type { Context } from "konva/lib/Context";

export type StudioBlendPlaneMode = Exclude<StudioExtendedBlendModeId, "marker">;

/** 색을 섞는 장. 모두 같은 크기이고, `spare` 말고는 불투명하다. */
interface BlendPlanes {
  /** 바탕의 색. 식의 결과도 여기에 남긴다. */
  readonly under: SceneCanvas;
  /** 레이어의 색. 식을 계산하면서 바뀔 수 있다. */
  readonly over: SceneCanvas;
  /** 계산에 쓰는 장. */
  readonly spare: SceneCanvas;
  readonly lay: (plane: SceneCanvas, composite: GlobalCompositeOperation, source: string | Canvas) => void;
}

const [BLACK, WHITE] = ["#000", "#fff"];
const invert = ({ lay }: BlendPlanes, plane: SceneCanvas): void => lay(plane, "difference", WHITE);

/** `under − plane`. */
const subtract = (planes: BlendPlanes, plane: SceneCanvas): void => {
  invert(planes, planes.under);
  planes.lay(planes.under, "lighter", plane);
  invert(planes, planes.under);
};

/** `over`의 두 배를 담은 판. 레이어의 색이면 `min(1, 2C)`다. */
const doubled = ({ over, spare, lay }: BlendPlanes): SceneCanvas => {
  lay(spare, "copy", over);
  lay(spare, "lighter", over);
  return spare;
};

/** `max(0, 2C − 1)`을 담은 판. `over`는 뒤집힌다. */
const surplus = (planes: BlendPlanes): SceneCanvas => {
  invert(planes, planes.over);
  const plane = doubled(planes);
  invert(planes, plane);
  return plane;
};

/** `plane`에서 0이 아닌 곳을 모두 1로 만든다. */
const saturate = ({ lay }: BlendPlanes, plane: SceneCanvas): void => lay(plane, "color-dodge", WHITE);

/** `over`가 0이 아닌 곳만 1인 판. */
const presence = (planes: BlendPlanes): SceneCanvas => {
  planes.lay(planes.spare, "copy", planes.over);
  saturate(planes, planes.spare);
  return planes.spare;
};

/** 화소마다 두 색 가운데 하나를 통째로 고른다. `lighter`면 더 밝은 쪽, 아니면 더 어두운 쪽이고, 밝기가 같으면 레이어의 색이다. 밝기는 8비트로 반올림해 견준다. */
const pickByLuminance = (planes: BlendPlanes, lighter: boolean): void => {
  const { under, over, spare, lay } = planes;
  const luminance = (plane: SceneCanvas, source: SceneCanvas): SceneCanvas => {
    lay(plane, "copy", BLACK);
    lay(plane, "luminosity", source);
    return plane;
  };
  // 바탕을 고를 곳은 두 밝기의 차이가 남고, 레이어를 고를 곳은 0이다.
  const kept = luminance(spare, lighter ? under : over);
  const other = luminance(spare._prepareIsolationCanvas(), lighter ? over : under);
  invert(planes, kept);
  lay(kept, "lighter", other);
  invert(planes, kept);
  saturate(planes, kept);
  lay(under, "darken", kept);
  invert(planes, kept);
  lay(over, "darken", kept);
  lay(under, "lighten", over);
};

const BLEND: Readonly<Record<StudioBlendPlaneMode, (planes: BlendPlanes) => void>> = {
  // min(1, B + C)
  "linear-dodge": ({ under, over, lay }) => lay(under, "lighter", over),
  // max(0, B + C − 1) = B − (1 − C)
  "linear-burn": (planes) => {
    invert(planes, planes.over);
    subtract(planes, planes.over);
  },
  // max(0, B − C)
  subtract: (planes) => subtract(planes, planes.over),
  // min(1, B ÷ C). 컬러 닷지는 B ÷ (1 − C)이다.
  divide: (planes) => {
    invert(planes, planes.over);
    planes.lay(planes.under, "color-dodge", planes.over);
  },
  // B + 2C − 1. 어두운 절반은 (1 − 2C)를 빼고, 밝은 절반은 (2C − 1)을 더한다.
  "linear-light": (planes) => {
    const missing = doubled(planes);
    invert(planes, missing);
    subtract(planes, missing);
    planes.lay(planes.under, "lighter", surplus(planes));
  },
  // 어두운 절반은 2C로 컬러 번, 밝은 절반은 2C − 1로 컬러 닷지. 두 끝은 바탕과 상관없이 C가 0이면 0, 1이면 1이다.
  "vivid-light": (planes) => {
    const { under, lay } = planes;
    lay(under, "color-burn", doubled(planes));
    lay(under, "darken", presence(planes));
    lay(under, "color-dodge", surplus(planes));
    const missing = presence(planes);
    invert(planes, missing);
    lay(under, "lighten", missing);
  },
  // 어두운 절반은 min(B, 2C), 밝은 절반은 max(B, 2C − 1)
  "pin-light": (planes) => {
    planes.lay(planes.under, "darken", doubled(planes));
    planes.lay(planes.under, "lighten", surplus(planes));
  },
  // B + C ≥ 1이면 1, 아니면 0. 더한 값을 뒤집어 태우면 1에 못 미친 곳만 1이 된다.
  "hard-mix": (planes) => {
    planes.lay(planes.under, "lighter", planes.over);
    invert(planes, planes.under);
    saturate(planes, planes.under);
    invert(planes, planes.under);
  },
  "darker-color": (planes) => pickByLuminance(planes, false),
  "lighter-color": (planes) => pickByLuminance(planes, true),
};

/** 캔버스에 없어서 이 방법으로 그려야 하는 합성 모드인지. */
export function isStudioBlendPlaneMode(mode: string): mode is StudioBlendPlaneMode {
  return Object.hasOwn(BLEND, mode);
}

/** 지금 그리는 장(격리 그룹의 장)의 그림을 `backdrop`에 이미 그린 것과 섞은 색으로 바꾼다. 장은 보통으로 얹으면 된다. */
export function paintStudioBlendPlanes(context: Context, backdrop: Canvas | null, mode: StudioBlendPlaneMode): void {
  const sheet = studioPlaneAreaOf(context.canvas);
  if (!backdrop || !sheet) return;
  const { plane: layer, area } = sheet;
  const whole = { ...area, x: 0, y: 0 };
  const under = layer._prepareIsolationCanvas();
  const over = under._prepareIsolationCanvas();
  const spare = over._prepareIsolationCanvas();
  flattenStudioPlane(under, backdrop, area, spare);
  flattenStudioPlane(over, layer, whole, spare);
  BLEND[mode]({ under, over, spare, lay: (plane, composite, source) => layStudioPlane(plane, composite, source, whole) });
  layStudioPlane(under, "destination-in", backdrop, area);
  layStudioPlane(layer, "source-atop", under, whole);
}
