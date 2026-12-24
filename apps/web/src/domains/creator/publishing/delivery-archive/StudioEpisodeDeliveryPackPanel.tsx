/**
 * 납품 목록 패널. 원고를 몇 조각으로 나눌지 셈한 계획과 작가가 적은 소재 목록을 파일로 받는다.
 *
 * 그림은 담지 않는다. 그림은 편집기의 내보내기가 저장한다. 크기는 문서를 만들 때 정한 값에서
 * 시작하므로, 페이지를 늘린 원고는 작가가 이어 붙인 세로 길이를 직접 적어야 맞는다.
 */

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FileJson2,
  FileText,
  Scissors,
  ShieldAlert,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { readStudioProjectLibrary } from "../../project/project-library-reader";
import { useStudioProjectDocuments } from "../../studio-shell/useStudioProjectDocuments";
import { useStudioProjectWorkspace } from "../../studio-shell/useStudioProjectWorkspace";
import {
  buildEpisodeDeliveryPack,
  createEpisodeDeliveryPackZip,
  DELIVERY_MANIFEST_PATH,
  MATERIAL_LIST_PATH,
} from "./delivery-pack-bundler";
import { DeliveryRightsBomSection } from "./DeliveryRightsBomSection";
import {
  DeliverySlicePreviewSection,
  type EditableProtectedZone,
} from "./DeliverySlicePreviewSection";
import {
  DELIVERY_IMAGE_FORMATS,
  DELIVERY_PLATFORM_IDS,
  DELIVERY_PLATFORM_SPECS,
  type DeliveryImageFormat,
  type DeliveryPlatformId,
} from "./platform-delivery-specs";
import {
  mapWorkspaceDiagnosticAssetsToDeliveryBom,
  type DeliveryRightsBomAsset,
} from "./rights-bom-validator";
import type { DeliveryProtectedZone, EpisodeSliceInput } from "./safe-slice-planner";

export interface DeliveryPackDownloadPayload {
  readonly fileName: string;
  readonly content: string | Uint8Array;
  readonly mimeType: string;
}

export interface StudioEpisodeDeliveryPackPanelProps {
  readonly projectId: string;
  readonly locale: "ko" | "en";
  readonly generatedAt?: string;
  readonly onDownloadFile?: (payload: DeliveryPackDownloadPayload) => void;
}

const INPUT_CLASS =
  "mt-1 min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function triggerBrowserDownload(payload: DeliveryPackDownloadPayload): void {
  if (typeof window === "undefined") return;
  const blobPart: BlobPart =
    typeof payload.content === "string" ? payload.content : new Uint8Array(payload.content);
  const blob = new Blob([blobPart], { type: payload.mimeType });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = payload.fileName;
  anchor.rel = "noopener";
  anchor.click();
  URL.revokeObjectURL(href);
}

function readSeriesTitle(projectId: string): string {
  if (typeof window === "undefined") return "";
  try {
    return (
      readStudioProjectLibrary(window.localStorage).projects.find((item) => item.id === projectId)
        ?.title ?? ""
    );
  } catch {
    return "";
  }
}

