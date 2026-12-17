import { describe, expect, it } from "vitest";

import {
  auditSpeakerLetteringPresets,
  checkLetteringReadability,
  colorContrastRatio,
  evaluateFontUsages,
  fontLicenseRecord,
  isValidHexColor,
  resolveSpeakerLetteringPreset,
  upsertFontLicenseRecord,
  validateFontLicenseLedger,
  validateSpeakerLetteringPresets,
  type FontLicenseLedger,
  type FontLicenseRecord,
  type SpeakerLetteringPreset,
} from "./font-license-ledger-model";

// 아래 기록은 테스트 입력값일 뿐 실제 폰트 라이선스 사실이 아니다.
const dialogueFont: FontLicenseRecord = {
  fontId: "font-dialogue",
  familyName: "대사체(테스트)",
  rights: { commercial: "allowed", embedding: "allowed", redistribution: "denied" },
  evidenceNote: "테스트 입력",
};
const narrationFont: FontLicenseRecord = {
  fontId: "font-narration",
  familyName: "나레이션체(테스트)",
  rights: { commercial: "allowed", embedding: "unknown", redistribution: "unknown" },
};
const ledger: FontLicenseLedger = { records: [dialogueFont, narrationFont] };

describe("폰트 라이선스 원장 판정", () => {
  it("쓰려는 용도가 모두 allowed면 통과하고 canShip이 true다", () => {
    const result = evaluateFontUsages(ledger, [
      { fontId: "font-dialogue", intendedUses: ["commercial", "embedding"] },
    ]);
    expect(result.results[0].status).toBe("allowed");
    expect(result.canShip).toBe(true);
  });

  it("denied 용도를 쓰려 하면 차단되고, unknown은 확인 필요로 남는다", () => {
    const result = evaluateFontUsages(ledger, [
      { fontId: "font-dialogue", intendedUses: ["commercial", "redistribution"] },
      { fontId: "font-narration", intendedUses: ["commercial", "embedding"] },
    ]);
    expect(result.results[0].status).toBe("blocked");
    expect(result.results[0].deniedUses).toEqual(["redistribution"]);
    expect(result.results[1].status).toBe("needs-confirmation");
    expect(result.results[1].unknownUses).toEqual(["embedding"]);
    expect(result.canShip).toBe(false);
    expect(result.blockedFontIds).toEqual(["font-dialogue"]);
    expect(result.needsConfirmationFontIds).toEqual(["font-narration"]);
  });

  it("권리 키가 빠져 있으면 allowed가 아니라 unknown으로 판정한다", () => {
    const partialLedger: FontLicenseLedger = {
      records: [
        { fontId: "font-partial", familyName: "부분체(테스트)", rights: { commercial: "allowed" } },
        { fontId: "font-empty", familyName: "빈기록체(테스트)", rights: {} },
      ],
    };
    const result = evaluateFontUsages(partialLedger, [
      { fontId: "font-partial", intendedUses: ["commercial", "embedding"] },
      { fontId: "font-empty", intendedUses: ["commercial"] },
    ]);
    expect(result.results[0].status).toBe("needs-confirmation");
    expect(result.results[0].unknownUses).toEqual(["embedding"]);
    expect(result.results[0].detail.ko).toContain("{familyName}");
    expect(result.results[0].detail.ko).not.toContain("부분체");
    expect(result.results[0].detailValues).toEqual({
      familyName: "부분체(테스트)",
      usesKo: "임베딩",
      usesEn: "embedding",
    });
    expect(result.results[1].status).toBe("needs-confirmation");
    expect(result.results[1].unknownUses).toEqual(["commercial"]);
    // 영어 값도 원시 id가 아니라 라벨 표기를 쓴다.
    expect(result.results[1].detailValues.usesEn).toBe("commercial use");
    expect(result.results[1].detailValues.usesKo).toBe("상업 사용");
    expect(result.canShip).toBe(false);

    // 알 수 없는 값도 허용으로 치지 않는다.
    const brokenLedger = {
      records: [
        { fontId: "font-broken", familyName: "깨진체(테스트)", rights: { commercial: "maybe" } },
      ],
    } as unknown as FontLicenseLedger;
    const broken = evaluateFontUsages(brokenLedger, [
      { fontId: "font-broken", intendedUses: ["commercial"] },
    ]);
    expect(broken.results[0].status).toBe("needs-confirmation");
    expect(broken.results[0].unknownUses).toEqual(["commercial"]);
  });

  it("기록이 없는 폰트는 허용으로 치지 않는다", () => {
    const result = evaluateFontUsages(ledger, [
      { fontId: "font-unknown", intendedUses: ["commercial"] },
    ]);
    expect(result.results[0].status).toBe("no-record");
    expect(result.results[0].familyName).toBeNull();
    expect(result.canShip).toBe(false);
    expect(result.needsConfirmationFontIds).toEqual(["font-unknown"]);
  });

  it("같은 폰트 요청은 용도를 합쳐 한 번만 판정하고, 용도 없는 요청은 통과가 아니다", () => {
    const merged = evaluateFontUsages(ledger, [
      { fontId: "font-dialogue", intendedUses: ["commercial"] },
      { fontId: "font-dialogue", intendedUses: ["redistribution"] },
    ]);
    expect(merged.results).toHaveLength(1);
    expect(merged.results[0].status).toBe("blocked");

    const noUse = evaluateFontUsages(ledger, [{ fontId: "font-dialogue", intendedUses: [] }]);
    expect(noUse.results[0].status).toBe("no-intended-use");
    expect(noUse.canShip).toBe(false);
    expect(evaluateFontUsages(ledger, []).canShip).toBe(false);
  });

  it("원장 중복·빈 이름은 오류로 드러나고 canShip을 막는다", () => {
    const broken: FontLicenseLedger = {
      records: [dialogueFont, { ...dialogueFont, familyName: " " }],
    };
    expect(validateFontLicenseLedger(broken).map((issue) => issue.code)).toEqual([
      "duplicate-font-id",
      "empty-family-name",
    ]);
    const result = evaluateFontUsages(broken, [
      { fontId: "font-dialogue", intendedUses: ["commercial"] },
    ]);
    expect(result.canShip).toBe(false);
  });

  it("upsert는 입력을 바꾸지 않고 같은 fontId 기록을 교체한다", () => {
    const updated = upsertFontLicenseRecord(ledger, {
      ...narrationFont,
      rights: { commercial: "allowed", embedding: "allowed", redistribution: "allowed" },
    });
    expect(ledger.records).toHaveLength(2);
    expect(fontLicenseRecord(ledger, "font-narration")?.rights.embedding).toBe("unknown");
    expect(fontLicenseRecord(updated, "font-narration")?.rights.embedding).toBe("allowed");
    expect(fontLicenseRecord(updated, "없는폰트")).toBeNull();
  });
});

