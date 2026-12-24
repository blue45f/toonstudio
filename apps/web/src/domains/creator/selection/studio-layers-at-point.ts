/** 한 자리에 겹쳐 보이는 레이어를 위에서부터 모은다. 말풍선 뒤의 그림이나 그림자 아래의 선화를 숨기지 않고 고를 때 쓴다. */
import { studioStrokeCoversPoint } from "../canvas/studio-skia-document-hit-index";
import { groupOfItem, isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { studioBubbleBody, type StudioBubblePart } from "../lettering/studio-bubble-body";
import { sampleBubblePathDataToPolygon, type BubbleShapeTheme } from "../lettering/studio-bubble-custom-shape";
import { createStudioPanelResolver } from "../workspace/element-geometry";

import { studioElementOutline } from "./studio-element-outline";

import type { StudioLineMeasurer } from "../lettering/studio-line-layout";
import type { El } from "../studio-element-model";

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface StudioLayerAtPoint {
  /** 이 레이어를 고를 때 누른 것으로 볼 요소. 이 자리에서 맨 위에 보이는 것이다. */
  readonly elementId: string;
  /** 그룹에 든 것이면 그 그룹. 한 레이어에 그은 획 여러 개가 줄을 채우지 않게 한 줄로 묶는다. */
  readonly groupId?: string;
  readonly locked: boolean;
}

/** 획이 이만큼 가까우면 눌린 것으로 본다(화면 px). */
const STROKE_REACH_PX = 3;

/** `[x, y, x, y, …]`로 적은 도형 안에 점이 있는지. */
function isInside(points: readonly number[], { x, y }: Point): boolean {
  let inside = false;
  for (let index = 0, before = points.length - 2; index + 1 < points.length; before = index, index += 2) {
    const [ax, ay, bx, by] = [points[index]!, points[index + 1]!, points[before]!, points[before + 1]!];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const isInsidePanel = ({ x, y, width, height, points }: Extract<El, { type: "frame" }>, point: Point): boolean =>
  isInside(points?.length ? points.map((value, index) => value + (index % 2 ? y : x)) : [x, y, x + width, y, x + width, y + height, x, y + height], point);

/** 그린 것이 없는 레이어(지우개 획, 보정)는 여기 있다고 하지 않는다. */
const hasOwnPicture = (element: El): boolean =>
  !(element.type === "adjustment" || (element.type === "draw" && element.mode === "eraser") || (element.type === "image" && element.adjustmentLayer !== undefined));

function bubblePartCovers(part: StudioBubblePart, point: Point): boolean {
  if (part.shape === "ellipse") {
    return part.radiusX > 0 && part.radiusY > 0
      && ((point.x - part.x) / part.radiusX) ** 2 + ((point.y - part.y) / part.radiusY) ** 2 <= 1;
  }
  if (part.shape === "rect") {
    const x = point.x - part.x, y = point.y - part.y;
    if (x < 0 || y < 0 || x > part.width || y > part.height) return false;
    const radius = Math.max(0, Math.min(part.radius, part.width / 2, part.height / 2));
    const cornerX = Math.max(radius - x, x - (part.width - radius), 0);
    const cornerY = Math.max(radius - y, y - (part.height - radius), 0);
    return cornerX ** 2 + cornerY ** 2 <= radius ** 2;
  }
  return isInside(part.shape === "polygon" ? part.points : sampleBubblePathDataToPolygon(part.data), point);
}

function bubbleCovers(element: Extract<El, { type: "bubble" }>, point: Point, theme: BubbleShapeTheme): boolean {
  const angle = -((Number.isFinite(element.rotation) ? element.rotation : 0) * Math.PI / 180);
  const dx = point.x - element.x, dy = point.y - element.y;
  const local = { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) };
  return studioBubbleBody(element, theme).some((part) => bubblePartCovers(part, local));
}

function covers(element: El, point: Point, scale: number, measurer: StudioLineMeasurer, theme: BubbleShapeTheme): boolean {
  if (element.type === "draw") return studioStrokeCoversPoint(element, point, STROKE_REACH_PX / Math.max(Math.abs(scale), 0.001));
  if (element.type === "frame") return isInsidePanel(element, point);
  if (element.type === "bubble") return bubbleCovers(element, point, theme);
  return isInside(studioElementOutline(element, measurer).points, point);
}

export function studioLayersAtPoint({ elements, groups, point, scale, activeGroupId, hiddenIds, isTransparent, measurer, theme = "classic" }: {
  readonly elements: readonly El[];
  readonly groups: LayerGroup[];
  /** 원고 좌표. */
  readonly point: Point;
  /** 화면에 보이는 원고 배율. */
  readonly scale: number;
  /** 들어가 있는 그룹. 그 안의 것은 하나씩 고를 수 있으므로 묶지 않는다. */
  readonly activeGroupId: string | null;
  readonly hiddenIds: ReadonlySet<string>;
  /** 그림의 투명한 곳을 눌렀는지. */
  readonly isTransparent: (element: El) => boolean;
  readonly measurer: StudioLineMeasurer;
  readonly theme?: BubbleShapeTheme;
}): readonly StudioLayerAtPoint[] {
  const panelOf = createStudioPanelResolver(elements);
  const found: StudioLayerAtPoint[] = [];
  const listedGroups = new Set<string>();
  for (const element of elements.toReversed()) {
    const group = groupOfItem(element, groups);
    if (group && listedGroups.has(group.id)) continue;
    if (!hasOwnPicture(element) || element.opacity === 0 || group?.compositePath?.some(({ opacity }) => opacity === 0) || hiddenIds.has(element.id) || isEffectivelyHidden(element, groups)) continue;
    if (!covers(element, point, scale, measurer, theme)) continue;
    // 컷에 잘려 보이지 않는 곳에는 없는 것이다.
    const panel = element.noClip ? null : panelOf(element);
    if ((panel && !isInsidePanel(panel, point)) || (element.type === "image" && isTransparent(element))) continue;
    const asOne = group !== null && group.id !== activeGroupId;
    if (asOne) listedGroups.add(group.id);
    found.push({ elementId: element.id, locked: isEffectivelyLocked(element, groups), ...(asOne ? { groupId: group.id } : {}) });
  }
  return found;
}
