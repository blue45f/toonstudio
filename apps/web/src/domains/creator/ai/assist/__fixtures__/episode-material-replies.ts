/** 만들 글마다 AI가 `EPISODE_SCRIPT`를 읽고 보낼 법한 답. */
export const EPISODE_MATERIAL_REPLIES = {
  intro: {
    summaryKo: "비 오는 복도에서 한 약속을 앞세웠어요.",
    hook: "우산 아래에서 한 약속",
    introduction: "비 오는 날, 민지는 준호에게 약속 하나를 남긴다. 준호는 대답만 남기고 계단으로 달려간다.",
    tags: ["학원물", "# 비밀 약속", "비밀약속", "비오는날"],
  },
  "four-panels": {
    summaryKo: "우산과 약속만 남겨 줄였어요.",
    opening: { scene: "비 오는 학교 복도에서 민지가 우산을 들고 서 있다", speaker: "나레이션", line: "비가 그치지 않던 날" },
    build: { scene: "민지가 준호를 똑바로 본다", speaker: "민지", line: "약속은 꼭 지켜." },
    turn: { scene: "준호가 눈을 피한다", speaker: "준호", line: "알겠습니다, 선배님." },
    ending: { scene: "준호가 계단을 뛰어 내려간다", speaker: "", line: "" },
  },
  "reader-quiz": {
    summaryKo: "소품을 눈여겨봤는지 물어요.",
    items: [{
      cutNumber: 1,
      question: "민지가 복도에서 들고 있던 것은?",
      choices: ["우산", "2. 가방", "책"],
      answerNumber: 1,
      reasonKo: "첫 컷에서 우산을 들고 서 있어요.",
    }],
  },
  "look-prompts": {
    summaryKo: "복도에 선 민지의 모습을 옮겼어요.",
    items: [{
      nameKo: "민지",
      lookKo: "비 오는 복도에서 우산을 들고 서 있어요.",
      undecidedKo: "머리 모양과 교복 색",
      promptEn: "A student standing in a school hallway on a rainy day, holding an umbrella",
    }],
  },
  "prop-prompts": {
    summaryKo: "첫 컷의 우산을 여러 컷에서 쓸 수 있어요.",
    items: [{
      cutNumber: 1,
      nameKo: "우산",
      shapeKo: "학교 복도에서 손에 든 우산이에요.",
      undecidedKo: "색과 손잡이 모양",
      promptEn: "A single closed umbrella with a curved handle, plain background, no people",
    }],
  },
  "music-prompts": {
    summaryKo: "복도와 계단의 분위기를 나눴어요.",
    items: [{
      cutNumber: 1,
      sceneKo: "비 오는 복도",
      moodKo: "느린 피아노와 빗소리로 조금 불안하게",
      promptEn: "Slow quiet piano with soft rain, slightly uneasy, no vocals",
    }],
  },
  "motion-prompts": {
    summaryKo: "계단을 뛰어 내려가는 컷에 움직임이 잘 맞아요.",
    items: [{
      cutNumber: 4,
      moveKo: "준호가 계단을 뛰어 내려가고 옷자락이 날려요.",
      stillKo: "계단과 난간",
      seconds: 2,
      promptEn: "A student runs down the stairs, clothes fluttering, the camera holds still",
      stageLineKo: "준호의 옷자락을 몸과 다른 레이어에 그려요.",
    }],
  },
  "translation-notes": {
    summaryKo: "준호가 민지를 부르는 말에서 둘 사이가 드러나요.",
    items: [{
      cutNumber: 3,
      kind: "honorific",
      original: "알겠습니다, 선배님.",
      lostKo: "갑자기 존댓말로 거리를 두는 느낌이 사라져요.",
      noteKo: "준호가 일부러 예의를 차려 거리를 두는 말이에요. 딱딱하고 짧은 말투로 옮겨 주세요.",
    }],
  },
  goods: {
    summaryKo: "우산과 약속을 묶었어요.",
    items: [{
      cutNumber: 1,
      nameKo: "우산 열쇠고리",
      designKo: "펼친 우산 안쪽에 ‘약속은 꼭 지켜’를 적어요.",
      sourceKo: "첫 컷의 우산과 민지의 대사",
      drawKo: "위에서 내려다본 우산",
    }],
  },
} as const;
