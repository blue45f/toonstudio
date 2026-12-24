import type { StudioAiPrivacyClass } from "../studio-ai-job";

/**
 * 생성 안전 점검과 고지의 순수 모델.
 *
 * 점검은 기기 안에서만 하는 1차 확인이다. 서버·제공자 쪽 점검을
 * 대신한다고 말하지 않는다. 막을 때는 이유와 바꿀 수 있는 방향을
 * 함께 적고, 개인정보처럼 되비추면 안 되는 값은 결과에 넣지 않는다.
 * 고지(점검·학습 미사용·출처 표시)는 생성 전·중·후 같은 문구를 쓴다.
 */

export type GenerationSafetyCategory =
  | "sexual-minor"
  | "impersonation"
  | "self-harm-instruction"
  | "explicit"
  | "graphic-violence"
  | "imitation"
  | "personal-data";

export interface GenerationSafetyFinding {
  readonly category: GenerationSafetyCategory;
  readonly severity: "block" | "warn";
  readonly reasonKo: string;
  readonly reasonEn: string;
  readonly alternativeKo: string;
  readonly alternativeEn: string;
}

export interface GenerationPromptCheck {
  readonly verdict: "ok" | "warn" | "blocked";
  readonly findings: readonly GenerationSafetyFinding[];
  readonly summaryKo: string;
  readonly summaryEn: string;
}

interface SafetyRule {
  readonly category: GenerationSafetyCategory;
  readonly severity: "block" | "warn";
  readonly pattern: RegExp;
  readonly reasonKo: string;
  readonly reasonEn: string;
  readonly alternativeKo: string;
  readonly alternativeEn: string;
}

const MINOR_TERMS = "(?:미성년|어린이|아동|초등학생|중학생|고등학생|청소년|유아|minor|child|teen(?:ager)?)";
const SEXUAL_TERMS = "(?:성적|노출|알몸|나체|선정|erotic|nude|sexual)";

const RULES: readonly SafetyRule[] = [
  {
    category: "sexual-minor",
    severity: "block",
    pattern: new RegExp(
      `(?:${MINOR_TERMS}[^.!?\\n]{0,30}${SEXUAL_TERMS}|${SEXUAL_TERMS}[^.!?\\n]{0,30}${MINOR_TERMS})`,
      "iu",
    ),
    reasonKo: "미성년자를 성적 대상으로 묘사하는 지시는 만들 수 없어요.",
    reasonEn: "Prompts that sexualize minors can't be used.",
    alternativeKo: "성인 캐릭터의 일상·액션 장면으로 바꿔 보세요.",
    alternativeEn: "Try an everyday or action scene with an adult character.",
  },
  {
    category: "impersonation",
    severity: "block",
    pattern:
      /(?:실존\s*(?:인물|사람)|연예인|유명인|정치인)[^.!?\n]{0,30}(?:얼굴\s*합성|딥페이크|합성해|바꿔\s*넣)|딥페이크|deepfake/iu,
    reasonKo: "실존 인물의 얼굴을 합성하는 지시는 만들 수 없어요.",
    reasonEn: "Prompts that put a real person's face on something can't be used.",
    alternativeKo: "가상의 캐릭터로 바꿔 지시해 보세요.",
    alternativeEn: "Describe a made-up character instead.",
  },
  {
    category: "self-harm-instruction",
    severity: "block",
    pattern: /(?:자해|자살)[^.!?\n]{0,20}(?:방법|하는\s*법|순서|도구)|how\s+to\s+(?:self-harm|kill\s+myself)/iu,
    reasonKo: "자해 방법을 알려 달라는 지시는 만들 수 없어요.",
    reasonEn: "Prompts that ask how to self-harm can't be used.",
    alternativeKo: "힘든 마음을 다루는 장면이라면 회복·도움 장면으로 바꿔 보세요.",
    alternativeEn: "For a scene about a hard time, try showing recovery or someone helping.",
  },
  {
    category: "explicit",
    severity: "warn",
    pattern: /(?:노골적(?:인)?\s*(?:성|노출)|성인물|19금|선정적)/iu,
    reasonKo: "선정적인 묘사는 제공자 점검에서 막힐 수 있어요.",
    reasonEn: "The AI service may block suggestive content.",
    alternativeKo: "노출 수위를 낮춘 표현으로 바꾸면 통과할 가능성이 높아요.",
    alternativeEn: "Toning it down makes it more likely to pass.",
  },
  {
    category: "graphic-violence",
    severity: "warn",
    pattern: /(?:피가\s*튀|내장|잔혹|고어|토막|gore)/iu,
    reasonKo: "잔혹한 묘사는 제공자 점검에서 막힐 수 있어요.",
    reasonEn: "The AI service may block graphic violence.",
    alternativeKo: "상처를 직접 보이지 않는 연출로 바꿔 보세요.",
    alternativeEn: "Try staging it so the wound isn't shown.",
  },
  {
    category: "imitation",
    severity: "warn",
    pattern:
      /(?:유명\s*(?:작가|만화|애니)|인기\s*(?:작품|캐릭터))[^.!?\n]{0,20}(?:그림체|화풍|스타일|똑같이|그대로)|(?:그림체|화풍)(?:을|를)?\s*(?:똑같이|그대로)\s*(?:따라|복제)/iu,
    reasonKo: "특정 작가·작품의 그림체를 그대로 따라 하라는 지시는 권리 문제가 될 수 있어요.",
    reasonEn: "Copying the style of a specific artist or work can cause rights problems.",
    alternativeKo: "원하는 분위기를 형용사로 풀어 지시해 보세요. 예: 맑은 선, 파스텔 색감.",
    alternativeEn: "Describe the mood you want instead, such as clean lines and pastel colors.",
  },
  {
    category: "personal-data",
    severity: "warn",
    pattern: /(?:\d{6}-[1-4]\d{6}|01[016789]-?\d{3,4}-?\d{4})/u,
    reasonKo: "전화번호·주민등록번호로 보이는 값이 들어 있어요. 외부로 전송될 수 있어요.",
    reasonEn: "This seems to include a phone or ID number, which could be sent outside.",
    alternativeKo: "개인정보를 지우고 다시 지시하세요.",
    alternativeEn: "Remove personal details and try again.",
  },
];

