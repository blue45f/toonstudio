/**
 * 연재 점검. AI가 대본 글을 읽고, 고른 항목에서 손볼 컷과 할 일을 찾는다.
 *
 * AI는 그림도 독자 자료도 받지 않는다. 그래서 점수나 독자 반응은 묻지 않고 컷마다 이유와 할 일만 받는다.
 */
import { z } from "zod";

import { cleanSingleLineText } from "@/shared/ai/assist/assist-text";

import { CANVAS_MIN_GUTTER_PX, CANVAS_SCENE_TRANSITION_PX } from "../../assistant/webtoon-scroll-pacing-simulator";
import { EPISODE_SCENE_CHECKS } from "./assist-episode-scene-checks";
import { detail, MAX_EPISODE_TEXT_CHARS, measure, type EpisodeTaskGroup } from "./episode-ai-task";
import { CUT_FIELDS, defineCheck, keysOf, type EpisodeCheckId } from "./episode-check-definition";
import { unwrapQuotes, writeScriptCut } from "./script-cut-lines";

export type { EpisodeCheckId } from "./episode-check-definition";

/** 대사만 남긴다. AI가 이름이나 따옴표를 붙여 보내기도 한다. */
function readSpokenText(line: string, speaker: string): string {
  const text = cleanSingleLineText(line, MAX_EPISODE_TEXT_CHARS);
  const isNamed = speaker && [":", "："].some((colon) => text.startsWith(speaker + colon));
  return unwrapQuotes(isNamed ? text.slice(speaker.length + 1) : text);
}

const VOICE_FIT_LABELS = {
  fits: ["말투가 잘 맞아요", "Sounds like them"],
  "slightly-off": ["말투가 조금 달라요", "Slightly off"],
  off: ["말투가 많이 달라요", "Out of character"],
} as const;

const ENDING_LABELS = {
  question: ["질문을 남겨요", "Leaves a question"],
  reveal: ["숨긴 사실이 드러나요", "Reveals something hidden"],
  decision: ["누군가 결심해요", "Someone decides"],
  silence: ["말없이 끝나요", "Ends without words"],
} as const;

const FRAME_LABELS = {
  box: ["네모 컷", "Rectangle"],
  slanted: ["비스듬한 컷", "Slanted"],
  "full-bleed": ["테두리 없이 화면 가득", "Full bleed, no border"],
  inset: ["큰 컷 안의 작은 컷", "Small cut inside a larger one"],
  broken: ["깨진 테두리", "Broken border"],
} as const;

const SOUND_TIMING_LABELS = {
  "fade-in": ["컷이 보일 때 서서히 시작", "Fades in as the cut appears"],
  swell: ["컷 중간에서 커지기", "Swells mid-cut"],
  stop: ["뚝 끊기", "Cuts off"],
  continue: ["앞 컷에서 이어서", "Carries over"],
} as const;

const CONTINUITY_LABELS = {
  "left-right": ["좌우", "Left and right"],
  props: ["소품", "Props"],
  "wounds-clothes": ["상처와 옷", "Wounds and clothes"],
  "light-shadow": ["빛과 그림자", "Light and shadow"],
} as const;

const STORY_FACT_LABELS = {
  looks: ["외형", "Looks"],
  address: ["부르는 말", "Form of address"],
  "open-thread": ["풀지 않은 이야기", "Open thread"],
  place: ["장소", "Place"],
} as const;

const REAL_DETAIL_LABELS = {
  clothes: ["옷과 장신구", "Clothes and accessories"],
  tools: ["도구, 무기, 악기", "Tools, weapons, instruments"],
  places: ["건물과 장소", "Buildings and places"],
  vehicles: ["탈것", "Vehicles"],
  actions: ["동작과 예절", "Actions and manners"],
  animals: ["동물과 자연", "Animals and nature"],
  writing: ["글자와 화면", "Writing and screens"],
} as const;

