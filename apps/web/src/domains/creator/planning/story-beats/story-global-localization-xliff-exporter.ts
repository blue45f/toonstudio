/**
 * 글로벌 동시 연재(Simulpub: 영어 EN · 일본어 세로쓰기 JA · 스페인어 ES) 식자 팽창률 & 의성어(SFX) 프리플라이트 감사기 및
 * OASIS XLIFF 1.2(`urn:oasis:names:tc:xliff:document:1.2`) 다국어 로컬라이제이션 마스터 컴파일러.
 *
 * - 한국어 원문 음절 대비 영문(1.62x)·스페인어(1.78x) 가로 식자 팽창률과 일본어 세로쓰기(縦書き) 루비 여유고를
 *   선할당 `Float64Array` 버퍼로 계산해 말풍선 넘침 위험 컷을 사전 적발한다.
 * - 한국어 만화 의성어·의태어(`쾅!`, `두근…`, `드드득`, `스윽`, `번쩍!`, `콰앙!`)를 북미 코믹스·일본 망가 표준 의성어로
 *   양방향 매핑한 OASIS XLIFF 1.2(`.xlf`) 표준 번역 교환 문서를 직렬화하고 구조 무결성을 검증한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export type GlobalSimulpubLocaleId = "en-US" | "ja-JP" | "es-LA";

export interface CutSimulpubExpansionAudit {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly koreanCharCount: number;
  readonly projectedEnChars: number;
  readonly projectedEsChars: number;
  readonly japaneseVerticalLines: number;
  readonly balloonBudgetChars: number;
  readonly overflowRisk: boolean;
  readonly mappedSfxEn: string | null;
  readonly mappedSfxJa: string | null;
}

export interface GlobalSimulpubPreflightReport {
  readonly cuts: readonly CutSimulpubExpansionAudit[];
  readonly overflowCutNumbers: readonly number[];
  readonly unmappedSfxCutNumbers: readonly number[];
  readonly transUnitCount: number;
  readonly readinessScore: number;
  readonly isSimulpubReady: boolean;
  readonly summaryKo: string;
}

const KOREAN_SFX_LEXICON: readonly {
  readonly pattern: RegExp;
  readonly en: string;
  readonly ja: string;
}[] = [
  { pattern: /콰앙|쾅/u, en: "KABOOM!", ja: "ドォン！" },
  { pattern: /두근|콩닥/u, en: "BA-DUMP...", ja: "ドキッ…" },
  { pattern: /드드득|쿠구궁/u, en: "RUMBLE...", ja: "ゴゴゴ…" },
  { pattern: /스윽|슥/u, en: "SWISH", ja: "スッ" },
  { pattern: /번쩍|파앗/u, en: "FLASH!", ja: "カッ！" },
  { pattern: /챙|카앙/u, en: "CLANG!", ja: "キィン！" },
  { pattern: /휘이잉|쏴아/u, en: "WHOOSH...", ja: "ザァァ…" },
  { pattern: /덜컥|철컥/u, en: "CLACK!", ja: "ガチャン！" },
];

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

function lookupSfxGloss(sfxText: string): {
  readonly en: string | null;
  readonly ja: string | null;
  readonly matched: boolean;
} {
  const clean = sfxText.trim();
  if (!clean) return { en: null, ja: null, matched: true };
  for (const item of KOREAN_SFX_LEXICON) {
    if (item.pattern.test(clean)) {
      return { en: item.en, ja: item.ja, matched: true };
    }
  }
  return { en: `[SFX: ${clean}]`, ja: `[効果音: ${clean}]`, matched: false };
}

/**
 * 회차 대사와 효과음의 글로벌 3개 권역(EN/JA/ES) 식자 팽창률 및 말풍선 여유 공간을 선할당 `Float64Array`로 감사한다.
 */
