export type ProcessCompareKind = "image" | "text" | "media" | "package";

/**
 * 비교 소스 종류 4종 (FLAGSHIP §4 소스 풀).
 * 지금까지 비교는 내부 리비전(revision)만 소스였고, 이제 외부 파일·URL(external),
 * 지난 회차 페이지(page), 레퍼런스 보드 이미지(reference)까지 한 풀로 개방한다.
 */
export type CompareSourceKind = "revision" | "external" | "page" | "reference";

/** 비교 소스 참조 유니온. 풀 항목의 정체성은 이 참조의 키(compareSourceKey)로 정한다. */
export type CompareSourceRef =
  | { readonly kind: "revision"; readonly processId: string; readonly revisionId: string }
  | { readonly kind: "external"; readonly assetId: string }
  | { readonly kind: "page"; readonly projectId: string; readonly episodeId: string; readonly pageId: string }
  | { readonly kind: "reference"; readonly boardId: string; readonly itemId: string };

/** 소스 참조의 안정 키. 풀 중복 제거와 핀·세션 복원의 기준이 된다. */
export function compareSourceKey(source: CompareSourceRef): string {
  switch (source.kind) {
    case "revision": return `revision:${source.processId}::${source.revisionId}`;
    case "external": return `external:${source.assetId}`;
    case "page": return `page:${source.projectId}::${source.episodeId}::${source.pageId}`;
    case "reference": return `reference:${source.boardId}::${source.itemId}`;
  }
}

/** 소스 종류 배지 문구. 페인 라벨과 풀 칩에서 "어떤 종류의 소스인지"를 항상 보여 준다. */
export function compareSourceKindLabel(kind: CompareSourceKind): { readonly ko: string; readonly en: string } {
  switch (kind) {
    case "revision": return { ko: "버전", en: "Version" };
    case "external": return { ko: "외부 이미지", en: "External" };
    case "page": return { ko: "지난 회차", en: "Previous episode" };
    case "reference": return { ko: "레퍼런스", en: "Reference" };
  }
}

/** 비교 뷰어에 나란히 표시되는 뷰어(페인) 개수. */
export type ProcessCompareLayout = 2 | 3 | 4;

/** 비교 방식: 나란히 보기 / 비포·애프터 슬라이더 / 깜빡임(차이 찾기) / 오버레이(투명도 겹침, 2단계 신규). */
export type ProcessCompareMode = "panes" | "slider" | "blink" | "overlay";

/** 개별 비교 항목: 한 공정의 한 리비전. */
export interface ProcessCompareItem {
  readonly id: string;
  readonly processId: string;
  readonly processLabel: string;
  readonly kind: ProcessCompareKind;
  readonly revisionId: string;
  readonly revisionLabel: string;
  readonly revisionIndex: number;
  readonly createdAt: string;
  /** 렌더된 이미지 URL. 없으면 플레이스홀더 아트를 사용한다. */
  readonly imageUrl: string | null;
  readonly statusTone: "ready" | "working" | "review" | "approved" | "done";
  /** 이 항목이 어떤 소스에서 왔는지 (4종 유니온). 리비전 항목은 revision이다. */
  readonly source: CompareSourceRef;
  /** source.kind와 같은 값. 배지·그룹핑에서 유니온을 좁히지 않고 쓰기 위한 사본. */
  readonly sourceKind: CompareSourceKind;
  /** 외부 이미지의 출처 메모(파일명·권리 표기 등). 그 외 소스는 null. */
  readonly originNote: string | null;
}

/** 한 페인이 바라보는 소스 (공정 + 리비전). */
export interface ProcessComparePaneSource {
  readonly processId: string;
  readonly revisionId: string;
}

export const PROCESS_COMPARE_MODES: readonly ProcessCompareMode[] = ["panes", "slider", "blink", "overlay"] as const;

/** 슬라이더 위치(%) 범위. */
export const PROCESS_COMPARE_SLIDER_MIN = 0;
export const PROCESS_COMPARE_SLIDER_MAX = 100;

export function clampProcessCompareSlider(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.min(PROCESS_COMPARE_SLIDER_MAX, Math.max(PROCESS_COMPARE_SLIDER_MIN, value));
}

/**
 * 슬라이더 모드에서 왼쪽(이전) 레이어에 적용할 clip-path.
 * position% 지점의 왼쪽이 보인다.
 */
export function processCompareSliderClip(position: number): string {
  const clamped = clampProcessCompareSlider(position);
  return `inset(0 ${100 - clamped}% 0 0)`;
}

/**
 * 슬라이더 핸들의 키보드 이동량(px 기준이 아닌 % 기준).
 * Shift와 함께 누르면 크게 이동한다.
 */
export function processCompareSliderStep(shiftKey: boolean): number {
  return shiftKey ? 10 : 2;
}

export function moveProcessCompareSlider(position: number, delta: number): number {
  return clampProcessCompareSlider(position + delta);
}

/**
 * 공정 목록에서 비교 항목을 만든다. 리비전이 없는 공정은 제외한다.
 * resolveImageUrl이 URL을 반환하지 못하면 imageUrl은 null이 되고
 * 뷰어가 플레이스홀더 아트를 렌더한다.
 */