const CHECKS = [
  ...EPISODE_SCENE_CHECKS,
  defineCheck({
    id: "reading-flow",
    label: ["읽는 흐름", "Reading flow"],
    note: ["독자가 멈칫할 곳, 고칠 방법", "Where readers may stumble, and fixes"],
    about: [
      "처음 읽는 독자가 멈칫하거나 헷갈릴 컷과 고칠 방법을 찾아요.",
      "Finds cuts where a first-time reader may pause or get lost, and how to fix them.",
    ],
    task: "nextgen:retention-simulator",
    role: "당신은 처음 읽는 독자의 눈으로 웹툰 대본을 검토하는 편집자입니다.",
    ask: [
      "처음 읽는 독자가 멈칫하거나 헷갈릴 컷을 찾아 주세요.",
      "- reasonKo: 대본의 어떤 글 때문에 그런지",
      "- fixKo: 어떻게 고치면 되는지",
      "- readerQuestionsKo: 이 화를 다 읽은 독자에게 남을 질문. 최대 3개",
      "- 독자 자료는 없으니 별점, 조회 수, 이탈률은 예측하지 마세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({ ...CUT_FIELDS, reasonKo: z.string(), fixKo: z.string() })),
      readerQuestionsKo: z.array(z.string()),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [detail("다 읽고 남을 질문", "Questions a reader may be left with", reply.readerQuestionsKo.slice(0, 3).join(" "))],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        details: [detail("이유", "Why", item.reasonKo), detail("고칠 방법", "How to fix it", item.fixKo)],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "character-voice",
    label: ["인물 말투", "Character voice"],
    note: ["말투가 흔들린 대사, 고쳐 쓴 대사", "Lines that sound off, with rewrites"],
    about: [
      "그 인물답지 않은 대사를 찾아 세 가지로 고쳐 써요. 고른 대사만 대본에서 바꿀 수 있어요.",
      "Finds lines that do not sound like the character and rewrites each in three ways. You can swap any of them into the script.",
    ],
    task: "nextgen:ooc-voice-doctor",
    role: "당신은 웹툰 인물의 말투를 지키는 대사 작가입니다.",
    ask: [
      "같은 인물의 다른 대사와 견줘 말투가 어긋난 대사부터 고르세요. 어긋난 대사가 없으면 더 살릴 수 있는 대사를 고르세요.",
      "- speakerKo: 대본에 적힌 이름",
      "- originalLineKo: 그 컷의 대사를 대본에서 글자 그대로 옮긴 것",
      "- fit: 말투가 맞으면 fits, 조금 다르면 slightly-off, 많이 다르면 off",
      "- reasonKo: 어떤 다른 대사와 견줘 그렇게 보았는지. 견줄 대사가 없으면 없다고 적으세요.",
      "- innerWishKo: 말하지 않은 속마음",
      "- voiceLineKo: 그 인물 말투에 맞게 고친 대사",
      "- subtextLineKo: 속마음을 직접 말하지 않고 비치게 고친 대사",
      "- shortLineKo: 같은 뜻을 더 짧게 줄인 대사",
      "- 고쳐 쓴 대사는 대본에 쓰인 언어로 쓰고, 이름과 따옴표는 붙이지 마세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        speakerKo: z.string(),
        originalLineKo: z.string(),
        fit: z.enum(keysOf(VOICE_FIT_LABELS)),
        reasonKo: z.string(),
        innerWishKo: z.string(),
        voiceLineKo: z.string(),
        subtextLineKo: z.string(),
        shortLineKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => {
        const speaker = cleanSingleLineText(item.speakerKo, 40);
        const rewrite = (ko: string, en: string, line: string) => detail(ko, en, readSpokenText(line, speaker));
        return {
          cutNumber: item.cutNumber,
          name: speaker,
          tag: VOICE_FIT_LABELS[item.fit],
          details: [detail("이유", "Why", item.reasonKo), detail("말하지 않은 속마음", "What they leave unsaid", item.innerWishKo)],
          originalLine: readSpokenText(item.originalLineKo, speaker),
          rewrites: [
            rewrite("말투에 맞게", "In their voice", item.voiceLineKo),
            rewrite("속마음이 비치게", "With subtext", item.subtextLineKo),
            rewrite("짧게", "Shorter", item.shortLineKo),
          ],
        };
      }),
    }),
  }),
  defineCheck({
    id: "ending",
    label: ["마지막 컷", "Last cut"],
    note: ["다음 화가 궁금해지는 끝맺음", "An ending that leads into the next episode"],
    about: [
      "지금 끝맺음을 읽고, 다음 화가 궁금해질 마지막 컷을 최대 세 가지로 써요. 고른 컷은 대본 끝에 넣을 수 있어요.",
      "Reads how the episode ends now and writes up to three last cuts that make readers want the next one. You can add any of them to the end of the script.",
    ],
    task: "production:storyboard-cut-breakdown",
    role: "당신은 한 화의 끝맺음을 다듬는 웹툰 작가입니다.",
    ask: [
      "지금 마지막 컷 뒤에 이어 붙일 새 마지막 컷을 서로 다른 방식으로 최대 3개 쓰세요. 지금 끝으로 충분하면 items를 비우세요.",
      "- summaryKo: 지금 끝맺음이 다음 화를 궁금하게 하는지, 무엇이 모자라는지",
      "- kind: 궁금한 질문을 남기면 question, 숨긴 사실이 드러나면 reveal, 인물이 결심하면 decision, 말 없는 장면으로 끝나면 silence",
      "- speakerKo: 말하는 인물의 이름. 대본에 나온 인물만 쓰세요. 나레이션이면 '나레이션', 대사가 없으면 비우세요.",
      "- lineKo: 대사나 나레이션. 대본에 쓰인 언어로 쓰고, 이름과 따옴표는 붙이지 마세요. 없으면 비우세요.",
      "- sceneKo: 그 컷에 그릴 장면 한 문장. 괄호와 쌍점(:)은 쓰지 마세요.",
      "- reasonKo: 대본의 어떤 내용에서 이어지는지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        kind: z.enum(keysOf(ENDING_LABELS)),
        speakerKo: z.string(),
        lineKo: z.string(),
        sceneKo: z.string(),
        reasonKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => {
        const speaker = cleanSingleLineText(item.speakerKo, 40);
        return {
          name: speaker,
          tag: ENDING_LABELS[item.kind],
          newCut: writeScriptCut({
            scene: cleanSingleLineText(item.sceneKo, 200),
            speaker,
            line: readSpokenText(item.lineKo, speaker),
          }),
          details: [detail("이유", "Why", item.reasonKo)],
        };
      }),
    }),
  }),
  defineCheck({
    id: "frame-gutter",
    label: ["컷 모양과 여백", "Cut shapes and gaps"],
    note: ["테두리, 기울기, 다음 컷까지 거리", "Borders, tilt, distance to the next cut"],
    about: [
      "컷 테두리의 모양과 두께, 다음 컷까지의 거리와 여백 색을 제안해요. 거리는 가로 800px 캔버스 기준이에요.",
      "Suggests a border shape and thickness, plus the distance and color of the gap before the next cut. Distances are for an 800 px wide canvas.",
    ],
    task: "production:panel-border-gutter-tension-lock",
    role: "당신은 컷 모양과 여백으로 긴장과 시간을 조절하는 웹툰 연출가입니다.",
    ask: [
      "컷 모양이나 여백을 바꾸면 이야기가 더 잘 전해질 컷을 고르세요. 평범한 네모 컷이면 충분한 컷은 고르지 마세요.",
      "- frame: 네모는 box, 비스듬한 네모는 slanted, 테두리 없이 화면 가득은 full-bleed, 큰 컷 안의 작은 컷은 inset, 깨지거나 찢긴 테두리는 broken",
      "- borderPx: 테두리 두께(px). 테두리가 없으면 0",
      "- tiltDeg: 컷을 기울일 각도(도). 오른쪽이 올라가면 양수, 내려가면 음수, 기울이지 않으면 0",
      `- gapPx: 다음 컷까지의 거리(px). 가로 800px 캔버스 기준으로 보통 ${CANVAS_MIN_GUTTER_PX} 이상, 시간이나 장소가 바뀌면 ${CANVAS_SCENE_TRANSITION_PX.min}~${CANVAS_SCENE_TRANSITION_PX.max}`,
      "- gapColorKo: 다음 컷까지 여백에 칠할 색",
      "- breakOutKo: 컷 밖으로 튀어나오게 그릴 것. 없으면 비우세요.",
      "- reasonKo: 대본의 어떤 글 때문인지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        frame: z.enum(keysOf(FRAME_LABELS)),
        borderPx: z.number(),
        tiltDeg: z.number(),
        gapPx: z.number(),
        gapColorKo: z.string(),
        breakOutKo: z.string(),
        reasonKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: FRAME_LABELS[item.frame],
        details: [
          detail("테두리 두께", "Border", measure(item.borderPx, 1, 100, "px")),
          item.tiltDeg < 0
            ? detail("오른쪽 내리기", "Right side down", measure(-item.tiltDeg, 1, 60, "°"))
            : detail("오른쪽 올리기", "Right side up", measure(item.tiltDeg, 1, 60, "°")),
          detail("다음 컷까지", "Gap to the next cut", measure(item.gapPx, 1, 5_000, "px")),
          detail("여백 색", "Gap color", item.gapColorKo),
          detail("컷 밖으로 나올 것", "Breaks out of the frame", item.breakOutKo),
          detail("이유", "Why", item.reasonKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "background-camera",
    label: ["배경과 카메라", "Background and camera"],
    note: ["렌즈, 카메라 높이, 소품 자리", "Lens, camera height, prop placement"],
    about: [
      "컷마다 렌즈와 카메라 높이, 소품 자리, 그림자 방향을 제안해요. 3D 배경을 놓거나 직접 그릴 때 참고하세요.",
      "Suggests a lens, camera height, prop placement and shadow direction for each cut, for placing a 3D background or drawing one.",
    ],
    task: "nextgen:3d-asset-placement",
    role: "당신은 웹툰 배경과 카메라를 정하는 연출가입니다.",
    ask: [
      "배경과 카메라를 먼저 정해야 할 컷을 고르세요.",
      "- backgroundToFindKo: 찾거나 그릴 배경의 종류. 상품이나 서비스 이름은 쓰지 마세요.",
      "- lensMm: 렌즈 초점 거리(mm)",
      "- cameraHeightCm: 바닥에서 카메라까지 높이(cm)",
      "- tiltDeg: 카메라 기울기(도). 올려다보면 양수, 내려다보면 음수",
      "- blurPct, fogPct: 배경 흐림과 안개의 세기(0~100). 쓰지 않으면 0",
      "- propsKo: 소품을 어디에 놓을지. 대본에 나오는 물건만",
      "- shadowKo: 그림자가 지는 방향",
    ],
    schema: z.object({
      summaryKo: z.string(),
      backgroundToFindKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        lensMm: z.number(),
        cameraHeightCm: z.number(),
        tiltDeg: z.number(),
        blurPct: z.number(),
        fogPct: z.number(),
        propsKo: z.string(),
        shadowKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [detail("찾거나 그릴 배경", "Background to find or draw", reply.backgroundToFindKo)],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        details: [
          detail("렌즈", "Lens", measure(item.lensMm, 8, 400, "mm")),
          detail("카메라 높이", "Camera height", measure(item.cameraHeightCm, 1, 10_000, "cm")),
          item.tiltDeg < 0
            ? detail("아래로 기울기", "Tilt down", measure(-item.tiltDeg, 1, 90, "°"))
            : detail("위로 기울기", "Tilt up", measure(item.tiltDeg, 1, 90, "°")),
          detail("배경 흐림", "Background blur", measure(item.blurPct, 1, 100, "%")),
          detail("안개", "Fog", measure(item.fogPct, 1, 100, "%")),
          detail("소품 자리", "Props", item.propsKo),
          detail("그림자", "Shadow", item.shadowKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "music-sound",
    label: ["음악과 소리", "Music and sound"],
    note: ["배경음악, 효과음, 성우 연기", "Music, sound effects, voice acting"],
    about: [
      "음악을 언제 넣고 끊을지, 어떤 효과음과 목소리 연기가 맞을지 제안해요. 곡을 골라 주거나 소리를 만들지는 않아요.",
      "Suggests when music starts and stops, and which sound effects and voice acting fit. It does not pick real songs or make audio.",
    ],
    task: "nextgen:audio-cuesheet-director",
    role: "당신은 웹툰에 붙일 음악과 소리를 정하는 음향 연출가입니다.",
    ask: [
      "음악이나 소리를 바꿔야 할 컷을 고르세요. 실제 곡이나 작곡가 이름은 쓰지 마세요.",
      "- moodKo: 이 화 음악의 전체 분위기",
      "- bpm: 음악 빠르기(BPM)",
      "- keyKo: 음악의 조성. 예: 라단조",
      "- timing: 컷이 보일 때 서서히 시작하면 fade-in, 컷 중간에서 커지면 swell, 뚝 끊으면 stop, 앞 컷에서 이어지면 continue",
      "- musicKo: 이 컷의 음악",
      "- effectsKo: 이 컷의 효과음과 주변 소리",
      "- voiceKo: 목소리를 어떻게 연기할지. 대사가 없으면 비우세요.",
      "- pauseSeconds: 대사 앞에 쉴 시간(초). 쉬지 않으면 0",
    ],
    schema: z.object({
      summaryKo: z.string(),
      moodKo: z.string(),
      bpm: z.number(),
      keyKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        timing: z.enum(keysOf(SOUND_TIMING_LABELS)),
        musicKo: z.string(),
        effectsKo: z.string(),
        voiceKo: z.string(),
        pauseSeconds: z.number(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [
        detail("전체 분위기", "Overall mood", reply.moodKo),
        detail("빠르기", "Tempo", measure(reply.bpm, 20, 300, " BPM")),
        detail("조성", "Key", reply.keyKo),
      ],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: SOUND_TIMING_LABELS[item.timing],
        details: [
          detail("음악", "Music", item.musicKo),
          detail("효과음", "Sound effects", item.effectsKo),
          detail("목소리 연기", "Voice acting", item.voiceKo),
          detail("대사 앞 쉼(초)", "Pause before the line (s)", measure(item.pauseSeconds, 0.1, 20)),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "cut-continuity",
    label: ["컷 사이 어긋남", "Cut-to-cut continuity"],
    note: ["좌우, 소품, 상처, 그림자", "Left and right, props, wounds, shadows"],
    about: [
      "두 컷을 이어 그릴 때 좌우, 소품, 상처와 옷, 빛이 어긋나기 쉬운 곳을 미리 알려 드려요. 이미 그린 그림을 검사하지는 않아요.",
      "Points out where left and right, props, wounds and clothes, or light could slip between two cuts. It does not check finished drawings.",
    ],
    task: "nextgen:visual-continuity-linter",
    role: "당신은 컷과 컷 사이가 어긋나지 않게 챙기는 웹툰 편집자입니다.",
    ask: [
      "이어 그릴 때 어긋나기 쉬운 두 컷을 고르세요. 좌우, 소품, 상처와 옷, 빛과 그림자만 봅니다.",
      "- previousCutNumber, cutNumber: 견줄 앞 컷과 뒤 컷",
      "- kind: 좌우는 left-right, 소품은 props, 상처와 옷은 wounds-clothes, 빛과 그림자는 light-shadow",
      "- riskKo: 대본의 어떤 글 때문에 무엇이 어긋나기 쉬운지",
      "- guardKo: 두 컷을 어떻게 맞춰 그리면 되는지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        previousCutNumber: z.number(),
        kind: z.enum(keysOf(CONTINUITY_LABELS)),
        riskKo: z.string(),
        guardKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        previousCutNumber: item.previousCutNumber,
        cutNumber: item.cutNumber,
        tag: CONTINUITY_LABELS[item.kind],
        details: [detail("어긋나기 쉬운 점", "What could slip", item.riskKo), detail("맞추는 방법", "How to keep it", item.guardKo)],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "story-facts",
    label: ["이어 갈 설정", "Story facts to keep"],
    note: ["외형, 호칭, 풀지 않은 복선", "Looks, forms of address, open threads"],
    about: [
      "다음 화를 그릴 때 잊으면 안 되는 외형, 호칭, 풀지 않은 이야기, 장소를 이번 화 대본에서 모아요.",
      "Collects the looks, forms of address, open threads and places in this episode that the next one must keep.",
    ],
    task: "nextgen:multi-episode-canon-vault",
    role: "당신은 다음 화까지 이어질 설정을 챙기는 웹툰 편집자입니다.",
    ask: [
      "다음 화를 만들 때 잊으면 안 되는 사실이 나오는 컷을 고르세요. 이번 화 대본만 보냈으니 다른 화의 내용이나 화 번호는 쓰지 마세요.",
      "- kind: 외형은 looks, 서로 부르는 말은 address, 아직 풀지 않은 이야기는 open-thread, 장소는 place",
      "- factKo: 대본에 적힌 사실",
      "- keepKo: 다음 화에서 어떻게 지키거나 풀면 되는지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({ ...CUT_FIELDS, kind: z.enum(keysOf(STORY_FACT_LABELS)), factKo: z.string(), keepKo: z.string() })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: STORY_FACT_LABELS[item.kind],
        details: [detail("대본에 나온 사실", "Fact in the script", item.factKo), detail("다음 화에서 할 일", "For the next episode", item.keepKo)],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "real-details",
    label: ["고증", "Real-world details"],
    note: ["시대, 직업, 도구의 생김새", "How period, job and tools should look"],
    about: [
      "시대, 직업, 쓰임새에 따라 생김새가 정해져 있어 틀리게 그리기 쉬운 것을 대본에서 찾아요. AI도 틀릴 수 있으니 그리기 전에 실제 자료로 확인하세요.",
      "Finds things in your script whose look is set by period, job or use and is easy to draw wrong. The AI can be wrong too, so check real references before you draw.",
    ],
    task: "production:storyboard-cut-breakdown",
    role: "당신은 웹툰에 나오는 물건과 동작을 실제 자료로 확인하는 자료 조사 담당자입니다.",
    ask: [
      "시대, 직업, 쓰임새에 따라 생김새나 쓰는 법이 정해져 있어 틀리게 그리기 쉬운 것을 고르세요. 대본에 실제로 나오는 것만 고르고, 작가가 지어낸 물건은 빼세요.",
      "- kind: 옷과 장신구는 clothes, 도구와 무기와 악기는 tools, 건물과 장소는 places, 탈것은 vehicles, 동작과 예절은 actions, 동물과 자연은 animals, 글자와 화면은 writing",
      "- thingKo: 확인할 것 하나",
      "- mistakeKo: 흔히 틀리게 그리는 점",
      "- correctKo: 맞게 그리는 방법. 시대나 지역에 따라 다르면 어떻게 다른지 적고, 확실하지 않으면 확실하지 않다고 적으세요.",
      "- searchWordsKo: 실제 사진이나 자료를 찾을 때 쓸 검색어",
      "- 시대나 장소가 대본에 없어 정할 수 없으면, 작가가 먼저 정할 것을 summaryKo에 적으세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        kind: z.enum(keysOf(REAL_DETAIL_LABELS)),
        thingKo: z.string(),
        mistakeKo: z.string(),
        correctKo: z.string(),
        searchWordsKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: REAL_DETAIL_LABELS[item.kind],
        details: [
          detail("확인할 것", "What to check", item.thingKo),
          detail("틀리기 쉬운 점", "Common mistake", item.mistakeKo),
          detail("맞게 그리려면", "How it should look", item.correctKo),
          detail("자료를 찾을 말", "Search words", item.searchWordsKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "shoes-ground",
    label: ["신발과 바닥", "Shoes and ground"],
    note: ["발이 닿는 자리, 발밑 그림자", "Where feet land, shadows underfoot"],
    about: [
      "걷고 뛰고 계단을 오르는 컷에서 발이 떠 보이지 않게, 발이 닿는 모습과 그림자를 정리해요.",
      "Describes how feet meet the ground and where their shadows fall, so walking, running and stairs do not look like floating.",
    ],
    task: "nextgen:footwear-floor-contact-stride-lock",
    role: "당신은 인물의 발과 바닥이 자연스럽게 닿도록 챙기는 웹툰 작화가입니다.",
    ask: [
      "발이 바닥이나 계단에 닿는 모습을 정해야 할 컷을 고르세요.",
      "- shoesKo: 대본에 적힌 신발. 적혀 있지 않으면 작가가 정할 것을 적으세요.",
      "- contactKo: 발의 어느 쪽이 어디에 닿는지",
      "- shadowKo: 발밑 그림자를 어디에 얼마나 진하게 넣을지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      shoesKo: z.string(),
      items: z.array(z.object({ ...CUT_FIELDS, contactKo: z.string(), shadowKo: z.string() })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [detail("신발", "Shoes", reply.shoesKo)],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        details: [detail("발이 닿는 모습", "How the feet land", item.contactKo), detail("발밑 그림자", "Shadow underfoot", item.shadowKo)],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "crowd-depth",
    label: ["군중과 거리감", "Crowds and depth"],
    note: ["선 굵기, 먼 곳의 흐림", "Line weight, haze in the distance"],
    about: [
      "사람이 많거나 배경이 깊은 컷에서 가까운 인물과 먼 사람을 어떻게 나눠 그릴지 제안해요.",
      "Suggests how to set near characters apart from distant people in crowded or deep cuts.",
    ],
    task: "nextgen:crowd-silhouette-depth-fog-lock",
    role: "당신은 군중과 거리감을 정리하는 웹툰 배경 작화가입니다.",
    ask: [
      "뒤쪽 사람이나 배경이 주요 인물보다 눈에 띌 수 있는 컷을 고르세요.",
      "- middleLineWeight, farLineWeight: 가까운 인물의 선 굵기를 1로 볼 때 중간 거리와 먼 곳의 선 굵기",
      "- farHazePct: 먼 곳을 흐리게 하는 세기(0~100)",
      "- crowdKo: 이 컷의 뒤쪽 사람을 어떻게 그릴지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      middleLineWeight: z.number(),
      farLineWeight: z.number(),
      farHazePct: z.number(),
      items: z.array(z.object({ ...CUT_FIELDS, crowdKo: z.string() })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [
        detail("중간 거리 선 굵기(가까운 선 = 1)", "Mid-distance line weight (near = 1)", measure(reply.middleLineWeight, 0.05, 2)),
        detail("먼 곳 선 굵기(가까운 선 = 1)", "Far line weight (near = 1)", measure(reply.farLineWeight, 0.05, 2)),
        detail("먼 곳 흐림", "Haze in the distance", measure(reply.farHazePct, 1, 100, "%")),
      ],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        details: [detail("뒤쪽 사람", "People in the back", item.crowdKo)],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
];

const pickChecks = (...ids: readonly EpisodeCheckId[]) => ids.map((id) => CHECKS.find((check) => check.id === id)!);

/** 화면에 묶어 보여 줄 순서. */
export const EPISODE_CHECK_GROUPS: readonly EpisodeTaskGroup<EpisodeCheckId>[] = [
  {
    label: ["이야기와 대사", "Story and dialogue"],
    tasks: pickChecks("reading-flow", "character-voice", "ending", "foreshadow", "story-facts"),
  },
  {
    label: ["컷 연출", "Directing cuts"],
    tasks: pickChecks("shots", "frame-gutter", "acting", "color-light", "background-camera", "sfx-lettering", "music-sound"),
  },
  {
    label: ["이어 그리기와 자료", "Continuity and reference"],
    tasks: pickChecks("cut-continuity", "weather-time", "outfits", "real-details", "shoes-ground", "crowd-depth"),
  },
];

export const EPISODE_CHECKS = EPISODE_CHECK_GROUPS.flatMap(({ tasks }) => tasks);
