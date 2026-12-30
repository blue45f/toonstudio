import { resolveJosa } from "@/shared/lib/resolve-josa";

import type { El, FrameEl, ImageEl } from "../studio-element-model";
import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, parseHexRgb, resolveCharacterPalette,
  type CutCharacterPalette, type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export const SCRIPT_WORKBENCH_FORMAT_IDS = [
  "webtoon-scroll", "instatoon-square", "print-manga", "video-storyboard", "promo-shortform", "ai-drama", "short-drama",
] as const;

export type ScriptWorkbenchFormatId = (typeof SCRIPT_WORKBENCH_FORMAT_IDS)[number];
export type ScriptLengthPreset = "short" | "medium" | "long";
export type ScriptInputMode = "script" | "novel-story" | "rough-notes";
export type StoryboardShotType = "wide" | "medium" | "two-shot" | "closeup" | "extreme-closeup" | "over-shoulder" | "low-angle" | "insert";
export type ConsistencyAssetCategory = "character" | "background" | "prop";
export type CharacterSheetAngleId = "front-base" | "three-quarter-dialogue" | "emotion-closeup" | "action-pose" | "side-back";

export interface ScriptWorkbenchFormatSpec { readonly id: ScriptWorkbenchFormatId; readonly labelKo: string; readonly aspectRatio: string; readonly recommendedCutCount: number; readonly descriptionKo: string }
export const SCRIPT_WORKBENCH_FORMATS: Readonly<Record<ScriptWorkbenchFormatId, ScriptWorkbenchFormatSpec>> = Object.freeze({
  "webtoon-scroll": { id: "webtoon-scroll", labelKo: "웹툰 스크롤", aspectRatio: "9:16", recommendedCutCount: 6, descriptionKo: "세로 스크롤 호흡과 여백 리듬을 살리는 연재용 컷 구성" },
  "instatoon-square": { id: "instatoon-square", labelKo: "인스타툰 정방형", aspectRatio: "1:1", recommendedCutCount: 5, descriptionKo: "카드 단위 전환과 짧은 반전을 살리는 정사각형 컷 구성" },
  "print-manga": { id: "print-manga", labelKo: "출판 만화 페이지", aspectRatio: "5:7", recommendedCutCount: 6, descriptionKo: "페이지 펼침 시선 흐름과 칸 분할을 살리는 지면 구성" },
  "video-storyboard": { id: "video-storyboard", labelKo: "영상 스토리보드", aspectRatio: "16:9", recommendedCutCount: 6, descriptionKo: "카메라 동선과 장면 전환을 정리하는 가로 영상 콘티" },
  "promo-shortform": { id: "promo-shortform", labelKo: "홍보 숏폼", aspectRatio: "9:16", recommendedCutCount: 4, descriptionKo: "초반 시선 확보와 핵심 메시지를 빠르게 전달하는 숏폼 구성" },
  "ai-drama": { id: "ai-drama", labelKo: "AI 드라마", aspectRatio: "16:9", recommendedCutCount: 6, descriptionKo: "인물 감정선과 조명 대비를 강조하는 연출형 드라마 콘티" },
  "short-drama": { id: "short-drama", labelKo: "숏드라마", aspectRatio: "9:16", recommendedCutCount: 5, descriptionKo: "짧은 회차 안에 갈등과 엔딩 훅을 압축하는 세로 드라마 구성" },
});

export interface ComposeScriptDraftInput { readonly format: ScriptWorkbenchFormatId; readonly genreKo: string; readonly moodKo: string; readonly targetAudienceKo: string; readonly lengthPreset: ScriptLengthPreset; readonly logline?: string; readonly worldSettingKo?: string }
export interface ScriptDraftResult { readonly format: ScriptWorkbenchFormatId; readonly draftText: string; readonly summaryKo: string; readonly cutCount: number; readonly followUpQuestions: readonly [string, string, string] }
export interface ScriptRewriteResult { readonly draftText: string; readonly appliedDirections: readonly string[]; readonly preservedCutCount: number; readonly summaryKo: string }
export interface StoryboardCutSpec { readonly id: string; readonly index: number; readonly shotType: StoryboardShotType; readonly actionSummaryKo: string; readonly speaker: string; readonly dialogue: string; readonly emotionKo: string; readonly locationKo: string; readonly propHints: readonly string[] }
export interface ConsistencyAssetSlot { readonly id: string; readonly category: ConsistencyAssetCategory; readonly name: string; readonly descriptionKo: string; readonly imageDataUrl: string | null; readonly referencedCutIds: readonly string[]; readonly sourceProjectId?: string }
export interface RemoveOrClearConsistencySlotResult { readonly slots: ConsistencyAssetSlot[]; readonly action: "cleared-image" | "deleted-slot" | "not-found"; readonly targetSlotId: string }
export interface ImportConsistencySlotsResult { readonly slots: ConsistencyAssetSlot[]; readonly filledCount: number; readonly skippedCount: number; readonly addedCount: number }
export interface CutReferencedAssetCount { readonly total: number; readonly character: number; readonly background: number; readonly prop: number; readonly missingImageCount: number }
export interface CharacterSheetAnglePair { readonly angleId: CharacterSheetAngleId; readonly labelKo: string; readonly lineartLayer: CutProductionLayer; readonly flatColorLayer: CutProductionLayer }
export interface PairedCharacterSheetTenPackResult { readonly characterName: string; readonly cellWidth: number; readonly cellHeight: number; readonly resolvedPalette: Required<CutCharacterPalette>; readonly pairs: readonly CharacterSheetAnglePair[]; readonly layers: readonly CutProductionLayer[]; readonly previewSheet: CutRgbaBuffer }
export interface EmptyCutBatchQueueInput { readonly frames: readonly FrameEl[]; readonly elements: readonly El[]; readonly slots: readonly ConsistencyAssetSlot[]; readonly maxConcurrency?: number }
export interface EmptyCutBatchQueuePlan { readonly preGenerateMissingSlotIds: readonly string[]; readonly skippedFilledFrameIds: readonly string[]; readonly queuedEmptyFrameIds: readonly string[]; readonly batches: readonly (readonly string[])[]; readonly maxConcurrency: number }
export interface BridgeCutSceneProposal { readonly id: string; readonly titleKo: string; readonly shotType: StoryboardShotType; readonly actionSummaryKo: string; readonly dialogueSeedKo: string; readonly reasonKo: string }

