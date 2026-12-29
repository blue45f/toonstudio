import type { BubbleEl, El, FrameEl } from "../studio-element-model";
import type { ScenarioBeatType } from "../studio-story-beats";
import { inferCutMoodFromDialogue, type CutForegroundFxStyle } from "./cut-foreground-fx-and-batch";
import type { CutLightingMood, CutPosePreset } from "./cut-production-types";

export type SceneCutRole =
  | "establishing" | "two-shot" | "eye-closeup" | "silence-gap" | "action-entry"
  | "dialogue-ping" | "dialogue-pong" | "action-strike" | "tilt-finish";
export type SceneCameraShot =
  | "wide" | "two-shot" | "closeup" | "negative-space"
  | "low-angle" | "high-angle" | "dutch-tilt" | "over-shoulder";
export type SceneTone = "noir-rain" | "romance" | "action-chase" | "sunset-drama" | "daily-calm";

export interface SceneCutBlueprint {
  readonly frameId: string; readonly index: number; readonly role: SceneCutRole; readonly roleLabelKo: string;
  readonly pose: CutPosePreset; readonly mood: CutLightingMood; readonly fxStyle: CutForegroundFxStyle;
  readonly horizonYRatio: number; readonly vanishingXRatio: number; readonly gutterBeforePx: number;
  readonly cameraShot: SceneCameraShot; readonly cameraHintKo: string;
  readonly dialogueSeed?: string; readonly dutchAngleDeg?: number;
}
export interface ComposeFiveCutSceneInput {
  readonly briefText: string; readonly canvasW: number; readonly startY: number;
  readonly frameWidth?: number; readonly includeDialogueSeed?: boolean;
}
export interface ComposeFiveCutSceneResult {
  readonly sceneTone: SceneTone; readonly frames: FrameEl[];
  readonly blueprints: readonly SceneCutBlueprint[]; readonly totalHeightPx: number;
}
export interface DialoguePingPongLine { readonly speaker: string; readonly text: string }
export interface ComposeDialoguePingPongInput {
  readonly lines: readonly DialoguePingPongLine[]; readonly canvasW: number; readonly startY: number;
}
export interface DialoguePingPongBlueprint extends SceneCutBlueprint {
  readonly speaker: string; readonly gazeDirection: "left-to-right" | "right-to-left";
  readonly bubbleId: string; readonly bubbleVariant: "speech" | "shout" | "thought";
}
export interface ComposeDialoguePingPongResult {
  readonly frames: FrameEl[]; readonly bubbles: BubbleEl[];
  readonly blueprints: readonly DialoguePingPongBlueprint[]; readonly totalHeightPx: number;
}
export interface ProposeNextCutBranchesInput {
  readonly elements: readonly El[]; readonly activeFrameId: string | null;
  readonly currentPose: CutPosePreset; readonly currentMood: CutLightingMood;
}
export interface NextCutBranchProposal {
  readonly id: "emotion-closeup" | "reverse-shot" | "tempo-shift";
  readonly kindLabelKo: "감정 클로즈업" | "시점 반전 (리버스 샷)" | "템포 전환 (장소·여백)";
  readonly pose: CutPosePreset; readonly mood: CutLightingMood; readonly fxStyle: CutForegroundFxStyle;
  readonly cameraShot: SceneCameraShot; readonly cameraHintKo: string;
  readonly suggestedGutterPx: number; readonly suggestedHeightRatio: number; readonly reasonKo: string;
}
export interface SplitCutActionSequenceInput {
  readonly sourceFrame: FrameEl; readonly canvasW: number; readonly mood: CutLightingMood; readonly basePose: CutPosePreset;
}
export interface SplitCutActionSequenceResult {
  readonly frames: [FrameEl, FrameEl, FrameEl];
  readonly blueprints: readonly [SceneCutBlueprint, SceneCutBlueprint, SceneCutBlueprint];
  readonly totalHeightPx: number;
}
export interface KillerCutCandidate {
  readonly frameId: string; readonly score: number; readonly isKiller: boolean;
  readonly reasonKo: string; readonly suggestedDutchAngleDeg: number;
}

