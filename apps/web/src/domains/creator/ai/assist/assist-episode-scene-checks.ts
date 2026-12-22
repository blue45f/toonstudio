/** 연재 점검 가운데 컷의 샷과 연기, 색, 효과음 글자, 복선, 옷, 날씨를 정하는 항목. */
import { z } from "zod";

import { CUT_CAMERA_ANGLE_LABELS, CUT_SHOT_SCALE_LABELS } from "../../assistant/webtoon-cut-vocabulary";
import { detail, measure } from "./episode-ai-task";
import { CUT_FIELDS, defineCheck, keysOf } from "./episode-check-definition";

const CLUE_LABELS = {
  object: ["물건", "Object"],
  line: ["대사", "Line"],
  action: ["행동", "Action"],
  place: ["장소", "Place"],
} as const;

const WEATHER_LABELS = {
  clear: ["맑음", "Clear"],
  cloudy: ["흐림", "Cloudy"],
  rain: ["비", "Rain"],
  snow: ["눈", "Snow"],
  fog: ["안개", "Fog"],
  indoors: ["실내", "Indoors"],
} as const;

/** 대본의 '[효과음: …]'에 그대로 들어갈 글만 남긴다. */
const readSound = (text: string) =>
  text.replace(/[[\]()"“”]/gu, " ").replace(/^\s*(?:효과음|sfx)\s*[:：]/iu, "").replace(/[:：\s]+/gu, " ").trim().slice(0, 24);

export const EPISODE_SCENE_CHECKS = [
  defineCheck({
    id: "shots",
    label: ["샷과 앵글", "Shots and angles"],
    note: ["얼마나 가까이, 어디서 볼지", "How close, and from where"],
    about: [
      "샷 크기나 카메라 앵글을 바꾸면 이야기가 더 잘 보일 컷을 골라요. 마음에 드는 제안은 대본의 그 컷에 바로 넣을 수 있고, 콘티도 함께 바뀌어요.",
      "Picks cuts that would read better with another shot size or camera angle. You can put a suggestion straight into that cut, and the storyboard changes with it.",
    ],
    task: "production:storyboard-cut-breakdown",
    role: "당신은 컷마다 샷 크기와 카메라 앵글을 정하는 웹툰 연출가입니다.",
    ask: [
      "샷 크기나 카메라 앵글을 정해 두면 이야기가 더 잘 전해질 컷을 고르세요. 비슷한 샷이 이어져 단조로워질 컷도 고르세요.",
      "- shot: 눈이나 손만 크게 보이면 extreme-close-up, 얼굴은 close-up, 상반신은 medium-shot, 전신은 full-shot, 배경이 넓게 보이면 long-shot, 바로 위에서 내려다보면 birds-eye, 바닥에서 올려다보면 worms-eye",
      "- angle: 눈높이는 eye-level, 올려다보면 low-angle, 내려다보면 high-angle, 화면을 기울이면 dutch-tilt",
      "- reasonKo: 대본의 어떤 글 때문에 그렇게 정했는지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        shot: z.enum(keysOf(CUT_SHOT_SCALE_LABELS)),
        angle: z.enum(keysOf(CUT_CAMERA_ANGLE_LABELS)),
        reasonKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        direction: { kind: "shot", shotScale: item.shot, cameraAngle: item.angle },
        details: [detail("이유", "Why", item.reasonKo)],
      })),
    }),
  }),
  defineCheck({
    id: "acting",
    label: ["표정과 몸짓", "Faces and gestures"],
    note: ["표정, 자세, 보는 곳", "Expression, pose, eyeline"],
    about: [
      "대사에 어울리는 표정과 자세, 보는 곳을 제안해요. 말과 속마음이 다른 컷에서는 무엇을 감추고 무엇을 비칠지도 적어요.",
      "Suggests an expression, pose and eyeline to go with each line. Where words and feelings differ, it says what to hide and what to let show.",
    ],
    task: "ecosystem:micro-expression-acting-continuity",
    role: "당신은 인물의 표정과 몸짓을 정하는 웹툰 작화가입니다.",
    ask: [
      "표정이나 몸짓이 이야기를 이끄는 컷을 고르세요.",
      "- whoKo: 연기할 인물. 대본에 적힌 이름",
      "- faceKo: 눈썹, 눈, 입을 어떻게 그릴지",
      "- poseKo: 몸의 방향과 손을 어떻게 그릴지",
      "- eyelineKo: 어디를 보는지",
      "- innerKo: 말하지 않은 속마음. 겉과 같으면 비우세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        whoKo: z.string(),
        faceKo: z.string(),
        poseKo: z.string(),
        eyelineKo: z.string(),
        innerKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        name: item.whoKo,
        details: [
          detail("표정", "Face", item.faceKo),
          detail("자세", "Pose", item.poseKo),
          detail("보는 곳", "Eyeline", item.eyelineKo),
          detail("말하지 않은 속마음", "What they leave unsaid", item.innerKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "color-light",
    label: ["색과 조명", "Color and light"],
    note: ["바탕색, 그림자색, 빛의 방향", "Base, shadow, light direction"],
    about: [
      "분위기가 바뀌는 컷의 색과 빛을 제안해요. 색을 누르면 색 코드가 복사돼요. AI는 그림을 보지 않았으니 색은 화면에서 확인하고 고쳐 쓰세요.",
      "Suggests color and light for cuts where the mood changes. Press a color to copy its code. The AI has not seen your art, so check the colors on screen and adjust them.",
    ],
    task: "production:color-mood-script",
    role: "당신은 웹툰의 색과 빛을 정하는 채색 작가입니다.",
    ask: [
      "색이나 빛을 바꾸면 분위기가 더 잘 전해질 컷을 고르세요. 때와 장소가 같은 컷끼리는 색이 이어져야 합니다.",
      "- timeKo: 하루 중 언제인지. 대본에서 알 수 없으면 비우세요.",
      "- baseColorHex, shadowColorHex, accentColorHex: 배경의 바탕색, 그림자색, 가장 눈에 띌 색. #RRGGBB로 쓰세요.",
      "- lightKo: 빛이 어디서 오는지",
      "- shadowKo: 그림자를 얼마나 진하고 또렷하게 넣을지",
      "- reasonKo: 대본의 어떤 글 때문인지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        timeKo: z.string(),
        baseColorHex: z.string(),
        shadowColorHex: z.string(),
        accentColorHex: z.string(),
        lightKo: z.string(),
        shadowKo: z.string(),
        reasonKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        colors: [
          { label: ["바탕색", "Base"], hex: item.baseColorHex },
          { label: ["그림자색", "Shadow"], hex: item.shadowColorHex },
          { label: ["눈에 띌 색", "Accent"], hex: item.accentColorHex },
        ],
        details: [
          detail("때", "Time of day", item.timeKo),
          detail("빛", "Light", item.lightKo),
          detail("그림자", "Shadow", item.shadowKo),
          detail("이유", "Why", item.reasonKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "sfx-lettering",
    label: ["효과음 글자", "Sound effect lettering"],
    note: ["그려 넣을 소리, 글자 모양", "Words to draw and how they look"],
    about: [
      "그림에 그려 넣을 효과음을 글자 모양, 자리와 함께 제안해요. 고른 효과음은 대본의 그 컷에 넣을 수 있어요.",
      "Suggests sound effects to draw into the art, with lettering style and placement. You can add any of them to that cut in the script.",
    ],
    task: "production:sfx-typo-director",
    role: "당신은 효과음을 글자로 그리는 웹툰 식자 작가입니다.",
    ask: [
      "효과음을 그려 넣으면 더 실감 날 컷을 고르세요. 효과음이 이미 적힌 컷은 더 어울리는 글자가 있을 때만 고르세요.",
      "- sound: 그려 넣을 효과음 하나. 대본에 쓰인 언어로 짧게 쓰고, 괄호와 따옴표는 붙이지 마세요.",
      "- styleKo: 글자의 굵기, 모서리, 기울기",
      "- placeKo: 그림의 어디에 어떤 크기로 넣을지. 얼굴과 말풍선을 가리지 않는 자리",
      "- reasonKo: 대본의 어떤 글 때문인지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        cutNumber: z.number(),
        sound: z.string(),
        styleKo: z.string(),
        placeKo: z.string(),
        reasonKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({ ...item, sound: readSound(item.sound) })).filter(({ sound }) => sound).map((item) => ({
        cutNumber: item.cutNumber,
        direction: { kind: "sound", text: item.sound },
        details: [
          detail("글자 모양", "Lettering", item.styleKo),
          detail("자리", "Placement", item.placeKo),
          detail("이유", "Why", item.reasonKo),
        ],
      })),
    }),
  }),
  defineCheck({
    id: "foreshadow",
    label: ["복선", "Foreshadowing"],
    note: ["심어 둔 실마리, 거두는 법", "Planted clues and their payoff"],
    about: [
      "대본에 이미 나온 물건이나 대사 가운데 복선이 될 만한 것을 찾아, 어떻게 눈에 남기고 언제 거둘지 제안해요.",
      "Finds objects and lines already in the script that could work as foreshadowing, and suggests how to make them stick and when to pay them off.",
    ],
    task: "production:continuity-foreshadow",
    role: "당신은 이야기에 심어 둔 실마리를 챙기는 웹툰 편집자입니다.",
    ask: [
      "복선이 될 만한 실마리가 나오는 컷을 고르세요. 새 설정이나 인물은 지어내지 마세요.",
      "- kind: 물건은 object, 대사는 line, 행동은 action, 장소는 place",
      "- clueKo: 대본에 적힌 실마리",
      "- plantKo: 이 컷에서 독자의 눈에 남게 하는 방법",
      "- payoffKo: 언제 어떻게 거두면 좋을지. 이 화에서 거두면 컷 번호를, 나중에 거두면 다음 화부터라고 적으세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        kind: z.enum(keysOf(CLUE_LABELS)),
        clueKo: z.string(),
        plantKo: z.string(),
        payoffKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: CLUE_LABELS[item.kind],
        details: [
          detail("대본에 나온 실마리", "Clue in the script", item.clueKo),
          detail("눈에 남기는 방법", "How to make it stick", item.plantKo),
          detail("거두는 방법", "How to pay it off", item.payoffKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "outfits",
    label: ["옷과 소속", "Outfits and groups"],
    note: ["제복, 계급장, 사람마다 다른 옷", "Uniforms, ranks, who wears what"],
    about: [
      "여러 사람이 나오는 컷에서 옷과 표식이 섞이지 않게, 누가 무엇을 입고 표식을 어디에 다는지 정리해요.",
      "Keeps clothes and marks from getting mixed up when several people appear: who wears what, and where their marks go.",
    ],
    task: "production:multi-character-crowd-wardrobe-lock",
    role: "당신은 인물의 옷과 소속 표식을 정리하는 웹툰 의상 담당자입니다.",
    ask: [
      "옷이나 표식을 정해 두어야 할 인물이나 무리가 나오는 컷을 고르세요. 한 인물은 한 번만 고르세요.",
      "- whoKo: 인물이나 무리의 이름. 대본에 적힌 대로",
      "- clothesKo: 입는 옷. 대본에 없으면 작가가 정할 것을 적으세요.",
      "- marksKo: 휘장, 계급장, 장신구를 어디에 다는지. 없으면 비우세요.",
      "- mainColorHex, trimColorHex: 옷의 바탕색과 테두리색. #RRGGBB로 쓰고, 정할 근거가 없으면 비우세요.",
      "- mixUpKo: 누구의 무엇과 섞이기 쉬운지",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        whoKo: z.string(),
        clothesKo: z.string(),
        marksKo: z.string(),
        mainColorHex: z.string(),
        trimColorHex: z.string(),
        mixUpKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        name: item.whoKo,
        colors: [
          { label: ["옷 바탕색", "Main color"], hex: item.mainColorHex },
          { label: ["테두리색", "Trim"], hex: item.trimColorHex },
        ],
        details: [
          detail("입는 옷", "Clothes", item.clothesKo),
          detail("표식 자리", "Marks", item.marksKo),
          detail("섞이기 쉬운 것", "Easy to mix up", item.mixUpKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
  defineCheck({
    id: "weather-time",
    label: ["날씨와 시간", "Weather and time"],
    note: ["젖은 정도, 그림자, 바람", "How wet, shadows, wind"],
    about: [
      "비나 눈이 오거나 시간이 흐르는 장면이 앞 컷과 이어지게, 젖은 정도와 그림자, 바람의 방향을 정리해요.",
      "Keeps rain, snow and passing time consistent from cut to cut: how wet people are, where shadows fall, and which way the wind blows.",
    ],
    task: "production:weather-particle-time-progression-lock",
    role: "당신은 날씨와 시간이 컷 사이에서 이어지게 챙기는 웹툰 배경 작화가입니다.",
    ask: [
      "날씨나 시간 때문에 앞 컷과 똑같이, 또는 달라지게 그려야 할 컷을 고르세요. 대본에 날씨나 시간의 단서가 없으면 items를 비우세요.",
      "- kind: 맑으면 clear, 흐리면 cloudy, 비는 rain, 눈은 snow, 안개는 fog, 건물 안이면 indoors",
      "- minutesLater: 첫 컷에서 지난 시간(분). 대본에서 알 수 없으면 0",
      "- wetKo: 머리카락과 옷이 얼마나 젖었는지. 젖지 않았으면 비우세요.",
      "- shadowKo: 그림자의 길이와 방향",
      "- windKo: 빗줄기나 머리카락이 날리는 방향. 바람이 없으면 비우세요.",
    ],
    schema: z.object({
      summaryKo: z.string(),
      items: z.array(z.object({
        ...CUT_FIELDS,
        kind: z.enum(keysOf(WEATHER_LABELS)),
        minutesLater: z.number(),
        wetKo: z.string(),
        shadowKo: z.string(),
        windKo: z.string(),
      })),
    }),
    read: (reply) => ({
      summary: reply.summaryKo,
      details: [],
      cards: reply.items.map((item) => ({
        cutNumber: item.cutNumber,
        tag: WEATHER_LABELS[item.kind],
        details: [
          detail("첫 컷에서 지난 시간(분)", "Minutes since the first cut", measure(item.minutesLater, 1, 100_000)),
          detail("젖은 정도", "How wet", item.wetKo),
          detail("그림자", "Shadow", item.shadowKo),
          detail("바람", "Wind", item.windKo),
        ],
        stageLine: item.stageLineKo,
      })),
    }),
  }),
];