const CUT_HEADER_RE = /^\[컷\s*(\d+)\](.*)$/u;
const SPEAKER_LINE_RE = /^([가-힣A-Za-z0-9_ ]{1,16})\s*:\s*["“「]?(.+?)["”」]?$/u;
const NON_SPEAKER_LABELS = new Set(["지문", "장소", "배경", "소품", "샷", "감정", "내레이션", "해설", "연출"]);
const PROP_KEYWORDS = ["우산", "열쇠", "편지", "검", "칼", "가방", "휴대폰", "스마트폰", "커피", "찻잔", "시계", "반지", "노트", "지도", "책", "꽃다발", "안경", "목걸이", "손전등", "카메라", "봉투", "서류"] as const;
const ANGLE_SPECS: readonly { readonly angleId: CharacterSheetAngleId; readonly labelKo: string }[] = Object.freeze([
  { angleId: "front-base", labelKo: "정면 기본" }, { angleId: "three-quarter-dialogue", labelKo: "반측면 대화" },
  { angleId: "emotion-closeup", labelKo: "감정 클로즈업" }, { angleId: "action-pose", labelKo: "액션 포즈" }, { angleId: "side-back", labelKo: "측면·후면" },
]);

const cleanText = (v: string | undefined, fallback: string): string => ((v ?? "").trim() || fallback);
const slotKey = (cat: ConsistencyAssetCategory, name: string): string => `${cat}:${name.trim().toLowerCase()}`;
const hasImage = (url: string | null): boolean => url !== null && url.trim().length > 0;

function resolveGenreCast(genreKo: string) {
  if (/판타지|무협|헌터|액션/u.test(genreKo)) return { lead: "카인", partner: "세라", place: "폐허 성곽", propA: "검", propB: "봉투" };
  if (/로맨스|순정|캠퍼스|일상/u.test(genreKo)) return { lead: "하윤", partner: "도현", place: "비 갠 카페", propA: "우산", propB: "편지" };
  if (/스릴러|미스터리|느와르|추리/u.test(genreKo)) return { lead: "서윤", partner: "태오", place: "야간 골목", propA: "손전등", propB: "열쇠" };
  return { lead: "지우", partner: "민재", place: "도심 옥상", propA: "노트", propB: "시계" };
}

/** 태그·로그라인·세계관 입력으로 `[컷 N]` 구조의 결정적 한글 대본 초안을 생성한다. */
export function composeScriptDraftFromTags(input: ComposeScriptDraftInput): ScriptDraftResult {
  const fmt = SCRIPT_WORKBENCH_FORMATS[input.format];
  const genre = cleanText(input.genreKo, "드라마"); const mood = cleanText(input.moodKo, "긴장감 있는");
  const audience = cleanText(input.targetAudienceKo, "20대 독자"); const cast = resolveGenreCast(genre);
  const place = cleanText(input.worldSettingKo, cast.place);
  const logline = cleanText(input.logline, resolveJosa`${cast.lead}이(가) ${place}에서 숨겨진 단서를 마주한다.`);
  const cutCount = input.lengthPreset === "short" ? 4 : input.lengthPreset === "long" ? 8 : Math.max(5, fmt.recommendedCutCount);
  const beats = [
    { shot: "와이드", emotion: mood, prop: cast.propA, action: resolveJosa`${place} 전경. ${mood} 공기 속에 ${cast.lead}이(가) 들어선다.`, speaker: cast.lead, line: "결국 여기까지 오고 말았네." },
    { shot: "미디엄", emotion: "경계", prop: cast.propB, action: resolveJosa`${logline} ${cast.lead}이(가) ${cast.propB}를 확인한다.`, speaker: cast.lead, line: "이건 그냥 우연으로 넘길 일이 아니야." },
    { shot: "투샷", emotion: "대치", prop: cast.propA, action: resolveJosa`${cast.partner}이(가) 앞을 가로막으며 시선이 맞부딪힌다.`, speaker: cast.partner, line: "여기서 멈추는 게 서로에게 좋아." },
    { shot: "클로즈업", emotion: "결의", prop: cast.propB, action: `${cast.lead}의 눈빛이 흔들림 없이 굳어진다.`, speaker: cast.lead, line: "물러설 생각이었다면 시작도 안 했어." },
    { shot: "인서트", emotion: "긴장", prop: cast.propB, action: `클로즈업된 ${cast.propB} 위로 빛이 번지며 단서가 드러난다.`, speaker: "", line: "" },
    { shot: "로우앵글", emotion: "충격", prop: cast.propA, action: resolveJosa`${cast.partner}이(가) 한 발 내디디며 분위기가 급변한다.`, speaker: cast.partner, line: "그 물건의 주인이 누군지 정말 몰라?" },
    { shot: "오버숄더", emotion: "갈등", prop: cast.propA, action: `${cast.lead}의 어깨너머로 ${place} 끝자락의 그림자가 길어진다.`, speaker: cast.lead, line: "지금 들려줄 이야기가 끝까지 사실이길 바라." },
    { shot: "클로즈업", emotion: "여운", prop: cast.propB, action: resolveJosa`엔딩 훅. ${cast.lead}이(가) ${cast.propB}를 쥐고 다음 장면을 응시한다.`, speaker: cast.lead, line: "진짜 게임은 이제부터야." },
  ] as const;
  const blocks = Array.from({ length: cutCount }, (_, i) => {
    const b = beats[i] ?? beats[beats.length - 1]!;
    const rows = [`[컷 ${i + 1}] (장소: ${place} / 샷: ${b.shot} / 감정: ${b.emotion})`, `지문: ${b.action} (소품: ${b.prop})`];
    if (b.speaker && b.line) rows.push(`${b.speaker}: "${b.line}"`);
    return rows.join("\n");
  });
  return {
    format: input.format, draftText: blocks.join("\n\n"), cutCount,
    summaryKo: `${fmt.labelKo}(${fmt.aspectRatio}) · ${genre} · ${mood} 톤 · ${audience} 대상 ${cutCount}컷 초안`,
    followUpQuestions: [
      resolveJosa`${cast.lead}이(가) ${cast.propB}를 끝까지 숨기려는 개인적 이유는 무엇인가요?`,
      resolveJosa`${cast.partner}와(과)의 관계는 조력자에서 대립으로 바뀌는 구도인가요, 처음부터 적대 관계인가요?`,
      `${audience} 독자가 마지막 [컷 ${cutCount}]에서 가장 강하게 기억할 반전 요소를 더 키울까요?`,
    ],
  };
}

