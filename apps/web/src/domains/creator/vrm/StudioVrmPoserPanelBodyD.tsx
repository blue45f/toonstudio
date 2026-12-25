/**
  type PropAttachmentConfig,
 * Studio VRM poser view slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this component destructures the original local names.
 */
import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  Lock,
  Compass,
  Webcam,
} from "lucide-react";
import { StudioDeviceStorageMessage } from "../storage-feedback/StudioDeviceStorageMessage";
import { StudioVrmPhysicsSettingsSection } from "./StudioVrmPhysicsSettingsSection";
import {
  cx,
} from "./studio-vrm-poser-helpers";
import {
  hasStudioVrmWebcamSessionConsent,
  rememberStudioVrmWebcamSessionConsent,
} from "./studio-vrm-poser-preferences-sqlite"; // session-only key: "studio_webcam_consent"
import {
  DEFAULT_BONE_OFFSETS,
  SCENE_PROPS,
  SCENE_PROP_RENDERABLE_IDS,
} from "./studio-vrm-procedural-scene-props";
import {
  propDefById,
} from "./studio-vrm-props";
import {
  StudioVrmScenePropVisual,
} from "./StudioVrmSemanticVisual";
import { frozenStatus4Text } from "../studio-media-poser-status-i18n";
import {
  useScenePropCategoryName,
  useScenePropName,
  useScenePropsText,
  useWebcamText,
} from "./studio-vrm-scene-props-i18n";
import type {
  ScenePropAttachmentConfig as PropAttachmentConfig,
} from "./studio-vrm-scene-props";
import type {
  TrackingOptions,
} from "./studio-vrm-webcam-tracking";
import { StudioVrmWebcamDetectionStatus } from "./StudioVrmWebcamDetectionStatus";
import { StudioVrmWebcamFreezeButton } from "./StudioVrmWebcamFreezeButton";
import {
  CONTROL_BUTTON,
} from "./StudioVrmPoserTypes";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";
import type {
  VRMHumanBoneName,
} from "@pixiv/three-vrm";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const SLIDER_CLASS = "h-7 w-full accent-accent pointer-coarse:h-11";

