import { describe, expect, it } from "vitest";

import {
  SAMPLE_DIALOGUE_EXCHANGE_ROWS,
  auditLocalizationMetrics,
  diffDialogueExchangeRows,
  estimateBalloonVisualWidth,
  exportDialogueToCsv,
  exportDialogueToJson,
  parseDialogueFromCsv,
  parseDialogueFromJson,
  type DialogueExchangeRow,
} from "./studio-dialogue-csv-exchange";

describe("studio-dialogue-csv-exchange (글로벌 식자·번역 CSV/JSON 양방향 교환)", () => {
  it("UTF-8 BOM, 다중 줄 따옴표, 이스케이프 따옴표(\"\"), CRLF/LF를 무손실 왕복 변환한다", () => {
    const rows: readonly DialogueExchangeRow[] = [
      {
        cutId: "CUT_010",
        balloonId: "B101",
        speaker: "주인공",
        sourceKo: '그가 말했다.\n"절대 뒤돌아보지 마, 지금 뛰어!"',
        targetEn: 'He said,\n"Never look back, run now!"',
        targetJa: "彼は言った。\n「絶対に振り返るな、今すぐ走れー！」",
        targetId: 'Dia berkata,\n"Jangan pernah menoleh, lari sekarang!"',
        targetVi: 'Anh ấy nói,\n"Đừng bao giờ quay lại, chạy ngay đi!"',
        targetTh: "เขาพูดว่า อย่าหันหลังกลับ",
        sfxNote: '문 쾅: "콰앙!"',
        verticalJa: true,
        status: "reviewed",
      },
    ];

    const csv = exportDialogueToCsv(rows, { includeBom: true, lineEnding: "\r\n" });
    expect(csv.startsWith("\uFEFFcutId,balloonId,speaker")).toBe(true);
    expect(csv).toContain('""절대 뒤돌아보지 마, 지금 뛰어!""');

    const parsedCrlf = parseDialogueFromCsv(csv);
    expect(parsedCrlf.ok).toBe(true);
    expect(parsedCrlf.hadBom).toBe(true);
    expect(parsedCrlf.rows).toEqual(rows);

    // LF 줄바꿈 + BOM 없는 CSV도 동일하게 파싱
    const lfCsv = csv.slice(1).replace(/\r\n/gu, "\n");
    const parsedLf = parseDialogueFromCsv(lfCsv);
    expect(parsedLf.ok).toBe(true);
    expect(parsedLf.hadBom).toBe(false);
    expect(parsedLf.rows).toEqual(rows);

    // JSON 직렬화/역직렬화 왕복
    const json = exportDialogueToJson(rows, { seriesTitle: "게이트 브레이커", episodeLabel: "49화" });
    const parsedJson = parseDialogueFromJson(json);
    expect(parsedJson.ok).toBe(true);
    expect(parsedJson.rows).toEqual(rows);
  });

  it("닫히지 않은 따옴표나 필수 컬럼 누락 시 명확한 오류를 반환한다", () => {
    const missingHeader = parseDialogueFromCsv("speaker,sourceKo\n서연,안녕");
    expect(missingHeader.ok).toBe(false);
    expect(missingHeader.errors.some((e) => e.includes("cutId"))).toBe(true);

    const unclosedQuote = parseDialogueFromCsv('cutId,balloonId,sourceKo\nCUT_001,B001,"닫히지 않은 대사');
    expect(unclosedQuote.ok).toBe(false);
    expect(unclosedQuote.errors.some((e) => e.includes("큰따옴표"))).toBe(true);
  });

  it("말풍선 단위 added / updated / unchanged / removed Diff를 정확히 계산하고 기존 행을 안전하게 병합한다", () => {
    const base = SAMPLE_DIALOGUE_EXCHANGE_ROWS;
    const incoming: readonly DialogueExchangeRow[] = [
      // B001: 영어 축약 수정 (updated)
      {
        ...base[0],
        targetEn: "Hold on, stop!",
        status: "reviewed",
      },
      // B002: 변경 없음 (unchanged)
      { ...base[1] },
      // B003: 누락 (removed 목록에 기록되나 mergedRows에서는 보존)
      // B004: 변경 없음 (unchanged)
      { ...base[3] },
      // B005: 신규 추가 (added)
      {
        cutId: "CUT_004",
        balloonId: "B005",
        speaker: "도현",
        sourceKo: "다음 컷으로 넘어가자.",
        targetEn: "Let's move to the next cut.",
        targetJa: "次のカットに進もう。",
        targetId: "Ayo lanjut ke adegan berikutnya.",
        targetVi: "Sang khung tiếp theo thôi.",
        targetTh: "ไปฉากถัดไปกันเถอะ",
        sfxNote: "",
        verticalJa: true,
        status: "translated",
      },
    ];

    const diff = diffDialogueExchangeRows(base, incoming);
    expect(diff.addedCount).toBe(1);
    expect(diff.updatedCount).toBe(1);
    expect(diff.unchangedCount).toBe(2);
    expect(diff.removedCount).toBe(1);
    expect(diff.updated[0].changedFields.map((c) => c.field)).toEqual(["targetEn", "status"]);
    // 기존 B003이 보존되고 신규 B005가 추가되어 총 5행
    expect(diff.mergedRows.length).toBe(5);
    expect(diff.mergedRows.find((r) => r.balloonId === "B001")?.targetEn).toBe("Hold on, stop!");
    expect(diff.mergedRows.find((r) => r.balloonId === "B003")).toBeTruthy();
  });

  it("영문·인도네시아어 1.45배 초과 팽창, 일본어 세로쓰기 기호 회전, 태국어 무띄어쓰기, 누락 번역을 모두 감지한다", () => {
    const audit = auditLocalizationMetrics(SAMPLE_DIALOGUE_EXCHANGE_ROWS);

    expect(audit.totalBalloons).toBe(4);
    expect(audit.totalMissingTranslations).toBe(2); // B003 targetTh, B004 targetId
    expect(audit.lengthExpansionCount).toBe(2); // B001 EN + B001 ID
    expect(audit.verticalJaAdvisoryCount).toBe(2); // B001 'ー', B003 '3' + '…'
    expect(audit.thaiWrapAdvisoryCount).toBe(1); // B001 unbroken Thai run

    const enAlert = audit.warnings.find(
      (w) => w.kind === "length-expansion" && w.locale === "en" && w.balloonId === "B001",
    );
    expect(enAlert).toBeTruthy();
    expect((enAlert?.metricValue ?? 0) > 1.45).toBe(true);

    const jaAlert = audit.warnings.find(
      (w) => w.kind === "ja-vertical-rotation" && w.balloonId === "B001",
    );
    expect(jaAlert?.messageKo).toContain("ー");

    const thAlert = audit.warnings.find(
      (w) => w.kind === "th-word-wrap" && w.balloonId === "B001",
    );
    expect(thAlert?.messageKo).toContain("U+200B");

    expect(estimateBalloonVisualWidth("안녕")).toBe(2);
    expect(estimateBalloonVisualWidth("")).toBe(0);
  });
});
