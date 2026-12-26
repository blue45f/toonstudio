export interface GuidePoint {
  readonly x: number;
  readonly y: number;
}

export type PerspectiveKind = "one-point" | "two-point" | "three-point";

export type PerspectiveAuxiliaryGuideKind = "none" | "concentric" | "radial" | "curvilinear";

export interface PerspectiveGuide {
  readonly kind: PerspectiveKind;
  /** 지평선 기울기(라디안). 보통 0. */
  readonly horizonAngle: number;
  /**
   * 좌/우/수직 소실점. kind에 따라 없는 항목은 undefined.
   * one-point 에서는 left 가 중앙 소실점을 담는다(초안 호환).
   */
  readonly left?: GuidePoint;
  readonly right?: GuidePoint;
  readonly vertical?: GuidePoint;
  readonly auxiliaryKind?: PerspectiveAuxiliaryGuideKind;
  /** 두 소실점을 지나는 원호 보조선. */
  readonly curveFamily?: boolean;
}

export interface GuideLine {
  readonly from: GuidePoint;
  readonly to: GuidePoint;
  /**
   * 어느 소실점 계열의 선인지 (스냅·표시 그룹용).
   * "auxiliary" 는 소실점과 무관한 보조 격자(동심원·방사) 전용이다 —
   * 펜 스냅 세션(studio-perspective-pen-snap)은 소실점 패밀리만 확정
   * 대상으로 삼으므로 보조 선이 스냅 방향을 바꾸지 않는다.
   */
  readonly family: "left" | "right" | "vertical" | "horizon" | "auxiliary";
}

/** 가이드가 가진 소실점을 [left, right, vertical] 순서로 돌려준다. */
export function perspectiveVanishingPoints(
  guide: PerspectiveGuide,
): GuidePoint[] {
  const points: GuidePoint[] = [];
  if (guide.left) points.push(guide.left);
  if (guide.right) points.push(guide.right);
  if (guide.vertical) points.push(guide.vertical);
  return points;
}

/**
 * 직선 세그먼트를 캔버스 직사각형 [0,w]×[0,h] 로 자른다(Liang–Barsky).
 * 완전히 밖에 있거나 길이가 0에 가까우면 null.
 */
export function clipGuideLineToCanvas(
  line: GuideLine,
  canvas: { readonly width: number; readonly height: number },
): GuideLine | null {
  const { width, height } = canvas;
  if (!(width > 0) || !(height > 0)) return null;
  const dx = line.to.x - line.from.x;
  const dy = line.to.y - line.from.y;
  let t0 = 0;
  let t1 = 1;
  // p·t <= q 형태의 네 경계
  const edges: Array<[number, number]> = [
    [-dx, line.from.x],
    [dx, width - line.from.x],
    [-dy, line.from.y],
    [dy, height - line.from.y],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  const from = { x: line.from.x + dx * t0, y: line.from.y + dy * t0 };
  const to = { x: line.from.x + dx * t1, y: line.from.y + dy * t1 };
  if (Math.hypot(to.x - from.x, to.y - from.y) < 1e-9) return null;
  return { from, to, family: line.family };
}

const AUXILIARY_CIRCLE_SIDES = 48;

/**
 * 보조 격자 세그먼트(전부 family="auxiliary", 캔버스로 잘림).
 * - concentric: 중심 기준 동심원을 다각형 근사로 그린다. 피쉬아이
 *   구도의 동심 가이드나 원형 구도 잡기에 쓴다.
 * - radial: 중심에서 방사하는 직선들. 방사 구도·대칭 축 확인용.
 * kind="none" 이거나 캔버스가 유효하지 않으면 빈 배열이다.
 */
export function buildPerspectiveAuxiliarySegments(input: {
  readonly canvas: { readonly width: number; readonly height: number };
  readonly kind: PerspectiveAuxiliaryGuideKind;
  readonly center?: GuidePoint;
  /** 동심원 링 수. 기본 4, 1–8. */
  readonly rings?: number;
  readonly ringStep?: number;
  /** 방사 스포크 수. 기본 12, 3–36. */
  readonly spokes?: number;
}): GuideLine[] {
  const { canvas, kind } = input;
  if (kind === "none" || kind === "curvilinear") return [];
  if (!(canvas.width > 0) || !(canvas.height > 0)) return [];
  const center = input.center ?? {
    x: canvas.width / 2,
    y: canvas.height / 2,
  };
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return [];
  const segments: GuideLine[] = [];
  const pushClipped = (line: GuideLine): void => {
    const clipped = clipGuideLineToCanvas(line, canvas);
    if (clipped) segments.push(clipped);
  };

  if (kind === "concentric") {
    const rings = Math.max(1, Math.min(8, Math.round(input.rings ?? 4)));
    const step = input.ringStep && input.ringStep > 0
      ? input.ringStep
      : Math.max(canvas.width, canvas.height) / (rings + 1);
    for (let ring = 1; ring <= rings; ring += 1) {
      const radius = step * ring;
      let prev: GuidePoint = {
        x: center.x + radius,
        y: center.y,
      };
      for (let i = 1; i <= AUXILIARY_CIRCLE_SIDES; i += 1) {
        const angle = (i / AUXILIARY_CIRCLE_SIDES) * Math.PI * 2;
        const next: GuidePoint = {
          x: center.x + radius * Math.cos(angle),
          y: center.y + radius * Math.sin(angle),
        };
        pushClipped({ from: prev, to: next, family: "auxiliary" });
        prev = next;
      }
    }
    return segments;
  }

  // radial
  const spokes = Math.max(3, Math.min(36, Math.round(input.spokes ?? 12)));
  const reach = Math.hypot(canvas.width, canvas.height);
  for (let i = 0; i < spokes; i += 1) {
    const angle = (i / spokes) * Math.PI;
    const dx = Math.cos(angle) * reach;
    const dy = Math.sin(angle) * reach;
    pushClipped({
      from: { x: center.x - dx, y: center.y - dy },
      to: { x: center.x + dx, y: center.y + dy },
      family: "auxiliary",
    });
  }
  return segments;
}
