export interface Point { x: number; y: number }
export interface Frame extends Point { width: number; height: number }
export interface Panel { description: string; dialogue: string; frame?: Frame }
export type Stroke = readonly Point[];
export const PAGE_WIDTH = 800;
export const HEIGHT = 1000;
export const PAGE_SIZES = [1, 2, 3, 4, 6, 8];
export const JOINTS: readonly [number, string, string][] = [
  [-1, "골반", "Pelvis"], [0, "가슴", "Chest"], [1, "목", "Neck"], [2, "머리", "Head"],
  [2, "왼 어깨", "Left shoulder"], [4, "왼 팔꿈치", "Left elbow"], [5, "왼 손목", "Left wrist"],
  [2, "오른 어깨", "Right shoulder"], [7, "오른 팔꿈치", "Right elbow"], [8, "오른 손목", "Right wrist"],
  [0, "왼 고관절", "Left hip"], [10, "왼 무릎", "Left knee"], [11, "왼 발목", "Left ankle"],
  [0, "오른 고관절", "Right hip"], [13, "오른 무릎", "Right knee"], [14, "오른 발목", "Right ankle"],
];
interface Pose { name: [string, string]; points: readonly Point[] }
function pose(ko: string, en: string, ...coordinates: number[]): Pose {
  if (coordinates.length !== JOINTS.length * 2) throw Error("관절 좌표 개수가 맞지 않아요.");
  return { name: [ko, en], points: JOINTS.map((_, i) => ({ x: coordinates[i * 2], y: coordinates[i * 2 + 1] })) };
}
export const POSES = [
  pose("서기", "Stand", 500,510, 500,340, 500,218, 500,113, 389,235, 352,380, 346,536, 611,235, 648,380, 654,536, 436,510, 426,712, 398,925, 564,510, 574,712, 602,925),
  pose("걷기", "Walk", 500,502, 522,330, 536,210, 545,112, 448,222, 374,351, 280,473, 606,228, 668,364, 799,432, 452,502, 396,712, 248,866, 551,502, 664,686, 716,894),
  pose("달리기", "Run", 462,514, 551,357, 644,248, 706,158, 577,237, 405,304, 312,450, 682,318, 746,461, 886,338, 396,482, 312,665, 102,635, 516,542, 699,564, 580,777),
  pose("앉기", "Sit", 437,591, 447,428, 445,299, 449,187, 334,314, 361,450, 514,559, 556,304, 624,449, 768,540, 379,597, 524,656, 506,858, 496,581, 701,584, 748,791),
  pose("점프", "Jump", 514,518, 482,350, 470,242, 457,141, 368,247, 247,187, 153,64, 584,229, 684,183, 782,69, 444,518, 309,685, 439,799, 572,504, 749,637, 691,833),
  pose("동작", "Action", 477,489, 512,329, 559,218, 599,126, 443,220, 308,305, 351,425, 658,264, 788,202, 912,139, 426,463, 288,637, 111,759, 520,531, 719,598, 767,810),
  pose("손 흔들기", "Wave", 471,509, 462,346, 457,220, 449,115, 349,237, 299,387, 327,526, 559,225, 716,269, 754,111, 409,512, 397,711, 373,924, 531,507, 563,696, 652,888),
  pose("웅크리기", "Crouch", 446,674, 482,523, 552,409, 630,345, 456,362, 526,494, 651,595, 636,461, 708,580, 810,690, 391,640, 555,554, 451,759, 500,705, 683,635, 574,814),
];

// 부모보다 자식이 뒤에 있으므로 한 번 순회해 같은 가지 전체의 안전 이동 범위를 구한다.
export function moveJoint(points: readonly Point[], joint: number, target: Point): readonly Point[] {
  if (!points[joint] || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return points;
  const moving = new Set([joint]);
  let dx = Math.round(target.x - points[joint].x);
  let dy = Math.round(target.y - points[joint].y);
  for (const [index, [parent]] of JOINTS.entries()) {
    if (moving.has(parent)) moving.add(index);
    if (!moving.has(index)) continue;
    const { x, y } = points[index];
    dx = Math.max(24 - x, Math.min(976 - x, dx));
    dy = Math.max(24 - y, Math.min(976 - y, dy));
  }
  if (!dx && !dy) return points;
  return points.map((point, i) => moving.has(i) ? { x: point.x + dx, y: point.y + dy } : point);
}

export function grid(count: number): Frame[] {
  if (!PAGE_SIZES.includes(count)) return [];
  const cols = count >= 4 ? 2 : 1;
  const rows = count / cols;
  const width = (PAGE_WIDTH - (cols + 1) * 24) / cols;
  const height = (HEIGHT - (rows + 1) * 24) / rows;
  return Array.from({ length: count }, (_, i) => ({
    x: 24 + i % cols * (width + 24), y: 24 + Math.floor(i / cols) * (height + 24), width, height,
  }));
}

export function center(frame: Frame): Point {
  return { x: Math.round(frame.x + frame.width / 2), y: Math.round(frame.y + frame.height / 2) };
}

export function mapPointer(box: Frame, client: Point, width: number): Point | null {
  if (box.width <= 0 || box.height <= 0) return null;
  const x = Math.round((client.x - box.x) * width / box.width);
  const y = Math.round((client.y - box.y) * HEIGHT / box.height);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: Math.max(0, Math.min(width, x)), y: Math.max(0, Math.min(HEIGHT, y)) };
}

export function addStroke(strokes: readonly Stroke[], stroke: Stroke): readonly Stroke[] | null {
  if (strokes.length >= 120 || stroke.length < 2 || stroke.length > 1000
    || strokes.reduce((n, line) => n + line.length, stroke.length) > 12000
    || stroke.some(({ x, y }) => !(x >= 0 && x <= PAGE_WIDTH && y >= 0 && y <= HEIGHT))) return null;
  return [...strokes, stroke];
}

export interface UndoList<T> { current: T; before: T[]; after: T[] }
export function record<T>(history: UndoList<T>, next: T): UndoList<T> {
  if (history.current === next) return history;
  return { current: next, before: [...history.before.slice(-39), history.current], after: [] };
}
export function step<T>(history: UndoList<T>, back: boolean): UndoList<T> {
  const source = back ? history.before : history.after;
  if (!source.length) return history;
  return { current: source[source.length - 1],
    before: back ? source.slice(0, -1) : [...history.before, history.current],
    after: back ? [...history.after, history.current] : source.slice(0, -1) };
}
