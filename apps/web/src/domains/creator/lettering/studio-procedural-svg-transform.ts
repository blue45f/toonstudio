import type { StudioProceduralSvgMatrix } from "@toonstudio/contracts/studio-procedural-svg";

export interface StudioProceduralSvgViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function readStudioProceduralSvgViewBox(svg: string): StudioProceduralSvgViewBox {
  const root = /^<svg\b[^>]*>/u.exec(svg)?.[0];
  const numbers = root?.match(/\bviewBox="([^"]+)"/u)?.[1]?.trim().split(/[\s,]+/u).map(Number);
  if (!numbers || numbers.length !== 4 || numbers.some((value) => !Number.isFinite(value))) {
    throw new Error("벡터 요소의 출력 영역을 확인할 수 없어요.");
  }
  const [x, y, width, height] = numbers;
  if (x === undefined || y === undefined || width === undefined || height === undefined || width <= 0 || height <= 0) {
    throw new Error("벡터 요소의 출력 크기가 올바르지 않아요.");
  }
  return { x, y, width, height };
}

/** 열벡터 규약: inner를 적용한 뒤 outer를 적용한다. */
export function composeStudioProceduralSvgMatrices(
  outer: StudioProceduralSvgMatrix,
  inner: StudioProceduralSvgMatrix,
): StudioProceduralSvgMatrix {
  const [a, b, c, d, e, f] = outer;
  const [g, h, i, j, k, l] = inner;
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j,
    a * k + c * l + e, b * k + d * l + f];
}

export function studioProceduralSvgPoint(matrix: StudioProceduralSvgMatrix, x: number, y: number): readonly [number, number] {
  return [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
}

export function studioProceduralImageMatrix(
  element: { readonly x: number; readonly y: number; readonly width: number; readonly height: number;
    readonly rotation: number; readonly flipped?: boolean; readonly flippedY?: boolean },
  viewBox: StudioProceduralSvgViewBox,
  intrinsic = { width: viewBox.width, height: viewBox.height },
): StudioProceduralSvgMatrix {
  const radians = element.rotation * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  // SVG 기본 xMidYMid meet의 여백과 이미지 노드의 독립 가로·세로 배율을 모두 반영한다.
  const meet = Math.min(intrinsic.width / viewBox.width, intrinsic.height / viewBox.height);
  const scaleX = element.width / intrinsic.width * (element.flipped ? -1 : 1);
  const scaleY = element.height / intrinsic.height * (element.flippedY ? -1 : 1);
  const sx = meet * scaleX, sy = meet * scaleY;
  const local: StudioProceduralSvgMatrix = [sx, 0, 0, sy,
    (element.flipped ? element.width : 0) + (intrinsic.width - viewBox.width * meet) / 2 * scaleX - viewBox.x * sx,
    (element.flippedY ? element.height : 0) + (intrinsic.height - viewBox.height * meet) / 2 * scaleY - viewBox.y * sy];
  return composeStudioProceduralSvgMatrices([cos, sin, -sin, cos, element.x, element.y], local);
}

const PATH_ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2 };
const COMMAND = /^[MLHVCSQTZmlhvcsqtz]$/u;
const TOKEN = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/gu;

function transformedPair(matrix: StudioProceduralSvgMatrix, x: number, y: number): string {
  return studioProceduralSvgPoint(matrix, x, y).map((value) => {
    if (!Number.isFinite(value) || Math.abs(value) > 1_000_000) throw new Error("병합할 말풍선의 좌표 범위를 벗어났어요.");
    return String(Number(value.toFixed(6)));
  }).join(" ");
}

/** Paper parse가 arc를 베지어로 바꾼 경로만 받는다. 상대 명령·복수 폐곡선을 보존한다. */
export function transformStudioProceduralSvgPath(path: string, matrix: StudioProceduralSvgMatrix): string {
  const tokens: string[] = [];
  let end = 0;
  for (const match of path.matchAll(TOKEN)) {
    if (!/^[\s,]*$/u.test(path.slice(end, match.index))) throw new Error("벡터 경로를 읽을 수 없어요.");
    tokens.push(match[0]);
    end = match.index + match[0].length;
  }
  if (!/^[\s,]*$/u.test(path.slice(end)) || tokens.length === 0) throw new Error("벡터 경로가 비어 있거나 올바르지 않아요.");
  const output: string[] = [];
  let index = 0, command = "", previous = "", x = 0, y = 0, startX = 0, startY = 0;
  let controlX = 0, controlY = 0;
  const pair = (px: number, py: number) => transformedPair(matrix, px, py);
  while (index < tokens.length) {
    const token = tokens[index];
    if (token && COMMAND.test(token)) { command = token; index += 1; }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    if (upper === "Z") {
      output.push("Z"); x = startX; y = startY; previous = "Z"; command = "";
      continue;
    }
    const count = PATH_ARITY[upper];
    if (!count || index + count > tokens.length) throw new Error("지원하지 않는 벡터 경로 명령이에요.");
    const values = tokens.slice(index, index + count).map(Number);
    if (values.some((value) => !Number.isFinite(value))) throw new Error("벡터 경로의 좌표가 올바르지 않아요.");
    index += count;
    const coordinate = (position: number, axis: "x" | "y") => {
      const value = values[position];
      if (value === undefined) throw new Error("벡터 경로의 좌표가 누락됐어요.");
      return value + (relative ? axis === "x" ? x : y : 0);
    };
    if (upper === "M" || upper === "L") {
      const nextX = coordinate(0, "x"), nextY = coordinate(1, "y");
      output.push(`${upper} ${pair(nextX, nextY)}`);
      x = nextX; y = nextY;
      if (upper === "M") { startX = x; startY = y; command = relative ? "l" : "L"; }
    } else if (upper === "H" || upper === "V") {
      if (upper === "H") x = coordinate(0, "x"); else y = coordinate(0, "y");
      output.push(`L ${pair(x, y)}`);
    } else if (upper === "C" || upper === "S") {
      const smooth = upper === "S";
      const c1x = smooth ? (previous === "C" || previous === "S" ? 2 * x - controlX : x) : coordinate(0, "x");
      const c1y = smooth ? (previous === "C" || previous === "S" ? 2 * y - controlY : y) : coordinate(1, "y");
      const c2x = coordinate(smooth ? 0 : 2, "x"), c2y = coordinate(smooth ? 1 : 3, "y");
      const nextX = coordinate(smooth ? 2 : 4, "x"), nextY = coordinate(smooth ? 3 : 5, "y");
      output.push(`C ${pair(c1x, c1y)} ${pair(c2x, c2y)} ${pair(nextX, nextY)}`);
      controlX = c2x; controlY = c2y; x = nextX; y = nextY;
    } else {
      const smooth = upper === "T";
      const cx = smooth ? (previous === "Q" || previous === "T" ? 2 * x - controlX : x) : coordinate(0, "x");
      const cy = smooth ? (previous === "Q" || previous === "T" ? 2 * y - controlY : y) : coordinate(1, "y");
      const nextX = coordinate(smooth ? 0 : 2, "x"), nextY = coordinate(smooth ? 1 : 3, "y");
      output.push(`Q ${pair(cx, cy)} ${pair(nextX, nextY)}`);
      controlX = cx; controlY = cy; x = nextX; y = nextY;
    }
    previous = upper;
  }
  return output.join(" ");
}
