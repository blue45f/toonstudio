import type { EpisodeCheckId } from "../assist-webtoon-episodic-doctor";

/** 연재 점검 시험에 쓰는 네 컷짜리 대본. */
export const EPISODE_SCRIPT = [
  "비 오는 학교 복도. 민지가 우산을 들고 서 있다.",
  "민지: 약속은 꼭 지켜.",
  "준호: 알겠습니다, 선배님.",
  "준호가 계단을 뛰어 내려간다.",
].join("\n");

/** 항목마다 AI가 `EPISODE_SCRIPT`를 읽고 보낼 법한 답. */
export const EPISODE_CHECK_REPLIES = {
  "reading-flow": {
    summaryKo: "복도에서 계단으로 바로 넘어가 장소가 헷갈려요.",
    items: [{
      cutNumber: 4,
      reasonKo: "복도에서 계단으로 언제 옮겼는지 알 수 없어요.",
      fixKo: "계단이 보이는 컷을 하나 넣어 주세요.",
      stageLineKo: "계단 난간을 앞쪽에 크게 그려요.",
    }],
    readerQuestionsKo: ["준호는 왜 뛰어갔을까요?", "약속은 무엇일까요?"],
  },
  "character-voice": {
    summaryKo: "준호가 갑자기 존댓말을 써요.",
    items: [
      {
        cutNumber: 3,
        speakerKo: "준호",
        originalLineKo: "알겠습니다, 선배님.",
        fit: "off",
        reasonKo: "민지에게 반말을 하던 인물이에요.",
        innerWishKo: "빨리 자리를 뜨고 싶어 해요.",
        voiceLineKo: "알았어. 지킬게.",
        subtextLineKo: "비 그치기 전에 가자.",
        shortLineKo: "응.",
      },
      {
        cutNumber: 2,
        speakerKo: "민지",
        originalLineKo: "약속은 꼭 지켜.",
        fit: "fits",
        reasonKo: "단호한 말투가 민지답게 들려요.",
        innerWishKo: "준호를 믿고 싶어 해요.",
        voiceLineKo: "약속, 잊지 마.",
        subtextLineKo: "우산은 두 개 가져왔어.",
        shortLineKo: "꼭 지켜.",
      },
    ],
  },
  ending: {
    summaryKo: "준호가 왜 뛰어가는지 궁금해지지만, 다음 화로 이어 줄 끈이 없어요.",
    items: [
      {
        kind: "question",
        speakerKo: "민지",
        lineKo: "우산은 왜 두고 갔지?",
        sceneKo: "민지가 계단 난간에 걸린 우산을 내려다본다.",
        reasonKo: "비가 오는데 준호가 그냥 뛰어갔어요.",
      },
      {
        kind: "silence",
        speakerKo: "",
        lineKo: "",
        sceneKo: "빈 계단에 젖은 발자국만 남아 있다.",
        reasonKo: "준호가 떠난 자리가 비어 보여요.",
      },
    ],
  },
  "frame-gutter": {
    summaryKo: "계단을 뛰는 컷만 기울여도 급한 느낌이 나요.",
    items: [{
      cutNumber: 4,
      frame: "slanted",
      borderPx: 3,
      tiltDeg: -8,
      gapPx: 220,
      gapColorKo: "짙은 회색",
      breakOutKo: "준호의 옷자락",
      reasonKo: "계단을 뛰어 내려가는 컷이에요.",
      stageLineKo: "컷을 내려가는 쪽으로 기울여 그려요.",
    }],
  },
  "background-camera": {
    summaryKo: "첫 컷에서 복도의 깊이를 보여 주는 편이 좋아요.",
    backgroundToFindKo: "창문이 긴 학교 복도와 계단",
    items: [{
      cutNumber: 1,
      lensMm: 28,
      cameraHeightCm: 90,
      tiltDeg: 12,
      blurPct: 20,
      fogPct: 0,
      propsKo: "왼쪽 벽에 우산꽂이",
      shadowKo: "창문 반대쪽 바닥",
      stageLineKo: "복도 끝이 보이게 낮은 자리에서 올려다봐요.",
    }],
  },
  "music-sound": {
    summaryKo: "빗소리를 처음부터 끝까지 깔아 주세요.",
    moodKo: "차분하지만 조금 불안하게",
    bpm: 72,
    keyKo: "라단조",
    items: [{
      cutNumber: 4,
      timing: "stop",
      musicKo: "피아노가 뚝 멈춰요.",
      effectsKo: "젖은 계단을 밟는 발소리",
      voiceKo: "대사 없이 숨소리만",
      pauseSeconds: 1.5,
      stageLineKo: "음악을 끊고 발소리만 남겨요.",
    }],
  },
  "cut-continuity": {
    summaryKo: "우산을 든 손이 바뀌기 쉬워요.",
    items: [{
      previousCutNumber: 1,
      cutNumber: 2,
      kind: "props",
      riskKo: "민지가 우산을 든 손이 바뀔 수 있어요.",
      guardKo: "두 컷 모두 오른손에 들게 하세요.",
      stageLineKo: "우산은 오른손에 들어요.",
    }],
  },
  "story-facts": {
    summaryKo: "두 사람의 약속이 아직 풀리지 않았어요.",
    items: [{
      cutNumber: 2,
      kind: "open-thread",
      factKo: "민지가 준호에게 약속을 지키라고 했어요.",
      keepKo: "무슨 약속인지 밝히는 장면을 넣으세요.",
      stageLineKo: "약속의 내용을 아직 알 수 없게 두어요.",
    }],
  },
  "real-details": {
    summaryKo: "학교 복도에서는 교실 문만 확인하면 돼요.",
    items: [{
      cutNumber: 1,
      kind: "places",
      thingKo: "학교 복도의 교실 문",
      mistakeKo: "손잡이를 돌려 여는 문으로 그리기 쉬워요.",
      correctKo: "한국 학교의 교실 문은 옆으로 미는 문이 많아요.",
      searchWordsKo: "고등학교 교실 미닫이문",
      stageLineKo: "교실 문을 옆으로 미는 문으로 그려요.",
    }],
  },
  "shoes-ground": {
    summaryKo: "계단 컷에서 발이 떠 보이기 쉬워요.",
    shoesKo: "대본에 신발이 없으니 실내화인지 운동화인지 정해 주세요.",
    items: [{
      cutNumber: 4,
      contactKo: "앞발은 발끝부터 디딤판에 닿아요.",
      shadowKo: "발끝 바로 아래에 진한 그림자",
      stageLineKo: "앞발 끝이 디딤판에 닿게 그려요.",
    }],
  },
  "crowd-depth": {
    summaryKo: "첫 컷 뒤쪽에 학생들이 지나가면 좋아요.",
    middleLineWeight: 0.65,
    farLineWeight: 0.4,
    farHazePct: 45,
    items: [{
      cutNumber: 1,
      crowdKo: "뒤쪽 학생들은 얼굴 없이 윤곽만 그려요.",
      stageLineKo: "뒤쪽 학생들은 윤곽만 가늘게 그려요.",
    }],
  },
  shots: {
    summaryKo: "대사 컷이 모두 비슷한 크기로 보일 수 있어요.",
    items: [{
      cutNumber: 2,
      shot: "close-up",
      angle: "low-angle",
      reasonKo: "약속을 강조하는 대사라 얼굴이 가까이 보이는 편이 좋아요.",
    }],
  },
  acting: {
    summaryKo: "준호의 대답이 진심인지 표정으로 보여 줄 수 있어요.",
    items: [{
      cutNumber: 3,
      whoKo: "준호",
      faceKo: "입은 웃지만 눈썹 끝이 내려가요.",
      poseKo: "한 손으로 가방끈을 꽉 쥐어요.",
      eyelineKo: "민지의 눈을 피해 계단 쪽을 봐요.",
      innerKo: "빨리 자리를 뜨고 싶어 해요.",
      stageLineKo: "눈은 피하고 입만 웃게 그려요.",
    }],
  },
  "sfx-lettering": {
    summaryKo: "계단을 뛰는 소리를 그려 넣으면 급한 느낌이 나요.",
    items: [{
      cutNumber: 4,
      sound: "타다닥",
      styleKo: "얇고 뾰족한 글자를 오른쪽 아래로 기울여요.",
      placeKo: "발밑에서 계단을 따라 점점 작게",
      reasonKo: "준호가 계단을 뛰어 내려가요.",
    }],
  },
  "color-light": {
    summaryKo: "복도와 계단의 색을 이어 가면 같은 날로 보여요.",
    items: [{
      cutNumber: 1,
      timeKo: "비 오는 늦은 오후",
      baseColorHex: "#8a97a8",
      shadowColorHex: "#3C4658",
      accentColorHex: "#D9534F",
      lightKo: "왼쪽 창문에서 흐린 빛",
      shadowKo: "가장자리가 흐릿한 옅은 그림자",
      reasonKo: "비가 와서 해가 보이지 않아요.",
      stageLineKo: "우산만 붉게, 나머지는 회청색으로 칠해요.",
    }],
  },
  foreshadow: {
    summaryKo: "민지의 우산이 다음 화의 실마리가 될 수 있어요.",
    items: [{
      cutNumber: 1,
      kind: "object",
      clueKo: "민지가 우산을 들고 서 있어요.",
      plantKo: "우산 손잡이의 이름표를 작게 보여 주세요.",
      payoffKo: "다음 화에 우산 주인이 밝혀지게 하세요.",
      stageLineKo: "우산 손잡이에 이름표를 그려요.",
    }],
  },
  outfits: {
    summaryKo: "두 사람의 교복을 구분할 표시가 필요해요.",
    items: [{
      cutNumber: 1,
      whoKo: "민지",
      clothesKo: "교복. 대본에 색이 없으니 정해 주세요.",
      marksKo: "왼쪽 가슴에 선도부 배지",
      mainColorHex: "#26324A",
      trimColorHex: "",
      mixUpKo: "준호의 교복에 선도부 배지가 붙기 쉬워요.",
      stageLineKo: "배지는 민지에게만 그려요.",
    }],
  },
  "weather-time": {
    summaryKo: "비를 맞은 사람은 없지만 우산은 젖어 있어야 해요.",
    items: [{
      cutNumber: 4,
      kind: "rain",
      minutesLater: 3,
      wetKo: "준호의 신발 끝만 젖어 있어요.",
      shadowKo: "흐린 날이라 발밑에만 옅게",
      windKo: "",
      stageLineKo: "창밖의 빗줄기를 첫 컷과 같은 방향으로 그려요.",
    }],
  },
} satisfies Record<EpisodeCheckId, unknown>;
