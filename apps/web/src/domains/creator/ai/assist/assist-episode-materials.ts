/**
 * 이 화로 만들기. AI가 대본 글을 읽고, 작품을 알리거나 다른 도구에 붙여 넣을 글을 쓴다.
 *
 * - 그림, 3D, 음악, 영상은 만들지 않는다. 그것을 만드는 도구에 넣을 설명만 쓴다.
 * - 이 화의 대본만 보내므로, 팔릴 양이나 독자 반응은 묻지 않는다.
 */
import { z } from "zod";

import { cleanSingleLineText } from "@/shared/ai/assist/assist-text";

import { WEBTOON_OPTIMAL_BUBBLE_MAX_CHARS } from "../../lettering/studio-dialogue-suggest";
import { SCRIPT_FACTS_RULE } from "./assist-script-context";
import { detail, episodeTaskFactory, measure, writeReplyCut, type EpisodeTask } from "./episode-ai-task";
import { unwrapQuotes } from "./script-cut-lines";

export type EpisodeMaterialId =
  | "intro"
  | "four-panels"
  | "reader-quiz"
  | "look-prompts"
  | "prop-prompts"
  | "music-prompts"
  | "motion-prompts"
  | "translation-notes"
  | "goods";

const REPLY_RULE = [
  "- items에는 쓸모가 큰 것부터 최대 4개만 적으세요. 만들 것이 없으면 비우고 summaryKo에 이유를 적으세요.",
  "- summaryKo는 대본의 무엇을 살려 만들었는지 알리는 한 문장입니다.",
  "- 이름이 Ko로 끝나는 칸은 쉬운 한국어 해요체로 쓰세요.",
].join("\n");

const defineMaterial = episodeTaskFactory<EpisodeMaterialId>(`${REPLY_RULE}\n${SCRIPT_FACTS_RULE}`);

const TASK = "production:episode-materials";
const UNDECIDED_RULE = "- undecidedKo: 대본에 없어서 작가가 정할 것. 없으면 비우세요.";
const promptRule = (tool: string, more: string) =>
  `- promptEn: ${tool}에 그대로 붙여 넣을 영어 한 문단. 300자 이내. ${more} 실제 사람, 작가, 작품, 상품 이름은 쓰지 마세요.`;

const TRANSLATION_NOTE_LABELS = {
  honorific: ["높임말", "Honorifics"],
  address: ["부르는 말", "Form of address"],
  wordplay: ["말장난과 관용구", "Wordplay and idioms"],
  sound: ["효과음", "Sound effect"],
  name: ["이름", "Name"],
} as const;

const PANEL = z.object({ scene: z.string(), speaker: z.string(), line: z.string() });

const undecided = (text: string) => detail("작가가 정할 것", "For you to decide", text);

