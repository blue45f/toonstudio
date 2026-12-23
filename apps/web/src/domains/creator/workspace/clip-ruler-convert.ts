/**
 * `.clip`의 특수 자를 새 페이지의 자로 바꾼다. 설계 문서 3.27절과 5.5절.
 *
 * 페이지는 원근자 하나(소실점 셋까지)와 고급 자 여럿을 지닌다. CSP의 원근 자 하나를 원근자로 옮기고, 거기 들지 못한 소실점은 방사선 자로,
 * 무한히 먼 소실점은 평행선 자로 옮긴다. CSP의 원근 자는 눈높이와 나란하거나 수직인 선에도 붙는다. 원근자에는 그런 설정이 없어 그 방향으로
 * 아주 먼 소실점을 놓는다.
 *
 * 가져온 자는 모두 꺼 둔다. 켜진 채로 가져오면 처음 긋는 선이 까닭 없이 한쪽으로만 그어진다.
 */
import type { ClipDocumentImportResult } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipPerspectiveRuler, ClipRuler, ClipVanishingPoint } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-rulers";
import {
  createDefaultStudioDrawingAssistDocument,
  normalizeStudioDrawingAssistDocument,
  STUDIO_DRAWING_ASSIST_MAX_VANISHING_POINTS,
  STUDIO_DRAWING_ASSIST_MAX_COORDINATE,
  type StudioDrawingAssistDocument,
} from "../brush/studio-drawing-assist-document";
import { vanishingPointToward } from "../ruler/studio-vanishing-direction";
import type { StudioAdvancedRuler } from "./advanced-ruler-document";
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
  ellipse: "타원 모양의 동심원 자는 가져오지 않아요.",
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

/** 원근자에 놓을 소실점. 획이 붙는 것이 있으면 그것만 놓는다(원근자의 소실점은 모두 붙는다). */
function mainVanishingPoints({ vanishingPoints }: ClipPerspectiveRuler): readonly ClipVanishingPoint[] {
  const snapping = vanishingPoints.filter(({ snaps }) => snaps);
  return (snapping.length > 0 ? snapping : vanishingPoints).slice(0, STUDIO_DRAWING_ASSIST_MAX_VANISHING_POINTS);
}

/** 소실점 말고 획이 붙는 방향. 3점 투시에는 없고, 눈높이와 나란한 방향은 1점 투시에만 있다. */
function eyeLevelDirections({ pointType, eyeLevelAngle, snapsAcrossEyeLevel, snapsAlongEyeLevel }: ClipPerspectiveRuler): readonly number[] {
  return [
    ...(snapsAcrossEyeLevel && pointType !== 3 ? [eyeLevelAngle + 90] : []),
    ...(snapsAlongEyeLevel && pointType === 1 ? [eyeLevelAngle] : []),
  ];
}

const isCircle = (radiusX: number, radiusY: number): boolean => Math.abs(radiusX - radiusY) <= Math.max(Math.abs(radiusX), Math.abs(radiusY)) * CIRCLE_TOLERANCE;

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
        : ruler.kind === "concentric" ? validPoint(ruler) && [ruler.radiusX, ruler.radiusY].every(Number.isFinite)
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
    // 0도 이상 180도 미만으로 적는다. 반올림한 뒤에 한 번 더 접어야 180이 남지 않는다.
    const angleDeg = round(((angle % 180) + 180) % 180) % 180;
    made.push({ from, ruler: { ...base(from, suffix), type: "parallel", angleDeg, originX: center.x, originY: center.y, guideSpacing: GUIDE_SPACING } });
  };

  const main = mainPerspective(document, rulers);
  const points = main === undefined ? [] : mainVanishingPoints(main);
  for (const ruler of rulers) {
    switch (ruler.kind) {
      case "perspective":
        for (const point of ruler.vanishingPoints) {
          if (points.includes(point)) continue;
          if (point.parallelAngle === null) addRadial(ruler, point, " 소실점");
          else addParallel(ruler, point.parallelAngle, " 소실점");
        }
        if (ruler.isDistorted) skip(ruler, CLIP_RULER_SKIP_REASON.distortion);
        break;
      case "parallel":
        addParallel(ruler, ruler.angle);
        break;
      case "radial":
        addRadial(ruler, ruler);
        break;
      case "concentric":
        if (isCircle(ruler.radiusX, ruler.radiusY)) {
          const { x, y } = place(ruler);
          made.push({ from: ruler, ruler: { ...base(ruler, ""), type: "concentric", centerX: x, centerY: y, guideSpacing: GUIDE_SPACING } });
        } else {
          skip(ruler, CLIP_RULER_SKIP_REASON.ellipse);
        }
        break;
      default:
        skip(ruler, CLIP_RULER_SKIP_REASON[ruler.kind]);
    }
  }
  if (main === undefined && made.length === 0) return { drawingAssist: null, skipped };

  const draft = createDefaultStudioDrawingAssistDocument(viewport);
  const horizon = main?.vanishingPoints.find(({ parallelAngle }) => parallelAngle === null);
  const isLevel = main !== undefined && Math.abs(((main.eyeLevelAngle + 90) % 180) - 90) <= LEVEL_TOLERANCE;
  const eyeLevelY = horizon !== undefined && isLevel ? place(horizon).y : null;
  const drawingAssist = normalizeStudioDrawingAssistDocument({
    ...draft,
    perspective: {
      active: false,
      points: main === undefined ? [] : [
        ...points.map((point) => (point.parallelAngle === null ? place(point) : toward(point.parallelAngle))),
        ...eyeLevelDirections(main).map(toward),
      ].slice(0, STUDIO_DRAWING_ASSIST_MAX_VANISHING_POINTS).map((point) => ({ id: createId(), ...point })),
      eyeLevelY,
      lockHorizon: main?.isEyeLevelFixed === true && eyeLevelY !== null,
    },
    advanced: { ...draft.advanced, rulers: numberNames(made.map(({ ruler }) => ruler)) },
  }, viewport);
  // 고급 자는 수와 크기의 한도가 있고, 넘치면 뒤의 것부터 빠진다.
  for (const { from } of made.slice(drawingAssist.advanced.rulers.length)) skip(from, CLIP_RULER_SKIP_REASON.crowded);
  return { drawingAssist, skipped };
}
