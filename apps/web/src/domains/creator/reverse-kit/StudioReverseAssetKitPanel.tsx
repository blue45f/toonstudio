/**
 * 명장면 소품 역추출(SlimSAM 클릭 마스크) · 반복 로케이션 뱅크 · 작품 역자산 인계 키트 ZIP 패널.
 *
 * - `lazyRetry` 전용으로 마운트하여 SlimSAM ONNX(약 14MB), fflate ZIP, SQLite KV 런타임이
 *   스튜디오 진입 번들에 들어가지 않도록 격리한다.
 * - 100% 온디바이스(₩0): 외부 서버 전송 없이 기기 안에서만 추출·저장·ZIP 묶기를 수행한다.
 * - 권리 미확인·자기 확인 역자산은 트랙 L `StudioExportRightsGateNotice` 로 상업 출고를 차단한다.
 */

import { Download, FolderPlus, Layers, Loader2, MapPin, Package, PersonStanding, Scissors } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type ReactElement } from "react";

import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  SERIAL_REVERSE_ASSET_ROLE_LABELS,
  listSerialReverseAssetMetadata,
  type SerialReverseAssetMetadata,
  type SerialReverseAssetWriteDatabase,
} from "../assets/serial-reverse-asset-store";
import { findStudioAssetCandidatesByContentIdentity, canonicalizeStudioAssetContentHash, hashStudioAssetDataUrl } from "../assets/asset-library";
import { StudioExportRightsGateNotice } from "../export/StudioExportRightsGateNotice";
import type { ExportRightsAuditStorage, ExportRightsGateMode } from "../export/studio-export-rights-gate";
import { PANEL_IMPORT_RIGHTS_STATEMENT_KO } from "../panel-detect/panel-import-rights";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  listRecurringLocations,
  type RecurringLocationRecord,
  type RecurringLocationStore,
} from "./recurring-location-bank-store";
import {
  buildReverseAssetKitPlan,
  bundleReverseAssetKitZip,
  type KitRasterAssetInput,
} from "./reverse-asset-kit-bundler";
import {
  extract3dPoseFromCutImage,
  toExtractedPoseMetadata,
  type Extract3dPoseFromCutDeps,
} from "./reverse-cut-pose-extractor";
import type { EpisodeBatchFactoryDeps } from "./reverse-episode-batch-factory";
import {
  SLIMSAM_MODEL_APPROX_MB,
  buildConfirmedPanelImportRightsForDataUrl,
  extractPropWithSlimSam,
  listExtractedPropStamps,
  mapObjectContainClickToSourcePoint,
  saveExtractedPropStamp,
  type ExtractPropDeps,
  type ExtractedPropResult,
  type ExtractedPropRole,
} from "./slimsam-prop-extractor";
import { StudioReverseBatchFactoryTab } from "./StudioReverseBatchFactoryTab";
import { StudioReverseLocationsTab } from "./StudioReverseLocationsTab";
import { StudioSerialPropRegistrationNotice } from "./StudioSerialPropRegistrationNotice";
import {
  REF_POSE_LIMITATION_NOTICE_KO,
  listUserPosePresets,
  stageRefPoseOverlay,
  type UserPosePresetRecord,
  type UserPosePresetStore,
} from "./user-pose-preset-store";

import { cn } from "@/shared/lib/utils";
import { useApp } from "@/shared/lib/store";

export type ReverseAssetKitTab = "extract" | "batch" | "locations" | "bundle";

export interface StudioReverseAssetKitPanelProps {
  readonly initialTab?: ReverseAssetKitTab;
  readonly initialSourceDataUrl?: string;
  readonly initialWorkTitle?: string;
  readonly initialWorldviewMarkdown?: string;
  readonly onStampSaved?: (stamp: ExtractedPropResult) => void;
  readonly onOpenPoserHref?: (href: string) => void;
  readonly onOpenBg3dHref?: (href: string) => void;
  readonly extractDeps?: ExtractPropDeps;
  readonly poseExtractDeps?: Extract3dPoseFromCutDeps;
  readonly batchDeps?: EpisodeBatchFactoryDeps;
  readonly stampStore?: StudioAsyncKeyValueStore;
  readonly locationStore?: RecurringLocationStore;
  readonly poseStore?: UserPosePresetStore;
  readonly serialStore?: SerialReverseAssetWriteDatabase;
  readonly auditStorage?: ExportRightsAuditStorage | null;
}