/** `[컷 N]` 골격을 유지한 채 지시어에 맞춰 지문·대사 톤과 길이를 결정적으로 재작성한다. */
export function rewriteScriptDraftWithDirection(draftText: string, directionKo: string): ScriptRewriteResult {
  const direction = directionKo.trim();
  const lines = draftText.split(/\r?\n/u);
  const cutCount = lines.filter((line) => CUT_HEADER_RE.test(line.trim())).length;
  if (!direction) return { draftText, appliedDirections: [], preservedCutCount: cutCount, summaryKo: "수정 지시가 없어 기존 대본을 유지했어요." };
  const f = {
    cynical: /냉소|시니컬|건조|비꼬/u.test(direction), intense: /강렬|강하게|긴장|박진|액션|격렬/u.test(direction),
    warm: /감성|서정|따뜻|부드럽|로맨스/u.test(direction), concise: /짧게|압축|간결|줄여|단축/u.test(direction),
    expand: /대사\s*늘|늘리|풍부|길게|대사\s*추가/u.test(direction),
  };
  const applied = [f.cynical ? "냉소적 톤" : "", f.intense ? "강렬한 연출" : "", f.warm ? "감성 톤" : "", f.concise ? "문장 압축" : "", f.expand ? "대사 보강" : ""].filter(Boolean);
  if (applied.length === 0) applied.push(direction);
  const stagePrefix = f.intense ? "급박하게 시선이 좁혀지며 " : f.warm ? "잔잔한 빛이 번지며 " : f.cynical ? "건조한 공백 속에 " : "";
  const out: string[] = []; let hasDialogue = false; let activeCut = 0;
  const flushExpand = (): void => { if (f.expand && activeCut > 0 && !hasDialogue) out.push(`화자: "침묵만으로는 아무것도 해결되지 않아."`); };
  for (const rawLine of lines) {
    const trimmed = rawLine.trim(); const header = CUT_HEADER_RE.exec(trimmed);
    if (header) { flushExpand(); activeCut = Number(header[1]); hasDialogue = false; out.push(trimmed); continue; }
    if (!trimmed) { out.push(""); continue; }
    if (trimmed.startsWith("지문:")) {
      let body = trimmed.slice(3).trim();
      if (f.concise && body.length > 28) body = `${body.slice(0, 24).trim()}.`;
      else if (stagePrefix) body = `${stagePrefix}${body}`;
      else if (!f.cynical && !f.intense && !f.warm && !f.expand) body = `${body} [${direction}]`;
      out.push(`지문: ${body}`); continue;
    }
    const sp = SPEAKER_LINE_RE.exec(trimmed);
    if (sp && !NON_SPEAKER_LABELS.has(sp[1]!.trim())) {
      hasDialogue = true; let text = sp[2]!.trim();
      if (f.concise) { const h = text.split(/(?<=[.?!…])\s+/u)[0] ?? text; text = h.length > 18 ? `${h.slice(0, 16).trim()}…` : h; }
      if (f.cynical) text = text.endsWith("?") ? `${text} 뭐, 상관없지만.` : `${text.replace(/[.!]+$/u, "")}, 대단한 일도 아니지만.`;
      if (f.intense) text = `${text.replace(/[.…]+$/u, "")}!`;
      if (f.warm) text = `${text.replace(/!+/gu, "")}… 천천히 말해도 괜찮아.`;
      if (f.expand) text = `${text} 지금 선택하지 않으면 다시는 기회가 오지 않아.`;
      out.push(`${sp[1]!.trim()}: "${text}"`); continue;
    }
    out.push(f.concise && trimmed.length > 34 ? `${trimmed.slice(0, 30).trim()}…` : trimmed);
  }
  flushExpand();
  return { draftText: out.join("\n"), appliedDirections: applied, preservedCutCount: cutCount, summaryKo: `${applied.join(" · ")} 반영 완료 (${cutCount}컷 구조 유지)` };
}

function inferShotType(raw: string, index: number, format: ScriptWorkbenchFormatId): StoryboardShotType {
  if (/극클로즈업|동공|손끝/u.test(raw)) return "extreme-closeup";
  if (/클로즈업|눈빛|표정|얼굴/u.test(raw)) return "closeup";
  if (/인서트|소품/u.test(raw) && !/전경|와이드/u.test(raw)) return "insert";
  if (/투샷|마주|대치/u.test(raw)) return "two-shot";
  if (/오버숄더|어깨너머/u.test(raw)) return "over-shoulder";
  if (/로우앵글|도약|돌격|충격/u.test(raw)) return "low-angle";
  if (/와이드|전경|풍경|옥상|골목/u.test(raw)) return "wide";
  return index === 1 ? (format === "instatoon-square" ? "medium" : "wide") : (index % 3 === 0 ? "closeup" : "medium");
}

function inferEmotionKo(raw: string): string {
  return /감정\s*:\s*([^/)\n]+)/u.exec(raw)?.[1]?.trim()
    ?? (/!|분노|멈춰|공격|충격/u.test(raw) ? "격앙" : /설레|미소|따뜻|사랑|고백/u.test(raw) ? "설렘" : /눈물|슬픔|이별|쓸쓸/u.test(raw) ? "애잔" : /비밀|그림자|위험|어둠|긴장/u.test(raw) ? "긴장" : "집중");
}

function extractPropsFromText(raw: string): string[] {
  const found = new Set<string>();
  for (const m of raw.matchAll(/소품\s*:\s*([^)\n]+)/gu)) for (const t of m[1]!.split(/[,·/]/u)) if (t.trim()) found.add(t.trim());
  for (const kw of PROP_KEYWORDS) if (raw.includes(kw)) found.add(kw);
  return [...found];
}

