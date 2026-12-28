/**
 * 명장면 소품 역추출(SlimSAM 클릭 마스크) · 반복 로케이션 뱅크 · 작품 역자산 인계 키트 ZIP 패널.
 *
 * - `lazyRetry` 전용으로 마운트하여 SlimSAM ONNX(약 14MB), fflate ZIP, SQLite KV 런타임이
 *   스튜디오 진입 번들에 들어가지 않도록 격리한다.
 * - 100% 온디바이스(₩0): 외부 서버 전송 없이 기기 안에서만 추출·저장·ZIP 묶기를 수행한다.
 * - 권리 미확인·자기 확인 역자산은 트랙 L `StudioExportRightsGateNotice` 로 상업 출고를 차단한다.
 */

import { Download, FolderPlus, Loader2, MapPin, Package, Scissors, Trash2 } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type ReactElement } from "react";

import { listSerialReverseAssetMetadata, type SerialReverseAssetMetadata, type SerialReverseAssetWriteDatabase } from "../assets/serial-reverse-asset-store";
import { StudioExportRightsGateNotice } from "../export/StudioExportRightsGateNotice";
import { StudioSerialPropRegistrationNotice } from "./StudioSerialPropRegistrationNotice";
import type { ExportRightsAuditStorage, ExportRightsGateMode } from "../export/studio-export-rights-gate";
import { PANEL_IMPORT_RIGHTS_STATEMENT_KO } from "../panel-detect/panel-import-rights";
import type { NamedFrequencyEntry } from "../storyworld/reverse-analysis/reverse-analysis-types";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  deleteRecurringLocation,
  listRecurringLocations,
  persistImportedLocationsFromReverseWorldview,
  upsertRecurringLocation,
  type RecurringLocationRecord,
} from "./recurring-location-bank-store";
import {
  buildReverseAssetKitPlan,
  bundleReverseAssetKitZip,
} from "./reverse-asset-kit-bundler";
import {
  SLIMSAM_MODEL_APPROX_MB,
  buildConfirmedPanelImportRightsForDataUrl,
  extractPropWithSlimSam,
  listExtractedPropStamps,
  saveExtractedPropStamp,
  type ExtractPropDeps,
  type ExtractedPropResult,
  type ExtractedPropRole,
} from "./slimsam-prop-extractor";
import {
  REF_POSE_LIMITATION_NOTICE_KO,
  listUserPosePresets,
  stageRefPoseOverlay,
  type UserPosePresetRecord,
} from "./user-pose-preset-store";

import { cn } from "@/shared/lib/utils";

export type ReverseAssetKitTab = "extract" | "locations" | "bundle";

const EMPTY_ASSETS = [] as const;

export interface StudioReverseAssetKitPanelProps {
  readonly initialTab?: ReverseAssetKitTab;
  readonly initialSourceDataUrl?: string;
  readonly initialWorkTitle?: string;
  readonly initialWorldviewMarkdown?: string;
  readonly onStampSaved?: (stamp: ExtractedPropResult) => void;
  readonly onOpenPoserHref?: (href: string) => void;
  readonly extractDeps?: ExtractPropDeps;
  readonly stampStore?: StudioAsyncKeyValueStore;
  readonly locationStore?: StudioAsyncKeyValueStore;
  readonly poseStore?: StudioAsyncKeyValueStore;
  readonly serialStore?: StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase;
  readonly auditStorage?: ExportRightsAuditStorage | null;
}

