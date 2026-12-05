import {
  spaceCutHandoffRoomId,
  spaceCutHandoffStageLabel,
  type SpaceCutHandoffRoomId,
  type SpaceCutHandoffStage,
} from "./studio-virtual-space-cut-handoff";

export interface SpaceChatStageTag {
  readonly stage: Exclude<SpaceCutHandoffStage, "done">;
  readonly tokenKo: string;
  readonly tokenEn: string;
}

export interface SpaceChatPipelineIntent {
  readonly episodeLabel: string;
  readonly cutLabel: string | null;
  readonly fromStage: SpaceCutHandoffStage;
  readonly toStage: SpaceCutHandoffStage;
  readonly targetStage: Exclude<SpaceCutHandoffStage, "done">;
  readonly roomId: SpaceCutHandoffRoomId;
  readonly urgent: boolean;
  readonly note: string;
}

export const SPACE_CHAT_STAGE_TAGS: readonly SpaceChatStageTag[] = Object.freeze([
  { stage: "storyboard", tokenKo: "[콘티]", tokenEn: "[Story]" },
  { stage: "line", tokenKo: "[선화]", tokenEn: "[Line]" },
  { stage: "color", tokenKo: "[채색]", tokenEn: "[Color]" },
  { stage: "bg3d", tokenKo: "[배경3D]", tokenEn: "[3DBG]" },
  { stage: "lettering", tokenKo: "[식자]", tokenEn: "[Letter]" },
  { stage: "review", tokenKo: "[검수]", tokenEn: "[Review]" },
]);

