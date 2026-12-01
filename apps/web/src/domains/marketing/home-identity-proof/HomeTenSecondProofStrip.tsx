import {
  Camera,
  Check,
  Eraser,
  Layers,
  MessageSquareText,
  PenTool,
  Pin,
  Sparkles,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import {
  BALLOON_TAIL_OPTIONS,
  clearHomeDemoStrokes,
  createSampleDemoStroke,
  DIALOGUE_PRESETS,
  evaluateBalloonMetrics,
  getScenePreset,
  loadHomeDemoStrokes,
  PD_REDLINE_NOTE,
  PITCH_MAX,
  PITCH_MIN,
  probeHomeDemoPersistence,
  projectSceneWireframe,
  saveHomeDemoStrokes,
  SCENE_PRESETS,
  SCENE_VIEWBOX_HEIGHT,
  SCENE_VIEWBOX_WIDTH,
  YAW_MAX,
  YAW_MIN,
  type BalloonTailDirection,
  type ScenePresetId,
  type SketchPoint,
  type SketchStroke,
} from "./home-identity-proof-data";
import "./home-identity-proof.css";

interface StampedPanelAngle {
  readonly presetId: ScenePresetId;
  readonly yaw: number;
  readonly pitch: number;
}

const PAD_WIDTH = 320;
const PAD_HEIGHT = 168;
const INK_STROKE_COLOR = "oklch(0.2 0.02 255)";
const PAPER_FILL_COLOR = "oklch(0.985 0.008 88)";
const PAPER_RULE_COLOR = "oklch(0.88 0.015 84)";

function renderStrokesToCanvas(
  canvas: HTMLCanvasElement | null,
  strokes: readonly SketchStroke[],
  activePoints: readonly SketchPoint[],
): void {
  if (!canvas) return;
  let context: CanvasRenderingContext2D | null = null;
  try {
    context = canvas.getContext("2d");
  } catch {
    return;
  }
  if (!context) return;

  context.fillStyle = PAPER_FILL_COLOR;
  context.fillRect(0, 0, canvas.width, canvas.height);

  // 컷 테두리 가이드를 얇게 그려 실제 원고 패드처럼 읽히게 한다.
  context.strokeStyle = PAPER_RULE_COLOR;
  context.lineWidth = 1;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  context.strokeStyle = INK_STROKE_COLOR;
  context.lineWidth = 2.6;
  context.lineCap = "round";
  context.lineJoin = "round";

  const drawPath = (points: readonly SketchPoint[]) => {
    if (points.length === 0) return;
    context.beginPath();
    const first = points[0];
    if (!first) return;
    context.moveTo(first.x * canvas.width, first.y * canvas.height);
    if (points.length === 1) {
      context.lineTo(first.x * canvas.width + 0.5, first.y * canvas.height + 0.5);
    } else {
      for (let index = 1; index < points.length; index += 1) {
        const point = points[index];
        if (!point) continue;
        context.lineTo(point.x * canvas.width, point.y * canvas.height);
      }
    }
    context.stroke();
  };

  for (const stroke of strokes) {
    drawPath(stroke.points);
  }
  if (activePoints.length > 0) {
    drawPath(activePoints);
  }
}

function resolveRelativeCanvasPoint(
  event: ReactPointerEvent<HTMLCanvasElement>,
): SketchPoint {
  const rect = event.currentTarget.getBoundingClientRect();
  const width = rect.width > 0 ? rect.width : PAD_WIDTH;
  const height = rect.height > 0 ? rect.height : PAD_HEIGHT;
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / height));
  return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
}

function capturePointerSafely(element: HTMLCanvasElement, pointerId: number): void {
  if (typeof element.setPointerCapture !== "function") return;
  try {
    element.setPointerCapture(pointerId);
  } catch {
    return;
  }
}

/**
 * 공개 홈(/) 10초 인터랙티브 증명 3종 밴드.
 * 닫힌 아코디언에 숨기지 않고 첫 스크롤에 바로 배치해 세 가지 핵심 가치를 직접 눌러 검증한다.
 */
