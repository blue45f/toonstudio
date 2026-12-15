/**
 * WCAG 2.2 / EPUB3 Media Overlays 접근성 오디오 내레이션 컴파일러 및
 * 단행본 스프레드 조판 통합 모듈.
 *
 * - NCName 유효 고유 프래그먼트 ID(`cut_${idx + 1}_${slug}`)를 cue·SMIL·XHTML 전역에서 공유.
 * - 확장자 보존 파일명 정규화(`.xhtml`, `.html`, `.mp3`, `.m4a`, `.ogg`, `.wav`).
 * - 빈 에피소드 fail-closed(0점, `needs-remediation`, 빈 `<seq>` 미방출).
 * - 실측 타임스탬프(`clipBeginMs`/`clipEndMs`) 우선 지원 + 추정 시 `estimatedTimings: true` 정직 표기.
 */

import {
  SPINE_TEXT_SAFETY_BUFFER_MM,
  reflowVerticalWebtoonToTankobon,
  type PlacedTankobonPanel,
  type SpineBalloonIntrusionWarning,
  type TankobonBindingDirection,
  type TankobonPageLayout,
  type TankobonPageSafeAreaMm,
  type TankobonPageSide,
  type TankobonReflowOptions,
  type TankobonReflowResult,
  type TankobonTrimMetrics,
  type TankobonTrimPreset,
  type VerticalCutBalloonBox,
  type VerticalWebtoonCutForPrint,
} from "./tankobon-spread-reflow";
import { escapeXmlEntity } from "./transmedia-ip-compiler";

export {
  SPINE_TEXT_SAFETY_BUFFER_MM,
  reflowVerticalWebtoonToTankobon,
  type PlacedTankobonPanel,
  type SpineBalloonIntrusionWarning,
  type TankobonBindingDirection,
  type TankobonPageLayout,
  type TankobonPageSafeAreaMm,
  type TankobonPageSide,
  type TankobonReflowOptions,
  type TankobonReflowResult,
  type TankobonTrimMetrics,
  type TankobonTrimPreset,
  type VerticalCutBalloonBox,
  type VerticalWebtoonCutForPrint,
};

export interface AccessibleCharacterExpression {
  readonly characterName: string;
  readonly expression: string;
}

export interface AccessibleDialogueSpec {
  readonly id: string;
  readonly speakerName?: string;
  readonly text: string;
}

export interface AccessibleSfxSpec {
  readonly label: string;
  readonly semanticMeaning?: string;
}

export interface AccessibleCutInput {
  readonly cutId: string;
  readonly declaredReadingOrder: number;
  readonly sceneDescription: string;
  readonly characterExpressions?: readonly AccessibleCharacterExpression[];
  readonly dialogues?: readonly AccessibleDialogueSpec[];
  readonly sfxItems?: readonly AccessibleSfxSpec[];
  readonly estimatedReadMs?: number;
  /** 실측 오디오 클립 시작/종료 시각(ms). 전 컷 제공 시 estimatedTimings=false로 반영 */
  readonly clipBeginMs?: number;
  readonly clipEndMs?: number;
}

export interface AccessibleEpisodeInput {
  readonly episodeId: string;
  readonly title: string;
  readonly language: string;
  readonly chapterFileName?: string;
  readonly audioFileName?: string;
  readonly cuts: readonly AccessibleCutInput[];
}

export type WcagAuditIssueKind =
  | "empty-episode"
  | "missing-alt-text"
  | "missing-speaker"
  | "missing-sfx-meaning"
  | "reading-order-inversion";

export interface WcagAuditIssue {
  readonly cutId: string;
  readonly kind: WcagAuditIssueKind;
  readonly severity: "error" | "warning";
  readonly wcagCriterion: string;
  readonly messageKo: string;
}

export interface AccessibleNarrationCue {
  readonly cutId: string;
  readonly fragmentId: string;
  readonly readingOrder: number;
  readonly smilParId: string;
  readonly clipBegin: string;
  readonly clipEnd: string;
  readonly durationMs: number;
  readonly narrationText: string;
}