const LEADING_STAGE_TAG_RE = /^\[(?:콘티|선화|작화|채색|배경3D|배경|식자|검수|Story|Line|Color|3DBG|Letter|Review)\]\s*/iu;
const ARROW_TRANSITION_RE = /(콘티|시나리오|선화|작화|채색|밑색|배경3D|배경|식자|검수|리뷰|storyboard|line|color|bg3d|lettering|review)\s*(?:→|->|=>)\s*(콘티|시나리오|선화|작화|채색|밑색|배경3D|배경|식자|검수|리뷰|완료|storyboard|line|color|bg3d|lettering|review|done)/iu;
const EPISODE_TOKEN_RE = /\b(?:EP\.?\s*(\d{1,3})|(\d{1,3})\s*화)/iu;
const CUT_TOKEN_RE = /(?:#\s*(\d{1,3}(?:[-~]\d{1,3})?)\s*컷?|(?:\bcut\s*#?\s*)(\d{1,3}(?:[-~]\d{1,3})?)|\b(\d{1,3}(?:[-~]\d{1,3})?)\s*(?:번\s*)?컷)/iu;
const URGENT_TOKEN_RE = /(?:긴급|급함|마감\s*임박|\burgent\b|\basap\b)/iu;

const PREV_STAGE_OF: Readonly<Record<Exclude<SpaceCutHandoffStage, "done">, SpaceCutHandoffStage>> = {
  storyboard: "storyboard",
  line: "storyboard",
  color: "line",
  bg3d: "color",
  lettering: "bg3d",
  review: "lettering",
};

function matchStageKeyword(raw: string): SpaceCutHandoffStage | null {
  const token = raw.trim().toLowerCase();
  if (/^(?:콘티|시나리오|storyboard|story)$/.test(token)) return "storyboard";
  if (/^(?:선화|작화|펜터치|line)$/.test(token)) return "line";
  if (/^(?:채색|밑색|명암|color)$/.test(token)) return "color";
  if (/^(?:배경3d|배경|3d|3dbg|bg3d)$/.test(token)) return "bg3d";
  if (/^(?:식자|말풍선|lettering|letter)$/.test(token)) return "lettering";
  if (/^(?:검수|리뷰|pd|review)$/.test(token)) return "review";
  if (/^(?:완료|연재|done)$/.test(token)) return "done";
  return null;
}

function detectStageInFreeText(text: string): Exclude<SpaceCutHandoffStage, "done"> | null {
  if (/\[(?:검수|Review)\]|@검수|(?:최종\s*검수|pd\s*검수|리뷰룸|검수\s*요청|검수\s*부탁)/iu.test(text)) return "review";
  if (/\[(?:식자|Letter)\]|@식자|(?:식자|말풍선|효과음\s*배치)/iu.test(text)) return "lettering";
  if (/\[(?:배경3D|배경|3DBG)\]|@배경|(?:배경\s*3d|배경3d|스케치업|배경\s*합성|배경\s*랩)/iu.test(text)) return "bg3d";
  if (/\[(?:채색|Color)\]|@채색|(?:채색|밑색|명암\s*분리)/iu.test(text)) return "color";
  if (/\[(?:선화|작화|Line)\]|@선화|@작화|(?:선화|작화\s*데스크|펜터치)/iu.test(text)) return "line";
  if (/\[(?:콘티|Story)\]|@콘티|(?:콘티|시나리오\s*룸)/iu.test(text)) return "storyboard";
  return null;
}

export function applySpaceChatStageTag(
  currentDraft: string,
  tagToken: string,
  maxLength = 140,
): string {
  const mentionPrefixMatch = currentDraft.match(/^(@(?:here|all)\s+)/u);
  const mentionPrefix = mentionPrefixMatch?.[1] ?? "";
  const rest = currentDraft.slice(mentionPrefix.length).replace(LEADING_STAGE_TAG_RE, "");
  const next = `${mentionPrefix}${tagToken} ${rest}`;
  return next.slice(0, maxLength);
}

export function formatSpaceChatRoomJumpLabel(
  stage: Exclude<SpaceCutHandoffStage, "done">,
  lang: "ko" | "en" = "ko",
): string {
  const label = spaceCutHandoffStageLabel(stage, lang);
  return lang === "en" ? `Go ${label}` : `${label}실 이동`;
}

export function parseSpaceChatPipelineIntent(rawText: string): SpaceChatPipelineIntent | null {
  const collapsed = rawText.replace(/\s+/g, " ").trim();
  if (collapsed.length === 0) return null;

  let fromStage: SpaceCutHandoffStage | null = null;
  let toStage: SpaceCutHandoffStage | null = null;

  const arrowMatch = ARROW_TRANSITION_RE.exec(collapsed);
  if (arrowMatch?.[1] && arrowMatch[2]) {
    fromStage = matchStageKeyword(arrowMatch[1]);
    toStage = matchStageKeyword(arrowMatch[2]);
  }

  const detectedTarget =
    (toStage && toStage !== "done" ? toStage : null) ??
    detectStageInFreeText(collapsed) ??
    (fromStage && fromStage !== "done" ? fromStage : null);

  if (!detectedTarget) return null;

  const resolvedFrom: SpaceCutHandoffStage = fromStage ?? PREV_STAGE_OF[detectedTarget];
  const resolvedTo: SpaceCutHandoffStage = toStage ?? detectedTarget;

  const epMatch = EPISODE_TOKEN_RE.exec(collapsed);
  const epNum = epMatch?.[1] ?? epMatch?.[2];
  const episodeLabel = epNum ? `EP.${epNum.padStart(2, "0")}` : "EP.01";

  const cutMatch = CUT_TOKEN_RE.exec(collapsed);
  const cutNum = cutMatch?.[1] ?? cutMatch?.[2] ?? cutMatch?.[3];
  const cutLabel = cutNum ? `#${cutNum}컷` : null;

  const cleanedNote = collapsed
    .replace(/^@(?:here|all)\s+/iu, "")
    .replace(/^\[(?:긴급\s*인계|컷\s*인계|인계\s*완료)\]\s*/iu, "")
    .replace(LEADING_STAGE_TAG_RE, "")
    .slice(0, 120)
    .trim();

  return {
    episodeLabel,
    cutLabel,
    fromStage: resolvedFrom,
    toStage: resolvedTo,
    targetStage: detectedTarget,
    roomId: spaceCutHandoffRoomId(detectedTarget),
    urgent: URGENT_TOKEN_RE.test(collapsed),
    note: cleanedNote,
  };
}

export interface PromotedStickyCutHandoffDraft {
  readonly episodeLabel: string;
  readonly cutLabel: string;
  readonly fromStage: SpaceCutHandoffStage;
  readonly toStage: SpaceCutHandoffStage;
  readonly note: string;
  readonly urgent: boolean;
}

export function promoteStickyNoteToCutHandoffDraft(
  rawText: string,
): PromotedStickyCutHandoffDraft | null {
  const collapsed = rawText.replace(/\s+/g, " ").trim();
  if (collapsed.length === 0) return null;

  const parsed = parseSpaceChatPipelineIntent(collapsed);
  if (parsed) {
    return {
      episodeLabel: parsed.episodeLabel,
      cutLabel: parsed.cutLabel ?? "#검토컷",
      fromStage: parsed.fromStage,
      toStage: parsed.toStage,
      note: parsed.note || collapsed.slice(0, 120),
      urgent: parsed.urgent || /\[(?:블로커|Blocker)\]/iu.test(collapsed),
    };
  }

  const epMatch = EPISODE_TOKEN_RE.exec(collapsed);
  const epNum = epMatch?.[1] ?? epMatch?.[2];
  const episodeLabel = epNum ? `EP.${epNum.padStart(2, "0")}` : "EP.01";

  const cutMatch = CUT_TOKEN_RE.exec(collapsed);
  const cutNum = cutMatch?.[1] ?? cutMatch?.[2] ?? cutMatch?.[3];
  const cutLabel = cutNum ? `#${cutNum}컷` : "#검토컷";

  const isRevision = /\[(?:수정\s*요청|Revision)\]/iu.test(collapsed);
  const isBlocker = /\[(?:블로커|Blocker)\]/iu.test(collapsed) || URGENT_TOKEN_RE.test(collapsed);
  const fromStage: SpaceCutHandoffStage = isRevision ? "review" : "lettering";
  const toStage: SpaceCutHandoffStage = isRevision ? "line" : "review";
  const cleanedNote = collapsed
    .replace(/^\[(?:검수\s*피드백|수정\s*요청|블로커|Review|Revision|Blocker)\]\s*/iu, "")
    .slice(0, 120)
    .trim();

  return {
    episodeLabel,
    cutLabel,
    fromStage,
    toStage,
    note: cleanedNote || collapsed.slice(0, 120),
    urgent: isBlocker,
  };
}