describe("모바일 가독성 검사", () => {
  it("크기·행간이 기준 이상이면 readable이다", () => {
    const result = checkLetteringReadability({ id: "s1", fontSizePx: 16, lineHeightPx: 24 });
    expect(result.checkedAspects).toEqual(["font-size", "line-height"]);
    expect(result.readable).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("작은 글자와 좁은 행간을 각각 잡는다", () => {
    const result = checkLetteringReadability({ id: "s2", fontSizePx: 11, lineHeightRatio: 1.1 });
    expect(result.readable).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(["font-too-small", "line-height-too-tight"]);
  });

  it("재료가 없으면 검사하지 않고 readable은 null이다(통과로 치지 않음)", () => {
    const result = checkLetteringReadability({ id: "s3" });
    expect(result.checkedAspects).toEqual([]);
    expect(result.readable).toBeNull();
  });

  it("기준값은 호출자가 바꿀 수 있고, 한 줄 길이는 기준이 있을 때만 검사한다", () => {
    const sample = { id: "s4", fontSizePx: 12, charactersPerLine: 40 };
    expect(checkLetteringReadability(sample).issues.map((i) => i.code)).toEqual(["font-too-small"]);
    const relaxed = checkLetteringReadability(sample, {
      minFontSizePx: 12,
      minLineHeightRatio: 1.3,
      maxCharactersPerLine: 30,
    });
    expect(relaxed.checkedAspects).toEqual(["font-size", "line-length"]);
    expect(relaxed.issues.map((i) => i.code)).toEqual(["line-too-long"]);
  });
});

describe("목소리별 식자 프리셋", () => {
  const presets: SpeakerLetteringPreset[] = [
    {
      speakerId: "hero",
      speakerName: "주인공",
      fontId: "font-dialogue",
      fontSizePx: 16,
      lineHeightRatio: 1.4,
      colorHex: "#1a1a1a",
      emphasis: "normal",
    },
    {
      speakerId: "narrator",
      fontId: "font-narration",
      fontSizePx: 15,
      lineHeightRatio: 1.5,
      colorHex: "#444444",
      emphasis: "narration",
    },
  ];

  it("정상 프리셋은 오류가 없고 화자·기본값 순으로 찾는다", () => {
    expect(validateSpeakerLetteringPresets(presets)).toEqual([]);
    expect(resolveSpeakerLetteringPreset(presets, "hero")?.fontId).toBe("font-dialogue");
    expect(resolveSpeakerLetteringPreset(presets, "없는화자", "narrator")?.speakerId).toBe("narrator");
    expect(resolveSpeakerLetteringPreset(presets, "없는화자")).toBeNull();
  });

  it("중복 화자·빈 폰트·잘못된 크기·색 형식을 잡는다", () => {
    const issues = validateSpeakerLetteringPresets([
      presets[0],
      { ...presets[0], fontId: "", fontSizePx: 0, colorHex: "red" },
    ]);
    expect(issues.map((issue) => issue.code)).toEqual([
      "duplicate-speaker-id",
      "empty-font-id",
      "invalid-font-size",
      "invalid-color",
    ]);
    expect(isValidHexColor("#a1B2c3")).toBe(true);
    expect(isValidHexColor("#abc")).toBe(false);
  });

  it("대비 비율은 흑백에서 최대에 가깝고 같은 색에서는 1이며 잘못된 색은 null이다", () => {
    expect(colorContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(colorContrastRatio("#777777", "#777777")).toBeCloseTo(1);
    expect(colorContrastRatio("red", "#ffffff")).toBeNull();
  });

  it("audit는 형식·가독성·라이선스를 함께 보고, unknown 폰트가 있으면 ready가 아니다", () => {
    const audit = auditSpeakerLetteringPresets(presets, ledger, ["commercial", "embedding"]);
    expect(audit.presetIssues).toEqual([]);
    expect(audit.readability.every((result) => result.readable === true)).toBe(true);
    expect(audit.fontUsage.needsConfirmationFontIds).toEqual(["font-narration"]);
    expect(audit.ready).toBe(false);

    const confirmedLedger = upsertFontLicenseRecord(ledger, {
      ...narrationFont,
      rights: { commercial: "allowed", embedding: "allowed", redistribution: "unknown" },
    });
    expect(auditSpeakerLetteringPresets(presets, confirmedLedger, ["commercial", "embedding"]).ready).toBe(true);
  });

  it("가독성 문제가 있는 프리셋은 라이선스가 통과해도 ready가 아니다", () => {
    const tiny: SpeakerLetteringPreset[] = [{ ...presets[0], fontSizePx: 10 }];
    const audit = auditSpeakerLetteringPresets(tiny, ledger, ["commercial"]);
    expect(audit.fontUsage.canShip).toBe(true);
    expect(audit.readability[0].issues.map((issue) => issue.code)).toEqual(["font-too-small"]);
    expect(audit.ready).toBe(false);
  });
});

describe("font-license-ledger-model 빈 식별자", () => {
  it("fontId가 빈 기록은 그 문제만 올리고 다른 검사를 겹치지 않는다", () => {
    const issues = validateFontLicenseLedger({
      records: [{ fontId: "  ", familyName: "", rights: {} }],
    });
    expect(issues.map((issue) => issue.code)).toEqual(["empty-font-id"]);
  });

  it("speakerId가 빈 프리셋은 그 문제만 올리고 다른 검사를 겹치지 않는다", () => {
    const issues = validateSpeakerLetteringPresets([
      { speakerId: " ", fontId: "", fontSizePx: 0, colorHex: "red" },
    ]);
    expect(issues.map((issue) => issue.code)).toEqual(["empty-speaker-id"]);
  });
});
