/**
 * `.clip`의 특수 자를 새 페이지의 자로 바꾼다. 설계 문서 3.27절과 5.5절.
 *
 * 페이지는 원근자 하나(소실점 셋까지)와 고급 자 여럿을 지닌다. CSP의 원근 자 하나를 원근자로 옮기고, 거기 들지 못한 소실점은 방사선 자로,
 * 무한히 먼 소실점은 평행선 자로 옮긴다. CSP의 원근 자는 눈높이와 나란하거나 수직인 선에도 붙는다. 원근자에는 그런 설정이 없어 그 방향으로
 * 아주 먼 소실점을 놓고, 놓을 자리가 없으면 평행선 자로 옮긴다. 원근 자가 여럿이어도 같은 방향은 한 번만 옮긴다.
 *
 * 가져온 자는 모두 꺼 둔다. 켜진 채로 가져오면 처음 긋는 선이 까닭 없이 한쪽으로만 그어진다.
 */
import type { ClipDocumentImportResult } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipConcentricRuler, ClipPerspectiveRuler, ClipRuler, ClipVanishingPoint } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-rulers";
import {
  createDefaultStudioDrawingAssistDocument,
  normalizeStudioDrawingAssistDocument,
  STUDIO_DRAWING_ASSIST_MAX_VANISHING_POINTS,
  STUDIO_DRAWING_ASSIST_MAX_COORDINATE,
  type StudioDrawingAssistDocument,
} from "../brush/studio-drawing-assist-document";
import { vanishingPointToward } from "../ruler/studio-vanishing-direction";
import { isDistantVanishingPoint } from "../studio-perspective-guide";
import type { StudioAdvancedRuler } from "./advanced-ruler-document";
import type { StudioConcentricEllipse } from "./advanced-ruler-guide-snap";
import type { StudioClipConvertSkipEntry } from "./clip-convert";

export interface StudioClipRulers {
  /** 새 페이지가 지닐 자. 옮긴 자가 없으면 null이다. */
  readonly drawingAssist: StudioDrawingAssistDocument | null;
  readonly skipped: readonly StudioClipConvertSkipEntry[];
}

/** 가져온 자를 어디서 켜는지 알리는 말. */
export const CLIP_RULER_NOTICE = "CSP의 자는 꺼 둔 채로 가져와요. 펜을 고른 뒤 도구 속성의 자·가이드에서 켤 수 있어요.";

export const CLIP_RULER_SKIP_REASON = {
  symmetry: "대칭 자는 가져오지 않아요. 도구 속성의 대칭 자에서 다시 맞춰 주세요.",
  guide: "가이드 자는 가져오지 않아요.",
  curve: "곡선을 따르는 특수 자는 가져오지 않아요.",
  distortion: "원근 자의 어안 왜곡은 빼고 곧은 선으로 가져와요.",
  crowded: "한 페이지에 둘 수 있는 자의 수를 넘어 가져오지 않아요.",
  invalid: "자의 좌표나 각도가 안전한 편집 범위를 벗어나 가져오지 않아요.",
} as const;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** 눈높이가 이만큼(도) 기울 때까지는 수평으로 본다. 원근자의 눈높이는 수평선뿐이다. */
const LEVEL_TOLERANCE = 0.05;
/** 두 반지름이 이 비율 안에서 다르면 원으로 본다. CSP가 저장한 원에도 1만분의 1쯤 차이가 있다. */
const CIRCLE_TOLERANCE = 1e-3;
/** 안내선 사이의 거리. 고급 자를 새로 만들 때의 값과 같다. */
const GUIDE_SPACING = 96;
/** 자 이름에 쓰는 레이어 이름의 최대 길이. 뒤에 소실점과 번호가 붙어도 이름의 한도(80자)를 넘지 않는다. */
const MAX_LAYER_NAME = 60;

