/**
 * 그리기 브러시 하나를 픽셀 붓의 붓끝 그림(`retouch-tip`)으로 바꾼다.
 *
 * 브러시는 저마다 다른 방식으로 그린다. 촉을 찍는 브러시는 엔진이 톡 찍은 자국을, 도장 엔진의 브러시는 도장의 무늬를 쓴다. 그림 없이 선으로
 * 그리는 브러시(펜, 수채, 유화, 형광펜, 재질 브러시)와 적힌 촉으로는 획의 모양이 나오지 않는 브러시(리본, 물에 풀린 먹, 지그재그)는 가장 비슷한 기본
 * 모양을 쓰고, 그렇다고 알려 준다. 화면을 쓰지 않는다.
 */
import { studioBrushTipUsesAnalyticSoftFalloff } from "../brush/studio-brush-antigrid-parity";
import { isStudioStampOssTexturedTipKind, resolveMypaintSoftGradientProfile, sampleMypaintSoftGradientCoverage, studioStampOssTipCoverage } from "../brush/studio-brush-dry-tooth-cache";
import { resolveStudioBrushDynamicsSelectionPresetId } from "../brush/studio-brush-dynamics";
import { studioBrushGrainSamplesImage } from "../brush/studio-brush-material-dynamics";
import { linearizeStudioBrushSoftFalloffCoverageAlpha } from "../brush/studio-brush-soft-falloff-stamp";
import { resolveStudioStampBrushKind, resolveStudioStampBrushStyle, type StudioStampBrushKind } from "../brush/studio-brush-stamp-engine";
import {
  composeStudioBrushDualTipAlphaMap, planNormalizedStudioBrushTipComposition, studioBrushDualTipUsesSolidEllipse,
} from "../brush/studio-brush-tip-composition";
import {
  buildStudioBrushTipAlphaMap, sampleStudioBrushTipAlphaMap, studioBrushTipUsesSolidEllipse,
  type NormalizedStudioBrushTipSettings, type StudioBrushTipAlphaMap,
} from "../brush/studio-brush-tip-stamp";
import { resolveStudioDynamicBrushMaterialIdentity } from "../brush/studio-dry-media-dynamic-bridge";
import {
  linearizeStudioDryMediaKernelDepositionAlpha, resolveStudioDryMediaKernelTipAlphaMap, studioDryMediaKernelDabPathOwnsMaterial,
} from "../brush/studio-dry-media-kernel-tip";
import { studioDryMediaUnionRibbonCarrierOwnsMaterial } from "../brush/studio-dry-media-union-ribbon-carrier";
import { isStudioInkwashFluidBrush } from "../brush/studio-inkwash-fluid-brushes";
import { resolveStudioPaperBrushMedium } from "../brush/studio-paper-brush-response";
import { STUDIO_PAPER_MEDIA_INTERACTION_V1 } from "../brush/studio-paper-media-profile";
import { resolveStudioDynamicBrushCoverageBudgetContract } from "../studio-dynamic-brush-coverage-renderer";
import { RETOUCH_TIP_SIDE as SIDE, type RetouchTip } from "./retouch-tip";
import { retouchDabsOf } from "./retouch-tip-dabs";
import { retouchLookalikeOf } from "./retouch-tip-lookalike";

