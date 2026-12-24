import type { StudioCompositeFolder } from "./studio-composite-folder";

/** 클리핑을 적는 칸. 저장본에서 읽은 값은 검사하지 않은 채로 온다. */
export interface StudioClipFields {
  readonly type?: unknown;
  readonly clipBelow?: unknown;
  readonly clipToBelow?: unknown;
  readonly adjustmentLayer?: unknown;
}

/** 요소가 아래 레이어의 모양으로 잘리는지. 그리는 쪽, 화면의 켜짐 표시, 공개 원고를 나누는 쪽이 같은 답을 쓴다. */
export function isStudioElementClipped({ type, clipBelow, clipToBelow, adjustmentLayer }: StudioClipFields): boolean {
  if (type === "adjustment") return clipToBelow === true;
  if (type === "image" && clipBelow === undefined) {
    return typeof adjustmentLayer === "object" && adjustmentLayer !== null && "scope" in adjustmentLayer && adjustmentLayer.scope === "clip-previous";
  }
  return clipBelow === true;
}

/** 클리핑 묶음과 합성 폴더를 셀 때 보는 요소의 칸. */
export interface StudioClipRunItem {
  /** 아래 기준의 알파로 잘리는 요소인지(`clipBelow`, 문서 조정 레이어는 `clipToBelow`). */
  readonly clipped: boolean;
  /** 속한 그룹. 그룹 밖이면 null. */
  readonly groupId: string | null;
  /** 요소를 담은 합성 폴더. 바깥부터 적는다. */
  readonly folders?: readonly StudioCompositeFolder[] | undefined;
}

interface StudioClipLinks {
  /** 이 그림을 자르는 기준. 클리핑하지 않거나 기준이 없으면 null이다. */
  readonly base: StudioClipNode | null;
  /** 같은 단계에서 바로 아래에 놓인 것. */
  readonly below: StudioClipNode | null;
  /** 이것을 담은 합성 폴더. */
  readonly parent: StudioClipFolderNode | null;
}

/** 요소 하나. `index`는 칠하는 순서의 위치다. */
export interface StudioClipItemNode extends StudioClipLinks {
  readonly kind: "item";
  readonly index: number;
}

/** 내용을 한 장으로 합치는 폴더 하나. `first`부터 `last`까지의 요소가 모두 이 안에 있다. */
export interface StudioClipFolderNode extends StudioClipLinks {
  readonly kind: "folder";
  readonly folder: StudioCompositeFolder;
  readonly children: readonly StudioClipNode[];
  readonly first: number;
  readonly last: number;
}

export type StudioClipNode = StudioClipItemNode | StudioClipFolderNode;

export interface StudioClipTree {
  /** 합성 폴더 밖에 놓인 것. 맨 아래부터다. */
  readonly roots: readonly StudioClipNode[];
  /** 요소의 위치로 찾는 요소 노드. */
  readonly items: readonly StudioClipItemNode[];
}

/** 만드는 동안에는 품은 것과 끝나는 자리가 늘어난다. */
interface OpenFolder extends StudioClipFolderNode {
  readonly children: StudioClipNode[];
  last: number;
}

/**
 * 요소를 합성 폴더에 나눠 담고, 무엇이 무엇을 자르는지 센다(칠하는 순서, 맨 아래가 0).
 *
 * 잇달아 놓인 클리핑 요소는 한 묶음이고, 모두 묶음 바로 아래에 있는 것의 알파로 잘린다. PSD와 클립 스튜디오도 이렇게 자른다. 바로 아래 요소만 보면
 * 묶음의 둘째 요소부터 앞 요소의 그림 안으로 잘린다. 기준은 요소일 수도, 폴더를 합친 한 장일 수도 있다. 폴더 안에 든 것은 폴더 밖의 것을 기준으로
 * 삼지 않는다.
 *
 * 합성 폴더 밖에서는 묶음이 그룹 경계를 넘지 않으므로, 다른 그룹의 클리핑 요소가 바로 아래에 있으면 그 요소가 기준이다. 폴더에는 이 규칙을 쓰지 않는다.
 * 클립 스튜디오의 한 폴더에 든 레이어도 그 사이에 폴더가 끼면 여러 그룹으로 나뉘어 적히기 때문이다.
 */
export function studioClipTree(items: readonly StudioClipRunItem[]): StudioClipTree {
  const roots: StudioClipNode[] = [];
  const nodes: StudioClipItemNode[] = [];
  const open: OpenFolder[] = [];

  const linksOf = (clipped: boolean, groupId?: string | null): StudioClipLinks => {
    const parent = open.at(-1) ?? null;
    const below = (parent?.children ?? roots).at(-1) ?? null;
    if (!clipped || below === null) return { parent, below, base: null };
    const belowClipped = below.kind === "item" ? items[below.index]?.clipped === true : below.folder.clipBelow === true;
    const crossesGroup = parent === null && groupId !== undefined && below.kind === "item" && items[below.index]?.groupId !== groupId;
    return { parent, below, base: belowClipped && !crossesGroup ? below.base : below };
  };
  const place = (node: StudioClipNode) => (open.at(-1)?.children ?? roots).push(node);

  items.forEach((item, index) => {
    const path = item.folders ?? [];
    let shared = 0;
    while (shared < open.length && open[shared]?.folder.id === path[shared]?.id) shared += 1;
    open.length = shared;
    for (const folder of path.slice(shared)) {
      const node: OpenFolder = { kind: "folder", folder, children: [], first: index, last: index, ...linksOf(folder.clipBelow === true) };
      place(node);
      open.push(node);
    }
    const node: StudioClipItemNode = { kind: "item", index, ...linksOf(item.clipped, item.groupId) };
    place(node);
    nodes.push(node);
    for (const folder of open) folder.last = index;
  });
  return { roots, items: nodes };
}
