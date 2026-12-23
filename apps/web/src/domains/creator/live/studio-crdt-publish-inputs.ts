/**
 * 발행이 견줄 두 원고에서 실시간 문서에 보낼 값을 꺼낸다.
 *
 * 요소 하나를 보내려면 값을 모두 베끼고 검사해야 한다. 편집은 바뀐 요소만 새 객체로 만들므로, 두 원고에서 같은 객체인 요소는 꺼내지도 검사하지도
 * 않는다. 그래서 편집 한 번은 바뀐 만큼만 걸리고, 보낼 수 없는 요소가 저장본에 있어도 다른 요소의 편집은 막히지 않는다.
 */
import { studioShared3dStageVisibilityOverlayElementIds } from "../workspace/shared-3d-stage-collection";

import { assertId, assertLayerGroupId } from "./studio-crdt-document-helpers";
import { validatePayload } from "./studio-crdt-document-payload";
import { isSameStudioCrdtJson } from "./studio-crdt-json-value";
import {
  studioDrawElementToCrdtStroke,
  studioElementToCrdtSceneElement,
  studioLayerGroupToCrdtGroup,
  studioPageToCrdtPage,
  type StudioCrdtCompatibleDrawElement,
  type StudioCrdtCompatibleElement,
  type StudioCrdtCompatibleLayerGroup,
  type StudioCrdtCompatibleOrderedPage,
} from "./studio-crdt-page-bridge";
import { hasSameStudioCrdtPageMetadata, type StudioCrdtPageMetadata } from "./studio-crdt-page-payload";
import {
  STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION,
  STUDIO_CRDT_PAGE_PAYLOAD_VERSION,
  STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION,
  isStudioCrdtPayloadSceneElementType,
  type StudioCrdtJsonObject,
  type StudioCrdtPayloadSceneElementType,
} from "./studio-crdt-scene-schema";
import { StudioCrdtScenePublishError } from "./studio-crdt-scene-publisher-error";

import type {
  StudioCrdtLayerGroupInput,
  StudioCrdtPageInput,
  StudioCrdtSceneElementInput,
  StudioCrdtStrokeInput,
} from "./studio-crdt-document";

type Page = StudioCrdtCompatibleOrderedPage<StudioCrdtCompatibleElement>;
type Equality = (left: unknown, right: unknown) => boolean;

/** 이번 편집이 건드린 것 하나. */
interface TouchedInput<TInput> {
  readonly id: string;
  readonly next: TInput;
  /** 편집하기 전의 값. 전에 없었거나, 있었지만 보낼 수 없던 값이면 `null`이다. */
  readonly previous: TInput | null;
  /** 편집하기 전 원고에 없었는지. */
  readonly added: boolean;
}

interface PublishInputRules<TSource, TInput> {
  /** 보낼 값을 만들고, 실시간 문서가 받을 때 하는 검사까지 마친다. 문서를 고치던 중에 거절되면 편집의 일부만 상대에게 간다. */
  readonly make: (source: TSource) => TInput;
  /** 보낼 수 없던 것을 지웠다고 적을 때 쓰는 빈 값. */
  readonly empty: (source: TSource) => TInput;
  readonly isSame: (left: TSource, right: TSource, isEqual: Equality) => boolean;
}

/** 원고 하나에서 보낼 수 있는 한 종류. 보낼 값은 처음 물을 때 만든다. */
class PublishInputs<TSource, TInput> {
  private readonly made = new Map<string, TInput>();

  constructor(
    private readonly sources: ReadonlyMap<string, TSource>,
    private readonly rules: PublishInputRules<TSource, TInput>,
  ) {}

  ids(): IterableIterator<string> {
    return this.sources.keys();
  }

  has(id: string): boolean {
    return this.sources.has(id);
  }

  /** 보낼 값. 보낼 수 없는 값이면 까닭을 던진다. */
  get(id: string): TInput {
    const known = this.made.get(id);
    if (known !== undefined) return known;
    const input = this.rules.make(this.source(id));
    this.made.set(id, input);
    return input;
  }

  /** 보낼 값. 원고에 없거나 보낼 수 없으면 `null`이다. 이번 편집이 보내려는 값이 아닐 때만 쓴다. */
  find(id: string): TInput | null {
    try {
      return this.has(id) ? this.get(id) : null;
    } catch {
      return null;
    }
  }

  /** 이 원고에 있다가 지운 것을 적을 값. 보낼 수 없던 것도 지울 수는 있어야 하므로 그때는 빈 값으로 적는다. */
  getForDeletion(id: string): TInput {
    return this.find(id) ?? this.rules.empty(this.source(id));
  }

  /** `previous`에서 이 원고로 오며 건드린 것. `always`에 있으면 건드리지 않았어도 넣는다. 보낼 수 없는 값으로 바꾼 것이 있으면 까닭을 던진다. */
  touchedSince(previous: PublishInputs<TSource, TInput>, always: ReadonlySet<string>): TouchedInput<TInput>[] {
    const touched: TouchedInput<TInput>[] = [];
    for (const [id, source] of this.sources) {
      const before = previous.sources.get(id);
      const isKept = before !== undefined && this.isKept(id, before, source);
      if (isKept && !always.has(id)) continue;
      const next = isKept ? this.find(id) : this.get(id);
      if (next !== null) touched.push({ id, next, previous: previous.find(id), added: before === undefined });
    }
    return touched;
  }

