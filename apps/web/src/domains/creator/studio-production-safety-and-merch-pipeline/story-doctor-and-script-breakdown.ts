/**
 * ToonStudio 6축 24항목 장면/컷 단위 스토리 닥터 · 4막 24블록 욕망 질문 카드 ·
 * 대본 텍스트 → 등장인물/배경/소품/회차 일정 자동 브레이크다운 추출 엔진.
 */

export type StoryAxisId =
  | "goal-desire" | "conflict-obstacle" | "character-consistency"
  | "cut-rhythm-pacing" | "twist-cliffhanger" | "dialogue-economy";
export type StoryShotType = "wide" | "medium" | "closeup" | "extreme-closeup" | "establishing" | "insert";
export type StoryDiagnosticStatus = "pass" | "warning" | "critical";

export interface StoryDialogueLine { readonly speaker: string; readonly textKo: string; }
export interface StoryCutInput {
  readonly cutNumber: number;
  readonly sceneHeading: string;
  readonly shotType: StoryShotType;
  readonly visualActionKo: string;
  readonly dialogues: readonly StoryDialogueLine[];
  readonly narrationKo?: string;
  readonly tensionLevel: number;
  readonly gutterWeight?: "tight" | "normal" | "breath";
  readonly tags?: readonly string[];
}
export interface StoryManuscriptInput {
  readonly episodeTitle: string;
  readonly episodeNumber: number;
  readonly protagonistName: string;
  readonly coreDesireKo: string;
  readonly cuts: readonly StoryCutInput[];
}
export interface StoryDiagnosticItemResult {
  readonly itemId: string;
  readonly axisId: StoryAxisId;
  readonly axisLabelKo: string;
  readonly titleKo: string;
  readonly score: number;
  readonly status: StoryDiagnosticStatus;
  readonly evidenceCutNumbers: readonly number[];
  readonly findingKo: string;
}
export interface StoryAxisSummary {
  readonly axisId: StoryAxisId;
  readonly axisLabelKo: string;
  readonly averageScore: number;
  readonly passCount: number;
  readonly warningCount: number;
  readonly criticalCount: number;
}
export interface CutPrescription {
  readonly prescriptionId: string;
  readonly targetCutNumber: number;
  readonly axisId: StoryAxisId;
  readonly axisLabelKo: string;
  readonly itemId: string;
  readonly severity: "warning" | "critical";
  readonly currentProblemKo: string;
  readonly revisionDirectionKo: string;
  readonly estimatedMinutes: number;
}
export interface StoryDoctorDiagnosisReport {
  readonly episodeTitle: string;
  readonly episodeNumber: number;
  readonly cutCount: number;
  readonly overallScore: number;
  readonly axisSummaries: readonly StoryAxisSummary[];
  readonly items: readonly StoryDiagnosticItemResult[];
  readonly prescriptions: readonly CutPrescription[];
}
export interface DesireQuestionCard {
  readonly blockNumber: number;
  readonly act: 1 | 2 | 3 | 4;
  readonly actLabelKo: string;
  readonly blockTitleKo: string;
  readonly desireFocusKo: string;
  readonly guidingQuestionKo: string;
  readonly craftTipKo: string;
  readonly authoringMode: "human-ideation-only";
}
export interface ExtractedCharacterAsset {
  readonly name: string;
  readonly lineCount: number;
  readonly sceneNumbers: readonly number[];
  readonly prominence: "lead" | "supporting" | "minor";
}
export interface ExtractedBackgroundAsset {
  readonly locationName: string;
  readonly timeOfDay: string;
  readonly sceneNumbers: readonly number[];
  readonly reuseCount: number;
}
export interface ExtractedPropAsset {
  readonly propName: string;
  readonly sceneNumbers: readonly number[];
  readonly mentionCount: number;
}
export interface ProductionChecklistEntry {
  readonly checklistId: string;
  readonly category: "character" | "background" | "prop" | "layout";
  readonly titleKo: string;
  readonly sceneNumbers: readonly number[];
  readonly estimatedHours: number;
}
export interface ScriptAssetBreakdownReport {
  readonly sceneCount: number;
  readonly characters: readonly ExtractedCharacterAsset[];
  readonly backgrounds: readonly ExtractedBackgroundAsset[];
  readonly props: readonly ExtractedPropAsset[];
  readonly checklist: readonly ProductionChecklistEntry[];
  readonly estimatedCutCount: number;
  readonly estimatedWorkHours: number;
  readonly recommendedScheduleDays: number;
  readonly bottleneckSummaryKo: string;
}

export const STORY_AXIS_LABELS_KO: Readonly<Record<StoryAxisId, string>> = Object.freeze({
  "goal-desire": "목표·욕망",
  "conflict-obstacle": "갈등·장애",
  "character-consistency": "캐릭터 일관성",
  "cut-rhythm-pacing": "컷 리듬·페이싱",
  "twist-cliffhanger": "반전·클리프행어",
  "dialogue-economy": "대사 경제성",
});

export const STORY_AXIS_ORDER: readonly StoryAxisId[] = Object.freeze([
  "goal-desire", "conflict-obstacle", "character-consistency",
  "cut-rhythm-pacing", "twist-cliffhanger", "dialogue-economy",
]);

const ACT_LABELS: Readonly<Record<1 | 2 | 3 | 4, string>> = Object.freeze({
  1: "1막 발단·결핍",
  2: "2막 전개·충돌",
  3: "3막 위기·전환",
  4: "4막 절정·여운",
});

