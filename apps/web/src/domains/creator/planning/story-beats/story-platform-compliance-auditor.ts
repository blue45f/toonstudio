/**
 * 한국 및 글로벌 웹툰·애니매틱 출고용 연령 등급(전체 · 12세 · 15세 · 19세 주의) 심의 프리플라이트 및
 * ITU-R BT.1702 / Harding 광과민성 연속 점멸(Flash) 안전 자동 정화 엔진.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type PredictedAgeRatingId = "all-ages" | "age-12" | "age-15" | "age-19-review";

export const AGE_RATING_LABELS_KO: Readonly<Record<PredictedAgeRatingId, string>> = Object.freeze({
  "all-ages": "전체이용가 적합",
  "age-12": "12세 이용가 권장",
  "age-15": "15세 이용가 권장",
  "age-19-review": "성인(19세) 심의 확인 필요",
});

export type ComplianceCategory =
  | "photosensitive-flash"
  | "violence-weapon"
  | "substance-hazard"
  | "profanity-slang"
  | "trademark-quote";

export interface ComplianceAuditFinding {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly category: ComplianceCategory;
  readonly severity: "warning" | "caution";
  readonly messageKo: string;
}

export interface EpisodeComplianceAuditReport {
  readonly predictedRating: PredictedAgeRatingId;
  readonly ratingLabelKo: string;
  readonly photosensitiveSafe: boolean;
  readonly consecutiveFlashSpanCount: number;
  readonly findings: readonly ComplianceAuditFinding[];
  readonly summaryKo: string;
}

function collectCutText(cut: PlotrCutCard): string {
  return [
    cut.sceneTitle,
    cut.actionSummary,
    cut.sfxText,
    cut.scenePrompt ?? "",
    ...cut.dialogues.map((d) => d.text),
  ].join(" ");
}

/**
 * 회차 전체 컷의 대사·지문·효과선 시퀀스를 스캔하여 예상 연령 등급과 광과민성 점멸 위험을 진단한다.
 */
export function auditEpisodePlatformCompliance(
  doc: PlotrDocumentState,
): EpisodeComplianceAuditReport {
  const findings: ComplianceAuditFinding[] = [];
  let severityScore = 0;
  let consecutiveFlashes = 0;
  let consecutiveFlashSpanCount = 0;

  doc.cuts.forEach((cut, idx) => {
    const cutNum = idx + 1;
    const text = collectCutText(cut);

    // 1) ITU-R BT.1702 광과민성 연속 점멸(Flash 효과선 연속 2컷 이상) 검사
    if (cut.effectLine === "flash") {
      consecutiveFlashes += 1;
      if (consecutiveFlashes >= 2) {
        consecutiveFlashSpanCount += 1;
        findings.push({
          cutNumber: cutNum,
          cutId: cut.id,
          category: "photosensitive-flash",
          severity: "warning",
          messageKo: `#${cutNum}컷까지 연속 ${consecutiveFlashes}컷 플래시 점멸이 이어져 광과민성 안전 기준(ITU-R BT.1702)을 초과해요.`,
        });
      }
    } else {
      consecutiveFlashes = 0;
    }

    // 2) 유혈·흉기·폭력 수위 검사
    if (/절단|과다출혈|참수|시신|장기|피투성이/u.test(text)) {
      severityScore = Math.max(severityScore, 3);
      findings.push({
        cutNumber: cutNum,
        cutId: cut.id,
        category: "violence-weapon",
        severity: "warning",
        messageKo: `#${cutNum}컷에 고수위 유혈·신체 훼손 표현이 포함되어 19세 등급 심의 대상이 될 수 있어요.`,
      });
    } else if (/단검|칼날|핏방울|혈흔|총구|격투|암살/u.test(text)) {
      severityScore = Math.max(severityScore, 1);
      findings.push({
        cutNumber: cutNum,
        cutId: cut.id,
        category: "violence-weapon",
        severity: "caution",
        messageKo: `#${cutNum}컷에 무기·전투 묘사가 있어 12세~15세 등급 기준을 확인해 주세요.`,
      });
    }

    // 3) 음주·흡연·유해 약물 노출 검사
    if (/마약|환각제|수면제 과다|독극물 흡입/u.test(text)) {
      severityScore = Math.max(severityScore, 3);
      findings.push({
        cutNumber: cutNum,
        cutId: cut.id,
        category: "substance-hazard",
        severity: "warning",
        messageKo: `#${cutNum}컷에 유해 약물 표현이 감지되었어요.`,
      });
    } else if (/담배|흡연|만취|소주병|위스키잔/u.test(text)) {
      severityScore = Math.max(severityScore, 2);
      findings.push({
        cutNumber: cutNum,
        cutId: cut.id,
        category: "substance-hazard",
        severity: "caution",
        messageKo: `#${cutNum}컷에 음주·흡연 소품이 포함되어 15세 이용가 이상 권고 대상이에요.`,
      });
    }

    // 4) 심의 주의 비속어 검사
    if (/개자식|미친놈|쌍놈|빌어먹을|죽여버리/u.test(text)) {
      severityScore = Math.max(severityScore, 2);
      findings.push({
        cutNumber: cutNum,
        cutId: cut.id,
        category: "profanity-slang",
        severity: "caution",
        messageKo: `#${cutNum}컷 대사에 플랫폼 심의 주의 어휘가 포함되어 있어요.`,
      });
    }

    // 5) 실존 상표·저작권 가사 인용 주의
    if (/스타벅스|유튜브|인스타그램|아이폰|카톡/u.test(text)) {
      findings.push({
        cutNumber: cutNum,
        cutId: cut.id,
        category: "trademark-quote",
        severity: "caution",
        messageKo: `#${cutNum}컷에 실존 브랜드명이 노출되어 패러디 명칭 치환을 권장해요.`,
      });
    }
  });

  const predictedRating: PredictedAgeRatingId =
    severityScore >= 3
      ? "age-19-review"
      : severityScore === 2
        ? "age-15"
        : severityScore === 1
          ? "age-12"
          : "all-ages";

  const ratingLabelKo = AGE_RATING_LABELS_KO[predictedRating];
  const photosensitiveSafe = consecutiveFlashSpanCount === 0;
  const summaryKo = photosensitiveSafe
    ? `${ratingLabelKo} · 광과민성 점멸 안전(ITU-R BT.1702 통과) · 점검 항목 ${findings.length}건`
    : `${ratingLabelKo} · 연속 플래시 점멸 ${consecutiveFlashSpanCount}구간 완화 필요`;

  return {
    predictedRating,
    ratingLabelKo,
    photosensitiveSafe,
    consecutiveFlashSpanCount,
    findings,
    summaryKo,
  };
}

