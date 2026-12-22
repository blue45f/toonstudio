/**
 * 색이 같은 여러 선을 요소 하나로 묶는다.
 *
 * Studio는 요소마다 화면 노드와 레이어 목록의 줄을 하나씩 둔다. 요소가 수천 개면 획 하나를 긋거나 되돌리는 데 몇 초씩 걸리고, 한 페이지에 1만 개를
 * 넘으면 저장되지 않는다. 그런데 CSP의 벡터 레이어 하나에는 획이 수천 개씩 들어간다.
 *
 * 폭 있는 선은 이웃한 두 점의 원을 감싸는 모양이라, 반지름이 0인 두 점 사이에는 아무것도 그려지지 않는다. 그런 점으로 이으면 떨어진 선 여럿이 요소
 * 하나가 된다. 색이 같은 선끼리는 차례를 바꿔도 그림이 같다. 다 채운 선은 겹쳐도 한 번 칠한 것과 같지만, 반투명한 선은 겹친 곳이 더 진해져야 하므로
 * 서로 닿지 않는 것끼리만 묶는다.
 */
import type { ClipCoveredPiece } from "./clip-art-cover";
import { clipInkRadiusAtDensity, type ClipInk } from "./clip-ink";

type ClipInkPiece = Extract<ClipCoveredPiece, { readonly kind: "ink" }>;

/** 요소 하나에 넣는 점의 수. 더 크면 화면을 다시 그리는 시간이, 더 작으면 요소의 수가 늘어난다. */
export const CLIP_BUNDLE_POINTS = 300;
/** 진하기를 나누는 단계의 수. 한 묶음의 선은 진하기가 같아야 한다. */
const LEVELS = 20;
/** 가장 굵은 자리의 폭이 이 배수(2의 거듭제곱) 안에 있는 선끼리 묶는다. 폭은 가장 굵은 자리에 대한 비율로 적혀 가는 선의 폭이 거칠어진다. */
const WIDTH_CLASS = 4;
/** 반투명한 선이 들어갈 곳을 찾아보는 묶음의 수. */
const OPEN_BUNDLES = 8;
/** 선이 닿는지 볼 때 페이지를 나누는 네모의 한 변(px)과, 이웃한 선과 두는 틈(px). */
const CELL = 2;
const GAP = 0.25;
/** 이보다 많은 네모를 덮는 반투명한 선은 묶지 않는다. */
const MAX_CELLS = 20_000;
const CELL_BIAS = 2 ** 20;

interface Bundle {
  readonly level: number;
  readonly pieces: ClipInkPiece[];
  /** 반투명한 묶음이 덮은 네모. */
  readonly cells: Set<number>;
  points: number;
}

const widestOf = ({ radius }: ClipInk): number => radius.reduce((most, value) => Math.max(most, value), 0);

/** 선이 덮는 네모들. 너무 많으면 null이다. */
function coveredCells({ x, y, radius }: ClipInk): ReadonlySet<number> | null {
  const cells = new Set<number>();
  const cover = (cx: number, cy: number, reach: number): void => {
    const right = Math.floor((cx + reach) / CELL);
    const bottom = Math.floor((cy + reach) / CELL);
    for (let row = Math.floor((cy - reach) / CELL); row <= bottom; row += 1) {
      for (let column = Math.floor((cx - reach) / CELL); column <= right; column += 1) cells.add((row + CELL_BIAS) * 2 * CELL_BIAS + column + CELL_BIAS);
    }
  };
  cover(x[0]!, y[0]!, radius[0]! + GAP);
  for (let index = 1; index < x.length; index += 1) {
    const [x0, y0, r0] = [x[index - 1]!, y[index - 1]!, radius[index - 1]!];
    const [dx, dy, growth] = [x[index]! - x0, y[index]! - y0, radius[index]! - r0];
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(CELL, r0, r0 + growth)));
    for (let step = 1; step <= steps; step += 1) cover(x0 + (dx * step) / steps, y0 + (dy * step) / steps, r0 + (growth * step) / steps + GAP);
    if (cells.size > MAX_CELLS) return null;
  }
  return cells;
}

/** 선들을 반지름이 0인 점으로 잇는다. */
function joinInk({ level, pieces }: Bundle): ClipInkPiece {
  const first = pieces[0]!;
  if (pieces.length === 1) return first;
  const opacity = level / LEVELS;
  const x: number[] = [];
  const y: number[] = [];
  const radius: number[] = [];
  for (const { ink, opacity: own } of pieces) {
    const last = ink.x.length - 1;
    x.push(ink.x[0]!, ...ink.x, ink.x[last]!);
    y.push(ink.y[0]!, ...ink.y, ink.y[last]!);
    radius.push(0, ...ink.radius.map((value) => clipInkRadiusAtDensity(value, own / opacity)), 0);
  }
  return { ...first, ink: { x, y, radius }, opacity };
}

/** 같은 색이 이어지는 선들을 묶는다. */
class ClipInkRun {
  private readonly bundles: Bundle[] = [];
  private readonly open = new Map<string, Bundle[]>();

  constructor(private readonly maxPoints: number) {}

  add(piece: ClipInkPiece): void {
    const level = Math.max(1, Math.round(piece.opacity * LEVELS));
    const cells = level === LEVELS ? new Set<number>() : coveredCells(piece.ink);
    const points = piece.ink.x.length + 2;
    if (cells === null || points > this.maxPoints) {
      this.bundles.push({ level, pieces: [piece], cells: new Set(), points });
      return;
    }
    const key = `${level}/${Math.floor(Math.log2(Math.max(Number.MIN_VALUE, widestOf(piece.ink))) / WIDTH_CLASS)}`;
    const open = this.open.get(key) ?? [];
    this.open.set(key, open);
    const fits = ({ points: used, cells: taken }: Bundle): boolean => {
      if (used + points > this.maxPoints) return false;
      for (const cell of cells) if (taken.has(cell)) return false;
      return true;
    };
    let bundle = open.find(fits);
    if (bundle === undefined) {
      bundle = { level, pieces: [], cells: new Set(), points: 0 };
      this.bundles.push(bundle);
      open.unshift(bundle);
      if (open.length > OPEN_BUNDLES) open.pop();
    }
    bundle.pieces.push(piece);
    bundle.points += points;
    for (const cell of cells) bundle.cells.add(cell);
  }

  pieces(): readonly ClipInkPiece[] {
    return this.bundles.map(joinInk);
  }
}

/** 뒤에 놓이는 것부터 온 조각들에서, 색이 같은 선이 이어지는 곳을 묶는다. 한 묶음의 점은 `maxPoints`개를 넘지 않는다. */
export async function bundleClipInk(pieces: readonly ClipCoveredPiece[], maxPoints: number, pace: () => Promise<void>): Promise<readonly ClipCoveredPiece[]> {
  const bundled: ClipCoveredPiece[] = [];
  let color: string | null = null;
  let run = new ClipInkRun(maxPoints);
  const close = (): void => {
    for (const piece of run.pieces()) bundled.push(piece);
    run = new ClipInkRun(maxPoints);
  };
  for (const piece of pieces) {
    if (piece.kind !== "ink") {
      close();
      bundled.push(piece);
      continue;
    }
    if (piece.color !== color) close();
    color = piece.color;
    run.add(piece);
    await pace();
  }
  close();
  return bundled;
}
