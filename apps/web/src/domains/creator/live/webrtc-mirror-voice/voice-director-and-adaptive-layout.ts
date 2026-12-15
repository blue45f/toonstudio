/**
 * 핸즈프리 한국어/영어 음성 캔버스 디렉터 · 비생체 어댑티브 크롬 ·
 * 컷별 독자 펄스 오버레이 & 얼굴 회피 말풍선 배치 엔진.
 */

import {
  MIN_CANVAS_VIEWPORT_RATIO,
  PRECISION_INKING_MIN_VIEWPORT_RATIO,
  VOICE_CONFIDENCE_THRESHOLD,
  type AnnotatedCutPulse,
  type BalloonLayoutRequest,
  type BalloonLayoutSuggestion,
  type CutPulseClassification,
  type NonBiometricAdaptiveChromeState,
  type NonBiometricTelemetryInput,
  type NormalizedBoxRect,
  type ReaderPulseAndSafeLayoutInput,
  type ReaderPulseAndSafeLayoutResult,
  type SafeBalloonSlot,
  type SpeechBalloonVoiceStyle,
  type VoiceCommandLocale,
  type VoiceCommandParseInput,
  type VoiceCommandParseResult,
  type VoiceStudioIntent,
} from "./webrtc-mirror-voice-types";