const RAIN_NIGHT_RE = /(비|빗|우산|밤|새벽|옥상|어둠|골목|그림자|대치|비밀|미스터리)/u;
const EXPLICIT_ACTION_RE = /(액션|추격|격투|타격|폭발|돌격|싸움|도약|!{2})/u;
const ACTION_RE = /(액션|추격|격투|타격|폭발|돌격|싸움|도약|달려|피해|막아|멈춰|공격|쾅|퍽|빠악|충격|번쩍|!{2})/u;
const ROMANCE_RE = /(로맨스|좋아|설레|두근|사랑|고백|웃|따뜻|꽃|약속|심장)/u;
const SUNSET_RE = /(노을|저녁|해질녘|석양|황혼|작별|헤어)/u;
const TWIST_RE = /(반전|배신|진실|거짓|설마|누구|죽음|위험|\?!)/u;
const THOUGHT_RE = /(^\s*\(.*\)\s*$|속으로|생각|혼잣말|…|\.{3})/u;
const SHOUT_RE = /(!|\?!|악|그만|멈춰|피해|달려|가자)/u;

const FRAME_STROKE = "#1E1C24", SAFE_MARGIN = 20, ACTION_GUTTER = 24, SILENCE_GUTTER = 180, DEFAULT_GUTTER = 72;
const DUTCH_ANGLES = [-2.6, 2.8, -2.1, 2.4] as const;

interface ToneProfile {
  readonly baseMood: CutLightingMood; readonly tensionMood: CutLightingMood;
  readonly baseFx: CutForegroundFxStyle; readonly peakFx: CutForegroundFxStyle;
  readonly bgColor: string; readonly silenceGutter: number; readonly actionGutter: number; readonly midGutter: number;
  readonly climaxPose: CutPosePreset; readonly seeds: readonly [string, string, string, string, string];
  readonly actionLabel: string; readonly dutchDeg: number;
}

const TONE_PROFILES: Readonly<Record<SceneTone, ToneProfile>> = {
  "noir-rain": {
    baseMood: "cool-night", tensionMood: "dramatic-rim", baseFx: "tension-vignette-ink", peakFx: "action-speedlines",
    bgColor: "#E8ECF2", silenceGutter: 192, actionGutter: 26, midGutter: 54, climaxPose: "action-leap",
    seeds: ["빗소리만 옥상을 가득 채운다.", "기다린 건 네 쪽이었나.", "눈빛이 흔들린 찰나.", "…", "먼저 움직인 건 그였다!"],
    actionLabel: "액션 돌입", dutchDeg: -2.4,
  },
  "action-chase": {
    baseMood: "dramatic-rim", tensionMood: "dramatic-rim", baseFx: "action-speedlines", peakFx: "action-speedlines",
    bgColor: "#ECE9E6", silenceGutter: 152, actionGutter: 20, midGutter: 36, climaxPose: "action-leap",
    seeds: ["숨 돌릴 틈이 없다.", "막다른 길까지 몰렸다!", "발끝에 힘을 모은다.", "…", "뚫고 지나간다!"],
    actionLabel: "액션 돌입", dutchDeg: -2.8,
  },
  romance: {
    baseMood: "soft-romance", tensionMood: "soft-romance", baseFx: "romance-bokeh-petals", peakFx: "romance-bokeh-petals",
    bgColor: "#FAF2F4", silenceGutter: 132, actionGutter: 44, midGutter: 64, climaxPose: "walking",
    seeds: ["늦은 오후의 공기가 부드럽다.", "오늘 꼭 하고 싶은 말이 있었어.", "시선이 멈춘 순간.", "…", "한 걸음 더 가까이 다가섰다."],
    actionLabel: "감정 돌입", dutchDeg: 0,
  },
  "sunset-drama": {
    baseMood: "warm-sunset", tensionMood: "dramatic-rim", baseFx: "calm-sunbeam", peakFx: "tension-vignette-ink",
    bgColor: "#F8F0E6", silenceGutter: 148, actionGutter: 40, midGutter: 60, climaxPose: "walking",
    seeds: ["길게 늘어진 그림자가 겹친다.", "이제 돌아가야 할 시간이야.", "목 끝까지 차오른 한마디.", "…", "등을 돌리기 전 마지막 시선."],
    actionLabel: "전환 돌입", dutchDeg: 1.8,
  },
  "daily-calm": {
    baseMood: "neutral-day", tensionMood: "neutral-day", baseFx: "calm-sunbeam", peakFx: "none",
    bgColor: "#F4F3EE", silenceGutter: 96, actionGutter: 56, midGutter: 62, climaxPose: "walking",
    seeds: ["평소와 다름없는 아침이다.", "오늘 일정부터 확인해 볼까.", "잠깐 눈에 걸린 메모.", "…", "문밖으로 발걸음을 옮겼다."],
    actionLabel: "장면 전환", dutchDeg: 0,
  },
};

