/**
 * 원고 전체에서 실제로 쓴 색과 붓을 모으고, 거의 같은 색을 한 색으로 맞춘다.
 *
 * 색은 획·도형·말풍선·글자·컷에 적힌 값만 센다. 사진 픽셀과 그라데이션·무늬의 색은 세지 않는다.
 * 지우개와 숨긴 레이어(숨긴 폴더 포함)는 뺀다. 추정이나 점수 없이 센 값만 돌려준다.
 */
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { isPageReviewLocked } from "../studio-page-review";
import { computeCiede2000, oklchToCieLab, type CieLabColor } from "../webtoon-continuity-guard/continuity-color-math";
import {
  applyRecolorMappingToElements,
  extractArtworkColorTargetsFromElements,
  hexToOklch,
} from "./studio-recolor-artwork-engine";

import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";

export interface ManuscriptColorUse {
  /** 소문자 `#rrggbb`. */
  readonly hex: string;
  /** 이 색이 적힌 곳의 수. 한 도형의 선과 채우기는 따로 센다. */
  readonly uses: number;
  /** 1부터 시작하는 쪽 번호. */
  readonly pages: readonly number[];
}

export interface ManuscriptBrushWidthUse {
  readonly width: number;
  readonly opacity: number;
  readonly uses: number;
  readonly pages: readonly number[];
}

export interface ManuscriptBrushUse {
  readonly brushId: string;
  /** 그릴 때 기록한 붓 이름. 오래된 획에는 없다. */
  readonly name: string | undefined;
  readonly uses: number;
  readonly widths: readonly ManuscriptBrushWidthUse[];
}

export interface UnifiedManuscriptColors {
  /** 바뀌지 않은 페이지는 받은 객체 그대로다. */
  readonly pages: PageState[];
  /** 색을 바꾼 곳의 수. `ManuscriptColorUse.uses`와 같은 방식으로 센다. */
  readonly changed: number;
  readonly lockedLayers: number;
  readonly lockedPages: number;
}

/** CIEDE2000에서 나란히 놓고 봐야 겨우 구별되는 차이의 위쪽 끝. */
const BARELY_VISIBLE_DIFFERENCE = 2;
/** 명도 가중치는 최대 약 1.75다. 명도가 이보다 벌어진 두 색은 색 차이를 계산하지 않아도 멀다. */
const LIGHTNESS_REACH = BARELY_VISIBLE_DIFFERENCE * 1.75;

function drawnElements(page: PageState): El[] {
  const groups = page.groups ?? [];
  return page.elements.filter((element) =>
    !isEffectivelyHidden(element, groups) && !(element.type === "draw" && element.mode === "eraser"));
}

const elementColors = new WeakMap<El, readonly string[]>();

/** 요소는 고칠 때마다 새 객체가 되므로 읽은 색을 기억해 둔다. 긴 원고에서 획을 더할 때마다 처음부터 세지 않는다. */
function colorsOf(element: El): readonly string[] {
  let colors = elementColors.get(element);
  if (!colors) {
    colors = extractArtworkColorTargetsFromElements([element]).map((target) => target.colorHex);
    elementColors.set(element, colors);
  }
  return colors;
}

function addPage(pages: number[], pageNumber: number): void {
  if (pages.at(-1) !== pageNumber) pages.push(pageNumber);
}

export function readManuscriptColors(pages: readonly PageState[]): ManuscriptColorUse[] {
  const found = new Map<string, { hex: string; uses: number; pages: number[] }>();
  pages.forEach((page, index) => {
    for (const hex of drawnElements(page).flatMap(colorsOf)) {
      const use = found.get(hex) ?? { hex, uses: 0, pages: [] };
      use.uses += 1;
      addPage(use.pages, index + 1);
      found.set(hex, use);
    }
  });
  return [...found.values()].sort((left, right) => right.uses - left.uses || left.hex.localeCompare(right.hex));
}

/**
 * 많이 쓴 색부터 기준으로 삼고, 기준과 거의 같은 색을 그 묶음에 넣는다.
 * 기준하고만 견주므로 조금씩 변하는 색이 줄줄이 이어져 한 묶음이 되지 않는다.
 */
