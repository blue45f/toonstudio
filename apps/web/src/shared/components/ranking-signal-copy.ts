/** 서버가 한국어로 보내는 신뢰도 이름과 근거 문장(buildRankingReliability)의 영어. */
const SENTENCES: Readonly<Record<string, string>> = {
  "신뢰 높음": "High confidence",
  "주의해서 해석": "Read with care",
  "폴백 중심": "Mostly estimated",
  "현재 랭킹 경로는 스냅샷 산식 운영 모드라 외부 실시간 보정을 호출하지 않아요.":
    "Scores come from a catalog snapshot, with no live outside adjustment.",
  "스냅샷 산식 운영 모드": "Snapshot formula mode",
  "투명 산식 기반 정렬": "Sorted by the published formula",
  "로컬 연재 상태 기준": "Uses the stored series status",
};

/** 숫자가 끼는 문장. */
const COUNTED: readonly (readonly [RegExp, (count: string) => string])[] = [
  [/^(\d+)개 후보를 요청 시점에 재계산$/u, (count) => `${count} ${count === "1" ? "title" : "titles"} rescored on request`],
  [/^추정 핵심 지표 (\d+)%$/u, (count) => `${count}% of key metrics estimated`],
];

/** 아는 문장은 영어로 옮기고, 모르는 문장은 받은 그대로 둔다. */
export function rankingSignalEn(text: string): string {
  const known = SENTENCES[text];
  if (known) return known;
  for (const [pattern, toEnglish] of COUNTED) {
    const count = pattern.exec(text)?.[1];
    if (count) return toEnglish(count);
  }
  return text;
}
