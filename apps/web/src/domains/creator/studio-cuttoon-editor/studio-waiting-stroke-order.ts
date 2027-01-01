import { studioErasedLayerPatch } from "../layer/studio-layer-erase-scope";

import type { LayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";
import type { StudioStrokeOnlyGenerations } from "../workspace/editor-scope";

type Patch = Partial<Omit<PageState, "id" | "elements">>;
interface StrokeBatch { readonly pageId: string; readonly strokes: readonly DrawEl[] }

interface StudioDocumentAccess { readonly documentGeneration: number; readonly strokesOnly?: StudioStrokeOnlyGenerations }

interface StudioDocumentCommits<PageOptions, Batch> {
  readonly commit: (next: El[], patch?: Patch, pageId?: string, reportRejection?: import("../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter) => boolean;
  readonly commitCoalesced: (next: El[], key: string, patch?: Partial<Pick<PageState, "canvasH">>) => void;
  readonly commitPages: (next: PageState[], options?: PageOptions) => boolean;
  readonly expandDeferredStrokeCommitHistory: (batch: Batch) => void;
}

export interface StudioWaitingStrokePorts {
  readonly pendingStrokeCommitsRef: { readonly current: StrokeBatch | null };
  readonly flushPendingStrokeCommitsRef: { readonly current: () => boolean };
  readonly drawingRef: { readonly current: unknown };
  readonly pagesHistoryRef: object;
  readonly currentPageIdRef: { readonly current: string };
  readonly documentSaveInFlightRef: { readonly current: boolean };
  readonly collaborationAccessRef: { current: StudioDocumentAccess };
  readonly activePageId: string;
  readonly pageEditLocked: boolean;
  /** 마스터 편집은 페이지 기록에 남지 않아 페이지의 획과 순서를 다툴 일이 없다. */
  readonly masterEditMode: boolean;
  readonly readPages: () => readonly PageState[];
  /** 이 렌더가 그린 원고. 여기에 없는 획은 이 렌더의 편집이 모르는 획이다. */
  readonly renderedPages: readonly PageState[];
}

/** 원고에 들어간 획의 id. 원고 기록마다 하나씩 두어 모든 렌더의 편집이 함께 본다. */
const settledStrokeIds = new WeakMap<object, Set<string>>();

/** `next`가 `before`를 그대로 두고 획만 더한 것이면 더한 획을, 아니면 null을 돌려준다. */
function addedStudioStrokes(before: readonly El[], next: readonly El[]): DrawEl[] | null {
  const strokes: DrawEl[] = [];
  let kept = 0;
  for (const element of next) {
    if (element === before[kept]) kept += 1;
    else if (element.type === "draw") strokes.push(element);
    else return null;
  }
  return kept === before.length && strokes.length > 0 ? strokes : null;
}

/** 원고 전체에서 한 페이지에 획이 더해지고, 지우개가 만든 폴더 말고는 달라진 것이 없는지 본다. */
export function onlyStudioStrokesAdded(before: readonly PageState[] | undefined, after: readonly PageState[] | undefined, pageId: string): boolean {
  if (!before || !after) return false;
  return before.length === after.length && before.every((page, index) => {
    const next = after[index]!;
    if (page === next) return true;
    const strokes = page.id === pageId ? addedStudioStrokes(page.elements, next.elements) : null;
    if (!strokes) return false;
    const expectedGroups = studioErasedLayerPatch(page.groups, page.elements, strokes)?.groups ?? page.groups;
    // The sole authorized group change is the deterministic first-erase folder, never arbitrary lock/name/visibility edits.
    if (expectedGroups !== next.groups && JSON.stringify(expectedGroups) !== JSON.stringify(next.groups)) return false;
    return [...new Set([...Object.keys(page), ...Object.keys(next)])].every((key) => key === "elements" || key === "groups"
        || page[key as keyof PageState] === next[key as keyof PageState]);
  });
}

/**
 * 획이 빠진 목록으로 만든 편집(`next`)에, 이미 확정한 획(`strokes`)을 원고(`current`)에서의 순서대로 돌려놓는다.
 * 원고에서 획보다 아래에 있던 것들의 바로 위에 두므로, 편집이 맨 위에 새로 얹은 것은 획보다 위에 남는다.
 * 획 아래에 있던 것을 새것으로 바꾼 편집(컷 나누기)이면 새것도 획 아래다. 위에 두면 나눈 컷이 획을 가린다.
 */
export function carryStudioSettledStrokes(
  next: El[], current: readonly El[], strokes: readonly DrawEl[],
): El[] {
  const known = new Set(next.map(({ id }) => id));
  const missing = new Set(strokes.map(({ id }) => id).filter((id) => !known.has(id)));
  if (missing.size === 0) return next;
  const rank = new Map(current.map(({ id }, index) => [id, index]));
  const carried = [...next];
  const replacedBelow = current.findIndex(({ id }) => !known.has(id) && !missing.has(id));
  current.forEach((stroke, index) => {
    if (!missing.has(stroke.id)) return;
    const under = carried.findLastIndex(({ id }) => (rank.get(id) ?? Infinity) < index);
    const over = carried.findIndex(({ id }) => (rank.get(id) ?? -1) > index);
    const at = replacedBelow >= 0 && replacedBelow < index
      ? over > under ? over : carried.length
      : under >= 0 ? under + 1 : Math.max(0, over);
    carried.splice(at, 0, stroke);
  });
  return carried;
}

/**
 * 획은 잇달아 그릴 때 느려지지 않도록 손을 멈춘 뒤에야 원고에 들어간다. 그 사이에 들어온 편집이 획을 앞지르면
 * 되돌리기가 나중 것이 아니라 획을 먼저 지우고, 겹치는 순서도 뒤집힌다. 그래서 기다리던 획을 먼저 넣고 편집을 얹는다.
 *
 * 렌더마다 하나씩 만든다. 그림을 읽느라 늦게 끝난 편집은 옛 렌더의 목록으로 계산하므로, 그 렌더에 없던 획이 그사이
 * 원고에 들어갔으면 돌려놓는다. 렌더에 있던 획이 빠졌다면 지운 것이니 되살리지 않는다.
 */
export function createStudioWaitingStrokeOrder(ports: StudioWaitingStrokePorts) {
  const settled = settledStrokeIds.get(ports.pagesHistoryRef) ?? new Set<string>();
  settledStrokeIds.set(ports.pagesHistoryRef, settled);
  const note = ({ strokes }: Pick<StrokeBatch, "strokes">): void => strokes.forEach(({ id }) => settled.add(id));

  /** `access` 뒤로 원고에 획만 더해졌음을 적어, 그림을 읽는 중인 작업이 낡은 것으로 몰리지 않게 한다. */
  function keepAcrossStrokes({ documentGeneration, strokesOnly }: StudioDocumentAccess): void {
    const latest = ports.collaborationAccessRef.current;
    const from = strokesOnly && strokesOnly.to === documentGeneration ? strokesOnly.from : documentGeneration;
    ports.collaborationAccessRef.current = { ...latest, strokesOnly: { from, to: latest.documentGeneration } };
  }
  function settle(): void {
    if (ports.masterEditMode) return;
    const batch = ports.pendingStrokeCommitsRef.current;
    // 지금 긋고 있는 동안에는 앞선 획도 건드리지 않는다. 확정하지 못한 획은 그대로 남아 나중에 다시 들어간다.
    if (!batch || ports.drawingRef.current) return;
    // 편집도 획도 거절될 때다. 넣어 보면 재시도 횟수만 닳아, 잠금이 풀린 뒤 획이 저절로 들어가지 못한다.
    if (ports.documentSaveInFlightRef.current || ports.pageEditLocked) return;
    if (ports.flushPendingStrokeCommitsRef.current() && ports.pendingStrokeCommitsRef.current !== batch) note(batch);
  }
  function carry(next: El[], pageId: string, groups?: LayerGroup[]): { elements: El[]; groups?: LayerGroup[] } {
    const current = settled.size > 0 ? ports.readPages().find(({ id }) => id === pageId)?.elements : undefined;
    const rendered = ports.renderedPages.find(({ id }) => id === pageId)?.elements;
    if (!current || !rendered || current === rendered) return { elements: next, groups };
    const seen = new Set(rendered.map(({ id }) => id));
    const strokes = current.filter((element): element is DrawEl => element.type === "draw" && settled.has(element.id) && !seen.has(element.id));
    if (strokes.length === 0) return { elements: next, groups };
    const elements = carryStudioSettledStrokes(next, current, strokes);
    if (elements === next) return { elements, groups };
    // 옛 그룹 목록에는 첫 지우개 획이 만든 폴더가 없다. 빠지면 지우개가 아래 레이어까지 지운다.
    const ids = new Set(strokes.map(({ id }) => id));
    const erased = groups && studioErasedLayerPatch(groups, current.filter(({ id }) => !ids.has(id)), strokes);
    return { elements, groups: erased?.groups ?? groups };
  }

  return {
    note,
    /** `dropFrom`을 주면, 그 목록과 견주어 편집이 손댄 페이지에는 획을 돌려놓지 않는다(페이지 비우기). */
    carryPages(next: PageState[], dropFrom?: readonly PageState[]): PageState[] {
      if (settled.size === 0) return next;
      return next.map((page) => {
        if (dropFrom && dropFrom.find(({ id }) => id === page.id)?.elements !== page.elements) return page;
        const { elements, groups } = carry(page.elements, page.id, page.groups);
        return elements === page.elements ? page : { ...page, elements, ...(groups === page.groups ? {} : { groups }) };
      });
    },
    /** `commitPages`는 거절할 편집을 획보다 먼저 가려내야 해서 스스로 획을 넣는다. */
    inOrder<PageOptions, Batch>(commits: StudioDocumentCommits<PageOptions, Batch>): StudioDocumentCommits<PageOptions, Batch> {
      return {
        commit: (next, patch, pageId, reportRejection) => {
          settle();
          if (ports.masterEditMode) return (reportRejection ? commits.commit(next, patch, pageId, reportRejection) : commits.commit(next, patch, pageId));
          const { elements, groups } = carry(next, pageId ?? ports.activePageId, patch?.groups);
          const target = pageId ?? ports.activePageId;
          const before = ports.readPages();
          const strokes = addedStudioStrokes(before.find(({ id }) => id === target)?.elements ?? [], elements);
          const access = ports.collaborationAccessRef.current;
          if (!(reportRejection ? commits.commit(elements, groups === patch?.groups ? patch : { ...patch, groups }, pageId, reportRejection) : commits.commit(elements, groups === patch?.groups ? patch : { ...patch, groups }, pageId))) return false;
          if (!strokes) return true;
          note({ strokes });
          if (onlyStudioStrokesAdded(before, ports.readPages(), target)) keepAcrossStrokes(access);
          return true;
        },
        commitCoalesced: (next, key, patch) => {
          settle();
          commits.commitCoalesced(ports.masterEditMode ? next : carry(next, ports.currentPageIdRef.current || ports.activePageId).elements, key, patch);
        },
        commitPages: commits.commitPages,
        // 한 번에 넣은 획을 획마다 한 단계로 펼칠 때도 세대가 오르지만 원고의 내용은 그대로다.
        expandDeferredStrokeCommitHistory: (batch) => {
          const access = ports.collaborationAccessRef.current;
          commits.expandDeferredStrokeCommitHistory(batch);
          keepAcrossStrokes(access);
        },
      };
    },
  };
}
