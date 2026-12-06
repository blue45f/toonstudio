/**
 * fresh-ideas-cliffhanger-pull-audit.ts
 *
 * 3컷·4컷 콘티 패킷의 엔딩 컷(마지막 컷)이 독자의 다음 화 클릭·스크롤 지속을 얼마나 강하게 견인하는지
 * 4개 차원(미해결 질문 고리, 시선 정지 구도·조명 대비, 말풍선 압축 경제성, 정보 비대칭 반전)으로 정량 진단한다.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

import type { FreshIdeasThreeCutStoryboardPacket } from "./fresh-ideas-storyboard-seed-packet";

export type CliffhangerPullGradeId = "strong-pull" | "needs-sharpening" | "exposition-heavy";

export interface CliffhangerPullAuditReport {
  readonly packetId: string;
  readonly finalCutNumber: 1 | 2 | 3 | 4;
  readonly totalPullScore: number;
  readonly gradeId: CliffhangerPullGradeId;
  readonly gradeLabelKo: string;
  readonly dimensions: {
    readonly unansweredQuestionScore: number;
    readonly visualFreezeContrastScore: number;
    readonly dialogueEconomyScore: number;
    readonly asymmetryTurnScore: number;
  };
  readonly summaryBadgeKo: string;
  readonly rewritePrescriptionKo: string;
}

function countNonSpaceChars(text: string): number {
  return text.replace(/\s+/gu, "").length;
}

export function auditStoryboardCliffhangerPull(
  packet: FreshIdeasThreeCutStoryboardPacket,
  transformText: (raw: string) => string = (raw) => raw,
): CliffhangerPullAuditReport {
  const finalCut = packet.cuts[packet.cuts.length - 1];
  const finalDialogue = transformText(finalCut?.dialogueDraftKo ?? "").trim();
  const charCount = countNonSpaceChars(finalDialogue);
  const shotCode = finalCut?.cameraShotCode ?? "MS";
  const lighting = finalCut?.lightingHintKo ?? "";

  let unansweredQuestionScore = 15;
  if (/[?？]|(?:\.{3}|…)|(?:누가|왜|설마|아직|열렸|숨겨|비밀|진짜)/u.test(finalDialogue)) {
    unansweredQuestionScore = 24;
  } else if (/(?:따라서|결론적으로|정리하면|완료했습|해결됐)/u.test(finalDialogue)) {
    unansweredQuestionScore = 8;
  }

  let visualFreezeContrastScore = 16;
  if (shotCode === "ECU" || shotCode === "CU" || shotCode === "EWS" || shotCode === "LOW") {
    visualFreezeContrastScore += 6;
  }
  if (/(?:역광|실루엣|림라이트|명암|대비|그림자|차갑게)/u.test(lighting)) {
    visualFreezeContrastScore = Math.min(25, visualFreezeContrastScore + 3);
  }

  const dialogueEconomyScore =
    charCount === 0 ? 23 : charCount <= 28 ? 25 : charCount <= 45 ? 18 : 7;

  const prevCut = packet.cuts.length >= 2 ? packet.cuts[packet.cuts.length - 2] : undefined;
  const shotChanged = prevCut ? prevCut.cameraShotCode !== shotCode : true;
  let asymmetryTurnScore = shotChanged ? 19 : 13;
  if (packet.isHybrid4060 || /(?:반전|뒤집|균열|충돌|사각지대|클리프행어)/u.test(finalCut?.beatRoleKo ?? "")) {
    asymmetryTurnScore = Math.min(25, asymmetryTurnScore + 5);
  }

  const totalPullScore =
    unansweredQuestionScore +
    visualFreezeContrastScore +
    dialogueEconomyScore +
    asymmetryTurnScore;

  const gradeId: CliffhangerPullGradeId =
    charCount > 45 || dialogueEconomyScore <= 10
      ? "exposition-heavy"
      : totalPullScore >= 82
        ? "strong-pull"
        : "needs-sharpening";

  const gradeLabelKo =
    gradeId === "strong-pull"
      ? "강력 견인"
      : gradeId === "exposition-heavy"
        ? "설명 과밀 경고"
        : "반전 고리 보강 권장";

  const rewritePrescriptionKo =
    gradeId === "exposition-heavy"
      ? `마지막 컷 대사(${charCount}자)가 길어 클리프행어 탄력이 떨어집니다. 설명 문장을 걷어내고 25자 이내 미완결 질문이나 단문 선언으로 압축하세요.`
      : gradeId === "needs-sharpening"
        ? `마지막 컷(${shotCode})에 역광 실루엣 또는 결정적 단서 클로즈업(ECU)을 배치하고 대사 끝을 미해결 의문으로 열어 다음 화 클릭 유인을 높이세요.`
        : `마지막 컷(${shotCode} · ${charCount}자)의 압축 호흡과 시선 정지 대비가 안정적으로 잠겨 있습니다.`;

  return Object.freeze({
    packetId: packet.packetId,
    finalCutNumber: finalCut?.cutNumber ?? 3,
    totalPullScore,
    gradeId,
    gradeLabelKo,
    dimensions: Object.freeze({
      unansweredQuestionScore,
      visualFreezeContrastScore,
      dialogueEconomyScore,
      asymmetryTurnScore,
    }),
    summaryBadgeKo: `엔딩 견인력 ${totalPullScore}/100 (${gradeLabelKo})`,
    rewritePrescriptionKo,
  });
}
