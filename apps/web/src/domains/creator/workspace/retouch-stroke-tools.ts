/**
 * 패널이 고른 리터치 도구를 획 하나의 설정으로 굳힌다.
 *
 * 긋는 동안 보여 주는 계산과, 보여 주지 못했을 때 저장하면서 처음부터 그리는 계산이 같은 설정을 쓴다. 섞는 방식과 질감, 브러시 모양은
 * 획을 시작할 때 읽어 두므로, 획을 긋거나 저장하는 사이 패널을 바꿔도 그 획은 달라지지 않는다.
 */
import { hexToRgb } from "../filter/filter-primitives";
import {
  planStudioRasterRetouchRegion,
  translateStudioRasterRetouchPoints,
} from "../render/studio-raster-retouch-region";
import { flipNormalizedPoint } from "../studio-magic-wand";
import {
  encodeStudioRetouchCanvasPng,
  getStudioWetMixModelPreference,
  getStudioWetMixTextureSettings,
  loadStudioRetouchSourceImage,
  runStudioDodgeBurnRetouch,
  runStudioWetMixRetouch,
  studioRetouchSourceDimensions,
  type StudioRetouchBrowserOptions,
} from "./retouch-browser";
import { getRetouchPressure, retouchPressureWeights } from "./retouch-pressure";
import { cropRetouchTip, type RetouchTip } from "./retouch-tip";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import { retouchTips } from "./retouch-tip-choice";
import { placeRetouchTip, type RetouchPicturePlace } from "./retouch-tip-place";
import { getStudioSmudgeStrokeMixOptions, smudgeStrokeImage } from "./smudge-browser";

import type { SelPoint } from "../studio-selection-tools";
import type { DodgeBurnMode, DodgeBurnRange, DodgeBurnSpongeMode } from "./dodge-burn";
import type { RetouchDabWeights } from "./retouch-dab-path";
import type { StudioRasterRetouchNormalizedPoint as StrokePoint } from "./retouch-raster-gesture";
import type { RetouchLiveTool } from "./retouch-live-protocol";
import type { SmudgePixelPoint } from "./smudge-path";

/** 패널이 고른 값. radius 는 문서에서 보이는 픽셀, strength·wetness·pickup·exposure 는 0~100 이다. */
export type RetouchStrokeSettings = {
  /** 작가가 펜에 맞춰 고른 필압 곡선의 지수. 없으면 1. */
  readonly pressureCurve?: number;
} & (
  | { readonly tool: "smudge"; readonly radius: number; readonly strength: number }
  | {
      readonly tool: "dodge-burn"; readonly radius: number; readonly hardness: number; readonly exposure: number;
      readonly mode: DodgeBurnMode; readonly range: DodgeBurnRange; readonly sponge: DodgeBurnSpongeMode;
    }
  | {
      readonly tool: "wet-mix"; readonly radius: number; readonly hardness: number; readonly strength: number;
      readonly wetness: number; readonly pickup: number; readonly color: string;
    }
);

export type RetouchStrokeToolId = RetouchStrokeSettings["tool"];

/** 획을 그릴 그림 요소에서 필요한 것. 놓인 자리와 방향은 종이 결과 붓끝의 방향을 맞추는 데 쓴다. */
export interface RetouchStrokeTarget extends RetouchPicturePlace {
  readonly src: string;
}

export interface HeldRetouchTool {
  /** 펜 필압이 도장의 크기와 세기에 하는 일. */
  readonly weigh: (pressure: number | undefined) => RetouchDabWeights;
  /** 문서에 놓인 그림(target)의 원래 크기에 맞춘 커널 설정. */
  readonly live: (target: RetouchPicturePlace, naturalWidth: number, naturalHeight: number) => RetouchLiveTool;
  /** 그림에 획을 처음부터 그린 새 그림(data URL). 바뀐 것이 없으면 받은 src 를 그대로 돌려준다. */
  readonly render: (target: RetouchStrokeTarget, points: readonly StrokePoint[], signal: AbortSignal) => Promise<string>;
}

type WeightedPoint = SelPoint & RetouchDabWeights;
type PlaceTip = (target: RetouchPicturePlace, naturalWidth: number, naturalHeight: number) => RetouchTip;

/** 이 도구가 지금 쓰는 브러시 모양. 둥근 붓이면 null. */
function chosenTip(tool: RetouchStrokeToolId): PlaceTip | null {
  const { shaped, kept } = retouchTips.get(tool);
  const shape = shaped && kept ? retouchTipOfBrush(kept.brush) : null;
  return shape && kept && ((target, naturalWidth, naturalHeight) => placeRetouchTip(shape, kept.brush, target, naturalWidth, naturalHeight));
}

/** 획을 시작할 때의 모양으로 굳힌다. 기억해 둔 모양을 아직 불러오는 중이면, 다 불러온 뒤 처음 물을 때 굳힌다. */
function holdTip(tool: RetouchStrokeToolId): { readonly now: () => PlaceTip | null; readonly settled: () => Promise<PlaceTip | null> } {
  let held = retouchTips.storage() === "loading" ? undefined : chosenTip(tool);
  const now = () => (held = held === undefined ? chosenTip(tool) : held);
  return { now, settled: async () => { await retouchTips.load(); return now(); } };
}