const PULSE_OKLCH_COLORS = {
  peakHighlight: "oklch(0.54 0.15 156)",
  dropOffRisk: "oklch(0.56 0.19 26)",
  steady: "oklch(0.56 0.12 225)",
} as const;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits: number): number {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

function detectVoiceLocale(text: string, hint?: VoiceCommandLocale): VoiceCommandLocale {
  const hasHangul = /[가-힣]/.test(text);
  const englishWords = text.match(/[a-zA-Z]{3,}/g) ?? [];
  const hasEnglish = englishWords.length > 0;
  if (hasHangul && hasEnglish) return "mixed";
  if (hasHangul) return "ko";
  if (hasEnglish) return "en";
  return hint ?? "ko";
}

function isDestructiveIntent(intent: VoiceStudioIntent): boolean {
  switch (intent.kind) {
    case "undo":
    case "redo":
    case "select-eraser":
    case "flip-canvas":
    case "rotate-canvas":
    case "add-speech-balloon":
    case "switch-layer":
    case "navigate-cut":
      return true;
    case "set-brush-size":
    case "adjust-brush-size":
    case "zoom-canvas":
      return false;
  }
}

function describeIntentKo(intent: VoiceStudioIntent): string {
  switch (intent.kind) {
    case "set-brush-size":
      return `브러시 크기를 ${intent.sizePx}px로 맞춥니다.`;
    case "adjust-brush-size":
      return intent.direction === "increase"
        ? `브러시 크기를 ${Math.abs(intent.deltaPx)}px 키웁니다.`
        : `브러시 크기를 ${Math.abs(intent.deltaPx)}px 줄입니다.`;
    case "select-eraser":
      return intent.sizePx !== null
        ? `지우개 도구(${intent.sizePx}px)로 전환합니다.`
        : "지우개 도구로 전환합니다.";
    case "undo":
      return `최근 ${intent.steps}획을 되돌립니다.`;
    case "redo":
      return `${intent.steps}단계를 다시 실행합니다.`;
    case "flip-canvas":
      return intent.axis === "horizontal" ? "캔버스를 좌우 반전합니다." : "캔버스를 상하 반전합니다.";
    case "rotate-canvas":
      return intent.relative
        ? `캔버스를 ${intent.angleDeg > 0 ? `+${intent.angleDeg}` : String(intent.angleDeg)}° 회전합니다.`
        : `캔버스 회전을 ${intent.angleDeg}°로 맞춥니다.`;
    case "zoom-canvas":
      if (intent.direction === "reset") return "캔버스 배율을 100%로 초기화합니다.";
      if (intent.direction === "absolute" && intent.scalePct !== null) {
        return `캔버스 배율을 ${intent.scalePct}%로 조정합니다.`;
      }
      return intent.direction === "in" ? "캔버스를 확대합니다." : "캔버스를 축소합니다.";
    case "add-speech-balloon":
      return `말풍선을 추가합니다: "${intent.dialogueText}"`;
    case "switch-layer":
      return `'${intent.target}' 레이어로 이동합니다.`;
    case "navigate-cut":
      return intent.direction === "next"
        ? `${intent.steps}컷 뒤(다음 컷)로 이동합니다.`
        : `${intent.steps}컷 앞(이전 컷)으로 이동합니다.`;
  }
}

function parseSpeechBalloonIntent(normalized: string): VoiceStudioIntent | null {
  const koMatch = normalized.match(
    /^(?:(외침|고함|생각|속마음)\s*)?말풍선\s*(?:넣어|추가|만들어|생성)(?:\s*[:：-]\s*|\s+)(.+)$/,
  );
  if (koMatch) {
    const rawStyle = koMatch[1] ?? "";
    const dialogueText = (koMatch[2] ?? "").trim();
    if (dialogueText.length > 0) {
      const style: SpeechBalloonVoiceStyle =
        rawStyle === "외침" || rawStyle === "고함"
          ? "shout"
          : rawStyle === "생각" || rawStyle === "속마음"
            ? "thought"
            : "normal";
      return { kind: "add-speech-balloon", dialogueText, style };
    }
  }

  const enMatch = normalized.match(
    /^(?:add|insert|create)\s+(?:(shout|thought)\s+)?(?:speech\s+)?balloon(?:\s*[:：-]\s*|\s+)(.+)$/i,
  );
  if (enMatch) {
    const rawStyle = (enMatch[1] ?? "").toLowerCase();
    const dialogueText = (enMatch[2] ?? "").trim();
    if (dialogueText.length > 0) {
      const style: SpeechBalloonVoiceStyle =
        rawStyle === "shout" ? "shout" : rawStyle === "thought" ? "thought" : "normal";
      return { kind: "add-speech-balloon", dialogueText, style };
    }
  }

  return null;
}

function matchVoiceIntent(normalized: string): VoiceStudioIntent | null {
  const balloonIntent = parseSpeechBalloonIntent(normalized);
  if (balloonIntent) return balloonIntent;

  // 지우개 (KO / EN)
  const koEraser = normalized.match(/^지우개(?:\s*(\d+(?:\.\d+)?)\s*(?:픽셀|px)?)?(?:\s*(?:선택|켜|전환))?$/i);
  if (koEraser) {
    const size = koEraser[1] ? roundTo(clamp(Number(koEraser[1]), 1, 500), 1) : null;
    return { kind: "select-eraser", sizePx: size };
  }
  const enEraser = normalized.match(/^(?:select\s+)?eraser(?:\s*(\d+(?:\.\d+)?)\s*(?:px|pixels?)?)?$/i);
  if (enEraser) {
    const size = enEraser[1] ? roundTo(clamp(Number(enEraser[1]), 1, 500), 1) : null;
    return { kind: "select-eraser", sizePx: size };
  }

  // 브러시 크기 절대값 (KO / EN)
  const koBrushAbs = normalized.match(/^(?:브러시|펜|붓)\s*(?:크기\s*)?(\d+(?:\.\d+)?)\s*(?:픽셀|px)?$/i);
  if (koBrushAbs && koBrushAbs[1]) {
    return {
      kind: "set-brush-size",
      sizePx: roundTo(clamp(Number(koBrushAbs[1]), 1, 500), 1),
      mode: "absolute",
    };
  }
  const enBrushAbs = normalized.match(/^(?:brush|pen)\s*(?:size\s*)?(\d+(?:\.\d+)?)\s*(?:px|pixels?)?$/i);
  if (enBrushAbs && enBrushAbs[1]) {
    return {
      kind: "set-brush-size",
      sizePx: roundTo(clamp(Number(enBrushAbs[1]), 1, 500), 1),
      mode: "absolute",
    };
  }

  // 브러시 크기 상대 조정 (KO / EN)
  const koBrushInc = normalized.match(/^(?:브러시|펜|붓)\s*(?:크기\s*)?(?:키워|크게|늘려|두껍게)(?:\s*(\d+))?$/);
  if (koBrushInc) {
    const step = koBrushInc[1] ? clamp(Math.round(Number(koBrushInc[1])), 1, 100) : 4;
    return { kind: "adjust-brush-size", deltaPx: step, direction: "increase" };
  }
  const koBrushDec = normalized.match(/^(?:브러시|펜|붓)\s*(?:크기\s*)?(?:줄여|작게|가늘게|얇게)(?:\s*(\d+))?$/);
  if (koBrushDec) {
    const step = koBrushDec[1] ? clamp(Math.round(Number(koBrushDec[1])), 1, 100) : 4;
    return { kind: "adjust-brush-size", deltaPx: -step, direction: "decrease" };
  }
  const enBrushInc = normalized.match(/^(?:(?:bigger|increase)\s+brush|brush\s+(?:bigger|larger|up))(?:\s*(\d+))?$/i);
  if (enBrushInc) {
    const step = enBrushInc[1] ? clamp(Math.round(Number(enBrushInc[1])), 1, 100) : 4;
    return { kind: "adjust-brush-size", deltaPx: step, direction: "increase" };
  }
  const enBrushDec = normalized.match(/^(?:(?:smaller|decrease)\s+brush|brush\s+(?:smaller|down))(?:\s*(\d+))?$/i);
  if (enBrushDec) {
    const step = enBrushDec[1] ? clamp(Math.round(Number(enBrushDec[1])), 1, 100) : 4;
    return { kind: "adjust-brush-size", deltaPx: -step, direction: "decrease" };
  }

  // 되돌리기 (Undo)
  const koUndo =
    normalized.match(/^(?:(\d+)\s*(?:획|번|단계)\s*)?(?:되돌려|되돌리기|실행\s*취소|언두|취소)$/) ??
    normalized.match(/^(?:되돌려|되돌리기|실행\s*취소)\s*(\d+)\s*(?:획|번|단계)?$/);
  if (koUndo) {
    const steps = koUndo[1] ? clamp(Math.round(Number(koUndo[1])), 1, 50) : 1;
    return { kind: "undo", steps };
  }
  const enUndo = normalized.match(/^undo(?:\s*(\d+))?$/i);
  if (enUndo) {
    const steps = enUndo[1] ? clamp(Math.round(Number(enUndo[1])), 1, 50) : 1;
    return { kind: "undo", steps };
  }

  // 다시 실행 (Redo)
  const koRedo =
    normalized.match(/^(?:(\d+)\s*(?:획|번|단계)\s*)?(?:다시\s*실행|리두)$/) ??
    normalized.match(/^다시\s*실행\s*(\d+)\s*(?:획|번|단계)?$/);
  if (koRedo) {
    const steps = koRedo[1] ? clamp(Math.round(Number(koRedo[1])), 1, 50) : 1;
    return { kind: "redo", steps };
  }
  const enRedo = normalized.match(/^redo(?:\s*(\d+))?$/i);
  if (enRedo) {
    const steps = enRedo[1] ? clamp(Math.round(Number(enRedo[1])), 1, 50) : 1;
    return { kind: "redo", steps };
  }

  // 좌우/상하 반전
  const koFlip = normalized.match(/^(?:캔버스\s*)?(좌우|가로|수평|상하|세로|수직)\s*반전$/);
  if (koFlip && koFlip[1]) {
    const axis = koFlip[1] === "좌우" || koFlip[1] === "가로" || koFlip[1] === "수평" ? "horizontal" : "vertical";
    return { kind: "flip-canvas", axis };
  }
  const enFlip = normalized.match(/^flip\s+(?:canvas\s+)?(horizontal|horiz|h|vertical|vert|v)$/i);
  if (enFlip && enFlip[1]) {
    const raw = enFlip[1].toLowerCase();
    const axis = raw.startsWith("h") ? "horizontal" : "vertical";
    return { kind: "flip-canvas", axis };
  }

  // 캔버스 회전
  if (/^(?:캔버스\s*)?회전\s*(?:초기화|리셋|원복)$/.test(normalized) || /^reset\s+rotation$/i.test(normalized)) {
    return { kind: "rotate-canvas", angleDeg: 0, relative: false };
  }
  const koRotate = normalized.match(
    /^(?:캔버스\s*)?(?:(왼쪽|반시계|오른쪽|시계)(?:으로|방향)?\s*)?(-?\d+(?:\.\d+)?)\s*(?:도|deg)?\s*회전$/i,
  );
  if (koRotate && koRotate[2]) {
    const dir = koRotate[1] ?? "";
    const magnitude = clamp(Number(koRotate[2]), -360, 360);
    const angleDeg = dir === "왼쪽" || dir === "반시계" ? -Math.abs(magnitude) : magnitude;
    return { kind: "rotate-canvas", angleDeg: roundTo(angleDeg, 1), relative: true };
  }
  const enRotate = normalized.match(
    /^rotate(?:\s+canvas)?\s+(?:(left|ccw|right|cw)\s+)?(-?\d+(?:\.\d+)?)\s*(?:deg|degrees?)?$/i,
  );
  if (enRotate && enRotate[2]) {
    const dir = (enRotate[1] ?? "").toLowerCase();
    const magnitude = clamp(Number(enRotate[2]), -360, 360);
    const angleDeg = dir === "left" || dir === "ccw" ? -Math.abs(magnitude) : magnitude;
    return { kind: "rotate-canvas", angleDeg: roundTo(angleDeg, 1), relative: true };
  }

  // 줌 / 확대 / 축소
  if (/^(?:화면\s*맞춤|줌\s*초기화|배율\s*초기화)$/.test(normalized) || /^(?:reset\s+zoom|zoom\s+(?:reset|fit))$/i.test(normalized)) {
    return { kind: "zoom-canvas", scalePct: 100, direction: "reset" };
  }
  const koZoomAbs = normalized.match(/^(?:캔버스\s*)?(\d+)\s*%?\s*(?:확대|축소|배율|줌)$/);
  if (koZoomAbs && koZoomAbs[1]) {
    return { kind: "zoom-canvas", scalePct: clamp(Math.round(Number(koZoomAbs[1])), 25, 1600), direction: "absolute" };
  }
  const enZoomAbs = normalized.match(/^zoom\s+(\d+)\s*%?$/i);
  if (enZoomAbs && enZoomAbs[1]) {
    return { kind: "zoom-canvas", scalePct: clamp(Math.round(Number(enZoomAbs[1])), 25, 1600), direction: "absolute" };
  }
  if (/^(?:화면\s*|캔버스\s*)?확대$/.test(normalized) || /^zoom\s+in$/i.test(normalized)) {
    return { kind: "zoom-canvas", scalePct: null, direction: "in" };
  }
  if (/^(?:화면\s*|캔버스\s*)?축소$/.test(normalized) || /^zoom\s+out$/i.test(normalized)) {
    return { kind: "zoom-canvas", scalePct: null, direction: "out" };
  }

  // 다음/이전 컷 이동
  const koCutNext = normalized.match(/^(?:다음\s*컷(?:\s*(\d+))?|(\d+)\s*컷\s*(?:뒤로|다음))$/);
  if (koCutNext) {
    const countRaw = koCutNext[1] ?? koCutNext[2];
    return { kind: "navigate-cut", direction: "next", steps: countRaw ? clamp(Math.round(Number(countRaw)), 1, 50) : 1 };
  }
  const koCutPrev = normalized.match(/^(?:이전\s*컷(?:\s*(\d+))?|(\d+)\s*컷\s*(?:앞으로|이전))$/);
  if (koCutPrev) {
    const countRaw = koCutPrev[1] ?? koCutPrev[2];
    return { kind: "navigate-cut", direction: "prev", steps: countRaw ? clamp(Math.round(Number(countRaw)), 1, 50) : 1 };
  }
  const enCut = normalized.match(/^(next|prev|previous)\s+cut(?:\s*(\d+))?$/i);
  if (enCut && enCut[1]) {
    const direction = enCut[1].toLowerCase() === "next" ? "next" : "prev";
    const steps = enCut[2] ? clamp(Math.round(Number(enCut[2])), 1, 50) : 1;
    return { kind: "navigate-cut", direction, steps };
  }

  // 레이어 전환
  const koLayer =
    normalized.match(/^레이어\s+(.+?)(?:으?로)?\s*(?:전환|이동|선택)$/) ??
    normalized.match(/^(.+?)\s*레이어(?:\s*(?:전환|이동|선택))?$/);
  if (koLayer) {
    const target = (koLayer[1] ?? "").trim();
    if (target.length > 0) {
      return { kind: "switch-layer", target };
    }
  }
  const enLayer = normalized.match(/^(?:switch\s+(?:to\s+)?layer|layer)\s+(.+)$/i);
  if (enLayer && enLayer[1]) {
    return { kind: "switch-layer", target: enLayer[1].trim() };
  }

  return null;
}

/** 한국어/영어 핸즈프리 음성 명령을 파싱하고 신뢰도 임계값(0.72)과 펜 다운 지연 규칙을 적용한다. */
export function parseVoiceStudioCommand(input: VoiceCommandParseInput): VoiceCommandParseResult {
  const normalizedTranscript = input.transcript.trim().replace(/\s+/g, " ");
  const confidence = Number.isFinite(input.confidence) ? clamp(input.confidence, 0, 1) : 0;
  const detectedLocale = detectVoiceLocale(normalizedTranscript, input.localeHint);

  if (confidence < VOICE_CONFIDENCE_THRESHOLD) {
    return {
      status: "ignored-low-confidence",
      transcript: input.transcript,
      normalizedTranscript,
      confidence: roundTo(confidence, 3),
      confidenceThreshold: VOICE_CONFIDENCE_THRESHOLD,
      detectedLocale,
      intent: null,
      destructive: false,
      deferWhilePenDown: false,
      executionMode: "discarded",
      summaryKo: `음성 신뢰도(${Math.round(confidence * 100)}%)가 기준(72%)보다 낮아 오작동 방지를 위해 무시했습니다.`,
    };
  }

  if (normalizedTranscript.length === 0) {
    return {
      status: "unrecognized",
      transcript: input.transcript,
      normalizedTranscript,
      confidence: roundTo(confidence, 3),
      confidenceThreshold: VOICE_CONFIDENCE_THRESHOLD,
      detectedLocale,
      intent: null,
      destructive: false,
      deferWhilePenDown: false,
      executionMode: "discarded",
      summaryKo: "빈 음성 입력은 실행하지 않습니다.",
    };
  }

  const intent = matchVoiceIntent(normalizedTranscript);
  if (!intent) {
    return {
      status: "unrecognized",
      transcript: input.transcript,
      normalizedTranscript,
      confidence: roundTo(confidence, 3),
      confidenceThreshold: VOICE_CONFIDENCE_THRESHOLD,
      detectedLocale,
      intent: null,
      destructive: false,
      deferWhilePenDown: false,
      executionMode: "discarded",
      summaryKo: "등록된 스튜디오 명령과 일치하지 않아 캔버스를 유지했습니다.",
    };
  }

  const destructive = isDestructiveIntent(intent);
  const deferWhilePenDown = destructive;
  const shouldDeferNow = Boolean(input.isPenDown) && deferWhilePenDown;
  const baseSummary = describeIntentKo(intent);

  return {
    status: shouldDeferNow ? "deferred-while-pen-down" : "matched",
    transcript: input.transcript,
    normalizedTranscript,
    confidence: roundTo(confidence, 3),
    confidenceThreshold: VOICE_CONFIDENCE_THRESHOLD,
    detectedLocale,
    intent,
    destructive,
    deferWhilePenDown,
    executionMode: shouldDeferNow ? "queue-until-pen-up" : "immediate",
    summaryKo: shouldDeferNow
      ? `${baseSummary} 현재 획을 방해하지 않도록 펜을 뗀 직후 실행합니다.`
      : baseSummary,
  };
}

/**
 * 비생체(Non-Biometric) 어댑티브 크롬 평가기.
 * 카메라·시선·심박 추적을 일절 사용하지 않으며(isBiometricOrMedical: false),
 * 스타일러스 필압 부하·줌 배율·실행취소 빈도·도구 전환만으로 캔버스 점유율(>= 82% / 정밀 펜선 >= 88%)을 제어한다.
 */
export function evaluateNonBiometricAdaptiveChrome(
  input: NonBiometricTelemetryInput,
): NonBiometricAdaptiveChromeState {
  const pressure = clamp(input.stylusPressureLoad, 0, 1);
  const zoom = clamp(input.viewportZoom, 0.25, 16);
  const inkingSec = Math.max(0, Number.isFinite(input.sustainedInkingDurationSec) ? input.sustainedInkingDurationSec : 0);
  const undoBurst = Math.max(0, Math.round(Number.isFinite(input.undoBurstCountLast60s) ? input.undoBurstCountLast60s : 0));
  const toolSwitches = Math.max(0, Math.round(Number.isFinite(input.toolSwitchesLast60s) ? input.toolSwitchesLast60s : 0));
  const manualPinned = Boolean(input.manualDrawerPinned);

  const isPrecisionInking =
    zoom >= 2.0 &&
    (inkingSec >= 8 || (pressure >= 0.45 && (input.activeTool === "pen" || input.activeTool === "brush")));
  const isUndoRecovery = undoBurst >= 6 || toolSwitches >= 12;

  if (isPrecisionInking && !manualPinned) {
    const zoomBonus = clamp((zoom - 2.0) * 0.012, 0, 0.03);
    const pressureBonus = clamp(pressure * 0.02, 0, 0.02);
    const ratio = roundTo(Math.max(PRECISION_INKING_MIN_VIEWPORT_RATIO, 0.89 + zoomBonus + pressureBonus), 3);

    return {
      isBiometricOrMedical: false,
      cameraOrEyeTrackingUsed: false,
      sensorPolicy: "stylus-and-canvas-telemetry-only",
      chromeLevel: "precision-inking",
      canvasViewportRatio: clamp(ratio, PRECISION_INKING_MIN_VIEWPORT_RATIO, 0.94),
      collapseSidePanels: true,
      collapseSecondaryToolbars: true,
      visibleControlCount: isUndoRecovery ? 6 : 5,
      showUndoRecoveryHint: isUndoRecovery,
      collapsedPanelIds: ["right-inspector", "asset-shelf", "secondary-toolbar"],
      rationaleKo: `줌 ${roundTo(zoom, 1)}x 정밀 펜선 작업이 이어져 보조 패널을 접고 캔버스를 ${Math.round(ratio * 100)}%까지 넓혔습니다.`,
    };
  }

  if (isUndoRecovery) {
    const baseRatio = zoom >= 2.0 && !manualPinned ? 0.89 : 0.85;
    return {
      isBiometricOrMedical: false,
      cameraOrEyeTrackingUsed: false,
      sensorPolicy: "stylus-and-canvas-telemetry-only",
      chromeLevel: "calm-recovery",
      canvasViewportRatio: Math.max(MIN_CANVAS_VIEWPORT_RATIO, baseRatio),
      collapseSidePanels: false,
      collapseSecondaryToolbars: true,
      visibleControlCount: 6,
      showUndoRecoveryHint: true,
      collapsedPanelIds: ["secondary-toolbar", "promo-cards"],
      rationaleKo: `최근 1분간 실행 취소(${undoBurst}회)·도구 전환(${toolSwitches}회)이 늘어 보조 툴바를 정리하고 선 보정·되돌리기 단축키를 가까이 두었습니다.`,
    };
  }

  return {
    isBiometricOrMedical: false,
    cameraOrEyeTrackingUsed: false,
    sensorPolicy: "stylus-and-canvas-telemetry-only",
    chromeLevel: "balanced",
    canvasViewportRatio: manualPinned ? 0.82 : 0.84,
    collapseSidePanels: false,
    collapseSecondaryToolbars: false,
    visibleControlCount: 7,
    showUndoRecoveryHint: false,
    collapsedPanelIds: [],
    rationaleKo: "균형 작업 상태입니다. 스타일러스 입력과 줌 변화에 맞춰 캔버스 점유율 82% 이상을 유지합니다.",
  };
}

function isValidNormalizedRect(rect: NormalizedBoxRect): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

function rectIntersectionArea(a: NormalizedBoxRect, b: NormalizedBoxRect): number {
  if (!isValidNormalizedRect(a) || !isValidNormalizedRect(b)) return 0;
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const area = xOverlap * yOverlap;
  return Number.isFinite(area) ? area : 0;
}

function rectEdgeDistance(a: NormalizedBoxRect, b: NormalizedBoxRect): number {
  if (!isValidNormalizedRect(a) || !isValidNormalizedRect(b)) return 1;
  const dx = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
  const dy = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
  const dist = Math.hypot(dx, dy);
  return Number.isFinite(dist) ? dist : 1;
}

function anchorLabelFromCoords(cx: number, cy: number): string {
  const vertical = cy < 0.35 ? "상단" : cy > 0.65 ? "하단" : "중단";
  const horizontal = cx < 0.38 ? "좌측" : cx > 0.62 ? "우측" : "중앙";
  return `${vertical} ${horizontal} 안전 영역`;
}

interface EvaluatedBalloonCandidate {
  readonly slot: SafeBalloonSlot;
  readonly rawFaceOverlap: number;
  readonly rawExistingOverlap: number;
  readonly penalty: number;
}

function evaluateBalloonCandidate(
  x: number,
  y: number,
  width: number,
  height: number,
  validFaces: readonly NormalizedBoxRect[],
  validExisting: readonly NormalizedBoxRect[],
): EvaluatedBalloonCandidate {
  const candidate: NormalizedBoxRect = { x, y, width, height };

  let rawFaceOverlap = 0;
  let minFaceDist = validFaces.length === 0 ? 1 : Number.POSITIVE_INFINITY;
  for (let fi = 0; fi < validFaces.length; fi += 1) {
    const face = validFaces[fi];
    if (!face) continue;
    rawFaceOverlap += rectIntersectionArea(candidate, face);
    minFaceDist = Math.min(minFaceDist, rectEdgeDistance(candidate, face));
  }

  let rawExistingOverlap = 0;
  for (let bi = 0; bi < validExisting.length; bi += 1) {
    const other = validExisting[bi];
    if (!other) continue;
    rawExistingOverlap += rectIntersectionArea(candidate, other);
  }

  const safeMinFaceDist = Number.isFinite(minFaceDist) ? minFaceDist : 1;
  const readingOrderBias = y * 0.08 + x * 0.02;
  const clearanceBonus = Math.min(safeMinFaceDist, 0.35) * 0.45;
  const penalty =
    rawFaceOverlap * 10_000 +
    rawExistingOverlap * 4_000 +
    readingOrderBias -
    clearanceBonus;

  const faceOverlapArea = rawFaceOverlap > 0 ? Math.max(roundTo(rawFaceOverlap, 6), 0.000001) : 0;
  const existingBalloonOverlapArea =
    rawExistingOverlap > 0 ? Math.max(roundTo(rawExistingOverlap, 6), 0.000001) : 0;

  return {
    rawFaceOverlap,
    rawExistingOverlap,
    penalty,
    slot: {
      x: roundTo(x, 4),
      y: roundTo(y, 4),
      width: roundTo(width, 4),
      height: roundTo(height, 4),
      anchorLabelKo: anchorLabelFromCoords(x + width / 2, y + height / 2),
      faceOverlapArea,
      existingBalloonOverlapArea,
      hasZeroFaceOverlap: rawFaceOverlap === 0,
      marginFromNearestFace: roundTo(safeMinFaceDist, 4),
    },
  };
}

/** (얼굴 겹침 여부, 기존 말풍선 겹침 여부, 페널티) 사전식 순위로 0-겹침 슬롯을 최우선 보장한다. */
function isBetterBalloonCandidate(
  candidate: EvaluatedBalloonCandidate,
  currentBest: EvaluatedBalloonCandidate,
): boolean {
  const candFaceOverlap = candidate.rawFaceOverlap > 0;
  const bestFaceOverlap = currentBest.rawFaceOverlap > 0;
  if (candFaceOverlap !== bestFaceOverlap) return !candFaceOverlap;

  const candExistingOverlap = candidate.rawExistingOverlap > 0;
  const bestExistingOverlap = currentBest.rawExistingOverlap > 0;
  if (candExistingOverlap !== bestExistingOverlap) return !candExistingOverlap;

  return candidate.penalty < currentBest.penalty;
}

/** 캐릭터 얼굴 영역과 기존 말풍선을 피하는 무중첩(zero-face-overlap) 말풍선 안전 슬롯을 계산한다. */
export function findSafeBalloonSlot(request: BalloonLayoutRequest): SafeBalloonSlot {
  const width = clamp(request.preferredWidth, 0.14, 0.65);
  const height = clamp(request.preferredHeight, 0.08, 0.45);
  const margin = 0.03;
  const maxX = Math.max(margin, 1 - margin - width);
  const maxY = Math.max(margin, 1 - margin - height);
  const validFaces = request.faceRegions.filter(isValidNormalizedRect);
  const validExisting = (request.existingBalloons ?? []).filter(isValidNormalizedRect);

  const xSamples: number[] = [margin, (margin + maxX) / 2, maxX];
  const ySamples: number[] = [margin, (margin + maxY) / 2, maxY];
  for (let x = margin; x <= maxX + 0.0001; x += 0.05) {
    xSamples.push(roundTo(clamp(x, margin, maxX), 4));
  }
  for (let y = margin; y <= maxY + 0.0001; y += 0.05) {
    ySamples.push(roundTo(clamp(y, margin, maxY), 4));
  }

  let best: EvaluatedBalloonCandidate | null = null;
  for (let yi = 0; yi < ySamples.length; yi += 1) {
    const y = ySamples[yi] ?? margin;
    for (let xi = 0; xi < xSamples.length; xi += 1) {
      const x = xSamples[xi] ?? margin;
      const evaluated = evaluateBalloonCandidate(x, y, width, height, validFaces, validExisting);
      if (!best || isBetterBalloonCandidate(evaluated, best)) {
        best = evaluated;
      }
    }
  }

  return best
    ? best.slot
    : evaluateBalloonCandidate(margin, margin, width, height, validFaces, validExisting).slot;
}

/**
 * 컷별 독자 펄스 히트맵과 얼굴 회피 말풍선 배치 제안을 결합한다.
 * 실측 데이터(measured-reader-analytics)와 시뮬레이션 추정치(wave149-simulation-estimate)를 엄격히 분리 표기한다.
 */
export function buildReaderPulseAndSafeLayout(
  input: ReaderPulseAndSafeLayoutInput,
): ReaderPulseAndSafeLayoutResult {
  const isMeasuredData = input.dataSource === "measured-reader-analytics";
  const sourceDisclosureBadgeKo = isMeasuredData
    ? "실측 독자 애널리틱스"
    : "Wave 149 시뮬레이션 추정치 (실측 아님)";

  const dropOffRiskCutIndices: number[] = [];
  const peakHighlightCutIndices: number[] = [];
  let totalDwell = 0;

  const annotatedCuts: AnnotatedCutPulse[] = input.cuts.map((sample) => {
    const avgDwellSec = Math.max(0, roundTo(sample.avgDwellSec, 2));
    const dropOffRatePct = clamp(roundTo(sample.dropOffRatePct, 1), 0, 100);
    const replayRatePct = clamp(roundTo(sample.replayRatePct, 1), 0, 100);
    totalDwell += avgDwellSec;

    let classification: CutPulseClassification = "steady";
    let heatOklchColor: string = PULSE_OKLCH_COLORS.steady;
    let noteKo = "안정적인 독서 호흡이 이어지는 컷입니다.";

    if (dropOffRatePct >= 14 || (avgDwellSec < 1.2 && dropOffRatePct >= 10)) {
      classification = "drop-off-risk";
      heatOklchColor = PULSE_OKLCH_COLORS.dropOffRisk;
      noteKo = `이탈률 ${dropOffRatePct}%로 주의가 필요합니다. 말풍선 호흡이나 컷 전환을 점검해 보세요.`;
      dropOffRiskCutIndices.push(sample.cutIndex);
    } else if (replayRatePct >= 18 || (avgDwellSec >= 4.2 && dropOffRatePct <= 6)) {
      classification = "peak-highlight";
      heatOklchColor = PULSE_OKLCH_COLORS.peakHighlight;
      noteKo = `평균 체류 ${avgDwellSec}초 · 재열람 ${replayRatePct}%의 핵심 하이라이트 컷입니다.`;
      peakHighlightCutIndices.push(sample.cutIndex);
    }

    const engagementScore = roundTo(
      clamp(55 + avgDwellSec * 6 + replayRatePct * 0.9 - dropOffRatePct * 2.1, 0, 100),
      1,
    );

    return {
      ...sample,
      avgDwellSec,
      dropOffRatePct,
      replayRatePct,
      classification,
      engagementScore,
      heatOklchColor,
      noteKo,
    };
  });

  const balloonSuggestions: BalloonLayoutSuggestion[] = (input.balloonRequests ?? []).map((req) => ({
    cutId: req.cutId,
    cutIndex: req.cutIndex,
    dialogueText: req.dialogueText,
    slot: findSafeBalloonSlot(req),
  }));

  const averageDwellSec =
    annotatedCuts.length > 0 ? roundTo(totalDwell / annotatedCuts.length, 2) : 0;

  return {
    dataSource: input.dataSource,
    isMeasuredData,
    sourceDisclosureBadgeKo,
    cuts: annotatedCuts,
    dropOffRiskCutIndices,
    peakHighlightCutIndices,
    averageDwellSec,
    balloonSuggestions,
  };
}