const RAW_DESIRE_BLOCKS: readonly (readonly [1 | 2 | 3 | 4, string, string, string, string])[] = Object.freeze([
  [1, "일상의 균열", "표면 평온 속 결핍", "주인공이 겉으로는 괜찮아 보이지만 매일 숨기는 결핍은 무엇인가요?", "첫 3컷 안에 설명 대신 습관적 행동으로 결핍을 보여 주세요."],
  [1, "즉각적 욕망 점화", "이번 화의 구체 목표", "주인공이 오늘 안에 반드시 손에 넣어야 할 단 하나의 대상은 무엇인가요?", "추상적 바람보다 물리적 사물·약속·장소로 목표를 좁혀 보세요."],
  [1, "대가의 선명화", "실패 시 잃는 것", "주인공이 여기서 물러서면 누구에게 어떤 치명적 손실이 돌아가나요?", "실패의 대가를 말풍선 대신 표정과 소품 컷으로 각인시키세요."],
  [1, "촉발 사건", "되돌릴 수 없는 계기", "기존 일상을 더는 유지할 수 없게 만드는 외부 침입이나 통보는 무엇인가요?", "촉발 컷 직전 짧은 여백을 두면 충격이 배가됩니다."],
  [1, "주저와 첫 선택", "능동적 결단", "주인공이 두려움을 안고도 첫 발을 떼게 만든 결정적 계기는 무엇인가요?", "떠밀리기보다 주인공이 직접 문을 여는 동작을 그리세요."],
  [1, "새 무대 진입", "규칙 변화 인식", "새 공간에서 지금까지의 상식이 통하지 않는 지점은 어디인가요?", "와이드 에스터블리싱 컷으로 공간의 위압감을 먼저 제시하세요."],
  [2, "첫 장애물 조우", "대립 주체 등장", "주인공의 욕망과 정면 충돌하는 상대는 어떤 정당한 이유를 갖고 있나요?", "적대자도 절박한 욕망을 가질 때 갈등이 입체적으로 살아납니다."],
  [2, "조력자와의 마찰", "신뢰 시험", "같은 편처럼 보이는 인물이 주인공과 결정적으로 어긋나는 가치관은 무엇인가요?", "조연에게 독자적 동기를 부여하면 설명 대사가 줄어듭니다."],
  [2, "작은 성취와 방심", "거짓 안정감", "주인공이 첫 고비를 넘기며 방심하게 되는 지점은 무엇인가요?", "잠깐의 여유 컷을 넣어 다음 위기와의 대비를 만드세요."],
  [2, "숨겨진 단서 포착", "복선 심기", "독자는 눈치채지만 주인공은 지나치는 소품이나 말실수는 무엇인가요?", "인서트 컷 한 장으로 대사 없이 복선을 심어 보세요."],
  [2, "압박 수위 상승", "시간·조건 축소", "남은 시간이 줄어들거나 선택지가 반으로 좁혀지는 외부 변수는 무엇인가요?", "시계·빗줄기·발소리 같은 시한 장치를 컷에 배치하세요."],
  [2, "중반부 판 뒤집기", "목표의 재정의", "지금까지 믿어온 전제가 틀렸음을 깨닫는 순간 목표는 어떻게 바뀌나요?", "회차 중앙 컷의 화각을 과감히 바꿔 리듬을 전환하세요."],
  [3, "적대 세력의 반격", "약점 노출", "상대가 주인공의 가장 아픈 결핍을 정확히 찌르는 방식은 무엇인가요?", "물리적 타격보다 주인공이 지키려던 가치를 겨냥하세요."],
  [3, "신뢰 붕괴", "고립 심화", "가장 믿었던 관계가 비밀 때문에 갈라지는 순간 어떤 말이 오가나요?", "직설적 비난 대신 침묵과 시선 회피 컷으로 행간을 남기세요."],
  [3, "계획 실패와 좌절", "최저점 경험", "주인공의 최선 카드가 통하지 않았을 때 가장 먼저 무너지는 것은 무엇인가요?", "여백이 넓은 세로 호흡 컷으로 상실감을 체감시키세요."],
  [3, "내면 진실 대면", "욕망과 필요의 충돌", "원하던 것(욕망)과 해야 할 일(필요)이 충돌할 때 무엇을 포기해야 하나요?", "과거 소품이나 약속을 다시 비춰 내적 변화를 시각화하세요."],
  [3, "희생적 결심", "새 전략 수립", "실패를 딛고 일어선 주인공이 선택하는 위험한 승부수는 무엇인가요?", "설명 대신 결심이 선 눈빛 클로즈업으로 전환하세요."],
  [3, "결전 직전 고요", "긴장 응축", "정면 충돌 직전 캐릭터들이 서로에게 남기는 가장 짧은 한마디는 무엇인가요?", "말풍선을 15자 이내로 압축하면 임팩트가 선명하게 살아납니다."],
  [4, "정면 대결 개시", "욕망의 정면 충돌", "주인공과 대립 주체의 신념이 행동으로 맞부딪히는 핵심 장면은 무엇인가요?", "좁은 컷 간격으로 동작의 연속성과 속도감을 살리세요."],
  [4, "복선 회수와 반전", "예상 전복", "앞서 심어 둔 작은 단서가 결정적 순간 판세를 뒤집는 방식은 무엇인가요?", "독자가 앞 컷을 떠올릴 수 있게 구도를 호응시키세요."],
  [4, "대가 지불과 결말", "변화의 증명", "주인공은 목표를 이루거나 놓친 대가로 무엇이 달라졌나요?", "1막의 습관적 행동을 변주해 성장을 말 없이 보여 주세요."],
  [4, "감정 잔향", "관계의 새 균형", "사건이 끝난 직후 인물 사이에 남은 말하지 못한 감정은 무엇인가요?", "대사를 줄이고 배경음·표정·거리감으로 여운을 남기세요."],
  [4, "새 의문의 씨앗", "다음 화 호기심", "이번 사건이 해결된 듯 보이지만 더 큰 파장을 예고하는 단서는 무엇인가요?", "마지막 2컷 중 하나에 미확인 인물이나 낯선 소품을 배치하세요."],
  [4, "엔딩 클리프행어", "다음 화 클릭 훅", "독자가 스크롤을 멈추고 즉시 다음 화를 누르게 만들 마지막 한 컷은 무엇인가요?", "질문을 닫지 말고 시선과 대사가 열린 상태로 마무리하세요."],
]);

/** 4막 24블록 인간 창작자 발상 유도 질문 카드(AI 대필 배제). */
export const FOUR_ACT_DESIRE_QUESTION_CARDS: readonly DesireQuestionCard[] = Object.freeze(
  RAW_DESIRE_BLOCKS.map(([act, blockTitleKo, desireFocusKo, guidingQuestionKo, craftTipKo], idx) =>
    Object.freeze({
      blockNumber: idx + 1,
      act,
      actLabelKo: ACT_LABELS[act],
      blockTitleKo,
      desireFocusKo,
      guidingQuestionKo,
      craftTipKo,
      authoringMode: "human-ideation-only" as const,
    }),
  ),
);

