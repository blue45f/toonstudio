/**
 * 회차 세로 스크롤 이미지 일괄 컷 분해 · 반복 로케이션 군집화 · 원클릭 일괄 저장 탭.
 *
 * `StudioReverseAssetKitPanel.tsx` 의 4번째 탭으로 마운트된다.
 */

import { Camera, CheckSquare, FolderPlus, Layers, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactElement } from "react";

import type { SerialReverseAssetWriteDatabase } from "../assets/serial-reverse-asset-store";
import type { PanelDetectSensitivity } from "../panel-detect/panel-detect-types";
import { PANEL_IMPORT_RIGHTS_STATEMENT_KO } from "../panel-detect/panel-import-rights";
import type { RecurringLocationStore } from "./recurring-location-bank-store";
import {
  DEFAULT_CUT_CLUSTER_HAMMING_THRESHOLD,
  batchSaveEpisodeReverseAssets,
  decomposeEpisodeToCuts,
  type BatchSaveEpisodeResult,
  type DecomposeEpisodeResult,
  type EpisodeBatchFactoryDeps,
} from "./reverse-episode-batch-factory";
import {
  describePerspectiveEstimateKo,
  stageBg3dCameraHandoff,
  type BackgroundPerspectiveEstimate,
} from "./reverse-perspective-estimator";

const STAGE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  validating: "권리 확인과 파일 형식을 점검하고 있어요…",
  loading: "회차 이미지를 기기 안에서 디코딩하고 있어요…",
  detecting: "세로 스크롤 컷 경계를 자동으로 찾고 있어요…",
  cropping: "컷별 PNG · 대표 팔레트 · dHash · 투시를 계산하고 있어요…",
  clustering: "비슷한 배경 컷을 반복 장소 후보로 묶고 있어요…",
  done: "회차 일괄 분해를 마쳤어요.",
});

export interface StudioReverseBatchFactoryTabProps {
  readonly serialStore?: SerialReverseAssetWriteDatabase;
  readonly locationStore?: RecurringLocationStore;
  readonly batchDeps?: EpisodeBatchFactoryDeps;
  readonly onBatchSaved?: (result: BatchSaveEpisodeResult) => void;
  readonly onOpenBg3dHref?: (href: string) => void;
  readonly onStatusMessage?: (message: string | null) => void;
  readonly onErrorMessage?: (message: string | null) => void;
}