export function auditGlobalSimulpubLocalization(
  doc: PlotrDocumentState,
): GlobalSimulpubPreflightReport {
  const n = doc.cuts.length;
  if (n === 0) {
    return {
      cuts: [],
      overflowCutNumbers: [],
      unmappedSfxCutNumbers: [],
      transUnitCount: 0,
      readinessScore: 100,
      isSimulpubReady: true,
      summaryKo: "컷이 없어 글로벌 동시 연재 식자 진단을 생략했어요.",
    };
  }

  const koCounts = new Float64Array(n);
  const budgets = new Float64Array(n);

  for (let i = 0; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    let chars = 0;
    for (const d of cut.dialogues) {
      chars += d.text.replace(/\s+/gu, "").length;
    }
    koCounts[i] = chars;
    const heightWeight = Math.max(0.6, cut.panelHeightWeight ?? 1.0);
    // 컷 세로 비중과 말풍선 수에 비례하는 영문/스페인어 안전 식자 허용 글자수 예산
    const balloonSlots = Math.max(1, cut.dialogues.length);
    budgets[i] = Math.round((46 + balloonSlots * 26) * heightWeight);
  }

  const cuts: CutSimulpubExpansionAudit[] = [];
  const overflowCutNumbers: number[] = [];
  const unmappedSfxCutNumbers: number[] = [];
  let transUnitCount = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    const ko = koCounts[i]!;
    const projectedEn = Math.ceil(ko * 1.62);
    const projectedEs = Math.ceil(ko * 1.78);
    const jaLines = Math.max(1, Math.ceil((ko * 1.25) / 11));
    const budget = budgets[i]!;
    const overflow = projectedEs > budget;
    if (overflow) overflowCutNumbers.push(i + 1);

    const sfxGloss = lookupSfxGloss(cut.sfxText);
    if (!sfxGloss.matched) unmappedSfxCutNumbers.push(i + 1);

    transUnitCount += cut.dialogues.filter((d) => d.text.trim().length > 0).length;
    if (cut.sfxText.trim()) transUnitCount += 1;

    cuts.push({
      cutNumber: i + 1,
      cutId: cut.id,
      koreanCharCount: ko,
      projectedEnChars: projectedEn,
      projectedEsChars: projectedEs,
      japaneseVerticalLines: jaLines,
      balloonBudgetChars: budget,
      overflowRisk: overflow,
      mappedSfxEn: sfxGloss.en,
      mappedSfxJa: sfxGloss.ja,
    });
  }

  const rawScore = 100 - overflowCutNumbers.length * 16 - unmappedSfxCutNumbers.length * 6;
  const readinessScore = Math.max(15, Math.min(100, Math.round(rawScore)));
  const isSimulpubReady = overflowCutNumbers.length === 0;

  const summaryKo = isSimulpubReady
    ? `글로벌 EN/JA/ES 식자 안전 ${readinessScore}점 (${transUnitCount}개 번역 유닛)`
    : `다국어 식자 넘침 주의 ${overflowCutNumbers.length}컷(#${overflowCutNumbers.join(",#")}) · 준비도 ${readinessScore}점`;

  return {
    cuts,
    overflowCutNumbers,
    unmappedSfxCutNumbers,
    transUnitCount,
    readinessScore,
    isSimulpubReady,
    summaryKo,
  };
}

export interface SimulpubHeadroomOptimizationResult {
  readonly nextDocument: PlotrDocumentState;
  readonly expandedCutCount: number;
  readonly beforeReport: GlobalSimulpubPreflightReport;
  readonly afterReport: GlobalSimulpubPreflightReport;
}

/**
 * 한국어 대사 원문은 100% 보존하면서 영문·스페인어 1.78배 팽창 시 말풍선 넘침이 예상되는 컷의
 * 세로 여백 비중(`panelHeightWeight`)을 안전 범위로 확장해 글로벌 동시 연재 식자 공간을 확보한다.
 */
