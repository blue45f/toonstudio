/**
 * 독자 반응 시뮬레이터의 타입·장르 샘플 카탈로그·AI 랩 프롬프트 팩 빌더.
 */

export type ReaderInsightGenre = "romance" | "daily-comedy" | "fantasy-twist" | "action";
export type PacingBeat = "banter" | "narrative" | "tension" | "reveal";
export type EyeFlowSide = "left" | "right" | "center";
export type CutLineKind = "dialogue" | "narration" | "sfx";
export type ReaderPersonaId = "romance-binger" | "action-pace" | "daily-empathy" | "fantasy-lore";
export type ImprovementActionId =
  | "split-dialogue"
  | "expand-cliffhanger-gutter"
  | "frontload-early-conflict";

export interface PacedWebtoonCut {
  readonly index: number;
  readonly id: string;
  readonly speaker: string | null;
  readonly lineKind: CutLineKind;
  readonly text: string;
  readonly rawLine: string;
  readonly charCount: number;
  readonly lineCount: number;
  readonly beat: PacingBeat;
  readonly beatLabel: string;
  readonly cutHeightPx: number;
  readonly gutterPx: number;
  readonly eyeFlowSide: EyeFlowSide;
  readonly hasConflictCue: boolean;
  readonly hasRevealCue: boolean;
  readonly isHighTextDensity: boolean;
}

export interface ParsedChatScriptResult {
  readonly genre: ReaderInsightGenre;
  readonly cuts: readonly PacedWebtoonCut[];
  readonly speakerCount: number;
  readonly speakers: readonly string[];
  readonly totalScrollHeightPx: number;
  readonly averageCutHeightPx: number;
  readonly averageGutterPx: number;
  readonly rhythmVarietyScore: number;
  readonly eyeFlowBalanceScore: number;
  readonly denseCutIndices: readonly number[];
  readonly earlyConflictDetected: boolean;
  readonly hasCliffhangerEnding: boolean;
}

export interface CutRetentionPoint {
  readonly cutIndex: number;
  readonly cutId: string;
  readonly retentionPct: number;
  readonly dropDeltaPct: number;
  readonly highDropOff: boolean;
  readonly riskReasons: readonly string[];
  readonly beat: PacingBeat;
  readonly cutHeightPx: number;
  readonly gutterPx: number;
}

export interface SimulatedPersonaComment {
  readonly personaId: ReaderPersonaId;
  readonly personaName: string;
  readonly focusTag: string;
  readonly sentiment: "positive" | "mixed" | "caution";
  readonly predictedLikes: number;
  readonly bestComment: string;
  readonly creatorTakeaway: string;
}

export interface ImprovementActionRecommendation {
  readonly id: ImprovementActionId;
  readonly label: string;
  readonly recommended: boolean;
  readonly priority: "high" | "medium" | "low";
  readonly reason: string;
  readonly targetCutIndices: readonly number[];
}

export interface AiLabPromptPack {
  readonly targetRoute: "/studio/ai-lab";
  readonly cascadeLabel: string;
  readonly estimatedLocalCostKrw: 0;
  readonly title: string;
  readonly markdownPrompt: string;
  readonly jsonPayload: string;
}

export interface ReaderInsightSimulationResult {
  readonly genre: ReaderInsightGenre;
  readonly hookScore: number;
  readonly expectedCompletionRate: number;
  readonly averageRetentionPct: number;
  readonly eyeFlowBalanceScore: number;
  readonly cutRetention: readonly CutRetentionPoint[];
  readonly highDropOffCutIndices: readonly number[];
  readonly personaComments: readonly SimulatedPersonaComment[];
  readonly improvementActions: readonly ImprovementActionRecommendation[];
  readonly promptPack: AiLabPromptPack;
}

export interface ChatScriptPreset {
  readonly id: Exclude<ReaderInsightGenre, "action">;
  readonly label: string;
  readonly summary: string;
  readonly script: string;
}

export interface ScriptImprovementResult {
  readonly nextChatText: string;
  readonly appliedActions: readonly ImprovementActionId[];
  readonly summary: string;
  readonly changed: boolean;
}

export const HIGH_TEXT_DENSITY_CHAR_LIMIT = 65;

export const BEAT_METRICS: Readonly<
  Record<PacingBeat, { readonly label: string; readonly heightPx: number; readonly gutterPx: number }>