const clamp = (v: number, min: number, max: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min);

function classifySceneTone(briefText: string): SceneTone {
  const clean = briefText.trim();
  if (!clean) return "daily-calm";
  if (EXPLICIT_ACTION_RE.test(clean)) return "action-chase";
  if (RAIN_NIGHT_RE.test(clean)) return "noir-rain";
  if (ROMANCE_RE.test(clean)) return "romance";
  if (SUNSET_RE.test(clean)) return "sunset-drama";
  return ACTION_RE.test(clean) ? "action-chase" : "daily-calm";
}

/** 프레임 로컬 좌표계에서 [-3°, 3°] 더치 앵글 기울기를 가진 볼록 사각형 points를 생성한다. */
export function buildDutchFramePoints(width: number, height: number, angleDeg: number): number[] {
  const deg = clamp(angleDeg, -3, 3);
  const offset = deg === 0 ? 0 : Math.min(Math.round(height * 0.14), Math.max(4, Math.round(Math.tan((Math.abs(deg) * Math.PI) / 180) * width)));
  return deg >= 0 ? [0, 0, width, offset, width, height, 0, height - offset] : [0, offset, width, 0, width, height - offset, 0, height];
}

function getElementCenter(el: El): { readonly cx: number; readonly cy: number } {
  if (el.type === "draw") {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < el.points.length; i += 2) {
      const px = el.points[i]!, py = el.points[i + 1]!;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
      minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    return Number.isFinite(minX) ? { cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 } : { cx: 0, cy: 0 };
  }
  if (el.type === "sticker") return { cx: el.x, cy: el.y };
  if (el.type === "text") return { cx: el.x + (el.width ?? 120) * 0.5, cy: el.y + (el.fontSize ?? 24) * 0.6 };
  return { cx: el.x + el.width * 0.5, cy: el.y + el.height * 0.5 };
}

function findContainingFrame(el: El, frames: readonly FrameEl[]): FrameEl | undefined {
  if (el.type === "frame") return undefined;
  if (el.frameClipId) {
    const pinned = frames.find((f) => f.id === el.frameClipId);
    if (pinned) return pinned;
  }
  const { cx, cy } = getElementCenter(el);
  let best: FrameEl | undefined;
  let bestArea = Infinity;
  for (const frame of frames) {
    if (cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height) {
      const area = frame.width * frame.height;
      if (area < bestArea) { best = frame; bestArea = area; }
    }
  }
  return best;
}

function shiftElementY(el: El, dy: number): El {
  if (dy === 0) return el;
  if (el.type === "draw") return { ...el, points: el.points.map((v, i) => (i % 2 === 1 ? v + dy : v)) };
  if (el.type === "bubble") {
    return {
      ...el,
      y: el.y + dy,
      ...(el.tailAnchorPoint ? { tailAnchorPoint: { ...el.tailAnchorPoint, y: el.tailAnchorPoint.y + dy } } : {}),
      ...(el.extraTailAnchorPoints ? { extraTailAnchorPoints: el.extraTailAnchorPoints.map((pt) => ({ ...pt, y: pt.y + dy })) } : {}),
    };
  }
  return { ...el, y: el.y + dy };
}

function estimateBubbleBox(text: string, maxW: number): { readonly width: number; readonly height: number } {
  const fontSize = 20;
  const rows = text.split(/\r?\n/u);
  const maxRowUnits = Math.max(1, ...rows.map((row) => Array.from(row).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 127 ? 0.92 : 0.56), 0)));
  const width = Math.round(clamp(Math.ceil(maxRowUnits * fontSize) + 44, Math.min(136, maxW), maxW));
  const unitsPerLine = Math.max(1, Math.max(60, width - 44) / fontSize);
  const lines = rows.reduce((sum, row) => {
    const u = Array.from(row).reduce((s, ch) => s + (ch.charCodeAt(0) > 127 ? 0.92 : 0.56), 0);
    return sum + Math.max(1, Math.ceil(u / unitsPerLine));
  }, 0);
  return { width, height: Math.max(64, Math.round(lines * fontSize * 1.32 + 32)) };
}

