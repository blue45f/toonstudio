// 이름표 자리 — 그림 안 낱말은 SVG 에 굽지 않고 좌표·문구만 기록한다. 화면이 HTML 로 놓는다(PrintLabels).
// 좌표는 기울이기 전 viewBox 좌표. 기울인 시트는 화면이 자리 좌표만 같은 각도로 돌린다(글자는 0°).

const HANGUL = /[ㄱ-ㆎ가-힣]/u;

/** 이름표 기본 폭: 낱말 이름표 14자, 말풍선 대사 20자. */
export const LABEL_MAX_CHARS = 14;
export const BALLOON_MAX_CHARS = 20;

/**
 * 시트 좌표의 자리 하나를 기록용 객체로 바꾼다.
 * @param {{ sx: number, sy: number }} origin 시트 왼쪽 위의 viewBox 좌표
 */
export function makeSlot(origin, id, [x, y], { ko, en, anchor = "middle", base = "middle", tone, maxChars = LABEL_MAX_CHARS }) {
  const slot = {
    id,
    x: Math.round((origin.sx + x) * 10) / 10,
    y: Math.round((origin.sy + y) * 10) / 10,
    anchor,
    base,
    text: { ko, en },
    maxChars,
  };
  if (tone) slot.tone = tone;
  return slot;
}

/** 이름표 규칙 — 시험과 생성기가 같이 쓴다. 어긋나면 사유 문자열 목록을 돌려준다. */
export function slotProblems(slot, { W, H, sheetRect }) {
  const problems = [];
  const { ko, en } = slot.text;
  if (!ko || !en) problems.push(`${slot.id}: ko·en 둘 다 있어야 합니다`);
  if (!HANGUL.test(ko ?? "") && /[a-z]/iu.test(ko ?? "")) problems.push(`${slot.id}: ko 문구가 한글이 아닙니다`);
  if (HANGUL.test(en ?? "")) problems.push(`${slot.id}: en 문구에 한글이 있습니다`);
  if ([...(ko ?? "")].length > slot.maxChars) problems.push(`${slot.id}: ko 가 ${slot.maxChars}자를 넘습니다`);
  if ([...(en ?? "")].length > slot.maxChars) problems.push(`${slot.id}: en 이 ${slot.maxChars}자를 넘습니다`);
  if (slot.x < 0 || slot.x > W || slot.y < 0 || slot.y > H) problems.push(`${slot.id}: 그림 밖 자리`);
  if (sheetRect) {
    const { x, y, w, h } = sheetRect;
    if (slot.x < x || slot.x > x + w || slot.y < y || slot.y > y + h) problems.push(`${slot.id}: 시트 밖 자리`);
  }
  return problems;
}

export function hasHangul(text) {
  return HANGUL.test(text);
}
