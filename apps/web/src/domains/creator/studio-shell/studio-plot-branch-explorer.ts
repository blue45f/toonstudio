/**
 * studio-plot-branch-ideator.ts
 *
 * 프로젝트 기획·스토리 단계(/studio/p/:id/story)에서 막힌 구절이나 한 줄 소재를 바탕으로
 * 작품 스토리 바이블(캐릭터·로어북) 문맥을 결합해 3갈래 전개 분기(정공법 직진 / 역발상 반전 / 감정선 서스펜스),
 * 예상 독자 반응 댓글, 4컷 콘티 비트를 즉시 산출하는 로컬 결정론적 기획 엔진.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { StudioStoryBeat } from "../planning/storyboard-planner";
import type { StoryBibleMatchedContextItem } from "./studio-ai-story-bible-bridge";

export type PlotBranchArchetypeId = "direct-escalation" | "twist-reframe" | "intimate-suspense";

export interface PlotBranchOption {
  readonly id: PlotBranchArchetypeId;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly openingHookKo: string;
  readonly openingHookEn: string;
  readonly midpointTurnKo: string;
  readonly midpointTurnEn: string;
  readonly cliffhangerKo: string;
  readonly cliffhangerEn: string;
  readonly readerCommentKo: string;
  readonly readerCommentEn: string;
  readonly scrollTensionScore: number;
  readonly compiledPromptKo: string;
  readonly compiledPromptEn: string;
  readonly beats: readonly StudioStoryBeat[];
}

function normalizeSeed(rawPrompt: string, fallbackTitle?: string): string {
  const cleaned = rawPrompt.replace(/\s+/gu, " ").trim();
  if (cleaned.length >= 4) return cleaned.slice(0, 120);
  if (fallbackTitle && fallbackTitle.trim().length >= 2) return fallbackTitle.trim().slice(0, 80);
  return "비 오는 정류장에서 마주친 낯선 단서";
}

function pickLeadCharacter(
  contextItems: readonly StoryBibleMatchedContextItem[],
  locale: "ko" | "en",
): string {
  const charItem = contextItems.find((item) => item.kind === "character");
  if (charItem?.label.trim()) return charItem.label.trim();
  return locale === "ko" ? "주인공" : "Protagonist";
}

function pickWorldAnchor(
  contextItems: readonly StoryBibleMatchedContextItem[],
  locale: "ko" | "en",
): string {
  const anchor = contextItems.find((item) => item.kind === "lore" || item.kind === "location");
  if (anchor?.label.trim()) return anchor.label.trim();
  return locale === "ko" ? "핵심 무대" : "key location";
}

export function buildThreeWayPlotBranches(options: {
  readonly prompt: string;
  readonly projectTitle?: string;
  readonly contextItems?: readonly StoryBibleMatchedContextItem[];
}): readonly PlotBranchOption[] {
  const contextItems = options.contextItems ?? [];
  const seed = normalizeSeed(options.prompt, options.projectTitle);
  const leadKo = pickLeadCharacter(contextItems, "ko");
  const leadEn = pickLeadCharacter(contextItems, "en");
  const anchorKo = pickWorldAnchor(contextItems, "ko");
  const anchorEn = pickWorldAnchor(contextItems, "en");
  const contextBonus = Math.min(8, contextItems.length * 2);

  const directBeats: readonly StudioStoryBeat[] = [
    {
      id: "branch-direct-1",
      sceneId: "scene:branch-direct",
      order: 0,
      kind: "setup",
      summary: `[와이드 하이앵글] ${anchorKo} 전경 속 ‘${seed}’ 상황이 벌어지며 첫 스크롤 시선을 고정한다.`,
      dialogue: `${leadKo}: "더는 물러설 곳 없어. 지금 바로 확인한다."`,
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-direct-2",
      sceneId: "scene:branch-direct",
      order: 1,
      kind: "action",
      summary: resolveJosa(`[미디엄 더치앵글] ${leadKo}이(가) 망설임 없이 핵심 장애물 정면으로 발을 내딛는다.`),
      dialogue: "",
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-direct-3",
      sceneId: "scene:branch-direct",
      order: 2,
      kind: "reaction",
      summary: `[클로즈업] 예상보다 거센 반작용에 주변 인물의 시선이 흔들리고 긴장 여백(120px)이 흐른다.`,
      dialogue: `"설마… 진짜로 정면 돌파할 줄이야!"`,
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-direct-4",
      sceneId: "scene:branch-direct",
      order: 3,
      kind: "reveal",
      summary: `[로우앵글 풀샷 · 엔딩 훅] 열려 버린 문 너머 실루엣과 마주 선 ${leadKo}의 결단으로 회차를 마감한다.`,
      dialogue: `${leadKo}: "기다렸지. 이제 내 차례야."`,
      characterIds: [],
      locationId: null,
    },
  ];

  const twistBeats: readonly StudioStoryBeat[] = [
    {
      id: "branch-twist-1",
      sceneId: "scene:branch-twist",
      order: 0,
      kind: "setup",
      summary: `[익스트림 클로즈업] ‘${seed}’ 현장에 남겨진 사소한 소품 디테일을 먼저 비춰 의문을 심는다.`,
      dialogue: `(독백) 처음엔 단순한 우연인 줄만 알았다.`,
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-twist-2",
      sceneId: "scene:branch-twist",
      order: 1,
      kind: "dialogue",
      summary: resolveJosa(`[오버더숄더] ${leadKo}이(가) 상대의 말 속 모순을 짚어내며 공기 흐름이 급변한다.`),
      dialogue: `${leadKo}: "방금 그 말… 당신이 어떻게 알고 있지?"`,
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-twist-3",
      sceneId: "scene:branch-twist",
      order: 2,
      kind: "transition",
      summary: `[세로 긴 여백 160px] 단서 조각이 맞춰지며 ${anchorKo}의 숨겨진 규칙이 역전된다.`,
      dialogue: "",
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-twist-4",
      sceneId: "scene:branch-twist",
      order: 3,
      kind: "reveal",
      summary: `[정면 클로즈업 · 엔딩 훅] 아군이라 믿었던 인물의 서늘한 표정 변화와 함께 진실이 뒤집힌다.`,
      dialogue: `"눈치가 빠르네. 처음부터 이 판을 짠 건 나야."`,
      characterIds: [],
      locationId: null,
    },
  ];

  const suspenseBeats: readonly StudioStoryBeat[] = [
    {
      id: "branch-suspense-1",
      sceneId: "scene:branch-suspense",
      order: 0,
      kind: "setup",
      summary: `[인서트 샷] ‘${seed}’ 직전, 미세하게 떨리는 ${leadKo}의 손끝과 정적을 밀착 포착한다.`,
      dialogue: "",
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-suspense-2",
      sceneId: "scene:branch-suspense",
      order: 1,
      kind: "reaction",
      summary: `[타이트 투샷] 대사를 아끼고 시선 교차와 그림자 대비만으로 두 인물의 거리감을 조인다.`,
      dialogue: `${leadKo}: "…아무 말도 하지 마."`,
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-suspense-3",
      sceneId: "scene:branch-suspense",
      order: 2,
      kind: "dialogue",
      summary: `[하이앵글 미디엄] ${anchorKo} 전체가 고요하게 가라앉으며 한 마디 고백이 파문을 일으킨다.`,
      dialogue: `"그날 네가 잃어버린 것, 사실 내가 갖고 있었어."`,
      characterIds: [],
      locationId: null,
    },
    {
      id: "branch-suspense-4",
      sceneId: "scene:branch-suspense",
      order: 3,
      kind: "reveal",
      summary: `[여백 후 아이레벨 클로즈업] 대답 대신 한 걸음 다가서는 ${leadKo}의 흔들리는 눈동자에서 컷아웃한다.`,
      dialogue: `(독백) 이 손을 잡으면, 다신 이전으로 돌아갈 수 없다.`,
      characterIds: [],
      locationId: null,
    },
  ];

  return [
    {
      id: "direct-escalation",
      badgeKo: "분기 A · 왕도 직진 돌파",
      badgeEn: "Branch A · Direct Escalation",
      titleKo: `${leadKo}의 정면 승부로 쾌감을 당기는 전개`,
      titleEn: `Proactive confrontation led by ${leadEn}`,
      openingHookKo: resolveJosa(`첫 컷부터 ${anchorKo}의 위기 한복판에 ${leadKo}을(를) 세워 3초 안에 목표를 선명히 각인`),
      openingHookEn: `Drop ${leadEn} straight into the crisis at ${anchorEn} within the first scroll`,
      midpointTurnKo: "회피 대신 정면 돌파를 택하면서 판의 주도권을 단숨에 빼앗음",
      midpointTurnEn: "Seize momentum at the midpoint through an irreversible bold move",
      cliffhangerKo: "문 너머 진짜 적수와 눈이 마주치는 로우앵글 결단 컷으로 다음 화 견인",
      cliffhangerEn: "Close on a low-angle face-off that demands clicking the next episode",
      readerCommentKo: "“고구마 1도 없이 바로 들이받는 주인공 미쳤다 다음 화 빨리요!!”",
      readerCommentEn: "“Zero hesitation from the lead—need the next episode right now!”",
      scrollTensionScore: Math.min(98, 88 + contextBonus),
      compiledPromptKo: directBeats.map((b) => `${b.summary} ${b.dialogue}`.trim()).join("\n"),
      compiledPromptEn: `Split a 4-panel proactive confrontation around "${seed}" at ${anchorEn} led by ${leadEn}.`,
      beats: directBeats,
    },
    {
      id: "twist-reframe",
      badgeKo: "분기 B · 역발상 단서 반전",
      badgeEn: "Branch B · Twist & Reframe",
      titleKo: "사소한 단서 하나로 판도를 뒤집는 미스터리 전개",
      titleEn: "Mid-episode clue reversal that reframes trust",
      openingHookKo: "익스트림 클로즈업 소품 인서트로 독자가 스스로 위화감을 눈치채게 유도",
      openingHookEn: "Open on an extreme close-up prop detail that plants immediate suspicion",
      midpointTurnKo: `${leadKo}의 질문 한 마디로 기존 전제가 무너지며 정보 우위가 역전됨`,
      midpointTurnEn: `One pointed question from ${leadEn} flips who holds the secret`,
      cliffhangerKo: "믿었던 조력자의 이면이 드러나는 정면 클로즈업 엔딩",
      cliffhangerEn: "End on a chilling close-up unveiling a trusted ally's hidden agenda",
      readerCommentKo: "“소름… 1컷 소품 복선이 여기서 바로 회수되네 작가님 천재신가”",
      readerCommentEn: "“Chills—the panel 1 prop paid off immediately at the cliffhanger!”",
      scrollTensionScore: Math.min(99, 91 + contextBonus),
      compiledPromptKo: twistBeats.map((b) => `${b.summary} ${b.dialogue}`.trim()).join("\n"),
      compiledPromptEn: `Split a 4-panel mystery twist sequence around "${seed}" where ${leadEn} uncovers a reversal.`,
      beats: twistBeats,
    },
    {
      id: "intimate-suspense",
      badgeKo: "분기 C · 감정선 밀착 서스펜스",
      badgeEn: "Branch C · Intimate Suspense",
      titleKo: "설명 대사를 덜어내고 시선·여백으로 몰입시키는 전개",
      titleEn: "Show-don't-tell emotional tension built with silence and gaze",
      openingHookKo: "말풍선 없는 손끝·시선 인서트로 세로 스크롤 속도를 자연스럽게 늦춤",
      openingHookEn: "Wordless micro-acting insert slows scroll speed and builds intimacy",
      midpointTurnKo: "짧은 한 줄 고백과 160px 여백으로 감정의 무게중심을 깊게 흔듦",
      midpointTurnEn: "A single quiet confession paired with wide scroll gutter shifts the stakes",
      cliffhangerKo: "대답 직전 흔들리는 눈동자 클로즈업과 내면 독백으로 깊은 여운 형성",
      cliffhangerEn: "Cut out right before the answer on a wavering close-up and monologue",
      readerCommentKo: "“대사 한 줄 없는데 스크롤 내리다 숨 멈췄음… 연출 호흡 미쳤네요”",
      readerCommentEn: "“Held my breath scrolling through the silent panels—stunning pacing.”",
      scrollTensionScore: Math.min(97, 86 + contextBonus),
      compiledPromptKo: suspenseBeats.map((b) => `${b.summary} ${b.dialogue}`.trim()).join("\n"),
      compiledPromptEn: `Split a 4-panel show-don't-tell emotional suspense scene around "${seed}" with ${leadEn}.`,
      beats: suspenseBeats,
    },
  ];
}
