// 그리드 셀 치수(px) — 재생헤드 세로선을 grid-column 배치로 계산한다.
export const LABEL_COL_PX = 132;
export const FRAME_COL_PX = 24;
export const ROW_H_PX = 30;

/** 타임라인 그리드 한 행("트랙 후보") — El.id/elementLabel(el) 상당을 StudioPage가 계산해 넘긴다. */
export interface StudioAnimTimelineRow {
  id: string;
  label: string;
  autoNamed?: boolean; // autoNamed=사용자가 이름을 붙이지 않은 레이어
  eligible: boolean; // true=트랙 추가 가능(이미지 레이어 + 단일-셀 애니메이션 미사용). false=표시만.
  hidden: boolean;
  locked: boolean; // isEffectivelyLocked 결과 — true면 키프레임 추가/이동/삭제 비활성
}

// 타임시트 내보내기 부수효과 — SSR·테스트 환경에서는 조용히 no-op.
export function downloadTimesheetFile(filename: string, content: string, mime: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function createTimelineClipId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `clip-${crypto.randomUUID()}`;
    }
  } catch {
    // fall through
  }
  return `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
