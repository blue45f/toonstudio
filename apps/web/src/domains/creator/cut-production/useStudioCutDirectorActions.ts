import { useEffect, useMemo, useRef, useState } from "react";

import type { El, FrameEl } from "../studio-element-model";
import { retryFailedStudioLocalDatabaseOpen } from "../workspace/local-database-runtime";
import {
  applyScrollRhythmAndFrameBreak,
  composeDialoguePingPongCuts,
  composeFiveCutSceneFromBrief,
  detectKillerCuts,
  proposeNextCutBranches,
  splitCutIntoThreeActionSequence,
  type NextCutBranchProposal,
} from "./cut-scene-director-engine";
import {
  auditEpisodeRedPins,
  bakeEmissiveBounceAndRimLight,
  colorizeWithColorDots,
  GENRE_FX_PRESETS,
  generateGenreVfxLayer,
  proposeKoreanSfxElement,
  snapCutTimeOfDayLighting,
  type CutAvoidBox,
  type CutColorDot,
  type CutGenreFxId,
  type CutRedPinIssue,
  type CutTimeOfDayId,
} from "./cut-genre-fx-and-gesture-engine";
import {
  cleanInkInRegion,
  normalizeCutRegion,
  stampCrowdOrPropsInRegion,
  type CutNormalizedRegion,
  type CutStampKind,
} from "./cut-gesture-region-tools";
import {
  analyzeEpisodePacingAndCliffhanger,
  applyBalloonLocalizationPlan,
  buildCutParallaxMotionRig,
  CUT_TARGET_LOCALE_LABELS,
  planCutBalloonLocalization,
  type CutParallaxCameraPreset,
  type CutTargetLocale,
} from "./cut-localization-motion-bridge";
import { triggerBinaryDownload } from "./cut-production-browser-io";
import { encodeRgbaToPngDataUrl, planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import { CUT_PSD_FOLDERS, type CutProductionLayer } from "./cut-production-types";
import {
  deleteSerialAssetDrawerEntry,
  drawerEntryToSerialAssetPack,
  loadSerialAssetDrawerEntries,
  saveSerialAssetDrawerEntry,
  type SerialAssetDrawerEntry,
} from "./serial-asset-drawer-store";

import type { StudioCutProductionModel, useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

interface BrowserSpeechResultEvent {
  readonly results?: ArrayLike<ArrayLike<{ readonly transcript?: string }>>;
}
interface BrowserSpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type SpeechCtor = new () => BrowserSpeechRecognitionLike;

function resolveSpeechRecognitionCtor(): SpeechCtor | null {
  const scope = globalThis as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

const SCENE_TONE_LABELS = {
  "noir-rain": "비 오는 누아르",
  romance: "로맨스",
  "action-chase": "액션 추격",
  "sunset-drama": "노을 드라마",
  "daily-calm": "잔잔한 일상",
} as const;
let actionStampSeq = 0;
const createActionStamp = (): string => {
  actionStampSeq += 1;
  return `${Date.now().toString(36)}-${actionStampSeq.toString(36)}`;
};

function isBubbleInFrame(el: El, frame: FrameEl): boolean {
  if (el.type !== "bubble" || el.hidden) return false;
  const cx = el.x + el.width * 0.5;
  const cy = el.y + el.height * 0.5;
  return cx >= frame.x - 24 && cx <= frame.x + frame.width + 24 && cy >= frame.y - 24 && cy <= frame.y + frame.height + 24;
}

function expandVerticalGutterBelowFrame(elements: readonly El[], frameId: string, minGapPx = 88): El[] {
  const frames = elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden).sort((a, b) => a.y - b.y || a.x - b.x);
  const idx = frames.findIndex((f) => f.id === frameId);
  const target = idx >= 0 ? frames[idx] : undefined;
  const next = idx >= 0 ? frames[idx + 1] : undefined;
  if (!target || !next) return [...elements];
  const shift = Math.max(0, minGapPx - (next.y - (target.y + target.height)));
  if (shift === 0) return [...elements];
  const shiftedIds = new Set(frames.slice(idx + 1).map((f) => f.id));
  const thresholdY = next.y - 12;
  return elements.map((el) => {
    if (el.type === "frame") return shiftedIds.has(el.id) ? { ...el, y: el.y + shift } : el;
    if (el.frameClipId && shiftedIds.has(el.frameClipId)) {
      return el.type === "draw" ? { ...el, points: el.points.map((v, i) => (i % 2 === 1 ? v + shift : v)) } : { ...el, y: el.y + shift };
    }
    if (el.type !== "draw" && el.y >= thresholdY) return { ...el, y: el.y + shift };
    return el;
  });
}

const DEFAULT_REGION: CutNormalizedRegion = { x0: 0.12, y0: 0.45, x1: 0.88, y1: 0.92 };
const DEFAULT_COLOR_DOTS: readonly CutColorDot[] = [
  { xRatio: 0.5, yRatio: 0.18, hex: "#2E2A38" },
  { xRatio: 0.5, yRatio: 0.48, hex: "#3E5D82" },
  { xRatio: 0.5, yRatio: 0.78, hex: "#293242" },
];

export function useStudioCutDirectorActions(
  model: StudioCutProductionModel,
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
) {
  const [sceneBrief, setSceneBrief] = useState("비 오는 옥상에서 두 주인공이 대치하다 돌진한다");
  const [dialogueScript, setDialogueScript] = useState("서연: 거기 서!\n민재: (지금 돌아설 순 없어.)\n서연: 진실을 말해 줘.");
  const [listening, setListening] = useState(false);
  const speechRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const [selectedGenreFx, setSelectedGenreFx] = useState<CutGenreFxId>("hunter-magic-aura");
  const [fxIntensity, setFxIntensity] = useState(0.85);
  const [windDeg, setWindDeg] = useState(-28);
  const [applyBounceLight, setApplyBounceLight] = useState(true);
  const [timeOfDay, setTimeOfDay] = useState<CutTimeOfDayId>("sunset");
  const [colorDots, setColorDots] = useState<readonly CutColorDot[]>(DEFAULT_COLOR_DOTS);
  const [drawerEntries, setDrawerEntries] = useState<readonly SerialAssetDrawerEntry[]>([]);
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const drawerMountedRef = useRef(false);
  const drawerPendingRef = useRef(false);
  useEffect(() => {
    drawerMountedRef.current = true;
    return () => { drawerMountedRef.current = false; };
  }, []);
  useEffect(() => {
    if (pipe.activeTab !== "serial3d" || drawerPendingRef.current) return;
    let active = true;
    setDrawerBusy(true);
    setDrawerError(null);
    void loadSerialAssetDrawerEntries().then(
      (entries) => { if (active) setDrawerEntries(entries); },
      () => { if (active) setDrawerError("이 기기의 에셋 서랍을 열지 못했어요. 다시 시도해 주세요."); },
    ).finally(() => { if (active) setDrawerBusy(false); });
    return () => { active = false; };
  }, [pipe.activeTab]);
  const [region, setRegion] = useState<CutNormalizedRegion>(DEFAULT_REGION);
  const [stampKind, setStampKind] = useState<CutStampKind>("korean-crowd");
  const [targetLocale, setTargetLocale] = useState<CutTargetLocale>("en");
  const [parallaxPreset, setParallaxPreset] = useState<CutParallaxCameraPreset>("push-in");

  const speechSupported = useMemo(() => resolveSpeechRecognitionCtor() !== null, []);
  useEffect(() => () => {
    const rec = speechRef.current;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.stop();
      speechRef.current = null;
    }
  }, []);

  const nextCutBranches = useMemo(() => proposeNextCutBranches({
    elements: model.elements, activeFrameId: pipe.cutContext.activeFrameId, currentPose: pipe.pose, currentMood: pipe.mood,
  }), [model.elements, pipe.cutContext.activeFrameId, pipe.mood, pipe.pose]);

  const killerCandidates = useMemo(() => detectKillerCuts(model.elements), [model.elements]);
  const redPinIssues = useMemo(() => auditEpisodeRedPins(model.elements, {
    ...(pipe.lockedDna ? { lockedPaletteHexes: pipe.lockedDna.paletteHexes } : {}),
  }), [model.elements, pipe.lockedDna]);
  const pacingReport = useMemo(() => analyzeEpisodePacingAndCliffhanger(model.elements), [model.elements]);
  const localizationPlan = useMemo(() => planCutBalloonLocalization(model.elements, {
    targetLocale, frameId: pipe.cutContext.activeFrameId,
  }), [model.elements, pipe.cutContext.activeFrameId, targetLocale]);

  const guardCommit = (nextElements: readonly El[], okMessage: string): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 반영을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    model.commit([...nextElements]);
    pipe.setStatusMessage(okMessage);
    return true;
  };

  const guardOutputMutation = (): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 컷 레이어를 바꿀 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 작업을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    return true;
  };

  const resolveActiveFrame = (): FrameEl | null => {
    const frames = model.elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden);
    if (pipe.cutContext.activeFrameId) {
      const hit = frames.find((f) => f.id === pipe.cutContext.activeFrameId);
      if (hit) return hit;
    }
    return frames[0] ?? null;
  };

  const nextStartY = (): number => {
    const bottoms = model.elements.filter((el): el is FrameEl => el.type === "frame").map((f) => f.y + f.height);
    return bottoms.length > 0 ? Math.max(...bottoms) + 96 : 40;
  };

  const toggleVoiceBrief = () => {
    if (listening && speechRef.current) { speechRef.current.stop(); return; }
    const Ctor = resolveSpeechRecognitionCtor();
    if (!Ctor) { pipe.setErrorMessage("이 브라우저는 음성 입력을 지원하지 않아요."); return; }
    const rec = new Ctor();
    rec.lang = "ko-KR";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript?.trim();
      if (text) setSceneBrief(text);
    };
    rec.onerror = () => {
      setListening(false);
      speechRef.current = null;
      pipe.setErrorMessage("음성 인식을 완료하지 못했어요. 직접 입력하거나 다시 시도해 주세요.");
    };
    rec.onend = () => { setListening(false); speechRef.current = null; };
    speechRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch (error) {
      void error;
      setListening(false);
      speechRef.current = null;
      pipe.setErrorMessage("음성 입력을 시작하지 못했어요. 브라우저 마이크 권한을 확인해 주세요.");
    }
  };

  const runFiveCutComposer = () => {
    const res = composeFiveCutSceneFromBrief({ briefText: sceneBrief, canvasW: model.canvasW, startY: nextStartY() });
    const stamp = createActionStamp();
    const idMap = new Map(res.frames.map((f) => [f.id, `${f.id}-${stamp}`]));
    const frames = res.frames.map((f) => ({ ...f, id: idMap.get(f.id) ?? f.id }));
    guardCommit([...model.elements, ...frames], `5컷 장면 구성을 삽입했어요 (톤: ${SCENE_TONE_LABELS[res.sceneTone]}, 총 ${res.totalHeightPx}px).`);
  };

  const runDialoguePingPong = () => {
    const lines = dialogueScript.split(/\r?\n/u).map((row) => {
      const idx = row.indexOf(":");
      return idx > 0 ? { speaker: row.slice(0, idx), text: row.slice(idx + 1) } : { speaker: "화자", text: row };
    }).filter((l) => l.text.trim().length > 0);
    const res = composeDialoguePingPongCuts({ lines, canvasW: model.canvasW, startY: nextStartY() });
    if (res.frames.length === 0) { pipe.setErrorMessage("화자: 대사 형식으로 한 줄 이상 입력해 주세요."); return; }
    const stamp = createActionStamp();
    const frames = res.frames.map((f) => ({ ...f, id: `${f.id}-${stamp}` }));
    const bubbles = res.bubbles.map((b) => ({
      ...b,
      id: `${b.id}-${stamp}`,
    }));
    guardCommit([...model.elements, ...frames, ...bubbles], `180도 시선 법칙 핑퐁 컷 ${frames.length}개와 말풍선을 삽입했어요.`);
  };

  const applyNextCutBranch = (branch: NextCutBranchProposal) => {
    const frameW = Math.max(120, Math.min(model.canvasW, Math.min(model.canvasW - 80, 640)));
    const newFrame: FrameEl = {
      id: `next-${branch.id}-${createActionStamp()}`, type: "frame",
      x: Math.round(Math.max(0, (model.canvasW - frameW) / 2)),
      y: Math.max(40, nextStartY() + branch.suggestedGutterPx - 96),
      width: frameW, height: Math.round(frameW * branch.suggestedHeightRatio),
      bgColor: "#F4F3EE", stroke: "#1E1C24", strokeWidth: 2.5,
      storyBeat: { type: branch.id === "emotion-closeup" ? "escalation" : "turn", summary: branch.kindLabelKo },
    };
    if (guardCommit([...model.elements, newFrame], `'${branch.kindLabelKo}' 다음 컷 프레임을 추가하고 5단계 작화 설정을 맞췄어요.`)) {
      pipe.setPose(branch.pose); pipe.setMood(branch.mood); pipe.setFxStyle(branch.fxStyle);
    }
  };

  const runActionSequenceSplit = () => {
    const active = resolveActiveFrame();
    if (!active) { pipe.setErrorMessage("분할할 컷 프레임이 없어요."); return; }
    const res = splitCutIntoThreeActionSequence({ sourceFrame: { ...active, y: nextStartY() }, canvasW: model.canvasW, mood: pipe.mood, basePose: pipe.pose });
    const stamp = createActionStamp();
    const frames = res.frames.map((f) => ({ ...f, id: `${f.id}-${stamp}` }));
    guardCommit([...model.elements, ...frames], "클로즈업 → 전신 타격 → 틸트 피니시 3연속 액션 컷을 삽입했어요.");
  };

  const runKillerCutScrollRhythm = () => {
    const killerIds = killerCandidates.filter((c) => c.isKiller).map((c) => c.frameId);
    if (killerIds.length === 0) { pipe.setErrorMessage("감지된 킬러 컷이 없어요. 강조 말풍선이나 큰 컷을 추가해 주세요."); return; }
    const next = applyScrollRhythmAndFrameBreak(model.elements, killerIds);
    guardCommit(next, `킬러 컷 ${killerIds.length}개에 긴 침묵 여백과 더치 앵글 리듬을 적용했어요.`);
  };

  const applyGenreVfxAndSfx = () => {
    const preset = GENRE_FX_PRESETS[selectedGenreFx];
    const active = resolveActiveFrame();
    const avoidBoxes: CutAvoidBox[] = pipe.cutContext.speechBubbleBoxes.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height }));
    const vfx = generateGenreVfxLayer(pipe.cutContext.width, pipe.cutContext.height, selectedGenreFx, {
      intensity: fxIntensity, windDeg, avoidBoxes, avoidBoxSpace: "pixel",
    });
    const frameTarget = active ?? { id: "page", x: pipe.cutContext.originX, y: pipe.cutContext.originY, width: pipe.cutContext.width, height: pipe.cutContext.height };
    const sfx = proposeKoreanSfxElement({ frame: frameTarget, existingElements: model.elements, presetId: selectedGenreFx, id: `sfx-${selectedGenreFx}-${createActionStamp()}`, attachFrameClip: Boolean(active) });
    const plan = planCutProductionKonvaCommit({
      existingElements: model.elements, layers: [vfx], canvasWidth: pipe.cutContext.width, canvasHeight: pipe.cutContext.height,
      x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix: `vfx-${createActionStamp()}`,
      ...(active ? { frameClipId: active.id, insertAfterFrameId: active.id } : {}),
    });
    if (!guardCommit([...plan.elements, sfx], `'${preset.labelKo}' 효과와 효과음 '${sfx.text}'을 말풍선을 피해 배치했어요.`)) return;
    if (applyBounceLight && pipe.output) {
      const base = pipe.output.layers.find((l) => l.role === "base-color");
      const sh = pipe.output.layers.find((l) => l.role === "cel-shadow");
      const hi = pipe.output.layers.find((l) => l.role === "highlight");
      if (base && sh && hi) {
        const baked = bakeEmissiveBounceAndRimLight({ baseColorLayer: base, celShadowLayer: sh, highlightLayer: hi, presetId: selectedGenreFx, windDeg, intensity: fxIntensity });
        const previewVfx = generateGenreVfxLayer(pipe.output.width, pipe.output.height, selectedGenreFx, {
          intensity: fxIntensity, windDeg,
          avoidBoxes: pipe.cutContext.speechBubbleBoxes.map((b) => ({ x: b.x / Math.max(1, pipe.cutContext.width), y: b.y / Math.max(1, pipe.cutContext.height), width: b.width / Math.max(1, pipe.cutContext.width), height: b.height / Math.max(1, pipe.cutContext.height) })),
          avoidBoxSpace: "ratio",
        });
        const nextLayers = pipe.output.layers
          .filter((l) => l.id !== previewVfx.id)
          .map((l) => l.role === "cel-shadow" ? baked.celShadowLayer : l.role === "highlight" ? baked.highlightLayer : l);
        pipe.replaceOutputLayers([...nextLayers, previewVfx], `${pipe.output.usedModelLabel} + ${preset.labelKo}`);
      }
    }
  };

  const applyTimeOfDaySnap = (target: CutTimeOfDayId = timeOfDay) => {
    if (!guardOutputMutation()) return;
    if (!pipe.output) { pipe.setErrorMessage("먼저 5단계 컷 작화를 실행해 레이어를 만들어 주세요."); return; }
    const base = pipe.output.layers.find((l) => l.role === "base-color");
    const sh = pipe.output.layers.find((l) => l.role === "cel-shadow");
    const hi = pipe.output.layers.find((l) => l.role === "highlight");
    if (!base || !sh || !hi) { pipe.setErrorMessage("밑색·명암·하이라이트 레이어를 찾지 못했어요."); return; }
    setTimeOfDay(target);
    const snapped = snapCutTimeOfDayLighting({ baseColorLayer: base, celShadowLayer: sh, highlightLayer: hi }, target);
    const nextLayers = pipe.output.layers.map((l) => l.role === "base-color" ? snapped.baseColorLayer : l.role === "cel-shadow" ? snapped.celShadowLayer : l.role === "highlight" ? snapped.highlightLayer : l);
    pipe.replaceOutputLayers(nextLayers, `시간대 스냅 · ${snapped.labelKo}`);
    pipe.setStatusMessage(`선화를 유지한 채 '${snapped.labelKo}' 광원으로 바꿨어요.`);
  };

  const applyColorDotsHint = () => {
    if (!guardOutputMutation()) return;
    if (!pipe.output) { pipe.setErrorMessage("먼저 5단계 컷 작화를 실행해 레이어를 만들어 주세요."); return; }
    const base = pipe.output.layers.find((l) => l.role === "base-color");
    const sh = pipe.output.layers.find((l) => l.role === "cel-shadow");
    const hi = pipe.output.layers.find((l) => l.role === "highlight");
    if (!base || !sh || !hi) { pipe.setErrorMessage("밑색·명암·하이라이트 레이어를 찾지 못했어요."); return; }
    const res = colorizeWithColorDots({ baseColorLayer: base, celShadowLayer: sh, highlightLayer: hi, dots: colorDots, mood: pipe.mood });
    const nextLayers = pipe.output.layers.map((l) => l.role === "base-color" ? res.baseColorLayer : l.role === "cel-shadow" ? res.celShadowLayer : l.role === "highlight" ? res.highlightLayer : l);
    pipe.replaceOutputLayers(nextLayers, `${pipe.output.usedModelLabel} + 색 점 채색`);
    pipe.setStatusMessage(`색 점 ${res.appliedDotCount}개를 기준으로 ${res.recoloredPixelCount}px 채색을 맞췄어요.`);
  };

  const fixRedPinIssue = (issue: CutRedPinIssue) => {
    const frame = model.elements.find((el): el is FrameEl => el.type === "frame" && el.id === issue.frameId);
    if (!frame) return;
    if (issue.fixKind === "nudge-bubble-inside-frame") {
      const next = model.elements.map((el) => {
        if (el.type !== "bubble" || !isBubbleInFrame(el, frame)) return el;
        const maxW = Math.max(40, frame.width - 16);
        const maxH = Math.max(32, frame.height - 16);
        const width = Math.min(el.width, maxW);
        const height = Math.min(el.height, maxH);
        return { ...el, width, height, x: Math.max(frame.x + 8, Math.min(frame.x + frame.width - width - 8, el.x)), y: Math.max(frame.y + 8, Math.min(frame.y + frame.height - height - 8, el.y)) };
      });
      guardCommit(next, "이탈한 말풍선을 컷 안으로 맞췄어요.");
    } else if (issue.fixKind === "trim-bubble-density") {
      const next = model.elements.map((el) => el.type === "bubble" && isBubbleInFrame(el, frame) ? { ...el, fontSize: Math.max(13, (el.fontSize ?? 18) - 2) } : el);
      guardCommit(next, "말풍선 글자 크기를 조금 줄여 여백을 확보했어요.");
    } else if (issue.fixKind === "expand-vertical-gutter") {
      guardCommit(expandVerticalGutterBelowFrame(model.elements, frame.id, 88), "세로 거터 여백을 넓혀 호흡을 정리했어요.");
    } else if (issue.fixKind === "apply-killer-cut-fx") {
      const sfx = proposeKoreanSfxElement({ frame, existingElements: model.elements, presetId: selectedGenreFx, id: `pin-sfx-${frame.id}-${createActionStamp()}` });
      guardCommit([...model.elements, sfx], `강조 컷에 효과음 '${sfx.text}'을 넣었어요.`);
    } else if (issue.fixKind === "align-palette-tone" && pipe.lockedDna?.paletteHexes[0]) {
      const next = model.elements.map((el) => el.type === "frame" && el.id === frame.id ? { ...el, bgColor: pipe.lockedDna!.paletteHexes[0] } : el);
      guardCommit(next, "컷 배경 톤을 잠금 팔레트에 맞췄어요.");
    }
  };

  const runDrawerOperation = async (
    action: () => Promise<readonly SerialAssetDrawerEntry[]>, success?: string,
  ) => {
    if (drawerPendingRef.current || drawerBusy) return;
    drawerPendingRef.current = true;
    setDrawerBusy(true);
    setDrawerError(null);
    try {
      const entries = await action();
      if (!drawerMountedRef.current) return;
      setDrawerEntries(entries);
      if (success) pipe.setStatusMessage(success);
    } catch {
      if (drawerMountedRef.current) setDrawerError("에셋 서랍 SQLite 저장소 작업을 완료하지 못했어요. 기존 항목은 유지됩니다. 다시 시도해 주세요.");
    } finally {
      drawerPendingRef.current = false;
      if (drawerMountedRef.current) setDrawerBusy(false);
    }
  };

  const retryDrawerLoad = () => {
    void runDrawerOperation(async () => {
      await retryFailedStudioLocalDatabaseOpen();
      return loadSerialAssetDrawerEntries();
    });
  };

  const saveCurrentDnaToDrawer = () => {
    const dna = pipe.extractedDna;
    if (!dna) { pipe.setErrorMessage("먼저 연재 컷을 분석해 주세요."); return; }
    const angles = pipe.bundle3d ? pipe.bundle3d.frames.map((f) => f.labelKo) : [];
    void runDrawerOperation(async () => {
      const preview = pipe.referenceRgba ? encodeRgbaToPngDataUrl(pipe.referenceRgba) : undefined;
      return saveSerialAssetDrawerEntry(dna, { angleLabelsKo: angles, ...(preview ? { previewDataUrl: preview } : {}) });
    }, `'${dna.labelKo}' DNA를 이 기기의 에셋 서랍에 저장했어요.`);
  };

  const applyDrawerEntry = (entry: SerialAssetDrawerEntry) => {
    const pack = drawerEntryToSerialAssetPack(entry);
    pipe.setExtractedDna(pack); pipe.setLockedDna(pack);
    pipe.setStatusMessage(`에셋 서랍 '${entry.labelKo}' 화풍 DNA를 잠금 적용했어요.`);
  };

  const removeDrawerEntry = (id: string) => {
    void runDrawerOperation(() => deleteSerialAssetDrawerEntry(id), "에셋 서랍 항목을 삭제했어요.");
  };

  const runPartialRegionCleanInk = () => {
    if (!guardOutputMutation()) return;
    const lineLayer = pipe.output?.layers.find((l) => l.role === "lineart");
    if (!pipe.output || !lineLayer) {
      pipe.setErrorMessage("먼저 5단계 컷 작화를 실행해 정리할 선화 레이어를 만들어 주세요.");
      return;
    }
    const norm = normalizeCutRegion(region);
    const res = cleanInkInRegion(lineLayer.rgba, norm, { lineWidth: pipe.lineWidth });
    const nextLayers = pipe.output.layers.map((l) => l.role === "lineart" ? { ...l, rgba: res.rgba, source: l.source } : l);
    pipe.replaceOutputLayers(nextLayers, `${pipe.output.usedModelLabel} + 부분 선화 정리`);
    pipe.setStatusMessage(`지정 영역의 선화 ${res.cleanedPixelCount}px만 정리하고 바깥 영역은 그대로 보존했어요.`);
  };

  const runRegionCrowdPropStamp = () => {
    const horizon = pipe.lockedDna?.perspective.horizonYRatio ?? 0.56;
    const avoidBoxes = pipe.cutContext.speechBubbleBoxes.map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
    const res = stampCrowdOrPropsInRegion({ width: pipe.cutContext.width, height: pipe.cutContext.height, region, kind: stampKind, horizonYRatio: horizon, avoidBoxes });
    const plan = planCutProductionKonvaCommit({
      existingElements: model.elements, layers: [res.layer], canvasWidth: pipe.cutContext.width, canvasHeight: pipe.cutContext.height,
      x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix: `stamp-${createActionStamp()}`,
      ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}),
    });
    guardCommit(plan.elements, `${res.layer.name} ${res.placedCount}개를 말풍선을 피해 배치했어요 (충돌 회피 ${res.skippedByCollisionCount}건).`);
  };

  const runBalloonLocalizationApply = () => {
    if (localizationPlan.items.length === 0) { pipe.setErrorMessage("점검할 말풍선이나 글자가 없어요."); return; }
    guardCommit(applyBalloonLocalizationPlan(model.elements, localizationPlan), `'${CUT_TARGET_LOCALE_LABELS[targetLocale]}' 기준 말풍선 ${localizationPlan.overflowRiskCount}건의 안전 글자 크기를 보정했어요.`);
  };

  const downloadParallaxMotionRig = () => {
    const layers: readonly CutProductionLayer[] = pipe.output?.layers ?? [
      { id: "fallback-bg", name: "배경", role: "background", folder: CUT_PSD_FOLDERS.backgroundCrowd, rgba: { width: 8, height: 8, data: new Uint8ClampedArray(256) }, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } },
    ];
    const rig = buildCutParallaxMotionRig({ width: pipe.cutContext.width, height: pipe.cutContext.height, layers, cameraPreset: parallaxPreset });
    const bytes = new TextEncoder().encode(JSON.stringify(rig, null, 2));
    triggerBinaryDownload(bytes, "application/json", `toonstudio-parallax-${parallaxPreset}.json`);
    pipe.setStatusMessage(`2.5D 패럴랙스 모션 명세(${rig.tracks.length}트랙)를 내려받았어요.`);
  };

  return {
    sceneBrief, setSceneBrief, dialogueScript, setDialogueScript, listening, speechSupported, toggleVoiceBrief,
    selectedGenreFx, setSelectedGenreFx, fxIntensity, setFxIntensity,
    windDeg, setWindDeg, applyBounceLight, setApplyBounceLight, timeOfDay, setTimeOfDay,
    colorDots, setColorDots, drawerEntries, drawerBusy, drawerError, retryDrawerLoad, region, setRegion, stampKind, setStampKind,
    targetLocale, setTargetLocale, parallaxPreset, setParallaxPreset,
    nextCutBranches, killerCandidates, redPinIssues, pacingReport, localizationPlan,
    runFiveCutComposer, runDialoguePingPong, applyNextCutBranch, runActionSequenceSplit, runKillerCutScrollRhythm,
    applyGenreVfxAndSfx, applyTimeOfDaySnap, applyColorDotsHint, fixRedPinIssue,
    saveCurrentDnaToDrawer, applyDrawerEntry, removeDrawerEntry,
    runPartialRegionCleanInk, runRegionCrowdPropStamp, runBalloonLocalizationApply, downloadParallaxMotionRig,
  };
}
