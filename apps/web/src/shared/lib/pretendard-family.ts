/**
 * 원고의 기본 글꼴 이름은 "Pretendard"인데, 화면이 내려받는 글꼴은 "Pretendard Variable"로 등록돼 있다. 화면은 두 이름을
 * 모두 적어 잘 나오지만 캔버스는 원고의 이름만 찾으므로, 이 글꼴이 설치되지 않은 기기에서는 대사가 기기의 기본 글꼴로 나왔다.
 * 이미 받는 파일을 원고가 쓰는 이름으로도 등록한다. 파일은 그 글자가 쓰일 때만 받고, 화면이 받아 둔 것은 다시 받지 않는다.
 */
const LOADED_FAMILY = "Pretendard Variable";
const MANUSCRIPT_FAMILY = "Pretendard";
/** 나눠 받는 목록을 읽지 못했을 때 쓰는 통짜 파일. */
const WHOLE_FILE = "/fonts/pretendard/v1.3.9/PretendardVariable.woff2";

const bareName = (family: string) => family.replace(/["']/gu, "").trim();

function loadedRules(): CSSFontFaceRule[] {
  const rules: CSSFontFaceRule[] = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (!rule.cssText.startsWith("@font-face")) continue;
        const face = rule as CSSFontFaceRule;
        if (bareName(face.style.getPropertyValue("font-family")) === LOADED_FAMILY) rules.push(face);
      }
    } catch {
      // 다른 출처의 스타일시트는 읽을 수 없다. 우리 글꼴은 같은 출처에 있다.
    }
  }
  return rules;
}

/** 여러 번 불러도 한 번만 등록한다. 등록했으면 true. */
export function registerPretendardFamily(): boolean {
  if (typeof document === "undefined" || typeof FontFace === "undefined" || !document.fonts?.add) return false;
  for (const face of document.fonts) if (bareName(face.family) === MANUSCRIPT_FAMILY) return false;
  const faces = loadedRules().map(({ style }) => new FontFace(MANUSCRIPT_FAMILY, style.getPropertyValue("src"), {
    weight: style.getPropertyValue("font-weight") || "45 920",
    unicodeRange: style.getPropertyValue("unicode-range") || "U+0-10FFFF",
    display: "swap",
  }));
  if (faces.length === 0) faces.push(new FontFace(MANUSCRIPT_FAMILY, `url(${WHOLE_FILE})`, { weight: "45 920", display: "swap" }));
  for (const face of faces) document.fonts.add(face);
  return true;
}
