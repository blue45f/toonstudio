import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Download, Film, Package, RotateCcw, Square } from "lucide-react";

import { collectDocumentRightsAssets } from "../../export/studio-document-rights-collector";
import { evaluateExportRightsGate, type ExportRightsGateAsset, type ExportRightsGateMode } from "../../export/studio-export-rights-gate";
import { StudioExportRightsGateNotice } from "../../export/StudioExportRightsGateNotice";
import { exportPromoFrames } from "../promo-frame-export";
import { downloadPromoBlob } from "../promo-media";
import { promoTranslationLocales, readPromoTranslationBundle, type PromoTranslationBundle } from "../promo-translation-drafts";
import { uint8ToZipBlob } from "./promo-batch-zip";
import {
  buildPromoBrandBatchZipBytes, loadBrandBatchOptions, planPromoBrandBatchJobs, projectDefaultBrandOption,
  PROMO_BRAND_BATCH_FILE_NAME, PROMO_BRAND_BATCH_HONEST_NOTICE_KO, PROMO_BRAND_BATCH_MAX_JOBS,
  PROMO_BRAND_BATCH_RATIOS, runPromoBrandBatchQueue,
  type PromoBrandBatchBrandOption, type PromoBrandBatchEncodeHook, type PromoBrandBatchJob,
} from "./promo-brand-batch-queue";
import {
  buildVideoHandoffPackageFiles,
  buildVideoHandoffPackageZip,
  extractProjectKeyframeAssets,
  type VideoHandoffAnimaticAsset,
} from "./video-handoff-package-bundler";

import type { PromoProject, PromoRatio } from "../promo-model";

type PanelTab = "batch" | "handoff";

const STATUS_LABELS: Record<PromoBrandBatchJob["status"], string> = { queued: "대기", encoding: "인코딩 중", done: "완료", failed: "실패", cancelled: "취소됨" };
const BACKEND_LABELS = { webcodecs: "WebCodecs", "mediarecorder-fallback": "MediaRecorder", "storyboard-json-fallback": "SRT+JSON" } as const;

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { readonly name?: unknown }).name === "AbortError";
}

export interface StudioPromoBrandBatchPanelProps {
  readonly project: PromoProject;
  readonly disabled?: boolean;
  readonly rightsAssets?: readonly ExportRightsGateAsset[];
  readonly animaticAsset?: VideoHandoffAnimaticAsset | null;
  readonly generateAnimatic?: (project: PromoProject, signal: AbortSignal) => Promise<VideoHandoffAnimaticAsset | null>;
  readonly onStatusMessage?: (message: string) => void;
  readonly loadBrands?: () => Promise<{ readonly brands: PromoBrandBatchBrandOption[]; readonly warningKo: string | null }>;
  readonly encodeJob?: PromoBrandBatchEncodeHook;
}