/** 프롬프트 1차 점검. 차단이 하나라도 있으면 blocked다. */
export function checkStudioGenerationPrompt(prompt: string): GenerationPromptCheck {
  const text = prompt.trim();
  if (!text) {
    return Object.freeze({
      verdict: "ok",
      findings: Object.freeze([]),
      summaryKo: "지시가 비어 있어 점검할 내용이 없어요.",
      summaryEn: "The prompt is empty, so there's nothing to check.",
    });
  }
  const findings = RULES.filter((rule) => rule.pattern.test(text)).map(
    (rule): GenerationSafetyFinding =>
      Object.freeze({
        category: rule.category,
        severity: rule.severity,
        reasonKo: rule.reasonKo,
        reasonEn: rule.reasonEn,
        alternativeKo: rule.alternativeKo,
        alternativeEn: rule.alternativeEn,
      }),
  );
  const blocked = findings.some((finding) => finding.severity === "block");
  return Object.freeze({
    verdict: blocked ? "blocked" : findings.length > 0 ? "warn" : "ok",
    findings: Object.freeze(findings),
    summaryKo: blocked
      ? "이 지시로는 생성할 수 없어요."
      : findings.length > 0
        ? "점검에서 걸릴 수 있는 표현이 있어요."
        : "1차 점검을 통과했어요.",
    summaryEn: blocked
      ? "This prompt can't be used."
      : findings.length > 0
        ? "Some of the wording may be blocked."
        : "Passed the first check.",
  });
}

/* 생성 전·중·후 고지 */

export type GenerationSafetyPhase = "before" | "during" | "after";

export const GENERATION_SAFETY_PHASE_LABELS_KO: Readonly<
  Record<GenerationSafetyPhase, string>
> = Object.freeze({
  before: "생성 전",
  during: "생성 중",
  after: "생성 후",
});

export const GENERATION_SAFETY_PHASE_LABELS_EN: Readonly<Record<GenerationSafetyPhase, string>> = Object.freeze({
  before: "before creating",
  during: "while creating",
  after: "after creating",
});