function serialWriteDbToKvStore(
  db: SerialReverseAssetWriteDatabase | undefined,
): StudioAsyncKeyValueStore | undefined {
  if (!db) return undefined;
  return {
    get: (key) => db.kvGet(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, key),
    set: async (key, value) => {
      const existing = await db.kvGet(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, key);
      await db.kvCompareAndSet(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, key, existing, value);
    },
    delete: async (key) => {
      const existing = await db.kvGet(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, key);
      await db.kvCompareAndSet(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, key, existing, null);
    },
  };
}

const EMPTY_ASSETS: readonly never[] = Object.freeze([]);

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

export function StudioReverseAssetKitPanel({
  initialTab = "extract",
  initialSourceDataUrl = "",
  initialWorkTitle = "내 연재 작품",
  initialWorldviewMarkdown = "",
  onStampSaved,
  onOpenPoserHref,
  onOpenBg3dHref,
  extractDeps,
  poseExtractDeps,
  batchDeps,
  stampStore,
  locationStore,
  poseStore,
  serialStore,
  auditStorage,
}: StudioReverseAssetKitPanelProps): ReactElement {
  const rightsId = useId();
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const sourceGenerationRef = useRef(0);
  const activeExtractionRef = useRef<AbortController | null>(null);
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
  const [poseExtractBusy, setPoseExtractBusy] = useState(false);
  const [extractStage, setExtractStage] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedPropResult | null>(null);

  // 공유 저장 데이터(로케이션 · 스탬프 · 포즈 · 역자산 메타)
  // A previous store's asynchronous completion must not update a new editor context.
  const actorId = useApp((state) => state.userId);
  const authGeneration = useApp((state) => state.authGeneration);
  const stores = useMemo(() => ({ stampStore, locationStore, poseStore, serialStore, actorId, authGeneration }),
    [stampStore, locationStore, poseStore, serialStore, actorId, authGeneration]);
  const activeStores = useRef<typeof stores | null>(null);
  useLayoutEffect(() => {
    activeStores.current = stores;
    return () => { if (activeStores.current === stores) activeStores.current = null; };
  }, [stores]);
  const ownsStoreCompletion = () => {
    const auth = useApp.getState();
    return activeStores.current === stores && auth.userId === actorId && auth.authGeneration === authGeneration;
  };
  const [loadedStores, setLoadedStores] = useState<typeof stores | null>(null);
  const [savedStamps, setStamps] = useState<readonly ExtractedPropResult[]>([]);
  const [savedLocations, setLocations] = useState<readonly RecurringLocationRecord[]>([]);
  const [savedPoses, setPoses] = useState<readonly UserPosePresetRecord[]>([]);
  const [savedSerialAssets, setSerialAssets] = useState<readonly SerialReverseAssetMetadata[]>([]);
  const storesReady = loadedStores === stores;
  const stamps = storesReady ? savedStamps : EMPTY_ASSETS;
  const locations = storesReady ? savedLocations : EMPTY_ASSETS;
  const poses = storesReady ? savedPoses : EMPTY_ASSETS;
  const serialAssets = storesReady ? savedSerialAssets : EMPTY_ASSETS;
  const serialBgAssets = useMemo(() => serialAssets.filter((record) => record.role === "serial-bg"), [serialAssets]);
  const libraryRecords = useMemo(() => serialAssets.filter((record) => !stamps.some((stamp) => stamp.stampId === record.assetId)), [serialAssets, stamps]);
  const [selection, setSelection] = useState<{ readonly owner: typeof stores; readonly records: readonly { metadata: SerialReverseAssetMetadata; asset: KitRasterAssetInput }[] } | null>(null);
  const selectedAssets = selection?.owner === stores ? selection.records : EMPTY_ASSETS;
  const [selectingOwner, setSelectingOwner] = useState<typeof stores | null>(null);
  const selecting = selectingOwner === stores;

  const serialNoticeStore = useMemo<(StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase) | undefined>(() => {
    const kv = serialWriteDbToKvStore(serialStore);
    if (!serialStore || !kv) return undefined;
    return {
      ...kv,
      kvGet: (namespace, key) => serialStore.kvGet(namespace, key),
      kvCompareAndSet: (namespace, key, expected, next) =>
        serialStore.kvCompareAndSet(namespace, key, expected, next),
    };
  }, [serialStore]);

  // 인계 키트 ZIP 상태
  const [workTitle, setWorkTitle] = useState(initialWorkTitle);
  const [episodeRange, setEpisodeRange] = useState("1~10화");
  const [worldviewMd, setWorldviewMd] = useState(initialWorldviewMarkdown);
  const [bundleMode, setBundleMode] = useState<ExportRightsGateMode>("commercial");
  const [acknowledgement, setAcknowledgement] = useState<{ owner: typeof stores; value: boolean } | null>(null);
  const backupAck = acknowledgement?.owner === stores && acknowledgement.value;
  const setBackupAck = (value: boolean) => setAcknowledgement({ owner: stores, value });
  const [bundlingOwner, setBundlingOwner] = useState<typeof stores | null>(null);
  const bundling = bundlingOwner === stores;

  const reloadStores = useCallback(async (isCurrent: () => boolean = () => true) => {
    const [nextStamps, nextLocations, nextPoses, nextBg] = await Promise.all([
      listExtractedPropStamps(stampStore).catch(() => []),
      listRecurringLocations(locationStore).catch(() => []),
      listUserPosePresets(poseStore).catch(() => []),
      listSerialReverseAssetMetadata(undefined, serialWriteDbToKvStore(serialStore)).catch(() => []),
    ]);
    if (!isCurrent() || activeStores.current !== stores) return;
    setLoadedStores(stores);
    setStamps(nextStamps);
    setLocations(nextLocations);
    setPoses(nextPoses);
    setSerialAssets(nextBg);
  }, [locationStore, poseStore, serialStore, stampStore, stores]);

  useEffect(() => {
    let current = true;
    void reloadStores(() => current);
    return () => { current = false; };
  }, [reloadStores]);

  const kitInput = useMemo(
    () => ({
      workTitle,
      episodeRange,
      mode: bundleMode,
      personalBackupAcknowledged: backupAck,
      stamps,
      assets: selectedAssets.map(({ asset }) => asset),
      locations,
      poses: poses.map((preset) => ({ preset })),
      worldviewMarkdown: worldviewMd.trim() || null,
      auditStorage,
    }),
    [auditStorage, backupAck, bundleMode, episodeRange, locations, poses, selectedAssets, stamps, workTitle, worldviewMd],
  );
  const kitPlan = useMemo(() => buildReverseAssetKitPlan(kitInput), [kitInput]);

  useEffect(() => () => {
    sourceGenerationRef.current += 1;
    activeExtractionRef.current?.abort();
    activeExtractionRef.current = null;
  }, []);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    const generation = ++sourceGenerationRef.current;
    activeExtractionRef.current?.abort();
    activeExtractionRef.current = null;
    setErrorMsg(null);
    setRightsConfirmed(false);
    setExtracted(null);
    setSourceDataUrl("");
    setExtractBusy(false);
    setPoseExtractBusy(false);
    setExtractStage(null);
    setStatus("원본 그림을 불러오고 있어요.");
    const fail = () => {
      if (sourceGenerationRef.current !== generation) return;
      setStatus(null);
      setErrorMsg("원본 그림을 불러오지 못했어요.");
    };
    const reader = new FileReader();
    reader.onerror = fail;
    reader.onload = () => {
      if (sourceGenerationRef.current !== generation) return;
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result || typeof Image === "undefined") { fail(); return; }
      const img = new Image();
      img.onerror = fail;
      img.onload = () => {
        if (sourceGenerationRef.current !== generation) return;
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) { fail(); return; }
        setSourceDataUrl(result);
        setSourceFileName(file.name);
        setSourceSize({ width: img.naturalWidth, height: img.naturalHeight });
        setStatus("원본 그림을 불러왔어요. 권리 확인 후 추출할 물체를 클릭해 주세요.");
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  }

  async function handlePreviewClick(event: MouseEvent<HTMLButtonElement>): Promise<void> {
    if (!sourceDataUrl || extractBusy || poseExtractBusy || activeExtractionRef.current) return;
    setErrorMsg(null);
    if (!rightsConfirmed) {
      setErrorMsg("직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 체크해 주세요.");
      return;
    }
    const imgRect = previewImgRef.current?.getBoundingClientRect();
    const btnRect = event.currentTarget.getBoundingClientRect();
    const activeRect = imgRect && imgRect.width > 0 && imgRect.height > 0 ? imgRect : btnRect;
    const point = mapObjectContainClickToSourcePoint(event.clientX, event.clientY, activeRect, sourceSize);
    if (!point) {
      setStatus("이미지 바깥 여백을 눌렀어요. 그림 안의 물체 위를 눌러 주세요.");
      return;
    }
    const generation = sourceGenerationRef.current;
    const controller = new AbortController();
    activeExtractionRef.current = controller;
    const isCurrent = () => sourceGenerationRef.current === generation && activeExtractionRef.current === controller;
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
      if (!isCurrent()) return;
      const result = await extractPropWithSlimSam(
        {
          sourceDataUrl,
          fileName: sourceFileName,
          name: propName,
          role: propRole,
          point,
          sourceRights,
          signal: controller.signal,
          onProgress: (stage) => { if (isCurrent()) setExtractStage(stage); },
        },
        extractDeps,
      );
      if (!isCurrent()) return;
      setExtracted(result);
      setStatus(PROGRESS_LABELS.done ?? null);
    } catch (cause) {
      if (isCurrent()) {
        setErrorMsg(cause instanceof Error ? cause.message : "소품을 추출하지 못했어요.");
        setExtractStage(null);
      }
    } finally {
      if (isCurrent()) {
        activeExtractionRef.current = null;
        setExtractBusy(false);
      }
    }
  }

  async function handleAutoExtract3dPoseToPoser(): Promise<void> {
    if (poseExtractBusy || extractBusy || activeExtractionRef.current || typeof window === "undefined") return;
    const targetDataUrl = extracted?.dataUrl ?? sourceDataUrl;
    if (!targetDataUrl) return;
    setErrorMsg(null);
    if (!extracted && !rightsConfirmed) {
      setErrorMsg("직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 체크해 주세요.");
      return;
    }
    const generation = sourceGenerationRef.current;
    const controller = new AbortController();
    activeExtractionRef.current = controller;
    const isCurrent = () => sourceGenerationRef.current === generation && activeExtractionRef.current === controller;
    setPoseExtractBusy(true);
    setStatus("기기 안에서 MediaPipe로 3D 포즈·손·표정을 추출하고 있어요…");
    try {
      const sourceRights = extracted?.sourceRights ?? await buildConfirmedPanelImportRightsForDataUrl({
        confirmed: rightsConfirmed,
        dataUrl: targetDataUrl,
        fileName: sourceFileName,
        width: sourceSize.width,
        height: sourceSize.height,
        note: "온디바이스 3D 포즈 자동 추출 자기 확인",
      });
      if (!isCurrent()) return;
      const poseResult = await extract3dPoseFromCutImage(
        { sourceDataUrl: targetDataUrl, sourceRights, signal: controller.signal },
        poseExtractDeps,
      );
      if (!isCurrent()) return;
      const extractedPose = toExtractedPoseMetadata(poseResult);
      const staged = stageRefPoseOverlay({
        name: extracted?.name ?? (propName.trim() || "자동 추출 포즈"),
        pngDataUrl: targetDataUrl,
        width: extracted?.width ?? sourceSize.width,
        height: extracted?.height ?? sourceSize.height,
        contentHash: extracted?.contentHash ?? `sha256:${sourceRights.source.sha256}`,
        sourceRights,
        extractedPose,
      });
      setStatus(poseResult.reasonKo);
      if (onOpenPoserHref) onOpenPoserHref(staged.href);
      else window.location.assign(staged.href);
    } catch (cause) {
      if (isCurrent()) setErrorMsg(cause instanceof Error ? cause.message : "3D 포즈를 추출하지 못했어요.");
    } finally {
      if (isCurrent()) {
        activeExtractionRef.current = null;
        setPoseExtractBusy(false);
      }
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
      if (ownsStoreCompletion()) {
        setErrorMsg(cause instanceof Error ? cause.message : "스탬프를 저장하지 못했어요.");
        void reloadStores();
      }
    }
  }

  function handleSendToPoser(): void {
    if (!extracted || typeof window === "undefined") return;
    setErrorMsg(null);
    try {
      const staged = stageRefPoseOverlay({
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

  async function toggleKitRaster(record: SerialReverseAssetMetadata): Promise<void> {
    if (!storesReady || !ownsStoreCompletion() || selecting || bundling) return;
    if (selectedAssets.some(({ metadata }) => metadata.assetId === record.assetId)) {
      setSelection({ owner: stores, records: selectedAssets.filter(({ metadata }) => metadata.assetId !== record.assetId) });
      setBackupAck(false);
      return;
    }
    setSelectingOwner(stores);
    setErrorMsg(null);
    try {
      const candidates = await findStudioAssetCandidatesByContentIdentity({ assetId: record.assetId, contentHash: record.contentHash });
      if (!ownsStoreCompletion()) return;
      const exact = candidates.find((candidate) => candidate.id === record.assetId
        && canonicalizeStudioAssetContentHash(candidate.contentHash) === record.contentHash);
      if (!exact || !/^data:image\/(?:png|jpeg|webp);base64,/iu.test(exact.dataUrl)
        || await hashStudioAssetDataUrl(exact.dataUrl) !== record.contentHash) {
        throw new Error("소재 원본과 저장된 콘텐츠 지문이 일치하지 않아요. 키트에 넣지 않았어요.");
      }
      if (!ownsStoreCompletion()) return;
      setSelection({ owner: stores, records: [...selectedAssets, {
        metadata: record,
        asset: { assetId: record.assetId, name: record.name, role: record.role, dataUrl: exact.dataUrl,
          contentHash: record.contentHash, sourceRights: record.sourceRights, ...(record.aiProvenance ? { aiProvenance: record.aiProvenance } : {}),
          episode: record.episode, paletteHex: record.palette, tags: record.tags },
      }] });
      setBackupAck(false);
    } catch (cause) {
      if (ownsStoreCompletion()) setErrorMsg(cause instanceof Error ? cause.message : "소재를 읽지 못했어요.");
    } finally {
      setSelectingOwner((owner) => owner === stores ? null : owner);
    }
  }

  async function handleDownloadBundle(): Promise<void> {
    if (!storesReady || !ownsStoreCompletion() || selecting || bundling || !kitPlan.gate.canExport) return;
    setErrorMsg(null);
    setBundlingOwner(stores);
    try {
      if (selectedAssets.length) {
        const latest = await listSerialReverseAssetMetadata(undefined, serialWriteDbToKvStore(serialStore));
        if (!ownsStoreCompletion()) return;
        const currentById = new Map(latest.map(record => [record.assetId, JSON.stringify(record)]));
        const retained = selectedAssets.filter(({ metadata }) => currentById.get(metadata.assetId) === JSON.stringify(metadata));
        if (retained.length !== selectedAssets.length) {
          // Refresh the visible choices as well as the selection so a retry does not reuse stale metadata.
          setSerialAssets(latest);
          setSelection({ owner: stores, records: retained });
          setBackupAck(false);
          throw new Error("선택한 소재의 출처 기록이 변경됐어요. 변경된 소재만 다시 선택해 주세요.");
        }
      }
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
      <div role="tablist" aria-label="역자산 키트 메뉴" className="grid grid-cols-2 gap-1 border-b border-line pb-2 sm:grid-cols-4">
        {([
          ["extract", "소품 추출", Scissors],
          ["batch", "회차 일괄 분해", Layers],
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

      <StudioSerialPropRegistrationNotice
        stamps={stamps}
        stampStore={stampStore}
        serialStore={serialNoticeStore}
      />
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
            <input type="file" accept="image/png,image/jpeg,image/webp" data-testid="reverse-kit-source-file-input" onChange={(e) => void handleFileChange(e)}
              className="min-h-11 w-full rounded-lg border border-line bg-card px-2 py-2 text-xs text-fg-2" />
          </label>
          <label htmlFor={rightsId} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-medium text-fg">
            <input id={rightsId} type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-accent" />
            <span>{PANEL_IMPORT_RIGHTS_STATEMENT_KO}</span>
          </label>
          {sourceDataUrl ? (
            <>
              <button
                type="button"
                data-testid="reverse-kit-extract-canvas"
                disabled={extractBusy || poseExtractBusy}
                onClick={(e) => void handlePreviewClick(e)}
                aria-label="원본 그림에서 추출할 소품 위치 클릭"
                className="relative block w-full overflow-hidden rounded-lg border border-line bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
              >
                <img ref={previewImgRef} src={sourceDataUrl} alt="소품 추출 원본" className="max-h-56 w-full object-contain" />
                {extractBusy ? (
                  <span role="status" className="absolute inset-0 flex items-center justify-center gap-1.5 bg-panel/85 text-xs font-semibold text-fg">
                    <Loader2 size={15} className="animate-spin" aria-hidden />
                    {PROGRESS_LABELS[extractStage ?? "segmenting"]}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                data-testid="reverse-kit-auto-extract-pose"
                disabled={poseExtractBusy || extractBusy}
                onClick={() => void handleAutoExtract3dPoseToPoser()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent disabled:opacity-50"
              >
                {poseExtractBusy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <PersonStanding size={14} aria-hidden />}
                3D 포즈 자동 추출 → 포저 열기
              </button>
            </>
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

      {tab === "batch" ? (
        <StudioReverseBatchFactoryTab
          serialStore={serialStore}
          locationStore={locationStore}
          batchDeps={batchDeps}
          onBatchSaved={() => { if (ownsStoreCompletion()) void reloadStores(); }}
          onOpenBg3dHref={onOpenBg3dHref}
          onStatusMessage={(message) => { if (ownsStoreCompletion()) setStatus(message); }}
          onErrorMessage={(message) => { if (ownsStoreCompletion()) setErrorMsg(message); }}
        />
      ) : null}

      {tab === "locations" ? (
        <StudioReverseLocationsTab
          locations={locations}
          serialBgAssets={serialBgAssets}
          locationStore={locationStore}
          onLocationsChange={(next) => { if (ownsStoreCompletion()) setLocations(next); }}
          onOpenBg3dHref={onOpenBg3dHref}
          onStatusMessage={(message) => { if (ownsStoreCompletion()) setStatus(message); }}
          onErrorMessage={(message) => { if (ownsStoreCompletion()) setErrorMsg(message); }}
        />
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
          <section aria-label="키트에 포함할 저장 소재" className="rounded-lg border border-line p-2">
            <h3 className="text-xs font-semibold">저장 소재 선택 ({selectedAssets.length}개)</h3>
            <p className="mt-1 text-xs text-fg-2">선택한 소재만 원본 지문을 검증해 담아요. 스탬프는 기존 목록에서 포함돼요.</p>
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {libraryRecords.map((record) => (
                <button key={record.assetId} type="button" aria-label={`키트 소재 ${record.name}`}
                  aria-pressed={selectedAssets.some(({ metadata }) => metadata.assetId === record.assetId)}
                  disabled={selecting || bundling} onClick={() => void toggleKitRaster(record)}
                  className="min-h-11 w-full rounded-lg border border-line px-2 text-left text-xs disabled:opacity-45">
                  {record.name} · {SERIAL_REVERSE_ASSET_ROLE_LABELS[record.role]} · {record.episode || "회차 미지정"}
                </button>
              ))}
            </div>
            {selecting ? <p role="status" className="text-xs text-fg-2">선택한 소재의 원본 지문을 확인 중이에요.</p> : null}
          </section>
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
            disabled={!storesReady || selecting || !kitPlan.gate.canExport || bundling}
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