> = {
  banter: { label: "빠른 티키타카", heightPx: 640, gutterPx: 120 },
  narrative: { label: "상황 전개", heightPx: 820, gutterPx: 160 },
  tension: { label: "긴장 고조", heightPx: 960, gutterPx: 200 },
  reveal: { label: "반전·클리프행어", heightPx: 1120, gutterPx: 260 },
};

export const GENRE_LABELS: Readonly<Record<ReaderInsightGenre, string>> = {
  romance: "로맨스",
  "daily-comedy": "일상 코미디",
  "fantasy-twist": "판타지 반전",
  action: "액션",
};

export const GENRE_BASE_DECAY: Readonly<Record<ReaderInsightGenre, number>> = {
  romance: 2.2,
  "daily-comedy": 2.0,
  "fantasy-twist": 2.5,
  action: 2.6,
};

export const GENRE_HOOK_PATTERNS: Readonly<Record<ReaderInsightGenre, RegExp>> = {
  romance: /(?:심장|고백|모퉁이|부딪|손을|눈이\s*마주|지각|첫사랑|전남친|팀장|선배|약속)/u,
  "daily-comedy": /(?:월요일|지각|커피|퇴근|알람|지하철|부장|야근|다이어트|택배|현타|망했)/u,
  "fantasy-twist": /(?:회귀|각성|계약|마법|던전|왕좌|저주|예언|정체|금기|검|성좌|봉인)/u,
  action: /(?:피해|조심|검|충돌|추격|폭발|전투|각성|막아|움직여|위험|타격)/u,
};

export const EARLY_CONFLICT_HOOK_LINES: Readonly<Record<ReaderInsightGenre, string>> = {
  romance: "나레이션: [긴장] 딱 3분만 늦었어도 그 사람을 마주칠 일은 없었을 텐데!",
  "daily-comedy": "나레이션: [긴장] 잠깐, 오늘 하루가 시작부터 완전히 꼬였다!!",
  "fantasy-twist": "나레이션: [긴장] 경고음이 울린 순간, 아무도 그 비밀을 막지 못했다!",
  action: "나레이션: [긴장] 0.5초만 늦었어도 그대로 끝장이었다!!",
};

export const CHAT_SCRIPT_PRESETS: readonly ChatScriptPreset[] = [
  {
    id: "romance",
    label: "로맨스",
    summary: "출근길 충돌 + 설렘 전환",
    script: [
      "지수: 오늘 진짜 지각이다!!",
      "민호: 조심해, 모퉁이!",
      "*쾅 — 커피 컵이 바닥으로 굴러간다*",
      "지수: 죄송해요, 정말 급해서 앞을 못 봤는데 마침 오늘 첫 발표 자료까지 다 젖어버려서 제가 어떻게 책임을 져야 할지 머리가 하얘졌어요.",
      "민호: 괜찮아, 발표 자료는 내가 예비본 갖고 있어.",
      "지수: 네? 우리 오늘 처음 보는 사이 아니에요?",
    ].join("\n"),
  },
  {
    id: "daily-comedy",
    label: "일상 코미디",
    summary: "월요일 출근 현타 티키타카",
    script: [
      "하린: 오늘도 알람을 세 개나 맞추고 겨우 눈을 떴어.",
      "도윤: 나는 버스 정류장에서 텀블러를 두고 온 걸 알았어.",
      "하린: 회사 앞 카페 줄이 생각보다 길어서 조금 기다렸어.",
      "도윤: 그래도 자리에 앉아 메일을 열어보니 회의가 열 시로 당겨졌네.",
      "하린: 잠깐, 오늘 발표 순서가 나라고?",
      "도윤: 응, 5분 뒤에 시작해.",
    ].join("\n"),
  },
  {
    id: "fantasy-twist",
    label: "판타지 반전",
    summary: "봉인 해제와 정체 반전",
    script: [
      "세린: 봉인이 벌써 금이 갔어?!",
      "카엘: 물러서, 탑 꼭대기에서 마력이 역류하고 있어!",
      "나레이션: 삼백 년 전 왕국의 대마도사들이 일곱 개의 성흔으로 닫아 둔 심연의 회랑은 왕족의 피가 닿지 않으면 절대 열리지 않는다는 기록이 모든 고문서에 남아 있었다.",
      "세린: 잠깐... 내 손등에 왜 같은 문양이 빛나지?",
      "카엘: [클리프행어] 사실은 처음부터 네가 마지막 열쇠였어...",
    ].join("\n"),
  },
];