export function StudioVrmPoserPanelBodyD({ h }: { h: StudioVrmPoserHost }) {
  const {
    vrm,
    activeProps,
    setActiveProps,
    propAttachments,
    setPropAttachments,
    selectedPropId,
    setSelectedPropId,
    vrmPhysics,
    physicsPreview,
    setPhysicsPreview,
    springJointCount,
    webcamActive,
    setWebcamActive,
    webcamLoading,
    webcamError,
    setWebcamError,
    webcamErrorStage,
    setWebcamErrorStage,
    showConsent,
    setShowConsent,
    webcamConsentGranted,
    setWebcamConsentGranted,
    faceDetected,
    trackingOptions,
    setTrackingOptions,
    browserPermissionState,
    setBrowserPermissionState,
    calibrating,
    calibrationCountdown,
    calibrationProgress,
    calibrated,
    calibrationPersistenceStatus,
    calibrationPersistenceMessage,
    faceLostLong,
    videoRef,
    handlePanelTabChange,
    hideOnTab,
    handleStartCalibration,
    handleClearCalibration,
    handleCapturePose,
    updatePhysics,
    resettlePhysics,
    resetPhysics,
  } = h;
  const text = useScenePropsText();
  const propName = useScenePropName();
  const categoryName = useScenePropCategoryName();
  const webcamText = useWebcamText();
  const detected = { face: Boolean(faceDetected), body: Boolean(h.bodyDetected), hand: Boolean(h.handDetected) };
  return (
              <>
              <StudioVrmPhysicsSettingsSection
                hidden={hideOnTab("scene")}
                vrm={vrm}
                springJointCount={springJointCount}
                vrmPhysics={vrmPhysics}
                physicsPreview={physicsPreview}
                setPhysicsPreview={setPhysicsPreview}
                updatePhysics={updatePhysics}
                resettlePhysics={resettlePhysics}
                resetPhysics={resetPhysics}
              />

              {/* ── 웹캠 실시간 페이스 트래킹 ───────────────────────────── */}
              <details hidden={hideOnTab("face")} className="group mt-4 rounded-xl border border-line bg-card/45 [word-break:keep-all]">
                <summary className={cx("flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden", FOCUS_RING)}>
                  <Webcam size={15} className="text-accent" aria-hidden />
                  {webcamText("title")}
                  <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                </summary>
                <div className="border-t border-line/40 px-3 pb-3 pt-2.5">
                {!vrm ? (
                  <p className="rounded-lg border border-dashed border-line/70 bg-card/40 px-2.5 py-2 text-xs text-fg-3">
                    {frozenStatus4Text("studio.frozenStatus4.vrmD.loadModelFirst", "모델을 먼저 불러오세요.")}
                  </p>
                ) : (
                  <>
                    <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
                      {frozenStatus4Text("studio.frozenStatus4.vrmD.webcamGuide", "내 행동과 표정을 실시간으로 따라 해요. 고정하면 지금 보이는 포즈와 표정, 손 모양이 저장돼요. 몸이 다 보이게 물러서서 얼굴이 인식되지 않으면 표정은 그대로 두고 포즈만 저장돼요.")}
                    </p>

                    {webcamActive && (
                      <div className="relative mx-auto mb-3 aspect-video max-h-[28dvh] w-full max-w-[min(100%,16rem)] overflow-hidden rounded-lg border border-line bg-canvas sm:max-h-none sm:max-w-none">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className={cx(
                            "h-full w-full object-cover",
                            trackingOptions.mirrorMode ? "scale-x-[-1]" : ""
                          )}
                        />
                        <StudioVrmWebcamDetectionStatus {...detected} />
                        {faceLostLong && !detected.body && (
                          <div
                            className="absolute inset-x-2 bottom-2 rounded bg-panel/90 px-2 py-1 text-center text-xs font-semibold text-warn"
                            role="status"
                          >
                            {frozenStatus4Text("studio.frozenStatus4.vrmD.faceNotVisible", "얼굴이 보이지 않아요. 카메라 정면으로 와 주세요")}
                          </div>
                        )}
                        {calibrating && (
                          <div
                            className="absolute inset-0 grid place-items-center bg-canvas/75 px-3 text-center"
                            role="status"
                            aria-live="polite"
                          >
                            <p className="text-xs font-semibold leading-relaxed tabular-nums text-fg">
                              {calibrationCountdown > 0
                                ? frozenStatus4Text("studio.frozenStatus4.vrmD.calibHoldStill", { count: calibrationCountdown }, "정면을 보고 무표정을 유지하세요… {count}")
                                : frozenStatus4Text("studio.frozenStatus4.vrmD.calibMeasuring", { percent: Math.round(calibrationProgress * 100) }, "측정 중… {percent}%")}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {webcamLoading && (
                      <div className="flex items-center justify-center gap-2 rounded-lg border border-line bg-card/50 py-4 text-xs text-fg-2">
                        <Loader2 className="animate-spin motion-reduce:animate-none text-accent" size={16} />
                        {frozenStatus4Text("studio.frozenStatus4.vrmD.trackingLoading", "AI 트래킹 모델 및 카메라 로딩 중...")}
                      </div>
                    )}

                    {/* 선제적 권한 상태 경고 배너 */}
                    {!webcamActive && !webcamError && typeof window !== "undefined" && (
                      <>
                        {!window.isSecureContext && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1" && (
                          <div className="mb-3 flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/10 p-3 text-xs leading-relaxed text-warn dark:text-warn">
                            <AlertTriangle className="mt-0.5 shrink-0" size={16} strokeWidth={1.5} aria-hidden />
                            <div>
                              <p className="mb-1 text-xs font-semibold">{frozenStatus4Text("studio.frozenStatus4.vrmD.insecureEnvTitle", "⚠️ 비보안 환경 접속 (카메라 비활성화)").replace(/^(?:\u26a0\ufe0f?|\s)+/u, "")}</p>
                              <p className="text-left text-xs opacity-90">
                                {webcamText("insecure")}
                                <br />
                                {window.location.protocol === "https:" ? "" : (
                                  webcamText("insecureFix", { url: `${window.location.origin.replace("http:", "https:")}${window.location.pathname}` })
                                )}
                              </p>
                            </div>
                          </div>
                        )}
                        {window.isSecureContext && browserPermissionState === "denied" && (
                          <div className="mb-3 flex items-start gap-2 rounded-lg border border-bad/25 bg-bad/10 p-3 text-xs leading-relaxed text-bad">
                            <AlertTriangle className="mt-0.5 shrink-0" size={16} strokeWidth={1.5} aria-hidden />
                            <div className="flex-1">
                              <p className="mb-1 text-xs font-semibold">{frozenStatus4Text("studio.frozenStatus4.vrmD.cameraDeniedTitle", "⚠️ 카메라 권한 차단됨 (팝업이 뜨지 않음)").replace(/^(?:\u26a0\ufe0f?|\s)+/u, "")}</p>
                              <p className="mb-1.5 text-left text-xs opacity-90">
                                {webcamText("denied")}
                              </p>
                              <ol className="list-decimal space-y-0.5 pl-4 text-xs opacity-95">
                                <li>{webcamText("deniedSite")} <strong>{webcamText("deniedSiteAddress")}</strong>{webcamText("deniedSiteAllow")}</li>
                                <li><strong>{webcamText("deniedMac")}</strong> {webcamText("deniedMacPath")} <strong>{webcamText("deniedMacOn")}</strong></li>
                                <li>{webcamText("deniedRestart")}</li>
                              </ol>
                              <button
                                type="button"
                                className={cx("mt-2 inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg pointer-coarse:min-h-11", FOCUS_RING)}
                                onClick={() => handlePanelTabChange("pose")}
                              >
                                {webcamText("usePosePresets")}
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    {webcamError && (
                      <div className="mb-3 flex flex-col gap-2 rounded-lg border border-bad/25 bg-bad/10 p-3 text-xs leading-relaxed text-bad">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 shrink-0" size={16} strokeWidth={1.5} aria-hidden />
                          <div>
                            <p className="mb-1 text-xs font-semibold">
                              {webcamErrorStage === "engine" ? frozenStatus4Text("studio.frozenStatus4.vrmD.errorEngineTitle", "동작 인식 엔진 오류") : frozenStatus4Text("studio.frozenStatus4.vrmD.errorCameraTitle", "카메라 권한 및 연결 오류")}
                            </p>
                            <p className="whitespace-pre-line text-xs opacity-90">{webcamError}</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 pl-6">
                          <button
                            type="button"
                            className={cx("inline-flex min-h-11 items-center rounded-lg border border-bad/40 px-3 text-xs font-semibold hover:bg-bad/10 pointer-coarse:min-h-11", FOCUS_RING)}
                            onClick={() => {
                              setWebcamError(null);
                              setWebcamErrorStage(null);
                              setWebcamActive(true);
                            }}
                          >
                            {webcamText("retry")}
                          </button>
                          {webcamErrorStage !== "engine" ? (
                            <button
                              type="button"
                              className={cx("inline-flex min-h-11 items-center rounded-lg border border-bad/40 px-3 text-xs font-semibold hover:bg-bad/10 pointer-coarse:min-h-11", FOCUS_RING)}
                              onClick={() => {
                                // Re-check permission state
                                setBrowserPermissionState("prompt");
                                setWebcamError(null);
                                setWebcamErrorStage(null);
                              }}
                            >
                              {webcamText("recheckPermission")}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={cx("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg pointer-coarse:min-h-11", FOCUS_RING)}
                            onClick={() => handlePanelTabChange("pose")}
                          >
                            {webcamText("usePosePresets")}
                          </button>
                        </div>
                      </div>
                    )}

                    {showConsent && !webcamActive && (
                      <div className="mb-3 mt-3 rounded-lg border border-accent/25 bg-accent-soft/30 p-3 text-xs leading-relaxed text-fg-2">
                        <p className="mb-1.5 flex items-center gap-1.5 font-bold text-accent"><Lock size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />{webcamText("consentTitle")}</p>
                        <div className="mb-2.5 space-y-1 text-xs leading-relaxed text-fg-3">
                          <p>{webcamText("consentNeeded")}</p>
                          <p className="mt-1 font-semibold text-fg">{webcamText("consentNoUpload")}</p>
                          <p>{webcamText("consentLocal")}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={cx("inline-flex min-h-11 cursor-pointer items-center rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent/90 pointer-coarse:min-h-11", FOCUS_RING)}
                            onClick={() => {
                              rememberStudioVrmWebcamSessionConsent();
                              setWebcamConsentGranted(true);
                              setShowConsent(false);
                              setWebcamActive(true);
                            }}
                          >
                            {webcamText("consentAccept")}
                          </button>
                          <button
                            type="button"
                            className={cx("inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised pointer-coarse:min-h-11", FOCUS_RING)}
                            onClick={() => setShowConsent(false)}
                          >
                            {webcamText("cancel")}
                          </button>
                        </div>
                      </div>
                    )}

                    {!webcamLoading && !showConsent && (
                      <div className="mt-3 flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className={cx(
                              CONTROL_BUTTON,
                              "flex-1",
                              webcamActive
                                ? "border-bad/35 bg-bad/10 text-bad hover:bg-bad/15"
                                : "border-accent/55 bg-accent-soft text-accent hover:bg-accent-soft/80"
                            )}
                            onClick={() => {
                              if (webcamActive) {
                                setWebcamActive(false);
                              } else {
                                setWebcamError(null);
                                if (
                                  webcamConsentGranted
                                  || hasStudioVrmWebcamSessionConsent()
                                ) {
                                  setWebcamActive(true);
                                } else {
                                  setShowConsent(true);
                                }
                              }
                            }}
                          >
                            {webcamText(webcamActive ? "stop" : "start")}
                          </button>

                          {webcamActive && (
                            <StudioVrmWebcamFreezeButton {...detected}
                              className={cx(CONTROL_BUTTON, "flex-1 border-accent/50 bg-accent text-on-accent hover:bg-accent/90")}
                              onClick={handleCapturePose} />
                          )}
                        </div>

                        {webcamActive && (
                          <div className="mt-2.5 space-y-2 border-t border-line/60 pt-2.5">
                            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs text-fg-2 pointer-coarse:min-h-11">
                              <span>{webcamText("mirrorMode")}</span>
                              <input
                                type="checkbox"
                                className="size-4 accent-accent"
                                checked={trackingOptions.mirrorMode}
                                onChange={(e) =>
                                  setTrackingOptions((prev: TrackingOptions) => ({ ...prev, mirrorMode: e.target.checked }))
                                }
                              />
                            </label>
                            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs text-fg-2 pointer-coarse:min-h-11">
                              <span>{webcamText("gazeLock")}</span>
                              <input
                                type="checkbox"
                                className="size-4 accent-accent"
                                checked={trackingOptions.gazeLock}
                                onChange={(e) =>
                                  setTrackingOptions((prev: TrackingOptions) => ({ ...prev, gazeLock: e.target.checked }))
                                }
                              />
                            </label>
                            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs text-fg-2 pointer-coarse:min-h-11">
                              <span>{webcamText("fingerTracking")}</span>
                              <input
                                type="checkbox"
                                className="size-4 accent-accent"
                                checked={trackingOptions.fingerTracking}
                                onChange={(e) =>
                                  setTrackingOptions((prev: TrackingOptions) => ({ ...prev, fingerTracking: e.target.checked }))
                                }
                              />
                            </label>
                            <div className="block text-xs text-fg-2">
                              <label htmlFor="tracking-sensitivity" className="mb-1 flex justify-between">
                                <span>{webcamText("sensitivity")}</span>
                                <span className="tabular-nums">{trackingOptions.sensitivity.toFixed(1)}x</span>
                              </label>
                              <input
                                id="tracking-sensitivity"
                                type="range"
                                min="0.5"
                                max="2"
                                step="0.1"
                                className={SLIDER_CLASS}
                                value={trackingOptions.sensitivity}
                                onChange={(e) =>
                                  setTrackingOptions((prev: TrackingOptions) => ({ ...prev, sensitivity: Number(e.target.value) }))
                                }
                              />
                            </div>
                            <div className="mt-2 block text-xs text-fg-2">
                              <label htmlFor="tracking-smoothing" className="mb-1 flex justify-between">
                                <span>{webcamText("smoothing")}</span>
                                <span className="tabular-nums">{Math.round((1 - trackingOptions.smoothing) * 100)}%</span>
                              </label>
                              <input
                                id="tracking-smoothing"
                                type="range"
                                min="0.05"
                                max="1.0"
                                step="0.05"
                                className={SLIDER_CLASS}
                                value={trackingOptions.smoothing}
                                onChange={(e) =>
                                  setTrackingOptions((prev: TrackingOptions) => ({ ...prev, smoothing: Number(e.target.value) }))
                                }
                              />
                            </div>
                            <div className="space-y-1.5 border-t border-line/60 pt-2.5 text-xs text-fg-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  {webcamText("calibration")}
                                  {calibrated && !calibrating ? frozenStatus4Text("studio.frozenStatus4.vrmD.calibApplied", " · 적용됨") : ""}
                                  {calibrationPersistenceStatus === "sqlite" && calibrated
                                    ? frozenStatus4Text("studio.frozenStatus4.vrmD.calibSavedSqlite", " · 이 기기에 저장됨")
                                    : ""}
                                  {calibrationPersistenceStatus === "saving" ? frozenStatus4Text("studio.frozenStatus4.vrmD.calibSaving", " · 저장 중") : ""}
                                  {calibrationPersistenceStatus === "memory" ? frozenStatus4Text("studio.frozenStatus4.vrmD.calibMemoryOnly", " · 현재 탭만") : ""}
                                </span>
                                {calibrated && !calibrating && (
                                  <button
                                    type="button"
                                    className={cx("inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-xs font-semibold text-fg-3 hover:bg-raised hover:text-fg pointer-coarse:min-h-11", FOCUS_RING)}
                                    onClick={handleClearCalibration}
                                  >
                                    {webcamText("calibrationReset")}
                                  </button>
                                )}
                              </div>
                              {calibrating ? (
                                <p className="rounded bg-accent-soft/40 px-2 py-1.5 font-semibold tabular-nums text-accent" role="status">
                                  {calibrationCountdown > 0
                                    ? frozenStatus4Text("studio.frozenStatus4.vrmD.calibHoldStill", { count: calibrationCountdown }, "정면을 보고 무표정을 유지하세요… {count}")
                                    : frozenStatus4Text("studio.frozenStatus4.vrmD.calibMeasuring", { percent: Math.round(calibrationProgress * 100) }, "측정 중… {percent}%")}
                                </p>
                              ) : (
                                <button
                                  type="button"
                                  className={cx(CONTROL_BUTTON, "w-full border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                                  onClick={handleStartCalibration}
                                  disabled={!faceDetected}
                                >
                                  {webcamText(calibrated ? "recalibrate" : "calibrate")}
                                </button>
                              )}
                              <p className="text-xs leading-relaxed text-fg-3">
                                {webcamText("calibrationGuide")}
                              </p>
                              {calibrationPersistenceMessage && (
                                <div
                                  className="rounded border border-warn/25 bg-warn/10 px-2 py-1.5 text-xs leading-relaxed text-warn dark:text-warn"
                                  role="status"
                                >
                                  <StudioDeviceStorageMessage message={calibrationPersistenceMessage} />
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
                </div>
              </details>

              <details hidden={hideOnTab("props")} className="group mt-3 rounded-xl border border-line bg-card/35 [word-break:keep-all]">
                <summary className={cx("flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden", FOCUS_RING)}>
                  <Compass size={15} className="text-accent" aria-hidden />
                  {text("title")}
                  {activeProps.length > 0 && <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-xs tabular-nums text-accent">{activeProps.length}</span>}
                  <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                </summary>
                <div className="border-t border-line/40 px-3 pb-3 pt-2.5">
                  <p className="mb-3 text-xs leading-relaxed text-fg-3">
                    {text("guide")}
                  </p>
                {(["animal", "item", "effect"] as const).map((cat) => {
                  const items = SCENE_PROPS.filter((p) => SCENE_PROP_RENDERABLE_IDS.has(p.id) && p.category === cat && !(cat === "item" && propDefById(p.id)));
                  if (items.length === 0) return null;
                  return (
                    <div key={cat} className="mb-3">
                      <p className="mb-1.5 text-xs font-bold text-fg-2">{categoryName(cat)}</p>
                      <div className="grid grid-cols-4 gap-1.5">
                        {items.map((prop) => {
                          const isActive = activeProps.includes(prop.id);
                          const isSelected = selectedPropId === prop.id;
                          const name = propName(prop.id);
                          return (
                            <button
                              key={prop.id}
                              type="button"
                              aria-pressed={isActive}
                              aria-label={text(isActive ? "edit" : "add", { name })}
                              className={cx(
                                "relative flex min-h-11 flex-col items-center gap-0.5 rounded-lg border px-1 py-1.5 text-center transition-colors",
                                FOCUS_RING,
                                isActive
                                  ? isSelected
                                    ? "border-accent bg-accent text-on-accent ring-2 ring-accent/40"
                                    : "border-accent/60 bg-accent-soft text-accent ring-1 ring-accent/30"
                                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                              )}
                              onClick={() => {
                                setActiveProps((prev: string[]) => prev.includes(prop.id) ? prev : [...prev, prop.id]);
                                setSelectedPropId(prop.id);
                              }}
                            >
                              <StudioVrmScenePropVisual prop={prop} label={text("preview", { name })} className="size-9" />
                              <span className="text-xs font-semibold leading-tight">{name}</span>
                              {isActive && (
                                <span
                                  className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-accent"
                                  aria-hidden
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {activeProps.length > 0 && (
                  <button
                    type="button"
                    className={cx("mt-1 inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised pointer-coarse:min-h-11", FOCUS_RING)}
                    onClick={() => {
                      setActiveProps([]);
                      setSelectedPropId(null);
                    }}
                  >
                    {text("removeAll")}
                  </button>
                )}

                {selectedPropId && activeProps.includes(selectedPropId) && (() => {
                  const prop = SCENE_PROPS.find((p) => p.id === selectedPropId);
                  if (!prop) return null;
                  const name = propName(prop.id);
                  const config = propAttachments[selectedPropId] || {
                    bone: "none",
                    offsetX: 0,
                    offsetY: 0,
                    offsetZ: 0,
                    rotX: 0,
                    rotY: 0,
                    rotZ: 0,
                    scale: 1,
                  };

                  const handleConfigChange = (patch: Partial<PropAttachmentConfig>) => {
                    setPropAttachments((prev: Record<string, PropAttachmentConfig>) => ({
                      ...prev,
                      [selectedPropId]: { ...config, ...patch },
                    }));
                  };

                  return (
                    <div className="mt-3 space-y-3 border-t border-accent/40 pt-3 animate-fade-in motion-reduce:animate-none">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 text-xs font-bold text-accent">
                          <StudioVrmScenePropVisual prop={prop} label={text("preview", { name })} className="size-7" />
                          <span>{text("editorTitle", { name })}</span>
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className={cx("min-h-11 rounded-lg px-2.5 text-xs font-semibold text-bad hover:bg-bad/10 pointer-coarse:min-h-11", FOCUS_RING)}
                            onClick={() => {
                              setActiveProps((prev: string[]) => prev.filter((id: string) => id !== selectedPropId));
                              setSelectedPropId(null);
                            }}
                          >
                            {text("remove")}
                          </button>
                          <button
                            type="button"
                            className={cx("min-h-11 rounded-lg px-2.5 text-xs font-semibold text-fg-3 hover:bg-raised pointer-coarse:min-h-11", FOCUS_RING)}
                            onClick={() => setSelectedPropId(null)}
                          >
                            {text("close")}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor={`prop-attach-bone-${selectedPropId}`} className="mb-1 block text-xs font-semibold text-fg-2">{text("bone")}</label>
                        <select
                          id={`prop-attach-bone-${selectedPropId}`}
                          className={cx("min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg pointer-coarse:min-h-11", FOCUS_RING)}
                          value={config.bone}
                          onChange={(e) => {
                            const nextBone = e.target.value as VRMHumanBoneName | "none";
                            const defaultVals = nextBone !== "none" ? DEFAULT_BONE_OFFSETS[selectedPropId]?.[nextBone] || {} : {};
                            handleConfigChange({
                              bone: nextBone,
                              offsetX: defaultVals.offsetX ?? 0,
                              offsetY: defaultVals.offsetY ?? 0,
                              offsetZ: defaultVals.offsetZ ?? 0,
                              rotX: defaultVals.rotX ?? 0,
                              rotY: defaultVals.rotY ?? 0,
                              rotZ: defaultVals.rotZ ?? 0,
                              scale: defaultVals.scale ?? 1.0,
                            });
                          }}
                        >
                          <option value="none">{text("boneNone")}</option>
                          <option value="head">{text("boneHead")}</option>
                          <option value="chest">{text("boneChest")}</option>
                          <option value="rightHand">{text("boneRightHand")}</option>
                          <option value="leftHand">{text("boneLeftHand")}</option>
                          <option value="hips">{text("boneHips")}</option>
                        </select>
                      </div>

                      <div className="space-y-2.5">
                        <div className="border-t border-line/40 pt-2.5">
                          <p className="mb-1.5 text-xs font-semibold text-fg-3">{text("position")}</p>
                          <div className="grid grid-cols-3 gap-2">
                            <label className="block text-xs tabular-nums text-fg-3">
                              X: {(config.offsetX || 0).toFixed(2)}
                              <input type="range" min="-0.5" max="0.5" step="0.01" className={SLIDER_CLASS} value={config.offsetX} onChange={(e) => handleConfigChange({ offsetX: Number(e.target.value) })} />
                            </label>
                            <label className="block text-xs tabular-nums text-fg-3">
                              Y: {(config.offsetY || 0).toFixed(2)}
                              <input type="range" min="-0.5" max="0.5" step="0.01" className={SLIDER_CLASS} value={config.offsetY} onChange={(e) => handleConfigChange({ offsetY: Number(e.target.value) })} />
                            </label>
                            <label className="block text-xs tabular-nums text-fg-3">
                              Z: {(config.offsetZ || 0).toFixed(2)}
                              <input type="range" min="-0.5" max="0.5" step="0.01" className={SLIDER_CLASS} value={config.offsetZ} onChange={(e) => handleConfigChange({ offsetZ: Number(e.target.value) })} />
                            </label>
                          </div>
                        </div>

                        <div className="border-t border-line/40 pt-2.5">
                          <p className="mb-1.5 text-xs font-semibold text-fg-3">{text("rotation")}</p>
                          <div className="grid grid-cols-3 gap-2">
                            <label className="block text-xs tabular-nums text-fg-3">
                              {text("rotateX", { degrees: Math.round(config.rotX) })}
                              <input type="range" min="-180" max="180" className={SLIDER_CLASS} value={config.rotX} onChange={(e) => handleConfigChange({ rotX: Number(e.target.value) })} />
                            </label>
                            <label className="block text-xs tabular-nums text-fg-3">
                              {text("rotateY", { degrees: Math.round(config.rotY) })}
                              <input type="range" min="-180" max="180" className={SLIDER_CLASS} value={config.rotY} onChange={(e) => handleConfigChange({ rotY: Number(e.target.value) })} />
                            </label>
                            <label className="block text-xs tabular-nums text-fg-3">
                              {text("rotateZ", { degrees: Math.round(config.rotZ) })}
                              <input type="range" min="-180" max="180" className={SLIDER_CLASS} value={config.rotZ} onChange={(e) => handleConfigChange({ rotZ: Number(e.target.value) })} />
                            </label>
                          </div>
                        </div>

                        <div className="border-t border-line/40 pt-2.5">
                          <label className="block">
                            <span className="flex items-center justify-between text-xs text-fg-3">
                              <span>{text("scale")}</span>
                              <span className="tabular-nums">{config.scale.toFixed(1)}x</span>
                            </span>
                            <input type="range" min="0.2" max="2.5" step="0.1" aria-label={text("scale")} className={cx("mt-1", SLIDER_CLASS)} value={config.scale} onChange={(e) => handleConfigChange({ scale: Number(e.target.value) })} />
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })()}
                </div>
              </details>
              </>
  );
}
