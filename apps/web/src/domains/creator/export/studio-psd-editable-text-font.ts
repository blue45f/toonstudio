/**
 * Studio가 제공하는 큐레이션 글꼴 중 PostScript full name을 확정할 수 있는 목록.
 * 사용자 업로드/임의 CSS family를 추측해 기록하면 Photoshop이 다른 글꼴로 자동 대체하면서
 * 줄바꿈과 위치가 달라지므로, 목록 밖 글꼴은 현재 래스터 프리뷰를 유지한다.
 */
const PSD_EDITABLE_TEXT_FONT_NAMES: Readonly<Record<string, string>> = {
  arial: "ArialMT",
  "arial mt": "ArialMT",
  "black and white picture": "BlackAndWhitePicture-Regular",
  "black han sans": "BlackHanSans-Regular",
  "courier new": "CourierNewPSMT",
  "cute font": "CuteFont-Regular",
  "do hyeon": "DoHyeon-Regular",
  dokdo: "Dokdo-Regular",
  "east sea dokdo": "EastSeaDokdo-Regular",
  gaegu: "Gaegu-Regular",
  "gamja flower": "GamjaFlower-Regular",
  "gowun batang": "GowunBatang-Regular",
  "gowun dodum": "GowunDodum-Regular",
  gugi: "Gugi-Regular",
  helvetica: "Helvetica",
  "hi melody": "HiMelody-Regular",
  "ibm plex sans kr": "IBMPlexSansKR-Regular",
  jua: "Jua-Regular",
  "kirang haerang": "KirangHaerang-Regular",
  "nanum brush script": "NanumBrushScript-Regular",
  "nanum gothic": "NanumGothic",
  "nanum myeongjo": "NanumMyeongjo",
  "nanum pen script": "NanumPenScript-Regular",
  "noto sans kr": "NotoSansKR-Regular",
  "noto serif kr": "NotoSerifKR-Regular",
  "poor story": "PoorStory-Regular",
  pretendard: "Pretendard-Regular",
  "single day": "SingleDay-Regular",
  "song myung": "SongMyung-Regular",
  stylish: "Stylish-Regular",
  sunflower: "Sunflower-Medium",
  "times new roman": "TimesNewRomanPSMT",
  "yeon sung": "YeonSung-Regular",
};

// PSD import retains PostScript names verbatim. Reaccept only names already emitted here.
const PSD_EDITABLE_TEXT_POSTSCRIPT_NAMES = new Map(
  Object.values(PSD_EDITABLE_TEXT_FONT_NAMES).map((name) => [name.toLowerCase(), name]),
);

export function firstCssFontFamily(value: string): string {
  const first = value.split(",")[0] ?? "";
  return first.trim().replace(/^['"]|['"]$/g, "").trim();
}

export function resolvePsdEditableTextFont(value: string | undefined): { family: string; postScriptName: string } | null {
  const family = firstCssFontFamily(value ?? "Pretendard, sans-serif");
  const key = family.toLowerCase();
  const postScriptName = (Object.hasOwn(PSD_EDITABLE_TEXT_FONT_NAMES, key)
    ? PSD_EDITABLE_TEXT_FONT_NAMES[key]
    : undefined) ?? PSD_EDITABLE_TEXT_POSTSCRIPT_NAMES.get(key);
  return postScriptName ? { family, postScriptName } : null;
}