export function StudioReverseBatchFactoryTab({
  serialStore,
  locationStore,
  batchDeps,
  onBatchSaved,
  onOpenBg3dHref,
  onStatusMessage,
  onErrorMessage,
}: StudioReverseBatchFactoryTabProps): ReactElement {
  const rightsCheckboxId = useId();
  const [episodeNumber, setEpisodeNumber] = useState(1);
  const [sensitivity, setSensitivity] = useState<PanelDetectSensitivity>("normal");
  const [file, setFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [result, setResult] = useState<DecomposeEpisodeResult | null>(null);
  const [selectedCutIds, setSelectedCutIds] = useState<ReadonlySet<string>>(new Set());
  const [selectedClusterIds, setSelectedClusterIds] = useState<ReadonlySet<string>>(new Set());
  const [clusterNames, setClusterNames] = useState<Readonly<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const activeDecompositionRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    activeDecompositionRef.current?.abort();
    activeDecompositionRef.current = null;
  }, []);

  function handleFileSelect(event: ChangeEvent<HTMLInputElement>): void {
    if (saving) return;
    const picked = event.target.files?.[0] ?? null;
    activeDecompositionRef.current?.abort();
    activeDecompositionRef.current = null;
    setFile(picked);
    setRightsConfirmed(false);
    setBusy(false);
    setStage(null);
    setResult(null);
    setSelectedCutIds(new Set());
    setSelectedClusterIds(new Set());
    setClusterNames({});
    onErrorMessage?.(null);
    if (picked) {
      onStatusMessage?.(`"${picked.name}" 회차 파일을 골랐어요. 권리 확인 후 일괄 분해를 눌러 주세요.`);
    }
  }

  async function handleDecompose(): Promise<void> {
    if (!file || busy || saving || activeDecompositionRef.current) return;
    onErrorMessage?.(null);
    if (!rightsConfirmed) {
      onErrorMessage?.("직접 권리를 보유하거나 이용 허락을 받은 회차 원고인지 먼저 체크해 주세요.");
      return;
    }
    const controller = new AbortController();
    activeDecompositionRef.current = controller;
    const isCurrent = () => activeDecompositionRef.current === controller;
    setBusy(true);
    setStage("validating");
    try {
      const decomposed = await decomposeEpisodeToCuts(
        {
          file,
          confirmedRights: rightsConfirmed,
          episodeNumber,
          sensitivity,
          maxHammingDistance: DEFAULT_CUT_CLUSTER_HAMMING_THRESHOLD,
          signal: controller.signal,
          onProgress: (nextStage) => { if (isCurrent()) setStage(nextStage); },
        },
        batchDeps,
      );
      if (!isCurrent()) return;
      setResult(decomposed);
      setSelectedCutIds(new Set(decomposed.cuts.map((c) => c.cutId)));
      setSelectedClusterIds(new Set(
        decomposed.clusters
          .filter((c) => c.isRecurring)
          .map((c) => c.clusterId),
      ));
      const initialNames: Record<string, string> = {};
      for (const cluster of decomposed.clusters) {
        initialNames[cluster.clusterId] = cluster.suggestedNameKo;
      }
      setClusterNames(initialNames);
      const recurringCount = decomposed.clusters.filter((c) => c.isRecurring).length;
      onStatusMessage?.(
        `${decomposed.episodeLabel}에서 컷 ${decomposed.cuts.length}개를 분리하고 반복 장소 후보 ${recurringCount}곳을 묶었어요.`,
      );
    } catch (cause) {
      if (isCurrent()) {
        onErrorMessage?.(cause instanceof Error ? cause.message : "회차 이미지를 분해하지 못했어요.");
        setStage(null);
      }
    } finally {
      if (isCurrent()) {
        activeDecompositionRef.current = null;
        setBusy(false);
      }
    }
  }

  async function handleBatchSave(): Promise<void> {
    if (!result || saving) return;
    onErrorMessage?.(null);
    const chosenCuts = result.cuts.filter((c) => selectedCutIds.has(c.cutId));
    const chosenClusters = result.clusters.filter((c) => selectedClusterIds.has(c.clusterId));
    if (chosenCuts.length === 0 && chosenClusters.length === 0) {
      onErrorMessage?.("저장할 컷이나 반복 장소 후보를 하나 이상 선택해 주세요.");
      return;
    }
    setSaving(true);
    try {
      const saved = await batchSaveEpisodeReverseAssets(
        {
          episodeNumber: result.episodeNumber,
          episodeLabel: result.episodeLabel,
          sourceRights: result.sourceRights,
          selectedCuts: chosenCuts.map((cut) => ({ cut, role: "serial-bg" })),
          selectedClusters: chosenClusters.map((cluster) => ({
            cluster,
            nameKo: clusterNames[cluster.clusterId]?.trim() || cluster.suggestedNameKo,
          })),
        },
        { serialStore, locationStore },
      );
      onBatchSaved?.(saved);
      onStatusMessage?.(
        `컷 자산 ${saved.savedAssets.length}건과 반복 로케이션 ${saved.savedLocations.length}곳을 한 번에 저장했어요.`,
      );
    } catch (cause) {
      onErrorMessage?.(cause instanceof Error ? cause.message : "일괄 저장에 실패했어요.");
    } finally {
      setSaving(false);
    }
  }

  function handleSendCameraToBg3d(labelKo: string, estimate: BackgroundPerspectiveEstimate): void {
    if (typeof window === "undefined") return;
    onErrorMessage?.(null);
    try {
      const staged = stageBg3dCameraHandoff(window.sessionStorage, { labelKo, estimate });
      onStatusMessage?.(`"${labelKo}" 추정 카메라를 3D 배경으로 보냈어요.`);
      if (onOpenBg3dHref) onOpenBg3dHref(staged.href);
      else window.location.assign(staged.href);
    } catch (cause) {
      onErrorMessage?.(cause instanceof Error ? cause.message : "3D 배경 카메라를 전달하지 못했어요.");
    }
  }

  function toggleCut(cutId: string): void {
    setSelectedCutIds((prev) => {
      const next = new Set(prev);
      if (next.has(cutId)) next.delete(cutId);
      else next.add(cutId);
      return next;
    });
  }

  function toggleCluster(clusterId: string): void {
    setSelectedClusterIds((prev) => {
      const next = new Set(prev);
      if (next.has(clusterId)) next.delete(clusterId);
      else next.add(clusterId);
      return next;
    });
  }

  return (
    <div role="tabpanel" aria-label="회차 일괄 분해" data-testid="reverse-batch-factory-tab" className="space-y-3 [word-break:keep-all]">
      <p className="rounded-lg border border-line bg-card px-2.5 py-2 text-xs leading-relaxed text-fg-2">
        세로 스크롤 회차 원고 1장을 올리면 컷을 자동으로 나누고, 64비트 지각 해시(dHash)로 비슷한 배경을 묶어 로케이션·배경 역자산으로 한 번에 저장해요(100% 온디바이스 · ₩0).
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="font-semibold text-fg-2">회차 번호</span>
          <input
            type="number"
            min={1}
            max={10000}
            value={episodeNumber}
            onChange={(e) => setEpisodeNumber(Math.max(1, Math.min(10000, Number.parseInt(e.target.value, 10) || 1)))}
            className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg focus:border-accent focus:outline-none"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-semibold text-fg-2">여백 감지 민감도</span>
          <select
            value={sensitivity}
            onChange={(e) => setSensitivity(e.target.value as PanelDetectSensitivity)}
            className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none"
          >
            <option value="normal">표준 (웹툰 기본)</option>
            <option value="fine">세밀 (얇은 여백 포함)</option>
            <option value="coarse">넓은 여백 위주</option>
          </select>
        </label>
      </div>
      <label className="block space-y-1">
        <span className="font-semibold text-fg-2">세로 스크롤 회차 이미지 (PNG/JPEG/WebP)</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          data-testid="reverse-batch-file-input"
          disabled={saving}
          onChange={handleFileSelect}
          className="min-h-11 w-full rounded-lg border border-line bg-card px-2 py-2 text-xs text-fg-2"
        />
      </label>
      <label
        htmlFor={rightsCheckboxId}
        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-medium text-fg"
      >
        <input
          id={rightsCheckboxId}
          type="checkbox"
          data-testid="reverse-batch-rights-checkbox"
          checked={rightsConfirmed}
          onChange={(e) => setRightsConfirmed(e.target.checked)}
          className="h-4 w-4 shrink-0 accent-accent"
        />
        <span>{PANEL_IMPORT_RIGHTS_STATEMENT_KO}</span>
      </label>
      <button
        type="button"
        data-testid="reverse-batch-decompose-button"
        disabled={!file || busy}
        onClick={() => void handleDecompose()}
        className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Layers size={14} aria-hidden />}
        {busy ? (STAGE_LABELS[stage ?? "detecting"] ?? "회차 분해 중…") : "회차 컷 자동 분해"}
      </button>

      {result ? (
        <div className="space-y-3 border-t border-line pt-3">
          <div className="space-y-1.5">
            <h4 className="font-bold text-fg">
              반복 로케이션 후보 ({result.clusters.length}개 묶음 · 유사 기준 해밍 ≤ {DEFAULT_CUT_CLUSTER_HAMMING_THRESHOLD})
            </h4>
            <ul className="divide-y divide-line rounded-lg border border-line bg-card px-2.5" aria-label="반복 로케이션 후보 목록">
              {result.clusters.map((cluster) => {
                const checked = selectedClusterIds.has(cluster.clusterId);
                const editableName = clusterNames[cluster.clusterId] ?? cluster.suggestedNameKo;
                return (
                  <li key={cluster.clusterId} className="space-y-1.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`${editableName} 로케이션 선택`}
                        onChange={() => toggleCluster(cluster.clusterId)}
                        className="h-4 w-4 shrink-0 accent-accent"
                      />
                      <input
                        type="text"
                        value={editableName}
                        aria-label={`${cluster.clusterId} 장소 이름`}
                        onChange={(e) => setClusterNames((prev) => ({ ...prev, [cluster.clusterId]: e.target.value }))}
                        className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-panel px-2 text-xs text-fg focus:border-accent focus:outline-none"
                      />
                      <span className="shrink-0 rounded border border-line bg-panel px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-fg-2">
                        {cluster.cutIds.length}컷 {cluster.isRecurring ? "반복" : "단일"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-3">
                      <span>{describePerspectiveEstimateKo(cluster.cameraEstimate)}</span>
                      <button
                        type="button"
                        data-testid={`reverse-batch-bg3d-${cluster.clusterId}`}
                        onClick={() => handleSendCameraToBg3d(editableName, cluster.cameraEstimate)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised"
                      >
                        <Camera size={13} aria-hidden />3D 배경 카메라 맞추기
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-1.5">
            <h4 className="font-bold text-fg">분리된 컷 ({result.cuts.length}컷)</h4>
            <ul className="grid grid-cols-2 gap-2" aria-label="분리된 컷 목록">
              {result.cuts.map((cut) => {
                const checked = selectedCutIds.has(cut.cutId);
                return (
                  <li key={cut.cutId} className="rounded-lg border border-line bg-card p-2">
                    <label className="flex cursor-pointer items-center gap-1.5 pb-1.5 font-semibold text-fg">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCut(cut.cutId)}
                        className="h-4 w-4 shrink-0 accent-accent"
                      />
                      <span className="tabular-nums">#{cut.order}컷</span>
                      <span className="ml-auto text-[11px] font-normal tabular-nums text-fg-3">
                        {cut.width}×{cut.height}
                      </span>
                    </label>
                    <img
                      src={cut.dataUrl}
                      alt={`${result.episodeLabel} ${cut.order}컷 미리보기`}
                      className="h-20 w-full rounded border border-line bg-canvas object-contain"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {cut.paletteHex.slice(0, 4).map((hex) => (
                        <span
                          key={hex}
                          className="inline-block size-3 rounded-full border border-line"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                      <span className="ml-auto font-mono text-[10px] text-fg-3">{cut.dHash.slice(0, 8)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <button
            type="button"
            data-testid="reverse-batch-save-button"
            disabled={saving || (selectedCutIds.size === 0 && selectedClusterIds.size === 0)}
            onClick={() => void handleBatchSave()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FolderPlus size={14} aria-hidden />}
            <CheckSquare size={14} aria-hidden />
            선택 컷 {selectedCutIds.size}건 · 장소 {selectedClusterIds.size}곳 일괄 저장
          </button>
        </div>
      ) : null}
    </div>
  );
}
