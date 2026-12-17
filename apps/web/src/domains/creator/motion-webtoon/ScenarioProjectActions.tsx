import type { ScenarioNodeGraphDocument } from "@toonstudio/contracts/scenario-node-pipeline";
import { Copy, Download, FileUp, FolderOpen, Layers, Lightbulb, RotateCcw, Save, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioDetailSection } from "../components/StudioDetailSection";
import {
  clearPendingScenarioGraphSeed,
  consumePendingScenarioGraphSeed,
  peekPendingScenarioGraphSeed,
  subscribePendingScenarioGraphSeed,
  type PendingScenarioGraphSeedPayload,
} from "../editorial-remix/storyboard/scenario-node-bridge";
import {
  clearPendingSeasonScenarioBundle,
  peekPendingSeasonScenarioBundle,
  subscribePendingSeasonScenarioBundle,
  type SeasonScenarioBundlePack,
} from "../editorial-remix/pacing/season-arc-scenario-bridge";

import type { CutProvenanceSummary } from "./motion-webtoon-model";
import type { useScenarioProject } from "./use-scenario-project";
import { ScenarioDeviceRecoveryPanel } from "./ScenarioDeviceRecoveryPanel";
import type { ScenarioRecoveryPreview } from "./scenario-storage-recovery";

export interface AppliedSeasonScenarioEpisodePayload {
  readonly graph: ScenarioNodeGraphDocument;
  readonly cutProvenance: Readonly<Record<string, CutProvenanceSummary>>;
  readonly recommendedToneId?: string;
  readonly statusKo: string;
  readonly restore?: { readonly revision: number; readonly dirty: boolean };
}

type SeasonSnapshot = Omit<AppliedSeasonScenarioEpisodePayload, "statusKo" | "restore">;

