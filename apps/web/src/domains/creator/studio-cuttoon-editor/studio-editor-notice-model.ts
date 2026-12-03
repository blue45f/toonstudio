/**
 * 편집기 알림(되돌리기·원탭 착지)의 순수 판정. 컴포넌트 파일과 나눠 둔다(빠른 새로 고침 규칙).
 */

/** 마지막으로 바뀐 뒤 이만큼 지나면 글자를 지운다(움직임 없이 나타났다 사라짐). */
export const STUDIO_UNDO_NOTICE_VISIBLE_MS = 900;

const DEPTH_ATTR = "data-studio-history-undo-depth";
const COUNT_ATTR = "data-studio-history-entry-count";
const APPENDS_ATTR = "data-studio-history-total-appends";
const EVICTED_ATTR = "data-studio-history-budget-evicted-steps";
/** 알림이 지켜보는 편집기 루트 속성(호스트가 이미 내보내는 값만 읽는다). */
export const STUDIO_HISTORY_NOTICE_ATTRIBUTES = [DEPTH_ATTR, COUNT_ATTR, APPENDS_ATTR, EVICTED_ATTR] as const;

export interface StudioHistoryReading {
  readonly depth: number;
  readonly count: number;
  /** 누적 추가 횟수(새 작업마다 1씩). */
  readonly appends: number;
  /** 용량 예산으로 앞에서 밀려난 누적 단계 수. */
  readonly evicted: number;
}

export function readStudioHistoryReading(root: Element): StudioHistoryReading | null {
  const number = (name: string) => Number(root.getAttribute(name) ?? 0);
  const reading = { depth: number(DEPTH_ATTR), count: number(COUNT_ATTR), appends: number(APPENDS_ATTR), evicted: number(EVICTED_ATTR) };
  if (!root.hasAttribute(DEPTH_ATTR) || !Object.values(reading).every(Number.isFinite)) return null;
  return reading;
}

/**
 * 되돌리기·다시 하기는 추가 없이 깊이만 움직인다. 막 그린 획이 아직 history에 들어가기 전에 ⌘Z를 누르면
 * 같은 반영 안에서 "획 추가 + 되돌리기"가 함께 보인다: 추가만큼 오르지 못한 깊이가 되돌린 단계다.
 * 앞쪽을 잘라 낸 새 작업·개수 상한·문서 교체처럼 길이가 셈과 맞지 않으면 알리지 않는다.
 * 깊이가 그대로면(저장 중에 막힌 ⌘Z 등) 아무것도 알리지 않는다.
 */
export function classifyStudioHistoryChange(
  previous: StudioHistoryReading | null,
  next: StudioHistoryReading | null,
): "undo" | "redo" | null {
  if (!previous || !next) return null;
  const appended = next.appends - previous.appends, evicted = next.evicted - previous.evicted;
  if (appended === 0 && evicted === 0) {
    if (next.count !== previous.count) return null;
    return next.depth < previous.depth ? "undo" : next.depth > previous.depth ? "redo" : null;
  }
  if (appended < 0 || evicted < 0) return null;
  // 되돌린 뒤 새로 그리면 다시 하기 꼬리(깊이 뒤쪽)를 잘라 내고 붙는다. 꼬리를 자르지 않은 길이와 자른 길이 둘 다 셈으로 본다.
  const kept = Math.min(previous.count, previous.depth + 1);
  const lengthMatches = next.count === previous.count + appended - evicted
    || (appended > 0 && next.count === kept + appended - evicted);
  if (!lengthMatches) return null;
  return next.depth < previous.depth + appended - evicted ? "undo" : null;
}

/** `studio-mode-project-create-session.ts`의 원탭 영수증 키 앞부분과 같다(시험이 실제 쓰기 함수로 맞춰 본다). */
const QUICK_START_RECEIPT_PREFIX = "toonstudio:studio-quick-start-receipt:v1:";
export const STUDIO_QUICK_START_LANDED_PREFIX = "toonstudio:studio-quick-start-landed:";

export type StudioQuickStartLandingKind = "webtoon" | "draw";

/**
 * 지금 주소의 원고가 이 탭에서 원탭(바로 그리기)으로 만든 원고인지 영수증으로 확인한다.
 * 한 번 안내한 원고는 다시 알리지 않는다(새로 고침·다시 열기).
 */
export function findStudioQuickStartLanding(pathname: string, storage: Storage): { readonly kind: StudioQuickStartLandingKind; readonly documentId: string } | null {
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(QUICK_START_RECEIPT_PREFIX)) continue;
    const kind = key.endsWith(":draw") ? "draw" : key.endsWith(":webtoon") ? "webtoon" : null;
    if (!kind) continue;
    try {
      const receipt: unknown = JSON.parse(storage.getItem(key) ?? "null");
      if (typeof receipt !== "object" || receipt === null) continue;
      const { projectId, documentId } = receipt as Record<string, unknown>;
      if (typeof projectId !== "string" || typeof documentId !== "string") continue;
      if (pathname !== `/studio/p/${encodeURIComponent(projectId)}/d/${encodeURIComponent(documentId)}`) continue;
      if (storage.getItem(`${STUDIO_QUICK_START_LANDED_PREFIX}${documentId}`)) return null;
      return { kind, documentId };
    } catch {
      continue;
    }
  }
  return null;
}
