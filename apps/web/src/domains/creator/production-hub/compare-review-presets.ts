import type {
  ComparePoolItem,
  CompareSession,
  CompareSourceRef,
} from "./compare-review-model";

function presetSourceKey(source: CompareSourceRef): string {
  switch (source.kind) {
    case "revision": return `revision:${source.processId}:${source.revisionId}`;
    case "external": return `external:${source.assetId}`;
    case "page": return `page:${source.projectId}:${source.episodeId}:${source.pageId}`;
    case "reference": return `reference:${source.boardId}:${source.itemId}`;
  }
}

export type ComparePresetId = "previous-episode" | "storyboard" | "external-brief";

export const COMPARE_PRESET_IDS: readonly ComparePresetId[] = ["previous-episode", "storyboard", "external-brief"] as const;

export const COMPARE_PRESET_LABELS: Readonly<Record<ComparePresetId, { readonly ko: string; readonly en: string }>> = {
  "previous-episode": { ko: "전 회차와 비교", en: "Compare with previous episode" },
  storyboard: { ko: "콘티와 비교", en: "Compare with storyboard" },
  "external-brief": { ko: "시안과 비교", en: "Compare with client brief" },
};

/**
 * 프리셋 적용 결과. 적용할 수 없으면 reason에 기계 판독용 사유를 돌려주고
 * 호출 측이 사용자 문구로 바꾼다.
 */
export type ComparePresetResult =
  | { readonly ok: true; readonly session: CompareSession }
  | { readonly ok: false; readonly reason: "no-current" | "no-counterpart" };

/**
 * 라벨에서 컷 번호 토큰을 뽑는다. 풀 라벨은 "12화 34컷"처럼 회차 번호가 앞에 오므로
 * 맨 앞 숫자를 쓰면 회차 번호(12)를 컷 번호로 오인해 같은 컷 매칭이 깨진다.
 * 그래서 "컷" 표기가 붙은 숫자(34)를 우선하고, 컷 표기가 없는 라벨에서만 첫 번째 숫자 토큰을
 * 쓴다. 숫자가 없으면 null.
 */
export function compareLabelNumberToken(label: string): string | null {
  const cutNumber = /(\d+)\s*컷/u.exec(label)?.[1];
  if (cutNumber) return cutNumber;
  return /\d+/.exec(label)?.[0] ?? null;
}

/**
 * 전 회차 페이지 후보 중 현재 원고 라벨과 컷 번호가 맞는 페이지를 고른다.
 * 맞는 게 없으면 첫 페이지를 돌려준다(프리셋은 배치가 목적, 이후 조작은 자유).
 */
export function matchComparePresetPage(
  pages: readonly ComparePoolItem[],
  currentLabel: string,
): ComparePoolItem | null {
  if (pages.length === 0) return null;
  const token = compareLabelNumberToken(currentLabel);
  if (token) {
    const matched = pages.find((page) => compareLabelNumberToken(page.label) === token);
    if (matched) return matched;
  }
  return pages[0] ?? null;
}

/**
 * 프리셋을 적용한다: 현재 원고(기준 페인)를 유지하고 상대 소스를 두 번째 페인에 배치한다.
 * - previous-episode: 상대는 pool 안의 page 소스 중 컷 번호 매칭.
 * - storyboard: 상대는 호출 측이 알려 준 콘티 리비전 소스.
 * - external-brief: 상대는 pool의 첫 external 소스.
 * 기준 소스가 없으면(현재 원고 미배치) 풀의 첫 revision을 기준으로 삼는다.
 */
export function applyComparePreset(
  session: CompareSession,
  preset: ComparePresetId,
  options?: { readonly storyboardSource?: CompareSourceRef | null },
): ComparePresetResult {
  const currentKey = session.panes.length > 0 ? presetSourceKey(session.panes[0]!) : null;
  const currentItem = session.pool.find((item) => presetSourceKey(item.source) === currentKey)
    ?? session.pool.find((item) => item.source.kind === "revision")
    ?? session.pool[0];
  if (!currentItem) return { ok: false, reason: "no-current" };

  let counterpart: ComparePoolItem | null;
  if (preset === "previous-episode") {
    counterpart = matchComparePresetPage(
      session.pool.filter((item) => item.source.kind === "page" && item.id !== currentItem.id),
      currentItem.label,
    );
  } else if (preset === "storyboard") {
    const key = options?.storyboardSource ? presetSourceKey(options.storyboardSource) : null;
    counterpart = key
      ? session.pool.find((item) => presetSourceKey(item.source) === key && item.id !== currentItem.id) ?? null
      : session.pool.find((item) => item.source.kind === "revision" && item.id !== currentItem.id) ?? null;
  } else {
    counterpart = session.pool.find((item) => item.source.kind === "external" && item.id !== currentItem.id) ?? null;
  }
  if (!counterpart) return { ok: false, reason: "no-counterpart" };

  return {
    ok: true,
    session: { ...session, mode: "panes", panes: [currentItem.source, counterpart.source] },
  };
}