export interface AccessibleNarrationCompileResult {
  readonly episodeId: string;
  readonly title: string;
  readonly language: string;
  readonly chapterFile: string;
  readonly audioFile: string;
  readonly wcagScore: number;
  readonly complianceGrade: "AAA-ready" | "AA-pass" | "needs-remediation";
  readonly estimatedTimings: boolean;
  readonly issues: readonly WcagAuditIssue[];
  readonly cues: readonly AccessibleNarrationCue[];
  readonly totalDurationMs: number;
  readonly epub3SmilXml: string;
  readonly epub3AriaHtmlSnippet: string;
}

function formatSmilClock(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const h = Math.floor(safeMs / 3_600_000);
  const m = Math.floor((safeMs % 3_600_000) / 60_000);
  const s = Math.floor((safeMs % 60_000) / 1000);
  const rem = safeMs % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(rem).padStart(3, "0")}`;
}

function sanitizeIdStem(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

function normalizeBcp47Language(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(trimmed)) return trimmed;
  return "ko";
}

/** 알려진 확장자(`.xhtml`, `.html`, `.mp3`, `.m4a` 등)를 먼저 분리한 뒤 베이스명만 안전 정규화한다. */
function sanitizeFileNameWithExtension(
  raw: string | undefined,
  fallbackBase: string,
  allowedExtensions: readonly string[],
  defaultExtension: string,
): string {
  const baseName = (raw ?? "").split(/[/\\]/).pop()?.trim() ?? "";
  let stem = baseName;
  let ext = defaultExtension;
  const lower = baseName.toLowerCase();
  for (const candidate of allowedExtensions) {
    if (lower.endsWith(candidate)) {
      stem = baseName.slice(0, baseName.length - candidate.length);
      ext = candidate;
      break;
    }
  }
  const safeStem = sanitizeIdStem(stem, fallbackBase);
  return `${safeStem}${ext}`;
}

function allocateUniqueFragmentId(cutId: string, idx: number, usedIds: Set<string>): string {
  const asciiSlug = cutId.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  const base = asciiSlug.length > 0 ? `cut_${idx + 1}_${asciiSlug}` : `cut_${idx + 1}`;
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let n = 2;
  while (usedIds.has(`${base}_${n}`)) n += 1;
  const unique = `${base}_${n}`;
  usedIds.add(unique);
  return unique;
}

function hasValidMeasuredTimings(cuts: readonly AccessibleCutInput[]): boolean {
  if (cuts.length === 0) return false;
  let prevEnd = 0;
  for (const cut of cuts) {
    if (
      typeof cut.clipBeginMs !== "number" ||
      typeof cut.clipEndMs !== "number" ||
      !Number.isFinite(cut.clipBeginMs) ||
      !Number.isFinite(cut.clipEndMs) ||
      cut.clipBeginMs < 0 ||
      cut.clipEndMs <= cut.clipBeginMs ||
      cut.clipBeginMs < prevEnd
    ) {
      return false;
    }
    prevEnd = cut.clipEndMs;
  }
  return true;
}

/** WCAG 2.2 체크리스트 점검 + EPUB3 Media Overlays(SMIL 3.0) 접근성 내레이션을 컴파일한다. */
export function compileAccessibleComicNarration(input: AccessibleEpisodeInput): AccessibleNarrationCompileResult {
  const language = normalizeBcp47Language(input.language);
  const chapterFile = sanitizeFileNameWithExtension(input.chapterFileName, "chapter", [".xhtml", ".html"], ".xhtml");
  const audioFile = `audio/${sanitizeFileNameWithExtension(input.audioFileName ?? input.episodeId, "narration", [".mp3", ".m4a", ".ogg", ".wav"], ".mp3")}`;

  if (input.cuts.length === 0) {
    const emptyIssue: WcagAuditIssue = {
      cutId: "(episode)",
      kind: "empty-episode",
      severity: "error",
      wcagCriterion: "WCAG 2.2 · 1.1.1 비텍스트 콘텐츠",
      messageKo: "에피소드에 내레이션할 컷이 0개입니다. 최소 1개 이상의 컷과 장면 설명이 필요합니다.",
    };
    return {
      episodeId: input.episodeId,
      title: input.title,
      language,
      chapterFile,
      audioFile,
      wcagScore: 0,
      complianceGrade: "needs-remediation",
      estimatedTimings: true,
      issues: [emptyIssue],
      cues: [],
      totalDurationMs: 0,
      epub3SmilXml: [
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
        "<smil xmlns=\"http://www.w3.org/ns/SMIL\" xmlns:epub=\"http://www.idpf.org/2007/ops\" version=\"3.0\">",
        "  <body>",
        "    <!-- 컷이 없어 Media Overlays 시퀀스를 생략했습니다 -->",
        "  </body>",
        "</smil>",
      ].join("\n"),
      epub3AriaHtmlSnippet: `<section id="episode" lang="${escapeXmlEntity(language)}" xml:lang="${escapeXmlEntity(language)}" aria-label="${escapeXmlEntity(input.title)}"></section>`,
    };
  }

  const issues: WcagAuditIssue[] = [];
  // 원본 선언 순서의 역전 여부를 -Infinity 기준으로 감사(0 이하 시작 오탐 방지)
  let prevOrder = Number.NEGATIVE_INFINITY;
  for (const cut of input.cuts) {
    if (!Number.isFinite(cut.declaredReadingOrder) || cut.declaredReadingOrder <= prevOrder) {
      issues.push({
        cutId: cut.cutId,
        kind: "reading-order-inversion",
        severity: "error",
        wcagCriterion: "WCAG 2.2 · 1.3.2 의미 있는 순서",
        messageKo: `컷 ${cut.cutId}의 읽기 순서(${cut.declaredReadingOrder})가 직전 컷(${prevOrder})과 역전·중복되었습니다.`,
      });
    }
    if (Number.isFinite(cut.declaredReadingOrder)) {
      prevOrder = Math.max(prevOrder, cut.declaredReadingOrder);
    }
  }

  // 출력 순서는 선언된 readingOrder 기준 안정 정렬(동일/비유한 시 원본 인덱스 보존)
  const orderedCuts = input.cuts
    .map((cut, originalIndex) => ({ cut, originalIndex }))
    .sort((a, b) => {
      const oa = Number.isFinite(a.cut.declaredReadingOrder) ? a.cut.declaredReadingOrder : Number.POSITIVE_INFINITY;
      const ob = Number.isFinite(b.cut.declaredReadingOrder) ? b.cut.declaredReadingOrder : Number.POSITIVE_INFINITY;
      return oa !== ob ? oa - ob : a.originalIndex - b.originalIndex;
    })
    .map((entry) => entry.cut);

  const useMeasuredTimings = hasValidMeasuredTimings(orderedCuts);
  const usedFragmentIds = new Set<string>();
  const cues: AccessibleNarrationCue[] = [];
  let clockCursorMs = 0;

  orderedCuts.forEach((cut, idx) => {
    const trimmedDesc = cut.sceneDescription.trim();
    if (Array.from(trimmedDesc).length < 6) {
      issues.push({
        cutId: cut.cutId,
        kind: "missing-alt-text",
        severity: "error",
        wcagCriterion: "WCAG 2.2 · 1.1.1 비텍스트 콘텐츠",
        messageKo: `컷 ${cut.cutId}의 장면 대체 텍스트가 비어 있거나 너무 짧습니다(6자 이상 권장).`,
      });
    }

    const parts: string[] = [
      trimmedDesc.length > 0 ? `컷 ${idx + 1}. ${trimmedDesc}` : `컷 ${idx + 1}. (장면 설명 보완 필요)`,
    ];
    if ((cut.characterExpressions ?? []).length > 0) {
      parts.push(
        `${(cut.characterExpressions ?? []).map((ce) => `${ce.characterName}의 표정은 ${ce.expression}`).join(", ")}.`,
      );
    }
    for (const dlg of cut.dialogues ?? []) {
      const speaker = dlg.speakerName?.trim() ?? "";
      if (speaker.length === 0) {
        issues.push({
          cutId: cut.cutId,
          kind: "missing-speaker",
          severity: "error",
          wcagCriterion: "WCAG 2.2 · 1.3.1 정보 및 관계",
          messageKo: `컷 ${cut.cutId} 대사(${dlg.id})에 화자 귀속이 누락되었습니다.`,
        });
        parts.push(`화자 미지정 대사: "${dlg.text.trim()}"`);
      } else {
        parts.push(`${speaker}: "${dlg.text.trim()}"`);
      }
    }
    for (const sfx of cut.sfxItems ?? []) {
      const meaning = sfx.semanticMeaning?.trim() ?? "";
      if (meaning.length === 0) {
        issues.push({
          cutId: cut.cutId,
          kind: "missing-sfx-meaning",
          severity: "warning",
          wcagCriterion: "WCAG 2.2 · 1.1.1 비텍스트 콘텐츠",
          messageKo: `컷 ${cut.cutId} 효과음 "${sfx.label}"에 의미 설명이 누락되었습니다.`,
        });
        parts.push(`효과음 ${sfx.label}.`);
      } else {
        parts.push(`효과음 ${sfx.label} (${meaning}).`);
      }
    }

    const narrationText = parts.join(" ");
    const fragmentId = allocateUniqueFragmentId(cut.cutId, idx, usedFragmentIds);
    let beginMs: number;
    let endMs: number;
    if (useMeasuredTimings && cut.clipBeginMs !== undefined && cut.clipEndMs !== undefined) {
      beginMs = Math.round(cut.clipBeginMs);
      endMs = Math.round(cut.clipEndMs);
      clockCursorMs = endMs;
    } else {
      const dur =
        typeof cut.estimatedReadMs === "number" && Number.isFinite(cut.estimatedReadMs) && cut.estimatedReadMs >= 500
          ? Math.round(cut.estimatedReadMs)
          : Math.max(1800, Array.from(narrationText).length * 95);
      beginMs = clockCursorMs;
      endMs = clockCursorMs + dur;
      clockCursorMs = endMs;
    }

    cues.push({
      cutId: cut.cutId,
      fragmentId,
      readingOrder: idx + 1,
      smilParId: `par_${fragmentId}`,
      clipBegin: formatSmilClock(beginMs),
      clipEnd: formatSmilClock(endMs),
      durationMs: endMs - beginMs,
      narrationText,
    });
  });

  const penalty = issues.reduce((sum, item) => sum + (item.severity === "error" ? 18 : 8), 0);
  const wcagScore = Math.max(0, 100 - penalty);
  const errorCount = issues.filter((i) => i.severity === "error").length;
  const complianceGrade: "AAA-ready" | "AA-pass" | "needs-remediation" =
    issues.length === 0 ? "AAA-ready" : errorCount === 0 && wcagScore >= 85 ? "AA-pass" : "needs-remediation";

  const seqId = `seq_${sanitizeIdStem(input.episodeId, "ep")}`;
  const smilLines: string[] = [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<smil xmlns=\"http://www.w3.org/ns/SMIL\" xmlns:epub=\"http://www.idpf.org/2007/ops\" version=\"3.0\">",
    "  <body>",
    `    <seq id="${escapeXmlEntity(seqId)}" epub:textref="${escapeXmlEntity(chapterFile)}#episode" epub:type="bodymatter chapter">`,
  ];
  const htmlLines: string[] = [
    `<section id="episode" lang="${escapeXmlEntity(language)}" xml:lang="${escapeXmlEntity(language)}" aria-label="${escapeXmlEntity(input.title)}">`,
  ];

  for (const cue of cues) {
    smilLines.push(
      `      <par id="${escapeXmlEntity(cue.smilParId)}">`,
      `        <text src="${escapeXmlEntity(chapterFile)}#${escapeXmlEntity(cue.fragmentId)}"/>`,
      `        <audio src="${escapeXmlEntity(audioFile)}" clipBegin="${cue.clipBegin}" clipEnd="${cue.clipEnd}"/>`,
      "      </par>",
    );
    htmlLines.push(
      `  <figure id="${escapeXmlEntity(cue.fragmentId)}" role="group" aria-label="컷 ${cue.readingOrder}">`,
      `    <figcaption>${escapeXmlEntity(cue.narrationText)}</figcaption>`,
      "  </figure>",
    );
  }
  smilLines.push("    </seq>", "  </body>", "</smil>");
  htmlLines.push("</section>");

  return {
    episodeId: input.episodeId,
    title: input.title,
    language,
    chapterFile,
    audioFile,
    wcagScore,
    complianceGrade,
    estimatedTimings: !useMeasuredTimings,
    issues,
    cues,
    totalDurationMs: clockCursorMs,
    epub3SmilXml: smilLines.join("\n"),
    epub3AriaHtmlSnippet: htmlLines.join("\n"),
  };
}