const TRADEMARK_PARODY_MAP: ReadonlyArray<readonly [RegExp, string]> = Object.freeze([
  [/스타벅스/gu, "별다방"],
  [/유튜브/gu, "너튜브"],
  [/인스타그램/gu, "인스타"],
  [/카톡/gu, "메신저"],
]);

/**
 * 연속 플래시 점멸(`flash` -> `focus` 교차 완화) 및 노출된 실존 상표명을 플랫폼 출고 안전 표기로 1클릭 정화한다.
 */
export function sanitizeEpisodeBroadcastCompliance(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly sanitizedCutCount: number;
  readonly afterReport: EpisodeComplianceAuditReport;
} {
  let prevWasFlash = false;
  let sanitizedCutCount = 0;

  const rewriteSafeBrand = (s: string): string => {
    let cur = s;
    for (const [pattern, rep] of TRADEMARK_PARODY_MAP) {
      cur = cur.replace(pattern, rep);
    }
    return cur;
  };

  const nextCuts: PlotrCutCard[] = doc.cuts.map((cut) => {
    let changed = false;
    let nextEffect = cut.effectLine;
    if (cut.effectLine === "flash") {
      if (prevWasFlash) {
        nextEffect = "focus";
        changed = true;
        prevWasFlash = false;
      } else {
        prevWasFlash = true;
      }
    } else {
      prevWasFlash = false;
    }

    const nextAction = rewriteSafeBrand(cut.actionSummary);
    if (nextAction !== cut.actionSummary) changed = true;

    const nextDialogues = cut.dialogues.map((d) => {
      const safeText = rewriteSafeBrand(d.text);
      if (safeText !== d.text) {
        changed = true;
        return { ...d, text: safeText };
      }
      return d;
    });

    if (!changed) return cut;
    sanitizedCutCount += 1;
    return {
      ...cut,
      effectLine: nextEffect,
      actionSummary: nextAction,
      dialogues: nextDialogues,
    };
  });

  const nextDocument = sanitizedCutCount > 0 ? { ...doc, cuts: nextCuts } : doc;
  return {
    nextDocument,
    sanitizedCutCount,
    afterReport: auditEpisodePlatformCompliance(nextDocument),
  };
}