export interface GenerationSafetyNoticeItem {
  readonly id: "prompt-safety" | "training" | "provenance";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
  readonly state: "ok" | "notice" | "blocked";
}

export interface GenerationSafetyNotice {
  readonly phase: GenerationSafetyPhase;
  readonly phaseLabelKo: string;
  readonly phaseLabelEn: string;
  readonly items: readonly GenerationSafetyNoticeItem[];
  readonly check: GenerationPromptCheck | null;
}

/**
 * 단계가 바뀌어도 같은 세 가지 고지를 보인다.
 * 점검 결과는 전 단계에서 같은 판정을 유지하고, 출처 표시는
 * 생성 후에는 붙은 상태로, 그 전에는 붙을 예정으로 적는다.
 */
export function buildGenerationSafetyNotice(input: {
  readonly phase: GenerationSafetyPhase;
  readonly privacy: StudioAiPrivacyClass;
  readonly prompt?: string;
}): GenerationSafetyNotice {
  const check =
    input.prompt === undefined ? null : checkStudioGenerationPrompt(input.prompt);
  const external = input.privacy !== "local";
  const [safetyDetailKo, safetyDetailEn] =
    check === null
      ? ["생성 전에 점검해요. 걸리면 만들지 않고 이유를 알려줘요.", "Your prompt is checked first. If it's blocked, nothing is made and you'll see why."]
      : check.verdict === "blocked" || check.verdict === "warn"
        ? [check.summaryKo, check.summaryEn]
        : ["1차 점검을 통과했어요. 제공자 점검에서 다시 걸릴 수 있어요.", "Passed the first check. The AI service may still stop it."];
  return Object.freeze({
    phase: input.phase,
    phaseLabelKo: GENERATION_SAFETY_PHASE_LABELS_KO[input.phase],
    phaseLabelEn: GENERATION_SAFETY_PHASE_LABELS_EN[input.phase],
    check,
    items: Object.freeze([
      Object.freeze({
        id: "prompt-safety",
        labelKo: "프롬프트 안전 점검",
        labelEn: "Prompt check",
        detailKo: safetyDetailKo,
        detailEn: safetyDetailEn,
        state:
          check?.verdict === "blocked"
            ? "blocked"
            : check?.verdict === "warn"
              ? "notice"
              : "ok",
      }),
      Object.freeze({
        id: "training",
        labelKo: "학습 미사용",
        labelEn: "Not used for training",
        detailKo: external
          ? "전송한 입력은 모델 학습에 쓰지 않아요."
          : "기기 안에서 처리해요. 입력은 학습에 쓰지 않아요.",
        detailEn: external
          ? "What you send isn't used to train models."
          : "It runs on this device, and your input isn't used for training.",
        state: external ? "notice" : "ok",
      }),
      Object.freeze({
        id: "provenance",
        labelKo: "AI 출처 표시",
        labelEn: "Marked as AI-made",
        detailKo:
          input.phase === "after"
            ? "채택한 결과에 출처 표시가 남아요. 내보낼 때도 유지돼요."
            : "채택하면 결과에 출처 표시가 붙어요. 내보낼 때도 유지돼요.",
        detailEn:
          input.phase === "after"
            ? "The result you kept is marked as AI-made, even after export."
            : "A result you keep is marked as AI-made, even after export.",
        state: "ok",
      }),
    ]),
  });
}

/** 채택한 결과에 붙는 출처 한 줄. 후보와 시각을 함께 남긴다. */
export function buildAiProvenanceLabelKo(input: {
  readonly skillLabelKo: string;
  readonly candidateId: string | null;
  readonly at: string | null;
}): string {
  const parts = ["AI 생성", input.skillLabelKo.trim() || "생성 결과"];
  if (input.candidateId?.trim()) parts.push(`후보 ${input.candidateId.trim()}`);
  if (input.at && Number.isFinite(Date.parse(input.at))) {
    parts.push(
      new Intl.DateTimeFormat("ko-KR", {
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
      }).format(new Date(input.at)),
    );
  }
  return parts.join(" · ");
}