import type { NormalizedStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import type { StudioBrushSnapshot } from "../brush/studio-brush-library";

/** 그림에 놓기 전의 붓끝. 그림의 자리와 방향은 `retouch-tip-place` 가 맞춘다. */
export interface BrushRetouchTip extends Pick<RetouchTip, "cells" | "follows" | "angle" | "wander"> {
  /** 붓끝을 그대로 가져올 수 없는 브러시라 비슷한 기본 모양을 골랐다. */
  readonly lookalike: boolean;
  /** 그릴 때 종이의 볼록한 곳에만 닿는 마른 브러시. */
  readonly onPaper: boolean;
}

const MIDDLE = (SIDE - 1) / 2;
/** 붓의 원이 그림에서 차지하는 반지름(칸). 바깥 한 줄은 비워 둔다. */
const FIT = SIDE / 2 - 1;
/** 가장 진한 칸의 이만큼도 안 되는 칸은 보이지 않는 것으로 친다. */
const FAINTEST = 0.02;
const RADIANS = Math.PI / 180;
/** 또렷한 원의 가장자리를 이만큼(반지름의 배) 부드럽게 한다. */
const CRISP_EDGE = 0.02;

/** 가운데가 (0, 0)이고 브러시의 반지름이 1인 자리의 진하기. reach 밖은 비어 있다. */
interface Shape {
  readonly at: (x: number, y: number) => number;
  readonly reach: number;
  readonly follows?: boolean;
  readonly degrees?: number;
  readonly wanderDegrees?: number;
  readonly lookalike?: boolean;
}

/** 촉의 네모(-1~1)를 읽는 함수. 붓끝보다 촘촘한 그림은 네 자리를 평균낸다. 한 자리만 읽으면 가는 결을 건너뛰어 굵은 얼룩이 된다. */
function readMap(map: StudioBrushTipAlphaMap): (u: number, v: number) => number {
  const seen = (u: number, v: number) => sampleStudioBrushTipAlphaMap(map, (u + 1) * map.size / 2 - 0.5, (v + 1) * map.size / 2 - 0.5);
  if (map.size <= SIDE) return seen;
  const near = 0.5 / SIDE;
  return (u, v) => (seen(u - near, v - near) + seen(u + near, v - near) + seen(u - near, v + near) + seen(u + near, v + near)) / 4;
}

/** 반지름이 1인 원. 가장자리만 edge(반지름의 배)만큼 고르게 옅어진다. */
function disc(x: number, y: number, edge = CRISP_EDGE): number {
  return Math.min(1, Math.max(0, (1 - Math.hypot(x, y)) / edge));
}

/** 도장의 네모(-1~1) 안을 읽는 함수. 엔진이 그 촉을 찍는 방식대로 고른다. */
function readTip(
  { dualBrush, grain, softFalloffLinearProgram }: NormalizedStudioBrushDynamicsSettings, tip: NormalizedStudioBrushTipSettings, first: boolean,
): (u: number, v: number) => number {
  // 결도 둘째 촉도 없는 둥근 촉은 엔진이 적힌 무르기를 쓰지 않고 또렷한 타원으로 찍는다. G펜이 그렇다.
  if (grain.amount === 0 && (first ? studioBrushDualTipUsesSolidEllipse(tip, dualBrush) : studioBrushTipUsesSolidEllipse(tip))) return disc;
  const read = readMap(first ? composeStudioBrushDualTipAlphaMap(tip, dualBrush) : buildStudioBrushTipAlphaMap(tip));
  // 에어브러시 계열은 겹친 가장자리가 어두워지지 않게 부드러운 촉을 더 옅게 찍는다. 질감 그림을 고르면 적힌 대로 찍는다.
  const isThinned = softFalloffLinearProgram && !studioBrushGrainSamplesImage(grain)
    && studioBrushTipUsesAnalyticSoftFalloff(tip, first, dualBrush, true);
  return isThinned ? (u, v) => linearizeStudioBrushSoftFalloffCoverageAlpha(read(u, v)) : read;
}

/** 브러시를 톡 찍은 자국. 가닥과 겹쳐 찍는 촉과 둘째 촉까지 그리기 엔진과 같은 식으로 합친다. */
function ownShape(brush: StudioBrushSnapshot): Shape {
  const { brushDynamics } = brush, { tip, tipLayers } = brushDynamics, { dabs, ...turn } = retouchDabsOf(brush);
  // 분필, 크레용, 목탄, 파스텔은 적힌 촉 대신 재료의 결을 가닥마다 찍는다. 작가가 촉을 바꾸면 엔진도 바꾼 촉을 찍는다. 그림을 넣은 촉은 엔진이
  // 아직 제 결로 그리지만, 여기서는 고른 그림을 쓴다.
  const material = tip.alphaMapBase64 ? null : studioDryMediaKernelDabPathOwnsMaterial(materialOf(brush), brushDynamics);
  const parts = dabs.flatMap((laid) => planNormalizedStudioBrushTipComposition(laid, tip, tipLayers).map(({ role, tip: own, dab }) => {
    const first = role === "primary", pressed = dab.opacity * dab.flow, radius = dab.size / 2;
    return {
      dab, cosine: Math.cos(dab.angle * RADIANS), sine: Math.sin(dab.angle * RADIANS),
      // 뒤집힌 촉은 거꾸로 읽는다.
      across: dab.flipX ? -radius : radius, down: (dab.flipY ? -radius : radius) * dab.roundness,
      ...(first && material ? {
        read: readMap(resolveStudioDryMediaKernelTipAlphaMap(material, tip, laid.index, pressed, dab.roundness)),
        alpha: linearizeStudioDryMediaKernelDepositionAlpha(material, pressed),
      } : { read: readTip(brushDynamics, own, first), alpha: pressed }),
    };
  }));
  return {
    at(x, y) {
      let clear = 1;
      for (const { read, alpha, dab, cosine, sine, across, down } of parts) {
        const dx = x - dab.x, dy = y - dab.y, u = (dx * cosine + dy * sine) / across, v = (dy * cosine - dx * sine) / down;
        if (Math.abs(u) < 1 && Math.abs(v) < 1) clear *= 1 - alpha * read(u, v);
      }
      return 1 - clear;
    },
    // 네모난 그림의 모서리까지.
    reach: Math.max(...parts.map(({ dab }) => Math.hypot(dab.x, dab.y) + dab.size * Math.SQRT1_2)),
    ...turn,
  };
}

/** 엔진은 도장마다 무늬를 네 가지로 바꾼다. 붓끝은 그 가운데 하나면 된다. */
const STAMP_SEED = 7;
/** 무늬가 거친 도장은 원 밖으로 조금 나간다. */
const STAMP_REACH = 1.2;

/** 도장 엔진의 도장. 무늬가 있는 재료는 엔진이 굽는 무늬를, 없는 재료는 원이나 납작한 원을 쓴다. */
function stampShape(kind: StudioStampBrushKind, tuning: StudioBrushSnapshot["stampTuning"], brushId: string): Shape {
  const plain = { color: "#000000", size: SIDE, opacity: 1 };
  const { hardness, mypaintCc0Dynamics: nib } = resolveStudioStampBrushStyle(kind, plain, tuning, brushId);
  const flat = Math.max(1, nib?.ellipticalRatio ?? 1);
  // 실제 Canvas radial gradient와 동일한 경도별 stop을 미리 계산한다.
  const mypaint = kind === "mypaint" ? resolveMypaintSoftGradientProfile(hardness) : null;
  return {
    at(x, y) {
      const deep = y * flat;
      if (isStudioStampOssTexturedTipKind(kind)) return studioStampOssTipCoverage(kind, x, deep, STAMP_SEED, hardness);
      if (mypaint) return sampleMypaintSoftGradientCoverage(mypaint, Math.hypot(x, deep));
      return disc(x, deep, CRISP_EDGE);
    },
    reach: STAMP_REACH,
    degrees: nib?.ellipticalAngleDegrees ?? 0,
  };
}

/** 붓끝을 그대로 가져올 수 없는 브러시의 가장 비슷한 기본 모양. */
function lookalikeShape(brush: StudioBrushSnapshot): Shape {
  const { tip, roundness = 1, ...turn } = retouchLookalikeOf(brush);
  const read = readMap(buildStudioBrushTipAlphaMap(tip));
  return {
    at: (x, y) => (Math.max(Math.abs(x), Math.abs(y) / roundness) < 1 ? read(x, y / roundness) : 0),
    reach: Math.SQRT2,
    ...turn,
    lookalike: true,
  };
}

/** 획에 적히는 재료. 편집기도 목록에서 고른 이름이 따로 없으면 브러시의 이름을 쓴다. */
function materialOf({ brushId, sourcePresetId }: StudioBrushSnapshot) {
  return resolveStudioDynamicBrushMaterialIdentity(brushId, sourcePresetId ?? brushId) ?? undefined;
}

/** 획의 윤곽을 통째로 채우는 브러시. 목록의 붓 몇 가지는 늘 그렇고, 분필은 엔진이 결을 찍기 전에 저장한 것만 그렇다. */
function drawsRibbon(brush: StudioBrushSnapshot): "always" | "saved" | null {
  const material = materialOf(brush), { brushDynamics } = brush;
  if (resolveStudioDynamicBrushCoverageBudgetContract(material, brushDynamics).specialistCarrier) return "always";
  // 질감 그림을 고른 분필은 다시 촉을 찍는다.
  const isUnion = !studioBrushGrainSamplesImage(brushDynamics.grain) && studioDryMediaUnionRibbonCarrierOwnsMaterial(material, brushDynamics);
  return isUnion ? "saved" : null;
}

/**
 * 한 자리에 찍은 도장으로는 획의 모양이 나오지 않는 키트의 붓. 지그재그는 도장을 좌우로 흔들며 가고, 스파이로의 점은 가는 동안에만 돈다. 방사 붓은
 * 점이 가늘고 성겨서 여러 번 찍어도 거의 듣지 않는다.
 */
const SHAPELESS_AT_REST: ReadonlySet<string> = new Set(["web-zigzag-edge", "web-spiro-orbit", "web-radial-burst"]);

function shapeOf(brush: StudioBrushSnapshot): Shape {
  const { brushId, brushDynamics, enginePrograms, stampTuning } = brush, ribbon = drawsRibbon(brush);
  // 이 붓들은 목록에서부터 촉 그림을 들고 있어도 엔진이 그 그림을 찍지 않는다.
  if (ribbon === "always") return lookalikeShape(brush);
  // 가져온 브러시의 촉이나 작가가 넣은 그림은 어느 엔진으로 그리든 쓴다. 고른 그림 그대로이니 비슷한 모양이라고 하지 않는다.
  if (brushDynamics.tip.alphaMapBase64) return ownShape(brush);
  if (ribbon || isStudioInkwashFluidBrush(brushId) || enginePrograms?.material || SHAPELESS_AT_REST.has(brushId)) return lookalikeShape(brush);
  const kind = resolveStudioStampBrushKind(brushId);
  if (kind) return stampShape(kind, stampTuning, brushId);
  return resolveStudioBrushDynamicsSelectionPresetId(brushId, brushDynamics) ? ownShape(brush) : lookalikeShape(brush);
}

/** 붓의 원 안에 드는 칸들. x, y, away 는 그림의 가운데에서 잰 자리와 거리(칸)다. */
const INSIDE = Array.from({ length: SIDE * SIDE }, (_, index) => {
  const x = index % SIDE - MIDDLE, y = Math.floor(index / SIDE) - MIDDLE;
  return { index, x, y, away: Math.hypot(x, y) };
}).filter(({ away }) => away <= FIT);

/**
 * 원이 브러시의 반지름 radius 배에 놓이게 그린다. 진하기와 그 가운데 가장 진한 값, 가장 먼 보이는 칸까지의 거리(브러시의 반지름 배)를
 * 돌려준다. 원 밖은 붓이 닿지 않는 자리라 보지 않는다. 거기에만 진한 칸이 있으면 붓끝이 통째로 옅어진다.
 */
function draw(at: Shape["at"], radius: number) {
  const values = new Float64Array(SIDE * SIDE), step = radius / FIT;
  let darkest = 0, farthest = 0;
  for (const { index, x, y } of INSIDE) {
    values[index] = at(x * step, y * step);
    darkest = Math.max(darkest, values[index]!);
  }
  for (const { index, away } of INSIDE) if (values[index]! > darkest * FAINTEST) farthest = Math.max(farthest, away);
  return { values, darkest, farthest: farthest * step };
}

/** 붓의 가운데는 그대로 두고, 가장 먼 보이는 칸이 원에 닿게 키우거나 줄인다. 보이는 칸이 없으면 null. */
function bake(shape: Shape): Omit<BrushRetouchTip, "onPaper"> | null {
  const { at, reach, follows = false, degrees = 0, wanderDegrees = 0, lookalike = false } = shape;
  let radius = reach, drawn = draw(at, radius);
  // 가운데가 뾰족한 촉은 크게 그릴수록 더 진한 칸이 나와 보이는 칸이 줄어서, 한 번에 원에 닿지 않는다.
  for (let pass = 0; pass < 4 && drawn.farthest < radius * 0.98; pass += 1) {
    radius = drawn.farthest;
    drawn = draw(at, radius);
  }
  const { values, darkest } = drawn;
  if (!(darkest > 0)) return null;
  const cells = Uint8Array.from(values, (value) => Math.round((value / darkest) * 255));
  return { cells, follows, angle: degrees * RADIANS, wander: wanderDegrees * RADIANS, lookalike };
}

/** 도장마다 종이에 닿는 자리를 셈하며 그리는 브러시 가운데, 볼록한 곳에만 묻는 마른 재료인지. 질감 그림을 고르면 엔진이 종이를 보지 않는다. */
function meetsPaper(brush: StudioBrushSnapshot): boolean {
  const { brushId, brushDynamics } = brush, medium = resolveStudioPaperBrushMedium(brushId);
  return medium !== null && STUDIO_PAPER_MEDIA_INTERACTION_V1[medium].mode === "peak-catch"
    && !studioBrushGrainSamplesImage(brushDynamics.grain) && !drawsRibbon(brush)
    && resolveStudioBrushDynamicsSelectionPresetId(brushId, brushDynamics) !== null;
}

const baked = new WeakMap<StudioBrushSnapshot, BrushRetouchTip | null>();

/** 브러시의 붓끝 그림. 같은 브러시는 한 번만 굽는다. 빈 그림을 가져온 브러시처럼 보이는 것이 없으면 null. */
export function retouchTipOfBrush(brush: StudioBrushSnapshot): BrushRetouchTip | null {
  let tip = baked.get(brush);
  if (tip === undefined) {
    const shape = bake(shapeOf(brush));
    tip = shape && { ...shape, onPaper: meetsPaper(brush) };
    baked.set(brush, tip);
  }
  return tip;
}
