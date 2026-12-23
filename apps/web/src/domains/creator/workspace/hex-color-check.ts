/** 글자가 #rgb나 #rrggbb 꼴의 색인지 본다. */

/** #rgb / #rrggbb 헥스 색 여부(대소문자 허용). */
export function isHexColor(v: string): boolean {
  return typeof v === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
}