function parseBlockToCut(block: string, index: number, format: ScriptWorkbenchFormatId, fallbackLoc: string, verbatim: boolean): StoryboardCutSpec {
  const trimmed = block.trim();
  const locationKo = /장소\s*:\s*([^/)\n]+)/u.exec(trimmed)?.[1]?.trim() || fallbackLoc;
  let speaker = ""; let dialogue = ""; const stage: string[] = [];
  for (const line of trimmed.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean)) {
    if (CUT_HEADER_RE.test(line)) continue;
    if (line.startsWith("지문:")) { stage.push(line.slice(3).trim()); continue; }
    const sp = SPEAKER_LINE_RE.exec(line);
    if (sp && !NON_SPEAKER_LABELS.has(sp[1]!.trim()) && !dialogue) { speaker = sp[1]!.trim(); dialogue = sp[2]!.trim(); continue; }
    const quoted = /["“「]([^"”」]+)["”」]/u.exec(line);
    if (quoted && !dialogue) {
      dialogue = quoted[1]!.trim();
      const hint = /([가-힣]{2,4})(?:이|가|은|는)\s/u.exec(line.slice(0, quoted.index))?.[1]
        ?? /^\s*([가-힣]{2,4})(?:이|가|은|는)\s/u.exec(line.slice(quoted.index + quoted[0].length))?.[1];
      if (hint && !NON_SPEAKER_LABELS.has(hint)) speaker = hint;
    }
    stage.push(line);
  }
  const body = trimmed.replace(/^\[컷\s*\d+\]\s*(?:\([^)]*\))?\s*/u, "").trim();
  const actionSummaryKo = verbatim
    ? (stage.length > 0 ? stage.join(" ") : body || trimmed)
    : (stage.join(" ").replace(/\(소품:[^)]*\)/gu, "").trim() || body || trimmed);
  return { id: `cut-${index}`, index, shotType: inferShotType(trimmed, index, format), actionSummaryKo, speaker, dialogue, emotionKo: inferEmotionKo(trimmed), locationKo, propHints: extractPropsFromText(trimmed) };
}

function splitCutBlocks(text: string): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (/\[컷\s*\d+\]/u.test(normalized)) return normalized.split(/(?=\[컷\s*\d+\])/u).map((s) => s.trim()).filter(Boolean);
  const paras = normalized.split(/\r?\n\s*\r?\n/u).map((s) => s.trim()).filter(Boolean);
  return paras.length > 1 ? paras : normalized.split(/\r?\n/u).map((s) => s.trim()).filter(Boolean);
}