/** 막 번호(1~4)별 욕망 질문 카드 6장을 반환한다. */
export function getDesireQuestionCardsByAct(act: 1 | 2 | 3 | 4): readonly DesireQuestionCard[] {
  return FOUR_ACT_DESIRE_QUESTION_CARDS.filter((card) => card.act === act);
}

const hasKeyword = (text: string, words: readonly string[]): boolean => words.some((w) => text.includes(w));
const cutText = (cut: StoryCutInput): string =>
  `${cut.sceneHeading} ${cut.visualActionKo} ${cut.dialogues.map((d) => `${d.speaker} ${d.textKo}`).join(" ")} ${cut.narrationKo ?? ""}`;
const hasTag = (cut: StoryCutInput, tag: string): boolean => Array.isArray(cut.tags) && cut.tags.includes(tag);

function evalItem(
  itemId: string,
  axisId: StoryAxisId,
  titleKo: string,
  rawScore: number,
  evidenceCutNumbers: readonly number[],
  findingKo: string,
  targetCutNumber: number,
  problemKo: string,
  directionKo: string,
  estimatedMinutes: number,
): { readonly item: StoryDiagnosticItemResult; readonly rx: CutPrescription | null } {
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const status: StoryDiagnosticStatus = score >= 75 ? "pass" : score >= 50 ? "warning" : "critical";
  const axisLabelKo = STORY_AXIS_LABELS_KO[axisId];
  const item: StoryDiagnosticItemResult = Object.freeze({
    itemId, axisId, axisLabelKo, titleKo, score, status,
    evidenceCutNumbers: Object.freeze([...evidenceCutNumbers]), findingKo,
  });
  if (status === "pass") return { item, rx: null };
  return {
    item,
    rx: Object.freeze({
      prescriptionId: `rx-${itemId}-cut${targetCutNumber}`,
      targetCutNumber, axisId, axisLabelKo, itemId, severity: status,
      currentProblemKo: problemKo, revisionDirectionKo: directionKo, estimatedMinutes,
    }),
  };
}