/** 한 줄 상황 설명을 원경→투샷→눈 클로즈업→침묵 여백→돌입 5컷 씬과 연출 설계표로 편성한다. */
export function composeFiveCutSceneFromBrief(input: ComposeFiveCutSceneInput): ComposeFiveCutSceneResult {
  const sceneTone = classifySceneTone(input.briefText);
  const p = TONE_PROFILES[sceneTone];
  const safeCanvasW = Math.max(240, Math.round(input.canvasW));
  const width = Math.round(clamp(input.frameWidth ?? safeCanvasW - 80, 180, safeCanvasW));
  const x = Math.round((safeCanvasW - width) / 2);
  const includeSeeds = input.includeDialogueSeed !== false;
  const summary = input.briefText.trim() || "기본 5컷 장면";

  const specs: readonly {
    role: SceneCutRole; label: string; beat: ScenarioBeatType; pose: CutPosePreset; mood: CutLightingMood;
    fx: CutForegroundFxStyle; h: number; hy: number; vx: number; gap: number; shot: SceneCameraShot;
    hint: string; sw: number; dash?: "dashed"; deg: number;
  }[] = [
    { role: "establishing", label: "원경 설정샷", beat: "setup", pose: "standing-front", mood: p.baseMood, fx: p.baseFx, h: 440, hy: 0.62, vx: 0.5, gap: 0, shot: "wide", hint: "배경 구조와 날씨를 넓게 잡아 공간감 형성", sw: 2, deg: 0 },
    { role: "two-shot", label: "대치 투샷", beat: "inciting", pose: "three-quarter", mood: p.baseMood, fx: p.baseFx, h: 380, hy: 0.5, vx: 0.46, gap: p.midGutter, shot: "two-shot", hint: "인물 간 거리와 시선 축을 좌우로 고정", sw: 2.5, deg: 0 },
    { role: "eye-closeup", label: "눈 클로즈업", beat: "escalation", pose: "close-up-bust", mood: p.tensionMood, fx: p.baseFx, h: 260, hy: 0.44, vx: 0.52, gap: Math.max(24, Math.round(p.midGutter * 0.72)), shot: "closeup", hint: "동공과 표정 미세 변화에 시선 집중", sw: 3, deg: 0 },
    { role: "silence-gap", label: "침묵 여백", beat: "turn", pose: "standing-front", mood: p.baseMood, fx: "none", h: 220, hy: 0.68, vx: 0.5, gap: p.silenceGutter, shot: "negative-space", hint: "대사를 비워 긴장 직전 정적 호흡 확보", sw: 1.5, dash: "dashed", deg: 0 },
    { role: "action-entry", label: p.actionLabel, beat: "climax", pose: p.climaxPose, mood: p.tensionMood, fx: p.peakFx, h: 480, hy: 0.34, vx: 0.58, gap: p.actionGutter, shot: p.dutchDeg !== 0 ? "dutch-tilt" : "low-angle", hint: "좁은 거터 직후 낮은 시점으로 운동감 강조", sw: 3.5, deg: p.dutchDeg },
  ];

  const frames: FrameEl[] = [];
  const blueprints: SceneCutBlueprint[] = [];
  let cursorY = Math.round(input.startY);
  specs.forEach((s, index) => {
    cursorY += s.gap;
    const frameId = `director-cut-${index + 1}`;
    const seed = includeSeeds ? p.seeds[index] : undefined;
    frames.push({
      id: frameId, type: "frame", x, y: cursorY, width, height: s.h, bgColor: p.bgColor, stroke: FRAME_STROKE, strokeWidth: s.sw,
      ...(s.dash ? { dashStyle: s.dash } : {}),
      ...(s.deg !== 0 ? { points: buildDutchFramePoints(width, s.h, s.deg) } : {}),
      storyBeat: { type: s.beat, summary: `${summary} · ${s.label}` },
    });
    blueprints.push({
      frameId, index, role: s.role, roleLabelKo: s.label, pose: s.pose, mood: s.mood, fxStyle: s.fx,
      horizonYRatio: s.hy, vanishingXRatio: s.vx, gutterBeforePx: s.gap, cameraShot: s.shot, cameraHintKo: s.hint,
      ...(seed !== undefined ? { dialogueSeed: seed } : {}),
      ...(s.deg !== 0 ? { dutchAngleDeg: s.deg } : {}),
    });
    cursorY += s.h;
  });
  return { sceneTone, frames, blueprints, totalHeightPx: cursorY - Math.round(input.startY) };
}