/** 대본·소설·메모를 입력 모드에 맞춰 콘티 컷 배열로 분석한다. */
export function analyzeScriptToStoryboardCuts(input: { readonly text: string; readonly inputMode: ScriptInputMode; readonly format: ScriptWorkbenchFormatId; readonly worldSettingKo?: string }): StoryboardCutSpec[] {
  const raw = input.text.trim();
  if (!raw) return [];
  const blocks = input.inputMode === "script"
    ? splitCutBlocks(raw)
    : input.inputMode === "rough-notes"
      ? raw.split(/\r?\n/u).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, "").trim()).filter(Boolean)
      : (() => { const p = raw.split(/\r?\n\s*\r?\n/u).map((s) => s.trim()).filter(Boolean); return p.length >= 2 ? p : raw.split(/(?<=[.?!…])\s+(?=(?:["“「]|[가-힣A-Za-z]))/u).map((s) => s.trim()).filter(Boolean); })();
  let loc = cleanText(input.worldSettingKo, "미지정 배경");
  return blocks.map((b, i) => { const c = parseBlockToCut(b, i + 1, input.format, loc, false); if (c.locationKo !== "미지정 배경") loc = c.locationKo; return c; });
}

/** AI 재분할 없이 입력된 컷·문단·줄을 1:1 무손실로 콘티 컷에 매핑한다(무과금 모드). */
export function mapScriptVerbatimToCuts(text: string, format: ScriptWorkbenchFormatId): StoryboardCutSpec[] {
  let loc = "미지정 배경";
  return splitCutBlocks(text).map((b, i) => { const c = parseBlockToCut(b, i + 1, format, loc, true); if (c.locationKo !== "미지정 배경") loc = c.locationKo; return c; });
}

/** 콘티 컷에서 캐릭터·배경·소품 3분류 일관성 자산 슬롯을 추출하고 기존 슬롯 상태를 병합한다. */
export function extractConsistencyAssetSlots(cuts: readonly StoryboardCutSpec[], existingSlots: readonly ConsistencyAssetSlot[] = []): ConsistencyAssetSlot[] {
  const byKey = new Map<string, ConsistencyAssetSlot>(); const order: string[] = []; const usedIds = new Set<string>();
  for (const s of existingSlots) { const k = slotKey(s.category, s.name); byKey.set(k, { ...s, referencedCutIds: [...s.referencedCutIds] }); order.push(k); usedIds.add(s.id); }
  let seq = existingSlots.length + 1;
  const upsert = (category: ConsistencyAssetCategory, rawName: string, cutId: string, desc: string): void => {
    const name = rawName.trim();
    if (!name || name === "미지정 배경" || NON_SPEAKER_LABELS.has(name)) return;
    const key = slotKey(category, name); const cur = byKey.get(key);
    if (cur) { byKey.set(key, { ...cur, referencedCutIds: [...new Set([...cur.referencedCutIds, cutId])] }); return; }
    let id = `asset-${category}-${seq++}`; while (usedIds.has(id)) id = `asset-${category}-${seq++}`;
    usedIds.add(id); byKey.set(key, { id, category, name, descriptionKo: desc, imageDataUrl: null, referencedCutIds: [cutId] }); order.push(key);
  };
  for (const cut of cuts) {
    if (cut.speaker) upsert("character", cut.speaker, cut.id, `${cut.speaker} 캐릭터 기준 시트`);
    if (cut.locationKo) upsert("background", cut.locationKo, cut.id, `${cut.locationKo} 배경 조명·공간 기준`);
    for (const prop of cut.propHints) upsert("prop", prop, cut.id, `${prop} 핵심 소품 외형 기준`);
  }
  return order.map((key) => byKey.get(key)!);
}

/** 슬롯에 이미지가 있으면 이미지만 비우고, 이미 비어 있으면 슬롯 자체를 삭제한다. */
export function removeOrClearConsistencySlot(slots: readonly ConsistencyAssetSlot[], slotId: string): RemoveOrClearConsistencySlotResult {
  const target = slots.find((slot) => slot.id === slotId);
  if (!target) return { slots: [...slots], action: "not-found", targetSlotId: slotId };
  return hasImage(target.imageDataUrl)
    ? { slots: slots.map((s) => (s.id === slotId ? { ...s, imageDataUrl: null } : s)), action: "cleared-image", targetSlotId: slotId }
    : { slots: slots.filter((s) => s.id !== slotId), action: "deleted-slot", targetSlotId: slotId };
}

/** 다른 프로젝트의 일관성 슬롯을 가져와 빈 슬롯만 채우고 이미 채워진 슬롯은 건너뛴다. */
export function importCrossProjectConsistencySlots(
  currentSlots: readonly ConsistencyAssetSlot[], externalSlots: readonly ConsistencyAssetSlot[], options?: { readonly appendNew?: boolean },
): ImportConsistencySlotsResult {
  const appendNew = options?.appendNew ?? true;
  const next = currentSlots.map((slot) => ({ ...slot, referencedCutIds: [...slot.referencedCutIds] }));
  const indexByKey = new Map<string, number>(); const usedIds = new Set<string>();
  next.forEach((slot, idx) => { indexByKey.set(slotKey(slot.category, slot.name), idx); usedIds.add(slot.id); });
  let filledCount = 0; let skippedCount = 0; let addedCount = 0;
  for (const ext of externalSlots) {
    const key = slotKey(ext.category, ext.name); const matchIdx = indexByKey.get(key);
    if (matchIdx !== undefined) {
      const cur = next[matchIdx]!;
      if (!hasImage(cur.imageDataUrl) && hasImage(ext.imageDataUrl)) { next[matchIdx] = { ...cur, imageDataUrl: ext.imageDataUrl, sourceProjectId: ext.sourceProjectId ?? cur.sourceProjectId }; filledCount += 1; }
      else skippedCount += 1;
      continue;
    }
    if (!appendNew) { skippedCount += 1; continue; }
    let newId = ext.id; let suffix = 2; while (usedIds.has(newId)) newId = `${ext.id}-imported-${suffix++}`;
    usedIds.add(newId); indexByKey.set(key, next.length); next.push({ ...ext, id: newId, referencedCutIds: [] }); addedCount += 1;
  }
  return { slots: next, filledCount, skippedCount, addedCount };
}

export const MAX_CONSISTENCY_ARCHIVE_BYTES = 12 * 1024 * 1024;
const MAX_CONSISTENCY_IMAGE_LENGTH = 2 * 1024 * 1024;
const CONSISTENCY_ARCHIVE_SCHEMA = "toonstudio.consistency-assets.v1";

function readConsistencyPngDataUrl(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || value.length > MAX_CONSISTENCY_IMAGE_LENGTH
    || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    throw new Error("소재 이미지는 크기 제한 내의 PNG만 가져올 수 있어요.");
  }
  const data = value.slice("data:image/png;base64,".length);
  if (data.length % 4 !== 0 || data.length < 32) throw new Error("PNG 소재 데이터가 올바르지 않아요.");
  const header = atob(data.slice(0, 32));
  if (header.slice(0, 8) !== "\x89PNG\r\n\x1a\n" || header.slice(12, 16) !== "IHDR") {
    throw new Error("실제 PNG 소재가 아니에요.");
  }
  const u32 = (i: number) => header.charCodeAt(i) * 2 ** 24 + header.charCodeAt(i + 1) * 2 ** 16
    + header.charCodeAt(i + 2) * 256 + header.charCodeAt(i + 3);
  const width = u32(16), height = u32(20);
  assertCutDimensions(width, height);
  if (width * height > 4_194_304) throw new RangeError("소재 PNG는 최대 419만 픽셀까지 지원해요.");
  return value;
}

export function parseConsistencyAssetsArchive(source: string): ConsistencyAssetSlot[] {
  if (source.length > MAX_CONSISTENCY_ARCHIVE_BYTES || new TextEncoder().encode(source).byteLength > MAX_CONSISTENCY_ARCHIVE_BYTES) {
    throw new Error("소재 파일은 최대 12MB까지 가져올 수 있어요.");
  }
  const root: unknown = JSON.parse(source);
  if (!root || typeof root !== "object" || !("schema" in root) || root.schema !== CONSISTENCY_ARCHIVE_SCHEMA
    || !("slots" in root) || !Array.isArray(root.slots) || root.slots.length > 60) {
    throw new Error("툰스튜디오 소재 내보내기 파일(.json)을 선택해 주세요.");
  }
  const ids = new Set<string>();
  return root.slots.map((value: unknown): ConsistencyAssetSlot => {
    if (!value || typeof value !== "object") throw new Error("소재 항목이 올바르지 않아요.");
    const row = value as Record<string, unknown>;
    const field = (key: string, max: number): string => {
      const v = row[key];
      if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error("소재 이름 또는 정본 정보가 올바르지 않아요.");
      return v;
    };
    const id = field("id", 160);
    if (ids.has(id)) throw new Error("소재 ID가 중복됐어요.");
    ids.add(id);
    const category = row.category;
    if (category !== "character" && category !== "background" && category !== "prop") throw new Error("소재 분류가 올바르지 않아요.");
    if (typeof row.descriptionKo !== "string" || row.descriptionKo.length > 2000) throw new Error("소재 설명이 올바르지 않아요.");
    const imageDataUrl = readConsistencyPngDataUrl(row.imageDataUrl);
    return { id, category, name: field("name", 160), descriptionKo: row.descriptionKo, imageDataUrl,
      referencedCutIds: [], ...(row.sourceProjectId === undefined ? {} : { sourceProjectId: field("sourceProjectId", 160) }) };
  });
}

export function serializeConsistencyAssetsArchive(slots: readonly ConsistencyAssetSlot[]): string {
  const source = JSON.stringify({ schema: CONSISTENCY_ARCHIVE_SCHEMA, slots: slots.map(({ referencedCutIds: _refs, ...slot }) => slot) });
  parseConsistencyAssetsArchive(source);
  return source;
}

/** 특정 컷에 대한 자산 슬롯 참조 연결을 토글한다. */
export function toggleCutAssetReference(slots: readonly ConsistencyAssetSlot[], slotId: string, cutId: string): ConsistencyAssetSlot[] {
  return slots.map((s) => s.id !== slotId ? s : { ...s, referencedCutIds: s.referencedCutIds.includes(cutId) ? s.referencedCutIds.filter((id) => id !== cutId) : [...s.referencedCutIds, cutId] });
}

/** 특정 컷이 참조 중인 일관성 자산 수를 카테고리별로 집계한다. */
export function countCutReferencedAssets(slots: readonly ConsistencyAssetSlot[], cutId: string): CutReferencedAssetCount {
  let character = 0; let background = 0; let prop = 0; let missingImageCount = 0;
  for (const s of slots) {
    if (!s.referencedCutIds.includes(cutId)) continue;
    if (s.category === "character") character += 1; else if (s.category === "background") background += 1; else prop += 1;
    if (!hasImage(s.imageDataUrl)) missingImageCount += 1;
  }
  return { total: character + background + prop, character, background, prop, missingImageCount };
}

function putPx(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb, alpha = 255): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height || alpha <= 0) return;
  const i = (y * buf.width + x) * 4;
  buf.data[i] = rgb.r; buf.data[i + 1] = rgb.g; buf.data[i + 2] = rgb.b; buf.data[i + 3] = Math.max(buf.data[i + 3]!, alpha);
}

function drawInkSeg(buf: CutRgbaBuffer, x0: number, y0: number, x1: number, y1: number, thick: number, ink: CutRgb): void {
  const half = Math.max(0.6, thick * 0.5); const dx = x1 - x0; const dy = y1 - y0; const lenSq = dx * dx + dy * dy;
  for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1)); y <= Math.min(buf.height - 1, Math.ceil(Math.max(y0, y1) + half + 1)); y += 1) {
    for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1)); x <= Math.min(buf.width - 1, Math.ceil(Math.max(x0, x1) + half + 1)); x += 1) {
      const t = lenSq > 0 ? clamp01(((x - x0) * dx + (y - y0) * dy) / lenSq) : 0;
      const d = Math.hypot(x - (x0 + dx * t), y - (y0 + dy * t));
      if (d <= half + 0.45) putPx(buf, x, y, ink, Math.round(clamp01((half + 0.55 - d) / 0.7) * 255));
    }
  }
}