/** 6축 24항목 기준으로 회차 원고를 진단하고 컷 번호별 구체 수정 처방 목록을 생성한다. */
export function diagnoseStoryManuscript(input: StoryManuscriptInput): StoryDoctorDiagnosisReport {
  if (
    typeof input.episodeTitle !== "string" || input.episodeTitle.trim().length === 0 ||
    !Number.isSafeInteger(input.episodeNumber) || input.episodeNumber < 1 ||
    typeof input.protagonistName !== "string" || input.protagonistName.trim().length === 0 ||
    !Array.isArray(input.cuts) || input.cuts.length === 0
  ) {
    throw new Error("유효한 회차 제목, 회차 번호, 주인공명 및 1개 이상의 컷이 필요합니다.");
  }
  for (const cut of input.cuts) {
    if (!Number.isSafeInteger(cut.cutNumber) || cut.cutNumber < 1 || typeof cut.tensionLevel !== "number" || !Number.isFinite(cut.tensionLevel) || cut.tensionLevel < 1 || cut.tensionLevel > 10) {
      throw new Error(`컷 번호(${String(cut.cutNumber)}) 또는 긴장도 값이 유효하지 않습니다.`);
    }
  }

  const cuts: StoryCutInput[] = [...(input.cuts as readonly StoryCutInput[])].sort((a, b) => a.cutNumber - b.cutNumber);
  const first = cuts[0];
  const last = cuts[cuts.length - 1];
  const mid = cuts[Math.floor(cuts.length / 2)];
  const opening = cuts.slice(0, Math.min(3, cuts.length));
  const closing = cuts.slice(Math.max(0, cuts.length - 2));
  const midWindow = cuts.slice(Math.floor(cuts.length * 0.3), Math.max(Math.floor(cuts.length * 0.3) + 1, Math.ceil(cuts.length * 0.75)));
  const peakCut = cuts.reduce((best, c) => (c.tensionLevel > best.tensionLevel ? c : best), first);

  const halfIdx = Math.max(1, Math.floor(cuts.length / 2));
  const firstHalfTension = cuts.slice(0, halfIdx).reduce((s, c) => s + c.tensionLevel, 0) / halfIdx;
  const secondHalfTension = cuts.slice(halfIdx).reduce((s, c) => s + c.tensionLevel, 0) / Math.max(1, cuts.length - halfIdx);
  const tensionRise = secondHalfTension - firstHalfTension;

  const speakerLines = new Map<string, string[]>();
  let longestBalloonLen = 0;
  let longestBalloonCut = first.cutNumber;
  let totalDialogueChars = 0;
  let totalNarrationChars = 0;
  let densestCutChars = 0;
  let densestCutNo = first.cutNumber;
  let subtextCutNo: number | null = null;
  let maxSameShotRun = 1;
  let run = 1;
  let monoCutNo = first.cutNumber;
  let maxTensionDelta = 0;
  let turnCutNo = mid.cutNumber;

  for (let i = 0; i < cuts.length; i += 1) {
    const c = cuts[i];
    if (i > 0) {
      if (c.shotType === cuts[i - 1].shotType) {
        run += 1;
        if (run > maxSameShotRun) { maxSameShotRun = run; monoCutNo = c.cutNumber; }
      } else {
        run = 1;
      }
      const delta = Math.abs(c.tensionLevel - cuts[i - 1].tensionLevel);
      if (delta > maxTensionDelta) { maxTensionDelta = delta; turnCutNo = c.cutNumber; }
    }
    let cutChars = (c.narrationKo ?? "").trim().length;
    totalNarrationChars += cutChars;
    for (const d of c.dialogues) {
      const sp = d.speaker.trim();
      const tx = d.textKo.trim();
      if (sp) speakerLines.set(sp, [...(speakerLines.get(sp) ?? []), tx]);
      totalDialogueChars += tx.length;
      cutChars += tx.length;
      if (tx.length > longestBalloonLen) { longestBalloonLen = tx.length; longestBalloonCut = c.cutNumber; }
      if (subtextCutNo === null && (hasTag(c, "subtext") || tx.includes("…") || tx.includes("..."))) subtextCutNo = c.cutNumber;
    }
    if (cutChars > densestCutChars) { densestCutChars = cutChars; densestCutNo = c.cutNumber; }
  }

  const distinctEndings = new Set<string>();
  for (const lines of speakerLines.values()) {
    const sample = lines.join(" ");
    if (/[요죠다까네지][.?!…]*$/u.test(sample)) distinctEndings.add(sample.slice(-2));
  }

  const openingGoal = opening.filter((c) => hasTag(c, "hook") || hasTag(c, "goal") || hasKeyword(cutText(c), ["찾아", "되찾", "반드시", "원해", "목표", "약속", "구해", "지켜"]));
  const stakes = cuts.filter((c) => hasTag(c, "stakes") || hasKeyword(cutText(c), ["잃", "마지막", "기한", "실패하면", "무너", "대가", "끝장", "사라"]));
  const activeChoices = cuts.filter((c) => hasTag(c, "active-choice") || hasKeyword(cutText(c), ["결심", "선택", "열었", "뛰어들", "맞서", "거부", "잡았", "향했"]));
  const obstacles = cuts.filter((c) => hasTag(c, "obstacle") || hasKeyword(cutText(c), ["가로막", "반대", "위협", "잠겨", "경비", "적", "막아서", "방해", "거절"]));
  const setbacks = cuts.filter((c) => hasTag(c, "setback") || hasKeyword(cutText(c), ["실패", "어긋", "함정", "끊어", "배신", "놓쳤", "깨졌", "무산"]));
  const innerConflicts = cuts.filter((c) => hasTag(c, "inner-conflict") || hasKeyword(cutText(c), ["망설", "흔들", "죄책", "두려", "고민", "주저", "갈등", "떨리"]));
  const protagCuts = cuts.filter((c) => cutText(c).includes(input.protagonistName.trim()) || c.dialogues.some((d) => d.speaker.trim() === input.protagonistName.trim()));
  const supporting = [...speakerLines.keys()].filter((name) => name !== input.protagonistName.trim());
  const reactions = cuts.filter((c) => hasTag(c, "reaction") || c.shotType === "closeup" || c.shotType === "extreme-closeup" || hasKeyword(c.visualActionKo, ["눈을 크", "표정이 굳", "고개를 돌", "숨을 삼", "미간", "놀란"]));
  const breathCuts = cuts.filter((c) => c.gutterWeight === "breath" || c.dialogues.length === 0);
  const thinVisual = cuts.find((c) => c.visualActionKo.trim().length < 10);
  const foreshadows = cuts.filter((c) => hasTag(c, "foreshadow") || c.shotType === "insert" || hasKeyword(cutText(c), ["단서", "흔적", "몰래", "숨긴", "열쇠", "문양", "암호", "비밀"]));
  const twists = cuts.filter((c) => hasTag(c, "twist") || hasKeyword(cutText(c), ["사실은", "그때", "정체", "뒤집", "거짓", "함정", "아니었", "반전"]));
  const endingHook = closing.some((c) => hasTag(c, "cliffhanger") || c.tensionLevel >= 7 || hasKeyword(cutText(c), ["누구", "설마", "그 순간", "문 너머", "멈췄", "발견", "시작"]));
  const closingQ = closing.find((c) => c.dialogues.some((d) => d.textKo.includes("?") || d.textKo.includes("…") || d.textKo.includes("...")));
  const narrationRatio = totalNarrationChars / Math.max(1, totalDialogueChars + totalNarrationChars);
  const uniqueShots = new Set(cuts.map((c) => c.shotType));

  const evaluated = [
    // 1. 목표·욕망
    evalItem("gd-opening-hook", "goal-desire", "초반 컷 목표 명시", openingGoal.length > 0 ? 92 : input.coreDesireKo.trim().length >= 8 ? 55 : 28, openingGoal.map((c) => c.cutNumber), openingGoal.length > 0 ? `초반 ${openingGoal[0].cutNumber}번 컷에서 목표가 드러납니다.` : "초반 3컷 내 즉각적 목표 단서가 부족합니다.", first.cutNumber, `${first.cutNumber}번 컷 초반에 주인공 목표가 선명하지 않습니다.`, `${first.cutNumber}번 컷 행동 묘사나 첫 대사에 목표("${input.coreDesireKo.trim() || "핵심 목표"}")를 구체 사물로 드러내세요.`, 15),
    evalItem("gd-personal-stakes", "goal-desire", "실패 대가 제시", stakes.length > 0 ? 88 : 38, stakes.map((c) => c.cutNumber), stakes.length > 0 ? `${stakes[0].cutNumber}번 컷에 실패 대가가 제시됩니다.` : "목표 실패 시 감수할 구체 대가가 드러나지 않습니다.", opening[opening.length - 1].cutNumber, "실패 시 잃을 대가가 약해 몰입 동기가 낮습니다.", `${opening[opening.length - 1].cutNumber}번 컷에 시한·손실 대상을 암시하는 소품이나 경고 대사를 추가하세요.`, 12),
    evalItem("gd-active-choice", "goal-desire", "주인공 능동 선택", activeChoices.length > 0 ? 90 : 42, activeChoices.map((c) => c.cutNumber), activeChoices.length > 0 ? `${activeChoices[0].cutNumber}번 컷에서 능동 결단이 확인됩니다.` : "주인공의 능동적 결단 컷이 부족합니다.", mid.cutNumber, `${mid.cutNumber}번 컷 전후로 주체적 선택이 약합니다.`, `${mid.cutNumber}번 컷에서 주인공이 위험을 감수하고 직접 결단하는 동작으로 수정하세요.`, 20),
    evalItem("gd-desire-escalation", "goal-desire", "후반부 욕망·긴장 상승", tensionRise >= 1.2 ? 90 : tensionRise >= 0.3 ? 68 : 36, [first.cutNumber, last.cutNumber], `전반 긴장도 ${firstHalfTension.toFixed(1)} → 후반 ${secondHalfTension.toFixed(1)}.`, last.cutNumber, "후반부 욕망 강도와 긴장 상승 폭이 낮습니다.", `${mid.cutNumber}~${last.cutNumber}번 컷 구간에서 선택지를 좁혀 긴장도를 2단계 이상 올리세요.`, 18),
    // 2. 갈등·장애
    evalItem("co-clear-antagonist", "conflict-obstacle", "명확한 장애물·대립", obstacles.length > 0 ? 89 : 34, obstacles.map((c) => c.cutNumber), obstacles.length > 0 ? `${obstacles[0].cutNumber}번 컷에 장애 요소가 배치됩니다.` : "진행을 가로막는 구체 장애물이 식별되지 않습니다.", midWindow[0].cutNumber, "주인공을 저지하는 외적 저항이 약합니다.", `${midWindow[0].cutNumber}번 컷에 반대 목적의 인물이나 물리 장벽을 전면에 배치하세요.`, 15),
    evalItem("co-escalating-pressure", "conflict-obstacle", "갈등 압박 피크 확보", peakCut.tensionLevel >= 7 ? 90 : peakCut.tensionLevel >= 5 ? 62 : 32, [peakCut.cutNumber], `최고 긴장 컷은 ${peakCut.cutNumber}번 컷(${peakCut.tensionLevel}/10).`, peakCut.cutNumber, `최고 긴장도가 ${peakCut.tensionLevel}/10으로 절정 압박감이 부족합니다.`, `${peakCut.cutNumber}번 컷에 시한·추격·대치 연출을 더해 긴장도 7 이상 피크를 만드세요.`, 15),
    evalItem("co-setback-beat", "conflict-obstacle", "좌절·반작용 비트", setbacks.length > 0 ? 86 : 44, setbacks.map((c) => c.cutNumber), setbacks.length > 0 ? `${setbacks[0].cutNumber}번 컷에 위기 비트가 존재합니다.` : "계획 차질·반작용 위기 비트가 비어 있습니다.", mid.cutNumber, `${mid.cutNumber}번 컷 구간에 예상치 못한 차질이 없어 전개가 평탄합니다.`, `${mid.cutNumber}번 컷에 1차 시도 실패나 새 비용이 발생하는 반작용 비트를 삽입하세요.`, 16),
    evalItem("co-emotional-friction", "conflict-obstacle", "내적·외적 갈등 교차", innerConflicts.length > 0 ? 85 : 52, innerConflicts.map((c) => c.cutNumber), innerConflicts.length > 0 ? `${innerConflicts[0].cutNumber}번 컷에서 심리 동요가 포착됩니다.` : "인물 내면의 심리적 갈등 묘사가 약합니다.", mid.cutNumber, "외적 행동 대비 내적 동요 표정 컷이 부족합니다.", `${mid.cutNumber}번 컷 직전 손떨림·시선 흔들림 클로즈업을 1컷 보강하세요.`, 10),
    // 3. 캐릭터 일관성
    evalItem("cc-voice-distinction", "character-consistency", "인물별 말투 변별력", speakerLines.size >= 2 && distinctEndings.size >= 2 ? 88 : speakerLines.size >= 2 ? 64 : 48, cuts.filter((c) => c.dialogues.length > 0).slice(0, 3).map((c) => c.cutNumber), `발화 인물 ${speakerLines.size}명, 종결어미 패턴 ${distinctEndings.size}종.`, (cuts.find((c) => c.dialogues.length > 0) ?? first).cutNumber, "인물 간 말투 변별력이 약해 화자가 섞여 읽힐 수 있습니다.", "화자별 문장 길이와 어미(존대·반말·단답형) 규칙을 분리해 대사를 다듬으세요.", 12),
    evalItem("cc-motivation-alignment", "character-consistency", "주인공 중심축 일관성", protagCuts.length / cuts.length >= 0.4 ? 90 : protagCuts.length / cuts.length >= 0.25 ? 65 : 35, protagCuts.slice(0, 4).map((c) => c.cutNumber), `주인공(${input.protagonistName}) 직접 등장 비중 ${Math.round((protagCuts.length / cuts.length) * 100)}%.`, mid.cutNumber, "주인공 시점·행동 비중이 낮아 회차 중심축이 흐려집니다.", `${mid.cutNumber}번 컷 전후의 설명 장면을 주인공의 직접 관찰과 반응 컷으로 재배치하세요.`, 14),
    evalItem("cc-supporting-agency", "character-consistency", "조연 독립 동기", supporting.length >= 1 ? 84 : 46, cuts.filter((c) => c.dialogues.some((d) => d.speaker.trim() !== input.protagonistName.trim())).slice(0, 3).map((c) => c.cutNumber), supporting.length >= 1 ? `주인공 외 발화 인물 ${supporting.length}명 상호작용.` : "단독 독백 비중이 높아 타 인물 충돌이 부족합니다.", mid.cutNumber, "조연의 능동적 입장이나 대사가 부족합니다.", `${mid.cutNumber}번 컷에 조연이 자기 목적을 드러내며 개입하는 짧은 대사를 추가하세요.`, 12),
    evalItem("cc-reaction-continuity", "character-consistency", "감정 리액션 연속성", reactions.length >= 2 ? 90 : reactions.length === 1 ? 66 : 38, reactions.slice(0, 3).map((c) => c.cutNumber), `감정 리액션·클로즈업 컷 ${reactions.length}개 확인.`, peakCut.cutNumber, "핵심 사건 직후 인물 리액션 컷이 부족합니다.", `${peakCut.cutNumber}번 컷 직후 무대사 표정 클로즈업 리액션 컷을 배치하세요.`, 10),
    // 4. 컷 리듬·페이싱
    evalItem("rp-shot-variety", "cut-rhythm-pacing", "화각 변화 리듬", uniqueShots.size >= 3 && maxSameShotRun <= 2 ? 92 : maxSameShotRun >= 3 ? 44 : 68, [monoCutNo], `사용 화각 ${uniqueShots.size}종, 동일 화각 최대 연속 ${maxSameShotRun}컷.`, monoCutNo, `${monoCutNo}번 컷 구간에서 동일 화각이 ${maxSameShotRun}컷 연속 반복됩니다.`, `${monoCutNo}번 컷을 클로즈업 또는 인서트 컷으로 전환해 시각적 완급을 주세요.`, 12),
    evalItem("rp-scroll-breathing", "cut-rhythm-pacing", "스크롤 여백·호흡 컷", breathCuts.length >= 1 ? 86 : 45, breathCuts.slice(0, 3).map((c) => c.cutNumber), `무대사·여백 호흡 컷 ${breathCuts.length}개 배치됨.`, mid.cutNumber, "모든 컷에 대사가 빽빽해 스크롤 피로도가 높습니다.", `${mid.cutNumber}번 컷 뒤에 여백을 넓히거나 무대사 풍경·소품 호흡 컷을 넣으세요.`, 8),
    evalItem("rp-action-clarity", "cut-rhythm-pacing", "시각 동선·행동 명확성", thinVisual ? 46 : 90, [thinVisual?.cutNumber ?? first.cutNumber], thinVisual ? `${thinVisual.cutNumber}번 컷 시각 행동 묘사가 지나치게 짧습니다.` : "모든 컷의 시각 행동 묘사가 구체적입니다.", thinVisual?.cutNumber ?? first.cutNumber, `${(thinVisual ?? first).cutNumber}번 컷 지문이 추상적이어서 콘티 연출이 모호합니다.`, `${(thinVisual ?? first).cutNumber}번 컷에 손동작·시선 방향·배경 요소를 구체 문장으로 보강하세요.`, 10),
    evalItem("rp-mid-episode-turn", "cut-rhythm-pacing", "중반 텐션 전환점", maxTensionDelta >= 2 ? 88 : 48, [turnCutNo], `인접 컷 간 최대 긴장 낙차 ${maxTensionDelta}단계(${turnCutNo}번 컷).`, mid.cutNumber, "긴장 강약 변화가 작아 중반부 몰입이 떨어질 수 있습니다.", `${mid.cutNumber}번 컷에서 장면 전환이나 돌발 정보를 투입해 긴장 낙차를 2단계 이상 만드세요.`, 14),
    // 5. 반전·클리프행어
    evalItem("tc-foreshadow-seed", "twist-cliffhanger", "복선·단서 컷 배치", foreshadows.length > 0 ? 88 : 40, foreshadows.slice(0, 3).map((c) => c.cutNumber), foreshadows.length > 0 ? `${foreshadows[0].cutNumber}번 컷에 복선 단서가 배치됩니다.` : "시각 복선 컷이 보이지 않습니다.", opening[opening.length - 1].cutNumber, "후반 반전을 뒷받침할 사전 복선 인서트 컷이 없습니다.", `${opening[opening.length - 1].cutNumber}번 컷에 소품·문양 인서트를 심어 후반 반전의 정당성을 확보하세요.`, 12),
    evalItem("tc-expectation-subversion", "twist-cliffhanger", "예상 전복·정보 전환", twists.length > 0 ? 89 : 46, twists.map((c) => c.cutNumber), twists.length > 0 ? `${twists[0].cutNumber}번 컷에서 기대를 비트는 전환이 발생합니다.` : "예상을 벗어나는 반전·정보 전환이 약합니다.", closing[0].cutNumber, "후반부 전개가 예측 범위 안에 머물러 임팩트가 약합니다.", `${closing[0].cutNumber}번 컷에서 인물의 숨겨진 의도나 상반된 단서를 공개하세요.`, 18),
    evalItem("tc-final-cut-hook", "twist-cliffhanger", "엔딩 클리프행어 훅", endingHook ? 93 : 30, [last.cutNumber], endingHook ? `마지막 ${last.cutNumber}번 컷에 다음 화 유입 훅이 형성됩니다.` : `마지막 ${last.cutNumber}번 컷이 닫힌 설명으로 끝납니다.`, last.cutNumber, `${last.cutNumber}번 컷 엔딩 긴장도와 호기심 유인이 낮습니다.`, `${last.cutNumber}번 컷을 새 인물 실루엣·충격 대사 1줄·미해결 사건 정지 프레임으로 마감하세요.`, 15),
    evalItem("tc-unanswered-question", "twist-cliffhanger", "미해결 의문 유지", closingQ || endingHook ? 86 : 44, [last.cutNumber], closingQ ? `${closingQ.cutNumber}번 컷에 열린 질문·여운 대사가 남습니다.` : "회차 말미 열린 질문이 약합니다.", last.cutNumber, "모든 의문이 닫혀 다음 화 기대감이 줄어듭니다.", `${last.cutNumber}번 컷에 미해결 단서를 가리키는 짧은 의문문 대사를 추가하세요.`, 10),
    // 6. 대사 경제성
    evalItem("de-balloon-brevity", "dialogue-economy", "말풍선 길이 압축", longestBalloonLen <= 40 ? 94 : longestBalloonLen <= 55 ? 64 : 34, [longestBalloonCut], `최장 말풍선은 ${longestBalloonCut}번 컷의 ${longestBalloonLen}자(권장 40자 이하).`, longestBalloonCut, `${longestBalloonCut}번 컷 단일 말풍선이 ${longestBalloonLen}자로 모바일 기준을 초과했습니다.`, `${longestBalloonCut}번 컷 과밀 말풍선을 35자 이하 2개 말풍선으로 분할하세요.`, 10),
    evalItem("de-show-not-tell", "dialogue-economy", "시각 연출 우선(설명 억제)", narrationRatio <= 0.3 ? 90 : narrationRatio <= 0.5 ? 62 : 35, cuts.filter((c) => (c.narrationKo ?? "").trim().length > 0).map((c) => c.cutNumber), `나레이션 비중 ${Math.round(narrationRatio * 100)}%(권장 30% 이하).`, cuts.find((c) => (c.narrationKo ?? "").trim().length > 25)?.cutNumber ?? first.cutNumber, "나레이션 설명 비중이 높아 시각 연출 힘이 약해집니다.", "상황 설명 나레이션을 인물 표정·소품·배경 변화 컷으로 치환하세요.", 15),
    evalItem("de-subtext-density", "dialogue-economy", "행간·여운 대사 활용", subtextCutNo !== null ? 86 : 58, [subtextCutNo ?? mid.cutNumber], subtextCutNo !== null ? `${subtextCutNo}번 컷에서 생략·행간 대사가 확인됩니다.` : "직설 설명 대사 위주로 구성되어 있습니다.", mid.cutNumber, "속마음을 직접 설명하는 대사가 많아 여운이 얕습니다.", `${mid.cutNumber}번 컷 대사에서 감정 단어를 덜어내고 짧은 생략 표현으로 여백을 남기세요.`, 10),
    evalItem("de-cut-word-ceiling", "dialogue-economy", "컷당 모바일 글자 상한", densestCutChars <= 75 ? 92 : densestCutChars <= 105 ? 62 : 32, [densestCutNo], `최고 밀도 컷은 ${densestCutNo}번 컷(${densestCutChars}자, 권장 75자 이하).`, densestCutNo, `${densestCutNo}번 컷 텍스트 총량(${densestCutChars}자)이 과밀합니다.`, `${densestCutNo}번 컷을 2개 컷으로 분할해 대사 밀도를 75자 이하로 분산하세요.`, 12),
  ];

  const items = Object.freeze(evaluated.map((e) => e.item));
  const prescriptions = Object.freeze(
    evaluated
      .map((e) => e.rx)
      .filter((rx): rx is CutPrescription => rx !== null)
      .sort((a, b) => (a.severity !== b.severity ? (a.severity === "critical" ? -1 : 1) : a.targetCutNumber - b.targetCutNumber)),
  );
  const axisSummaries: readonly StoryAxisSummary[] = Object.freeze(
    STORY_AXIS_ORDER.map((axisId) => {
      const axisItems = items.filter((item) => item.axisId === axisId);
      return Object.freeze({
        axisId,
        axisLabelKo: STORY_AXIS_LABELS_KO[axisId],
        averageScore: axisItems.length > 0 ? Math.round(axisItems.reduce((s, item) => s + item.score, 0) / axisItems.length) : 0,
        passCount: axisItems.filter((item) => item.status === "pass").length,
        warningCount: axisItems.filter((item) => item.status === "warning").length,
        criticalCount: axisItems.filter((item) => item.status === "critical").length,
      });
    }),
  );

  return Object.freeze({
    episodeTitle: input.episodeTitle.trim(),
    episodeNumber: input.episodeNumber,
    cutCount: cuts.length,
    overallScore: Math.round(items.reduce((s, item) => s + item.score, 0) / items.length),
    axisSummaries,
    items,
    prescriptions,
  });
}