export function buildPersonaComments(
  cuts: readonly PacedWebtoonCut[],
  genre: ReaderInsightGenre,
  hookScore: number,
  expectedCompletionRate: number,
  highDropOffCutIndices: readonly number[],
  denseCutIndices: readonly number[],
  earlyConflictDetected: boolean,
  hasCliffhangerEnding: boolean,
): readonly SimulatedPersonaComment[] {
  const lead = cuts.find((cut) => cut.speaker)?.speaker ?? "주인공";
  const partner = cuts.find((cut) => cut.speaker && cut.speaker !== lead)?.speaker ?? "상대 캐릭터";
  const firstDense = denseCutIndices[0];
  const firstDrop = highDropOffCutIndices[0];
  const baseLikes = Math.max(40, Math.round(hookScore * 8.5 + expectedCompletionRate * 6.2));

  return [
    {
      personaId: "romance-binger",
      personaName: "로맨스 정주행 독자",
      focusTag: "감정선·설렘 호흡",
      sentiment: hasCliffhangerEnding && !firstDense ? "positive" : firstDense ? "mixed" : "positive",
      predictedLikes: Math.round(baseLikes * (genre === "romance" ? 1.45 : 0.95)),
      bestComment: firstDense
        ? `${lead}랑 ${partner} 티키타카는 바로 설레는데 ${firstDense}컷 말풍선이 길어서 잠깐 멈췄어요. 두 컷으로 쪼개면 감정선이 훨씬 잘 살 듯!`
        : hasCliffhangerEnding
          ? `와 마지막 컷 여백에서 심장 떨어질 뻔... ${lead} 표정 클로즈업으로 넘어가면 바로 다음 화 결제각이에요.`
          : `${lead} 첫 등장 호흡이 가벼워서 술술 읽히네요! 마지막 컷에 시선 머무는 여운만 한 박자 더 주면 정주행 예약입니다.`,
      creatorTakeaway: hasCliffhangerEnding
        ? "엔딩 여백과 감정선 전환이 자연스러워 다음 화 유입에 유리해요."
        : "마지막 컷 여백을 260px 이상으로 넓혀 감정 여운을 남겨보세요.",
    },
    {
      personaId: "action-pace",
      personaName: "액션 전개 중시 독자",
      focusTag: "전개 속도·타격감",
      sentiment: !earlyConflictDetected ? "caution" : firstDrop ? "mixed" : "positive",
      predictedLikes: Math.round(
        baseLikes * (genre === "action" ? 1.45 : genre === "fantasy-twist" ? 1.15 : 0.9),
      ),
      bestComment: !earlyConflictDetected
        ? "초반 3컷까지 사건이 아직 안 터져서 스크롤 속도가 조금 느려져요. 첫 화면에 충돌이나 긴급 대사부터 던져주면 몰입감이 확 올라갈 듯!"
        : firstDrop
          ? `도입 템포는 빠른데 ${firstDrop}컷에서 호흡이 살짝 끊기네요. 짧은 컷(640px)과 강조 컷(1120px) 대비를 키우면 타격감이 더 살겠어요.`
          : "1컷부터 바로 사건으로 치고 들어가서 스크롤 손맛이 좋네요. 짧은 대사 리듬 덕분에 3초 만에 상황 파악 끝!",
      creatorTakeaway: earlyConflictDetected
        ? "초반 3컷 갈등 진입이 선명해 빠른 스크롤 독자 이탈을 잘 막아줘요."
        : "1~3컷 안에 위기·충돌 대사를 배치해 0~3초 훅 점수를 끌어올리세요.",
    },
    {
      personaId: "daily-empathy",
      personaName: "일상툰 공감사냥꾼",
      focusTag: "생활 공감·티키타카",
      sentiment: denseCutIndices.length > 0 ? "mixed" : "positive",
      predictedLikes: Math.round(
        baseLikes * (genre === "daily-comedy" ? 1.45 : genre === "romance" ? 1.05 : 0.85),
      ),
      bestComment:
        denseCutIndices.length > 0
          ? `말투가 진짜 카톡방 같아서 웃기긴 한데 ${firstDense}컷은 한눈에 안 들어와서 두 번 읽었어요ㅋㅋ 대사만 두 줄로 나누면 저장해서 친구한테 보낼 각!`
          : `아 ${lead} 대사 완전 내 얘기 아니냐고ㅋㅋ 말풍선이 짧고 화자 배치가 좌우로 핑퐁돼서 지하철에서도 10초 만에 완독했어요.`,
      creatorTakeaway:
        denseCutIndices.length > 0
          ? "65자 넘는 대사를 2줄(2컷)로 나누면 모바일 한눈 가독성이 크게 개선돼요."
          : "짧은 핑퐁 호흡과 좌우 화자 교차가 모바일 가독성을 안정적으로 유지해요.",
    },
    {
      personaId: "fantasy-lore",
      personaName: "판타지 설정 덕후",
      focusTag: "세계관 단서·반전",
      sentiment: hasCliffhangerEnding ? "positive" : !earlyConflictDetected ? "caution" : "mixed",
      predictedLikes: Math.round(baseLikes * (genre === "fantasy-twist" ? 1.5 : 0.9)),
      bestComment: hasCliffhangerEnding
        ? "마지막 컷 대사 복선 미쳤다... 앞에서 스쳐 지나간 단어랑 연결되는 거 맞죠? 다음 화에 정체 풀릴 때까지 댓글창에서 추리하고 있을게요."
        : firstDense
          ? `세계관 정보는 흥미로운데 ${firstDense}컷에 설명이 한 번에 몰려 있어요. 설정을 행동 대사로 쪼개고 마지막 컷에 떡밥 하나만 던져주면 완벽할 듯!`
          : "떡밥이 숨겨져 있을 것 같은 분위기라 재밌는데, 엔딩 컷에 숨 고르는 여백을 크게 두고 미스터리 한 줄로 끊어주면 다음 화 기대감이 2배는 올라갈 것 같아요.",
      creatorTakeaway: hasCliffhangerEnding
        ? "클리프행어 컷이 댓글 추리·재방문 동기를 강하게 만들어요."
        : "설명 대사는 행동 컷에 분산하고 마지막 컷에 미스터리 여운을 배치하세요.",
    },
  ];
}