function drawPairedEllipse(flat: CutRgbaBuffer, line: CutRgbaBuffer, cx: number, cy: number, rx: number, ry: number, fill: CutRgb, ink: CutRgb, w: number): void {
  const srx = Math.max(1, rx); const sry = Math.max(1, ry);
  for (let y = Math.max(0, Math.floor(cy - sry - 1)); y <= Math.min(flat.height - 1, Math.ceil(cy + sry + 1)); y += 1)
    for (let x = Math.max(0, Math.floor(cx - srx - 1)); x <= Math.min(flat.width - 1, Math.ceil(cx + srx + 1)); x += 1)
      if (((x - cx) / srx) ** 2 + ((y - cy) / sry) ** 2 <= 1) putPx(flat, x, y, fill, 255);
  const steps = Math.max(24, Math.ceil(2 * Math.PI * Math.max(srx, sry) * 0.7));
  let px = cx + srx; let py = cy;
  for (let s = 1; s <= steps; s += 1) {
    const a = (s / steps) * Math.PI * 2; const nx = cx + Math.cos(a) * srx; const ny = cy + Math.sin(a) * sry;
    drawInkSeg(line, px, py, nx, ny, w, ink); px = nx; py = ny;
  }
}

function drawPairedTrap(flat: CutRgbaBuffer, line: CutRgbaBuffer, ty: number, by: number, tcx: number, bcx: number, thw: number, bhw: number, fill: CutRgb, ink: CutRgb, w: number): void {
  const h = Math.max(1, by - ty);
  for (let y = Math.max(0, Math.floor(ty)); y <= Math.min(flat.height - 1, Math.ceil(by)); y += 1) {
    const t = clamp01((y - ty) / h); const cx = tcx + (bcx - tcx) * t; const hw = thw + (bhw - thw) * t;
    for (let x = Math.max(0, Math.floor(cx - hw)); x <= Math.min(flat.width - 1, Math.ceil(cx + hw)); x += 1) putPx(flat, x, y, fill, 255);
  }
  drawInkSeg(line, tcx - thw, ty, tcx + thw, ty, w, ink); drawInkSeg(line, tcx + thw, ty, bcx + bhw, by, w, ink);
  drawInkSeg(line, bcx + bhw, by, bcx - bhw, by, w, ink); drawInkSeg(line, bcx - bhw, by, tcx - thw, ty, w, ink);
}

