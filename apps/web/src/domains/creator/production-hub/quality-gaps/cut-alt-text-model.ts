/**
 * 컷 대체텍스트 + 대사 스크립트 내보내기 — 순수 판정·생성 모델.
 *
 * 컷마다 대체텍스트가 있는지 검사하고, 대사를 화자·지문이 구분되는
 * 스크립트 텍스트로 내보낸다. 화자를 모르면 "화자 미상"으로 적어
 * 지어내지 않고, 장식 컷은 대체텍스트가 비어 있어도 누락으로 세지 않는다
 * (단, 장식 컷임이 명시된 경우에만). 스크립트에 장식 컷이 남을 때는
 * "(대체텍스트 없음)"이나 "(대사 없음)" 대신 늘 "(장식 컷)"으로 적는다.
 */
import type { BilingualLabel } from "../production-labels";

/**
 * dialogue=말풍선 대사 · narration=내레이션 · sound-effect=효과음 ·
 * stage-direction=지문(장면·행동 설명)
 */
export type DialogueLineKind = "dialogue" | "narration" | "sound-effect" | "stage-direction";

export interface DialogueLine {
  readonly kind: DialogueLineKind;
  /** 화자 이름. 대사인데 모르면 비워 두면 "화자 미상"으로 내보낸다. */
  readonly speaker?: string;
  readonly text: string;
}

export interface CutAltTextInput {
  readonly cutId: string;
  /** 회차 안에서 보여 줄 컷 이름(예: "12컷"). */
  readonly label: string;
  /** 컷 대체텍스트. 없으면 undefined. */
  readonly altText?: string;
  /** 장식용 컷이라 대체텍스트를 비워 두는 것이 의도인 경우 true. */
  readonly decorative?: boolean;
  readonly dialogueLines: readonly DialogueLine[];
}

// ---------------------------------------------------------------------------
// 대체텍스트 완성도 검사
// ---------------------------------------------------------------------------

export type AltTextStatus = "complete" | "missing" | "decorative" | "needs-review";