/** 대사 목록을 180도 시선 법칙(A 좌→우 / B 우→좌)과 안전 여백을 지키는 핑퐁 컷·말풍선으로 분할한다. */
export function composeDialoguePingPongCuts(input: ComposeDialoguePingPongInput): ComposeDialoguePingPongResult {
  const validLines = input.lines.map((l) => ({ speaker: l.speaker.trim() || "화자", text: l.text.trim() })).filter((l) => l.text.length > 0);
  if (validLines.length === 0) return { frames: [], bubbles: [], blueprints: [], totalHeightPx: 0 };

  const safeCanvasW = Math.max(200, Math.round(input.canvasW));
  const frameW = Math.round(clamp(safeCanvasW - 80, Math.min(200, safeCanvasW), Math.min(720, safeCanvasW)));
  const frameX = Math.round((safeCanvasW - frameW) / 2);
  const maxBubbleW = Math.max(120, Math.min(Math.round(frameW * 0.58), frameW - SAFE_MARGIN * 2));
  const speakerSides = new Map<string, "left-to-right" | "right-to-left">();
  const frames: FrameEl[] = [];
  const bubbles: BubbleEl[] = [];
  const blueprints: DialoguePingPongBlueprint[] = [];
  let cursorY = Math.round(input.startY);

  validLines.forEach((line, index) => {
    let gaze = speakerSides.get(line.speaker);
    if (!gaze) {
      gaze = speakerSides.size % 2 === 0 ? "left-to-right" : "right-to-left";
      speakerSides.set(line.speaker, gaze);
    }
    const variant: "speech" | "shout" | "thought" = SHOUT_RE.test(line.text) ? "shout" : THOUGHT_RE.test(line.text) ? "thought" : "speech";
    const gutter = index === 0 ? 0 : variant === "shout" ? 44 : variant === "thought" ? 88 : 64;
    cursorY += gutter;
    const box = estimateBubbleBox(line.text, maxBubbleW);
    const frameH = Math.max(280, box.height + SAFE_MARGIN * 2 + 120);
    const frameId = `dialogue-cut-${index + 1}`;
    const bubbleId = `dialogue-bubble-${index + 1}`;
    const rawX = gaze === "left-to-right" ? frameX + frameW - SAFE_MARGIN - box.width : frameX + SAFE_MARGIN;
    const bubbleX = Math.round(clamp(rawX, frameX + SAFE_MARGIN, frameX + frameW - SAFE_MARGIN - box.width));

    frames.push({
      id: frameId, type: "frame", x: frameX, y: cursorY, width: frameW, height: frameH,
      bgColor: variant === "thought" ? "#F2F4F8" : "#FFFFFF", stroke: FRAME_STROKE, strokeWidth: variant === "shout" ? 3 : 2,
      storyBeat: { type: variant === "shout" ? "escalation" : "setup", summary: `${line.speaker}: ${line.text}` },
    });
    bubbles.push({
      id: bubbleId, type: "bubble", variant, text: line.text, x: bubbleX, y: cursorY + SAFE_MARGIN,
      width: box.width, height: box.height, fill: "#FFFFFF", textFill: FRAME_STROKE, rotation: 0, fontSize: 20,
      lineHeight: 1.25, tail: gaze === "left-to-right" ? "left" : "right", tailDirection: "bottom", tailXRatio: gaze === "left-to-right" ? 0.28 : 0.72,
    });
    blueprints.push({
      frameId, index, role: gaze === "left-to-right" ? "dialogue-ping" : "dialogue-pong",
      roleLabelKo: gaze === "left-to-right" ? "화자 A 리드 샷" : "화자 B 리버스 샷",
      pose: variant === "shout" ? "close-up-bust" : "seated-dialogue",
      mood: variant === "shout" ? "dramatic-rim" : variant === "thought" ? "cool-night" : "neutral-day",
      fxStyle: variant === "shout" ? "action-speedlines" : variant === "thought" ? "tension-vignette-ink" : "none",
      horizonYRatio: 0.48, vanishingXRatio: gaze === "left-to-right" ? 0.35 : 0.65, gutterBeforePx: gutter,
      cameraShot: "over-shoulder",
      cameraHintKo: gaze === "left-to-right" ? "좌측 화자가 우측을 바라보는 180도 기준선 유지" : "우측 화자가 좌측을 바라보는 대칭 시선 유지",
      dialogueSeed: line.text, speaker: line.speaker, gazeDirection: gaze, bubbleId, bubbleVariant: variant,
    });
    cursorY += frameH;
  });
  return { frames, bubbles, blueprints, totalHeightPx: cursorY - Math.round(input.startY) };
}