function renderPairedAngleCell(angleId: CharacterSheetAngleId, width: number, height: number, p: Required<CutCharacterPalette>) {
  const line = createCutRgbaBuffer(width, height); const flat = createCutRgbaBuffer(width, height);
  const hair = parseHexRgb(p.hair); const skin = parseHexRgb(p.skin); const primary = parseHexRgb(p.primaryOutfit);
  const secondary = parseHexRgb(p.secondaryOutfit); const accent = parseHexRgb(p.accent); const ink = parseHexRgb(p.inkColor);
  const w = Math.max(1.2, Math.min(2.6, Math.min(width, height) * 0.015)); const cx = width * 0.5;
  const closeup = angleId === "emotion-closeup"; const u = closeup ? Math.min(width * 0.42, height * 0.36) : (height * 0.84) / 7.2;
  const hy = closeup ? height * 0.36 : height * 0.14; const sx = angleId === "side-back" ? 0.68 : angleId === "three-quarter-dialogue" ? 0.88 : 1;
  const shift = angleId === "action-pose" ? u * 0.22 : angleId === "three-quarter-dialogue" ? u * 0.08 : 0;
  if (!closeup) {
    const spread = angleId === "action-pose" ? u * 0.65 : angleId === "side-back" ? u * 0.12 : u * 0.28;
    const armLift = angleId === "action-pose" ? -u * 0.9 : angleId === "three-quarter-dialogue" ? -u * 0.3 : 0;
    drawPairedTrap(flat, line, hy + u * 3.4, hy + u * 6.0, cx - spread * 0.5, cx - spread, u * 0.18 * sx, u * 0.14 * sx, secondary, ink, w);
    drawPairedTrap(flat, line, hy + u * 3.4, hy + u * 6.0, cx + spread * 0.5, cx + spread, u * 0.18 * sx, u * 0.14 * sx, secondary, ink, w);
    drawPairedTrap(flat, line, hy + u * 1.15, hy + u * 3.1 + armLift, cx - u * 0.72 * sx, cx - u * (angleId === "action-pose" ? 1.35 : 0.85) * sx, u * 0.14, u * 0.11, secondary, ink, w);
    drawPairedTrap(flat, line, hy + u * 1.15, hy + u * 3.1, cx + u * 0.72 * sx, cx + u * (angleId === "action-pose" ? 1.25 : 0.85) * sx, u * 0.14, u * 0.11, secondary, ink, w);
    drawPairedTrap(flat, line, hy + u * 1.05, hy + u * 3.55, cx + shift * 0.5, cx - shift * 0.3, u * 0.74 * sx, u * 0.58 * sx, primary, ink, w);
    drawPairedEllipse(flat, line, cx + shift * 0.25, hy + u * 1.65, u * 0.15, u * 0.12, accent, ink, w);
  } else {
    drawPairedTrap(flat, line, hy + u * 0.7, height - 2, cx, cx, u * 0.92, u * 1.15, primary, ink, w);
    drawPairedEllipse(flat, line, cx, hy + u * 0.96, u * 0.18, u * 0.11, accent, ink, w);
  }
  drawPairedTrap(flat, line, hy + u * 0.42, hy + u * 1.1, cx + shift * 0.7, cx + shift * 0.4, u * 0.16, u * 0.19, skin, ink, w);
  drawPairedEllipse(flat, line, cx + shift, hy, u * 0.42 * (angleId === "side-back" ? 0.86 : 1), u * 0.48, skin, ink, w);
  drawPairedEllipse(flat, line, cx + shift, hy - u * 0.14, u * 0.46, u * 0.42, hair, ink, w);
  if (angleId === "side-back") drawPairedEllipse(flat, line, cx + shift, hy + u * 0.12, u * 0.42, u * 0.34, hair, ink, w);
  else {
    const gaze = angleId === "three-quarter-dialogue" ? u * 0.08 : 0;
    drawInkSeg(line, cx + shift - u * 0.2 + gaze, hy + u * 0.05, cx + shift - u * 0.06 + gaze, hy + u * 0.05, w, ink);
    drawInkSeg(line, cx + shift + u * 0.06 + gaze, hy + u * 0.05, cx + shift + u * 0.2 + gaze, hy + u * 0.05, w, ink);
    drawInkSeg(line, cx + shift - u * 0.08 + gaze, hy + u * 0.24, cx + shift + u * 0.08 + gaze, hy + u * 0.24, w * 0.9, ink);
  }
  return { lineartRgba: line, flatColorRgba: flat };
}

/** 5앵글 × (투명 배경 순수 선화 + 선화 없는 밑색) = 10장 레이어와 5×2 미리보기 시트를 로컬 생성한다. */
export function generatePairedCharacterSheetTenPack(input: { readonly characterName: string; readonly palette: Partial<CutCharacterPalette>; readonly width?: number; readonly height?: number }): PairedCharacterSheetTenPackResult {
  const cellWidth = input.width ?? 160; const cellHeight = input.height ?? 220;
  assertCutDimensions(cellWidth, cellHeight); assertCutDimensions(cellWidth * 5, cellHeight * 2);
  const characterName = cleanText(input.characterName, "주인공");
  const resolvedPalette = resolveCharacterPalette(input.palette);
  const previewSheet = createCutRgbaBuffer(cellWidth * 5, cellHeight * 2);
  const pairs: CharacterSheetAnglePair[] = []; const layers: CutProductionLayer[] = [];
  const blit = (src: CutRgbaBuffer, ox: number, oy: number): void => {
    for (let y = 0; y < src.height; y += 1) previewSheet.data.set(src.data.subarray(y * src.width * 4, (y + 1) * src.width * 4), ((oy + y) * previewSheet.width + ox) * 4);
  };
  ANGLE_SPECS.forEach((spec, idx) => {
    const { lineartRgba, flatColorRgba } = renderPairedAngleCell(spec.angleId, cellWidth, cellHeight, resolvedPalette);
    const flatColorLayer: CutProductionLayer = { id: `char-sheet-${spec.angleId}-flat`, name: `${characterName} · ${spec.labelKo} 밑색`, role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba: flatColorRgba, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } };
    const lineartLayer: CutProductionLayer = { id: `char-sheet-${spec.angleId}-lineart`, name: `${characterName} · ${spec.labelKo} 선화`, role: "lineart", folder: CUT_PSD_FOLDERS.characterColor, rgba: lineartRgba, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } };
    pairs.push({ angleId: spec.angleId, labelKo: spec.labelKo, lineartLayer, flatColorLayer });
    layers.push(flatColorLayer, lineartLayer);
    blit(lineartRgba, idx * cellWidth, 0); blit(flatColorRgba, idx * cellWidth, cellHeight);
  });
  return { characterName, cellWidth, cellHeight, resolvedPalette, pairs, layers, previewSheet };
}

function isImageInsideOrClippedToFrame(el: ImageEl, frame: FrameEl): boolean {
  if (el.hidden || el.adjustmentLayer) return false;
  if (el.frameClipId && !el.noClip) return el.frameClipId === frame.id;
  const ow = Math.min(el.x + el.width, frame.x + frame.width) - Math.max(el.x, frame.x);
  const oh = Math.min(el.y + el.height, frame.y + frame.height) - Math.max(el.y, frame.y);
  return ow > 0 && oh > 0 && (ow * oh) / Math.max(1, Math.min(el.width * el.height, frame.width * frame.height)) >= 0.15;
}

