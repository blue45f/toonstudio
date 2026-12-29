import { useEffect, useMemo, useRef, useState } from "react";

import type { El, FrameEl } from "../studio-element-model";
import {
  generateHairAndClothWindLayers,
  type CutClothFoldStyle,
  type CutWindPresetId,
} from "./cut-cloth-hair-wind-engine";
import {
  auditEpisodeContinuity,
  type EpisodeContinuityIssue,
} from "./cut-episode-continuity-auditor";
import {
  CUT_EXPRESSION_PRESETS,
  generateFacialExpressionOverlayLayer,
  generateSixCutExpressionSheet,
  proposeExpressionsFromDialogue,
  type CutExpressionId,
} from "./cut-facial-expression-engine";
import {
  computeCharacterEyeContactPlan,
  CUT_HAND_PROP_POSE_LABELS,
  generateHandPropPartLayer,
  type CutHandPropPoseId,
} from "./cut-hand-prop-gaze-engine";
import { triggerBinaryDownload } from "./cut-production-browser-io";
import { encodeRgbaToPngDataUrl, planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import {
  auditWardrobeConsistency,
  buildFourViewTurnaroundSheet,
  CUT_WARDROBE_TEMPLATE_LABELS,
  type CutWardrobeTemplateId,
} from "./cut-turnaround-wardrobe-engine";
import { buildCutVoiceAndLipsyncTimeline } from "./cut-voice-lipsync-timeline-engine";

import type { StudioCutProductionModel, useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

let charStampSeq = 0;
const nextCharStamp = (): string => {
  charStampSeq += 1;
  return `${Date.now().toString(36)}-${charStampSeq.toString(36)}`;
};

interface SpeechSynthLike {
  cancel(): void;
  speak(utterance: SpeechSynthesisUtterance): void;
}

function getSpeechSynthesisSafe(): SpeechSynthLike | null {
  try {
    const synth = (globalThis as { speechSynthesis?: SpeechSynthLike }).speechSynthesis;
    return synth && typeof synth.speak === "function" && typeof synth.cancel === "function" ? synth : null;
  } catch (error) {
    void error;
    return null;
  }
}

export function useStudioCutCharacterActions(
  model: StudioCutProductionModel,
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
) {
  const [selectedExpression, setSelectedExpression] = useState<CutExpressionId>("joy");
  const [handPose, setHandPose] = useState<CutHandPropPoseId>("sword-grip");
  const [handMode, setHandMode] = useState<"rough-sketch" | "lineart">("lineart");
  const [mirrorHand, setMirrorHand] = useState(false);
  const [speakerXRatio, setSpeakerXRatio] = useState(0.32);
  const [targetXRatio, setTargetXRatio] = useState(0.72);
  const [windPreset, setWindPreset] = useState<CutWindPresetId>("breeze");
  const [foldStyle, setFoldStyle] = useState<CutClothFoldStyle>("flowing-cloak");
  const [windStrength, setWindStrength] = useState(0.8);
  const [wardrobeTemplate, setWardrobeTemplate] = useState<CutWardrobeTemplateId>("modern-coat");
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const speechSynthSupported = useMemo(
    () => getSpeechSynthesisSafe() !== null && typeof SpeechSynthesisUtterance === "function",
    [],
  );
  useEffect(() => () => {
    const utter = activeUtteranceRef.current;
    if (utter) {
      utter.onend = null;
      utter.onerror = null;
      activeUtteranceRef.current = null;
    }
    try { getSpeechSynthesisSafe()?.cancel(); } catch (error) { void error; }
  }, []);

  const expressionProposals = useMemo(
    () => proposeExpressionsFromDialogue(model.elements, pipe.cutContext.activeFrameId),
    [model.elements, pipe.cutContext.activeFrameId],
  );
  const eyeContactPlan = useMemo(
    () => computeCharacterEyeContactPlan({
      frameWidth: pipe.cutContext.width,
      frameHeight: pipe.cutContext.height,
      speakerXRatio,
      targetXRatio,
    }),
    [pipe.cutContext.height, pipe.cutContext.width, speakerXRatio, targetXRatio],
  );
  const activeTurnaround = useMemo(
    () => buildFourViewTurnaroundSheet({ width: 320, height: 180, templateId: wardrobeTemplate }),
    [wardrobeTemplate],
  );
  const wardrobeAudit = useMemo(
    () => pipe.lockedDna
      ? auditWardrobeConsistency({
          checklist: activeTurnaround.wardrobeChecklist,
          observedPaletteHexes: pipe.lockedDna.paletteHexes,
          observedLineWeightPx: pipe.lineWidth,
          expectedLineWeightPx: pipe.lockedDna.styleDna.estimatedLineWeightPx,
        })
      : null,
    [activeTurnaround.wardrobeChecklist, pipe.lineWidth, pipe.lockedDna],
  );
  const lipsyncTimeline = useMemo(
    () => buildCutVoiceAndLipsyncTimeline(model.elements),
    [model.elements],
  );
  const continuityReport = useMemo(
    () => auditEpisodeContinuity(model.elements, {
      ...(pipe.lockedDna ? { lockedPaletteHexes: pipe.lockedDna.paletteHexes } : {}),
    }),
    [model.elements, pipe.lockedDna],
  );

  const guardCommit = (nextElements: readonly El[], okMessage: string): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 반영을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    model.commit([...nextElements]);
    pipe.setStatusMessage(okMessage);
    return true;
  };

  const commitLocalCutLayer = (
    layers: Parameters<typeof planCutProductionKonvaCommit>[0]["layers"],
    prefix: string,
    okMessage: string,
    sizeOverride?: { readonly width: number; readonly height: number },
  ) => {
    const plan = planCutProductionKonvaCommit({
      existingElements: model.elements,
      layers,
      canvasWidth: sizeOverride?.width ?? pipe.cutContext.width,
      canvasHeight: sizeOverride?.height ?? pipe.cutContext.height,
      x: pipe.cutContext.originX,
      y: pipe.cutContext.originY,
      idPrefix: `${prefix}-${nextCharStamp()}`,
      ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}),
    });
    guardCommit(plan.elements, okMessage);
  };

  const applyExpressionOverlay = (expressionId: CutExpressionId = selectedExpression) => {
    setSelectedExpression(expressionId);
    const layer = generateFacialExpressionOverlayLayer({
      width: pipe.cutContext.width,
      height: pipe.cutContext.height,
      expressionId,
      inkColor: pipe.lockedDna?.styleDna.lineColorHex,
    });
    commitLocalCutLayer([layer], "expr", `'${CUT_EXPRESSION_PRESETS[expressionId].labelKo}' 표정 레이어를 말풍선 아래에 삽입했어요.`);
  };

  const downloadExpressionSheetAndVrm = () => {
    const sheet = generateSixCutExpressionSheet({ cellWidth: 96, cellHeight: 96, inkColor: pipe.lockedDna?.styleDna.lineColorHex });
    setSheetPreviewUrl(encodeRgbaToPngDataUrl(sheet.rgba));
    const payload = {
      width: sheet.width,
      height: sheet.height,
      cells: sheet.cells,
      vrmExpressionMap: sheet.vrmExpressionMap,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
    triggerBinaryDownload(bytes, "application/json", `toonstudio-expression-vrm-${nextCharStamp()}.json`);
    pipe.setStatusMessage("6컷 표정 시트 미리보기와 VRM 블렌드셰이프 JSON을 내려받았어요.");
  };

  const insertHandPropPart = () => {
    const layer = generateHandPropPartLayer({
      width: pipe.cutContext.width,
      height: pipe.cutContext.height,
      poseId: handPose,
      mode: handMode,
      mirrorX: mirrorHand,
      inkColor: handMode === "lineart" ? pipe.lockedDna?.styleDna.lineColorHex : undefined,
    });
    commitLocalCutLayer([layer], "hand-prop", `'${CUT_HAND_PROP_POSE_LABELS[handPose]}' ${handMode === "rough-sketch" ? "청색 스케치" : "선화"} 파츠를 삽입했어요.`);
  };

  const insertClothHairWind = () => {
    const res = generateHairAndClothWindLayers({
      width: pipe.cutContext.width,
      height: pipe.cutContext.height,
      windPreset,
      foldStyle,
      strength: windStrength,
      inkColor: pipe.lockedDna?.styleDna.lineColorHex,
    });
    commitLocalCutLayer([res.celShadowLayer, res.lineartLayer], "cloth-wind", `${res.summaryKo}`);
  };

  const insertTurnaroundSheet = () => {
    const sheetW = pipe.cutContext.width;
    const sheetH = Math.max(120, Math.round(pipe.cutContext.height * 0.72));
    const res = buildFourViewTurnaroundSheet({
      width: sheetW,
      height: sheetH,
      templateId: wardrobeTemplate,
      ...(pipe.lockedDna?.paletteHexes[0] ? { palette: { primaryOutfit: pipe.lockedDna.paletteHexes[0] } } : {}),
    });
    commitLocalCutLayer(
      [res.sheetLayer],
      "turnaround",
      `'${CUT_WARDROBE_TEMPLATE_LABELS[wardrobeTemplate]}' 4면 턴어라운드 시트를 삽입했어요.`,
      { width: sheetW, height: sheetH },
    );
  };

  const playCutVoicePreview = () => {
    const synth = getSpeechSynthesisSafe();
    if (!synth || typeof SpeechSynthesisUtterance !== "function") {
      pipe.setErrorMessage("이 브라우저는 임시 음성 미리듣기를 지원하지 않아요.");
      return;
    }
    if (speaking) {
      const prev = activeUtteranceRef.current;
      if (prev) { prev.onend = null; prev.onerror = null; activeUtteranceRef.current = null; }
      try { synth.cancel(); } catch (error) { void error; }
      setSpeaking(false);
      return;
    }
    const seg = lipsyncTimeline.segments.find((s) => s.dialogueText.trim().length > 0);
    if (!seg) { pipe.setErrorMessage("미리 들을 대사가 없어요."); return; }
    const prev = activeUtteranceRef.current;
    if (prev) { prev.onend = null; prev.onerror = null; }
    try { synth.cancel(); } catch (error) { void error; }
    const utter = new SpeechSynthesisUtterance(seg.dialogueText);
    utter.lang = "ko-KR";
    utter.rate = seg.speechRate;
    utter.pitch = seg.speechPitch;
    activeUtteranceRef.current = utter;
    utter.onend = () => {
      if (activeUtteranceRef.current !== utter) return;
      activeUtteranceRef.current = null;
      setSpeaking(false);
    };
    utter.onerror = () => {
      if (activeUtteranceRef.current !== utter) return;
      activeUtteranceRef.current = null;
      setSpeaking(false);
      pipe.setErrorMessage("음성 미리듣기에 실패했어요.");
    };
    setSpeaking(true);
    try {
      synth.speak(utter);
      pipe.setStatusMessage(`임시 음성 재생 중 (${seg.durationSec.toFixed(1)}초, ${seg.voiceHintKo})`);
    } catch (error) {
      void error;
      if (activeUtteranceRef.current === utter) activeUtteranceRef.current = null;
      setSpeaking(false);
      pipe.setErrorMessage("음성 미리듣기를 시작하지 못했어요.");
    }
  };

  const downloadLipsyncTimeline = () => {
    const bytes = new TextEncoder().encode(JSON.stringify(lipsyncTimeline, null, 2));
    triggerBinaryDownload(bytes, "application/json", `toonstudio-lipsync-timeline-${nextCharStamp()}.json`);
    pipe.setStatusMessage(`컷별 립싱크·효과음 타임라인(${lipsyncTimeline.segmentCount}컷, ${lipsyncTimeline.totalDurationSec.toFixed(1)}초)을 내려받았어요.`);
  };

  const NON_SPEECH_VARIANTS = new Set(["box", "thought", "cloud-soft", "comic-narrative", "system"]);

  const fixContinuityIssue = (issue: EpisodeContinuityIssue) => {
    const targetFrame = model.elements.find((el): el is FrameEl => el.type === "frame" && el.id === issue.frameId);
    if (!targetFrame) return;
    if (issue.kind === "time-of-day-jump" && issue.relatedFrameId) {
      const prev = model.elements.find((el): el is FrameEl => el.type === "frame" && el.id === issue.relatedFrameId);
      const prevBg = prev?.bgColor ?? prev?.bg;
      if (!prevBg) {
        pipe.setStatusMessage("이전 컷 배경색 정보가 없어 자동으로 맞추지 못했어요.");
        return;
      }
      guardCommit(model.elements.map((el) => el.type === "frame" && el.id === targetFrame.id ? { ...el, bgColor: prevBg } : el), "인접 컷과 배경 밝기·시간대 톤을 맞췄어요.");
      return;
    }
    if (issue.kind === "palette-shift" && pipe.lockedDna?.paletteHexes[0]) {
      guardCommit(model.elements.map((el) => el.type === "frame" && el.id === targetFrame.id ? { ...el, bgColor: pipe.lockedDna!.paletteHexes[0] } : el), "컷 배경색을 잠금 팔레트에 맞췄어요.");
      return;
    }
    if (issue.kind === "asymmetry-flip-risk") {
      const prevFrame = issue.relatedFrameId
        ? model.elements.find((el): el is FrameEl => el.type === "frame" && el.id === issue.relatedFrameId)
        : undefined;
      const preferredTail = prevFrame
        ? model.elements.find((el) => el.type === "bubble" && !el.hidden && (el.tail === "left" || el.tail === "right")
            && el.x + el.width * 0.5 >= prevFrame.x && el.x + el.width * 0.5 <= prevFrame.x + prevFrame.width
            && el.y + el.height * 0.5 >= prevFrame.y && el.y + el.height * 0.5 <= prevFrame.y + prevFrame.height)
        : undefined;
      const targetTail: "left" | "right" = preferredTail?.type === "bubble" && (preferredTail.tail === "left" || preferredTail.tail === "right")
        ? preferredTail.tail
        : "left";
      let changed = 0;
      const next = model.elements.map((el) => {
        if (el.type !== "bubble" || el.hidden || el.locked || NON_SPEECH_VARIANTS.has(el.variant)) return el;
        if (el.tail === "none" || (el.tail !== "left" && el.tail !== "right")) return el;
        const cx = el.x + el.width * 0.5;
        const cy = el.y + el.height * 0.5;
        if (cx < targetFrame.x || cx > targetFrame.x + targetFrame.width || cy < targetFrame.y || cy > targetFrame.y + targetFrame.height) return el;
        if (el.tail === targetTail) return el;
        changed += 1;
        return { ...el, tail: targetTail, tailDirection: "bottom" as const };
      });
      if (changed === 0) {
        pipe.setStatusMessage("잠금 상태이거나 대사 꼬리가 없어 자동으로 바꾸지 못했어요.");
        return;
      }
      guardCommit(next, `말풍선 꼬리 ${changed}개를 직전 컷 시선 축(${targetTail === "left" ? "좌" : "우"})으로 맞췄어요.`);
      return;
    }
    pipe.setStatusMessage(`'${issue.fixActionLabelKo}' 항목을 해당 컷 대사와 소품에서 확인해 주세요.`);
  };

  return {
    selectedExpression, setSelectedExpression, handPose, setHandPose, handMode, setHandMode,
    mirrorHand, setMirrorHand, speakerXRatio, setSpeakerXRatio, targetXRatio, setTargetXRatio,
    windPreset, setWindPreset, foldStyle, setFoldStyle, windStrength, setWindStrength,
    wardrobeTemplate, setWardrobeTemplate, sheetPreviewUrl, speaking, speechSynthSupported,
    expressionProposals, eyeContactPlan, activeTurnaround, wardrobeAudit, lipsyncTimeline, continuityReport,
    applyExpressionOverlay, downloadExpressionSheetAndVrm, insertHandPropPart, insertClothHairWind,
    insertTurnaroundSheet, playCutVoicePreview, downloadLipsyncTimeline, fixContinuityIssue,
  };
}