const PROGRESS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  validating: "원본 형식과 권리 확인 상태를 점검하고 있어요…",
  "loading-model": `최초 1회 약 ${SLIMSAM_MODEL_APPROX_MB}MB 모델을 기기 안으로 내려받고 있어요(외부 전송 없음 · ₩0)…`,
  segmenting: "클릭한 위치의 물체 마스크를 계산하고 있어요…",
  cropping: "투명 PNG 크롭과 SHA-256 해시를 만들고 있어요…",
  done: "추출이 끝났어요. 저장하거나 포저 참고 이미지로 보내 보세요.",
});

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function parseLocationFrequencyJson(raw: string): readonly NamedFrequencyEntry[] {
  const parsed: unknown = JSON.parse(raw);
  const candidate = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { locations?: unknown }).locations)
      ? (parsed as { locations: unknown[] }).locations
      : null;
  if (!candidate) {
    throw new Error("역세계관 locations 배열 또는 JSON 보고서 형식을 붙여 넣어 주세요.");
  }
  const entries: NamedFrequencyEntry[] = [];
  for (const row of candidate) {
    if (typeof row !== "object" || row === null) continue;
    const rec = row as Partial<NamedFrequencyEntry>;
    if (typeof rec.name !== "string" || !rec.name.trim()) continue;
    entries.push({
      id: typeof rec.id === "string" ? rec.id : rec.name,
      name: rec.name,
      kind: rec.kind === "faction" || rec.kind === "prop" ? rec.kind : "location",
      count: typeof rec.count === "number" && Number.isFinite(rec.count) ? Math.max(0, Math.floor(rec.count)) : 1,
      episodeNumbers: Array.isArray(rec.episodeNumbers)
        ? rec.episodeNumbers.filter((n): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0)
        : [],
      basis: rec.basis === "measured" ? "measured" : "inferred",
      evidence: Array.isArray(rec.evidence) ? rec.evidence : [],
    });
  }
  return entries;
}