export function buildImprovementActions(
  cuts: readonly PacedWebtoonCut[],
  denseCutIndices: readonly number[],
  earlyConflictDetected: boolean,
  hasCliffhangerEnding: boolean,
  hookScore: number,
): readonly ImprovementActionRecommendation[] {
  const lastCutIndex = cuts.length > 0 ? [cuts.length] : [];
  const openingTargets = cuts.slice(0, 3).map((cut) => cut.index);
  return [
    {
      id: "split-dialogue",
      label: "대사 2줄 분할",
      recommended: denseCutIndices.length > 0,
      priority: denseCutIndices.length > 0 ? "high" : "low",
      reason:
        denseCutIndices.length > 0
          ? `${denseCutIndices.map((idx) => `${idx}컷`).join("·")} 대사가 65자를 넘어 모바일 이탈 위험이 높아요.`
          : "모든 컷이 65자 이하로 모바일 말풍선 밀도가 안정적이에요.",
      targetCutIndices: denseCutIndices,
    },
    {
      id: "expand-cliffhanger-gutter",
      label: "클리프행어 여백 확대",
      recommended: cuts.length > 0 && !hasCliffhangerEnding,
      priority: cuts.length > 0 && !hasCliffhangerEnding ? "high" : "low",
      reason:
        cuts.length === 0
          ? "대본을 입력하면 엔딩 컷 여백을 점검해 드려요."
          : hasCliffhangerEnding
            ? "엔딩 컷이 1120px·여백 260px 클리프행어 호흡으로 설정돼 있어요."
            : "마지막 컷에 1120px 강조 컷과 260px 여백을 주어 다음 화 기대감을 높이세요.",
      targetCutIndices: lastCutIndex,
    },
    {
      id: "frontload-early-conflict",
      label: "초반 3컷 내 갈등 배치",
      recommended: cuts.length > 0 && (!earlyConflictDetected || hookScore < 72),
      priority:
        cuts.length > 0 && !earlyConflictDetected ? "high" : hookScore < 72 ? "medium" : "low",
      reason:
        cuts.length === 0
          ? "대본을 입력하면 초반 3컷 훅을 점검해 드려요."
          : !earlyConflictDetected
            ? "초반 3컷에 긴장·질문·충돌 단서가 없어 0~3초 훅이 약해요."
            : hookScore < 72
              ? "초반 훅 점수가 72점 미만이에요. 첫 컷에 즉각적인 갈등 대사를 더해 보세요."
              : "초반 3컷 내 갈등 훅이 또렷하게 잡혀 있어요.",
      targetCutIndices: openingTargets,
    },
  ];
}