/** AI는 #이나 띄어쓰기를 붙여 보내기도 하고 같은 태그를 두 번 보내기도 한다. */
function writeTags(tags: readonly string[]): string {
  const names = tags.map((tag) => cleanSingleLineText(tag, 30).replace(/[#\s]+/gu, "")).filter(Boolean);
  return [...new Set(names)].slice(0, 10).map((name) => `#${name}`).join(" ");
}

/** 보기 앞에 AI가 붙인 번호를 뗀다. 번호는 여기서 다시 붙인다. */
const readChoice = (choice: string) => cleanSingleLineText(choice, 80).replace(/^(?:\d{1,2}[.)]\s+|[①-⑨]\s*)/u, "");

export const EPISODE_MATERIALS: readonly EpisodeTask<EpisodeMaterialId>[] = [
  defineMaterial({
    id: "intro",
    label: ["소개 글과 태그", "Introduction and tags"],
    note: ["작품을 올릴 때 쓸 글", "Text for your upload page"],
    about: [
      "한 줄 소개, 소개 글, 태그를 써요. 이 화의 결말은 밝히지 않아요.",
      "Writes a one-line hook, a short introduction and tags. It does not give away how this episode ends.",
    ],
    task: TASK,
    role: "당신은 웹툰을 독자에게 알리는 소개 글 작가입니다.",
    ask: [
      "작품을 올릴 때 쓸 소개 글을 써 주세요. 독자가 읽을 글이니 대본에 쓰인 언어로 쓰세요.",
      "- hook: 궁금하게 만드는 한 줄. 40자 이내",
      "- introduction: 누가 어떤 일을 겪는지 알리는 두세 문장. 이 화의 결말은 밝히지 말고, 뒤에 벌어질 일을 짐작해 쓰지 마세요.",
      "- tags: 독자가 찾을 만한 태그 5~8개",
      "- 조회 수, 순위, 수상처럼 대본에 없는 자랑은 쓰지 마세요.",
    ],
    schema: z.object({ summaryKo: z.string(), hook: z.string(), introduction: z.string(), tags: z.array(z.string()) }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: [
        { tag: ["한 줄 소개", "One-line hook"], text: reply.hook, details: [] },
        { tag: ["소개 글", "Introduction"], text: reply.introduction, details: [] },
        { tag: ["태그", "Tags"], text: writeTags(reply.tags), details: [] },
      ],
    }),
  }),
  defineMaterial({
    id: "four-panels",
    label: ["네 컷 만화로 줄이기", "Four-panel version"],
    note: ["SNS에 올릴 네 칸 대본", "A four-panel script for social posts"],
    about: [
      "이 화를 네 칸으로 줄인 대본을 써요. 새 원고의 콘티 대본에 붙여 넣으면 네 컷 콘티가 돼요. 이 화의 결말은 밝히지 않아요.",
      "Writes a four-panel version of this episode. Paste it into the storyboard script of a new manuscript to get a four-cut storyboard. It does not give away how this episode ends.",
    ],
    task: TASK,
    role: "당신은 긴 화를 네 칸 만화로 줄이는 웹툰 작가입니다.",
    ask: [
      "이 화를 네 칸 만화로 줄여 주세요. 이 화를 읽지 않은 사람도 네 칸만 보고 무슨 일인지 알 수 있어야 합니다. 대본에 쓰인 언어로 쓰세요.",
      "- opening: 누가 어디에 있는지 보여 주는 칸",
      "- build: 일이 벌어지는 칸",
      "- turn: 뜻밖의 말이나 행동이 나오는 칸",
      "- ending: 다음이 궁금해지는 칸. 이 화의 결말은 밝히지 마세요.",
      "- scene: 그 칸에 그릴 것 한 문장. 괄호와 쌍점(:)은 쓰지 마세요.",
      "- speaker: 말하는 인물의 이름. 대본에 나온 인물만 쓰세요. 나레이션이면 '나레이션', 말이 없는 칸이면 비우세요.",
      `- line: 대사나 나레이션. ${WEBTOON_OPTIMAL_BUBBLE_MAX_CHARS}자 이내로 쓰고, 이름과 따옴표는 붙이지 마세요. 말이 없는 칸이면 비우세요.`,
    ],
    schema: z.object({ summaryKo: z.string(), opening: PANEL, build: PANEL, turn: PANEL, ending: PANEL }),
    read: ({ summaryKo, opening, build, turn, ending }) => ({
      summary: summaryKo,
      details: [],
      cards: [{
        tag: ["네 컷 대본", "Four-panel script"],
        text: [opening, build, turn, ending].map(writeReplyCut).filter(Boolean).join("\n"),
        details: [],
      }],
    }),
  }),
  defineMaterial({
    id: "reader-quiz",
    label: ["독자 퀴즈", "Reader quiz"],
    note: ["댓글로 맞힐 문제와 정답", "Questions for the comments"],
    about: [
      "이 화를 읽은 독자가 맞힐 수 있는 문제를 써요. 복사하면 문제와 보기만 담기고 정답은 빠져요.",
      "Writes questions that readers of this episode can answer. Copying takes the question and choices and leaves the answer out.",
    ],
    task: TASK,
    role: "당신은 웹툰 독자에게 낼 퀴즈를 쓰는 편집자입니다.",
    ask: [
      "이 화를 읽은 독자가 댓글로 맞힐 문제를 최대 3개 써 주세요. 문제와 보기는 대본에 쓰인 언어로 쓰세요.",
      "- question: 대본에 답이 분명히 나오는 문제",
      "- choices: 서로 다른 보기 3개나 4개. 번호는 붙이지 마세요.",
      "- answerNumber: 정답 보기의 순서. 첫 보기가 1",
      "- cutNumber: 답이 나오는 컷",
      "- reasonKo: 왜 그것이 정답인지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        question: z.string(),
        choices: z.array(z.string()),
        answerNumber: z.number(),
        reasonKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.flatMap((item) => {
        const choices = item.choices.map((choice, index) => `${index + 1}. ${readChoice(choice)}`);
        const answer = choices[item.answerNumber - 1];
        // 정답이 보기에 없는 문제는 낼 수 없다.
        return answer && item.question.trim()
          ? [{
              cutNumber: item.cutNumber,
              text: [item.question, ...choices].join("\n"),
              details: [detail("정답", "Answer", answer), detail("이유", "Why", item.reasonKo)],
            }]
          : [];
      }),
    }),
  }),
  defineMaterial({
    id: "look-prompts",
    label: ["인물 그림 설명", "Character image prompts"],
    note: ["그림 AI에 붙여 넣을 글", "Text to paste into an image AI"],
    about: [
      "대본에 적힌 모습으로 인물마다 그림 AI에 붙여 넣을 영어 설명을 써요. 대본에 없는 모습은 지어내지 않고 작가가 정할 것으로 알려 드려요.",
      "Writes an English prompt for each character from what the script says about them. Anything the script leaves out is listed for you to decide, not made up.",
    ],
    task: TASK,
    role: "당신은 웹툰 인물의 모습을 그림 AI가 알아듣게 옮기는 작가입니다.",
    ask: [
      "대본에 나오는 주요 인물마다 그림 AI에 붙여 넣을 설명을 써 주세요.",
      "- nameKo: 대본에 적힌 이름",
      "- lookKo: 대본에 적힌 모습. 나이대, 머리, 옷, 표정, 자세",
      UNDECIDED_RULE,
      promptRule("그림 AI", "대본에 적힌 모습만 쓰세요."),
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({ nameKo: z.string(), lookKo: z.string(), undecidedKo: z.string(), promptEn: z.string() })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        name: item.nameKo,
        text: item.promptEn,
        details: [detail("대본에 나온 모습", "Look in the script", item.lookKo), undecided(item.undecidedKo)],
      })),
    }),
  }),
  defineMaterial({
    id: "prop-prompts",
    label: ["3D 소품 설명", "3D prop prompts"],
    note: ["3D AI에 붙여 넣을 글", "Text to paste into a 3D AI"],
    about: [
      "여러 컷에서 쓸 만한 물건을 골라 3D AI에 붙여 넣을 영어 설명을 써요. 물건을 만들지는 않아요.",
      "Picks objects worth reusing across cuts and writes an English prompt for a 3D AI. It does not make the model.",
    ],
    task: TASK,
    role: "당신은 웹툰에 쓸 3D 소품을 주문하는 배경 작가입니다.",
    ask: [
      "대본에 나오는 물건 가운데 3D로 만들어 두면 좋은 것을 고르세요. 여러 컷에 나오거나 돌려 그리기 어려운 물건을 먼저 고르세요.",
      "- cutNumber: 그 물건이 나오는 컷",
      "- nameKo: 물건 이름",
      "- shapeKo: 대본에 적힌 생김새와 재질",
      UNDECIDED_RULE,
      promptRule("3D AI", "물건 하나만 쓰고 배경과 사람은 빼세요."),
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        nameKo: z.string(),
        shapeKo: z.string(),
        undecidedKo: z.string(),
        promptEn: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        name: item.nameKo,
        text: item.promptEn,
        details: [detail("대본에 나온 생김새", "Look in the script", item.shapeKo), undecided(item.undecidedKo)],
      })),
    }),
  }),
  defineMaterial({
    id: "music-prompts",
    label: ["음악 설명", "Music prompts"],
    note: ["음악 AI에 붙여 넣을 글", "Text to paste into a music AI"],
    about: [
      "이 화에 필요한 곡을 골라 음악 AI에 붙여 넣을 영어 설명을 써요. 곡을 만들지는 않아요. 음악을 어느 컷에서 시작하고 끊을지는 연재 점검의 ‘음악과 소리’가 알려 드려요.",
      "Picks the tracks this episode needs and writes an English prompt for a music AI. It does not make the music. For where music starts and stops, use “Music and sound” in the episode check.",
    ],
    task: TASK,
    role: "당신은 웹툰에 붙일 음악을 주문하는 음향 연출가입니다.",
    ask: [
      "이 화에 음악을 붙인다면 필요한 곡을 최대 3개 고르세요.",
      "- cutNumber: 곡이 시작할 컷",
      "- sceneKo: 곡이 흐를 장면. 짧게",
      "- moodKo: 분위기, 빠르기, 악기",
      promptRule("음악 AI", "장르, 빠르기, 악기, 분위기를 쓰고 노래가 없으면 없다고 쓰세요."),
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({ cutNumber: z.number(), sceneKo: z.string(), moodKo: z.string(), promptEn: z.string() })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        name: item.sceneKo,
        text: item.promptEn,
        details: [detail("분위기와 악기", "Mood and instruments", item.moodKo)],
      })),
    }),
  }),
  defineMaterial({
    id: "motion-prompts",
    label: ["움직일 장면", "Cuts to animate"],
    note: ["영상 AI에 붙여 넣을 글", "Text to paste into a video AI"],
    about: [
      "움직이면 이야기가 더 잘 전해질 컷을 골라, 무엇이 움직이고 무엇이 멈춰 있을지와 영상 AI에 붙여 넣을 영어 설명을 써요.",
      "Picks cuts that gain from motion, says what moves and what stays still, and writes an English prompt for a video AI.",
    ],
    task: TASK,
    role: "당신은 웹툰 컷에 움직임을 넣는 영상 연출가입니다.",
    ask: [
      "움직임을 넣으면 이야기가 더 잘 전해질 컷을 고르세요. 멈춰 있는 편이 나은 컷은 고르지 마세요.",
      "- moveKo: 무엇이 어떻게 움직이는지",
      "- stillKo: 움직이지 않게 둘 것",
      "- seconds: 움직임의 길이(초)",
      promptRule("영상 AI", "카메라가 움직이는지도 쓰세요."),
      "- stageLineKo: 움직이게 만들려면 그릴 때 미리 해 둘 일 한 문장. 컷 번호는 앱이 붙이니 적지 마세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        moveKo: z.string(),
        stillKo: z.string(),
        seconds: z.number(),
        promptEn: z.string(),
        stageLineKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        text: item.promptEn,
        details: [
          detail("움직일 것", "What moves", item.moveKo),
          detail("가만히 둘 것", "What stays still", item.stillKo),
          detail("길이(초)", "Length (s)", measure(item.seconds, 0.2, 60)),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineMaterial({
    id: "translation-notes",
    label: ["번역 메모", "Notes for translators"],
    note: ["높임말, 호칭, 말장난, 효과음", "Honorifics, nicknames, wordplay, sound effects"],
    about: [
      "다른 언어로 옮길 때 뜻이나 말맛이 빠지기 쉬운 대사를 골라, 번역하는 사람에게 건넬 메모를 써요. 번역문은 ‘대사 번역’에서 따로 만들어요.",
      "Picks lines whose meaning or flavor is easily lost in another language and writes notes to hand to a translator. The translation itself is made in “Translate dialogue”.",
    ],
    task: TASK,
    role: "당신은 웹툰 대사를 다른 언어로 옮기는 번역가를 돕는 편집자입니다.",
    ask: [
      "다른 언어로 그대로 옮기면 뜻이나 말맛이 빠지는 대사와 효과음을 고르세요. 번역문은 쓰지 마세요.",
      "- kind: 높임말과 반말은 honorific, 부르는 말과 별명은 address, 말장난과 관용구는 wordplay, 효과음은 sound, 사람과 장소와 기술의 이름은 name",
      "- original: 대본에 적힌 글 그대로",
      "- lostKo: 그대로 옮기면 무엇이 빠지는지",
      "- noteKo: 번역하는 사람에게 건넬 메모 한두 문장. 인물 사이의 관계와 살려야 할 느낌을 적으세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        kind: z.enum(["honorific", "address", "wordplay", "sound", "name"]),
        original: z.string(),
        lostKo: z.string(),
        noteKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: TRANSLATION_NOTE_LABELS[item.kind],
        text: item.noteKo.trim() && `“${unwrapQuotes(item.original)}” ${item.noteKo}`,
        details: [detail("빠지기 쉬운 것", "What gets lost", item.lostKo)],
      })),
    }),
  }),
  defineMaterial({
    id: "goods",
    label: ["굿즈 아이디어", "Merchandise ideas"],
    note: ["대사와 소품으로 만들 물건", "Items from lines and props"],
    about: [
      "이 화의 대사, 소품, 상징으로 만들 물건을 제안해요. 팔릴 양이나 이익은 짐작하지 않아요.",
      "Suggests items based on this episode’s lines, props and symbols. It does not guess sales or profit.",
    ],
    task: TASK,
    role: "당신은 웹툰의 장면을 물건으로 옮기는 굿즈 기획자입니다.",
    ask: [
      "이 화의 대사, 소품, 상징으로 만들 수 있는 물건을 고르세요. 가격, 팔릴 양, 이익은 적지 마세요.",
      "- cutNumber: 가져온 대사나 소품이 나오는 컷",
      "- nameKo: 만들 물건",
      "- designKo: 무엇을 어디에 어떻게 넣을지",
      "- sourceKo: 대본의 어느 대사나 물건에서 가져왔는지",
      "- drawKo: 새로 그려야 할 그림",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        nameKo: z.string(),
        designKo: z.string(),
        sourceKo: z.string(),
        drawKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        name: item.nameKo,
        text: item.designKo,
        details: [detail("가져온 것", "Taken from", item.sourceKo), detail("새로 그릴 것", "To draw", item.drawKo)],
      })),
    }),
  }),
];
