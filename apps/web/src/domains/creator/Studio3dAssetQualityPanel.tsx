import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { getStudioBg3dWebglRecoverySnapshot, STUDIO_BG3D_WEBGL_RECOVERY_EVENT } from "./bg3d/studio-bg3d-webgl-context-recovery";
import type { StudioBg3dWebglRecoveryPhase } from "./bg3d/studio-bg3d-webgl-context-recovery";

import {
  enableStudio3dHighAssetQuality,
  getStudio3dAssetQualityServerSnapshot,
  getStudio3dAssetQualitySnapshot,
  initializeStudio3dAssetQualitySession,
  resetStudio3dAssetQualityMode,
  subscribeStudio3dAssetQuality,
} from "./scene-3d/studio-3d-asset-quality-session";

interface Studio3dAssetQualityPanelProps {
  readonly active: boolean;
  readonly disabled: boolean;
  readonly emptyScene: boolean;
  readonly deviceLostMessage?: string | null;
  /** 실제 BG3D renderer의 canvas만 복구 이벤트의 소유자로 인정한다. */
  readonly ownerCanvas?: HTMLCanvasElement | null;
  readonly onBeforeEnable: () => Promise<boolean>;
}

const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

export function Studio3dAssetQualityPanel({
  active, disabled, emptyScene, deviceLostMessage, ownerCanvas, onBeforeEnable,
}: Studio3dAssetQualityPanelProps) {
  const copy = useBilingual("scene3d-asset-quality-preservation");
  const headingId = useId();
  const { mode, notice } = useSyncExternalStore(
    subscribeStudio3dAssetQuality,
    getStudio3dAssetQualitySnapshot,
    getStudio3dAssetQualityServerSnapshot,
  );
  const [confirming, setConfirming] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoveryPhase, setRecoveryPhase] = useState<StudioBg3dWebglRecoveryPhase | null>(null);
  const generation = useRef(0);
  const recoveryUnavailable = recoveryPhase === "lost" || recoveryPhase === "degraded" || recoveryPhase === "failed";
  const gpuUnavailable = Boolean(deviceLostMessage) || recoveryUnavailable;

  const cancelPending = useCallback(() => {
    generation.current += 1;
    setSaving(false);
    setConfirming(false);
    setAcknowledged(false);
  }, []);

  // commit 직후 늦은 Promise가 완료되어도 닫힌 패널·이전 renderer의 설정을 확정하지 않는다.
  useLayoutEffect(() => {
    cancelPending();
    setRecoveryPhase(null);
    setError(null);
    // 초기 page의 legacy auto만 초기화하며, 같은 page의 remount는 선택한 high를 보존한다.
    if (active) initializeStudio3dAssetQualitySession();
    return () => { generation.current += 1; };
  }, [active, ownerCanvas, cancelPending]);

  useLayoutEffect(() => {
    if (!active || !ownerCanvas) return;
    const canvas = ownerCanvas;
    function applyPhase(phase: StudioBg3dWebglRecoveryPhase): void {
      setRecoveryPhase(phase);
      if (phase === "lost" || phase === "failed" || phase === "degraded") {
        cancelPending();
        setError(null);
      }
    }
    function onRecovery(event: Event): void {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (typeof detail !== "object" || detail === null || !("owner" in detail)
        || detail.owner !== canvas || !("snapshot" in detail)) return;
      // 과거 controller의 알림·dispose가 새 owner의 현재 상태를 덮지 못하게 권위에서 다시 읽는다.
      const current = getStudioBg3dWebglRecoverySnapshot(canvas);
      if (current) applyPhase(current.phase);
      else if (detail.snapshot === null) applyPhase("lost");
    }
    window.addEventListener(STUDIO_BG3D_WEBGL_RECOVERY_EVENT, onRecovery);
    const current = getStudioBg3dWebglRecoverySnapshot(canvas);
    if (current) applyPhase(current.phase);
    return () => window.removeEventListener(STUDIO_BG3D_WEBGL_RECOVERY_EVENT, onRecovery);
  }, [active, ownerCanvas, cancelPending]);

  useLayoutEffect(() => {
    if (!active || !deviceLostMessage) return;
    cancelPending();
    setError(null);
  }, [active, deviceLostMessage, cancelPending]);

  async function enableAfterCheckpoint(): Promise<void> {
    if (!active || disabled || saving || !acknowledged || gpuUnavailable) return;
    const token = ++generation.current;
    const selection = getStudio3dAssetQualitySnapshot();
    setSaving(true);
    setError(null);
    try {
      const saved = emptyScene || await onBeforeEnable();
      if (generation.current !== token || getStudio3dAssetQualitySnapshot() !== selection) return;
      if (!saved) {
        setError(panelStatusText("studio.panelStatus.assetQuality3d.checkpointIncomplete", "장면 사본 저장을 완료하지 못해 자동 모드를 유지했어요. 저장 공간과 장면 상태를 확인해 주세요."));
        return;
      }
      enableStudio3dHighAssetQuality();
      setConfirming(false);
      setAcknowledged(false);
    } catch {
      if (generation.current === token) {
        setError(panelStatusText("studio.panelStatus.assetQuality3d.checkpointSaveFailed", "장면 사본을 저장하지 못했어요. 고품질 설정은 적용하지 않았어요."));
      }
    } finally {
      if (generation.current === token) setSaving(false);
    }
  }

  return (
    <section aria-labelledby={headingId} className="mb-4 space-y-2 rounded-xl border border-line bg-raised/60 p-3" data-studio-3d-asset-quality={mode}>
      <h3 id={headingId} className="text-sm font-bold text-fg">3D 모델 메모리 모드</h3>
      <p className="text-xs leading-relaxed text-fg-3">
        기본은 자동 모드예요. 고품질을 켜면 모바일에서 모델마다 허용하는 텍스처 예상 용량이 128MiB에서 최대 256MiB로 늘어나요.
        더 엄격한 문서 한도와 파일, 메시, 형식 검사는 그대로 두고, 화면 해상도나 그림자, 기기의 실제 메모리 한도도 바꾸지 않아요.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="3D 모델 메모리 모드 선택">
        <button type="button" className={BUTTON} aria-pressed={mode === "auto"} disabled={saving} onClick={() => {
          resetStudio3dAssetQualityMode(panelStatusText("studio.panelStatus.assetQuality3d.backToAuto", "자동 모드로 돌아왔어요. 다음 모델 불러오기부터 안전 한도를 적용해요."));
          setConfirming(false); setAcknowledged(false); setError(null);
        }}>자동 · 기본</button>
        <button type="button" className={BUTTON} aria-pressed={mode === "high"} disabled={!active || disabled || saving || gpuUnavailable || mode === "high"} onClick={() => {
          setConfirming(true); setAcknowledged(false); setError(null);
        }}>고품질 · 현재 실행만</button>
      </div>
      {confirming && mode === "auto" && <div className="space-y-2 rounded-lg border border-line bg-card p-3">
        <p className="text-xs leading-relaxed text-fg-2">
          고품질 원본을 쓰면 느려지거나 기기가 뜨거워지고, 페이지가 다시 로드될 수 있어요.
          {emptyScene ? panelStatusText("studio.panelStatus.assetQuality3d.emptySceneSkip", " 현재 배경 장면이 비어 있어 사본 저장은 생략해요.") : " 바꾸기 전에 지금 배경 장면을 이 기기의 템플릿 라이브러리에 사본으로 저장해요."}
          이 사본이 작품 전체의 백업을 대신하지는 않아요.
        </p>
        <label className="flex min-h-11 items-start gap-2 text-xs leading-relaxed text-fg-2">
          <input type="checkbox" className="mt-1" checked={acknowledged} disabled={saving} onChange={event => setAcknowledged(event.target.checked)} />
          <span>기기 메모리가 부족하면 페이지가 닫힐 수 있고, 새로고침하면 자동 모드로 시작한다는 점을 확인했어요.</span>
        </label>
        <button type="button" className={`${BUTTON} w-full`} disabled={!acknowledged || disabled || saving || !active || gpuUnavailable} onClick={() => { void enableAfterCheckpoint(); }}>
          {saving ? panelStatusText("studio.panelStatus.assetQuality3d.savingCheckpoint", "장면 사본 저장 중") : emptyScene ? "확인 후 고품질 사용" : "장면 사본 저장 후 고품질 사용"}
        </button>
      </div>}
      {error && <p role="alert" className="text-xs leading-relaxed text-fg-2">{error}</p>}
      {active && gpuUnavailable && <p role="alert" className="text-xs leading-relaxed text-fg-2">
        {deviceLostMessage ?? copy("GPU 연결이 끊겨 화면이 복구되기를 기다리고 있어요.", "The GPU connection was lost. Waiting for viewport recovery.")}
        {" "}{copy("고른 메모리 모드는 그대로 두고, 화면이 복구되기 전에는 고품질을 새로 켜지 않아요.", "The selected memory mode is preserved. High-quality admission cannot be newly enabled before viewport recovery.")}
      </p>}
      {notice && <p role="status" className="text-xs leading-relaxed text-fg-2">{notice}</p>}
      <p className="text-xs leading-relaxed text-fg-3">
        새로 불러오는 배경 3D 모델부터 적용돼요. 이미 놓은 원본을 자동으로 지우거나 바꾸지 않고, 자동 모드로 돌아가도 지금 쓰는 메모리가 바로 줄지는 않아요.
        CC0 라이브러리에서 원본 또는 텍스처 메모리 절약본을 선택해 가져오세요.
      </p>
    </section>
  );
}