export function buildAiLabPromptPack(
  cuts: readonly PacedWebtoonCut[],
  genre: ReaderInsightGenre,
  hookScore: number,
  expectedCompletionRate: number,
  eyeFlowBalanceScore: number,
  cutRetention: readonly CutRetentionPoint[],
  personaComments: readonly SimulatedPersonaComment[],
): AiLabPromptPack {
  const genreLabel = GENRE_LABELS[genre];
  const flaggedLines = cutRetention
    .filter((point) => point.highDropOff)
    .map(
      (point) =>
        `- ${point.cutIndex}컷 (유지율 ${point.retentionPct}% / 변화 ${point.dropDeltaPct}%p): ${point.riskReasons.join(", ") || "단일 컷 급락"}`,
    );
  const scriptTable = cuts
    .map(
      (cut) =>
        `${cut.index}컷 | ${cut.speaker ?? (cut.lineKind === "sfx" ? "효과음" : "나레이션")} | ${cut.beatLabel} (${cut.cutHeightPx}px / 여백 ${cut.gutterPx}px) | ${cut.text}`,
    )
    .join("\n");
  const personaSummary = personaComments
    .map((item) => `- ${item.personaName} (${item.focusTag}): "${item.bestComment}"`)
    .join("\n");

  const markdownPrompt = [
    `# ToonStudio 독자 반응 심층 검증 프롬프트 (${genreLabel})`,
    "",
    "## 1. 로컬 사전 시뮬레이션 요약 (0원 · 결정론 엔진)",
    `- 장르: ${genreLabel} · 총 ${cuts.length}컷`,
    `- 0~3초 첫 화면 훅: ${hookScore}/100 · 예상 완독률: ${expectedCompletionRate}% · 시선 유도: ${eyeFlowBalanceScore}/100`,
    "",
    "## 2. 이탈 주의 컷 진단",
    flaggedLines.length > 0 ? flaggedLines.join("\n") : "- 이탈 주의로 분류된 컷이 없습니다.",
    "",
    "## 3. 4종 독자 페르소나 예상 반응",
    personaSummary,
    "",
    "## 4. 컷별 가변 호흡 대본",
    scriptTable || "(입력된 대본 없음)",
    "",
    "## 5. AI 랩 심층 검토 요청 사항",
    "1. 0~3초 첫 화면(1~3컷)에서 독자가 손가락을 멈출 시각 연출과 대사 서브텍스트를 2가지 제안해 주세요.",
    "2. 이탈 주의 컷의 말풍선 분량·카메라 앵글·여백(px)을 세로 스크롤 리듬 기준으로 재설계해 주세요.",
    "3. 마지막 컷 클리프행어가 다음 화 구독·결제로 이어지도록 엔딩 대사를 3안 제시해 주세요.",
  ].join("\n");

  const jsonPayload = JSON.stringify(
    {
      schema: "toonstudio.reader-insight-prompt-pack",
      targetRoute: "/studio/ai-lab",
      creditCascade: ["local-deterministic-free", "lightweight-llm", "deep-director-llm"],
      genre,
      metrics: { cutCount: cuts.length, hookScore, expectedCompletionRate, eyeFlowBalanceScore },
      highDropOffCutIndices: cutRetention.filter((p) => p.highDropOff).map((p) => p.cutIndex),
      cuts: cuts.map(({ index, speaker, lineKind, beat, cutHeightPx, gutterPx, text }) => ({
        index, speaker, lineKind, beat, cutHeightPx, gutterPx, text,
      })),
    },
    null,
    2,
  );

  return {
    targetRoute: "/studio/ai-lab",
    cascadeLabel: "3단계 크레딧 캐스케이드 (로컬 사전검증 0원 → 경량 LLM → 심층 연출 모델)",
    estimatedLocalCostKrw: 0,
    title: `${genreLabel} ${cuts.length}컷 심층 독자 반응 검증 팩`,
    markdownPrompt,
    jsonPayload,
  };
}