type Project = Pick<ReturnType<typeof useScenarioProject>, "busy" | "dirty" | "revision" | "projects" | "listing" | "refresh" | "cancel" | "localWarning" | "localSaving" | "localSaved" | "error"> & { readonly switchingSeason?: boolean };
interface Props {
  readonly actorId: string | null;
  readonly project: Project;
  readonly fileBusy: boolean;
  readonly onSave: () => void;
  readonly onDownload: () => void;
  readonly onImport: (file: File) => void;
  readonly onCopy: () => void;
  readonly onOpenProject: (id: string) => void;
  readonly onRestoreDevice?: (preview: ScenarioRecoveryPreview) => Promise<ScenarioNodeGraphDocument | null>;
  readonly onDeviceRestored?: (graph: ScenarioNodeGraphDocument) => void;
  readonly onImportFreshIdeasSeed?: (seed: PendingScenarioGraphSeedPayload) => void;
  readonly onSendToFreshIdeas?: () => void;
  readonly currentSnapshot?: SeasonSnapshot;
  readonly onApplySeasonBundleEpisode?: (
    payload: AppliedSeasonScenarioEpisodePayload,
  ) => Promise<boolean>;
  readonly onExportMotionDubbingSrt?: () => void;
}
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-panel px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export function ScenarioProjectActions({
  actorId,
  project,
  fileBusy,
  onSave,
  onDownload,
  onImport,
  onCopy,
  onOpenProject,
  onRestoreDevice,
  onDeviceRestored,
  onImportFreshIdeasSeed,
  onSendToFreshIdeas,
  currentSnapshot,
  onApplySeasonBundleEpisode,
  onExportMotionDubbingSrt,
}: Props) {
  const bt = useBilingual("ScenarioProjectActions");
  const fileInput = useRef<HTMLInputElement>(null);
  const [pendingSeed, setPendingSeed] = useState<PendingScenarioGraphSeedPayload | null>(() =>
    onImportFreshIdeasSeed ? peekPendingScenarioGraphSeed(actorId) : null,
  );
  const seasonQueueGeneration = useRef(0);
  const [pendingSeasonBundle, setPendingSeasonBundle] =
    useState<SeasonScenarioBundlePack | null>(() =>
      onApplySeasonBundleEpisode ? peekPendingSeasonScenarioBundle() : null,
    );
  const [activeSeasonBundle, setActiveSeasonBundle] =
    useState<SeasonScenarioBundlePack | null>(null);
  const [selectedSeasonPart, setSelectedSeasonPart] = useState<number>(1);
  const [seasonUndoSnapshot, setSeasonUndoSnapshot] = useState<AppliedSeasonScenarioEpisodePayload | null>(null);

  useEffect(() => {
    if (!onImportFreshIdeasSeed) {
      setPendingSeed(null);
      return;
    }
    setPendingSeed(peekPendingScenarioGraphSeed(actorId));
    return subscribePendingScenarioGraphSeed(() => {
      setPendingSeed(peekPendingScenarioGraphSeed(actorId));
    });
  }, [actorId, onImportFreshIdeasSeed]);

  useEffect(() => {
    if (!onApplySeasonBundleEpisode) {
      setPendingSeasonBundle(null);
      return;
    }
    setPendingSeasonBundle(peekPendingSeasonScenarioBundle());
    return subscribePendingSeasonScenarioBundle(() => {
      seasonQueueGeneration.current += 1;
      setPendingSeasonBundle(peekPendingSeasonScenarioBundle());
    });
  }, [onApplySeasonBundleEpisode]);

  const busy = project.busy || fileBusy;

  const currentBundle = activeSeasonBundle?.episodes.some(ep =>
    ep.partNumber === selectedSeasonPart && ep.graph.projectId === currentSnapshot?.graph.projectId)
    ? activeSeasonBundle : null;

  const handleAcceptSeasonBundle = async () => {
    if (busy || !onApplySeasonBundleEpisode || !currentSnapshot || !pendingSeasonBundle) return;
    const bundle = pendingSeasonBundle;
    const issued = seasonQueueGeneration.current;
    const first = bundle.episodes[0];
    if (!first || !await onApplySeasonBundleEpisode({
      graph: first.graph,
      cutProvenance: first.cutProvenance,
      recommendedToneId: first.recommendedToneId,
      statusKo: `${bundle.partCount}부작 시즌 번들(기준 체크포인트 ${bundle.baselineProvenance.checkpointName})을 불러와 '${first.episodeTitleKo}'부터 열었어요.`,
    })) return;
    if (!currentBundle || !seasonUndoSnapshot) {
      setSeasonUndoSnapshot({
        ...currentSnapshot,
        restore: { revision: project.revision, dirty: project.dirty },
        statusKo: "시즌 아크 번들 반영 이전 원고와 레시피 상태로 되돌렸어요.",
      });
    }
    setActiveSeasonBundle(bundle);
    setSelectedSeasonPart(first.partNumber);
    // SQLite 저장을 기다리는 동안 새로 도착한 번들은 그대로 둔다.
    const waiting = peekPendingSeasonScenarioBundle();
    if (seasonQueueGeneration.current === issued && waiting?.bundleId === bundle.bundleId && waiting.stagedAtIso === bundle.stagedAtIso) {
      clearPendingSeasonScenarioBundle();
      setPendingSeasonBundle(null);
    }
  };

  const handleSelectSeasonPart = async (partNumber: number) => {
    if (busy || !currentBundle || !onApplySeasonBundleEpisode || partNumber === selectedSeasonPart) return;
    const target = currentBundle.episodes.find(ep => ep.partNumber === partNumber);
    if (!target || !await onApplySeasonBundleEpisode({
      graph: target.graph,
      cutProvenance: target.cutProvenance,
      recommendedToneId: target.recommendedToneId,
      statusKo: `시즌 번들 ${target.partNumber}화('${target.episodeTitleKo}') 시나리오·고정 레시피로 전환했어요.`,
    })) return;
    setSelectedSeasonPart(partNumber);
  };

  const handleUndoSeasonBundle = async () => {
    if (busy || !currentBundle || !seasonUndoSnapshot || !onApplySeasonBundleEpisode) return;
    if (!await onApplySeasonBundleEpisode(seasonUndoSnapshot)) return;
    setSeasonUndoSnapshot(null);
    setActiveSeasonBundle(null);
  };

  return (
    <div className="mt-3 space-y-2 border-y border-line py-2">
      {pendingSeasonBundle && onApplySeasonBundleEpisode ? (
        <section
          aria-label={bt("다회차 시즌 시나리오 번들 수신 알림", "Incoming multi-episode season scenario bundle")}
          data-testid="scenario-incoming-season-bundle-banner"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-accent bg-panel p-3 [word-break:keep-all]"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2 text-xs text-fg-2">
            <Layers size={15} strokeWidth={1.6} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-fg">
                {bt(
                  `Fresh Ideas ${pendingSeasonBundle.partCount}부작 회차 분리 시나리오 · 고정 레시피 번들 도착`,
                  `Fresh Ideas ${pendingSeasonBundle.partCount}-part season bundle ready`,
                )}
              </p>
              <p className="font-mono text-xs tabular-nums text-fg-2">
                {`기준 모델 ${pendingSeasonBundle.baselineProvenance.checkpointName} · 총 ${pendingSeasonBundle.totalSceneCount}씬(${pendingSeasonBundle.totalCutCount}컷) · 평균 견인력 ${pendingSeasonBundle.averagePullScore}/100`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={busy || !currentSnapshot}
              data-testid="scenario-import-season-bundle-btn"
              onClick={handleAcceptSeasonBundle}
              className="min-h-11 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50"
            >
              {bt("다회차 시즌 번들 비파괴 불러오기", "Import season bundle")}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-label={bt("시즌 번들 수신 알림 닫기", "Dismiss season bundle notice")}
              data-testid="scenario-dismiss-season-bundle-btn"
              onClick={() => {
                clearPendingSeasonScenarioBundle();
                setPendingSeasonBundle(null);
              }}
              className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-50"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}

      {currentBundle && onApplySeasonBundleEpisode ? (
        <div
          data-testid="scenario-active-season-bundle-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs [word-break:keep-all]"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <Layers size={14} className="shrink-0 text-accent" aria-hidden="true" />
            {bt(
              `시즌 번들 (${currentBundle.partCount}부작 · ${currentBundle.baselineProvenance.checkpointName})`,
              `Season bundle (${currentBundle.partCount} parts)`,
            )}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label={bt("시즌 번들 회차 전환", "Switch season bundle episode")}
              data-testid="scenario-season-bundle-ep-select"
              value={selectedSeasonPart}
              disabled={busy}
              onChange={(e) => handleSelectSeasonPart(Number(e.target.value))}
              className="min-h-11 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg"
            >
              {currentBundle.episodes.map((ep) => (
                <option key={ep.partNumber} value={ep.partNumber}>
                  {`${ep.partNumber}화 · ${ep.episodeTitleKo} (${ep.graph.scenes.length}씬)`}
                </option>
              ))}
            </select>
            {seasonUndoSnapshot ? (
              <button
                type="button"
                disabled={busy}
                data-testid="scenario-season-bundle-undo-btn"
                onClick={handleUndoSeasonBundle}
                className={BUTTON}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>{bt("번들 이전 원고로 되돌리기", "Undo season bundle")}</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {pendingSeed && onImportFreshIdeasSeed ? (
        <section
          aria-label={bt("Fresh Ideas 시드 수신 알림", "Incoming Fresh Ideas seed")}
          data-testid="scenario-incoming-fresh-ideas-banner"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-accent/60 bg-panel p-3 [word-break:keep-all]"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2 text-xs text-fg-2">
            <Sparkles size={15} strokeWidth={1.6} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-fg">
                {pendingSeed.originKind === "fresh-ideas-season-arc"
                  ? bt("Fresh Ideas 연재 아크 시드 수신", "Received Fresh Ideas season arc seed")
                  : bt("Fresh Ideas 스토리보드 시드 수신", "Received Fresh Ideas storyboard seed")}
                {" · "}
                <span>{pendingSeed.sourceTitleKo}</span>
              </p>
              <p className="font-mono text-xs tabular-nums text-fg-2">
                {pendingSeed.lensSummaryKo} · {pendingSeed.sceneCount}개 씬({pendingSeed.totalCutCount}컷) · 약 {pendingSeed.totalDurationSeconds}초 · 엔딩 견인력 {pendingSeed.averagePullScore}/100점
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              data-testid="scenario-import-fresh-ideas-seed-btn"
              onClick={() => {
                const consumed = consumePendingScenarioGraphSeed(actorId);
                setPendingSeed(null);
                if (consumed) onImportFreshIdeasSeed(consumed);
              }}
              className="min-h-11 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50"
            >
              {bt("5단계 노드 그래프로 바로 불러오기", "Import into 5-stage node graph")}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-label={bt("Fresh Ideas 시드 수신 알림 닫기", "Dismiss Fresh Ideas seed notice")}
              data-testid="scenario-dismiss-fresh-ideas-seed-btn"
              onClick={() => {
                clearPendingScenarioGraphSeed();
                setPendingSeed(null);
              }}
              className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-50"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {actorId ? <button type="button" disabled={busy} onClick={onSave} className={BUTTON}>
          <Save size={16} aria-hidden="true" />{bt("서버 저장", "Save to server")}
        </button> : <button type="button" disabled={busy} onClick={onDownload} className={BUTTON}>
          <Download size={16} aria-hidden="true" />{bt("원고 다운로드", "Download draft")}
        </button>}
        <span role="status" className="text-xs text-fg-2">
          {busy ? bt("처리 중", "Working") : !actorId ? bt("게스트 작업 · 다운로드로 보관", "Guest draft · download to keep")
            : project.dirty ? bt("저장할 변경 있음", "Unsaved changes")
              : project.revision > 0 ? bt("서버 저장됨", "Saved on server") : bt("새 원고", "New draft")}
        </span>
        {actorId && (project.localSaving || project.localSaved) ? (
          <span role="status" className="text-xs text-fg-2">
            {project.localSaving ? bt("기기 저장 중…", "Saving on this device…") : bt("이 기기에 저장됨", "Saved on this device")}
          </span>
        ) : null}
        {project.busy && !project.switchingSeason ? <button type="button" className={BUTTON} onClick={project.cancel}>{bt("요청 취소", "Cancel request")}</button> : null}
        {onSendToFreshIdeas ? (
          <button
            type="button"
            disabled={busy}
            data-testid="scenario-send-fresh-ideas-remix-btn"
            onClick={onSendToFreshIdeas}
            className={BUTTON}
          >
            <Lightbulb size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("Fresh Ideas 5-Lens 리믹스로 보내기", "Send to Fresh Ideas 5-Lens remix")}</span>
          </button>
        ) : null}
        {onExportMotionDubbingSrt ? (
          <button
            type="button"
            disabled={busy}
            data-testid="scenario-export-motion-srt-btn"
            onClick={onExportMotionDubbingSrt}
            className={BUTTON}
          >
            <Download size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("모션 더빙 .srt 내려받기", "Export motion dubbing .srt")}</span>
          </button>
        ) : null}
        <StudioDetailSection title={bt("파일·사본", "Files and copies")} icon={<FolderOpen size={16} />} className="border-0 sm:ml-auto">
          <div className="flex flex-wrap gap-2">
            {actorId ? <button type="button" disabled={busy} onClick={onDownload} className={BUTTON}>
              <Download size={16} aria-hidden="true" />{bt("원고 JSON 다운로드", "Download draft JSON")}
            </button> : null}
            <input ref={fileInput} type="file" accept=".json,application/json" disabled={busy} hidden
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onImport(file); }} />
            <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className={BUTTON}>
              <FileUp size={16} aria-hidden="true" />{bt("원고 JSON 복원", "Restore draft JSON")}
            </button>
            <button type="button" disabled={busy} onClick={onCopy} className={BUTTON}>
              <Copy size={16} aria-hidden="true" />{bt("새 사본 만들기", "Create a copy")}
            </button>
          </div>
        </StudioDetailSection>
      </div>
      {actorId ? <StudioDetailSection title={bt("저장한 작품", "Saved projects")} summary={project.projects.length}>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={bt("저장한 작품 불러오기", "Load a saved project")} value="" disabled={busy}
            onChange={(event) => { if (event.target.value) onOpenProject(event.target.value); }}
            className="min-h-11 min-w-0 max-w-full flex-1 rounded-xl border border-line bg-panel px-3 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent">
            <option value="">{bt("작품 선택", "Select a project")}</option>
            {project.projects.map((item) => <option key={item.projectId} value={item.projectId}>{item.title}</option>)}
          </select>
          <button type="button" disabled={project.listing || project.busy} onClick={() => { void project.refresh(); }} className={BUTTON}>{bt("목록 새로고침", "Refresh list")}</button>
        </div>
        <p className="text-xs text-fg-2">{bt("이 계정의 최근 작업은 기기에서 복구하고, 여러 작품은 서버에 보관해요.", "The latest local draft and saved server projects belong to this account.")}</p>
      </StudioDetailSection> : null}
      {actorId && onRestoreDevice && onDeviceRestored ? <ScenarioDeviceRecoveryPanel actorId={actorId} disabled={busy}
        onRestore={onRestoreDevice} onRestored={onDeviceRestored} /> : null}
      {project.localWarning ? <p role="alert" className="text-xs text-bad">{project.localWarning}</p> : null}
      {project.error ? <p role="alert" className="text-xs text-bad">{project.error}</p> : null}
    </div>
  );
}
