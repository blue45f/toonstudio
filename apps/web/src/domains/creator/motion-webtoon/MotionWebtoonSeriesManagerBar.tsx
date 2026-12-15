/**
 * 모션 웹툰 다회차(시즌) 시리즈 전환 · 다음 화 이어쓰기 · 회차 복제 · 시즌 JSON 백업/복원 · 시즌 Rights BOM 감사
 * 및 5-Lens 연재 아크(3·4·5부작) 원클릭 수신 바.
 *
 * 주의: 페이지 최상단 히어로 `<h1>`보다 위에 배치되므로 제목 위계 규칙(첫 헤딩 = `H1`)을 지키기 위해
 * 내부에 `<h1..h6>` 요소를 두지 않고 시맨틱 `<section>`·`<p>`·`<label>`로 구성한다.
 */

import { Copy, Download, FilePlus2, Film, FolderUp, Layers, RotateCcw, ShieldCheck } from "lucide-react";
import type { ChangeEvent, JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT,
  consumePendingMotionSeasonArcSeed,
  peekPendingMotionSeasonArcSeed,
  type PendingMotionSeasonArcSeedPayload,
} from "../editorial-remix/pacing/motion-season-arc-bridge";

import {
  auditSeasonProvenanceConsistency,
  serializeSeasonRightsBomJson,
} from "./episode-provenance-rights-audit";
import type { MotionAspectRatioId } from "./motion-webtoon-aspect-safezone";
import type {
  MotionScrollRigId,
  MotionSyncPacingId,
} from "./motion-webtoon-cuesheet-csv";
import {
  episodeDurationSeconds,
  type MotionEpisode,
} from "./motion-webtoon-model";
import {
  cloneEpisodeForVariant,
  createNextEpisodeFromTemplate,
  parseMotionSeasonArchive,
  serializeMotionSeasonArchive,
} from "./motion-webtoon-series-manager";
import {
  listStoredMotionEpisodes,
  loadMotionEpisode,
  saveMotionEpisode,
  saveMotionSeason,
  undoMotionSeason,
  type MotionSeasonStorageReceipt,
} from "./motion-webtoon-storage";

export interface SeriesSessionRestorePayload {
  readonly episode: MotionEpisode;
  readonly aspectRatio?: MotionAspectRatioId;
  readonly scrollRig?: MotionScrollRigId;
  readonly syncPacing?: MotionSyncPacingId;
}

export interface MotionWebtoonSeriesManagerBarProps {
  readonly currentEpisode: MotionEpisode;
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
  readonly onFlushPendingSave: () => void;
  readonly onOpenEpisode: (payload: SeriesSessionRestorePayload) => void;
}

interface SeasonUndoSnapshot {
  readonly receipt: MotionSeasonStorageReceipt;
  readonly activeEpisode: MotionEpisode;
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
}