function formatMbLabel(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function parsePositiveInt(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function StudioEpisodeDeliveryPackPanel({
  projectId,
  locale,
  generatedAt,
  onDownloadFile,
}: StudioEpisodeDeliveryPackPanelProps) {
  const bt = useBilingual("StudioEpisodeDeliveryPackPanel");
  const headingId = useId();
  const workspace = useStudioProjectWorkspace(projectId, locale);
  const documents = useStudioProjectDocuments(projectId, locale, "active");

  const [seriesTitle, setSeriesTitle] = useState<string>(() => readSeriesTitle(projectId));
  const [authorName, setAuthorName] = useState<string>("");
  const [platformId, setPlatformId] = useState<DeliveryPlatformId>("naver_webtoon");
  const [format, setFormat] = useState<DeliveryImageFormat>("jpg");
  const [episodeNumber, setEpisodeNumber] = useState<number>(1);
  const [customWidthPx, setCustomWidthPx] = useState<number | null>(null);
  const [customHeightPx, setCustomHeightPx] = useState<number | null>(null);

  const [protectedZones, setProtectedZones] = useState<readonly EditableProtectedZone[]>([]);
  const [customAssets, setCustomAssets] = useState<readonly DeliveryRightsBomAsset[]>([]);
  const [assetOverrides, setAssetOverrides] = useState<
    Readonly<
      Record<
        string,
        Partial<Pick<DeliveryRightsBomAsset, "licenseStatus" | "licenseCode" | "attributionText">>
      >
    >
  >({});

  const [defaultGeneratedAt] = useState<string>(() => new Date().toISOString());
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const webtoonDocs = useMemo(
    () =>
      documents.documents
        .filter(
          (doc) =>
            (doc.kind === "webtoon" || doc.defaultWorkspace === "comic") &&
            doc.width !== null &&
            doc.height !== null &&
            doc.width > 0 &&
            doc.height > 0,
        )
        .sort(
          (left, right) =>
            Date.parse(left.createdAt) - Date.parse(right.createdAt) ||
            left.title.localeCompare(right.title) ||
            left.id.localeCompare(right.id),
        ),
    [documents.documents],
  );

  const activeSourceWidth = customWidthPx ?? webtoonDocs[0]?.width ?? 800;
  const activeSourceHeight = customHeightPx ?? webtoonDocs[0]?.height ?? 4800;

  const episodesInput = useMemo<readonly EpisodeSliceInput[]>(() => {
    const zoneInputs: readonly DeliveryProtectedZone[] = protectedZones.map((zone) => ({
      id: zone.id,
      kind: zone.kind,
      topY: zone.topY,
      bottomY: zone.bottomY,
    }));

    if (webtoonDocs.length > 1 && customWidthPx === null && customHeightPx === null) {
      return webtoonDocs.map((doc, idx) => ({
        episodeNumber: episodeNumber + idx,
        episodeTitle: doc.title,
        sourceWidthPx: doc.width ?? 800,
        sourceHeightPx: doc.height ?? 4800,
        protectedZones: idx === 0 ? zoneInputs : [],
      }));
    }

    return [
      {
        episodeNumber,
        episodeTitle: webtoonDocs[0]?.title ?? `${episodeNumber}화`,
        sourceWidthPx: activeSourceWidth,
        sourceHeightPx: activeSourceHeight,
        protectedZones: zoneInputs,
      },
    ];
  }, [
    activeSourceHeight,
    activeSourceWidth,
    customHeightPx,
    customWidthPx,
    episodeNumber,
    protectedZones,
    webtoonDocs,
  ]);

  const customAssetIds = useMemo(
    () => new Set(customAssets.map((item) => item.id)),
    [customAssets],
  );

  const combinedAssets = useMemo<readonly DeliveryRightsBomAsset[]>(() => {
    const workspaceAssets = mapWorkspaceDiagnosticAssetsToDeliveryBom(workspace.state?.assets ?? []);
    return [...workspaceAssets, ...customAssets].map((asset) => {
      const override = assetOverrides[asset.id];
      if (!override) return asset;
      const nextStatus = override.licenseStatus ?? asset.licenseStatus;
      return {
        ...asset,
        licenseStatus: nextStatus,
        licenseCode: override.licenseCode ?? asset.licenseCode,
        requiresAttribution:
          nextStatus === "commercial-attribution" ? true : asset.requiresAttribution,
        attributionText:
          override.attributionText !== undefined ? override.attributionText : asset.attributionText,
      };
    });
  }, [assetOverrides, customAssets, workspace.state?.assets]);

  const packResult = useMemo(
    () =>
      buildEpisodeDeliveryPack({
        projectId,
        seriesTitle: seriesTitle.trim() || bt("내 웹툰", "Untitled Webtoon"),
        authorName,
        platformId,
        format,
        episodes: episodesInput,
        rightsBomAssets: combinedAssets,
        generatedAt: generatedAt ?? defaultGeneratedAt,
      }),
    [
      authorName,
      bt,
      combinedAssets,
      defaultGeneratedAt,
      episodesInput,
      format,
      generatedAt,
      platformId,
      projectId,
      seriesTitle,
    ],
  );

  const selectedSpec = DELIVERY_PLATFORM_SPECS[platformId];
  const placeName = bt(selectedSpec.labelKo, selectedSpec.labelEn);
  const planWarnings = packResult.batchPlan.diagnostics.filter((item) => item.severity === "warning");
  const deliverDownload = onDownloadFile ?? triggerBrowserDownload;
  const primaryEpisode = packResult.batchPlan.episodes[0] ?? null;

  const handleDownloadMaterialList = (): void => {
    if (!packResult.ok) return;
    setDownloadError(null);
    deliverDownload({
      fileName: MATERIAL_LIST_PATH,
      content: packResult.materialListMarkdown,
      mimeType: "text/markdown;charset=utf-8",
    });
    setDownloadStatus(
      formatI18nTemplate(bt("소재 목록 {file}을(를) 받았어요.", "Downloaded the material list {file}."), { file: MATERIAL_LIST_PATH }),
    );
  };

  const handleDownloadManifest = (): void => {
    if (!packResult.ok) return;
    setDownloadError(null);
    deliverDownload({
      fileName: DELIVERY_MANIFEST_PATH,
      content: packResult.manifestJson,
      mimeType: "application/json;charset=utf-8",
    });
    setDownloadStatus(
      formatI18nTemplate(bt("나눌 계획 {file}을(를) 받았어요.", "Downloaded the slice plan {file}."), { file: DELIVERY_MANIFEST_PATH }),
    );
  };

  const handleDownloadZip = (): void => {
    if (!packResult.ok) return;
    try {
      const zipBytes = createEpisodeDeliveryPackZip(packResult);
      const fileName = `${projectId}-${platformId}-delivery-list.zip`;
      deliverDownload({
        fileName,
        content: zipBytes,
        mimeType: "application/zip",
      });
      setDownloadError(null);
      setDownloadStatus(
        formatI18nTemplate(
          bt(
            "{place}에 넘길 목록 {file}을(를) 받았어요. 그림은 들어 있지 않아요.",
            "Downloaded {file}, the list for {place}. It contains no images.",
          ),
          { place: placeName, file: fileName },
        ),
      );
    } catch (cause) {
      setDownloadError(
        cause instanceof Error
          ? cause.message
          : bt("납품 목록을 만들지 못했어요. 다시 시도해 주세요.", "Could not make the delivery list. Please try again."),
      );
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="studio-episode-delivery-pack-panel"
      className="min-w-0 rounded-3xl border border-line bg-card p-4 shadow-sm sm:p-6"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-accent">
            <Scissors size={14} aria-hidden="true" />
            {bt("납품 목록", "Delivery list")}
          </p>
          <h2 id={headingId} className="mt-1.5 text-xl font-extrabold tracking-tight text-fg">
            {bt("원고와 함께 넘길 목록 만들기", "Make a list to send with your episode")}
          </h2>
          <p className="mt-1.5 max-w-3xl text-sm leading-6 text-fg-2">
            {bt(
              "원고를 몇 조각으로 나눌지, 어떤 소재를 썼는지 적은 파일 두 개를 받아요. 그림은 들어 있지 않아요. 그림 파일은 편집기의 «내보내기»에서 받아 주세요.",
              "Get two files that say how the episode will be sliced and which materials you used. They contain no images. Save the images from Export in the editor.",
            )}
          </p>
        </div>

        <span
          data-testid="delivery-pack-gate-badge"
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-bold",
            !packResult.ok
              ? "border-bad/40 bg-bad/10 text-bad"
              : combinedAssets.length > 0
                ? "border-good/35 bg-good/10 text-good"
                : "border-line bg-panel text-fg-2",
          )}
        >
          {!packResult.ok ? <ShieldAlert size={16} aria-hidden="true" /> : null}
          {!packResult.ok
            ? formatI18nTemplate(bt("고칠 것 {count}건", "{count} to fix"), { count: packResult.blockReasons.length })
            : combinedAssets.length > 0
              ? formatI18nTemplate(bt("적은 소재 {count}개, 고칠 것 없음", "{count} materials listed, nothing to fix"), { count: combinedAssets.length })
              : bt("적은 소재 없음", "No materials listed")}
        </span>
      </div>

      <div
        role="group"
        aria-label={bt("올릴 곳 고르기", "Choose where it goes")}
        className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
      >
        {DELIVERY_PLATFORM_IDS.map((candidateId) => {
          const spec = DELIVERY_PLATFORM_SPECS[candidateId];
          const active = candidateId === platformId;
          return (
            <button
              key={candidateId}
              type="button"
              aria-pressed={active}
              data-testid={`delivery-platform-${candidateId}`}
              onClick={() => setPlatformId(candidateId)}
              className={cn(
                "min-h-11 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
                active
                  ? "border-accent bg-accent-soft/45 text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              <span className="block text-sm font-bold text-fg">
                {bt(spec.labelKo, spec.labelEn)}
              </span>
              <span className="mt-1 block text-xs text-fg-3">
                {`${spec.targetWidthPx} × ${spec.maxSliceHeightPx}px · ${spec.fileNamePattern}`}
              </span>
            </button>
          );
        })}
      </div>

      <p data-testid="delivery-pack-spec-source" className="mt-2 text-xs leading-5 text-fg-3">
        {selectedSpec.officiallyConfirmed
          ? bt(
              "공식 안내에서 확인한 값이에요. 규격은 바뀔 수 있으니 올리기 전에 한 번 더 확인해 주세요.",
              "These values come from the official guide. Specs can change, so check again before you upload.",
            )
          : bt(
              "연재처가 공개한 안내를 찾지 못해 앱이 적어 둔 값이에요. 올리기 전에 연재처 안내를 확인해 주세요.",
              "We found no public guide for this platform, so these are values the app wrote down. Check with the platform before you upload.",
            )}
      </p>

      <div className="mt-4 grid gap-3 rounded-2xl border border-line bg-panel/45 p-4 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs font-bold text-fg-2">
          {bt("작품명", "Series title")}
          <input
            type="text"
            value={seriesTitle}
            placeholder={bt("예: 달빛 편의점", "e.g. Midnight Store")}
            onChange={(event) => setSeriesTitle(event.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label className="text-xs font-bold text-fg-2">
          {bt("시작 화수", "Start episode")}
          <input
            type="number"
            min={1}
            value={episodeNumber}
            onChange={(event) => setEpisodeNumber(parsePositiveInt(event.target.value, 1))}
            className={INPUT_CLASS}
          />
        </label>
        <label className="text-xs font-bold text-fg-2">
          {bt("원고 가로 (px)", "Source width (px)")}
          <input
            type="number"
            min={1}
            value={activeSourceWidth}
            onChange={(event) => setCustomWidthPx(parsePositiveInt(event.target.value, 800))}
            className={INPUT_CLASS}
          />
        </label>
        <label className="text-xs font-bold text-fg-2">
          {bt("원고 세로 (px)", "Source height (px)")}
          <input
            type="number"
            min={1}
            value={activeSourceHeight}
            onChange={(event) => setCustomHeightPx(parsePositiveInt(event.target.value, 4800))}
            className={INPUT_CLASS}
          />
        </label>
        <label className="text-xs font-bold text-fg-2">
          {bt("그림 형식", "Image format")}
          <select
            aria-label={bt("그림 형식", "Image format")}
            value={format}
            onChange={(event) => setFormat(event.target.value as DeliveryImageFormat)}
            className={INPUT_CLASS}
          >
            {DELIVERY_IMAGE_FORMATS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs leading-5 text-fg-3 sm:col-span-2 xl:col-span-5">
          {bt(
            "크기는 문서를 만들 때 정한 값이에요. 페이지가 여러 장이면 모두 이어 붙인 세로 길이를 적어 주세요.",
            "The size is what you chose when creating the document. If the episode has several pages, enter their combined height.",
          )}
        </p>
      </div>

      <DeliveryRightsBomSection
        assets={combinedAssets}
        customAssetIds={customAssetIds}
        rightsReport={packResult.rightsReport}
        onAddAsset={(asset) => {
          setCustomAssets((prev) => [...prev, asset]);
          setDownloadStatus(null);
          setDownloadError(null);
        }}
        onRemoveAsset={(assetId) =>
          setCustomAssets((prev) => prev.filter((item) => item.id !== assetId))
        }
        onUpdateLicenseStatus={(assetId, nextStatus) =>
          setAssetOverrides((prev) => ({
            ...prev,
            [assetId]: {
              ...prev[assetId],
              licenseStatus: nextStatus,
            },
          }))
        }
        onUpdateLicenseCode={(assetId, licenseCode) =>
          setAssetOverrides((prev) => ({ ...prev, [assetId]: { ...prev[assetId], licenseCode } }))
        }
        onUpdateAttribution={(assetId, attributionText) =>
          setAssetOverrides((prev) => ({
            ...prev,
            [assetId]: {
              ...prev[assetId],
              attributionText,
            },
          }))
        }
      />

      <DeliverySlicePreviewSection
        protectedZones={protectedZones}
        totalSliceCount={packResult.batchPlan.totalSliceCount}
        totalAdjustedCutCount={packResult.batchPlan.totalAdjustedCutCount}
        primaryEpisode={primaryEpisode}
        onAddProtectedZone={(zone) => setProtectedZones((prev) => [...prev, zone])}
      />

      {!packResult.ok ? (
        <div
          role="alert"
          data-testid="delivery-pack-blocked-alert"
          className="mt-4 rounded-2xl border border-bad/40 bg-bad/10 p-4 text-xs text-bad"
        >
          <p className="flex items-center gap-2 text-sm font-bold">
            <AlertTriangle size={16} aria-hidden="true" />
            {bt("아래 항목을 고치면 목록을 받을 수 있어요.", "Fix these items to get the list.")}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {packResult.blockReasons.map((reason) => (
              <li key={reason.ko}>{bt(reason.ko, reason.en)}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div
          data-testid="delivery-pack-ready-summary"
          className="mt-4 rounded-2xl border border-good/35 bg-good/10 p-4 text-xs text-fg-2"
        >
          <p className="flex items-center gap-2 text-sm font-bold text-good">
            <CheckCircle2 size={16} aria-hidden="true" />
            {formatI18nTemplate(
              bt("{place}에 넘길 목록: {episodes}화 / {slices}조각으로 나눌 계획", "List for {place}: {episodes} ep / {slices} slices planned"),
              { place: placeName, episodes: packResult.batchPlan.episodeCount, slices: packResult.batchPlan.totalSliceCount },
            )}
          </p>
          <p className="mt-1 text-fg-3">
            {formatI18nTemplate(
              bt("그림 용량은 약 {size}로, 가로와 세로로 어림한 값이에요. {spec}", "Images would take about {size}, a rough guess from the dimensions. {spec}"),
              {
                size: formatMbLabel(packResult.batchPlan.totalEstimatedBytes),
                spec: bt(selectedSpec.specNoteKo, selectedSpec.specNoteEn),
              },
            )}
          </p>
          {planWarnings.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-warn">
              {planWarnings.map((item) => (
                <li key={`${item.code}-${item.episodeNumber}-${item.sliceIndex ?? 0}`}>{bt(item.messageKo, item.messageEn)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}

      {downloadStatus ? (
        <p
          role="status"
          className="mt-3 rounded-xl border border-good/30 bg-good/10 px-3 py-2 text-xs font-semibold text-good"
        >
          {downloadStatus}
        </p>
      ) : null}
      {downloadError ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs font-semibold text-bad"
        >
          {downloadError}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="delivery-pack-download-zip"
          disabled={!packResult.ok}
          onClick={handleDownloadZip}
          className={buttonClass({
            variant: "solid",
            className: "min-h-11 gap-2 motion-reduce:transition-none",
          })}
        >
          <FileArchive size={16} aria-hidden="true" />
          {bt("납품 목록 받기", "Download the list")}
        </button>
        <button
          type="button"
          data-testid="delivery-pack-download-certificate"
          disabled={!packResult.ok}
          onClick={handleDownloadMaterialList}
          className={buttonClass({
            variant: "outline",
            className: "min-h-11 gap-2 motion-reduce:transition-none",
          })}
        >
          <FileText size={16} aria-hidden="true" />
          {bt("소재 목록만 받기 (.md)", "Materials only (.md)")}
        </button>
        <button
          type="button"
          data-testid="delivery-pack-download-manifest"
          disabled={!packResult.ok}
          onClick={handleDownloadManifest}
          className={buttonClass({
            variant: "outline",
            className: "min-h-11 gap-2 motion-reduce:transition-none",
          })}
        >
          <FileJson2 size={16} aria-hidden="true" />
          {bt("나눌 계획만 받기 (.json)", "Slice plan only (.json)")}
        </button>
        <label className="ml-auto flex min-h-11 items-center gap-2 text-xs font-semibold text-fg-3">
          <Download size={14} aria-hidden="true" />
          <span>{bt("작가 표기:", "Author:")}</span>
          <input
            type="text"
            aria-label={bt("목록에 적을 작가 이름", "Author name on the list")}
            value={authorName}
            placeholder={bt("비우면 «적지 않음»", "Left blank: not stated")}
            onChange={(event) => setAuthorName(event.target.value)}
            className="min-h-11 w-40 rounded-xl border border-line bg-panel px-2.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </label>
      </div>

      {packResult.ok ? (
        <details className="mt-4 rounded-2xl border border-line bg-panel/35 p-4">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>
              {bt("소재 목록 미리 보기", "Preview the material list")}
            </span>
            <span className="text-fg-3">
              {formatI18nTemplate(bt("목록 파일 {count}개", "{count} list files"), { count: packResult.files.length })}
            </span>
          </summary>
          <pre
            data-testid="delivery-pack-certificate-preview"
            className="mt-3 max-h-64 overflow-auto rounded-xl border border-line bg-card p-3 font-mono text-xs leading-5 text-fg-2"
          >
            {packResult.materialListMarkdown}
          </pre>
        </details>
      ) : null}
    </section>
  );
}