  /** 새 객체로 베끼기만 한 것도 건드리지 않은 것이다. 값까지 견주는 일은 보낼 수 없어서 편집을 막게 될 때만 한다. */
  private isKept(id: string, before: TSource, after: TSource): boolean {
    return this.rules.isSame(before, after, Object.is) || (this.find(id) === null && this.rules.isSame(before, after, isSameStudioCrdtJson));
  }

  private source(id: string): TSource {
    const source = this.sources.get(id);
    if (source === undefined) throw new Error("발행할 원고에 없는 요소예요.");
    return source;
  }
}

/** 편집 앞뒤의 원고에서 꺼낸 같은 종류와, 그 사이에 건드린 것. */
interface PublishTransition<TSource, TInput> {
  readonly previous: PublishInputs<TSource, TInput>;
  readonly next: PublishInputs<TSource, TInput>;
  readonly touched: readonly TouchedInput<TInput>[];
}

function transition<TSource, TInput>(
  previous: PublishInputs<TSource, TInput>, next: PublishInputs<TSource, TInput>, always: ReadonlySet<string> = new Set(),
): PublishTransition<TSource, TInput> {
  return { previous, next, touched: next.touchedSince(previous, always) };
}

interface ElementPlace<TElement> {
  readonly pageId: string;
  readonly element: TElement;
}

const isSamePlace = (left: ElementPlace<unknown>, right: ElementPlace<unknown>, isEqual: Equality): boolean =>
  left.pageId === right.pageId && isEqual(left.element, right.element);

function assertPlace(input: { readonly id: string; readonly pageId: string; readonly layerId: string }, label: string): void {
  assertId(input.id, label);
  assertId(input.pageId, "페이지");
  assertId(input.layerId, "레이어");
}

const isDrawElement = (element: StudioCrdtCompatibleElement): element is StudioCrdtCompatibleDrawElement => element.type === "draw";

export type StudioCrdtDrawTransition = PublishTransition<ElementPlace<StudioCrdtCompatibleDrawElement>, StudioCrdtStrokeInput>;

function drawInputs(pages: readonly Page[]): StudioCrdtDrawTransition["next"] {
  const places = new Map<string, ElementPlace<StudioCrdtCompatibleDrawElement>>();
  for (const { id: pageId, elements } of pages) {
    for (const element of elements) {
      if (!isDrawElement(element)) continue;
      if (places.has(element.id)) throw new StudioCrdtScenePublishError("duplicate-draw-id");
      places.set(element.id, { pageId, element });
    }
  }
  return new PublishInputs(places, {
    make: ({ pageId, element }) => {
      const input = studioDrawElementToCrdtStroke(pageId, element);
      assertPlace(input, "획");
      validatePayload(input.payload, true);
      return input;
    },
    empty: ({ pageId, element: { id } }) => ({
      id, pageId, layerId: "page-root", payload: { version: 1, type: "draw", kind: "freehand", mode: "pen", stroke: "#000000", strokeWidth: 1, points: [0, 0] },
    }),
    isSame: isSamePlace,
  });
}

/** 획. */
export function studioCrdtDrawTransition(previousPages: readonly Page[], nextPages: readonly Page[]): StudioCrdtDrawTransition {
  return transition(drawInputs(previousPages), drawInputs(nextPages));
}

const EMPTY_SCENE_PROPS: Readonly<Record<StudioCrdtPayloadSceneElementType, StudioCrdtJsonObject>> = {
  text: { text: "", x: 0, y: 0, width: 1, fontSize: 1, fill: "#000000", rotation: 0 },
  bubble: { variant: "speech", text: "", x: 0, y: 0, width: 1, height: 1, fill: "#ffffff", textFill: "#000000", rotation: 0 },
  sticker: { text: "", x: 0, y: 0, fontSize: 1, rotation: 0 },
  frame: { x: 0, y: 0, width: 1, height: 1 },
  focusLines: { x: 0, y: 0, width: 1, height: 1, lineCount: 1, innerRadius: 0, outerRadius: 1, stroke: "#000000", strokeWidth: 1, noise: 0, rotation: 0 },
  speedLines: { x: 0, y: 0, width: 1, height: 1, lineCount: 1, direction: "horizontal", stroke: "#000000", strokeWidth: 1, rotation: 0 },
};

export interface StudioCrdtSceneTransition extends PublishTransition<ElementPlace<StudioCrdtCompatibleElement>, StudioCrdtSceneElementInput> {
  /** 공유 3D 무대가 보이고 숨기는 요소. 건드리지 않았어도 무대가 바뀌면 보낼 값이 달라진다. */
  readonly stageOwnedIds: ReadonlySet<string>;
}