export function findNearlySameColors(colors: readonly ManuscriptColorUse[]): ManuscriptColorUse[][] {
  const groups: { readonly lab: CieLabColor; readonly members: ManuscriptColorUse[] }[] = [];
  for (const color of colors) {
    const lab = oklchToCieLab(hexToOklch(color.hex));
    let nearest: (typeof groups)[number] | undefined;
    let nearestDifference = BARELY_VISIBLE_DIFFERENCE;
    for (const group of groups) {
      if (Math.abs(group.lab.l - lab.l) > LIGHTNESS_REACH) continue;
      const difference = computeCiede2000(group.lab, lab);
      if (difference > nearestDifference || (nearest && difference === nearestDifference)) continue;
      nearest = group;
      nearestDifference = difference;
    }
    if (nearest) nearest.members.push(color);
    else groups.push({ lab, members: [color] });
  }
  return groups.filter((group) => group.members.length > 1).map((group) => group.members);
}

/** 잠근 레이어와 검수로 잠근 페이지는 그대로 두고, 건너뛴 수를 함께 돌려준다. */
export function unifyManuscriptColors(
  pages: readonly PageState[],
  from: readonly string[],
  to: string,
): UnifiedManuscriptColors {
  const colorMap = Object.fromEntries(from.filter((hex) => hex !== to).map((hex) => [hex, to]));
  const oldColorsIn = (element: El) => colorsOf(element).filter((hex) => hex in colorMap).length;
  let changed = 0;
  let lockedLayers = 0;
  let lockedPages = 0;

  const nextPages = pages.map((page) => {
    const targets = new Map(drawnElements(page).map((element) => [element, oldColorsIn(element)] as const).filter(([, count]) => count > 0));
    if (targets.size === 0) return page;
    if (isPageReviewLocked(page.review)) {
      lockedPages += 1;
      return page;
    }
    const groups = page.groups ?? [];
    let pageChanged = false;
    const elements = page.elements.map((element) => {
      const count = targets.get(element);
      if (!count) return element;
      if (isEffectivelyLocked(element, groups)) {
        lockedLayers += 1;
        return element;
      }
      pageChanged = true;
      changed += count;
      return applyRecolorMappingToElements([element], { colorMap }).elements[0] ?? element;
    });
    return pageChanged ? { ...page, elements } : page;
  });
  return { pages: nextPages, changed, lockedLayers, lockedPages };
}

const isBrushStroke = (element: El): element is DrawEl & El =>
  element.type === "draw" && (element.kind ?? "freehand") === "freehand";

export function readManuscriptBrushes(pages: readonly PageState[]): ManuscriptBrushUse[] {
  const found = new Map<string, {
    brushId: string;
    name: string | undefined;
    uses: number;
    widths: Map<string, { width: number; opacity: number; uses: number; pages: number[] }>;
  }>();
  pages.forEach((page, index) => {
    for (const element of drawnElements(page)) {
      if (!isBrushStroke(element)) continue;
      const brushId = element.brushCatalogId ?? element.brush ?? "pen";
      const brush = found.get(brushId) ?? { brushId, name: undefined, uses: 0, widths: new Map() };
      brush.name ??= element.brushCatalogName;
      brush.uses += 1;
      const width = Math.round(element.strokeWidth * 10) / 10;
      const opacity = Math.round((element.opacity ?? 1) * 100) / 100;
      const key = `${width}/${opacity}`;
      const use = brush.widths.get(key) ?? { width, opacity, uses: 0, pages: [] };
      use.uses += 1;
      addPage(use.pages, index + 1);
      brush.widths.set(key, use);
      found.set(brushId, brush);
    }
  });
  return [...found.values()]
    .map((brush) => ({
      ...brush,
      widths: [...brush.widths.values()].sort((left, right) =>
        right.uses - left.uses || right.opacity - left.opacity || left.width - right.width),
    }))
    .sort((left, right) => right.uses - left.uses || left.brushId.localeCompare(right.brushId));
}

/** `[1, 2, 3, 7]` → `1–3, 7`. 오름차순 쪽 번호를 받는다. */
export function formatPageRanges(pages: readonly number[]): string {
  const ranges: [number, number][] = [];
  for (const page of pages) {
    const last = ranges.at(-1);
    if (last && page === last[1] + 1) last[1] = page;
    else ranges.push([page, page]);
  }
  return ranges.map(([start, end]) => (start === end ? `${start}` : `${start}–${end}`)).join(", ");
}