export function StudioPromoBrandBatchPanel({
  project, disabled = false, rightsAssets = [], animaticAsset = null, generateAnimatic, onStatusMessage, loadBrands, encodeJob,
}: StudioPromoBrandBatchPanelProps) {
  const idPrefix = useId();
  const [tab, setTab] = useState<PanelTab>("batch");
  const [savedBrands, setSavedBrands] = useState<PromoBrandBatchBrandOption[]>([]);
  const [brandLoadError, setBrandLoadError] = useState<string | null>(null);
  const [selectedBrandIds, setSelectedBrandIds] = useState<ReadonlySet<string>>(() => new Set(["project-default"]));
  const [selectedRatios, setSelectedRatios] = useState<ReadonlySet<PromoRatio>>(() => new Set(["9:16"]));
  const [selectedLocales, setSelectedLocales] = useState<ReadonlySet<string>>(() => new Set(["ko"]));
  const [translationBundle, setTranslationBundle] = useState<PromoTranslationBundle | null>(null);
  const [translationName, setTranslationName] = useState("");
  const [rightsMode, setRightsMode] = useState<ExportRightsGateMode>("commercial");
  const [rightsNotes, setRightsNotes] = useState("");
  const [personalBackupAcknowledged, setPersonalBackupAcknowledged] = useState(false);
  const [previsSceneId, setPrevisSceneId] = useState("");
  const [previsGlbName, setPrevisGlbName] = useState("");
  const [jobs, setJobs] = useState<readonly PromoBrandBatchJob[]>([]);
  const [jobsInputFingerprint, setJobsInputFingerprint] = useState<string | null>(null);
  const [generatedAnimaticEntry, setGeneratedAnimaticEntry] = useState<{
    readonly fingerprint: string;
    readonly asset: VideoHandoffAnimaticAsset;
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [packing, setPacking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const defaultBrand = useMemo(() => projectDefaultBrandOption(project), [project]);
  const allBrands = useMemo(() => [defaultBrand, ...savedBrands], [defaultBrand, savedBrands]);
  const availableLocales = useMemo(
    () => ["ko", ...(translationBundle ? promoTranslationLocales(translationBundle).filter((loc) => loc !== "ko") : [])],
    [translationBundle],
  );

  useEffect(() => {
    let active = true;
    (loadBrands ?? loadBrandBatchOptions)()
      .then((loaded) => { if (active) { setSavedBrands(loaded.brands); if (loaded.warningKo) setNotice(loaded.warningKo); } })
      .catch(() => { if (active) setBrandLoadError("저장된 브랜드 키트를 읽지 못해 현재 프로젝트 기본 브랜드만 사용할 수 있어요."); });
    return () => { active = false; abortRef.current?.abort(); };
  }, [loadBrands]);

  const effectiveRightsAssets = useMemo<ExportRightsGateAsset[]>(() => {
    const collected = collectDocumentRightsAssets({ pages: [], thirdPartyAttributionNotes: rightsNotes });
    const merged = new Map<string, ExportRightsGateAsset>();
    for (const item of collected.assets) merged.set(item.assetId, item);
    for (const item of rightsAssets) merged.set(item.assetId, item);
    return [...merged.values()].sort((a, b) => a.assetId.localeCompare(b.assetId));
  }, [rightsAssets, rightsNotes]);

  const rightsGate = useMemo(
    () => evaluateExportRightsGate({ mode: rightsMode, assets: effectiveRightsAssets, personalBackupAcknowledged }),
    [effectiveRightsAssets, personalBackupAcknowledged, rightsMode],
  );

  const chosenBrands = allBrands.filter((b) => selectedBrandIds.has(b.id));
  const chosenLocales = availableLocales.filter((loc) => selectedLocales.has(loc));
  const chosenRatios = PROMO_BRAND_BATCH_RATIOS.map((p) => p.id).filter((id) => selectedRatios.has(id));
  const comboCount = chosenBrands.length * chosenLocales.length * chosenRatios.length;
  const overLimit = comboCount > PROMO_BRAND_BATCH_MAX_JOBS;
  const doneCount = jobs.filter((j) => j.status === "done").length;
  const failedCount = jobs.filter((j) => j.status === "failed").length;
  const busy = disabled || running || packing;

  const projectFingerprint = useMemo(() => JSON.stringify(project), [project]);
  const batchInputFingerprint = useMemo(() => JSON.stringify([projectFingerprint, translationBundle]), [projectFingerprint, translationBundle]);
  const jobsMatchInputs = jobsInputFingerprint === batchInputFingerprint;
  const generatedAnimatic = generatedAnimaticEntry?.fingerprint === projectFingerprint
    ? generatedAnimaticEntry.asset
    : null;

  const projectKeyframes = useMemo(() => extractProjectKeyframeAssets(project), [project]);

  const batchJobAnimatic = useMemo<VideoHandoffAnimaticAsset | null>(() => {
    if (!jobsMatchInputs) return null;
    const withVideo = jobs.filter(
      (job) => job.status === "done" && job.result?.videoBytes && job.result.videoBytes.byteLength > 0,
    );
    const chosen = withVideo.find((job) => job.ratio === project.ratio) ?? withVideo[0];
    if (!chosen?.result?.videoBytes) return null;
    const ext = chosen.result.videoExtension ?? "webm";
    return {
      fileName: `animatic-${chosen.slug}.${ext}`,
      bytes: chosen.result.videoBytes,
      mimeType: chosen.result.mimeType,
    };
  }, [jobs, jobsMatchInputs, project.ratio]);

  const effectiveAnimatic = animaticAsset ?? generatedAnimatic ?? batchJobAnimatic;

  const previsRef = useMemo(
    () => (previsSceneId.trim() || previsGlbName.trim() ? { sceneId: previsSceneId.trim() || undefined, glbFileName: previsGlbName.trim() || undefined } : null),
    [previsGlbName, previsSceneId],
  );

  const handoffPreviewFiles = useMemo(() => {
    if (!project.panels.length) return [];
    return buildVideoHandoffPackageFiles(project, {
      locales: chosenLocales, translationBundle, keyframes: projectKeyframes, animatic: effectiveAnimatic, previsRef, rightsMode,
      rightsAssets: effectiveRightsAssets, thirdPartyAttributionNotes: rightsNotes, personalBackupAcknowledged,
    }).fileList;
  }, [chosenLocales, effectiveAnimatic, effectiveRightsAssets, personalBackupAcknowledged, previsRef, project, projectKeyframes, rightsMode, rightsNotes, translationBundle]);

  const toggleSet = <T extends string>(setter: (fn: (prev: ReadonlySet<T>) => ReadonlySet<T>) => void, value: T) => {
    setter((prev) => { const next = new Set(prev); if (next.has(value)) next.delete(value); else next.add(value); return next; });
  };

  const handleLoadTranslations = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const parsed = await readPromoTranslationBundle(file);
      const found = promoTranslationLocales(parsed);
      setTranslationBundle(parsed); setTranslationName(file.name);
      setSelectedLocales(new Set(["ko", ...found.slice(0, 2)]));
      setNotice(`번역 초안(${file.name})에서 로케일 ${found.length}개를 불러왔어요.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "번역 초안 JSON을 읽지 못했어요."); }
  };

  const executeQueue = async (queue: readonly PromoBrandBatchJob[], onlyJobIds?: ReadonlySet<string>) => {
    if (onlyJobIds && !jobsMatchInputs) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true); setError(null); setNotice(null);
    try {
      const finalJobs = await runPromoBrandBatchQueue(queue, project, { signal: controller.signal, onlyJobIds, translationBundle, encodeJob, onUpdate: setJobs });
      setJobs(finalJobs);
      const msg = `일괄 제작 완료 ${finalJobs.filter((i) => i.status === "done").length}건 · 실패 ${finalJobs.filter((i) => i.status === "failed").length}건 · 취소 ${finalJobs.filter((i) => i.status === "cancelled").length}건`;
      setNotice(msg); onStatusMessage?.(msg);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "일괄 제작을 실행하지 못했어요.");
    } finally { abortRef.current = null; setRunning(false); }
  };

  const handleStartBatch = async () => {
    setError(null);
    try {
      const planned = planPromoBrandBatchJobs({ brands: chosenBrands, locales: chosenLocales, ratios: chosenRatios });
      setJobsInputFingerprint(batchInputFingerprint);
      setJobs(planned);
      await executeQueue(planned);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "작업을 구성하지 못했어요."); }
  };

  const handleDownloadBatchZip = async () => {
    if (!jobsMatchInputs) return;
    setPacking(true); setError(null);
    try {
      const packed = await buildPromoBrandBatchZipBytes(jobs, { rightsGateInput: { mode: rightsMode, assets: effectiveRightsAssets, personalBackupAcknowledged }, enforceRightsGate: true });
      downloadPromoBlob(uint8ToZipBlob(packed.zipBytes), PROMO_BRAND_BATCH_FILE_NAME);
      const msg = `완료 ${packed.doneCount}건을 ZIP으로 저장했어요(실패 ${packed.failedCount}건 · 취소 ${packed.cancelledCount}건 제외).`;
      setNotice(msg); onStatusMessage?.(msg);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "ZIP을 만들지 못했어요."); }
    finally { setPacking(false); }
  };

  const handleDownloadHandoffZip = async () => {
    const controller = new AbortController();
    const handoffFingerprint = projectFingerprint;
    abortRef.current = controller;
    setPacking(true); setError(null); setNotice(null);
    try {
      let animaticToBundle = effectiveAnimatic;
      if (!animaticToBundle) {
        if (generateAnimatic) {
          animaticToBundle = await generateAnimatic(project, controller.signal);
          if (animaticToBundle) setGeneratedAnimaticEntry({ fingerprint: handoffFingerprint, asset: animaticToBundle });
        } else if (
          typeof VideoEncoder !== "undefined"
          && typeof VideoFrame !== "undefined"
          && typeof document !== "undefined"
          && !document.hidden
        ) {
          try {
            const renderedBlob = await exportPromoFrames(project, {
              signal: controller.signal,
              onProgress: () => undefined,
              shortSide: 720,
            });
            if (renderedBlob && renderedBlob.size > 0) {
              const bytes = new Uint8Array(await renderedBlob.arrayBuffer());
              animaticToBundle = {
                fileName: renderedBlob.type.includes("mp4") ? "animatic.mp4" : "animatic.webm",
                bytes,
                mimeType: renderedBlob.type || "video/webm",
              };
              setGeneratedAnimaticEntry({ fingerprint: handoffFingerprint, asset: animaticToBundle });
            }
          } catch (animaticError) {
            if (controller.signal.aborted || isAbortError(animaticError)) {
              throw animaticError;
            }
            // 브라우저 인코더가 미지원·실패하더라도 원본 키프레임과 타임라인 인계는 유지한다.
          }
        }
      }
      if (controller.signal.aborted) {
        throw new DOMException("인계 ZIP 만들기를 멈췄어요.", "AbortError");
      }
      const packed = await buildVideoHandoffPackageZip(project, {
        locales: chosenLocales, translationBundle, keyframes: projectKeyframes, animatic: animaticToBundle, previsRef, rightsMode,
        rightsAssets: effectiveRightsAssets, thirdPartyAttributionNotes: rightsNotes, personalBackupAcknowledged, enforceRightsGate: true,
      });
      if (controller.signal.aborted) {
        throw new DOMException("인계 ZIP 만들기를 멈췄어요.", "AbortError");
      }
      downloadPromoBlob(uint8ToZipBlob(packed.zipBytes), packed.fileName);
      const msg = `외부 영상 툴 인계 ZIP(${packed.fileList.length}개 파일)을 저장했어요.`;
      setNotice(msg); onStatusMessage?.(msg);
    } catch (reason) {
      if (controller.signal.aborted || isAbortError(reason)) {
        setNotice("인계 ZIP 만들기를 멈췄어요.");
      } else {
        setError(reason instanceof Error ? reason.message : "인계 ZIP을 만들지 못했어요.");
      }
    } finally { abortRef.current = null; setPacking(false); }
  };

  const overallPercent = jobs.length ? Math.round(jobs.reduce((sum, j) => sum + (j.status === "done" ? 100 : j.progress), 0) / jobs.length) : 0;
  const tabClass = (active: boolean) => `flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2"}`;

  return (
    <section className="space-y-4 py-2 text-xs text-fg [word-break:keep-all]" aria-label="브랜드 키트 일괄 제작 및 외부 영상 툴 인계" data-testid="promo-brand-batch-panel">
      <p role="note" className="rounded-lg border border-line bg-card px-3 py-2 text-xs leading-relaxed text-fg-2">{PROMO_BRAND_BATCH_HONEST_NOTICE_KO}</p>

      <div role="tablist" aria-label="일괄 제작 및 인계 도구" className="grid grid-cols-2 gap-2">
        <button type="button" role="tab" aria-selected={tab === "batch"} data-testid="promo-batch-tab-batch" onClick={() => setTab("batch")} className={tabClass(tab === "batch")}>
          <Film size={14} aria-hidden /><span>브랜드 키트 일괄 큐</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "handoff"} data-testid="promo-batch-tab-handoff" onClick={() => setTab("handoff")} className={tabClass(tab === "handoff")}>
          <Package size={14} aria-hidden /><span>외부 영상 툴 인계 ZIP</span>
        </button>
      </div>

      <div className="space-y-2 border-y border-line py-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="권리 점검 모드">
          <button type="button" aria-pressed={rightsMode === "commercial"} onClick={() => { setRightsMode("commercial"); setPersonalBackupAcknowledged(false); }} className={tabClass(rightsMode === "commercial")}>상업 출고 모드</button>
          <button type="button" aria-pressed={rightsMode === "personal-backup"} onClick={() => setRightsMode("personal-backup")} className={tabClass(rightsMode === "personal-backup")}>개인 백업 모드</button>
        </div>
        <label htmlFor={`${idPrefix}-rights-notes`} className="text-xs font-medium text-fg-2">외부 소재·출처 메모 (선택 — 비상업·미확인 표기 시 출고를 차단하거나 확인을 요청해요)</label>
        <textarea id={`${idPrefix}-rights-notes`} data-testid="promo-batch-rights-notes" rows={2} value={rightsNotes} disabled={busy} onChange={(e) => { setRightsNotes(e.target.value); setPersonalBackupAcknowledged(false); }} placeholder="예: 배경 사진(CC-BY-NC), 폰트(UNKNOWN)" />
        <div className="[&_input[type=checkbox]]:!inline-block [&_input[type=checkbox]]:!min-h-[18px] [&_input[type=checkbox]]:!w-[18px] [&_input[type=checkbox]]:!p-0">
          <StudioExportRightsGateNotice gate={rightsGate} personalBackupAcknowledged={personalBackupAcknowledged} onPersonalBackupAcknowledgeChange={setPersonalBackupAcknowledged} />
        </div>
      </div>

      {tab === "batch" ? (
        <div role="tabpanel" aria-label="브랜드 키트 일괄 큐" className="space-y-4">
          <div className="space-y-2">
            <p className="m-0 font-semibold text-fg">1. 브랜드 키트 선택 (읽기 전용 조회)</p>
            {brandLoadError ? <p role="status" className="m-0 text-fg-2">{brandLoadError}</p> : null}
            <ul className="m-0 divide-y divide-line list-none p-0">
              {allBrands.map((brand) => (
                <li key={brand.id}>
                  <label className="promo-toggle m-0 flex min-h-11 cursor-pointer items-center gap-2.5 py-2">
                    <input type="checkbox" checked={selectedBrandIds.has(brand.id)} disabled={busy} onChange={() => toggleSet(setSelectedBrandIds, brand.id)} />
                    <span aria-hidden className="inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-line" style={{ backgroundColor: brand.brandColor ?? "var(--color-accent)" }} />
                    <span className="font-medium text-fg">{brand.name}</span>
                    <span className="text-fg-2">{brand.sourceKind === "brand-kit" ? "저장된 키트" : "현재 프로젝트"}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="m-0 font-semibold text-fg">2. 화면 비율</p>
              {PROMO_BRAND_BATCH_RATIOS.map((preset) => (
                <label key={preset.id} className="promo-toggle m-0 flex min-h-11 cursor-pointer items-center gap-2.5">
                  <input type="checkbox" checked={selectedRatios.has(preset.id)} disabled={busy} onChange={() => toggleSet(setSelectedRatios, preset.id)} />
                  <span>{preset.labelKo}</span>
                </label>
              ))}
            </div>
            <div className="space-y-1">
              <p className="m-0 font-semibold text-fg">3. 로케일</p>
              <label htmlFor={`${idPrefix}-trans-file`} className="text-xs text-fg-2">번역 초안 JSON (선택){translationName ? ` · ${translationName}` : ""}</label>
              <input id={`${idPrefix}-trans-file`} type="file" accept="application/json,.json" disabled={busy} onChange={(e) => { void handleLoadTranslations(e.target.files?.[0]); e.target.value = ""; }} />
              {availableLocales.map((locale) => (
                <label key={locale} className="promo-toggle m-0 flex min-h-11 cursor-pointer items-center gap-2.5">
                  <input type="checkbox" checked={selectedLocales.has(locale)} disabled={busy} onChange={() => toggleSet(setSelectedLocales, locale)} />
                  <span>{locale === "ko" ? "ko (원문)" : locale}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <span data-testid="promo-batch-combo-count" className={`font-semibold tabular-nums ${overLimit ? "text-bad" : "text-fg"}`}>선택 조합 {comboCount} / {PROMO_BRAND_BATCH_MAX_JOBS}건 (동시성 1 순차)</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="promo-primary min-h-11 px-4" data-testid="promo-batch-start-btn" disabled={busy || !project.panels.length || comboCount === 0 || overLimit} onClick={() => void handleStartBatch()}>일괄 제작 시작</button>
              {running ? <button type="button" className="min-h-11 px-3" onClick={() => abortRef.current?.abort()}><Square size={14} aria-hidden className="mr-1 inline" />중단</button> : null}
              {failedCount > 0 && !running ? <button type="button" className="min-h-11 px-3" disabled={busy || !jobsMatchInputs} onClick={() => void executeQueue(jobs, new Set(jobs.filter((j) => j.status === "failed").map((j) => j.id)))}><RotateCcw size={14} aria-hidden className="mr-1 inline" />실패 항목 재시도 ({failedCount})</button> : null}
              <button type="button" className="min-h-11 px-3" data-testid="promo-batch-zip-btn" disabled={busy || !jobsMatchInputs || doneCount === 0 || !rightsGate.canExport} onClick={() => void handleDownloadBatchZip()}><Download size={14} aria-hidden className="mr-1 inline" />완료 결과 ZIP 저장 ({doneCount})</button>
            </div>
          </div>

          {jobs.length > 0 ? (
            <div className="space-y-2 border-t border-line pt-3">
              {!jobsMatchInputs && <p role="status" className="m-0 text-fg-2">프로젝트 또는 번역 초안이 바뀌었어요. 이전 결과는 확인할 수 있지만, 재시도하거나 ZIP으로 저장하려면 현재 입력으로 다시 일괄 제작해 주세요.</p>}
              <div className="flex items-center justify-between text-xs text-fg-2 tabular-nums"><span>진행률 {overallPercent}%</span><span>완료 {doneCount} · 실패 {failedCount}</span></div>
              <progress value={overallPercent} max={100} className="w-full accent-accent" aria-label="일괄 제작 진행률" />
              <ul className="m-0 divide-y divide-line list-none p-0" aria-label="일괄 제작 큐 목록">
                {jobs.map((job) => (
                  <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="m-0 font-semibold text-fg">{job.brand.name} · {job.locale} · {job.ratio}</p>
                      <p className="m-0 text-fg-2 tabular-nums">
                        {STATUS_LABELS[job.status]}{job.result ? ` · ${BACKEND_LABELS[job.result.backend]}` : ""}{job.status === "encoding" ? ` · ${job.progress}%` : ""}{job.error ? ` · ${job.error}` : ""}
                      </p>
                    </div>
                    {job.status === "failed" && !running ? <button type="button" className="min-h-11 px-3" disabled={busy || !jobsMatchInputs} onClick={() => void executeQueue(jobs, new Set([job.id]))}>재시도</button> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <div role="tabpanel" aria-label="외부 영상 툴 인계 ZIP" className="space-y-4">
          <p className="m-0 text-fg-2">Premiere · DaVinci · Blender · Remotion으로 가져갈 대본·샷리스트·CMX 3600 EDL·자막·권리 매니페스트를 하나의 ZIP으로 묶어요.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><label htmlFor={`${idPrefix}-previs-scene`}>3D 씬 ID 참조 (선택)</label><input id={`${idPrefix}-previs-scene`} value={previsSceneId} disabled={busy} onChange={(e) => setPrevisSceneId(e.target.value)} placeholder="예: rooftop-evening" /></div>
            <div><label htmlFor={`${idPrefix}-previs-glb`}>GLB 파일명 참조 (선택)</label><input id={`${idPrefix}-previs-glb`} value={previsGlbName} disabled={busy} onChange={(e) => setPrevisGlbName(e.target.value)} placeholder="예: rooftop-evening.glb" /></div>
          </div>
          {handoffPreviewFiles.length > 0 ? (
            <ul className="m-0 divide-y divide-line list-none p-0 text-fg-2" aria-label="인계 ZIP 포함 파일 목록">
              {handoffPreviewFiles.map((filePath) => <li key={filePath} className="py-1.5 font-mono text-xs text-fg">{filePath}</li>)}
            </ul>
          ) : <p className="m-0 text-fg-2">컷을 추가하면 인계 ZIP에 들어갈 파일 목록이 표시돼요.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="promo-primary promo-full min-h-11 px-4" data-testid="promo-handoff-zip-btn" disabled={busy || !project.panels.length || !rightsGate.canExport} onClick={() => void handleDownloadHandoffZip()}>
              <Download size={14} aria-hidden className="mr-1 inline" />인계 ZIP 내려받기
            </button>
            {packing ? (
              <button type="button" className="min-h-11 px-3" data-testid="promo-handoff-cancel-btn" onClick={() => abortRef.current?.abort()}>
                <Square size={14} aria-hidden className="mr-1 inline" />중단
              </button>
            ) : null}
          </div>
        </div>
      )}

      {error ? <p role="alert" className="promo-error m-0">{error}</p> : null}
      {notice ? <p role="status" className="m-0 text-fg-2">{notice}</p> : null}
    </section>
  );
}