export function prepareEpisodeGlobalSimulpubHeadroom(
  doc: PlotrDocumentState,
): SimulpubHeadroomOptimizationResult {
  const beforeReport = auditGlobalSimulpubLocalization(doc);
  if (beforeReport.overflowCutNumbers.length === 0) {
    return {
      nextDocument: doc,
      expandedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const auditByCutId = new Map(beforeReport.cuts.map((c) => [c.cutId, c]));
  let expandedCutCount = 0;

  const nextCuts = doc.cuts.map((cut) => {
    const audit = auditByCutId.get(cut.id);
    if (!audit || !audit.overflowRisk) return cut;
    const balloonSlots = Math.max(1, cut.dialogues.length);
    const neededWeight = Math.min(
      1.85,
      Number(((audit.projectedEsChars + 6) / (46 + balloonSlots * 26)).toFixed(2)),
    );
    const currentWeight = cut.panelHeightWeight ?? 1.0;
    if (neededWeight <= currentWeight) return cut;
    expandedCutCount += 1;
    return {
      ...cut,
      panelHeightWeight: neededWeight,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    expandedCutCount,
    beforeReport,
    afterReport: auditGlobalSimulpubLocalization(nextDocument),
  };
}

export interface CompiledSimulpubXliffResult {
  readonly xliffXml: string;
  readonly unitCount: number;
  readonly targetLocales: readonly GlobalSimulpubLocaleId[];
  readonly preflight: GlobalSimulpubPreflightReport;
}

/**
 * 회차 대사·내레이션·효과음을 OASIS XLIFF 1.2(`urn:oasis:names:tc:xliff:document:1.2`) 표준 XML로 직렬화한다.
 */
export function compileGlobalSimulpubXliff12(
  doc: PlotrDocumentState,
  targetLocales: readonly GlobalSimulpubLocaleId[] = ["en-US", "ja-JP"],
): CompiledSimulpubXliffResult {
  const preflight = auditGlobalSimulpubLocalization(doc);
  const safeOriginal = escapeXml((doc.title.trim() || doc.projectId || "episode").replace(/\s+/gu, "-"));
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">`,
  ];

  let totalUnits = 0;
  for (const locale of targetLocales) {
    lines.push(
      `  <file original="${safeOriginal}" source-language="ko-KR" target-language="${locale}" datatype="plaintext">`,
      `    <body>`,
    );

    for (let i = 0; i < doc.cuts.length; i += 1) {
      const cut = doc.cuts[i]!;
      const cutAudit = preflight.cuts[i]!;
      const perDlgBudget = Math.max(
        24,
        Math.round(cutAudit.balloonBudgetChars / Math.max(1, cut.dialogues.length)),
      );

      for (let dIdx = 0; dIdx < cut.dialogues.length; dIdx += 1) {
        const dlg = cut.dialogues[dIdx]!;
        const cleanText = dlg.text.trim();
        if (!cleanText) continue;
        const unitId = `c${i + 1}_d${dIdx + 1}`;
        const noteText = `Cut #${i + 1} | Speaker: ${dlg.speaker || "내레이션"} | Kind: ${dlg.kind} | Emotion: ${cut.emotionBeat} | Shot: ${cut.cameraShot}`;
        lines.push(
          `      <trans-unit id="${unitId}" resname="cut-${i + 1}-dialogue-${dIdx + 1}" maxwidth="${perDlgBudget}" size-unit="char">`,
          `        <source xml:lang="ko-KR">${escapeXml(cleanText)}</source>`,
          `        <target xml:lang="${locale}" state="needs-translation"></target>`,
          `        <note>${escapeXml(noteText)}</note>`,
          `      </trans-unit>`,
        );
        if (locale === targetLocales[0]) totalUnits += 1;
      }

      const cleanSfx = cut.sfxText.trim();
      if (cleanSfx) {
        const sfxTarget =
          locale === "ja-JP" ? cutAudit.mappedSfxJa ?? "" : cutAudit.mappedSfxEn ?? "";
        lines.push(
          `      <trans-unit id="c${i + 1}_sfx" resname="cut-${i + 1}-sfx" maxwidth="24" size-unit="char">`,
          `        <source xml:lang="ko-KR">${escapeXml(cleanSfx)}</source>`,
          `        <target xml:lang="${locale}" state="needs-review-translation">${escapeXml(sfxTarget)}</target>`,
          `        <note>${escapeXml(`Cut #${i + 1} SFX Lettering | EffectLine: ${cut.effectLine}`)}</note>`,
          `      </trans-unit>`,
        );
        if (locale === targetLocales[0]) totalUnits += 1;
      }
    }

    lines.push(`    </body>`, `  </file>`);
  }

  lines.push(`</xliff>`);
  return {
    xliffXml: lines.join("\n"),
    unitCount: totalUnits,
    targetLocales,
    preflight,
  };
}

/**
 * 직렬화된 OASIS XLIFF 1.2 문서의 루트 네임스페이스·`<file>`·`<trans-unit>` 태그 균형을 검증한다.
 */
export function verifyXliff12Document(xliffXml: string): {
  readonly valid: boolean;
  readonly fileBlockCount: number;
  readonly transUnitCount: number;
  readonly errorKo?: string;
} {
  if (!xliffXml.includes('xmlns="urn:oasis:names:tc:xliff:document:1.2"')) {
    return { valid: false, fileBlockCount: 0, transUnitCount: 0, errorKo: "OASIS XLIFF 1.2 URN 네임스페이스가 누락됐어요." };
  }
  const openFiles = (xliffXml.match(/<file\s/gu) ?? []).length;
  const closeFiles = (xliffXml.match(/<\/file>/gu) ?? []).length;
  if (openFiles === 0 || openFiles !== closeFiles) {
    return { valid: false, fileBlockCount: openFiles, transUnitCount: 0, errorKo: "<file> 블록 개폐 수가 일치하지 않아요." };
  }
  const openUnits = (xliffXml.match(/<trans-unit\s/gu) ?? []).length;
  const closeUnits = (xliffXml.match(/<\/trans-unit>/gu) ?? []).length;
  if (openUnits !== closeUnits) {
    return { valid: false, fileBlockCount: openFiles, transUnitCount: openUnits, errorKo: "<trans-unit> 개폐 태그가 손상됐어요." };
  }
  return {
    valid: true,
    fileBlockCount: openFiles,
    transUnitCount: openUnits,
  };
}
