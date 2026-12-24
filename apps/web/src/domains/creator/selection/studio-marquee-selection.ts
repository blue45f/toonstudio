/** 선택 도구로 끌어 그린 사각형이나 올가미를 다음 선택으로 바꾼다. */
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import {
  currentSelectionIds, expandSelectionIdsToGroupUnits, planPickedSelection, selectionShapeForIds, type GroupSelectionState,
} from "../workspace/group-selection";

import { studioElementOutline, studioOutlineBounds } from "./studio-element-outline";
import { extendStudioLasso, selectIdsByLasso, studioLassoBounds, type StudioLassoPath } from "./studio-object-lasso";
import { normalizeMarqueeRect, selectIdsByMarquee } from "./studio-object-selection-marquee";

import type { StudioLineMeasurer } from "../lettering/studio-line-layout";
import type { El } from "../studio-element-model";
import type { Rect } from "./studio-object-selection-geometry";

export interface StudioMarqueeStart {
  readonly x: number;
  readonly y: number;
  /** Shift를 누르고 시작했다. 고른 것에 더한다. */
  readonly additive?: boolean;
  /** 올가미로 그리는 길. 없으면 사각형이다. */
  readonly path?: StudioLassoPath;
}

/** 지금까지 그린 자리. 올가미이면 길을 함께 든다. */
export type StudioMarqueeArea = Rect & { readonly path?: StudioLassoPath };

export function followStudioMarquee(start: StudioMarqueeStart, { x, y }: { readonly x: number; readonly y: number }): StudioMarqueeArea {
  if (!start.path) return normalizeMarqueeRect(start.x, start.y, x, y);
  extendStudioLasso(start.path, x, y);
  return { ...studioLassoBounds(start.path), path: start.path };
}

export function planStudioMarqueeSelection({ area, elements, groups, current, additive = false, measurer }: {
  readonly area: StudioMarqueeArea;
  readonly elements: readonly El[];
  readonly groups: LayerGroup[];
  readonly current: GroupSelectionState;
  readonly additive?: boolean;
  readonly measurer: StudioLineMeasurer;
}): GroupSelectionState {
  // 잠긴 요소는 함께 옮기거나 바꿀 수 없다. 눌러서 고를 수는 있다.
  const include = (el: El) => !isEffectivelyHidden(el, groups) && !isEffectivelyLocked(el, groups);
  const outlineOf = (el: El) => studioElementOutline(el, measurer);
  const before = additive ? currentSelectionIds(current) : [];
  if (area.path) {
    const picked = new Set([...before, ...selectIdsByLasso(elements, outlineOf, area.path, include)]);
    // 보이는 것을 모두 둘러싼 그룹은 숨긴 요소까지 한 묶음으로 고른다. 잠긴 요소는 숨겨도 고르지 않는다.
    const membersByGroup = new Map<string, El[]>();
    for (const el of elements) {
      if (el.groupId === undefined) continue;
      const members = membersByGroup.get(el.groupId);
      if (members) members.push(el);
      else membersByGroup.set(el.groupId, [el]);
    }
    for (const { id } of groups) {
      const members = membersByGroup.get(id);
      if (!members) continue;
      const whole = members.some((el) => picked.has(el.id))
        && members.every((el) => !isEffectivelyLocked(el, groups) && (picked.has(el.id) || isEffectivelyHidden(el, groups)));
      if (whole) for (const member of members) picked.add(member.id);
    }
    return planPickedSelection(elements, groups, picked);
  }
  const hitIds = selectIdsByMarquee(elements, (el) => studioOutlineBounds(outlineOf(el)), area, { include });
  const units = new Set([...before, ...expandSelectionIdsToGroupUnits(elements, groups, hitIds, current.activeGroupId)]);
  if (additive && current.activeGroupId !== null) return planPickedSelection(elements, groups, units);
  return { ...selectionShapeForIds(elements.filter(({ id }) => units.has(id)).map(({ id }) => id)), activeGroupId: current.activeGroupId };
}
