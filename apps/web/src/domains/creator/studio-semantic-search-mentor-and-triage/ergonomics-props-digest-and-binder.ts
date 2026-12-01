/**
 * Track-12: 비의료 창작자 작업 리듬 가드(Ergonomics Guard), 씬→소품 자동 수확기(OKLab ΔE),
 * 창작자 보호 댓글 요약(적대 원문 0% 노출·고정 안전 템플릿 전용), 및 웹소설 라이브 바인더 재노출.
 */

import { deterministicFnv1aHex } from "./whisper-coach-and-macro-evolution";
import {
  getResolvedDisplayChord,
  type MuscleMemoryKeymapExport,
  type OklchColor,
} from "./muscle-memory-triage-and-reader-check";

export {
  MAX_NOVEL_BLOCKS,
  MAX_NOVEL_INPUT_CHARS,
  parseAndBindNovelToToon,
  safeTruncateCodeUnits,
  type BalloonDraftStyle,
  type NovelBlockKind,
  type NovelCutBinding,
  type NovelCutShiftItem,
  type NovelSyncDriftItem,
  type NovelSyncDriftStatus,
  type NovelToToonBindResult,
} from "./novel-live-binder";

export type ErgonomicsWorkloadLevel = "insufficient-data" | "comfortable" | "moderate" | "high";
export type CommentDigestCategory = "constructive" | "encouragement" | "filtered-hostile" | "unclassified";

export interface ErgonomicsCanvasTelemetry {
  readonly sessionDurationMin: number;
  readonly strokesPerMin: number;
  readonly pinchZoomCountLast10Min: number;
  readonly undoBurstCountLast10Min: number;
  readonly continuousDrawingMinWithoutBreak: number;
}

export interface ErgonomicsSuggestion {
  readonly suggestionId: string;
  readonly titleKo: string;
  readonly detailKo: string;
  readonly shortcutTipKo: string | null;
}

export interface CreatorErgonomicsGuardReport {
  readonly isBiometricOrMedical: false;
  readonly dataComplete: boolean;
  readonly disclaimerKo: string;
  readonly workloadLevel: ErgonomicsWorkloadLevel;
  readonly loadScore: number;
  readonly breakRecommended: boolean;
  readonly zoomPresetShortcutRecommended: boolean;
  readonly suggestions: readonly ErgonomicsSuggestion[];
}

export interface SceneObjectDescriptor {
  readonly objectId: string;
  readonly nameKo: string;
  readonly category: "prop" | "accessory" | "furniture" | "vehicle" | "symbol";
  readonly layerId: string;
  readonly colorAnchor: OklchColor;
}

export interface SceneCutPropInput {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly objects: readonly SceneObjectDescriptor[];
}

export interface HarvestedPropEntry {
  readonly propId: string;
  readonly displayNameKo: string;
  readonly category: SceneObjectDescriptor["category"];
  readonly appearanceCount: number;
  readonly cutIds: readonly string[];
  readonly cutNumbers: readonly number[];
  readonly anchorColorOklch: string;
  readonly maxLightnessDrift: number;
  readonly maxColorDeltaE: number;
  readonly colorDriftWarningKo: string | null;
}

export interface ScenePropHarvestReport {
  readonly scannedCutCount: number;
  readonly recurringProps: readonly HarvestedPropEntry[];
  readonly skippedSingleAppearanceCount: number;
}

export interface ReaderCommentInput {
  readonly commentId: string;
  readonly cutNumber?: number;
  readonly body: string;
  readonly likes?: number;
}

export interface ConstructiveInsightItem {
  readonly commentId: string;
  readonly cutNumber: number | null;
  readonly topicKo: string;
  readonly safeSummaryKo: string;
}

export interface WarmEncouragementItem {
  readonly commentId: string;
  readonly cutNumber: number | null;
  readonly excerptKo: string;
}

