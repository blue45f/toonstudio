/**
 * Track-12: 비의료 창작자 작업 리듬 가드(Ergonomics Guard), 씬→소품 자동 수확기,
 * 창작자 보호 댓글 요약(적대 문구 원문 비노출), 웹소설→웹툰 라이브 바인더 엔진.
 */

import { deterministicFnv1aHex } from "./whisper-coach-and-macro-evolution";
import type { OklchColor } from "./muscle-memory-triage-and-reader-check";

export type ErgonomicsStrainLevel = "comfortable" | "moderate" | "high";
export type CommentDigestCategory = "constructive" | "encouragement" | "filtered-hostile";
export type NovelBlockKind = "scene-break" | "dialogue" | "narration";
export type BalloonDraftStyle = "normal" | "shout" | "thought";
export type NovelSyncDriftStatus = "in-sync" | "modified" | "added" | "removed";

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
  readonly disclaimerKo: string;
  readonly strainLevel: ErgonomicsStrainLevel;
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
  readonly filteredNoiseNoticeKo: string;
  readonly actionableTakeawaysKo: readonly string[];
  readonly rawAbusiveTextExposed: false;
}

export interface NovelCutBinding {
  readonly blockIndex: number;
  readonly cutId: string;
  readonly cutNumber: number;
  readonly blockKind: NovelBlockKind;
  readonly speakerKo: string | null;
  readonly text: string;
  readonly balloonStyle: BalloonDraftStyle | null;
  readonly lineHash: string;
}

export interface NovelSyncDriftItem {
  readonly cutId: string;
  readonly blockIndex: number;
  readonly status: NovelSyncDriftStatus;
  readonly previousTextPreview: string | null;
  readonly currentTextPreview: string | null;
  readonly noteKo: string;
}

