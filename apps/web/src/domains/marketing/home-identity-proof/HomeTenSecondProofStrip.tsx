import {
  Camera,
  Check,
  Eraser,
  Layers,
  MessageSquareText,
  PenTool,
  Pin,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useTactileRipple } from "@/shared/hooks/use-tactile-ripple";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import {
  BALLOON_TAIL_OPTIONS,
  clearHomeDemoStrokes,
  createSampleDemoStroke,
  DIALOGUE_PRESETS,
  evaluateBalloonMetrics,
  getScenePreset,
  loadHomeDemoStrokes,
  MAX_DEMO_STROKES,
  MAX_POINTS_PER_STROKE,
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
import {
  capturePointerSafely,
  PAD_HEIGHT,
  PAD_WIDTH,
  renderStrokesToCanvas,
  resolveRelativeCanvasPoint,
} from "./home-sketch-pad-canvas";
import "./home-identity-proof.css";

interface StampedPanelAngle {
  readonly presetId: ScenePresetId;
  readonly yaw: number;
  readonly pitch: number;
}

type PersistenceState = "pending" | "yes" | "no";

/**
 * 공개 홈(/) 10초 인터랙티브 증명 3종 밴드.
 * 닫힌 아코디언에 숨기지 않고 첫 스크롤에 바로 배치해 핵심 제작 흐름을 직접 눌러 검증한다.
 */
export function HomeTenSecondProofStrip() {
  const bi = useBilingualLocalizer("domains.marketing.HomeTenSecondProofStrip");
  const { triggerRipple } = useTactileRipple();

  // Demo 1: 3D 구도 잡아 컷에 넣기
  const [sceneId, setSceneId] = useState<ScenePresetId>("classroom");
  const [yaw, setYaw] = useState<number>(SCENE_PRESETS[0].defaultYaw);
  const [pitch, setPitch] = useState<number>(SCENE_PRESETS[0].defaultPitch);
  const [stamped, setStamped] = useState<StampedPanelAngle | null>(null);
  const [stampCount, setStampCount] = useState<number>(0);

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
    setStampCount((count) => count + 1);
  };

  // Demo 2: 몇 획 그리고 새로고침해 보세요 (IndexedDB tri-state + 단조 시퀀스 보호)
  const [persistenceState, setPersistenceState] = useState<PersistenceState>("pending");
  const [strokes, setStrokes] = useState<readonly SketchStroke[]>([]);
  const [savedFlag, setSavedFlag] = useState<boolean>(false);
  const [saveFailed, setSaveFailed] = useState<boolean>(false);
  const [touchDrawArmed, setTouchDrawArmed] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const activePointsRef = useRef<SketchPoint[]>([]);
  const saveSeqRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    void probeHomeDemoPersistence().then(async (probe) => {
      if (!active) return;
      if (!probe.supported) {
        setPersistenceState("no");
        return;
      }
      const restored = await loadHomeDemoStrokes();
      if (!active) return;
      setStrokes(restored);
      setSavedFlag(restored.length > 0);
      setSaveFailed(false);
      setPersistenceState("yes");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (persistenceState !== "yes") return;
    renderStrokesToCanvas(canvasRef.current, strokes, []);
  }, [persistenceState, strokes]);

  const persistStrokes = (nextStrokes: readonly SketchStroke[]) => {
    const seq = ++saveSeqRef.current;
    const operation = nextStrokes.length > 0 ? saveHomeDemoStrokes(nextStrokes) : clearHomeDemoStrokes();
    void operation.then((ok) => {
      if (seq !== saveSeqRef.current) return;
      setSavedFlag(ok && nextStrokes.length > 0);
      setSaveFailed(!ok);
    });
  };

  const commitNewStroke = (points: readonly SketchPoint[]) => {
    if (points.length === 0) return;
    const nonce = Math.random().toString(36).slice(2, 7);
    const nextStroke: SketchStroke = {
      id: `stroke-${Date.now()}-${strokes.length}-${nonce}`,
      points: points.slice(0, MAX_POINTS_PER_STROKE),
    };
    const nextStrokes = [...strokes, nextStroke].slice(-MAX_DEMO_STROKES);
    setStrokes(nextStrokes);
    setSaveFailed(false);
    persistStrokes(nextStrokes);
  };

  const finishActivePointer = () => {
    pointerIdRef.current = null;
    const finished = activePointsRef.current;
    activePointsRef.current = [];
    commitNewStroke(finished);
  };

  const handlePadPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch" && !touchDrawArmed) return;
    if (pointerIdRef.current !== null || event.isPrimary === false || event.button !== 0) return;
    pointerIdRef.current = event.pointerId;
    capturePointerSafely(event.currentTarget, event.pointerId);
    const point = resolveRelativeCanvasPoint(event);
    activePointsRef.current = [point];
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current);
  };

  const handlePadPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current === null || event.pointerId !== pointerIdRef.current) return;
    if (event.buttons === 0) {
      finishActivePointer();
      return;
    }
    if (activePointsRef.current.length < MAX_POINTS_PER_STROKE) {
      activePointsRef.current.push(resolveRelativeCanvasPoint(event));
    }
    renderStrokesToCanvas(canvasRef.current, strokes, activePointsRef.current);
  };

  const handlePadPointerFinish = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current === null || event.pointerId !== pointerIdRef.current) return;
    finishActivePointer();
  };

  const handleAddSampleStroke = () => {
    const sample = createSampleDemoStroke(strokes.length);
    const nextStrokes = [...strokes, sample].slice(-MAX_DEMO_STROKES);
    setStrokes(nextStrokes);
    setSaveFailed(false);
    persistStrokes(nextStrokes);
  };

  const handleClearPad = () => {
    if (strokes.length === 0 && !saveFailed) return;
    pointerIdRef.current = null;
    activePointsRef.current = [];
    setStrokes([]);
    setSavedFlag(false);
    setSaveFailed(false);
    renderStrokesToCanvas(canvasRef.current, [], []);
    persistStrokes([]);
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

  const proofCount = persistenceState === "no" ? 2 : 3;
  const demo3StepNumber = persistenceState === "no" ? "02" : "03";

  return (
    <section
      className="hip-band"
      data-home-identity-band="ten-second-proof"
      aria-labelledby="home-ten-second-proof-title"
    >
      <div className="hip-header">
        <span className="hip-kicker">
          <Layers size={14} aria-hidden="true" />
          {bi("10초 만에 직접 체험", "Try it in 10 seconds")}
        </span>
        <h2 id="home-ten-second-proof-title">
          {bi(
            "설치 전에 여기서 바로 만져 보고 확인하세요",
            "Test the core webtoon workflow right inside this browser tab",
          )}
        </h2>
        <p>
          {persistenceState === "yes"
            ? bi(
              "3D 배경 구도 잡기, 새로고침에도 남는 브라우저 스케치, 말풍선 식자와 PD 피드백까지 — 로그인 없이 10초 안에 직접 시험해 볼 수 있어요.",
              "Try 3D scene framing, reload-persistent browser sketching, and live speech balloons with editor redlines — no login required.",
            )
            : bi(
              "3D 배경 구도 잡기부터 말풍선 식자·PD 피드백까지 — 로그인 없이 10초 안에 직접 시험해 볼 수 있어요.",
              "Try 3D scene framing and live speech balloons with editor redlines — no login required.",
            )}
        </p>
      </div>

      <div className="hip-proof-grid" data-proof-count={String(proofCount)}>
        {/* Demo 1: 구도 잡아 컷에 넣기 */}
        <article
          className="hip-card"
          data-proof-card="angle-to-panel"
          data-spectrum-domain="3d"
          aria-labelledby="hip-demo-1-title"
        >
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

            <div
              key={`panel-box-${stampCount}`}
              className={stamped ? "hip-scene-box hip-scene-box--panel ink-stamp-ring" : "hip-scene-box hip-scene-box--panel"}
              data-panel-stamped={stamped ? "true" : "false"}
            >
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
            <button
              type="button"
              className="hip-btn-primary fx-press fx-sheen fx-ripple min-h-11"
              onPointerDown={triggerRipple}
              onClick={applyAngleToPanel}
            >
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

        {/* Demo 2: 프로브 진행 중 고정 높이 자리표시자 -> 레이아웃 점프와 번호 깜빡임 방지 */}
        {persistenceState === "pending" && (
          <article
            className="hip-card hip-card--pending"
            data-proof-card="local-sketch-pending"
            data-spectrum-domain="draw"
            aria-busy="true"
            aria-label={bi("브라우저 저장 기능 확인 중", "Checking browser storage support")}
          >
            <div className="hip-card-head">
              <span className="hip-card-step hip-tabular">
                <PenTool size={14} aria-hidden="true" />
                02 · {bi("브라우저 저장 확인", "Checking storage")}
              </span>
              <h3>{bi("스케치 패드를 준비하고 있어요", "Preparing the sketchpad")}</h3>
              <p>
                {bi(
                  "현재 브라우저에서 새로고침 유지 데모를 쓸 수 있는지 확인하는 중입니다.",
                  "Checking whether reload persistence is available in this browser.",
                )}
              </p>
            </div>
            <div className="hip-pending-surface" aria-hidden="true" />
          </article>
        )}

        {/* Demo 2: 몇 획 그리고 새로고침해 보세요 (IndexedDB 지원 확인 시) */}
        {persistenceState === "yes" && (
          <article
            className="hip-card"
            data-proof-card="local-sketch"
            data-spectrum-domain="draw"
            aria-labelledby="hip-demo-2-title"
          >
            <div className="hip-card-head">
              <span className="hip-card-step hip-tabular">
                <PenTool size={14} aria-hidden="true" />
                02 · {bi("브라우저 우선 보관", "Browser-first storage")}
              </span>
              <h3 id="hip-demo-2-title">
                {bi("몇 획 그리고 새로고침해 보세요", "Sketch a few lines, then reload")}
              </h3>
              <p>
                {bi(
                  "로그인하지 않아도 그린 선이 이 브라우저에 남습니다(시크릿 창·사이트 데이터 삭제 시 지워짐).",
                  "Even without signing in, your strokes stay in this browser across reloads (cleared in private windows or when site data is cleared).",
                )}
              </p>
            </div>

            <div className="hip-pad-frame">
              <canvas
                ref={canvasRef}
                role="img"
                className="hip-pad-canvas"
                data-touch-draw={touchDrawArmed ? "armed" : undefined}
                width={PAD_WIDTH}
                height={PAD_HEIGHT}
                aria-label={bi("로컬 저장 확인용 미니 스케치 패드", "Mini sketchpad to verify local persistence")}
                onPointerDown={handlePadPointerDown}
                onPointerMove={handlePadPointerMove}
                onPointerUp={handlePadPointerFinish}
                onPointerCancel={handlePadPointerFinish}
                onLostPointerCapture={handlePadPointerFinish}
              />
              {strokes.length === 0 && (
                <span className="hip-pad-hint" aria-hidden="true">
                  {bi("여기에 몇 획 자유롭게 그려 보세요", "Draw a few strokes right here")}
                </span>
              )}
            </div>

            <div className="hip-pad-meta hip-tabular" aria-live="polite">
              <span>{bi(`${strokes.length}획 기록`, `${strokes.length} stroke(s)`)}</span>
              <span className={saveFailed ? "hip-pad-error" : undefined}>
                {saveFailed
                  ? bi("이 브라우저에 저장하지 못했어요", "Couldn't save in this browser")
                  : savedFlag
                    ? bi("이 브라우저에 보관됨 · 새로고침 테스트 가능", "Kept in this browser · safe to reload")
                    : bi("그리면 이 브라우저에 바로 보관됩니다", "Saved in this browser as you draw")}
              </span>
            </div>

            <div className="hip-card-actions">
              <button type="button" className="hip-btn-secondary min-h-11" aria-pressed={touchDrawArmed} onClick={() => setTouchDrawArmed((armed) => !armed)}>
                <PenTool size={15} aria-hidden="true" />
                {touchDrawArmed ? bi("손가락 그리기 끄기", "Disable touch draw") : bi("손가락 그리기 켜기", "Enable touch draw")}
              </button>
              <button type="button" className="hip-btn-secondary min-h-11" onClick={handleAddSampleStroke}>
                <PenTool size={15} aria-hidden="true" />{bi("샘플 획 긋기", "Add sample stroke")}
              </button>
              <button type="button" className="hip-btn-secondary min-h-11" aria-disabled={strokes.length === 0 && !saveFailed} onClick={handleClearPad}>
                <Eraser size={15} aria-hidden="true" />{bi("지우기", "Clear")}
              </button>
            </div>
          </article>
        )}

        {/* Demo 3: 대사 치면 말풍선 + PD 레드라인 */}
        <article
          className="hip-card"
          data-proof-card="dialogue-redline"
          data-spectrum-domain="collab"
          aria-labelledby="hip-demo-3-title"
        >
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
                "별도 이미지 편집기로 식자하고 메신저로 캡처를 주고받던 과정을 한 컷 위에서 바로 끝냅니다.",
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
            <div className="hip-redline-live" aria-live="polite">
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
              {bi("PD 레드라인", "Editor redline")}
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
