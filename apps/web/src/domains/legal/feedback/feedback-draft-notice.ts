import { keptInputNotice } from "@/platform/api-error";

/**
 * 목록 읽기(새로고침·검색·더 불러오기)가 실패했을 때의 안내. 읽기 실패 문구에는 입력 보존 문장이 없으므로,
 * 보내지 않은 제보·댓글이 화면에 있을 때만 쓰기 실패와 같은 문장을 덧붙인다. 이미 붙어 있으면 두 번 붙이지 않는다.
 */
export function withUnsentDraftNotice(message: string, hasUnsentDraft: boolean): string {
  if (!message || !hasUnsentDraft) return message;
  const notice = keptInputNotice();
  return message.includes(notice) ? message : `${message} ${notice}`;
}