export interface NovelToToonBindResult {
  readonly totalBlocks: number;
  readonly cutCount: number;
  readonly dialogueCount: number;
  readonly narrationCount: number;
  readonly sceneBreakCount: number;
  readonly bindings: readonly NovelCutBinding[];
  readonly driftItems: readonly NovelSyncDriftItem[];
  readonly hasSyncDrift: boolean;
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function formatOklch(color: OklchColor): string {
  const l = clampFinite(color.l, 0, 1, 0.5).toFixed(3);
  const c = clampFinite(color.c, 0, 0.4, 0.08).toFixed(3);
  const h = Math.round(clampFinite(color.h, 0, 360, 0));
  return `oklch(${l} ${c} ${h})`;
}

/** 비생체·비의료 작업 리듬 가드(오직 캔버스 스트로크·세션·줌·실행취소 지표만 사용). */
export function evaluateCreatorErgonomicsGuard(telemetry: ErgonomicsCanvasTelemetry): CreatorErgonomicsGuardReport {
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

  const strainLevel: ErgonomicsStrainLevel = loadScore >= 68 ? "high" : loadScore >= 40 ? "moderate" : "comfortable";
  const breakRecommended = continuousMin >= 45 || loadScore >= 65;
  const zoomPresetShortcutRecommended = pinchZoom10m >= 18;
  const suggestions: ErgonomicsSuggestion[] = [];

  if (breakRecommended) {
    suggestions.push({
      suggestionId: "water-and-stretch-break",
      titleKo: "잠깐 물 한 잔 마시고 어깨·손목 털기",
      detailKo: `휴식 없이 ${Math.round(continuousMin)}분째 이어서 그리고 있어요. 2~3분만 시선을 멀리 두면 선 감각이 더 또렷해집니다.`,
      shortcutTipKo: null,
    });
  }
  if (zoomPresetShortcutRecommended) {
    suggestions.push({
      suggestionId: "zoom-preset-shortcuts",
      titleKo: "반복 핀치 줌 대신 맞춤 배율 단축키 쓰기",
      detailKo: `최근 10분간 확대·축소를 ${Math.round(pinchZoom10m)}회 반복했어요. 고정 배율로 오가면 손가락 움직임을 크게 줄일 수 있어요.`,
      shortcutTipKo: "100% 보기(⌘1) · 화면 맞춤(⌘0) · 200% 펜선(⌘2)",
    });
  }
  if (undoBurst10m >= 14) {
    suggestions.push({
      suggestionId: "undo-burst-reset",
      titleKo: "잠시 좌우 반전으로 전체 균형 먼저 보기",
      detailKo: `되돌리기가 ${Math.round(undoBurst10m)}회 이어졌어요. 부분 선을 반복 수정하기보다 한 발 물러서 보면 해결이 빨라집니다.`,
      shortcutTipKo: "좌우 반전 확인(H) · 손떨림 보정(S)",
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
    disclaimerKo: "이 안내는 캔버스 작업 리듬 참고용이며 의료·진단 목적이 아닙니다.",
    strainLevel,
    loadScore,
    breakRecommended,
    zoomPresetShortcutRecommended,
    suggestions,
  };
}

/** 2컷 이상 반복 등장하는 소품을 탐지해 재사용 소품 라이브러리와 OKLCH 기준색을 등록한다. */
export function harvestRecurringSceneProps(
  cuts: readonly SceneCutPropInput[],
  minAppearances: number = 2,
): ScenePropHarvestReport {
  const threshold = Math.floor(clampFinite(minAppearances, 2, 20, 2));
  const grouped = new Map<
    string,
    { displayNameKo: string; category: SceneObjectDescriptor["category"]; cutMap: Map<string, number>; colors: OklchColor[] }
  >();

  for (const cut of cuts) {
    for (const obj of cut.objects) {
      const normalized = obj.nameKo.trim().toLowerCase().replace(/\s+/g, " ");
      if (normalized.length === 0) continue;
      const key = `${obj.category}::${normalized}`;
      const existing = grouped.get(key);
      if (existing === undefined) {
        grouped.set(key, {
          displayNameKo: obj.nameKo.trim(),
          category: obj.category,
          cutMap: new Map([[cut.cutId, cut.cutNumber]]),
          colors: [obj.colorAnchor],
        });
      } else {
        existing.cutMap.set(cut.cutId, cut.cutNumber);
        existing.colors.push(obj.colorAnchor);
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
    const entries = [...group.cutMap.entries()].sort((a, b) => a[1] - b[1]);
    const baseColor = group.colors[0] ?? { l: 0.5, c: 0.08, h: 60 };
    const baseL = clampFinite(baseColor.l, 0, 1, 0.5);
    let maxLightnessDrift = 0;
    for (const col of group.colors) {
      const drift = Math.abs(clampFinite(col.l, 0, 1, 0.5) - baseL);
      if (drift > maxLightnessDrift) maxLightnessDrift = drift;
    }
    const roundedDrift = Math.round(maxLightnessDrift * 1000) / 1000;
    recurringProps.push({
      propId: `prop-${deterministicFnv1aHex(key)}`,
      displayNameKo: group.displayNameKo,
      category: group.category,
      appearanceCount: entries.length,
      cutIds: entries.map((e) => e[0]),
      cutNumbers: entries.map((e) => e[1]),
      anchorColorOklch: formatOklch(baseColor),
      maxLightnessDrift: roundedDrift,
      colorDriftWarningKo:
        roundedDrift >= 0.12
          ? `컷 사이 소품 밝기가 ${Math.round(roundedDrift * 100)}%p 달라져 기준색 고정을 권합니다.`
          : null,
    });
  }

  recurringProps.sort((a, b) => (b.appearanceCount !== a.appearanceCount ? b.appearanceCount - a.appearanceCount : a.displayNameKo.localeCompare(b.displayNameKo)));
  return { scannedCutCount: cuts.length, recurringProps, skippedSingleAppearanceCount };
}

const HOSTILE_SIGNALS: readonly string[] = [
  "쓰레기", "꺼져", "망해", "노답", "최악", "폐기", "작가 자격", "그리지 마", "연재 접어",
  "역겹", "병신", "개노잼", "지랄", "닥쳐", "trash", "garbage", "quit drawing", "worst artist", "stupid", "idiot", "pathetic",
];

const CONSTRUCTIVE_TOPICS: readonly { readonly topicKo: string; readonly keywords: readonly string[]; readonly summaryTemplateKo: string }[] = [
  { topicKo: "전개 속도·컷 호흡", keywords: ["전개", "템포", "호흡", "빠르", "느리", "스크롤", "페이싱", "여백"], summaryTemplateKo: "장면 전환 속도나 컷 사이 호흡을 다듬으면 몰입이 더 높아진다는 의견이 있어요." },
  { topicKo: "대사·말풍선 가독성", keywords: ["대사", "말풍선", "글씨", "폰트", "안 보", "작아", "어두", "읽기"], summaryTemplateKo: "모바일에서 말풍선 크기나 대사 대비를 조금 키우면 읽기 편해진다는 피드백이에요." },
  { topicKo: "인물·스토리 흐름", keywords: ["캐릭터", "표정", "복선", "스토리", "이해", "시점", "연결", "장면"], summaryTemplateKo: "인물 감정선이나 장면 연결이 더 또렷하면 좋겠다는 건설적 제안이에요." },
];

const ENCOURAGEMENT_SIGNALS: readonly string[] = [
  "최고", "응원", "재밌", "기다렸", "대박", "좋아", "감동", "예뻐", "작화", "감사", "사랑", "다음 화", "눈물", "멋져", "love", "amazing", "great",
];

/** 독자 댓글을 건설적 피드백·응원·차단 노이즈로 분류하며 공격성 원문은 절대 노출하지 않는다. */
export function buildCreatorSafeCommentDigest(comments: readonly ReaderCommentInput[]): CreatorSafeCommentDigest {
  const constructiveInsights: ConstructiveInsightItem[] = [];
  const warmEncouragements: WarmEncouragementItem[] = [];
  let filteredHostileCount = 0;
  const topicCounts = new Map<string, number>();

  for (const comment of comments) {
    const trimmed = typeof comment.body === "string" ? comment.body.trim() : "";
    if (trimmed.length === 0) continue;
    const lower = trimmed.toLowerCase();
    if (HOSTILE_SIGNALS.some((sig) => lower.includes(sig))) {
      filteredHostileCount += 1;
      continue;
    }
    const cutNumber =
      typeof comment.cutNumber === "number" && Number.isFinite(comment.cutNumber)
        ? Math.max(1, Math.floor(comment.cutNumber))
        : null;
    const topic = CONSTRUCTIVE_TOPICS.find((t) => t.keywords.some((kw) => lower.includes(kw)));
    if (topic) {
      topicCounts.set(topic.topicKo, (topicCounts.get(topic.topicKo) ?? 0) + 1);
      constructiveInsights.push({ commentId: comment.commentId, cutNumber, topicKo: topic.topicKo, safeSummaryKo: topic.summaryTemplateKo });
      continue;
    }
    if (ENCOURAGEMENT_SIGNALS.some((kw) => lower.includes(kw))) {
      warmEncouragements.push({ commentId: comment.commentId, cutNumber, excerptKo: trimmed.length > 72 ? `${trimmed.slice(0, 72)}…` : trimmed });
      continue;
    }
    topicCounts.set("일반 독자 감상", (topicCounts.get("일반 독자 감상") ?? 0) + 1);
    constructiveInsights.push({ commentId: comment.commentId, cutNumber, topicKo: "일반 독자 감상", safeSummaryKo: "독자 감상에서 스토리 이해와 연출 포인트를 확인할 수 있어요." });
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
    filteredNoiseNoticeKo:
      filteredHostileCount > 0
        ? `비방·공격성 노이즈 ${filteredHostileCount}건은 원문을 가리고 요약에서 자동 제외했습니다.`
        : "공격성 노이즈가 감지되지 않았습니다.",
    actionableTakeawaysKo,
    rawAbusiveTextExposed: false,
  };
}

function isSceneBreakLine(line: string): boolean {
  return line.startsWith("#") || line === "***" || line === "---" || line === "===" || line === "* * *";
}

function parseDialogueLine(line: string): { readonly speakerKo: string | null; readonly text: string; readonly balloonStyle: BalloonDraftStyle } | null {
  const quotePairs: readonly [string, string, BalloonDraftStyle][] = [
    ['"', '"', "normal"], ["“", "”", "normal"], ["「", "」", "normal"], ["'", "'", "thought"], ["‘", "’", "thought"],
  ];
  for (const [open, close, defaultStyle] of quotePairs) {
    const startIdx = line.indexOf(open);
    const endIdx = line.lastIndexOf(close);
    if (startIdx >= 0 && endIdx > startIdx + 1) {
      const prefix = line.slice(0, startIdx).trim();
      const speakerRaw = prefix.endsWith(":") || prefix.endsWith("：") ? prefix.slice(0, -1).trim() : prefix.length <= 16 ? prefix : "";
      const inner = line.slice(startIdx + 1, endIdx).trim();
      if (inner.length === 0) continue;
      const balloonStyle: BalloonDraftStyle =
        defaultStyle === "thought" ? "thought" : inner.includes("!") || inner.includes("?!") ? "shout" : "normal";
      return { speakerKo: speakerRaw.length > 0 ? speakerRaw : null, text: inner, balloonStyle };
    }
  }
  return null;
}

function previewSnippet(text: string): string {
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

/** 한국어 웹소설 원고를 컷·말풍선 초안으로 바인딩하고 이전 버전과의 동기화 드리프트를 추적한다. */
export function parseAndBindNovelToToon(
  novelText: string,
  previousBindings?: readonly NovelCutBinding[],
): NovelToToonBindResult {
  const rawLines = typeof novelText === "string" ? novelText.split(/\r?\n/u) : [];
  const bindings: NovelCutBinding[] = [];
  let currentCutNumber = 1;
  let beatsInCurrentCut = 0;
  let blockIndex = 0;
  let dialogueCount = 0;
  let narrationCount = 0;
  let sceneBreakCount = 0;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    if (isSceneBreakLine(line)) {
      if (bindings.length > 0 && beatsInCurrentCut > 0) {
        currentCutNumber += 1;
        beatsInCurrentCut = 0;
      }
      const cleaned = line.replace(/^#+\s*/u, "").trim() || "장면 전환";
      bindings.push({
        blockIndex,
        cutId: `cut-${String(currentCutNumber).padStart(3, "0")}`,
        cutNumber: currentCutNumber,
        blockKind: "scene-break",
        speakerKo: null,
        text: cleaned,
        balloonStyle: null,
        lineHash: deterministicFnv1aHex(`scene:${cleaned}`),
      });
      sceneBreakCount += 1;
      blockIndex += 1;
      continue;
    }

    if (beatsInCurrentCut >= 2) {
      currentCutNumber += 1;
      beatsInCurrentCut = 0;
    }
    const cutId = `cut-${String(currentCutNumber).padStart(3, "0")}`;
    const dlg = parseDialogueLine(line);
    if (dlg !== null) {
      bindings.push({
        blockIndex,
        cutId,
        cutNumber: currentCutNumber,
        blockKind: "dialogue",
        speakerKo: dlg.speakerKo,
        text: dlg.text,
        balloonStyle: dlg.balloonStyle,
        lineHash: deterministicFnv1aHex(`dlg:${dlg.speakerKo ?? ""}:${dlg.text}:${dlg.balloonStyle}`),
      });
      dialogueCount += 1;
    } else {
      bindings.push({
        blockIndex,
        cutId,
        cutNumber: currentCutNumber,
        blockKind: "narration",
        speakerKo: null,
        text: line,
        balloonStyle: null,
        lineHash: deterministicFnv1aHex(`nar:${line}`),
      });
      narrationCount += 1;
    }
    beatsInCurrentCut += 1;
    blockIndex += 1;
  }

  const driftItems: NovelSyncDriftItem[] = [];
  if (previousBindings && previousBindings.length > 0) {
    const maxLen = Math.max(previousBindings.length, bindings.length);
    for (let i = 0; i < maxLen; i += 1) {
      const prev = previousBindings[i];
      const curr = bindings[i];
      if (prev && curr && (prev.lineHash !== curr.lineHash || prev.cutId !== curr.cutId)) {
        driftItems.push({ cutId: curr.cutId, blockIndex: i, status: "modified", previousTextPreview: previewSnippet(prev.text), currentTextPreview: previewSnippet(curr.text), noteKo: `${curr.cutId} 대사·지문이 바뀌어 말풍선 재동기화가 필요합니다.` });
      } else if (!prev && curr) {
        driftItems.push({ cutId: curr.cutId, blockIndex: i, status: "added", previousTextPreview: null, currentTextPreview: previewSnippet(curr.text), noteKo: `${curr.cutId}에 새 원고 줄이 추가됐습니다.` });
      } else if (prev && !curr) {
        driftItems.push({ cutId: prev.cutId, blockIndex: i, status: "removed", previousTextPreview: previewSnippet(prev.text), currentTextPreview: null, noteKo: `${prev.cutId}에 연결됐던 원고 줄이 삭제됐습니다.` });
      }
    }
  }

  return {
    totalBlocks: bindings.length,
    cutCount: bindings.length === 0 ? 0 : Math.max(...bindings.map((b) => b.cutNumber)),
    dialogueCount,
    narrationCount,
    sceneBreakCount,
    bindings,
    driftItems,
    hasSyncDrift: driftItems.length > 0,
  };
}