export interface CreatorSafeCommentDigest {
  readonly totalCommentsScanned: number;
  readonly constructiveInsights: readonly ConstructiveInsightItem[];
  readonly warmEncouragements: readonly WarmEncouragementItem[];
  readonly filteredHostileCount: number;
  readonly unclassifiedCount: number;
  readonly filteredNoiseNoticeKo: string;
  readonly actionableTakeawaysKo: readonly string[];
  readonly rawAbusiveTextExposed: false;
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function wrapHueDegrees(h: number): number {
  if (!Number.isFinite(h)) return 0;
  return ((h % 360) + 360) % 360;
}

function formatOklch(color: OklchColor): string {
  const l = clampFinite(color.l, 0, 1, 0.5).toFixed(3);
  const c = clampFinite(color.c, 0, 0.4, 0.08).toFixed(3);
  const h = Math.round(wrapHueDegrees(color.h)) % 360;
  return `oklch(${l} ${c} ${h})`;
}

function oklchToOklab(color: OklchColor): readonly [number, number, number] {
  const l = clampFinite(color.l, 0, 1, 0.5);
  const c = clampFinite(color.c, 0, 0.4, 0);
  const hRad = (wrapHueDegrees(color.h) * Math.PI) / 180;
  return [l, c * Math.cos(hRad), c * Math.sin(hRad)];
}

function oklabDeltaE(a: OklchColor, b: OklchColor): number {
  const [l1, a1, b1] = oklchToOklab(a);
  const [l2, a2, b2] = oklchToOklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function isValidTelemetryNumber(v: number): boolean {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/**
 * 비생체·비의료 작업 리듬 가드(P2-18 & P2-16).
 * 비유한/음수 입력 시 "데이터 부족" 중립 상태를 반환하고, 단축키 팁은 활성 키맵에서 파생한다.
 */
export function evaluateCreatorErgonomicsGuard(
  telemetry: ErgonomicsCanvasTelemetry,
  keymap?: MuscleMemoryKeymapExport,
): CreatorErgonomicsGuardReport {
  const valid =
    isValidTelemetryNumber(telemetry.sessionDurationMin) &&
    isValidTelemetryNumber(telemetry.strokesPerMin) &&
    isValidTelemetryNumber(telemetry.pinchZoomCountLast10Min) &&
    isValidTelemetryNumber(telemetry.undoBurstCountLast10Min) &&
    isValidTelemetryNumber(telemetry.continuousDrawingMinWithoutBreak);

  if (!valid) {
    return {
      isBiometricOrMedical: false,
      dataComplete: false,
      disclaimerKo: "이 안내는 캔버스 작업 리듬 참고용이며 의료·진단 목적이 아닙니다.",
      workloadLevel: "insufficient-data",
      loadScore: 0,
      breakRecommended: false,
      zoomPresetShortcutRecommended: false,
      suggestions: [
        {
          suggestionId: "insufficient-telemetry",
          titleKo: "작업 리듬 데이터 부족",
          detailKo: "유효한 캔버스 작업 기록이 충분하지 않아 참고 리듬을 계산하지 않았습니다.",
          shortcutTipKo: null,
        },
      ],
    };
  }

  const sessionMin = clampFinite(telemetry.sessionDurationMin, 0, 1440, 0);
  const strokesPerMin = clampFinite(telemetry.strokesPerMin, 0, 300, 0);
  const pinchZoom10m = clampFinite(telemetry.pinchZoomCountLast10Min, 0, 500, 0);
  const undoBurst10m = clampFinite(telemetry.undoBurstCountLast10Min, 0, 300, 0);
  const continuousMin = clampFinite(telemetry.continuousDrawingMinWithoutBreak, 0, 1440, 0);

  const durationScore = Math.min(35, (continuousMin / 60) * 28 + (sessionMin / 180) * 7);
  const cadenceScore = Math.min(25, (strokesPerMin / 70) * 25);
  const zoomScore = Math.min(22, (pinchZoom10m / 35) * 22);
  const undoScore = Math.min(18, (undoBurst10m / 25) * 18);
  const loadScore = Math.round(clampFinite(durationScore + cadenceScore + zoomScore + undoScore, 0, 100, 0));

  const workloadLevel: ErgonomicsWorkloadLevel = loadScore >= 68 ? "high" : loadScore >= 40 ? "moderate" : "comfortable";
  const breakRecommended = continuousMin >= 45 || loadScore >= 65;
  const zoomPresetShortcutRecommended = pinchZoom10m >= 18;
  const suggestions: ErgonomicsSuggestion[] = [];

  const zoom100Key = (keymap && getResolvedDisplayChord(keymap, "studio.view.zoom-100")) ?? "Cmd+1";
  const zoomFitKey = (keymap && getResolvedDisplayChord(keymap, "studio.view.zoom-fit")) ?? "Cmd+0";
  const zoom200Key = (keymap && getResolvedDisplayChord(keymap, "studio.view.zoom-200")) ?? "Cmd+2";
  const flipKey = (keymap && getResolvedDisplayChord(keymap, "studio.view.flip-horizontal")) ?? "H";
  const stabilizerKey = (keymap && getResolvedDisplayChord(keymap, "studio.brush.stabilizer")) ?? "Shift+S";

  if (breakRecommended) {
    suggestions.push({
      suggestionId: "water-and-stretch-break",
      titleKo: "잠깐 물 한 잔 마시고 가볍게 기지개 켜기",
      detailKo: `휴식 없이 ${Math.round(continuousMin)}분째 이어서 그리고 있어요. 2~3분만 시선을 멀리 두면 선 감각이 더 또렷해집니다.`,
      shortcutTipKo: null,
    });
  }
  if (zoomPresetShortcutRecommended) {
    suggestions.push({
      suggestionId: "zoom-preset-shortcuts",
      titleKo: "반복 핀치 줌 대신 맞춤 배율 단축키 쓰기",
      detailKo: `최근 10분간 확대·축소를 ${Math.round(pinchZoom10m)}회 반복했어요. 고정 배율로 오가면 반복 동작을 크게 줄일 수 있어요.`,
      shortcutTipKo: `100% 보기(${zoom100Key}) · 화면 맞춤(${zoomFitKey}) · 200% 펜선(${zoom200Key})`,
    });
  }
  if (undoBurst10m >= 14) {
    suggestions.push({
      suggestionId: "undo-burst-reset",
      titleKo: "잠시 좌우 반전으로 전체 균형 먼저 보기",
      detailKo: `되돌리기가 ${Math.round(undoBurst10m)}회 이어졌어요. 부분 선을 반복 수정하기보다 한 발 물러서 보면 해결이 빨라집니다.`,
      shortcutTipKo: `좌우 반전 확인(${flipKey}) · 손떨림 보정(${stabilizerKey})`,
    });
  }
  if (suggestions.length === 0) {
    suggestions.push({
      suggestionId: "steady-rhythm",
      titleKo: "작업 리듬이 안정적이에요",
      detailKo: "무리 없는 속도로 진행 중입니다. 다음 컷으로 넘어가기 전에 물 한 모금만 챙겨 보세요.",
      shortcutTipKo: null,
    });
  }

  return {
    isBiometricOrMedical: false,
    dataComplete: true,
    disclaimerKo: "이 안내는 캔버스 작업 리듬 참고용이며 의료·진단 목적이 아닙니다.",
    workloadLevel,
    loadScore,
    breakRecommended,
    zoomPresetShortcutRecommended,
    suggestions,
  };
}

/**
 * 2컷 이상 반복 등장하는 소품을 탐지해 재사용 소품 라이브러리와 OKLCH 기준색을 등록한다.
 * P2-19: NFC 정규화, 최저 cutNumber 기준 앵커 선택, 색상각 모듈로 래핑, 전체 OKLab ΔE 편차 경고.
 */
export function harvestRecurringSceneProps(
  cuts: readonly SceneCutPropInput[],
  minAppearances: number = 2,
): ScenePropHarvestReport {
  const threshold = Math.floor(clampFinite(minAppearances, 2, 20, 2));
  const grouped = new Map<
    string,
    {
      displayNameKo: string;
      category: SceneObjectDescriptor["category"];
      occurrences: { cutId: string; cutNumber: number; colorAnchor: OklchColor }[];
      cutMap: Map<string, number>;
    }
  >();

  for (let idx = 0; idx < cuts.length; idx += 1) {
    const cut = cuts[idx];
    const safeCutNumber = Number.isFinite(cut.cutNumber) ? Math.max(1, Math.floor(cut.cutNumber)) : idx + 1;
    for (const obj of cut.objects) {
      const nfcName = typeof obj.nameKo === "string" ? obj.nameKo.normalize("NFC").trim() : "";
      const normalized = nfcName.toLowerCase().replace(/\s+/gu, " ");
      if (normalized.length === 0) continue;
      const key = `${obj.category}::${normalized}`;
      const existing = grouped.get(key);
      if (existing === undefined) {
        grouped.set(key, {
          displayNameKo: nfcName,
          category: obj.category,
          occurrences: [{ cutId: cut.cutId, cutNumber: safeCutNumber, colorAnchor: obj.colorAnchor }],
          cutMap: new Map([[cut.cutId, safeCutNumber]]),
        });
      } else {
        existing.occurrences.push({ cutId: cut.cutId, cutNumber: safeCutNumber, colorAnchor: obj.colorAnchor });
        const prevNum = existing.cutMap.get(cut.cutId);
        if (prevNum === undefined || safeCutNumber < prevNum) {
          existing.cutMap.set(cut.cutId, safeCutNumber);
        }
      }
    }
  }

  const recurringProps: HarvestedPropEntry[] = [];
  let skippedSingleAppearanceCount = 0;

  for (const [key, group] of grouped.entries()) {
    if (group.cutMap.size < threshold) {
      skippedSingleAppearanceCount += 1;
      continue;
    }
    const entries = [...group.cutMap.entries()].sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0].localeCompare(b[0])));
    const sortedOccurrences = [...group.occurrences].sort((a, b) =>
      a.cutNumber !== b.cutNumber ? a.cutNumber - b.cutNumber : a.cutId.localeCompare(b.cutId),
    );
    const anchorColor = sortedOccurrences[0]?.colorAnchor ?? { l: 0.5, c: 0.08, h: 60 };
    const baseL = clampFinite(anchorColor.l, 0, 1, 0.5);

    let maxLightnessDrift = 0;
    let maxColorDeltaE = 0;
    for (const occ of sortedOccurrences) {
      const lDrift = Math.abs(clampFinite(occ.colorAnchor.l, 0, 1, 0.5) - baseL);
      if (lDrift > maxLightnessDrift) maxLightnessDrift = lDrift;
      const deltaE = oklabDeltaE(anchorColor, occ.colorAnchor);
      if (deltaE > maxColorDeltaE) maxColorDeltaE = deltaE;
    }
    const roundedL = Math.round(maxLightnessDrift * 1000) / 1000;
    const roundedDeltaE = Math.round(maxColorDeltaE * 1000) / 1000;

    recurringProps.push({
      propId: `prop-${deterministicFnv1aHex(key)}`,
      displayNameKo: group.displayNameKo,
      category: group.category,
      appearanceCount: entries.length,
      cutIds: entries.map((e) => e[0]),
      cutNumbers: entries.map((e) => e[1]),
      anchorColorOklch: formatOklch(anchorColor),
      maxLightnessDrift: roundedL,
      maxColorDeltaE: roundedDeltaE,
      colorDriftWarningKo:
        roundedDeltaE >= 0.12
          ? `컷 사이 소품 색감 편차(OKLab ΔE ${roundedDeltaE.toFixed(2)})가 커서 기준색 고정을 권합니다.`
          : null,
    });
  }