/** 획이 닿는 네모만 Worker로 보내고, 돌아온 픽셀을 그 자리에 붙인다. */
async function renderInRegion<Settings extends { readonly radiusPx: number; readonly tip?: RetouchTip }>(
  target: RetouchStrokeTarget,
  points: readonly WeightedPoint[],
  signal: AbortSignal,
  settingsFor: (naturalWidth: number, naturalHeight: number) => Settings,
  run: (
    data: Uint8ClampedArray, width: number, height: number, points: readonly SmudgePixelPoint[],
    settings: Settings, options: StudioRetouchBrowserOptions,
  ) => Promise<Uint8ClampedArray>,
): Promise<string> {
  if (points.length === 0) return target.src;
  const image = await loadStudioRetouchSourceImage(target.src, signal);
  const { width, height } = studioRetouchSourceDimensions(image);
  const settings = settingsFor(width, height);
  const pixelPoints = points.map((point) => {
    const own = flipNormalizedPoint(point, target.flipped ?? false, target.flippedY ?? false);
    return { ...point, x: own.x * width, y: own.y * height };
  });
  const region = planStudioRasterRetouchRegion(pixelPoints, settings.radiusPx, width, height);
  if (!region) return target.src;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("캔버스를 만들 수 없어요.");
  context.drawImage(image, 0, 0, width, height);
  const before = context.getImageData(region.x, region.y, region.width, region.height);
  const pixels = await run(
    before.data, region.width, region.height, translateStudioRasterRetouchPoints(pixelPoints, region),
    settings.tip ? { ...settings, tip: cropRetouchTip(settings.tip, region.x, region.y) } : settings, { signal },
  );
  const after = context.createImageData(region.width, region.height);
  after.data.set(pixels);
  context.putImageData(after, region.x, region.y);
  return encodeStudioRetouchCanvasPng(canvas, { signal });
}

export function holdRetouchTool(settings: RetouchStrokeSettings): HeldRetouchTool {
  const radiusPx = ({ width }: RetouchPicturePlace, naturalWidth: number) => Math.max(1, (settings.radius / Math.max(1, width)) * naturalWidth);
  const weigh = retouchPressureWeights(getRetouchPressure(settings.tool), settings.pressureCurve);
  // 마우스와 손가락으로 그은 획은 받은 점을 그대로 넘긴다.
  const weighted = (points: readonly StrokePoint[]): readonly WeightedPoint[] =>
    points.some(({ pressure }) => pressure !== undefined) ? points.map(({ x, y, pressure }) => ({ x, y, ...weigh(pressure) })) : points;
  const tip = holdTip(settings.tool);
  const shaped = (place: PlaceTip | null, ...where: Parameters<PlaceTip>) => (place ? { tip: place(...where) } : {});
  if (settings.tool === "smudge") {
    const options = getStudioSmudgeStrokeMixOptions();
    const strength = settings.strength / 100;
    return {
      weigh,
      live: (target, naturalWidth, naturalHeight) => ({
        kind: "smudge", radiusPx: radiusPx(target, naturalWidth), strength,
        options: { ...options, ...shaped(tip.now(), target, naturalWidth, naturalHeight) },
      }),
      async render(target, points, signal) {
        const place = await tip.settled();
        return smudgeStrokeImage(
          target.src, weighted(points), settings.radius / Math.max(1, target.width), strength,
          {
            flipX: target.flipped, flipY: target.flippedY, signal, ...options,
            ...(place ? { tip: (width: number, height: number) => place(target, width, height) } : {}),
          },
        );
      },
    };
  }
  if (settings.tool === "dodge-burn") {
    const { hardness, exposure, mode, range, sponge } = settings;
    const kernel = (place: PlaceTip | null, ...where: Parameters<PlaceTip>) =>
      ({ radiusPx: radiusPx(where[0], where[1]), hardness, exposure, mode, range, sponge, ...shaped(place, ...where) });
    return {
      weigh,
      live: (...where) => ({ kind: "dodge-burn", settings: kernel(tip.now(), ...where) }),
      async render(target, points, signal) {
        const place = await tip.settled();
        return renderInRegion(target, weighted(points), signal, (...size) => kernel(place, target, ...size), runStudioDodgeBurnRetouch);
      },
    };
  }
  const { hardness, strength, wetness, pickup, color } = settings;
  const mix = {
    hardness, strength: strength / 100, wetness: wetness / 100, pickup: pickup / 100, paintColor: hexToRgb(color),
    mixModel: getStudioWetMixModelPreference(),
    // 물감 양(기본 소모 0.06)·희석·결·흐림 선택(studio-wet-mix-texture).
    ...getStudioWetMixTextureSettings(),
  };
  const kernel = (place: PlaceTip | null, ...where: Parameters<PlaceTip>) =>
    ({ ...mix, radiusPx: radiusPx(where[0], where[1]), ...shaped(place, ...where) });
  return {
    weigh,
    live: (...where) => ({ kind: "wet-mix", settings: kernel(tip.now(), ...where) }),
    async render(target, points, signal) {
      const place = await tip.settled();
      return renderInRegion(target, weighted(points), signal, (...size) => kernel(place, target, ...size), runStudioWetMixRetouch);
    },
  };
}