export interface AltTextFinding {
  readonly code: "alt-missing" | "alt-too-short" | "alt-equals-label";
  readonly severity: "error" | "warn";
  /**
   * 표시 문구 템플릿. 컷 이름 같은 사용자 입력은 넣지 않고 `{label}`·`{length}`
   * 자리표시로 두며, 실제 값은 detailValues로 따로 건넨다.
   */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export interface CutAltTextResult {
  readonly cutId: string;
  readonly label: string;
  readonly status: AltTextStatus;
  readonly findings: readonly AltTextFinding[];
}

export interface AltTextCheckOptions {
  /**
   * 이보다 짧으면 "너무 짧음" 경고를 낸다(문자 수). 0이면 짧음 검사를 하지 않는다.
   * 권장 길이는 작품마다 달라 호출자가 조정할 수 있게 열어 둔다.
   */
  readonly minRecommendedLength?: number;
}

export const DEFAULT_MIN_RECOMMENDED_ALT_LENGTH = 12;

/**
 * 컷 하나의 대체텍스트를 검사한다.
 * - 장식 컷(decorative)이면 비어 있어도 decorative로 통과시킨다.
 * - 비어 있으면 missing(error), 너무 짧거나 컷 이름과 똑같으면 needs-review(warn).
 */
export function evaluateCutAltText(
  cut: CutAltTextInput,
  options: AltTextCheckOptions = {},
): CutAltTextResult {
  const minLength = options.minRecommendedLength ?? DEFAULT_MIN_RECOMMENDED_ALT_LENGTH;
  const altText = cut.altText?.trim() ?? "";

  if (altText.length === 0) {
    if (cut.decorative === true) {
      return { cutId: cut.cutId, label: cut.label, status: "decorative", findings: [] };
    }
    return {
      cutId: cut.cutId,
      label: cut.label,
      status: "missing",
      findings: [
        {
          code: "alt-missing",
          severity: "error",
          detail: {
            ko: "{label}에 대체텍스트가 없어요.",
            en: "{label} has no alt text.",
          },
          detailValues: { label: cut.label },
        },
      ],
    };
  }

  const findings: AltTextFinding[] = [];
  if (minLength > 0 && altText.length < minLength) {
    findings.push({
      code: "alt-too-short",
      severity: "warn",
      detail: {
        ko: "{label}의 대체텍스트가 {length}자로 짧아요. 장면을 조금 더 설명해요.",
        en: "{label}'s alt text is only {length} characters. Describe the scene a bit more.",
      },
      detailValues: { label: cut.label, length: altText.length },
    });
  }
  if (altText === cut.label.trim()) {
    findings.push({
      code: "alt-equals-label",
      severity: "warn",
      detail: {
        ko: "{label}의 대체텍스트가 컷 이름과 똑같아요. 장면 설명으로 바꿔요.",
        en: "{label}'s alt text just repeats the cut label. Replace it with a scene description.",
      },
      detailValues: { label: cut.label },
    });
  }

  return {
    cutId: cut.cutId,
    label: cut.label,
    status: findings.length > 0 ? "needs-review" : "complete",
    findings,
  };
}

export interface AltTextCoverageSummary {
  readonly results: readonly CutAltTextResult[];
  readonly totalCuts: number;
  readonly completeCount: number;
  readonly decorativeCount: number;
  readonly needsReviewCount: number;
  /** 대체텍스트가 없는 컷 id 목록(입력 순서). */
  readonly missingCutIds: readonly string[];
  /**
   * 장식 컷을 뺀 컷 중 대체텍스트가 있는 비율(0~1).
   * 셀 컷이 하나도 없으면 null — 없는 재료로 비율을 지어내지 않는다.
   */
  readonly coverageRatio: number | null;
}

/** 회차 전체의 대체텍스트 완성도를 집계한다. 입력 순서를 유지한다. */
export function summarizeAltTextCoverage(
  cuts: readonly CutAltTextInput[],
  options: AltTextCheckOptions = {},
): AltTextCoverageSummary {
  const results = cuts.map((cut) => evaluateCutAltText(cut, options));
  const missingCutIds = results.filter((result) => result.status === "missing").map((result) => result.cutId);
  const decorativeCount = results.filter((result) => result.status === "decorative").length;
  const countable = results.length - decorativeCount;
  const covered = countable - missingCutIds.length;
  return {
    results,
    totalCuts: results.length,
    completeCount: results.filter((result) => result.status === "complete").length,
    decorativeCount,
    needsReviewCount: results.filter((result) => result.status === "needs-review").length,
    missingCutIds,
    coverageRatio: countable > 0 ? covered / countable : null,
  };
}

// ---------------------------------------------------------------------------
// 대사 스크립트 내보내기
// ---------------------------------------------------------------------------

export interface DialogueScriptOptions {
  /**
   * 스크립트 고정 문구(화자 미상·내레이션·효과음 등)의 언어.
   * "ko"로 시작하면 한국어, 그 외에는 영어다. 기본은 한국어(기존 동작).
   */
  readonly locale?: string;
  /** 스크립트 맨 위에 붙일 제목(회차 이름 등). 없으면 붙이지 않는다. */
  readonly title?: string;
  /** 컷 이름 머리글을 붙일지. 기본 true. */
  readonly includeCutLabels?: boolean;
  /**
   * 대사가 없는 컷도 남길지. 기본 false(건너뜀). 남길 때 장식 컷은
   * "(장식 컷)", 그 밖의 컷은 "(대사 없음)"으로 적는다. 단,
   * includeAltText가 켜져 있으면 대체텍스트 줄이 있어 이 옵션과 무관하게 남는다.
   */
  readonly includeEmptyCuts?: boolean;
  /** 컷마다 대체텍스트를 지문처럼 함께 내보낼지. 기본 false. */
  readonly includeAltText?: boolean;
}

interface DialogueScriptLabels {
  readonly unknownSpeaker: string;
  readonly narration: string;
  readonly soundEffect: string;
  readonly altText: string;
  readonly noAltText: string;
  readonly noDialogue: string;
  readonly decorativeCut: string;
}

function dialogueScriptLabels(locale: string | undefined): DialogueScriptLabels {
  if (locale === undefined || locale.toLowerCase().startsWith("ko")) {
    return {
      unknownSpeaker: "화자 미상",
      narration: "내레이션",
      soundEffect: "효과음",
      altText: "(대체텍스트)",
      noAltText: "(대체텍스트 없음)",
      noDialogue: "(대사 없음)",
      decorativeCut: "(장식 컷)",
    };
  }
  return {
    unknownSpeaker: "Unknown speaker",
    narration: "Narration",
    soundEffect: "Sound effect",
    altText: "(Alt text)",
    noAltText: "(No alt text)",
    noDialogue: "(No dialogue)",
    decorativeCut: "(Decorative cut)",
  };
}

function formatDialogueLine(line: DialogueLine, labels: DialogueScriptLabels): string {
  const text = line.text.trim();
  switch (line.kind) {
    case "dialogue": {
      const speaker = line.speaker?.trim();
      return `${speaker !== undefined && speaker.length > 0 ? speaker : labels.unknownSpeaker}: ${text}`;
    }
    case "narration":
      return `${labels.narration}: ${text}`;
    case "sound-effect":
      return `${labels.soundEffect}: ${text}`;
    case "stage-direction":
      return `(${text})`;
  }
}

/**
 * 대사 스크립트를 줄 단위로 만든다. 빈 텍스트 줄은 건너뛴다.
 * 컷 머리글은 "[12컷]" 형태이고, 컷 사이에는 빈 줄을 넣는다.
 */
export function buildDialogueScriptLines(
  cuts: readonly CutAltTextInput[],
  options: DialogueScriptOptions = {},
): readonly string[] {
  const includeCutLabels = options.includeCutLabels ?? true;
  const includeEmptyCuts = options.includeEmptyCuts ?? false;
  const includeAltText = options.includeAltText ?? false;
  const labels = dialogueScriptLabels(options.locale);

  const blocks: string[][] = [];
  if (options.title !== undefined && options.title.trim().length > 0) {
    blocks.push([options.title.trim()]);
  }

  for (const cut of cuts) {
    const lines: string[] = [];
    const altText = cut.altText?.trim() ?? "";
    // 대체텍스트를 비운 장식 컷은 누락이 아니다. 스크립트에 남을 때는
    // 옵션과 관계없이 "(장식 컷)" 한 가지로만 적는다.
    const decorativeWithoutAlt = cut.decorative === true && altText.length === 0;
    if (includeCutLabels) lines.push(`[${cut.label}]`);
    if (includeAltText) {
      lines.push(
        altText.length > 0
          ? `${labels.altText} ${altText}`
          : decorativeWithoutAlt
            ? labels.decorativeCut
            : labels.noAltText,
      );
    }
    const spoken = cut.dialogueLines.filter((line) => line.text.trim().length > 0);
    for (const line of spoken) lines.push(formatDialogueLine(line, labels));
    if (spoken.length === 0 && !includeAltText) {
      if (!includeEmptyCuts) continue;
      lines.push(decorativeWithoutAlt ? labels.decorativeCut : labels.noDialogue);
    }
    blocks.push(lines);
  }

  const result: string[] = [];
  blocks.forEach((block, blockIndex) => {
    if (blockIndex > 0) result.push("");
    result.push(...block);
  });
  return result;
}

/** 대사 스크립트 전체 텍스트. 줄바꿈은 \n으로 통일한다. */
export function buildDialogueScript(
  cuts: readonly CutAltTextInput[],
  options: DialogueScriptOptions = {},
): string {
  return buildDialogueScriptLines(cuts, options).join("\n");
}

export interface DialogueScriptSummary {
  readonly script: string;
  readonly totalCuts: number;
  /** 대사가 한 줄이라도 있는 컷 수. */
  readonly cutsWithDialogue: number;
  /** 대사·지문이 전혀 없는 컷 id 목록(입력 순서). */
  readonly cutsWithoutDialogueIds: readonly string[];
  /** 화자를 모르는 대사 줄 수. */
  readonly unknownSpeakerLineCount: number;
}

/** 스크립트 텍스트와 함께 누락 현황을 돌려준다. */
export function summarizeDialogueScript(
  cuts: readonly CutAltTextInput[],
  options: DialogueScriptOptions = {},
): DialogueScriptSummary {
  const cutsWithoutDialogueIds: string[] = [];
  let unknownSpeakerLineCount = 0;
  for (const cut of cuts) {
    const spoken = cut.dialogueLines.filter((line) => line.text.trim().length > 0);
    if (spoken.length === 0) cutsWithoutDialogueIds.push(cut.cutId);
    for (const line of spoken) {
      if (line.kind === "dialogue" && (line.speaker === undefined || line.speaker.trim().length === 0)) {
        unknownSpeakerLineCount += 1;
      }
    }
  }
  return {
    script: buildDialogueScript(cuts, options),
    totalCuts: cuts.length,
    cutsWithDialogue: cuts.length - cutsWithoutDialogueIds.length,
    cutsWithoutDialogueIds,
    unknownSpeakerLineCount,
  };
}