  recurringProps.sort((a, b) => (b.appearanceCount !== a.appearanceCount ? b.appearanceCount - a.appearanceCount : a.displayNameKo.localeCompare(b.displayNameKo)));
  return { scannedCutCount: cuts.length, recurringProps, skippedSingleAppearanceCount };
}

/**
 * P0-1: NFKC 정규화 + 소문자화 + 제로폭/양방향 제어문자·공백·구두점 제거 폴딩.
 * 어휘와 입력에 동일 폴딩을 적용해 호환 자모(ㅅㅂ/ㅂㅅ)·전각 영문(ＴＲＡＳＨ)·공백 삽입 우회를 모두 차단한다.
 */
function foldForAbuseDetection(raw: string): string {
  const nfkc = raw.normalize("NFKC").toLowerCase();
  const out: string[] = [];
  for (let i = 0; i < nfkc.length; i += 1) {
    const code = nfkc.charCodeAt(i);
    if ((code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || code === 0x2060 || code === 0xfeff) {
      continue;
    }
    const ch = nfkc[i];
    if (/[\s\p{P}\p{S}]/u.test(ch)) continue;
    out.push(ch);
  }
  return out.join("");
}

const RAW_HOSTILE_LEXICON: readonly string[] = [
  "쓰레기", "꺼져", "망해", "노답", "최악", "폐기", "작가 자격", "그리지 마", "연재 접어",
  "역겹", "병신", "개노잼", "지랄", "닥쳐", "씨발", "시발", "씨팔", "ㅅㅂ", "ㅆㅂ", "ㅂㅅ",
  "ㅈㄹ", "좆", "존나", "죽어", "뒤져", "뒈져", "개새끼", "새끼", "허접", "미친놈", "미친년",
  "trash", "garbage", "quit drawing", "worst artist", "stupid", "idiot", "pathetic",
  "kill yourself", "kys", "go die", "fuck", "shit", "bitch",
];

const FOLDED_HOSTILE_LEXICON: readonly string[] = RAW_HOSTILE_LEXICON.map(foldForAbuseDetection).filter((s) => s.length > 0);

const CONSTRUCTIVE_TOPICS: readonly { readonly topicKo: string; readonly keywords: readonly string[]; readonly summaryTemplateKo: string }[] = [
  { topicKo: "전개 속도·컷 호흡", keywords: ["전개", "템포", "호흡", "빠르", "느리", "스크롤", "페이싱", "여백"], summaryTemplateKo: "장면 전환 속도나 컷 사이 호흡을 다듬으면 몰입이 더 높아진다는 의견이 있어요." },
  { topicKo: "대사·말풍선 가독성", keywords: ["대사", "말풍선", "글씨", "폰트", "안 보", "작아", "어두", "읽기"], summaryTemplateKo: "모바일에서 말풍선 크기나 대사 대비를 조금 키우면 읽기 편해진다는 피드백이에요." },
  { topicKo: "인물·스토리 흐름", keywords: ["캐릭터", "표정", "복선", "스토리", "이해", "시점", "연결", "장면"], summaryTemplateKo: "인물 감정선이나 장면 연결이 더 또렷하면 좋겠다는 건설적 제안이에요." },
];

const ENCOURAGEMENT_SIGNALS: readonly string[] = [
  "최고", "응원", "재밌", "기다렸", "대박", "좋아", "감동", "예뻐", "작화", "감사", "사랑", "다음 화", "눈물", "멋져", "love", "amazing", "great",
];

const SAFE_ENCOURAGEMENT_TEMPLATE_KO = "작품의 연출과 그림을 응원하는 따뜻한 댓글이에요.";

/**
 * P0-1: 독자 댓글을 건설적 피드백·따뜻한 응원·차단 노이즈·미분류로 분류한다.
 * 어떤 분기에서도 원문 댓글 문자열을 반환 필드에 포함하지 않으므로 rawAbusiveTextExposed: false가 수학적으로 보장된다.
 */
export function buildCreatorSafeCommentDigest(comments: readonly ReaderCommentInput[]): CreatorSafeCommentDigest {
  const constructiveInsights: ConstructiveInsightItem[] = [];
  const warmEncouragements: WarmEncouragementItem[] = [];
  let filteredHostileCount = 0;
  let unclassifiedCount = 0;
  const topicCounts = new Map<string, number>();

  for (const comment of comments) {
    const trimmed = typeof comment.body === "string" ? comment.body.trim() : "";
    if (trimmed.length === 0) continue;

    const folded = foldForAbuseDetection(trimmed);
    if (FOLDED_HOSTILE_LEXICON.some((sig) => folded.includes(sig))) {
      filteredHostileCount += 1;
      continue;
    }

    const lowerNfc = trimmed.normalize("NFC").toLowerCase();
    const cutNumber =
      typeof comment.cutNumber === "number" && Number.isFinite(comment.cutNumber)
        ? Math.max(1, Math.floor(comment.cutNumber))
        : null;

    const topic = CONSTRUCTIVE_TOPICS.find((t) => t.keywords.some((kw) => lowerNfc.includes(kw)));
    if (topic) {
      topicCounts.set(topic.topicKo, (topicCounts.get(topic.topicKo) ?? 0) + 1);
      constructiveInsights.push({
        commentId: comment.commentId,
        cutNumber,
        topicKo: topic.topicKo,
        safeSummaryKo: topic.summaryTemplateKo,
      });
      continue;
    }

    if (ENCOURAGEMENT_SIGNALS.some((kw) => lowerNfc.includes(kw))) {
      warmEncouragements.push({
        commentId: comment.commentId,
        cutNumber,
        excerptKo: SAFE_ENCOURAGEMENT_TEMPLATE_KO,
      });
      continue;
    }

    // 분류 키워드 미일치/우회 스팸은 건설적 의견으로 섞지 않고 중립 미분류 카운트로 격리한다.
    unclassifiedCount += 1;
  }

  const actionableTakeawaysKo = [...topicCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([topicKo, count]) => `${topicKo} 관련 참고 의견 ${count}건을 다음 화 수정 체크리스트에 반영해 보세요.`);
  if (actionableTakeawaysKo.length === 0 && warmEncouragements.length > 0) {
    actionableTakeawaysKo.push(`따뜻한 응원 ${warmEncouragements.length}건이 도착했습니다. 현재 호흡을 그대로 유지해 보세요.`);
  }

  return {
    totalCommentsScanned: comments.length,
    constructiveInsights,
    warmEncouragements,
    filteredHostileCount,
    unclassifiedCount,
    filteredNoiseNoticeKo:
      filteredHostileCount > 0
        ? `비방·공격성 노이즈 ${filteredHostileCount}건은 원문을 가리고 요약에서 자동 제외했습니다.`
        : "공격성 노이즈가 감지되지 않았습니다.",
    actionableTakeawaysKo,
    rawAbusiveTextExposed: false,
  };
}