function sceneInputs(pages: readonly Page[], stageOwnedIds: Set<string>): StudioCrdtSceneTransition["next"] {
  const places = new Map<string, ElementPlace<StudioCrdtCompatibleElement>>();
  const hiddenByStage = new Set<string>();
  for (const { id: pageId, elements, shared3dStage } of pages) {
    for (const id of studioShared3dStageVisibilityOverlayElementIds(shared3dStage, elements)) {
      hiddenByStage.add(id);
      stageOwnedIds.add(id);
    }
    for (const element of elements) {
      if (isDrawElement(element)) continue;
      if (places.has(element.id)) throw new StudioCrdtScenePublishError("duplicate-scene-element-id");
      places.set(element.id, { pageId, element });
    }
  }
  return new PublishInputs(places, {
    // `hidden` remains the artist-authored visibility scalar. A Shared Stage receipt owns only a
    // derived overlay, so connect/unlink never creates a cross-root LWW race between the element
    // scalar and the remove-wins receipt events.
    make: ({ pageId, element }) => {
      const persistentElement = hiddenByStage.has(element.id) ? { ...element, hidden: false } : element;
      const input = studioElementToCrdtSceneElement(pageId, persistentElement);
      assertPlace(input, "장면 요소");
      return input;
    },
    empty: ({ pageId, element: { id, type } }) => ({
      id, pageId, layerId: "page-root",
      payload: isStudioCrdtPayloadSceneElementType(type)
        ? { version: STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION, type, props: EMPTY_SCENE_PROPS[type] }
        : { version: STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION, type: "reference", props: { elementType: type } },
    }),
    isSame: isSamePlace,
  });
}

/** 획이 아닌 요소. */
export function studioCrdtSceneTransition(previousPages: readonly Page[], nextPages: readonly Page[]): StudioCrdtSceneTransition {
  const stageOwnedIds = new Set<string>();
  const previous = sceneInputs(previousPages, stageOwnedIds), next = sceneInputs(nextPages, stageOwnedIds);
  return { ...transition(previous, next, stageOwnedIds), stageOwnedIds };
}

interface GroupPlace {
  readonly pageId: string;
  readonly group: StudioCrdtCompatibleLayerGroup;
}

export type StudioCrdtLayerGroupTransition = PublishTransition<GroupPlace, StudioCrdtLayerGroupInput>;

const groupKey = (pageId: string, groupId: string): string => JSON.stringify([pageId, groupId]);

function layerGroupInputs(pages: readonly Page[]): StudioCrdtLayerGroupTransition["next"] {
  const places = new Map<string, GroupPlace>();
  for (const { id: pageId, groups } of pages) {
    for (const group of groups ?? []) {
      const key = groupKey(pageId, group.id);
      if (places.has(key)) throw new StudioCrdtScenePublishError("duplicate-layer-group-id");
      places.set(key, { pageId, group });
    }
  }
  return new PublishInputs(places, {
    make: ({ pageId, group }) => {
      assertLayerGroupId(group.id);
      assertId(pageId, "페이지");
      return studioLayerGroupToCrdtGroup(pageId, group);
    },
    empty: ({ pageId, group: { id } }) => ({ id, pageId, payload: { version: STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION, props: { name: "그룹" } } }),
    // 접은 상태는 편집기마다 따로 두고 보내지 않는다.
    isSame: (left, right, isEqual) => isEqual(left.group, right.group) || isEqual({ ...left.group, collapsed: null }, { ...right.group, collapsed: null }),
  });
}

/** 레이어 폴더. `recorded`는 실시간 문서에 이미 적힌 폴더다. 안의 요소가 가리킬 수 있게, 적히지 않은 폴더는 건드리지 않았어도 보낸다. */
export function studioCrdtLayerGroupTransition(
  previousPages: readonly Page[], nextPages: readonly Page[], recorded: readonly { readonly pageId: string; readonly id: string }[],
): StudioCrdtLayerGroupTransition {
  const recordedKeys = new Set(recorded.map(({ pageId, id }) => groupKey(pageId, id)));
  const next = layerGroupInputs(nextPages);
  return transition(layerGroupInputs(previousPages), next, new Set([...next.ids()].filter((key) => !recordedKeys.has(key))));
}

function pageInputs(pages: readonly Page[]): PublishInputs<StudioCrdtPageMetadata, StudioCrdtPageInput> {
  return new PublishInputs<StudioCrdtPageMetadata, StudioCrdtPageInput>(new Map(pages.map((page) => [page.id, page])), {
    make: (page) => {
      assertId(page.id, "페이지");
      return studioPageToCrdtPage(page);
    },
    empty: ({ id }) => ({ id, payload: { version: STUDIO_CRDT_PAGE_PAYLOAD_VERSION, props: { bg: "#ffffff", bgGrad: null, canvasH: 1 } } }),
    isSame: (left, right, isEqual) => left === right || hasSameStudioCrdtPageMetadata(left, right, isEqual),
  });
}

/** 페이지의 배경·크기·이름 같은 정보. 요소와 폴더는 따로 보내므로 견주지 않는다. */
export function studioCrdtPageTransition(previousPages: readonly Page[], nextPages: readonly Page[]): PublishTransition<StudioCrdtPageMetadata, StudioCrdtPageInput> {
  return transition(pageInputs(previousPages), pageInputs(nextPages));
}