/** 활성 컷 대사 무드와 현재 구도를 읽어 다음 컷 3갈래 연출 초안을 제안한다. */
export function proposeNextCutBranches(
  input: ProposeNextCutBranchesInput,
): readonly [NextCutBranchProposal, NextCutBranchProposal, NextCutBranchProposal] {
  const inferred = inferCutMoodFromDialogue(input.elements, input.activeFrameId);
  const mood = inferred.fxStyle !== "none" ? inferred.mood : input.currentMood;
  const reversePose: CutPosePreset = input.currentPose === "standing-front" ? "three-quarter"
    : input.currentPose === "action-leap" ? "standing-front"
      : input.currentPose === "three-quarter" ? "seated-dialogue" : "three-quarter";
  const reverseMood: CutLightingMood = mood === "dramatic-rim" ? "cool-night"
    : mood === "cool-night" ? "dramatic-rim"
      : mood === "neutral-day" ? "warm-sunset" : "neutral-day";

  return [
    {
      id: "emotion-closeup", kindLabelKo: "감정 클로즈업", pose: "close-up-bust",
      mood: input.currentPose === "close-up-bust" ? "dramatic-rim" : mood,
      fxStyle: mood === "soft-romance" ? "romance-bokeh-petals" : mood === "dramatic-rim" ? "action-speedlines" : "tension-vignette-ink",
      cameraShot: "closeup", cameraHintKo: "눈매와 입꼬리를 크게 담아 대사 여운을 붙잡음",
      suggestedGutterPx: 42, suggestedHeightRatio: 0.65, reasonKo: `${inferred.matchedCueKo}에 맞춰 인물 표정으로 시선을 좁힙니다.`,
    },
    {
      id: "reverse-shot", kindLabelKo: "시점 반전 (리버스 샷)", pose: reversePose, mood: reverseMood,
      fxStyle: reverseMood === "dramatic-rim" ? "action-speedlines" : reverseMood === "cool-night" ? "tension-vignette-ink" : "calm-sunbeam",
      cameraShot: "over-shoulder", cameraHintKo: "상대방 어깨 너머로 시점을 뒤집어 반응을 노출",
      suggestedGutterPx: 56, suggestedHeightRatio: 0.9, reasonKo: "현재 시선을 뒤집어 상대의 표정과 거리감을 드러냅니다.",
    },
    {
      id: "tempo-shift", kindLabelKo: "템포 전환 (장소·여백)", pose: input.currentPose === "walking" ? "standing-front" : "walking",
      mood: mood === "dramatic-rim" ? "warm-sunset" : mood === "soft-romance" ? "cool-night" : "neutral-day",
      fxStyle: mood === "soft-romance" ? "none" : "calm-sunbeam",
      cameraShot: "negative-space", cameraHintKo: "긴 흰 거터와 원경 구도로 호흡을 한 박자 늦춤",
      suggestedGutterPx: 168, suggestedHeightRatio: 0.72, reasonKo: "배경 여백으로 장면 호흡을 정리하고 다음 사건으로 넘깁니다.",
    },
  ];
}

