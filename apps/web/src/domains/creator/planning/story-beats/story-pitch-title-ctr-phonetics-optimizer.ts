/**
 * 웹툰 론칭 타이틀 & 1화 후크 헤드라인 클릭 유인력(CTR) · 한국어 자모 음운 타격감(초성 경음/격음 비율) 분석기 &
 * 플랫폼 런칭 원페이저 카드(`.launch-card.json`) 최적화 엔진.
 *
 * - 선할당 `Uint16Array` 유니코드 한글 음절 분해 버퍼 `(code - 0xAC00)` 위에서
 *   모바일 2줄 썸네일 카드 최적 음절 길이(`6..16`음절), 초성 파열·경음 기억도, 신분·시간 역설 훅을 계량화한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface LaunchTitleCtrReport {
  readonly hangulSyllableCount: number;
  readonly mobileCardFit: "optimal" | "too-short" | "truncated";
  readonly plosiveSalienceRatio: number;
  readonly hasContrastIronyHook: boolean;
  readonly ctrReadinessScore: number;
  readonly candidateSubtitlesKo: readonly [string, string, string];
  readonly needsLaunchTitlePolish: boolean;
  readonly summaryKo: string;
}

// 유니코드 초성 인덱스(0..18) 중 강세 파열·경음·격음: ㄲ(1), ㄸ(4), ㅃ(8), ㅆ(10), ㅉ(13), ㅊ(14), ㅋ(15), ㅌ(16), ㅍ(17)
const SALIENT_CHOSEONG_MASK =
  (1 << 1) |
  (1 << 4) |
  (1 << 8) |
  (1 << 10) |
  (1 << 13) |
  (1 << 14) |
  (1 << 15) |
  (1 << 16) |
  (1 << 17);

const CONTRAST_IRONY_RE =
  /파혼|회귀|역제안|계약|배신|살아남|만렙|망나니|흑막|비밀|제한\s*시간|오늘\s*밤|원수|감찰|가짜|진짜/u;

export function analyzePitchTitleAndCtrPhonetics(
  doc: PlotrDocumentState,
): LaunchTitleCtrReport {
  const title = doc.title.trim();
  const logline = doc.helper.logline.trim();
  const codeLen = title.length;

  // 선할당 Uint16Array: [choseong, jungseong, jongseong]
  const jamoBuf = new Uint16Array(Math.max(1, codeLen) * 3);
  let hangulSyllableCount = 0;
  let salientOnsetCount = 0;

  for (let i = 0; i < codeLen; i += 1) {
    const code = title.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const offset = code - 0xac00;
      const cho = Math.floor(offset / 588);
      const jung = Math.floor((offset % 588) / 28);
      const jong = offset % 28;
      const base = hangulSyllableCount * 3;
      jamoBuf[base] = cho;
      jamoBuf[base + 1] = jung;
      jamoBuf[base + 2] = jong;
      hangulSyllableCount += 1;
      if ((SALIENT_CHOSEONG_MASK & (1 << cho)) !== 0) {
        salientOnsetCount += 1;
      }
    }
  }

  let mobileCardFit: LaunchTitleCtrReport["mobileCardFit"];
  if (hangulSyllableCount < 4) mobileCardFit = "too-short";
  else if (hangulSyllableCount > 18) mobileCardFit = "truncated";
  else mobileCardFit = "optimal";

  const plosiveSalienceRatio =
    hangulSyllableCount > 0
      ? Number((salientOnsetCount / hangulSyllableCount).toFixed(3))
      : 0;
  const hasContrastIronyHook =
    CONTRAST_IRONY_RE.test(title) || CONTRAST_IRONY_RE.test(logline);

  let score = 58;
  if (mobileCardFit === "optimal") score += 18;
  else score -= 14;
  if (plosiveSalienceRatio >= 0.12 && plosiveSalienceRatio <= 0.65) score += 10;
  if (hasContrastIronyHook) score += 12;
  if (doc.helper.trendTags.length >= 2) score += 6;

  const ctrReadinessScore = Math.max(0, Math.min(100, score));
  const leadName =
    doc.assets.find((a) => a.category === "character")?.name ?? "주인공";
  const genreLabel = doc.helper.genre.trim() || "판타지";

  const candidateSubtitlesKo: readonly [string, string, string] = [
    `${leadName}의 제한 시간 역제안 (${genreLabel})`,
    `파혼 직전 밤, 판을 뒤집는 비밀 계약`,
    `흑막의 감찰 기록을 손에 쥔 첫 번째 회귀`,
  ];

  const needsLaunchTitlePolish =
    mobileCardFit !== "optimal" ||
    !hasContrastIronyHook ||
    doc.helper.trendTags.length < 2;

  const fitKo =
    mobileCardFit === "optimal"
      ? `모바일 2줄 최적(${hangulSyllableCount}음절)`
      : mobileCardFit === "too-short"
        ? `음절 부족(${hangulSyllableCount}음절)`
        : `말줄임 잘림 주의(${hangulSyllableCount}음절)`;

  const summaryKo = `론칭 CTR ${ctrReadinessScore}점 · ${fitKo} · 초성 타격감 ${Math.round(plosiveSalienceRatio * 100)}%`;

  return {
    hangulSyllableCount,
    mobileCardFit,
    plosiveSalienceRatio,
    hasContrastIronyHook,
    ctrReadinessScore,
    candidateSubtitlesKo,
    needsLaunchTitlePolish,
    summaryKo,
  };
}

/**
 * 너무 짧거나 말줄임으로 잘리는 제목·트렌드 태그·로그라인 역설 훅을 모바일 썸네일 CTR 최적 규격으로 보강한다.
 */