export function buildProcessCompareItems<TProcess extends {
  readonly id: string;
  readonly label: string;
  readonly kind: ProcessCompareKind;
  readonly revisions: readonly {
    readonly id: string;
    readonly createdAt: string;
  }[];
}>(processes: readonly TProcess[], resolveImageUrl?: (processId: string, revisionId: string) => string | null): ProcessCompareItem[] {
  const items: ProcessCompareItem[] = [];
  for (const process of processes) {
    process.revisions.forEach((revision, index) => {
      items.push({
        id: `${process.id}::${revision.id}`,
        processId: process.id,
        processLabel: process.label,
        kind: process.kind,
        revisionId: revision.id,
        revisionLabel: `v${index + 1}`,
        revisionIndex: index + 1,
        createdAt: revision.createdAt,
        imageUrl: resolveImageUrl ? (resolveImageUrl(process.id, revision.id) ?? null) : null,
        statusTone: index === process.revisions.length - 1 ? "done" : "working",
        source: { kind: "revision", processId: process.id, revisionId: revision.id },
        sourceKind: "revision",
        originNote: null,
      });
    });
  }
  return items;
}

/** 합성 페인 식별자: 기존 페인 기계(공정+리비전)를 모든 소스 종류에 그대로 재사용하기 위한 규칙. */
function syntheticPaneIds(source: CompareSourceRef): { readonly processId: string; readonly revisionId: string } {
  switch (source.kind) {
    case "revision": return { processId: source.processId, revisionId: source.revisionId };
    case "external": return { processId: `external:${source.assetId}`, revisionId: source.assetId };
    case "page": return { processId: `page:${source.episodeId}`, revisionId: source.pageId };
    case "reference": return { processId: `reference:${source.boardId}`, revisionId: source.itemId };
  }
}

export interface ExternalCompareItemInput {
  /** 가져온 에셋의 안정 id. URL은 externalCompareAssetIdForUrl, 파일은 externalCompareAssetIdForFile로 만든다. */
  readonly assetId: string;
  readonly label: string;
  readonly imageUrl: string | null;
  readonly createdAt?: string;
  /** 출처·권리 메모. 클라이언트 시안처럼 출처를 남겨야 하는 이미지에 쓴다. */
  readonly originNote?: string | null;
}

/** 외부 파일·URL 이미지를 비교 항목으로 만든다. 버전과 같은 풀·페인에 그대로 들어간다. */
export function buildExternalCompareItem(input: ExternalCompareItemInput): ProcessCompareItem {
  const source: CompareSourceRef = { kind: "external", assetId: input.assetId };
  const ids = syntheticPaneIds(source);
  return {
    id: compareSourceKey(source),
    processId: ids.processId,
    processLabel: input.label,
    kind: "image",
    revisionId: ids.revisionId,
    revisionLabel: "외부 이미지",
    revisionIndex: 1,
    createdAt: input.createdAt ?? "",
    imageUrl: input.imageUrl,
    statusTone: "ready",
    source,
    sourceKind: "external",
    originNote: input.originNote ?? null,
  };
}

export interface PageCompareItemInput {
  readonly projectId: string;
  readonly episodeId: string;
  readonly pageId: string;
  /** 회차 라벨 (예: "12화"). 페인의 공정 라벨 자리에 표시된다. */
  readonly episodeLabel: string;
  /** 페이지 라벨 (예: "34컷"). 페인의 버전 라벨 자리에 표시된다. */
  readonly pageLabel: string;
  readonly imageUrl: string | null;
  readonly createdAt?: string;
}

/** 지난 회차 페이지를 비교 항목으로 만든다. 연재 톤·캐릭터 일관성 검수의 주 소스다. */
export function buildPageCompareItem(input: PageCompareItemInput): ProcessCompareItem {
  const source: CompareSourceRef = { kind: "page", projectId: input.projectId, episodeId: input.episodeId, pageId: input.pageId };
  const ids = syntheticPaneIds(source);
  return {
    id: compareSourceKey(source),
    processId: ids.processId,
    processLabel: input.episodeLabel,
    kind: "image",
    revisionId: ids.revisionId,
    revisionLabel: input.pageLabel,
    revisionIndex: 1,
    createdAt: input.createdAt ?? "",
    imageUrl: input.imageUrl,
    statusTone: "ready",
    source,
    sourceKind: "page",
    originNote: null,
  };
}

export interface ReferenceCompareItemInput {
  readonly boardId: string;
  readonly itemId: string;
  /** 보드 라벨 (예: "레퍼런스 보드"). */
  readonly boardLabel: string;
  /** 보드 이미지 라벨 (예: "포즈 사진 3"). */
  readonly itemLabel: string;
  readonly imageUrl: string | null;
  readonly createdAt?: string;
}