/** 페이지에 100분의 1px까지 적는다. -0은 0으로 적는다. */
const round = (value: number): number => Math.round(value * 100) / 100 + 0;
/** 선의 각도를 0도 이상 180도 미만으로 적는다. 반올림한 뒤에 한 번 더 접어야 180이 남지 않는다. */
const lineAngle = (angle: number): number => round(((angle % 180) + 180) % 180) % 180;

function rulerName(layerName: string): string {
  const shown = layerName.replace(/\p{Cc}/gu, "").trim();
  // 길이를 맞추다 반만 남은 글자(서로게이트)는 버린다.
  return shown === "" ? "자" : shown.slice(0, MAX_LAYER_NAME).replace(/[\ud800-\udbff]$/u, "");
}

/** 같은 이름이 여럿이면 번호를 붙인다. */
function numberNames(rulers: readonly StudioAdvancedRuler[]): StudioAdvancedRuler[] {
  const total = new Map<string, number>();
  for (const { name } of rulers) total.set(name, (total.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return rulers.map((ruler) => {
    if (total.get(ruler.name) === 1) return ruler;
    const number = (seen.get(ruler.name) ?? 0) + 1;
    seen.set(ruler.name, number);
    return { ...ruler, name: `${ruler.name} ${number}` };
  });
}

/** 원근자로 옮길 자. 보이는 자, 획이 붙는 자, 위에 있는 자의 차례로 고른다. */
function mainPerspective({ layers }: Pick<ClipDocumentImportResult, "layers">, rulers: readonly ClipRuler[]): ClipPerspectiveRuler | undefined {
  const rank = (ruler: ClipPerspectiveRuler): number => (ruler.isShown && layers[ruler.layerIndex]?.effectiveVisible === true ? 2 : 0) + (ruler.snaps ? 1 : 0);
  return rulers
    .filter((ruler) => ruler.kind === "perspective")
    .filter(({ vanishingPoints }) => vanishingPoints.length > 0)
    .reduce<ClipPerspectiveRuler | undefined>((best, ruler) => (best === undefined || rank(ruler) > rank(best) ? ruler : best), undefined);
}

/**
 * 소실점 말고 획이 붙는 방향을 무한히 먼 소실점으로 적은 것. 3점 투시에는 없고, 눈높이와 나란한 방향은 1점 투시에만 있다. 소실점이 없으면
 * 눈높이도 없다.
 */
function eyeLevelDirections({ pointType, vanishingPoints, eyeLevelAngle, snapsAcrossEyeLevel, snapsAlongEyeLevel }: ClipPerspectiveRuler): readonly ClipVanishingPoint[] {
  if (vanishingPoints.length === 0) return [];
  return [
    ...(snapsAcrossEyeLevel && pointType !== 3 ? [eyeLevelAngle + 90] : []),
    ...(snapsAlongEyeLevel && pointType === 1 ? [eyeLevelAngle] : []),
  ].map((parallelAngle) => ({ x: 0, y: 0, parallelAngle, snaps: true }));
}

/** 원근자에 놓을 소실점과 방향. 획이 붙는 소실점이 있으면 그것만 놓고(원근자의 소실점은 모두 붙는다), 같은 방향은 한 번만 놓는다. */
function mainTargets(ruler: ClipPerspectiveRuler): readonly ClipVanishingPoint[] {
  const snapping = ruler.vanishingPoints.filter(({ snaps }) => snaps);
  const directions = new Set<number>();
  return [...(snapping.length > 0 ? snapping : ruler.vanishingPoints), ...eyeLevelDirections(ruler)].filter(({ parallelAngle }) => {
    if (parallelAngle === null) return true;
    const isRepeated = directions.has(lineAngle(parallelAngle));
    directions.add(lineAngle(parallelAngle));
    return !isRepeated;
  }).slice(0, STUDIO_DRAWING_ASSIST_MAX_VANISHING_POINTS);
}

const isLevel = (angle: number): boolean => Math.abs(((((angle + 90) % 180) + 180) % 180) - 90) <= LEVEL_TOLERANCE;

/** 타원의 모양. 원이면 없다. 획은 시작한 자리를 지나는 타원에 붙으므로 크기는 옮기지 않는다. */
function ellipseShape({ radiusX, radiusY, angle }: ClipConcentricRuler): StudioConcentricEllipse | undefined {
  const [along, across] = [Math.abs(radiusX), Math.abs(radiusY)];
  const [short, long] = [Math.min(along, across), Math.max(along, across)];
  if (long - short <= long * CIRCLE_TOLERANCE) return undefined;
  return { ratio: Math.round((short / long) * 10_000) / 10_000, angleDeg: lineAngle(along >= across ? angle : angle + 90) };
}

export function convertClipRulers(
  document: Pick<ClipDocumentImportResult, "canvas" | "layers" | "rulers">,
  { canvasWidth, createId }: { readonly canvasWidth: number; readonly createId: () => string },
): StudioClipRulers {
  const sourceRulers = document.rulers ?? [];
  const scale = Math.min(1, canvasWidth / Math.max(1, document.canvas.width));
  const viewport = { canvasWidth: document.canvas.width * scale, canvasHeight: document.canvas.height * scale };
  const center = { x: round(viewport.canvasWidth / 2), y: round(viewport.canvasHeight / 2) };
  const place = ({ x, y }: Point): Point => ({ x: round(x * scale), y: round(y * scale) });
  const toward = (angle: number): Point => vanishingPointToward(angle, { width: viewport.canvasWidth, height: viewport.canvasHeight });
  const layerName = ({ layerIndex }: ClipRuler): string => document.layers[layerIndex]?.name ?? "";

  const skipped: StudioClipConvertSkipEntry[] = [];
  const skip = (ruler: ClipRuler, reason: string): void => { skipped.push({ layerName: rulerName(layerName(ruler)), kind: "자", reason }); };
  const validPoint = (point: Point): boolean => {
    const placed = place(point);
    return [placed.x, placed.y].every((value) => Number.isFinite(value) && Math.abs(value) <= STUDIO_DRAWING_ASSIST_MAX_COORDINATE);
  };
  const rulers = sourceRulers.flatMap((ruler): ClipRuler[] => {
    if (ruler.kind === "perspective") {
      if (!Number.isFinite(ruler.eyeLevelAngle)) { skip(ruler, CLIP_RULER_SKIP_REASON.invalid); return []; }
      const vanishingPoints = ruler.vanishingPoints.filter((point) => point.parallelAngle === null ? validPoint(point) : Number.isFinite(point.parallelAngle));
      if (vanishingPoints.length !== ruler.vanishingPoints.length) skip(ruler, CLIP_RULER_SKIP_REASON.invalid);
      return [{ ...ruler, vanishingPoints }];
    }
    const valid = ruler.kind === "parallel" ? Number.isFinite(ruler.angle)
      : ruler.kind === "radial" ? validPoint(ruler)
        : ruler.kind === "concentric" ? validPoint(ruler) && [ruler.radiusX, ruler.radiusY, ellipseShape(ruler)?.angleDeg ?? 0].every(Number.isFinite)
          : true;
    if (!valid) { skip(ruler, CLIP_RULER_SKIP_REASON.invalid); return []; }
    return [ruler];
  });
  const made: { readonly from: ClipRuler; readonly ruler: StudioAdvancedRuler }[] = [];
  const base = (from: ClipRuler, suffix: string) => ({
    id: createId(),
    name: `${rulerName(layerName(from))}${suffix}`,
    enabled: true,
    visible: false,
    scope: { kind: "page" as const, groupId: null },
  });
  const addRadial = (from: ClipRuler, point: Point, suffix = ""): void => {
    const { x, y } = place(point);
    made.push({ from, ruler: { ...base(from, suffix), type: "radial", centerX: x, centerY: y } });
  };
  const addParallel = (from: ClipRuler, angle: number, suffix = ""): void => {
    made.push({ from, ruler: { ...base(from, suffix), type: "parallel", angleDeg: lineAngle(angle), originX: center.x, originY: center.y, guideSpacing: GUIDE_SPACING } });
  };

  const main = mainPerspective(document, rulers);
  const targets = main === undefined ? [] : mainTargets(main);
  const directions = new Set(targets.flatMap(({ parallelAngle }) => (parallelAngle === null ? [] : [lineAngle(parallelAngle)])));
  /** 원근자에 놓지 못한 소실점이나 방향을 고급 자로 옮긴다. */
  const addExtra = (from: ClipPerspectiveRuler, point: ClipVanishingPoint, suffix: string): void => {
    if (point.parallelAngle === null) {
      if (!targets.includes(point)) addRadial(from, point, suffix);
    } else if (!directions.has(lineAngle(point.parallelAngle))) {
      directions.add(lineAngle(point.parallelAngle));
      addParallel(from, point.parallelAngle, suffix);
    }
  };
  for (const ruler of rulers) {
    switch (ruler.kind) {
      case "perspective":
        for (const point of ruler.vanishingPoints) addExtra(ruler, point, " 소실점");
        if (ruler.isDistorted) skip(ruler, CLIP_RULER_SKIP_REASON.distortion);
        break;
      case "parallel":
        addParallel(ruler, ruler.angle);
        break;
      case "radial":
        addRadial(ruler, ruler);
        break;
      case "concentric": {
        const { x, y } = place(ruler);
        const ellipse = ellipseShape(ruler);
        made.push({ from: ruler, ruler: { ...base(ruler, ""), type: "concentric", centerX: x, centerY: y, guideSpacing: GUIDE_SPACING, ...(ellipse ? { ellipse } : {}) } });
        break;
      }
      default:
        skip(ruler, CLIP_RULER_SKIP_REASON[ruler.kind]);
    }
  }
  // 한도를 넘으면 뒤의 것부터 빠진다. 방향은 맨 뒤에 두어 소실점이나 다른 자를 밀어내지 않게 한다.
  for (const ruler of rulers) {
    if (ruler.kind === "perspective") for (const direction of eyeLevelDirections(ruler)) addExtra(ruler, direction, " 방향");
  }
  if (main === undefined && made.length === 0) return { drawingAssist: null, skipped };

  const draft = createDefaultStudioDrawingAssistDocument(viewport);
  const horizon = main?.vanishingPoints.find(({ parallelAngle }) => parallelAngle === null);
  const eyeLevelY = main !== undefined && horizon !== undefined && isLevel(main.eyeLevelAngle) ? place(horizon).y : null;
  /** 눈높이 위의 소실점은 높이를 똑같이 적는다. 0.5px 넘게 다르면 눈높이를 옮길 때 따라오지 않는다. */
  const placeVanishing = (point: ClipVanishingPoint): Point => {
    if (point.parallelAngle !== null) return toward(point.parallelAngle);
    const { x, y } = place(point);
    const isOnEyeLevel = eyeLevelY !== null && horizon !== undefined && isLevel((Math.atan2(point.y - horizon.y, point.x - horizon.x) * 180) / Math.PI);
    return { x, y: isOnEyeLevel ? eyeLevelY : y };
  };
  const placed = targets.map(placeVanishing);
  const drawingAssist = normalizeStudioDrawingAssistDocument({
    ...draft,
    perspective: {
      active: false,
      points: placed.map((point) => ({ id: createId(), ...point })),
      eyeLevelY,
      // 고정하면 어느 소실점을 옮겨도 눈높이로 끌려간다. 눈높이 밖에 있는 소실점이 있으면 고정하지 않는다.
      lockHorizon: main?.isEyeLevelFixed === true && eyeLevelY !== null && placed.every((point) => point.y === eyeLevelY || isDistantVanishingPoint(point)),
    },
    advanced: { ...draft.advanced, rulers: numberNames(made.map(({ ruler }) => ruler)) },
  }, viewport);
  // 고급 자는 수와 크기의 한도가 있고, 넘치면 뒤의 것부터 빠진다.
  for (const { from } of made.slice(drawingAssist.advanced.rulers.length)) skip(from, CLIP_RULER_SKIP_REASON.crowded);
  return { drawingAssist, skipped };
}