/** 단일 컷을 클로즈업→전신 타격→틸트 피니시 3연속 시네마틱 액션 시퀀스로 분할한다. */
export function splitCutIntoThreeActionSequence(input: SplitCutActionSequenceInput): SplitCutActionSequenceResult {
  const safeCanvasW = Math.max(200, Math.round(input.canvasW));
  const width = Math.round(clamp(input.sourceFrame.width, 160, safeCanvasW));
  const x = Math.round(clamp(input.sourceFrame.x, 0, Math.max(0, safeCanvasW - width)));
  const baseH = Math.max(260, Math.round(input.sourceFrame.height));
  const h1 = Math.max(190, Math.round(baseH * 0.44)), h2 = Math.max(300, Math.round(baseH * 0.88)), h3 = Math.max(220, Math.round(baseH * 0.56));
  const y1 = Math.round(input.sourceFrame.y), y2 = y1 + h1 + 22, y3 = y2 + h2 + 26;
  const strikeShot: SceneCameraShot = input.basePose === "action-leap" ? "high-angle" : "low-angle";
  const id = input.sourceFrame.id;

  const f1: FrameEl = { id: `${id}-act-1`, type: "frame", x, y: y1, width, height: h1, bgColor: "#ECEEF4", stroke: FRAME_STROKE, strokeWidth: 3, storyBeat: { type: "escalation", summary: "눈·상반신 클로즈업 림라이트" } };
  const f2: FrameEl = { id: `${id}-act-2`, type: "frame", x, y: y2, width, height: h2, bgColor: "#F6F4F0", stroke: FRAME_STROKE, strokeWidth: 4, points: buildDutchFramePoints(width, h2, -2.5), storyBeat: { type: "climax", summary: "전신 타격 임팩트 프레임" } };
  const f3: FrameEl = { id: `${id}-act-3`, type: "frame", x, y: y3, width, height: h3, bgColor: "#EFECE8", stroke: FRAME_STROKE, strokeWidth: 3, points: buildDutchFramePoints(width, h3, 3), storyBeat: { type: "resolution", summary: "틸트 피니시 잔상 컷" } };
  const b1: SceneCutBlueprint = { frameId: f1.id, index: 0, role: "eye-closeup", roleLabelKo: "눈·상반신 클로즈업", pose: "close-up-bust", mood: "dramatic-rim", fxStyle: "tension-vignette-ink", horizonYRatio: 0.45, vanishingXRatio: 0.5, gutterBeforePx: 0, cameraShot: "closeup", cameraHintKo: "극적 림라이트로 시선과 동작 전조를 강조" };
  const b2: SceneCutBlueprint = { frameId: f2.id, index: 1, role: "action-strike", roleLabelKo: "전신 타격 임팩트", pose: "action-leap", mood: "dramatic-rim", fxStyle: "action-speedlines", horizonYRatio: 0.28, vanishingXRatio: 0.54, gutterBeforePx: 22, cameraShot: strikeShot, cameraHintKo: strikeShot === "low-angle" ? "앙각 로우앵글로 도약 타격 위력 강조" : "부감 하이앵글로 충돌 궤적 전체 포착", dutchAngleDeg: -2.5 };
  const b3: SceneCutBlueprint = { frameId: f3.id, index: 2, role: "tilt-finish", roleLabelKo: "틸트 피니시", pose: input.basePose === "close-up-bust" ? "standing-front" : input.basePose, mood: input.mood, fxStyle: input.mood === "soft-romance" ? "romance-bokeh-petals" : "action-speedlines", horizonYRatio: 0.6, vanishingXRatio: 0.42, gutterBeforePx: 26, cameraShot: "dutch-tilt", cameraHintKo: "기울어진 프레임으로 타격 여운과 착지 균형을 마무리", dutchAngleDeg: 3 };
  return { frames: [f1, f2, f3], blueprints: [b1, b2, b3], totalHeightPx: y3 + h3 - y1 };
}