export function sharpenPitchTitleAndLaunchTags(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: LaunchTitleCtrReport;
  readonly afterReport: LaunchTitleCtrReport;
} {
  const beforeReport = analyzePitchTitleAndCtrPhonetics(doc);
  let nextTitle = doc.title.trim();

  if (beforeReport.mobileCardFit === "too-short") {
    const lead = doc.assets.find((a) => a.category === "character")?.name ?? "공작가";
    nextTitle = nextTitle
      ? `${nextTitle}: ${lead}의 비밀 계약`
      : `${lead}의 파혼 직전 역제안`;
  } else if (beforeReport.mobileCardFit === "truncated") {
    nextTitle = nextTitle.slice(0, 16).trim();
  }

  let nextLogline = doc.helper.logline.trim();
  if (!CONTRAST_IRONY_RE.test(`${nextTitle} ${nextLogline}`)) {
    nextLogline = nextLogline
      ? `${nextLogline} (오늘 밤 제한 시간 안에 판을 뒤집는 비밀 계약)`
      : "파혼 직전 밤으로 회귀한 주인공이 흑막에게 제한 시간 비밀 계약을 역제안한다.";
  }

  const nextTags = [...doc.helper.trendTags];
  for (const fallbackTag of ["회귀", "계약관계", "사이다"]) {
    if (nextTags.length >= 3) break;
    if (!nextTags.includes(fallbackTag)) nextTags.push(fallbackTag);
  }

  const nextDocument: PlotrDocumentState = {
    ...doc,
    title: nextTitle,
    helper: {
      ...doc.helper,
      logline: nextLogline,
      trendTags: nextTags,
    },
  };

  return {
    nextDocument,
    beforeReport,
    afterReport: analyzePitchTitleAndCtrPhonetics(nextDocument),
  };
}

export function exportPlatformLaunchCtrCardJson(doc: PlotrDocumentState): string {
  const report = analyzePitchTitleAndCtrPhonetics(doc);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Platform-Launch-CTR-Card",
      projectId: doc.projectId,
      title: doc.title,
      genre: doc.helper.genre,
      targetReader: doc.helper.targetReader,
      logline: doc.helper.logline,
      trendTags: doc.helper.trendTags,
      ctrAudit: report,
    },
    null,
    2,
  );
}
