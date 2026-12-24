/**
 * 필터 대화상자의 캔버스 끌기 조절. Procreate 조정 화면의 "Slide to adjust"(가우시안 흐림은 오른쪽으로 끌면 커지고
 * 왼쪽으로 끌면 작아짐, 모션 흐림은 끄는 방향으로 흐림 방향이 바뀜)에 대응한다.
 *
 * 캔버스 미리보기 구멍 위에서 누른 채 STUDIO_FILTER_CANVAS_SCRUB_THRESHOLD_PX 넘게 움직이면 끌기로 본다. 구멍 너비만큼
 * 가로로 끌면 주 매개변수 범위 전체만큼 바뀐다(누른 때의 값에서 더하거나 뺀다). 모션 블러는 끈 방향이 각도, 끈 거리가
 * 거리다(구멍 너비 = 최대 거리). 주 매개변수는 가우시안 반지름, 모션 블러 거리·각도, 필터 팩의 양 슬라이더이고, 여러
 * 값을 함께 고르는 보정(색조·채도·명도, 밝기·대비, 곡선)은 끌기로 바꾸지 않는다. 화면 방향 기준이라 요소를 돌려 두었으면
 * 모션 블러 방향도 화면 기준이다.
 */
import { isStudioFilterPackDraft, type StudioFilterDraft } from "./studio-filter-menu";
import { studioFilterParamName } from "./studio-filter-names";
import { STUDIO_FILTER_PACK_DEFS, type StudioFilterPackParam } from "./studio-filter-pack";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

/** 누른 뒤 이만큼(CSS px) 넘게 움직여야 끌기다. 그보다 적게 움직이고 떼면 클릭(대화상자 닫기)이다. */
export const STUDIO_FILTER_CANVAS_SCRUB_THRESHOLD_PX = 6;

const GAUSSIAN_RADIUS = { min: 1, max: 40 } as const;
const MOTION_DISTANCE = { min: 1, max: 40 } as const;

/** 끌어서 바꾸는 주 매개변수. 없으면(여러 값을 함께 고르는 보정) null. */
export interface StudioFilterCanvasScrubTarget {
  readonly label: string;
}

type PackSlider = Extract<StudioFilterPackParam, { control: "slider" }>;

/**
 * 팩 필터의 주 매개변수. "양"에 가까운 이름을 이 순서로 찾고(영역 초점·틸트 시프트 블러의 첫 슬라이더는 초점 위치라서),
 * 없으면 첫 슬라이더다.
 */
const PACK_PRIMARY_KEYS = [
  "strength", "intensity", "amount", "maximumBlurRadius", "darkness", "depth", "offset", "level", "radius", "cell",
] as const;

function packPrimarySlider(draft: StudioFilterDraft): PackSlider | null {
  if (!isStudioFilterPackDraft(draft)) return null;
  const sliders = STUDIO_FILTER_PACK_DEFS[draft.kind].params.filter((param): param is PackSlider => param.control === "slider");
  for (const key of PACK_PRIMARY_KEYS) {
    const found = sliders.find((param) => param.key === key);
    if (found) return found;
  }
  return sliders[0] ?? null;
}

export function studioFilterCanvasScrubTarget(draft: StudioFilterDraft): StudioFilterCanvasScrubTarget | null {
  if (draft.kind === "gaussian-blur") return { label: "반지름" };
  if (draft.kind === "motion-blur") return { label: "거리·방향" };
  const slider = packPrimarySlider(draft);
  return slider ? { label: slider.label } : null;
}

function snap(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const stepped = min + Math.round((clamped - min) / step) * step;
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number(Math.min(max, stepped).toFixed(decimals));
}

/**
 * 누른 때의 초안과 그 뒤 끈 거리(dx, dy, CSS px)로 새 초안을 만든다. width 는 캔버스 구멍 너비다. 바꿀 주 매개변수가
 * 없거나 너비가 0 이하면 null.
 */
export function studioFilterCanvasScrubDraft(
  start: StudioFilterDraft,
  dx: number,
  dy: number,
  width: number,
): StudioFilterDraft | null {
  if (!(width > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const fraction = dx / width;
  if (start.kind === "gaussian-blur") {
    const span = GAUSSIAN_RADIUS.max - GAUSSIAN_RADIUS.min;
    return { ...start, radius: snap(start.radius + fraction * span, GAUSSIAN_RADIUS.min, GAUSSIAN_RADIUS.max, 1) };
  }
  if (start.kind === "motion-blur") {
    const span = MOTION_DISTANCE.max - MOTION_DISTANCE.min;
    const distance = snap(MOTION_DISTANCE.min + (Math.hypot(dx, dy) / width) * span, MOTION_DISTANCE.min, MOTION_DISTANCE.max, 1);
    // 커널은 (cos, sin) 방향을 화면처럼 아래가 +y 인 좌표에서 쓴다. -180 은 180 과 같은 방향이라 180 으로 둔다.
    const angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
    return { ...start, distance, angle: angle === -180 ? 180 : angle };
  }
  const slider = packPrimarySlider(start);
  if (!slider || !isStudioFilterPackDraft(start)) return null;
  const current = start.values[slider.key];
  const base = typeof current === "number" && Number.isFinite(current) ? current : slider.min;
  const value = snap(base + fraction * (slider.max - slider.min), slider.min, slider.max, slider.step ?? 1);
  return { ...start, values: { ...start.values, [slider.key]: value } };
}

/** 끄는 동안 캔버스 위에 보일 현재 값(예: "반지름 12px", "거리 20px · 각도 45°"). */
export function studioFilterCanvasScrubReadout(
  draft: StudioFilterDraft,
  bt: (ko: string, en: string) => string = (ko) => ko,
): string | null {
  if (draft.kind === "gaussian-blur") return formatI18nTemplate(bt("반지름 {radius}px", "Radius {radius}px"), { radius: draft.radius });
  if (draft.kind === "motion-blur") {
    return formatI18nTemplate(bt("거리 {distance}px · 각도 {angle}°", "Distance {distance}px · Angle {angle}°"), { distance: draft.distance, angle: draft.angle });
  }
  const slider = packPrimarySlider(draft);
  if (!slider || !isStudioFilterPackDraft(draft)) return null;
  return `${studioFilterParamName(bt, slider.label)} ${String(draft.values[slider.key] ?? slider.min)}${slider.suffix ?? ""}`;
}
