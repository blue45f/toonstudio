import type { ProcessCompareItem } from "./process-compare-model";

// ── 소스 ────────────────────────────────────────────────────────────────

/** 비교 페인이 바라볼 수 있는 소스. revision은 기존 ProcessCompareItem과 동일. */
export type CompareSourceRef =
  | { readonly kind: "revision"; readonly processId: string; readonly revisionId: string }
  | { readonly kind: "external"; readonly assetId: string }
  | { readonly kind: "page"; readonly projectId: string; readonly episodeId: string; readonly pageId: string }
  | { readonly kind: "reference"; readonly boardId: string; readonly itemId: string };

export type CompareSourceKind = CompareSourceRef["kind"];

/** 소스 풀(비교 바구니)의 한 항목. 풀은 회차 단위로 저장된다. */
export interface ComparePoolItem {
  readonly id: string;
  readonly source: CompareSourceRef;
  readonly label: string;
  /** 렌더된 이미지 URL. 없으면 플레이스홀더 아트를 사용한다(기존 관습). */
  readonly imageUrl: string | null;
  readonly addedBy: string;
  readonly addedAt: string;
  /** 외부 이미지의 출처·권리 메모. external 소스에서만 쓴다. */
  readonly rightsNote?: string;
}

/** 소스 참조의 안정 키. 오프셋·핀 연결·풀 중복 판정의 기준이 된다. */
export function compareSourceKey(source: CompareSourceRef): string {
  switch (source.kind) {
    case "revision": return `revision:${source.processId}:${source.revisionId}`;
    case "external": return `external:${source.assetId}`;
    case "page": return `page:${source.projectId}:${source.episodeId}:${source.pageId}`;
    case "reference": return `reference:${source.boardId}:${source.itemId}`;
  }
}

/** 풀 항목 id의 기준도 소스 키와 같게 둔다(한 소스는 풀에 한 번만). */
export function comparePoolItemId(source: CompareSourceRef): string {
  return compareSourceKey(source);
}

// ── 풀 항목 생성 ────────────────────────────────────────────────────────

/** 기존 공정 비교 항목(ProcessCompareItem)을 풀의 revision 소스로 편입한다. */
export function poolItemFromProcessCompareItem(
  item: ProcessCompareItem,
  addedBy: string,
  addedAt: string,
): ComparePoolItem {
  const source: CompareSourceRef = { kind: "revision", processId: item.processId, revisionId: item.revisionId };
  return {
    id: comparePoolItemId(source),
    source,
    label: `${item.processLabel} ${item.revisionLabel}`,
    imageUrl: item.imageUrl,
    addedBy,
    addedAt,
  };
}

/** 파일/URL로 가져온 외부 이미지. assetId는 호출 측이 발급한 에셋 식별자다. */
export function poolItemFromExternal(input: {
  readonly assetId: string;
  readonly label: string;
  readonly imageUrl: string | null;
  readonly addedBy: string;
  readonly addedAt: string;
  readonly rightsNote?: string;
}): ComparePoolItem {
  const source: CompareSourceRef = { kind: "external", assetId: input.assetId };
  return {
    id: comparePoolItemId(source),
    source,
    label: input.label,
    imageUrl: input.imageUrl,
    addedBy: input.addedBy,
    addedAt: input.addedAt,
    ...(input.rightsNote ? { rightsNote: input.rightsNote } : {}),
  };
}

/** 지난 회차(또는 다른 작품) 페이지. 연재 톤·캐릭터 일관성 검수의 주 소스다. */
export function poolItemFromPage(input: {
  readonly projectId: string;
  readonly episodeId: string;
  readonly pageId: string;
  readonly label: string;
  readonly imageUrl: string | null;
  readonly addedBy: string;
  readonly addedAt: string;
}): ComparePoolItem {
  const source: CompareSourceRef = {
    kind: "page",
    projectId: input.projectId,
    episodeId: input.episodeId,
    pageId: input.pageId,
  };
  return {
    id: comparePoolItemId(source),
    source,
    label: input.label,
    imageUrl: input.imageUrl,
    addedBy: input.addedBy,
    addedAt: input.addedAt,
  };
}

/** 회차 팀 레퍼런스 보드의 이미지 한 장. */
export function poolItemFromReference(input: {
  readonly boardId: string;
  readonly itemId: string;
  readonly label: string;
  readonly imageUrl: string | null;
  readonly addedBy: string;
  readonly addedAt: string;
}): ComparePoolItem {
  const source: CompareSourceRef = { kind: "reference", boardId: input.boardId, itemId: input.itemId };
  return {
    id: comparePoolItemId(source),
    source,
    label: input.label,
    imageUrl: input.imageUrl,
    addedBy: input.addedBy,
    addedAt: input.addedAt,
  };
}

// ── 비교 모드 · 세션 ────────────────────────────────────────────────────

/** 기존 3종(panes/slider/blink)에 오버레이를 더한 비교 방식. */
export type CompareReviewMode = "panes" | "slider" | "blink" | "overlay";

export const COMPARE_REVIEW_MODES: readonly CompareReviewMode[] = ["panes", "slider", "blink", "overlay"] as const;

/** 페인 최소·최대 개수. 비교는 최소 2장부터 의미가 있다. */
export const COMPARE_PANES_MIN = 2;
export const COMPARE_PANES_MAX = 4;

export interface CompareOffset {
  readonly dx: number;
  readonly dy: number;
}