/** 레퍼런스 보드 이미지를 비교 항목으로 만든다. 보드에 올린 사진이 곧 비교 소스가 된다. */
export function buildReferenceCompareItem(input: ReferenceCompareItemInput): ProcessCompareItem {
  const source: CompareSourceRef = { kind: "reference", boardId: input.boardId, itemId: input.itemId };
  const ids = syntheticPaneIds(source);
  return {
    id: compareSourceKey(source),
    processId: ids.processId,
    processLabel: input.boardLabel,
    kind: "image",
    revisionId: ids.revisionId,
    revisionLabel: input.itemLabel,
    revisionIndex: 1,
    createdAt: input.createdAt ?? "",
    imageUrl: input.imageUrl,
    statusTone: "ready",
    source,
    sourceKind: "reference",
    originNote: null,
  };
}

/** 소스 키 기준으로 중복을 제거한다. 먼저 들어온 항목이 이긴다(순서 유지). */
export function dedupeProcessCompareItems(items: readonly ProcessCompareItem[]): ProcessCompareItem[] {
  const seen = new Set<string>();
  const out: ProcessCompareItem[] = [];
  for (const item of items) {
    const key = compareSourceKey(item.source);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** 여러 출처(버전·지난 회차·레퍼런스·사용자가 추가한 외부 이미지)를 한 풀로 합친다. */
export function mergeProcessCompareItems(
  ...groups: readonly (readonly ProcessCompareItem[])[]
): ProcessCompareItem[] {
  return dedupeProcessCompareItems(groups.flatMap((group) => [...group]));
}

/** 소스 참조로 풀 항목을 찾는다. */
export function findProcessCompareItemBySource(
  items: readonly ProcessCompareItem[],
  source: CompareSourceRef,
): ProcessCompareItem | null {
  const key = compareSourceKey(source);
  return items.find((item) => compareSourceKey(item.source) === key) ?? null;
}

/** 종류별 항목 수. 풀 헤더의 배지(버전 n · 외부 n · 지난 회차 n · 레퍼런스 n)에 쓴다. */
export function countProcessCompareItemsBySourceKind(
  items: readonly ProcessCompareItem[],
): Readonly<Record<CompareSourceKind, number>> {
  const counts: Record<CompareSourceKind, number> = { revision: 0, external: 0, page: 0, reference: 0 };
  for (const item of items) counts[item.sourceKind] += 1;
  return counts;
}

export type ExternalCompareUrlCheck =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: "empty" | "invalid" | "protocol" };

/** 외부 이미지 URL 검증. http/https만 허용하고, 실패 사유를 호출자가 문구로 바꿀 수 있게 돌려준다. */
export function validateExternalCompareUrl(raw: string): ExternalCompareUrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { ok: false, reason: "protocol" };
  return { ok: true, url: parsed.toString() };
}

/** URL의 결정적 해시. 같은 URL을 다시 추가해도 같은 에셋 id가 되어 풀에서 중복되지 않는다. */
export function externalCompareAssetIdForUrl(url: string): string {
  let hash = 5381;
  for (let i = 0; i < url.length; i += 1) {
    hash = ((hash << 5) + hash + url.charCodeAt(i)) | 0;
  }
  return `url-${(hash >>> 0).toString(36)}`;
}

/** 파일의 결정적 에셋 id. 같은 파일을 다시 추가해도 풀에서 중복되지 않는다. */
export function externalCompareAssetIdForFile(file: {
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
}): string {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 60) || "file";
  return `file-${safeName}-${file.size}-${file.lastModified}`;
}

export function findProcessCompareItem(
  items: readonly ProcessCompareItem[],
  source: ProcessComparePaneSource,
): ProcessCompareItem | null {
  return items.find((item) => item.processId === source.processId && item.revisionId === source.revisionId) ?? null;
}

/**
 * 기본 페인 구성: 서로 다른 공정의 최신 리비전을 앞에서부터 layout개 선택.
 * 항목이 부족하면 가능한 만큼만 반환한다.
 */
export function defaultProcessCompareSources(
  items: readonly ProcessCompareItem[],
  layout: ProcessCompareLayout,
): ProcessComparePaneSource[] {
  const seen = new Set<string>();
  const sources: ProcessComparePaneSource[] = [];
  // 최신 리비전이 뒤에 오도록 정렬되어 있다고 가정하고 뒤에서부터 탐색
  for (let i = items.length - 1; i >= 0 && sources.length < layout; i -= 1) {
    const item = items[i];
    if (seen.has(item.processId)) continue;
    seen.add(item.processId);
    sources.unshift({ processId: item.processId, revisionId: item.revisionId });
  }
  return sources;
}

/**
 * 공정 피커용 그룹: 공정별 리비전 목록.
 */
export interface ProcessCompareProcessGroup {
  readonly processId: string;
  readonly processLabel: string;
  readonly items: readonly ProcessCompareItem[];
}

export function groupProcessCompareItems(items: readonly ProcessCompareItem[]): ProcessCompareProcessGroup[] {
  const byProcess = new Map<string, { processId: string; processLabel: string; items: ProcessCompareItem[] }>();
  for (const item of items) {
    let group = byProcess.get(item.processId);
    if (!group) {
      group = { processId: item.processId, processLabel: item.processLabel, items: [] };
      byProcess.set(item.processId, group);
    }
    group.items.push(item);
  }
  return [...byProcess.values()];
}
