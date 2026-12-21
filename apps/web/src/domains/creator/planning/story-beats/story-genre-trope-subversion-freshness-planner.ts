/**
 * 장르 왕도 약속(Payoff Promise) vs 상투적 클리셰 피로도(Trope Saturation) 밸런서 &
 * Berlyne 역-U자 참신성 곡선($H(u) = 4u(1-u)$) 전복 규칙 보강기(`.trope-matrix.json`).
 *
 * - 선할당 `Float64Array(8)` 위에서 제목·로그라인·세계관·태그의 장르 쾌감 충족도와
 *   과포화 도입부 상투성을 동시 계측해, 독자가 기대하는 장르 카타르시스는 지키되
 *   식상한 전개를 뒤집는 고유 반전 규칙(Twist Rule)을 세계관 설정에 직조한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface GenreTropeFreshnessReport {
  readonly genrePromisePct: number;
  readonly clicheFatiguePct: number;
  readonly noveltyBalanceU: number;
  readonly hedonicFreshnessScore: number;
  readonly needsSubversionTwist: boolean;
  readonly summaryKo: string;
}

const PROMISE_RE =
  /계약|회귀|복수|각성|비밀|저주|황태자|공작|던전|추적|생존|진범|역전|거래/gu;
const CLICHE_FATIGUE_RE =
  /평범한\s*고등학생|눈을\s*떠보니|어느\s*날\s*갑자기|운명처럼|이유\s*없이|그냥\s*우연히/gu;
const SUBVERSION_TWIST_RE =
  /대가|페널티|역이용|제약\s*규칙|양날의|배신|거꾸로|역제안|기억\s*소모|시간\s*제한/gu;

export function analyzeGenreTropeFreshness(
  doc: PlotrDocumentState,
): GenreTropeFreshnessReport {
  const corpus = [
    doc.title,
    doc.helper.genre,
    doc.helper.logline,
    doc.helper.worldSettingNote,
    doc.helper.trendTags.join(" "),
  ].join(" ");

  const promiseHits = (corpus.match(PROMISE_RE) ?? []).length;
  const clicheHits = (corpus.match(CLICHE_FATIGUE_RE) ?? []).length;
  const subversionHits = (corpus.match(SUBVERSION_TWIST_RE) ?? []).length;

  // 선할당 Float64Array(8): [promisePct, clichePct, twistHits, noveltyU, hedonicScore, ...]
  const buf = new Float64Array(8);
  buf[0] = Math.min(100, 35 + promiseHits * 18 + Math.min(2, doc.helper.trendTags.length) * 8);
  buf[1] = Math.max(
    0,
    Math.min(95, clicheHits * 28 + (subversionHits === 0 ? 26 : -subversionHits * 10)),
  );
  buf[2] = subversionHits;

  // 참신성 지표 u in [0.08 .. 0.88]: 0.52 부근이 왕도 쾌감과 전복의 황금 균형
  const rawU = 0.24 + Math.min(3, subversionHits) * 0.11 - clicheHits * 0.12 + Math.min(2, promiseHits) * 0.06;
  const noveltyU = Math.max(0.08, Math.min(0.88, rawU));
  buf[3] = noveltyU;

  // Berlyne 역-U자 쾌감 함수 4 * u * (1 - u)
  const berlyne = 4 * noveltyU * (1 - noveltyU);
  const score = Math.round(
    Math.max(28, Math.min(100, berlyne * 88 + (buf[0] >= 55 ? 12 : 0) - clicheHits * 14)),
  );
  buf[4] = score;

  const genrePromisePct = Math.round(buf[0]);
  const clicheFatiguePct = Math.round(buf[1]);
  const noveltyBalanceU = Number(noveltyU.toFixed(3));
  const needsSubversionTwist = subversionHits === 0 || clicheFatiguePct >= 40;

  const summaryKo = needsSubversionTwist
    ? `클리셰 피로 ${clicheFatiguePct}% · 참신성 ${score}점 (전복 제약 보강 권장)`
    : `왕도 쾌감 ${genrePromisePct}% · 참신성 균형 ${score}점`;

  return {
    genrePromisePct,
    clicheFatiguePct,
    noveltyBalanceU,
    hedonicFreshnessScore: score,
    needsSubversionTwist,
    summaryKo,
  };
}

function stripClicheOpeners(raw: string): string {
  return raw
    .replace(/어느\s*날\s*갑자기\s*/gu, "")
    .replace(/눈을\s*떠보니\s*/gu, "")
    .replace(/이유\s*없이\s*/gu, "")
    .replace(/그냥\s*우연히\s*/gu, "")
    .trim();
}

/**
 * 상투적 우연 도입구를 정돈하고, 능력·관계에 명확한 대가(제약 규칙)와
 * 독자 예상을 비트는 역제안 전복 고리를 `worldSettingNote`·`logline`에 보강한다.
 */
export function weaveGenreExpectationTwistIntoHelper(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly afterReport: GenreTropeFreshnessReport;
} {
  const twistClause = "능력을 쓸 때마다 핵심 기억을 대가로 지불하는 시간 제한 역제안 제약 규칙";
  const currentWorld = stripClicheOpeners(doc.helper.worldSettingNote);
  const nextWorld = currentWorld.includes("제약 규칙")
    ? currentWorld
    : currentWorld
      ? `${currentWorld} · [전복 규칙] ${twistClause}`
      : `[전복 규칙] ${twistClause}`;

  const cleanLogline = stripClicheOpeners(doc.helper.logline);
  const nextLogline = /역제안|대가|시간\s*제한/u.test(cleanLogline)
    ? cleanLogline
    : cleanLogline
      ? `${cleanLogline} (단, 실패 시 기억 소모 대가를 치르는 역제안 거래)`
      : "위기에 몰린 주인공이 기억 소모 대가를 건 시간 제한 역제안 거래를 시작한다";

  const nextDocument: PlotrDocumentState = {
    ...doc,
    helper: {
      ...doc.helper,
      logline: nextLogline,
      worldSettingNote: nextWorld,
    },
  };

  return {
    nextDocument,
    afterReport: analyzeGenreTropeFreshness(nextDocument),
  };
}

export function exportGenreTropeFreshnessJson(doc: PlotrDocumentState): string {
  const report = analyzeGenreTropeFreshness(doc);
  return JSON.stringify(
    {
      standard: "ToonStudio-Genre-Trope-Freshness-Matrix-v1",
      title: doc.title,
      genre: doc.helper.genre,
      ...report,
    },
    null,
    2,
  );
}