/** 이미 이미지가 채워진 컷을 건너뛰고, 빈 참조 슬롯 선행 생성 + 빈 컷 동시 배치 큐를 계획한다. */
export function planEmptyCutBatchQueue(input: EmptyCutBatchQueueInput): EmptyCutBatchQueuePlan {
  const maxConcurrency = Math.max(1, Math.min(12, Math.floor(input.maxConcurrency ?? 3)));
  const images = input.elements.filter((el): el is ImageEl => el.type === "image");
  const skippedFilledFrameIds: string[] = []; const queuedEmptyFrameIds: string[] = [];
  const allFrameIds = new Set(input.frames.map((frame) => frame.id)); const emptyAliasCutIds = new Set<string>();
  input.frames.forEach((frame, idx) => {
    if (images.some((img) => isImageInsideOrClippedToFrame(img, frame))) skippedFilledFrameIds.push(frame.id);
    else { queuedEmptyFrameIds.push(frame.id); emptyAliasCutIds.add(`cut-${idx + 1}`); }
  });
  const emptyFrameSet = new Set(queuedEmptyFrameIds); const preGenerateMissingSlotIds: string[] = [];
  for (const slot of input.slots) {
    if (hasImage(slot.imageDataUrl) || slot.referencedCutIds.length === 0) continue;
    const usesDirect = slot.referencedCutIds.some((id) => allFrameIds.has(id));
    if (usesDirect ? slot.referencedCutIds.some((id) => emptyFrameSet.has(id)) : slot.referencedCutIds.some((id) => emptyAliasCutIds.has(id))) preGenerateMissingSlotIds.push(slot.id);
  }
  const batches: string[][] = [];
  for (let i = 0; i < queuedEmptyFrameIds.length; i += maxConcurrency) batches.push(queuedEmptyFrameIds.slice(i, i + maxConcurrency));
  return { preGenerateMissingSlotIds, skippedFilledFrameIds, queuedEmptyFrameIds, batches, maxConcurrency };
}

/** 앞·뒤 컷 문맥과 포맷에 맞춰 빈 컷 또는 브리지 컷 장면 제안 3건을 반환한다. */
export function recommendEmptyOrBridgeCutScenes(input: { readonly prevSummaryKo?: string; readonly nextSummaryKo?: string; readonly format: ScriptWorkbenchFormatId }): readonly [BridgeCutSceneProposal, BridgeCutSceneProposal, BridgeCutSceneProposal] {
  const fmt = SCRIPT_WORKBENCH_FORMATS[input.format];
  const prev = (input.prevSummaryKo ?? "").trim(); const next = (input.nextSummaryKo ?? "").trim();
  const tense = /비|밤|어둠|충격|추격|비밀|대치|위험/u.test(`${prev} ${next}`);
  if (prev && next) {
    return [
      { id: "bridge-reaction-closeup", titleKo: "감정 반응 클로즈업", shotType: "closeup", actionSummaryKo: `앞선 장면("${prev}") 직후 숨을 고르며 시선을 다음 행동("${next}") 쪽으로 돌린다.`, dialogueSeedKo: tense ? "…지금 움직이지 않으면 늦어." : "잠깐만, 방금 그 말 다시 해 줄래?", reasonKo: "앞·뒤 컷 사이의 감정 낙차를 자연스럽게 이어 주는 반응 컷이에요." },
      { id: "bridge-prop-insert", titleKo: "핵심 소품·환경 인서트", shotType: "insert", actionSummaryKo: `손끝에 쥔 소품과 주변 빛 변화를 짧게 비추어 "${next}" 전개로 시선을 유도한다.`, dialogueSeedKo: "", reasonKo: "공간·시간 전환을 대사 없이 압축해 전달하는 브리지 컷이에요." },
      { id: "bridge-tempo-wide", titleKo: `${fmt.labelKo} 여백 전환 컷`, shotType: tense ? "over-shoulder" : "wide", actionSummaryKo: `인물 간 거리와 배경 동선을 한 프레임에 담아 "${next}"의 구도를 미리 연다.`, dialogueSeedKo: tense ? "여기서부터는 각자 판단해야 해." : "먼저 걸어가, 곧 따라갈게.", reasonKo: `${fmt.labelKo}(${fmt.aspectRatio}) 호흡에 맞춰 시선 속도를 조절하는 전환 컷이에요.` },
    ];
  }
  const anchor = prev || next; const isLeadIn = !prev && Boolean(next);
  return [
    { id: "empty-establishing-open", titleKo: isLeadIn ? "선행 공간 설정 컷" : "오프닝 공간 설정 컷", shotType: "wide", actionSummaryKo: anchor ? `"${anchor}" 장면이 펼쳐질 공간의 시간대와 공기를 한눈에 보여 준다.` : `${fmt.labelKo} 첫 인상을 여는 배경 전경과 주요 동선을 제시한다.`, dialogueSeedKo: tense ? "아직 아무도 눈치채지 못했다." : "오늘따라 유난히 조용한 아침이다.", reasonKo: "독자가 공간과 분위기를 즉시 파악하도록 돕는 기준 컷이에요." },
    { id: "empty-character-focus", titleKo: "인물 시선 포커스 컷", shotType: "closeup", actionSummaryKo: anchor ? `"${anchor}" 흐름에 맞춘 주인공의 표정 변화와 시선 방향을 강조한다.` : "주인공의 현재 감정을 정면 반측면 클로즈업으로 각인한다.", dialogueSeedKo: tense ? "이번엔 내가 먼저 움직인다." : "일단 직접 확인해 봐야겠어.", reasonKo: "캐릭터 몰입도와 감정선을 빠르게 끌어올리는 중심 컷이에요." },
    { id: "empty-detail-hook", titleKo: "단서 소품 훅 컷", shotType: "insert", actionSummaryKo: anchor ? `"${anchor}" 장면과 연결되는 핵심 소품 하나를 화면 중앙에 크게 포착한다.` : "다음 컷으로 궁금증을 넘기는 소품·손동작 디테일을 강조한다.", dialogueSeedKo: "", reasonKo: "짧은 정보 밀도로 다음 컷 전환 동기를 만드는 훅 컷이에요." },
  ];
}