export const COMPARE_OFFSET_ZERO: CompareOffset = { dx: 0, dy: 0 };

/** 정렬 오프셋의 허용 범위(정규화 좌표). 여백 차이 보정용이라 화면의 1/4까지만 허용한다. */
export const COMPARE_OFFSET_LIMIT = 0.25;

export function clampCompareOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(COMPARE_OFFSET_LIMIT, Math.max(-COMPARE_OFFSET_LIMIT, value));
}

/** 회차 단위로 저장되는 비교 구성 전체. */
export interface CompareSession {
  readonly version: 1;
  readonly episodeId: string;
  readonly pool: readonly ComparePoolItem[];
  /** 순서가 곧 페인 순서. 최대 4개. */
  readonly panes: readonly CompareSourceRef[];
  readonly mode: CompareReviewMode;
  /** 배율·이동 잠금. 켜지면 전 페인이 공유 뷰포트를 따른다. */
  readonly syncView: boolean;
  /** 소스 키 → 정렬 오프셋(정규화 좌표). 기준점 차이를 한 번 맞추는 용도. */
  readonly offsets: Readonly<Record<string, CompareOffset>>;
  /** 양쪽 동시 좌우 반전(구도·밸런스 검수). */
  readonly flipBoth: boolean;
  /** 양쪽 동시 상하 반전(고급). */
  readonly flipVertical: boolean;
  /** 픽셀 차이 영역 표시. */
  readonly diffOn: boolean;
  /** 오버레이 모드에서 위 레이어(두 번째 페인)의 불투명도 0..1. */
  readonly overlayOpacity: number;
}

export function createEmptyCompareSession(episodeId: string): CompareSession {
  return {
    version: 1,
    episodeId,
    pool: [],
    panes: [],
    mode: "panes",
    syncView: true,
    offsets: {},
    flipBoth: false,
    flipVertical: false,
    diffOn: false,
    overlayOpacity: 0.5,
  };
}

// ── 세션 리듀서 (전부 순수 함수) ────────────────────────────────────────

/** 풀에 항목을 더한다. 같은 소스가 이미 있으면 기존 항목을 유지한다(중복 방지). */
export function addComparePoolItem(session: CompareSession, item: ComparePoolItem): CompareSession {
  const key = compareSourceKey(item.source);
  if (session.pool.some((candidate) => compareSourceKey(candidate.source) === key)) return session;
  return { ...session, pool: [...session.pool, item] };
}

export function addComparePoolItems(session: CompareSession, items: readonly ComparePoolItem[]): CompareSession {
  return items.reduce((current, item) => addComparePoolItem(current, item), session);
}

/**
 * 풀에서 항목을 뺀다. 페인에 배치돼 있으면 페인에서도 빠지고,
 * 그 소스의 정렬 오프셋도 함께 정리한다. 핀(댓글 문서)은 건드리지 않는다 —
 * 핀이 남은 풀 밖 이미지는 핀 목록에서 "풀에서 빠진 소스"로 표시된다.
 */
export function removeComparePoolItem(session: CompareSession, itemId: string): CompareSession {
  const target = session.pool.find((item) => item.id === itemId);
  if (!target) return session;
  const key = compareSourceKey(target.source);
  const offsets = { ...session.offsets };
  delete offsets[key];
  return {
    ...session,
    pool: session.pool.filter((item) => item.id !== itemId),
    panes: session.panes.filter((pane) => compareSourceKey(pane) !== key),
    offsets,
  };
}

/**
 * 풀 항목을 페인에 배치/해제한다.
 * - 이미 배치돼 있으면 해제한다.
 * - 배치 시 최대 4개를 지키고, 가득 차 있으면 가장 오래된(첫) 페인을 밀어낸다.
 */
export function toggleComparePaneSource(session: CompareSession, source: CompareSourceRef): CompareSession {
  const key = compareSourceKey(source);
  if (session.panes.some((pane) => compareSourceKey(pane) === key)) {
    return { ...session, panes: session.panes.filter((pane) => compareSourceKey(pane) !== key) };
  }
  const next = [...session.panes, source];
  while (next.length > COMPARE_PANES_MAX) next.shift();
  return { ...session, panes: next };
}

/** 특정 페인 슬롯의 소스를 교체한다(페인 헤더의 선택기용). index가 범위를 벗어나면 무시한다. */
export function setComparePaneSource(session: CompareSession, index: number, source: CompareSourceRef): CompareSession {
  if (index < 0 || index >= session.panes.length) return session;
  const key = compareSourceKey(source);
  // 같은 소스가 다른 페인에 이미 있으면 두 페인을 맞바꾼다(중복 배치 방지).
  const otherIndex = session.panes.findIndex((pane, i) => i !== index && compareSourceKey(pane) === key);
  const panes = [...session.panes];
  if (otherIndex >= 0) {
    panes[otherIndex] = panes[index];
  }
  panes[index] = source;
  return { ...session, panes };
}

/**
 * 첫 번째·두 번째 비교 페인(A↔B)을 즉시 맞바꾼다 (Frame.io v4 / SyncSketch 방식 전후 교차 대조).
 * 페인이 2개 미만이면 원본 세션을 그대로 돌려준다.
 */
export function swapCompareLeadPanes(session: CompareSession): CompareSession {
  if (session.panes.length < 2) return session;
  const panes = [...session.panes];
  const first = panes[0]!;
  panes[0] = panes[1]!;
  panes[1] = first;
  return { ...session, panes };
}