function downloadJsonFile(content: string, fileName: string): void {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MotionWebtoonSeriesManagerBar(
  props: MotionWebtoonSeriesManagerBarProps,
): JSX.Element {
  const {
    currentEpisode,
    aspectRatio,
    scrollRig,
    syncPacing,
    onFlushPendingSave,
    onOpenEpisode,
  } = props;
  const t = useBilingual("motion-webtoon");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const [undoSnapshot, setUndoSnapshot] = useState<SeasonUndoSnapshot | null>(null);
  const [pendingSeasonArc, setPendingSeasonArc] =
    useState<PendingMotionSeasonArcSeedPayload | null>(() =>
      peekPendingMotionSeasonArcSeed(),
    );
  const [statusMessage, setStatusMessage] = useState<{
    readonly kind: "ok" | "error";
    readonly ko: string;
    readonly en: string;
  } | null>(null);

  useEffect(() => {
    setPendingSeasonArc(peekPendingMotionSeasonArcSeed());
    const handleSync = () => setPendingSeasonArc(peekPendingMotionSeasonArcSeed());
    window.addEventListener(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT, handleSync);
    return () => {
      window.removeEventListener(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT, handleSync);
    };
  }, []);

  const allEpisodes = useMemo(() => {
    void refreshEpoch;
    const stored = listStoredMotionEpisodes();
    const byId = new Map<string, MotionEpisode>();
    for (const ep of stored) {
      byId.set(ep.id, ep);
    }
    byId.set(currentEpisode.id, currentEpisode);
    return Array.from(byId.values()).sort((a, b) =>
      a.titleKo.localeCompare(b.titleKo, "ko", { numeric: true }),
    );
  }, [currentEpisode, refreshEpoch]);

  const totalSeasonCuts = useMemo(
    () => allEpisodes.reduce((sum, ep) => sum + ep.cuts.length, 0),
    [allEpisodes],
  );

  const seasonProvenance = useMemo(
    () => auditSeasonProvenanceConsistency(allEpisodes),
    [allEpisodes],
  );

  const showStorageError = () => setStatusMessage({
    kind: "error",
    ko: "회차를 기기에 저장하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요.",
    en: "Could not save the episodes on this device. Check available storage and retry.",
  });

  const commitImportedSeason = (input: {
    readonly episodes: readonly MotionEpisode[];
    readonly activeEpisodeId: string;
    readonly nextAspectRatio: MotionAspectRatioId;
    readonly nextScrollRig: MotionScrollRigId;
    readonly nextSyncPacing: MotionSyncPacingId;
    readonly statusKo: string;
    readonly statusEn: string;
    readonly allowReplace: boolean;
  }): boolean => {
    const targetActive = input.episodes.find((ep) => ep.id === input.activeEpisodeId) ?? input.episodes[0];
    if (!targetActive) return false;
    onFlushPendingSave();
    if (!saveMotionEpisode(currentEpisode)) {
      showStorageError();
      return false;
    }
    const receipt = saveMotionSeason(input.episodes, targetActive.id, { allowReplace: input.allowReplace });
    if (!receipt) {
      showStorageError();
      return false;
    }
    setUndoSnapshot({ receipt, activeEpisode: currentEpisode, aspectRatio, scrollRig, syncPacing });
    setRefreshEpoch((n) => n + 1);
    onOpenEpisode({
      episode: targetActive,
      aspectRatio: input.nextAspectRatio,
      scrollRig: input.nextScrollRig,
      syncPacing: input.nextSyncPacing,
    });
    setStatusMessage({ kind: "ok", ko: input.statusKo, en: input.statusEn });
    return true;
  };

  const handleImportPendingSeasonArc = () => {
    const seed = peekPendingMotionSeasonArcSeed();
    if (!seed || seed.episodes.length === 0) return;
    const used = new Set(listStoredMotionEpisodes().map((episode) => episode.id));
    used.add(currentEpisode.id);
    const remappedIds = new Map<string, string>();
    const episodes = seed.episodes.map((episode) => {
      let id = episode.id;
      for (let copy = 2; used.has(id); copy += 1) id = `${episode.id}-copy-${copy}`;
      used.add(id);
      remappedIds.set(episode.id, id);
      return id === episode.id ? episode : { ...episode, id };
    });
    const first = episodes.find((episode) => episode.id === remappedIds.get(seed.activeEpisodeId)) ?? episodes[0];
    if (!first) return;
    if (commitImportedSeason({
      episodes,
      activeEpisodeId: first.id,
      nextAspectRatio: seed.aspectRatio,
      nextScrollRig: seed.scrollRig,
      nextSyncPacing: seed.syncPacing,
      statusKo: `5-Lens ${seed.partCount}부작 연재 아크(${seed.totalCuts}컷 · 샷 시선 포커스 A→B 안무)를 불러와 '${first.titleKo}'부터 열었어요.`,
      statusEn: `Imported 5-Lens ${seed.partCount}-part season arc (${seed.totalCuts} cuts with A->B camera focus) starting at '${first.titleEn}'.`,
      allowReplace: false,
    })) consumePendingMotionSeasonArcSeed();
  };

  const handleSelectEpisode = (targetId: string) => {
    if (targetId === currentEpisode.id) return;
    onFlushPendingSave();
    saveMotionEpisode(currentEpisode);
    const target = allEpisodes.find((ep) => ep.id === targetId);
    if (!target) return;
    saveMotionEpisode(target);
    setRefreshEpoch((n) => n + 1);
    onOpenEpisode({ episode: target });
    setStatusMessage({
      kind: "ok",
      ko: `'${target.titleKo}' 회차로 전환했어요.`,
      en: `Switched to episode '${target.titleEn || target.titleKo}'.`,
    });
  };

  const handleCreateNextEpisode = () => {
    onFlushPendingSave();
    saveMotionEpisode(currentEpisode);
    const nextEp = createNextEpisodeFromTemplate(currentEpisode);
    saveMotionEpisode(nextEp);
    setRefreshEpoch((n) => n + 1);
    onOpenEpisode({ episode: nextEp });
    setStatusMessage({
      kind: "ok",
      ko: `등장인물 ${nextEp.characters.length}명의 보이스 설정${nextEp.baselineProvenance ? ` 및 기준 체크포인트(${nextEp.baselineProvenance.checkpointName || nextEp.baselineProvenance.templateId})` : ""}을 이어받아 '${nextEp.titleKo}' 회차를 만들었어요.`,
      en: `Created '${nextEp.titleEn}' inheriting ${nextEp.characters.length} character voice preset(s).`,
    });
  };

  const handleCloneCurrentEpisode = () => {
    onFlushPendingSave();
    saveMotionEpisode(currentEpisode);
    const cloned = cloneEpisodeForVariant(currentEpisode);
    saveMotionEpisode(cloned);
    setRefreshEpoch((n) => n + 1);
    onOpenEpisode({ episode: cloned });
    setStatusMessage({
      kind: "ok",
      ko: `'${cloned.titleKo}' 복제 회차(${cloned.cuts.length}컷)를 생성했어요.`,
      en: `Cloned '${cloned.titleEn}' (${cloned.cuts.length} cuts).`,
    });
  };

  const handleExportSeasonJson = () => {
    onFlushPendingSave();
    saveMotionEpisode(currentEpisode);
    const json = serializeMotionSeasonArchive({
      episodes: allEpisodes,
      activeEpisodeId: currentEpisode.id,
      aspectRatio,
      scrollRig,
      syncPacing,
    });
    downloadJsonFile(json, `toonstudio-motion-season-${allEpisodes.length}ep.json`);
    setStatusMessage({
      kind: "ok",
      ko: `전체 ${allEpisodes.length}개 회차(${totalSeasonCuts}컷) 시즌 아카이브(.json)를 내려받았어요.`,
      en: `Exported season archive (.json) with ${allEpisodes.length} episode(s) (${totalSeasonCuts} cuts).`,
    });
  };

  const handleExportSeasonRightsBom = () => {
    onFlushPendingSave();
    saveMotionEpisode(currentEpisode);
    const bomJson = serializeSeasonRightsBomJson(allEpisodes, seasonProvenance);
    downloadJsonFile(bomJson, `toonstudio-season-rights-bom-${allEpisodes.length}ep.json`);
    setStatusMessage({
      kind: "ok",
      ko: `시즌 전체 ${allEpisodes.length}개 회차(${seasonProvenance.lockedCutCount}/${seasonProvenance.totalCutCount}컷 박제) Rights BOM(.json)을 내려받았어요.`,
      en: `Exported season Rights BOM (.json) across ${allEpisodes.length} episode(s).`,
    });
  };

  const handleImportSeasonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    let rawText: string;
    try {
      rawText = await file.text();
    } catch {
      setStatusMessage({
        kind: "error",
        ko: "시즌 JSON 파일을 읽지 못했어요.",
        en: "Couldn't read the season JSON archive file.",
      });
      return;
    }

    const parsed = parseMotionSeasonArchive(rawText);
    if (!parsed.ok) {
      setStatusMessage({
        kind: "error",
        ko: parsed.messageKo,
        en: parsed.messageEn,
      });
      return;
    }

    const targetActive =
      parsed.archive.episodes.find((ep) => ep.id === parsed.archive.activeEpisodeId) ??
      parsed.archive.episodes[0]!;
    commitImportedSeason({
      episodes: parsed.archive.episodes,
      allowReplace: true,
      activeEpisodeId: parsed.archive.activeEpisodeId,
      nextAspectRatio: parsed.archive.aspectRatio,
      nextScrollRig: parsed.archive.scrollRig,
      nextSyncPacing: parsed.archive.syncPacing,
      statusKo: `시즌 아카이브에서 ${parsed.archive.episodes.length}개 회차를 복원하고 '${targetActive.titleKo}' 회차를 열었어요.`,
      statusEn: `Restored ${parsed.archive.episodes.length} episode(s) from archive and opened '${targetActive.titleEn}'.`,
    });
  };

  const handleUndoImport = () => {
    if (!undoSnapshot) return;
    onFlushPendingSave();
    if (!saveMotionEpisode(currentEpisode)) {
      showStorageError();
      return;
    }
    const restoreSnap = undoSnapshot;
    const result = undoMotionSeason(restoreSnap.receipt, restoreSnap.activeEpisode.id);
    if (!result) {
      showStorageError();
      return;
    }
    setUndoSnapshot(null);
    setRefreshEpoch((n) => n + 1);

    onOpenEpisode({
      episode: loadMotionEpisode(restoreSnap.activeEpisode.id) ?? restoreSnap.activeEpisode,
      aspectRatio: restoreSnap.aspectRatio,
      scrollRig: restoreSnap.scrollRig,
      syncPacing: restoreSnap.syncPacing,
    });

    setStatusMessage({
      kind: "ok",
      ko: result.skipped > 0 ? "가져오기를 되돌렸어요. 이후 수정한 회차는 그대로 두었어요." : "시즌 복원 이전 회차 목록·설정으로 되돌렸어요.",
      en: result.skipped > 0 ? "Undid import. Episodes changed since import were kept." : "Restored previous season episodes and session settings.",
    });
  };

  return (
    <section
      data-testid="mw-series-manager-bar"
      aria-label={t("다회차 시즌 워크벤치", "Multi-episode season workbench")}
      className="mx-auto mt-3 flex min-w-0 max-w-[80rem] flex-col gap-2 rounded-2xl border border-line bg-card px-4 py-3 [word-break:keep-all]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        data-testid="mw-series-import-file-input"
        aria-label={t("시즌 백업 JSON 파일 가져오기", "Import season backup JSON file")}
        onChange={(e) => void handleImportSeasonFile(e)}
        className="sr-only"
      />

      {pendingSeasonArc && (
        <div
          data-testid="mw-series-pending-arc-banner"
          role="region"
          aria-label={t("예약된 5-Lens 연재 아크 시즌", "Staged 5-Lens serialized season arc")}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-panel px-3 py-2"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg">
            <Film size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>
              {t(
                `5-Lens ${pendingSeasonArc.partCount}부작 연재 아크(${pendingSeasonArc.totalCuts}컷 · ${pendingSeasonArc.totalDurationSeconds}초 · 평균 견인력 ${pendingSeasonArc.averagePullScore}점)가 도착했어요.`,
                `5-Lens ${pendingSeasonArc.partCount}-part season arc (${pendingSeasonArc.totalCuts} cuts · ${pendingSeasonArc.totalDurationSeconds}s · avg pull ${pendingSeasonArc.averagePullScore}/100) is ready.`,
              )}
            </span>
          </span>
          <button
            type="button"
            data-testid="mw-series-import-pending-arc-btn"
            onClick={handleImportPendingSeasonArc}
            className="mw-btn mw-btn-primary min-h-11! inline-flex items-center gap-1.5 px-3 text-xs font-semibold"
          >
            <Film size={13} aria-hidden="true" />
            <span>
              {t("전 회차 모션 시즌으로 불러오기", "Import full season arc")}
            </span>
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Layers size={14} className="shrink-0 text-accent" aria-hidden="true" />
            {t("전체 회차 · 시즌 매니저", "Season & Multi-Episode Manager")}
          </span>
          <span
            data-testid="mw-series-summary-badge"
            className="rounded-lg bg-panel px-2.5 py-1 font-mono text-xs tabular-nums text-fg-2"
          >
            {t(
              `총 ${allEpisodes.length}화 · 누적 ${totalSeasonCuts}컷`,
              `${allEpisodes.length} ep(s) · ${totalSeasonCuts} total cuts`,
            )}
          </span>
          {seasonProvenance.lockedCutCount > 0 && (
            <span
              data-testid="mw-season-provenance-badge"
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${
                seasonProvenance.readyForSeasonCommercialDelivery
                  ? "border-good text-good"
                  : "border-bad text-bad"
              }`}
            >
              <ShieldCheck size={13} aria-hidden="true" />
              {t(
                `시즌 레시피 일관성 ${seasonProvenance.seasonScore}점`,
                `Season provenance ${seasonProvenance.seasonScore}/100`,
              )}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <label className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg-2">
            <span className="sr-only">{t("작업 회차 선택", "Select active episode")}</span>
            <select
              data-testid="mw-series-episode-select"
              aria-label={t("작업 회차 선택", "Select active episode")}
              value={currentEpisode.id}
              onChange={(e) => handleSelectEpisode(e.target.value)}
              className="min-h-11 max-w-56 rounded-xl border border-line bg-panel px-2.5 text-xs font-semibold text-fg"
            >
              {allEpisodes.map((ep) => {
                const sec = Math.round(episodeDurationSeconds(ep));
                return (
                  <option key={ep.id} value={ep.id}>
                    {t(
                      `${ep.titleKo || "새 회차"} (${ep.cuts.length}컷 · ${sec}초)`,
                      `${ep.titleEn || ep.titleKo || "Episode"} (${ep.cuts.length} cuts · ${sec}s)`,
                    )}
                  </option>
                );
              })}
            </select>
          </label>

          <button
            type="button"
            data-testid="mw-series-next-episode-btn"
            onClick={handleCreateNextEpisode}
            className="mw-btn mw-btn-primary min-h-11! inline-flex items-center gap-1 px-3 text-xs font-semibold"
          >
            <FilePlus2 size={13} aria-hidden="true" />
            <span>{t("다음 화 이어쓰기", "Next episode")}</span>
          </button>

          <button
            type="button"
            data-testid="mw-series-clone-episode-btn"
            onClick={handleCloneCurrentEpisode}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <Copy size={13} aria-hidden="true" />
            <span>{t("회차 복제", "Clone episode")}</span>
          </button>

          <button
            type="button"
            data-testid="mw-series-export-json-btn"
            onClick={handleExportSeasonJson}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <Download size={13} aria-hidden="true" />
            <span>{t("시즌 백업(.json)", "Export season (.json)")}</span>
          </button>

          <button
            type="button"
            data-testid="mw-series-export-rights-bom-btn"
            onClick={handleExportSeasonRightsBom}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <ShieldCheck size={13} aria-hidden="true" />
            <span>{t("시즌 Rights BOM", "Season Rights BOM")}</span>
          </button>

          <button
            type="button"
            data-testid="mw-series-import-json-btn"
            onClick={() => fileInputRef.current?.click()}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <FolderUp size={13} aria-hidden="true" />
            <span>{t("시즌 복원(.json)", "Import season (.json)")}</span>
          </button>

          {undoSnapshot && (
            <button
              type="button"
              data-testid="mw-series-undo-import-btn"
              onClick={handleUndoImport}
              className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-accent border-accent"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{t("되돌리기", "Undo")}</span>
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <p
          data-testid="mw-series-manager-status"
          role={statusMessage.kind === "error" ? "alert" : "status"}
          className={`m-0 text-xs font-semibold ${
            statusMessage.kind === "error" ? "text-warn" : "text-accent"
          }`}
        >
          {t(statusMessage.ko, statusMessage.en)}
        </p>
      )}
    </section>
  );
}
