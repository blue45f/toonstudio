import { FAN_CAFE_POST_TEXT_MAX_LENGTH } from "../components/fan-cafe-constants";

/**
 * 영상 설명은 본문에 보이는 한 줄이다. 파일명에 사용할 수 없는 | 로 설명을 구분한다.
 * 원문과 같은 계정·그룹의 초안으로 보관하고 첨부 슬롯은 추가로 쓰지 않는다.
 */
export function videoDescription(
  fileName: string,
  files: readonly { readonly fileName: string }[],
  text: string,
  korean = true,
) {
  if (files.filter((file) => file.fileName === fileName).length !== 1) return null;
  const prefixes = ["[영상 설명] ", "[Video description] "].map((label) => label + fileName + " | ");
  let prefix = prefixes[korean ? 0 : 1];
  let start = -1;
  let value = "";
  for (const match of text.matchAll(/[^\r\n]+/gu)) {
    const found = prefixes.find((candidate) => match[0].startsWith(candidate));
    if (!found) continue;
    if (start !== -1 || match.index === undefined) return null;
    start = match.index;
    prefix = found;
    value = match[0].slice(prefix.length);
  }
  const before = start < 0 ? text + (text ? "\n" : "") : text.slice(0, start);
  const after = start < 0 ? "" : text.slice(start + prefix.length + value.length);
  const maxLength = Math.max(0, FAN_CAFE_POST_TEXT_MAX_LENGTH - before.length - after.length - prefix.length);
  function withValue(next: string) {
    if (!next) {
      if (start < 0) return text;
      return before ? before.replace(/(?:\r\n|[\r\n])$/u, "") + after : after.replace(/^(?:\r\n|[\r\n])/u, "");
    }
    if (next.length > maxLength || /[\r\n]/u.test(next)) return text;
    return before + prefix + next + after;
  }
  return { value, maxLength, withValue };
}