const KNOWN_PROP_NOUNS = Object.freeze([
  "열쇠", "검", "편지", "손전등", "휴대폰", "우산", "회중시계", "시계", "지도", "목걸이",
  "반지", "일기장", "노트북", "가방", "서류", "카메라", "사진", "안경", "찻잔", "봉투", "지갑", "칼", "책",
]);
const SCENE_HEADING_RE = /^(?:S#\s*(\d+)|씬\s*(\d+)|#\s*(\d+)|\[장면\s*(\d+)\])\.?\s*(.+)$/iu;
const DIALOGUE_LINE_RE = /^([가-힣A-Za-z0-9_]{1,16})(?:\s*\([^)]{1,20}\))?\s*:\s*(.+)$/u;
const EXPLICIT_PROP_RE = /\[소품\s*:\s*([^\]]+)\]/gu;
const TIME_OF_DAY_RE = /\((낮|밤|새벽|황혼|저녁|비|눈|오후|아침)\)/u;

export const MAX_SCRIPT_TEXT_LENGTH = 500_000;
export const MAX_SCRIPT_LINE_COUNT = 10_000;

/** 대본 텍스트에서 등장인물·배경·소품·체크리스트·일정 추정치를 결정론적으로 추출한다. */
export function extractScriptAssetBreakdown(
  scriptText: string,
  options?: { readonly cutsPerScene?: number; readonly hoursPerWorkday?: number },
): ScriptAssetBreakdownReport {
  if (typeof scriptText !== "string" || scriptText.trim().length === 0) {
    throw new Error("브레이크다운을 추출할 대본 텍스트가 비어 있습니다.");
  }
  if (scriptText.length > MAX_SCRIPT_TEXT_LENGTH) {
    throw new RangeError(`대본 길이가 최대 허용치(${MAX_SCRIPT_TEXT_LENGTH}자)를 초과했습니다.`);
  }
  const cutsPerScene = options?.cutsPerScene ?? 14;
  const hoursPerWorkday = options?.hoursPerWorkday ?? 8;
  if (!Number.isSafeInteger(cutsPerScene) || cutsPerScene < 1 || cutsPerScene > 120 || typeof hoursPerWorkday !== "number" || !Number.isFinite(hoursPerWorkday) || hoursPerWorkday < 1 || hoursPerWorkday > 16) {
    throw new Error("씬당 컷 수 또는 일일 작업 시간 설정이 유효하지 않습니다.");
  }

  const rawLines = scriptText.split(/\r?\n/u);
  if (rawLines.length > MAX_SCRIPT_LINE_COUNT) {
    throw new RangeError(`대본 줄 수가 최대 허용치(${MAX_SCRIPT_LINE_COUNT}줄)를 초과했습니다.`);
  }
  const lines = rawLines.map((l) => l.trim()).filter((l) => l.length > 0);
  let currentScene = 0;
  const chars = new Map<string, { lineCount: number; scenes: Set<number> }>();
  const bgs = new Map<string, { locationName: string; timeOfDay: string; scenes: Set<number> }>();
  const propMap = new Map<string, { mentionCount: number; scenes: Set<number> }>();

  const addProp = (name: string, sceneNo: number): void => {
    const clean = name.trim();
    if (!clean) return;
    const entry = propMap.get(clean) ?? { mentionCount: 0, scenes: new Set<number>() };
    entry.mentionCount += 1;
    entry.scenes.add(sceneNo);
    propMap.set(clean, entry);
  };

  for (const line of lines) {
    const heading = SCENE_HEADING_RE.exec(line);
    if (heading) {
      const parsed = Number(heading[1] ?? heading[2] ?? heading[3] ?? heading[4]);
      currentScene = Number.isSafeInteger(parsed) && parsed > 0 ? parsed : currentScene + 1;
      const rawLoc = heading[5].trim();
      const timeMatch = TIME_OF_DAY_RE.exec(rawLoc);
      const timeOfDay = timeMatch ? timeMatch[1] : "미지정";
      const locationName = rawLoc.replace(TIME_OF_DAY_RE, "").replace(/\s*-\s*$/u, "").trim() || `장면 ${currentScene} 배경`;
      const key = `${locationName}|${timeOfDay}`;
      const existing = bgs.get(key) ?? { locationName, timeOfDay, scenes: new Set<number>() };
      existing.scenes.add(currentScene);
      bgs.set(key, existing);
      continue;
    }
    if (currentScene === 0) currentScene = 1;

    EXPLICIT_PROP_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = EXPLICIT_PROP_RE.exec(line)) !== null) {
      for (const part of m[1].split(/[,/·]/u)) addProp(part, currentScene);
    }

    const dialogueCandidate = line.replace(EXPLICIT_PROP_RE, "").trim();
    const dlg = DIALOGUE_LINE_RE.exec(dialogueCandidate);
    if (dlg) {
      const speaker = dlg[1].trim();
      if (speaker !== "소품" && speaker !== "지문" && speaker !== "효과음") {
        const entry = chars.get(speaker) ?? { lineCount: 0, scenes: new Set<number>() };
        entry.lineCount += 1;
        entry.scenes.add(currentScene);
        chars.set(speaker, entry);
      }
    }
    for (const noun of KNOWN_PROP_NOUNS) {
      if (line.includes(noun)) addProp(noun, currentScene);
    }
  }

  const sceneCount = Math.max(1, currentScene);
  const characters: readonly ExtractedCharacterAsset[] = Object.freeze(
    [...chars.entries()]
      .map(([name, info]) => Object.freeze({
        name,
        lineCount: info.lineCount,
        sceneNumbers: Object.freeze([...info.scenes].sort((a, b) => a - b)),
        prominence: (info.lineCount >= 4 ? "lead" : info.lineCount >= 2 ? "supporting" : "minor") as ExtractedCharacterAsset["prominence"],
      }))
      .sort((a, b) => b.lineCount - a.lineCount || a.name.localeCompare(b.name, "ko")),
  );
  const backgrounds: readonly ExtractedBackgroundAsset[] = Object.freeze(
    [...bgs.values()]
      .map((info) => {
        const sceneNumbers = [...info.scenes].sort((a, b) => a - b);
        return Object.freeze({ locationName: info.locationName, timeOfDay: info.timeOfDay, sceneNumbers: Object.freeze(sceneNumbers), reuseCount: sceneNumbers.length });
      })
      .sort((a, b) => a.sceneNumbers[0] - b.sceneNumbers[0]),
  );
  const props: readonly ExtractedPropAsset[] = Object.freeze(
    [...propMap.entries()]
      .map(([propName, info]) => Object.freeze({ propName, sceneNumbers: Object.freeze([...info.scenes].sort((a, b) => a - b)), mentionCount: info.mentionCount }))
      .sort((a, b) => b.mentionCount - a.mentionCount || a.propName.localeCompare(b.propName, "ko")),
  );

  const estimatedCutCount = sceneCount * cutsPerScene;
  const checklist: ProductionChecklistEntry[] = [
    ...characters.map((c) => Object.freeze({ checklistId: `chk-char-${c.name}`, category: "character" as const, titleKo: `등장인물 표정·의상 시트 확정: ${c.name} (${c.lineCount}대사)`, sceneNumbers: c.sceneNumbers, estimatedHours: c.prominence === "lead" ? 3 : 1.5 })),
    ...backgrounds.map((b) => Object.freeze({ checklistId: `chk-bg-${b.locationName}-${b.timeOfDay}`, category: "background" as const, titleKo: `배경 3D/2D 라이팅 세팅: ${b.locationName} (${b.timeOfDay})`, sceneNumbers: b.sceneNumbers, estimatedHours: b.reuseCount >= 2 ? 4 : 3 })),
    ...props.map((p) => Object.freeze({ checklistId: `chk-prop-${p.propName}`, category: "prop" as const, titleKo: `핵심 소품 에셋 준비: ${p.propName}`, sceneNumbers: p.sceneNumbers, estimatedHours: 1 })),
    Object.freeze({ checklistId: "chk-layout-master", category: "layout" as const, titleKo: `전체 ${sceneCount}개 씬(예상 ${estimatedCutCount}컷) 콘티·선화·채색 마감`, sceneNumbers: Object.freeze(Array.from({ length: sceneCount }, (_, idx) => idx + 1)), estimatedHours: Math.round(estimatedCutCount * 0.45 * 10) / 10 }),
  ];
  const estimatedWorkHours = Math.round(checklist.reduce((sum, item) => sum + item.estimatedHours, 0) * 10) / 10;
  const recommendedScheduleDays = Math.max(1, Math.ceil(estimatedWorkHours / hoursPerWorkday));
  const bottleneckSummaryKo =
    backgrounds.length >= 3
      ? `신규 배경 세팅 ${backgrounds.length}종이 주요 병목입니다. 3D 배경 앵커를 먼저 확정하면 마감 위험을 줄일 수 있습니다.`
      : props.length >= 4
        ? `핵심 소품 ${props.length}종의 컷 간 작화 일관성 유지가 핵심 일정 변수입니다.`
        : `등장인물 ${characters.length}명·배경 ${backgrounds.length}종 구성으로 ${recommendedScheduleDays}영업일 일정 내 안정 제작이 가능합니다.`;

  return Object.freeze({ sceneCount, characters, backgrounds, props, checklist: Object.freeze(checklist), estimatedCutCount, estimatedWorkHours, recommendedScheduleDays, bottleneckSummaryKo });
}
