import type { ReadState, Title } from "@/shared/lib/types";

export type PublicCollectionReadFilter = "all" | "unread" | "reading" | "done";

export function parseReadFilter(value: string | null): PublicCollectionReadFilter {
  return value === "reading" || value === "done" || value === "unread" ? value : "all";
}

// 기존 작품 카드의 연령 보호를 유지한다. 등급을 알 수 없어도 상세 정보는 추가로 보여 주지 않는다.
export function canPreviewWork(title: Title) {
  return title.ageRating === "all" || title.ageRating === "12" || title.ageRating === "15";
}

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().trim();
}

export function filterCollectionWorks(
  titles: readonly Title[],
  reads: Readonly<Record<string, ReadState | undefined>>,
  filter: PublicCollectionReadFilter,
  search: string,
) {
  const terms = normalize(search).split(/\s+/u).filter(Boolean);
  return titles.filter((title) => {
    const state = reads[title.id];
    if (filter === "done" && state !== "done") return false;
    if (filter === "reading" && state !== "reading") return false;
    if (filter === "unread" && (state === "done" || state === "reading")) return false;
    if (!terms.length) return true;
    const fields = canPreviewWork(title)
      ? [title.title, title.author, title.artist, ...(title.genres ?? []), ...(title.altTitles ?? [])]
      : [title.title];
    const text = normalize(fields.join(" "));
    return terms.every((term) => text.includes(term));
  });
}

// 이 목록에서 직접 연 미리보기만 복원한다. 주소와 공유 링크에 선택 작품이나 독서 상태를 싣지 않는다.
export function previewWorkId(state: unknown, origin: string): string | null {
  if (!state || typeof state !== "object" ||
      !("collectionOrigin" in state) || state.collectionOrigin !== origin ||
      !("collectionWork" in state) || typeof state.collectionWork !== "string") return null;
  return state.collectionWork;
}