export function HomeTenSecondProofStrip() {
  const bi = useBilingualLocalizer("domains.marketing.HomeTenSecondProofStrip");

  // Demo 1: 3D 구도 잡아 컷에 넣기
  const [sceneId, setSceneId] = useState<ScenePresetId>("classroom");
  const [yaw, setYaw] = useState<number>(SCENE_PRESETS[0].defaultYaw);
  const [pitch, setPitch] = useState<number>(SCENE_PRESETS[0].defaultPitch);
  const [stamped, setStamped] = useState<StampedPanelAngle | null>(null);

  const liveGeometry = useMemo(
    () => projectSceneWireframe(sceneId, yaw, pitch),
    [sceneId, yaw, pitch],
  );
  const panelGeometry = useMemo(
    () => (stamped ? projectSceneWireframe(stamped.presetId, stamped.yaw, stamped.pitch) : liveGeometry),
    [stamped, liveGeometry],
  );
  const activeScene = getScenePreset(sceneId);
  const stampedScene = stamped ? getScenePreset(stamped.presetId) : null;

  const selectScenePreset = (nextId: ScenePresetId) => {
    const preset = getScenePreset(nextId);
    setSceneId(preset.id);
    setYaw(preset.defaultYaw);
    setPitch(preset.defaultPitch);
  };

  const applyAngleToPanel = () => {
    setStamped({ presetId: sceneId, yaw, pitch });
  };

  // Demo 2: 몇 획 그리고 새로고침해 보세요 (IndexedDB fail-closed)
  const [persistenceSupported, setPersistenceSupported] = useState<boolean>(false);
  const [strokes, setStrokes] = useState<readonly SketchStroke[]>([]);
  const [savedFlag, setSavedFlag] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<boolean>(false);
  const activePointsRef = useRef<SketchPoint[]>([]);

  useEffect(() => {
    let active = true;
    void probeHomeDemoPersistence().then(async (probe) => {
      if (!active || !probe.supported) return;
      const restored = await loadHomeDemoStrokes();
      if (!active) return;
      setStrokes(restored);
      setSavedFlag(restored.length > 0);
      setPersistenceSupported(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!persistenceSupported) return;
    renderStrokesToCanvas(canvasRef.current, strokes, []);
  }, [persistenceSupported, strokes]);

  const commitNewStroke = (points: readonly SketchPoint[]) => {
    if (points.length === 0) return;
    const nextStroke: SketchStroke = {
      id: `stroke-${Date.now()}-${strokes.length}`,
      points,
    };
    const nextStrokes = [...strokes, nextStroke];
    setStrokes(nextStrokes);
    void saveHomeDemoStrokes(nextStrokes).then((ok) => {
      if (ok) setSavedFlag(true);
    });
  };

  const handlePadPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    capturePointerSafely(event.currentTarget, event.pointerId);
    const point = resolveRelativeCanvasPoint(event);
    activePointsRef.current = [point];
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current);
  };

  const handlePadPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const point = resolveRelativeCanvasPoint(event);
    activePointsRef.current = [...activePointsRef.current, point];
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current);
  };

  const handlePadPointerFinish = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const finished = activePointsRef.current;
    activePointsRef.current = [];
    commitNewStroke(finished);
  };

  const handleAddSampleStroke = () => {
    const sample = createSampleDemoStroke(strokes.length);
    const nextStrokes = [...strokes, sample];
    setStrokes(nextStrokes);
    void saveHomeDemoStrokes(nextStrokes).then((ok) => {
      if (ok) setSavedFlag(true);
    });
  };

  const handleClearPad = () => {
    drawingRef.current = false;
    activePointsRef.current = [];
    setStrokes([]);
    setSavedFlag(false);
    renderStrokesToCanvas(canvasRef.current, [], []);
    void clearHomeDemoStrokes();
  };

  // Demo 3: 대사 치면 말풍선 + PD 레드라인
  const [dialoguePresetId, setDialoguePresetId] = useState<string>(DIALOGUE_PRESETS[0].id);
  const [customDialogue, setCustomDialogue] = useState<string | null>(null);
  const [tailDirection, setTailDirection] = useState<BalloonTailDirection>("bottom-left");
  const [showRedline, setShowRedline] = useState<boolean>(false);

  const activeDialoguePreset = DIALOGUE_PRESETS.find((item) => item.id === dialoguePresetId) ?? DIALOGUE_PRESETS[0];
  const localizedPresetLine = bi(activeDialoguePreset.text.ko, activeDialoguePreset.text.en);
  const currentDialogueInput = customDialogue ?? localizedPresetLine;
  const balloonMetrics = evaluateBalloonMetrics(currentDialogueInput, localizedPresetLine);

  const proofCount = persistenceSupported ? 3 : 2;
  const demo3StepNumber = persistenceSupported ? "03" : "02";

  return (
    <section
      className="hip-band"
      data-home-identity-band="ten-second-proof"
      aria-labelledby="home-ten-second-proof-title"
    >
      <div className="hip-header">
        <span className="hip-kicker">
          <Sparkles size={14} aria-hidden="true" />
          {bi("10초 만에 직접 확인", "Verify in 10 seconds")}
        </span>
        <h2 id="home-ten-second-proof-title">
          {bi(
            "웹툰 한 화가 완성되는 흐름, 지금 바로 눌러 확인하세요",
            "Test the core webtoon workflow right inside this browser tab",
          )}
        </h2>
        <p>
          {bi(
            "앱 다섯 개를 오가던 배경 구도 잡기, 기기 우선 저장, 말풍선 식자와 PD 피드백을 로그인 없이 10초 안에 시험해 볼 수 있습니다.",
            "Try 3D scene framing, device-first sketch saving, and live speech balloons with editor redlines — no login required.",
          )}
        </p>
      </div>

      <div className="hip-proof-grid" data-proof-count={String(proofCount)}>
        {/* Demo 1: 구도 잡아 컷에 넣기 */}
        <article className="hip-card" data-proof-card="angle-to-panel" aria-labelledby="hip-demo-1-title">
          <div className="hip-card-head">
            <span className="hip-card-step hip-tabular">
              <Camera size={14} aria-hidden="true" />
              01 · {bi("3D 구도 → 컷 배경", "3D angle → Panel")}
            </span>
            <h3 id="hip-demo-1-title">{bi("구도 잡아 컷에 넣기", "Frame a 3D angle into a panel")}</h3>
            <p>
              {bi(
                "3D 배경 프로그램에서 따로 캡처하지 않고, 카메라 각도를 맞춘 뒤 바로 컷 선화로 얹습니다.",
                "Dial the camera angle and stamp crisp perspective line-tone straight into your panel.",
              )}
            </p>
          </div>

          <div className="hip-chip-group" role="group" aria-label={bi("3D 장면 프리셋 선택", "Select 3D scene preset")}>
            {SCENE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="hip-chip min-h-11"
                aria-pressed={sceneId === preset.id}
                onClick={() => selectScenePreset(preset.id)}
              >
                {bi(preset.label.ko, preset.label.en)}
              </button>
            ))}
          </div>

          <div className="hip-scene-stages">
            <div className="hip-scene-box">
              <span className="hip-scene-label">
                <span>{bi("3D 카메라", "3D camera")}</span>
                <span className="hip-tabular">{yaw}° / {pitch}°</span>
              </span>
              <svg
                className="hip-scene-svg hip-scene-svg--camera"
                viewBox={`0 0 ${SCENE_VIEWBOX_WIDTH} ${SCENE_VIEWBOX_HEIGHT}`}
                role="img"
                aria-label={bi(
                  `${activeScene.label.ko} 3D 카메라 미리보기, 좌우 ${yaw}도 상하 ${pitch}도`,
                  `${activeScene.label.en} 3D camera preview at yaw ${yaw} degrees and pitch ${pitch} degrees`,
                )}
              >
                <line
                  className="hip-svg-horizon"
                  x1={0}
                  y1={liveGeometry.horizonY}
                  x2={SCENE_VIEWBOX_WIDTH}
                  y2={liveGeometry.horizonY}
                />
                <circle className="hip-svg-vp" cx={liveGeometry.vanishingX} cy={liveGeometry.horizonY} r={3.2} />
                {liveGeometry.segments.map((line) => (
                  <line
                    key={line.id}
                    x1={line.x1}
                    y1={line.y1}
                    x2={line.x2}
                    y2={line.y2}
                    className={line.kind === "structure" ? "hip-svg-line-structure" : "hip-svg-line-detail"}
                  />
                ))}
              </svg>
            </div>

            <div className="hip-scene-box hip-scene-box--panel" data-panel-stamped={stamped ? "true" : "false"}>
              <span className="hip-scene-label">
                <span>{bi("웹툰 컷", "Webtoon panel")}</span>
                <span className="hip-tabular">
                  {stamped ? bi("선화·톤 적용됨", "Stamped") : bi("대기 중", "Ready")}
                </span>
              </span>
              <svg
                className="hip-scene-svg"
                viewBox={`0 0 ${SCENE_VIEWBOX_WIDTH} ${SCENE_VIEWBOX_HEIGHT}`}
                role="img"
                aria-label={stamped && stampedScene
                  ? bi(
                    `${stampedScene.label.ko} 구도가 적용된 웹툰 컷, 좌우 ${stamped.yaw}도 상하 ${stamped.pitch}도`,
                    `Webtoon panel stamped with ${stampedScene.label.en} at yaw ${stamped.yaw} degrees and pitch ${stamped.pitch} degrees`,
                  )
                  : bi("구도 적용 대기 중인 웹툰 컷", "Webtoon panel awaiting angle stamp")}
              >
                {stamped && panelGeometry.polygons.map((polygon) => (
                  <polygon
                    key={polygon.id}
                    points={polygon.points}
                    className={`hip-svg-tone-${polygon.shade}`}
                  />
                ))}
                {panelGeometry.segments.map((line) => (
                  <line
                    key={`panel-${line.id}`}
                    x1={line.x1}
                    y1={line.y1}
                    x2={line.x2}
                    y2={line.y2}
                    className={
                      stamped
                        ? (line.kind === "structure" ? "hip-svg-line-structure" : "hip-svg-line-detail")
                        : "hip-svg-line-ghost"
                    }
                  />
                ))}
              </svg>
            </div>
          </div>

          <div className="hip-slider-list">
            <label className="hip-slider-row">
              <span className="hip-slider-head">
                <span>{bi("좌우 회전 각도", "Horizontal yaw")}</span>
                <span className="hip-tabular">{yaw}°</span>
              </span>
              <input
                type="range"
                min={YAW_MIN}
                max={YAW_MAX}
                step={1}
                value={yaw}
                aria-label={bi("카메라 좌우 회전 각도", "Camera horizontal yaw angle")}
                onChange={(event) => setYaw(Number(event.target.value))}
              />
            </label>
            <label className="hip-slider-row">
              <span className="hip-slider-head">
                <span>{bi("카메라 높낮이", "Camera pitch")}</span>
                <span className="hip-tabular">{pitch}°</span>
              </span>
              <input
                type="range"
                min={PITCH_MIN}
                max={PITCH_MAX}
                step={1}
                value={pitch}
                aria-label={bi("카메라 상하 높낮이 각도", "Camera vertical pitch angle")}
                onChange={(event) => setPitch(Number(event.target.value))}
              />
            </label>
          </div>

          <div className="hip-card-actions">
            <button type="button" className="hip-btn-primary min-h-11" onClick={applyAngleToPanel}>
              <Layers size={16} aria-hidden="true" />
              {bi("이 구도로 컷에 넣기", "Stamp angle into panel")}
            </button>
          </div>
          <p className="hip-status-note hip-tabular" aria-live="polite">
            {stamped && stampedScene
              ? bi(
                `${stampedScene.label.ko} (${stamped.yaw}° / ${stamped.pitch}°) 선화와 톤이 컷에 바로 반영되었습니다.`,
                `${stampedScene.label.en} (${stamped.yaw}° / ${stamped.pitch}°) line-tone stamped into the panel.`,
              )
              : bi(
                `현재 구도: ${activeScene.label.ko} · ${activeScene.caption.ko}`,
                `Current preset: ${activeScene.label.en} · ${activeScene.caption.en}`,
              )}
          </p>
        </article>

        {/* Demo 2: 몇 획 그리고 새로고침해 보세요 (IndexedDB 지원 환경에서만 표시) */}
        {persistenceSupported && (
          <article className="hip-card" data-proof-card="local-sketch" aria-labelledby="hip-demo-2-title">
            <div className="hip-card-head">
              <span className="hip-card-step hip-tabular">
                <PenTool size={14} aria-hidden="true" />
                02 · {bi("기기 우선 보관", "Device-first storage")}
              </span>
              <h3 id="hip-demo-2-title">
                {bi("몇 획 그리고 새로고침해 보세요", "Sketch a few lines, then reload")}
              </h3>
              <p>
                {bi(
                  "로그인하지 않아도 그린 선이 내 기기에 바로 남습니다. 페이지를 새로고침해도 스케치가 유지됩니다.",
                  "Even without signing in, your strokes stay on this device — reload the page to verify.",
                )}
              </p>
            </div>

            <div className="hip-pad-frame">
              <canvas
                ref={canvasRef}
                className="hip-pad-canvas"
                width={PAD_WIDTH}
                height={PAD_HEIGHT}
                aria-label={bi("로컬 저장 확인용 미니 스케치 패드", "Mini sketchpad to verify local persistence")}
                onPointerDown={handlePadPointerDown}
                onPointerMove={handlePadPointerMove}
                onPointerUp={handlePadPointerFinish}
                onPointerCancel={handlePadPointerFinish}
              />
              {strokes.length === 0 && (
                <span className="hip-pad-hint" aria-hidden="true">
                  {bi("여기에 몇 획 자유롭게 그려 보세요", "Draw a few strokes right here")}
                </span>
              )}
            </div>

            <div className="hip-pad-meta hip-tabular" aria-live="polite">
              <span>
                {bi(`${strokes.length}획 기록`, `${strokes.length} stroke(s)`)}
              </span>
              <span>
                {savedFlag
                  ? bi("내 기기에 보관됨 · 새로고침 테스트 가능", "Kept on this device · safe to reload")
                  : bi("그리면 즉시 기기에 보관됩니다", "Saved to this device as you draw")}
              </span>
            </div>

            <div className="hip-card-actions">
              <button type="button" className="hip-btn-secondary min-h-11" onClick={handleAddSampleStroke}>
                <PenTool size={15} aria-hidden="true" />
                {bi("샘플 획 긋기", "Add sample stroke")}
              </button>
              <button
                type="button"
                className="hip-btn-secondary min-h-11"
                onClick={handleClearPad}
                disabled={strokes.length === 0}
              >
                <Eraser size={15} aria-hidden="true" />
                {bi("지우기", "Clear")}
              </button>
            </div>
          </article>
        )}

        {/* Demo 3: 대사 치면 말풍선 + PD 레드라인 */}
        <article className="hip-card" data-proof-card="dialogue-redline" aria-labelledby="hip-demo-3-title">
          <div className="hip-card-head">
            <span className="hip-card-step hip-tabular">
              <MessageSquareText size={14} aria-hidden="true" />
              {demo3StepNumber} · {bi("식자 · 팀 피드백", "Lettering & review")}
            </span>
            <h3 id="hip-demo-3-title">
              {bi("대사 치면 말풍선 + PD 레드라인", "Live speech balloon + editor redline")}
            </h3>
            <p>
              {bi(
                "포토샵으로 식자하고 메신저로 캡처를 주고받던 과정을 한 컷 위에서 바로 끝냅니다.",
                "Type dialogue, aim the balloon tail, and inspect an editor redline pin right on the panel.",
              )}
            </p>
          </div>

          <div className="hip-chip-group" role="group" aria-label={bi("예시 대사 선택", "Choose sample dialogue")}>
            {DIALOGUE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="hip-chip min-h-11"
                aria-pressed={customDialogue === null && dialoguePresetId === preset.id}
                onClick={() => {
                  setDialoguePresetId(preset.id);
                  setCustomDialogue(null);
                }}
              >
                {bi(preset.label.ko, preset.label.en)}
              </button>
            ))}
          </div>

          <label className="sr-only" htmlFor="hip-dialogue-input">
            {bi("컷 대사 입력", "Enter panel dialogue")}
          </label>
          <input
            id="hip-dialogue-input"
            className="hip-dialogue-input"
            type="text"
            value={currentDialogueInput}
            maxLength={80}
            aria-label={bi("컷 대사 입력", "Enter panel dialogue")}
            placeholder={bi("대사를 직접 입력해 보세요", "Type dialogue here")}
            onChange={(event) => setCustomDialogue(event.target.value)}
          />

          <div className="hip-balloon-stage">
            <div className="hip-balloon-wrap">
              <div className="hip-balloon" data-tail={tailDirection}>
                <span>{balloonMetrics.displayText}</span>
                <span className="hip-balloon-tail" aria-hidden="true" />
              </div>
            </div>
            {showRedline && (
              <div className="hip-redline-card" role="note" data-pd-redline="visible">
                <strong>
                  <Pin size={13} aria-hidden="true" />
                  {bi(PD_REDLINE_NOTE.author.ko, PD_REDLINE_NOTE.author.en)}
                </strong>
                <span>{bi(PD_REDLINE_NOTE.message.ko, PD_REDLINE_NOTE.message.en)}</span>
              </div>
            )}
          </div>

          <div className="hip-chip-group" role="group" aria-label={bi("말풍선 꼬리 방향", "Balloon tail direction")}>
            {BALLOON_TAIL_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="hip-chip min-h-11"
                aria-pressed={tailDirection === option.id}
                onClick={() => setTailDirection(option.id)}
              >
                {bi(option.label.ko, option.label.en)}
              </button>
            ))}
          </div>

          <div className="hip-card-actions">
            <button
              type="button"
              className="hip-btn-secondary min-h-11"
              aria-pressed={showRedline}
              onClick={() => setShowRedline((value) => !value)}
            >
              {showRedline ? <Check size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
              {showRedline
                ? bi("PD 레드라인 숨기기", "Hide editor redline")
                : bi("PD 레드라인 보기", "Show editor redline")}
            </button>
          </div>
          <p className="hip-status-note hip-tabular">
            {bi(
              `모바일 예상 ${balloonMetrics.estimatedLines}줄 · ${balloonMetrics.charCount}자`,
              `Est. ${balloonMetrics.estimatedLines} mobile line(s) · ${balloonMetrics.charCount} chars`,
            )}
          </p>
        </article>
      </div>
    </section>
  );
}