/** 컷별 대사 변형·액션 키워드·컷 면적·효과선을 분석해 킬러 컷 점수와 추천 각도를 산출한다. */
export function detectKillerCuts(elements: readonly El[]): KillerCutCandidate[] {
  const frames = elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden).sort((a, b) => a.y - b.y || a.x - b.x);
  if (frames.length === 0) return [];
  const avgArea = frames.reduce((sum, f) => sum + Math.max(1, f.width * f.height), 0) / frames.length;
  let killerIdx = 0;

  return frames.map((frame) => {
    let score = 15, hasShout = false, hasAction = false, hasFx = false;
    const reasons: string[] = [];
    for (const el of elements) {
      if (el.hidden || el.type === "frame" || findContainingFrame(el, frames)?.id !== frame.id) continue;
      if (el.type === "bubble") {
        if (el.variant === "shout" || el.variant === "explosive" || el.variant === "angry") hasShout = true;
        if (ACTION_RE.test(el.text) || TWIST_RE.test(el.text)) hasAction = true;
      } else if (el.type === "text" && (ACTION_RE.test(el.text) || TWIST_RE.test(el.text))) hasAction = true;
      else if (el.type === "focusLines" || el.type === "speedLines") hasFx = true;
    }
    if (hasShout) { score += 42; reasons.push("강조 말풍선"); }
    if (hasAction) { score += 26; reasons.push("타격·반전 대사"); }
    if (hasFx) { score += 16; reasons.push("집중선·스피드선"); }
    if (frame.storyBeat?.type === "climax") { score += 28; reasons.push("절정 비트"); }
    else if (frame.storyBeat?.type === "turn") { score += 18; reasons.push("전환 비트"); }
    if ((frame.width * frame.height) / avgArea >= 1.25) { score += 12; reasons.push("대형 컷 면적"); }
    const clampedScore = Math.round(clamp(score, 0, 100));
    const isKiller = clampedScore >= 55;
    return {
      frameId: frame.id, score: clampedScore, isKiller,
      reasonKo: reasons.length > 0 ? reasons.join(" · ") : "일반 서술 호흡",
      suggestedDutchAngleDeg: isKiller ? DUTCH_ANGLES[killerIdx++ % DUTCH_ANGLES.length]! : 0,
    };
  });
}

/** 킬러 컷 직전에 긴 침묵 여백을 넣고, 킬러 컷에는 좁은 액션 거터와 더치 앵글을 적용한다(내부 요소 Y 동기 이동). */
export function applyScrollRhythmAndFrameBreak(elements: readonly El[], killerFrameIds: readonly string[]): El[] {
  const killerSet = new Set(killerFrameIds);
  const frames = elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden).sort((a, b) => a.y - b.y || a.x - b.x);
  if (frames.length === 0) return [...elements];

  const ownerMap = new Map<string, string>();
  for (const el of elements) {
    const owner = findContainingFrame(el, frames);
    if (owner) ownerMap.set(el.id, owner.id);
  }
  const deltaByFrameId = new Map<string, number>();
  const dutchByFrameId = new Map<string, number>();
  let killerCount = 0, prevOrigY = frames[0]!.y, prevBottom = frames[0]!.y + frames[0]!.height;
  let prevOrigBottom = prevBottom, prevIsKiller = killerSet.has(frames[0]!.id), prevShift = 0;

  frames.forEach((frame, index) => {
    const isKiller = killerSet.has(frame.id);
    if (isKiller) dutchByFrameId.set(frame.id, DUTCH_ANGLES[killerCount++ % DUTCH_ANGLES.length]!);
    if (index === 0) { deltaByFrameId.set(frame.id, 0); return; }
    if (Math.abs(frame.y - prevOrigY) < 12) {
      deltaByFrameId.set(frame.id, prevShift);
      prevBottom = Math.max(prevBottom, frame.y + prevShift + frame.height);
      prevOrigBottom = Math.max(prevOrigBottom, frame.y + frame.height);
      prevIsKiller = prevIsKiller || isKiller;
      return;
    }
    const targetGap = prevIsKiller ? ACTION_GUTTER : isKiller ? SILENCE_GUTTER : Math.round(clamp(Math.max(0, frame.y - prevOrigBottom) || DEFAULT_GUTTER, 56, 96));
    const nextY = prevBottom + targetGap;
    const dy = nextY - frame.y;
    deltaByFrameId.set(frame.id, dy);
    prevOrigY = frame.y; prevOrigBottom = frame.y + frame.height;
    prevBottom = nextY + frame.height; prevIsKiller = isKiller; prevShift = dy;
  });

  return elements.map((el) => {
    if (el.type === "frame") {
      const dy = deltaByFrameId.get(el.id) ?? 0;
      const angle = dutchByFrameId.get(el.id);
      if (dy === 0 && angle === undefined) return el;
      return { ...el, y: el.y + dy, ...(angle !== undefined ? { points: buildDutchFramePoints(el.width, el.height, angle) } : {}) };
    }
    const ownerId = ownerMap.get(el.id);
    return shiftElementY(el, ownerId ? (deltaByFrameId.get(ownerId) ?? 0) : 0);
  });
}