export function StudioReverseAssetKitPanel({
  initialTab = "extract",
  initialSourceDataUrl = "",
  initialWorkTitle = "내 연재 작품",
  initialWorldviewMarkdown = "",
  onStampSaved,
  onOpenPoserHref,
  extractDeps,
  stampStore,
  locationStore,
  poseStore,
  serialStore,
  auditStorage,
}: StudioReverseAssetKitPanelProps): ReactElement {
  const rightsId = useId();
  const [tab, setTab] = useState<ReverseAssetKitTab>(initialTab);
  const [status, setStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 소품 추출 상태
  const [sourceDataUrl, setSourceDataUrl] = useState(initialSourceDataUrl);
  const [sourceFileName, setSourceFileName] = useState("scene-source.png");
  const [sourceSize, setSourceSize] = useState<{ readonly width: number; readonly height: number }>({ width: 512, height: 512 });
  const [propName, setPropName] = useState("추출 소품");
  const [propRole, setPropRole] = useState<ExtractedPropRole>("serial-prop");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractStage, setExtractStage] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedPropResult | null>(null);

  // 같은 저장소로 돌아와도 새 조회가 끝나기 전에는 이전 소재를 복구하거나 내보내지 않는다.
  const stores = useMemo(() => ({ stampStore, locationStore, poseStore, serialStore }),
    [stampStore, locationStore, poseStore, serialStore]);
  const activeStores = useRef<typeof stores | null>(null);
  useLayoutEffect(() => {
    activeStores.current = stores;
    return () => { if (activeStores.current === stores) activeStores.current = null; };
  }, [stores]);
  const ownsStoreCompletion = () => activeStores.current === stores;
  const [loadedStores, setLoadedStores] = useState<typeof stores | null>(null);
  const [savedStamps, setStamps] = useState<readonly ExtractedPropResult[]>([]);
  const [savedLocations, setLocations] = useState<readonly RecurringLocationRecord[]>([]);
  const [savedPoses, setPoses] = useState<readonly UserPosePresetRecord[]>([]);
  const [savedBackgrounds, setSerialBgAssets] = useState<readonly SerialReverseAssetMetadata[]>([]);
  const storesReady = loadedStores === stores;
  const stamps = storesReady ? savedStamps : EMPTY_ASSETS;
  const locations = storesReady ? savedLocations : EMPTY_ASSETS;
  const poses = storesReady ? savedPoses : EMPTY_ASSETS;
  const serialBgAssets = storesReady ? savedBackgrounds : EMPTY_ASSETS;

  // 로케이션 뱅크 입력 상태
  const [locName, setLocName] = useState("");
  const [locEpisodes, setLocEpisodes] = useState("");
  const [locLighting, setLocLighting] = useState("");
  const [locPalette, setLocPalette] = useState("");
  const [locSceneRef, setLocSceneRef] = useState("");
  const [locImportJson, setLocImportJson] = useState("");

  // 인계 키트 ZIP 상태
  const [workTitle, setWorkTitle] = useState(initialWorkTitle);
  const [episodeRange, setEpisodeRange] = useState("1~10화");
  const [worldviewMd, setWorldviewMd] = useState(initialWorldviewMarkdown);
  const [bundleMode, setBundleMode] = useState<ExportRightsGateMode>("commercial");
  const [backupAck, setBackupAck] = useState(false);
  const [bundlingOwner, setBundlingOwner] = useState<typeof stores | null>(null);
  const bundling = bundlingOwner === stores;

  useEffect(() => {
    let current = true;
    void Promise.all([
      listExtractedPropStamps(stores.stampStore).catch(() => []),
      listRecurringLocations(stores.locationStore).catch(() => []),
      listUserPosePresets(stores.poseStore).catch(() => []),
      listSerialReverseAssetMetadata("serial-bg", stores.serialStore).catch(() => []),
    ]).then(([nextStamps, nextLocations, nextPoses, nextBg]) => {
      if (!current) return;
      setLoadedStores(stores);
      setStamps(nextStamps);
      setLocations(nextLocations);
      setPoses(nextPoses);
      setSerialBgAssets(nextBg);
    });
    return () => { current = false; };
  }, [stores]);

  const kitInput = useMemo(
    () => ({
      workTitle,
      episodeRange,
      mode: bundleMode,
      personalBackupAcknowledged: backupAck,
      stamps,
      locations,
      poses: poses.map((preset) => ({ preset })),
      worldviewMarkdown: worldviewMd.trim() || null,
      auditStorage,
    }),
    [auditStorage, backupAck, bundleMode, episodeRange, locations, poses, stamps, workTitle, worldviewMd],
  );
  const kitPlan = useMemo(() => buildReverseAssetKitPlan(kitInput), [kitInput]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setExtracted(null);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) return;
      setSourceDataUrl(result);
      setSourceFileName(file.name);
      if (typeof Image !== "undefined") {
        const img = new Image();
        img.onload = () => {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setSourceSize({ width: img.naturalWidth, height: img.naturalHeight });
          }
        };
        img.src = result;
      }
      setStatus("원본 그림을 불러왔어요. 권리 확인 후 추출할 물체를 클릭해 주세요.");
    };
    reader.readAsDataURL(file);
  }

  async function handleImageClick(event: MouseEvent<HTMLButtonElement>): Promise<void> {
    if (!sourceDataUrl || extractBusy) return;
    setErrorMsg(null);
    if (!rightsConfirmed) {
      setErrorMsg("직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 체크해 주세요.");
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const ratioX = rect.width > 0 ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) : 0.5;
    const ratioY = rect.height > 0 ? Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) : 0.5;
    const point = {
      x: Math.round(ratioX * sourceSize.width),
      y: Math.round(ratioY * sourceSize.height),
    };
    setExtractBusy(true);
    setExtractStage("validating");
    try {
      const sourceRights = await buildConfirmedPanelImportRightsForDataUrl({
        confirmed: rightsConfirmed,
        dataUrl: sourceDataUrl,
        fileName: sourceFileName,
        width: sourceSize.width,
        height: sourceSize.height,
        note: "SlimSAM 온디바이스 역추출 자기 확인",
      });
      const result = await extractPropWithSlimSam(
        {
          sourceDataUrl,
          fileName: sourceFileName,
          name: propName,
          role: propRole,
          point,
          sourceRights,
          onProgress: (stage) => setExtractStage(stage),
        },
        extractDeps,
      );
      setExtracted(result);
      setStatus(PROGRESS_LABELS.done ?? null);
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "소품을 추출하지 못했어요.");
      setExtractStage(null);
    } finally {
      setExtractBusy(false);
    }
  }

  async function handleSaveStamp(): Promise<void> {
    if (!extracted || !storesReady || !ownsStoreCompletion()) return;
    setErrorMsg(null);
    try {
      const saved = await saveExtractedPropStamp(extracted, { store: stampStore, serialStore });
      if (!ownsStoreCompletion()) return;
      setStamps((prev) => [saved, ...prev.filter((item) => item.stampId !== saved.stampId)]);
      onStampSaved?.(saved);
      setStatus(`"${saved.name}" 스탬프를 내 추출 스탬프함에 저장했어요.`);
    } catch (cause) {
      if (ownsStoreCompletion()) setErrorMsg(cause instanceof Error ? cause.message : "스탬프를 저장하지 못했어요.");
    }
  }

  function handleSendToPoser(): void {
    if (!extracted || typeof window === "undefined") return;
    setErrorMsg(null);
    try {
      const staged = stageRefPoseOverlay(window.sessionStorage, {
        name: extracted.name,
        pngDataUrl: extracted.dataUrl,
        width: extracted.width,
        height: extracted.height,
        contentHash: extracted.contentHash,
        sourceRights: extracted.sourceRights,
      });
      setStatus("5분 동안 유효한 배경 참고 오버레이를 준비했어요.");
      if (onOpenPoserHref) onOpenPoserHref(staged.href);
      else window.location.assign(staged.href);
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "포저 참고 오버레이를 만들지 못했어요.");
    }
  }

  async function handleAddLocation(): Promise<void> {
    if (!storesReady || !ownsStoreCompletion()) return;
    setErrorMsg(null);
    try {
      const appearances = locEpisodes
        .split(/[,\s]+/u)
        .map((token) => Number.parseInt(token, 10))
        .filter((n) => Number.isSafeInteger(n) && n > 0);
      const paletteHex = locPalette
        .split(/[,\s]+/u)
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = await upsertRecurringLocation(
        {
          nameKo: locName,
          appearances,
          lightingNote: locLighting,
          paletteHex,
          bg3dSceneRef: locSceneRef || undefined,
        },
        locationStore,
      );
      if (!ownsStoreCompletion()) return;
      setLocations((prev) => [saved, ...prev.filter((item) => item.locationId !== saved.locationId)]);
      setLocName("");
      setLocEpisodes("");
      setLocLighting("");
      setLocPalette("");
      setLocSceneRef("");
      setStatus(`"${saved.nameKo}" 장소를 로케이션 뱅크에 저장했어요.`);
    } catch (cause) {
      if (ownsStoreCompletion()) setErrorMsg(cause instanceof Error ? cause.message : "장소를 저장하지 못했어요.");
    }
  }

  async function handleImportLocations(): Promise<void> {
    if (!storesReady || !ownsStoreCompletion()) return;
    setErrorMsg(null);
    try {
      const entries = parseLocationFrequencyJson(locImportJson);
      const next = await persistImportedLocationsFromReverseWorldview(entries, {
        serialBgAssets,
        store: locationStore,
      });
      if (!ownsStoreCompletion()) return;
      setLocations(next);
      setLocImportJson("");
      setStatus(`역세계관 로케이션 ${entries.filter((e) => e.kind === "location").length}건을 병합했어요.`);
    } catch (cause) {
      if (ownsStoreCompletion()) setErrorMsg(cause instanceof Error ? cause.message : "로케이션 빈도표를 불러오지 못했어요.");
    }
  }

  async function handleDownloadBundle(): Promise<void> {
    if (!storesReady || !ownsStoreCompletion() || bundling || !kitPlan.gate.canExport) return;
    setErrorMsg(null);
    setBundlingOwner(stores);
    try {
      const result = await bundleReverseAssetKitZip(kitInput);
      if (!ownsStoreCompletion()) return;
      const buffer = new ArrayBuffer(result.zipBytes.byteLength);
      new Uint8Array(buffer).set(result.zipBytes);
      const blob = new Blob([buffer], { type: "application/zip" });
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = result.fileName;
        link.click();
        URL.revokeObjectURL(url);
      }
      setStatus(`"${result.fileName}"(${result.fileCount}개 파일 · ${formatBytes(result.totalBytes)})을 만들었어요.`);
    } catch (cause) {
      if (ownsStoreCompletion()) setErrorMsg(cause instanceof Error ? cause.message : "인계 키트 ZIP을 만들지 못했어요.");
    } finally {
      setBundlingOwner(owner => owner === stores ? null : owner);
    }
  }

  return (
    <section
      aria-label="작품 역자산 키트"
      data-testid="studio-reverse-asset-kit-panel"
      className="space-y-3 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div role="tablist" aria-label="역자산 키트 메뉴" className="grid grid-cols-3 gap-1 border-b border-line pb-2">
        {([
          ["extract", "소품 추출", Scissors],
          ["locations", "로케이션 뱅크", MapPin],
          ["bundle", "인계 키트 ZIP", Package],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
              tab === id ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Icon size={14} aria-hidden />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <StudioSerialPropRegistrationNotice stamps={stamps}
        stampStore={stampStore} serialStore={serialStore} />
      {tab === "extract" ? (
        <div role="tabpanel" aria-label="소품 추출" className="space-y-3">
          <p className="rounded-lg border border-line bg-card px-2.5 py-2 text-xs leading-relaxed text-fg-2">
            {`최초 실행 시 기기 안으로 약 ${SLIMSAM_MODEL_APPROX_MB}MB 모델을 내려받아요(외부 서버 전송 없음 · ₩0).`}
          </p>
          <p data-testid="poser-ref-limitation-notice" className="rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-xs leading-relaxed text-fg">
            {REF_POSE_LIMITATION_NOTICE_KO}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-semibold text-fg-2">소품 이름</span>
              <input type="text" value={propName} onChange={(e) => setPropName(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-fg-2">추출 역할</span>
              <select value={propRole} onChange={(e) => setPropRole(e.target.value as ExtractedPropRole)}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none">
                <option value="serial-prop">소품 스탬프</option>
                <option value="pose-ref">포저 참고 이미지</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-fg-2">명장면 이미지(PNG/JPEG/WebP, 4096² 이하)</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void handleFileChange(e)}
              className="min-h-11 w-full rounded-lg border border-line bg-card px-2 py-2 text-xs text-fg-2" />
          </label>
          <label htmlFor={rightsId} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-medium text-fg">
            <input id={rightsId} type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-accent" />
            <span>{PANEL_IMPORT_RIGHTS_STATEMENT_KO}</span>
          </label>
          {sourceDataUrl ? (
            <button
              type="button"
              data-testid="reverse-kit-extract-canvas"
              disabled={extractBusy}
              onClick={(e) => void handleImageClick(e)}
              aria-label="원본 그림에서 추출할 소품 위치 클릭"
              className="relative block w-full overflow-hidden rounded-lg border border-line bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
            >
              <img src={sourceDataUrl} alt="소품 추출 원본" className="max-h-56 w-full object-contain" />
              {extractBusy ? (
                <span role="status" className="absolute inset-0 flex items-center justify-center gap-1.5 bg-panel/85 text-xs font-semibold text-fg">
                  <Loader2 size={15} className="animate-spin" aria-hidden />
                  {PROGRESS_LABELS[extractStage ?? "segmenting"]}
                </span>
              ) : null}
            </button>
          ) : (
            <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-fg-3">
              원고 이미지를 고른 뒤 추출할 소품 위를 한 번 눌러 주세요.
            </p>
          )}
          {extracted ? (
            <div className="space-y-2 border-t border-line pt-3">
              <div className="flex items-start gap-3">
                <img src={extracted.dataUrl} alt={`${extracted.name} 추출 미리보기`} className="size-20 shrink-0 rounded-lg border border-line bg-canvas object-contain" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold text-fg">{extracted.name} ({extracted.width}×{extracted.height}px)</p>
                  <p className="truncate font-mono text-xs text-fg-3">{extracted.contentHash.slice(0, 22)}…</p>
                  <div className="flex flex-wrap gap-1" aria-label="추출 대표 색상">
                    {extracted.palette.map((swatch) => (
                      <span key={swatch.hex} className="inline-flex items-center gap-1 rounded border border-line bg-card px-1.5 py-0.5 text-xs text-fg-2">
                        <span className="size-2.5 rounded-full border border-line" style={{ backgroundColor: swatch.hex }} aria-hidden />
                        {swatch.hex}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => void handleSaveStamp()} disabled={!storesReady}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2">
                  <FolderPlus size={14} aria-hidden />스탬프로 저장
                </button>
                <button type="button" onClick={handleSendToPoser}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised">
                  포저 참고로 보내기
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "locations" ? (
        <div role="tabpanel" aria-label="로케이션 뱅크" className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <input type="text" value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="장소 이름 (예: 학교 옥상)" aria-label="장소 이름"
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            <input type="text" value={locEpisodes} onChange={(e) => setLocEpisodes(e.target.value)} placeholder="등장 회차 (예: 1, 3, 7)" aria-label="등장 회차"
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            <input type="text" value={locLighting} onChange={(e) => setLocLighting(e.target.value)} placeholder="조명 메모 (예: 노을 역광)" aria-label="조명 메모"
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            <input type="text" value={locPalette} onChange={(e) => setLocPalette(e.target.value)} placeholder="팔레트 (#d97757, #2c3e50)" aria-label="팔레트 색상"
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input type="text" value={locSceneRef} onChange={(e) => setLocSceneRef(e.target.value)} placeholder="3D 배경 장면 ID(선택)" aria-label="3D 배경 장면 ID"
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            <button type="button" onClick={() => void handleAddLocation()} disabled={!storesReady}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2">
              장소 저장
            </button>
          </div>
          <div className="space-y-1.5 border-t border-line pt-2.5">
            <textarea rows={2} value={locImportJson} onChange={(e) => setLocImportJson(e.target.value)}
              placeholder="역세계관 분석 JSON의 locations 빈도표를 붙여 넣어 가져와요" aria-label="역세계관 로케이션 JSON"
              className="w-full rounded-lg border border-line bg-card p-2 text-xs text-fg focus:border-accent focus:outline-none" />
            <button type="button" onClick={() => void handleImportLocations()} disabled={!storesReady || !locImportJson.trim()}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-45">
              역세계관 빈도표 가져오기 (배경 자산 자동 연결)
            </button>
          </div>
          <ul className="divide-y divide-line border-t border-line" aria-label="반복 로케이션 목록">
            {locations.length === 0 ? (
              <li className="py-4 text-center text-fg-3">아직 등록된 반복 로케이션이 없어요.</li>
            ) : locations.map((loc) => (
              <li key={loc.locationId} className="flex items-start justify-between gap-2 py-2.5">
                <div className="min-w-0 space-y-1">
                  <p className="font-bold text-fg">
                    {loc.nameKo} <span className="font-normal text-fg-3">({loc.basis === "measured" ? "실측" : loc.basis === "inferred" ? "추정" : "직접"} · {loc.appearanceCount}회)</span>
                  </p>
                  <p className="text-fg-2">회차: {loc.appearances.join(", ") || "미지정"} · 배경 연결 {loc.bgAssetIds.length}건</p>
                  {loc.lightingNote ? <p className="text-fg-3">조명: {loc.lightingNote}</p> : null}
                  <p className="text-fg-3">{loc.sourceRightsSummary}</p>
                </div>
                <button type="button" aria-label={`${loc.nameKo} 삭제`} onClick={async () => {
                  if (!storesReady || !ownsStoreCompletion()) return;
                  try {
                    await deleteRecurringLocation(loc.locationId, locationStore);
                    if (ownsStoreCompletion()) setLocations((prev) => prev.filter((item) => item.locationId !== loc.locationId));
                  } catch (cause) {
                    if (ownsStoreCompletion()) setErrorMsg(cause instanceof Error ? cause.message : "장소를 삭제하지 못했어요.");
                  }
                }} className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2 hover:bg-raised hover:text-bad">
                  <Trash2 size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {tab === "bundle" ? (
        <div role="tabpanel" aria-label="인계 키트 ZIP" className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-semibold text-fg-2">작품명</span>
              <input type="text" value={workTitle} onChange={(e) => setWorkTitle(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-fg-2">회차 범위</span>
              <input type="text" value={episodeRange} onChange={(e) => setEpisodeRange(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            </label>
          </div>
          <div role="group" aria-label="인계 키트 용도" className="grid grid-cols-2 gap-1.5">
            {([["commercial", "상업 출고 점검"], ["personal-backup", "개인 백업·내부 인계"]] as const).map(([mode, label]) => (
              <button key={mode} type="button" aria-pressed={bundleMode === mode}
                onClick={() => { setBundleMode(mode); setBackupAck(false); }}
                className={cn(
                  "min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors",
                  bundleMode === mode ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised",
                )}>
                {label}
              </button>
            ))}
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-y border-line py-2 text-xs">
            <div className="flex justify-between"><dt className="text-fg-3">예상 파일 수</dt><dd className="font-semibold tabular-nums">{kitPlan.estimatedFileCount}개</dd></div>
            <div className="flex justify-between"><dt className="text-fg-3">예상 용량</dt><dd className="font-semibold tabular-nums">{formatBytes(kitPlan.estimatedBytes)}</dd></div>
            <div className="flex justify-between"><dt className="text-fg-3">스탬프 · 포즈</dt><dd className="font-semibold tabular-nums">{stamps.length} · {poses.length}</dd></div>
            <div className="flex justify-between"><dt className="text-fg-3">권리 미확인</dt><dd className="font-semibold tabular-nums">{kitPlan.unverifiedRightsCount}건</dd></div>
          </dl>
          <textarea rows={2} value={worldviewMd} onChange={(e) => setWorldviewMd(e.target.value)}
            placeholder="역세계관 바이블 마크다운(선택 · 입력 시 bible/worldview-summary.md 수록)" aria-label="세계관 바이블 마크다운"
            className="w-full rounded-lg border border-line bg-card p-2 text-xs text-fg focus:border-accent focus:outline-none" />
          <StudioExportRightsGateNotice
            gate={kitPlan.gate}
            personalBackupAcknowledged={backupAck}
            onPersonalBackupAcknowledgeChange={setBackupAck}
          />
          <button
            type="button"
            data-testid="reverse-kit-download-zip"
            disabled={!storesReady || !kitPlan.gate.canExport || bundling}
            onClick={() => void handleDownloadBundle()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {bundling ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Download size={14} aria-hidden />}
            키트 ZIP 내려받기
          </button>
        </div>
      ) : null}

      {errorMsg ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-xs text-bad">{errorMsg}</p> : null}
      {status ? <p role="status" aria-live="polite" className="text-xs font-medium text-accent">{status}</p> : null}
    </section>
  );
}
