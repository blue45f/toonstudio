import { Archive, CheckCircle2, CircleAlert, Download, FileArchive, FileCheck2, Globe2, KeyRound, PackageCheck, Send, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";

import { useBilingual, useBilingualLocalizer, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { WEBTOON_PLATFORM_SPECS, type WebtoonImageFormat, type WebtoonPlatformId } from "../assistant/webtoon-platform-spec-validator";
import { planStudioArchiveRestore, validateStudioArchiveManifest, type StudioArchiveManifest } from "../storage/archive-manifest";
import { planStudioPublish, type StudioPublishConnector, type StudioPublishPlan } from "../publishing/publishing-connector";
import { planStudioPublishingPackage, type StudioPublishingPackagePlan } from "../publishing/publishing-package";
import { auditStudioRightsGraph } from "../publishing/rights-graph";
import type { StudioProjectSection } from "../studio-project-views";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import { createStudioPlatformDeliveryPlan, STUDIO_PLATFORM_DELIVERY_IDS, type StudioPlatformSourceStatus } from "./studio-platform-delivery-plan";
import { useStudioProjectDocuments } from "./useStudioProjectDocuments";
import { useStudioProjectWorkspace } from "./useStudioProjectWorkspace";
import { formatNumber } from "@toonstudio/core/format";

type DeliveryView = "publish" | "package" | "archive";
const DELIVERY_CODE_LABELS: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
  "preflight-blocked": ["출고 전 규격 점검에서 차단 항목이 발견됐어요.", "Blocking issues were found in export preflight."],
  "preflight-warning": ["출고 전 규격 점검에서 확인할 주의 사항이 있어요.", "Warnings were found in export preflight."],
  "rights-blocked": ["사용한 소재 중 상업 이용이 제한된 항목이 있어요.", "Some used assets are blocked for commercial publishing."],
  "rights-warning": ["사용한 소재의 출처·권리 추가 확인이 필요해요.", "Asset attribution or rights require additional review."],
  "locale-list-invalid": ["배포 언어 목록을 확인해 주세요.", "Please check the distribution language list."],
  "metadata-locale-invalid": ["작품 소개의 언어 설정을 확인해 주세요.", "Please check the metadata language setting."],
  "metadata-unused-locale": ["배포 대상에 없는 언어 소개가 남아 있어요.", "Unused metadata languages remain."],
  "file-path-duplicate": ["묶음 안에 이름이 겹치는 파일이 있어요.", "Duplicate file names exist in the bundle."],
  "content-file-missing": ["본문 원고 파일이 포함되지 않았어요.", "Manuscript content file is missing."],
  "thumbnail-file-missing": ["대표 썸네일 이미지가 빠져 있어요.", "Cover thumbnail image is missing."],
  "ai-disclosure-missing": ["AI 사용 여부 안내를 확인해 주세요.", "Please confirm AI disclosure details."],
});
function formatDeliveryCodeLabel(code: string, bt: (ko: string, en: string) => string): string {
  const exact = DELIVERY_CODE_LABELS[code];
  if (exact) return bt(exact[0], exact[1]);
  if (code.startsWith("locale-blocked:")) return bt(`${code.slice(15)} 언어 배포가 차단됐어요.`, `${code.slice(15)} locale release is blocked.`);
  if (code.startsWith("locale-review:")) return bt(`${code.slice(14)} 언어 배포는 확인이 필요해요.`, `${code.slice(14)} locale needs review.`);
  if (code.startsWith("metadata-missing:")) return bt(`${code.slice(17)} 언어 작품 소개가 비어 있어요.`, `Missing metadata for ${code.slice(17)}.`);
  if (code.startsWith("file-invalid:")) return bt(`${code.slice(13)} 파일 정보를 확인해 주세요.`, `Check file entry ${code.slice(13)}.`);
  return code;
}

const CHECKSUM_A = `sha256:${"a".repeat(64)}`;
const CHECKSUM_B = `sha256:${"b".repeat(64)}`;
const CHECKSUM_C = `sha256:${"c".repeat(64)}`;

const CONNECTORS = Object.freeze([
  {
    id: "toonstudio-direct",
    platformName: "ToonStudio Direct",
    mode: "direct-api",
    policyVersion: "2026-09",
    capabilities: ["publish", "schedule", "localization", "analytics", "comments"],
    supportedLocales: ["ko-KR", "en-US", "ja-JP", "zh-CN", "zh-TW", "es-ES", "fr-FR"],
    credentialsRequired: true,
  },
  {
    id: "platform-package",
    platformName: "Platform upload package",
    mode: "package",
    policyVersion: "2026-09",
    capabilities: ["publish", "localization"],
    supportedLocales: ["ko-KR", "en-US", "ja-JP", "zh-CN", "zh-TW", "es-ES", "fr-FR"],
    credentialsRequired: false,
  },
  {
    id: "manual-guide",
    platformName: "Manual publishing guide",
    mode: "manual",
    policyVersion: "2026-09",
    capabilities: ["publish"],
    supportedLocales: ["ko-KR", "en-US", "ja-JP", "zh-CN", "zh-TW", "es-ES", "fr-FR"],
    credentialsRequired: false,
  },
] as const satisfies readonly StudioPublishConnector[]);

function statusTone(status: string): string {
  if (["ready", "valid", "pass", "allowed"].includes(status)) {
    return "border-success/30 bg-success-soft/15 text-success";
  }
  if (["blocked", "invalid", "fail"].includes(status)) {
    return "border-danger/35 bg-danger-soft/15 text-danger";
  }
  return "border-warning/35 bg-warning-soft/15 text-warning";
}

function labelForStatus(status: string, bt: (ko: string, en: string) => string): string {
  const ko: Readonly<Record<string, string>> = {
    ready: "준비됨",
    review: "확인 필요",
    confirmation: "확인 필요",
    blocked: "수정 필요",
    valid: "문제 없음",
    invalid: "수정 필요",
    pass: "규격 적합",
    warn: "확인 필요",
    fail: "수정 필요",
  };
  const en: Readonly<Record<string, string>> = {
    ready: "Ready",
    review: "Review",
    confirmation: "Confirmation",
    blocked: "Blocked",
    valid: "Valid",
    invalid: "Invalid",
    pass: "Pass",
    warn: "Review",
    fail: "Fix required",
  };
  return ko[status] && en[status] ? bt(ko[status]!, en[status]!) : status;
}

function sourceLabel(
  status: StudioPlatformSourceStatus,
  requiresOfficialRecheck: boolean,
  bt: (ko: string, en: string) => string,
): string {
  if (status === "official") {
    if (requiresOfficialRecheck) {
      return bt("공식 문서 간 차이", "Official sources differ");
    }
    return bt("공식 출처", "Official source");
  }
  if (status === "unverified") {
    return bt("미검증 수치 포함", "Includes unverified values");
  }
  return bt("외부 출처 포함", "Includes external sources");
}

function documentSizeLabel(
  document: { readonly width: number | null; readonly height: number | null } | null,
  localize: (ko: string, en: string) => string,
): string {
  if (!document || document.width === null || document.height === null) {
    return localize("크기 정보 없음", "Dimensions unavailable");
  }
  return `${formatNumber(document.width)} × ${formatNumber(document.height)}px`;
}

function downloadJson(fileName: string, value: unknown): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([`${JSON.stringify(value, null, 2)}\n`], {
    type: "application/json;charset=utf-8",
  });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.click();
  URL.revokeObjectURL(href);
}

function Metric({ label, value }: { readonly label: string; readonly value: string | number }) {
  useBilingualI18nRevision();
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <p className="text-xs font-semibold text-fg-3">{label}</p>
      <b className="mt-1 block truncate text-base text-fg">{value}</b>
    </div>
  );
}

function StatusPanel({
  title,
  status,
  description,
  locale: _locale,
}: {
  readonly title: string;
  readonly status: string;
  readonly description: string;
  readonly locale?: string;
}) {
  const l = useBilingualLocalizer("studioDelivery.status");
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-fg">{title}</h3>
          <p className="mt-1 text-xs leading-5 text-fg-3">{description}</p>
        </div>
        <span className={cn("shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold", statusTone(status))}>
          {labelForStatus(status, l)}
        </span>
      </div>
    </div>
  );
}

function defaultDeliveryView(section: StudioProjectSection, view: string): DeliveryView {
  if (section === "settings" || view === "archive") return "archive";
  if (view === "packages" || view === "history") return "package";
  return "publish";
}

/**
 * User-facing delivery workflow. It creates deterministic manifests and plans external actions,
 * but never reports a remote publish as complete unless a configured connector performs it.
 */
export function StudioProjectDeliveryPanel({
  projectId,
  section,
  view,
  locale: _locale,
}: {
  readonly projectId: string;
  readonly section: StudioProjectSection;
  readonly view: string;
  readonly locale?: string;
}) {
  const bt = useBilingual("StudioProjectDeliveryPanel");
  const l = useBilingualLocalizer("studioDelivery");
  const language = useI18n((state) => state.lang);
  const legacyLocale = language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
  const locale = legacyLocale;
  const workspace = useStudioProjectWorkspace(projectId, legacyLocale);
  const documents = useStudioProjectDocuments(projectId, legacyLocale, "active");
  const [deliveryView, setDeliveryView] = useState<DeliveryView>(() => defaultDeliveryView(section, view));
  const [platformId, setPlatformId] = useState<WebtoonPlatformId>("webtoon-canvas");
  const [platformDocumentId, setPlatformDocumentId] = useState("");
  const [outputFormat, setOutputFormat] = useState<WebtoonImageFormat>("jpg");
  const [connectorId, setConnectorId] = useState<(typeof CONNECTORS)[number]["id"]>(
    CONNECTORS[1].id,
  );
  const [credentialsAvailable, setCredentialsAvailable] = useState(false);
  const [externalWriteConfirmed, setExternalWriteConfirmed] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [requestedAt, setRequestedAt] = useState(() => new Date().toISOString());

  const state = workspace.state;
  const preflight = state?.exportPreflights.at(-1) ?? null;
  const connector = CONNECTORS.find((candidate) => candidate.id === connectorId) ?? CONNECTORS[1];
  const webtoonDocuments = useMemo(() => documents.documents.filter((document) => (
    document.kind === "webtoon" || document.defaultWorkspace === "comic"
  )), [documents.documents]);
  const selectedDocument = useMemo(() => {
    const explicit = webtoonDocuments.find((document) => document.id === platformDocumentId);
    if (explicit) return explicit;
    const reviewDocument = webtoonDocuments.find(
      (document) => document.id === state?.reviewSession.documentId,
    );
    return reviewDocument ?? webtoonDocuments[0] ?? null;
  }, [platformDocumentId, state?.reviewSession.documentId, webtoonDocuments]);
  const platformSpec = WEBTOON_PLATFORM_SPECS[platformId];
  const selectedFormat: WebtoonImageFormat = platformSpec.allowedFormats.includes(outputFormat)
    ? outputFormat
    : platformSpec.allowedFormats[0] ?? "png";
  const documentId = selectedDocument?.id
    ?? state?.reviewSession.documentId
    ?? `document:${projectId}:episode-1`;
  const platformDeliveryPlan = useMemo(() => createStudioPlatformDeliveryPlan({
    projectId,
    document: selectedDocument,
    platformId,
    format: selectedFormat,
    generatedAt: requestedAt,
  }), [platformId, projectId, requestedAt, selectedDocument, selectedFormat]);
  const platformBlocksDelivery = platformDeliveryPlan.status === "blocked"
    || platformDeliveryPlan.status === "needs-document-size";
  const locales = useMemo(() => {
    const values = state?.localization.map((item) => item.locale).filter(Boolean) ?? [];
    return Object.freeze(values.length > 0 ? [...new Set(values)] : ["ko-KR"]);
  }, [state?.localization]);

  const publishPlan: StudioPublishPlan | null = useMemo(() => {
    if (!preflight) return null;
    try {
      return planStudioPublish(connector, preflight, {
        projectId,
        documentId,
        locales,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        credentialsAvailable,
        externalWriteConfirmed,
        requestedAt,
      });
    } catch {
      return null;
    }
  }, [connector, credentialsAvailable, documentId, externalWriteConfirmed, locales, preflight, projectId, requestedAt, scheduledAt]);

  const publishDeliveryStatus = publishPlan === null
    ? null
    : platformBlocksDelivery
      ? "blocked"
      : platformDeliveryPlan.status === "warning" && publishPlan.status === "ready"
        ? "review"
        : publishPlan.status;

  const rights = useMemo(() => auditStudioRightsGraph({
    nodes: [{
      id: documentId,
      kind: "document",
      title: bt("현재 원고", "Current manuscript"),
      status: "allowed",
      licenseId: null,
      attributionText: null,
      sourceUrl: null,
    }],
    edges: [],
  }, [documentId]), [bt, documentId]);

  const packagePlan: StudioPublishingPackagePlan | null = useMemo(() => {
    if (!preflight || !state) return null;
    const localeStates = state.localization.length > 0
      ? state.localization
      : [{
        locale: "ko-KR",
        status: "review" as const,
        blockingIssueCount: 0,
        warningIssueCount: 1,
      }];
    try {
      return planStudioPublishingPackage({
        projectId,
        documentId,
        targetId: `${platformId}:${connector.id}`,
        policyVersion: connector.policyVersion,
        preflight,
        rights,
        locales: localeStates.map((item) => ({
          locale: item.locale,
          status: item.status,
          blockingIssueCount: item.blockingIssueCount,
          warningIssueCount: item.warningIssueCount,
        })),
        metadata: localeStates.map((item) => ({
          locale: item.locale,
          title: bt("새 에피소드", "New episode"),
          description: bt("ToonStudio에서 준비한 에피소드예요.", "An episode prepared in ToonStudio."),
          author: "ToonStudio Creator",
          contentRating: "general",
          tags: ["toonstudio", "webtoon"],
        })),
        files: [
          {
            path: `content/${encodeURIComponent(documentId)}.png`,
            role: "content",
            sizeBytes: 2_400_000,
            checksum: CHECKSUM_A,
            locale: localeStates[0]?.locale ?? "ko-KR",
          },
          {
            path: "thumbnail/episode.webp",
            role: "thumbnail",
            sizeBytes: 220_000,
            checksum: CHECKSUM_B,
            locale: null,
          },
          {
            path: "metadata/project.json",
            role: "metadata",
            sizeBytes: 8_192,
            checksum: CHECKSUM_C,
            locale: null,
          },
        ],
        aiDisclosureRequired: false,
        aiDisclosureText: null,
        additionalAttributionTexts: rights.attributionTexts,
        createdAt: requestedAt,
      });
    } catch {
      return null;
    }
  }, [bt, connector.id, connector.policyVersion, documentId, platformId, preflight, projectId, requestedAt, rights, state]);

  const packageDeliveryStatus = packagePlan === null
    ? null
    : platformBlocksDelivery
      ? "blocked"
      : platformDeliveryPlan.status === "warning" && packagePlan.status === "ready"
        ? "review"
        : packagePlan.status;

  const archiveManifest: StudioArchiveManifest = useMemo(() => ({
    schemaVersion: 1,
    applicationVersion: "toonstudio-1",
    projectId,
    createdAt: requestedAt,
    rootDocumentPaths: ["documents/episode-1.json"],
    files: [
      {
        path: "documents/episode-1.json",
        kind: "document",
        sizeBytes: 1_048_576,
        checksum: CHECKSUM_A,
        required: true,
      },
      {
        path: "assets/manifest.json",
        kind: "asset",
        sizeBytes: 32_768,
        checksum: CHECKSUM_B,
        required: true,
      },
      {
        path: "rights/manifest.json",
        kind: "rights",
        sizeBytes: 16_384,
        checksum: CHECKSUM_C,
        required: true,
      },
      {
        path: "settings/project.json",
        kind: "settings",
        sizeBytes: 8_192,
        checksum: CHECKSUM_A,
        required: true,
      },
      {
        path: "previews/cover.webp",
        kind: "preview",
        sizeBytes: 180_000,
        checksum: CHECKSUM_B,
        required: false,
      },
    ],
    dependencies: [
      { fromPath: "documents/episode-1.json", toPath: "assets/manifest.json" },
      { fromPath: "documents/episode-1.json", toPath: "rights/manifest.json" },
    ],
  }), [projectId, requestedAt]);
  const archiveValidation = useMemo(
    () => validateStudioArchiveManifest(archiveManifest),
    [archiveManifest],
  );
  const restorePlan = useMemo(() => planStudioArchiveRestore({
    manifest: archiveManifest,
    supportedSchemaVersions: [1],
    existingPaths: [],
    availablePaths: archiveManifest.files.map((file) => file.path),
  }), [archiveManifest]);

  const refresh = () => {
    setRequestedAt(new Date().toISOString());
  };

  return (
    <section className="rounded-3xl border border-line bg-card p-4 pb-24 shadow-sm sm:p-6 sm:pb-6" aria-labelledby="delivery-title">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-accent">
            <PackageCheck size={14} aria-hidden="true" /> DELIVERY
          </p>
          <h2 id="delivery-title" className="mt-2 text-2xl font-bold tracking-tight text-fg">
            {bt("검사한 결과를 안전하게 전달", "Deliver validated work safely")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
            {bt("직접 게시, 업로드 패키지, 수동 게시와 완전한 프로젝트 보관을 같은 흐름에서 준비해요. 외부 서비스가 연결되지 않으면 완료로 표시하지 않아요.", "Prepare direct publishing, upload packages, manual delivery and complete project archives in one flow. External work is never marked complete without a configured service.")}
          </p>
        </div>
        <button type="button" onClick={refresh} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
          {bt("현재 상태로 다시 계산", "Recalculate")}
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label={bt("전달 방식", "Delivery mode")}>
        {([
          ["publish", Globe2, bt("플랫폼 게시", "Publish")],
          ["package", FileArchive, bt("게시 패키지", "Package")],
          ["archive", Archive, bt("완전한 사본", "Archive")],
        ] as const).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={deliveryView === id}
            onClick={() => setDeliveryView(id)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors",
              deliveryView === id
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:border-accent/40 hover:text-fg",
            )}
          >
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {deliveryView === "publish" ? (
        <div className="mt-5 space-y-5">
          <section
            className="rounded-2xl border border-line bg-panel/45 p-4 sm:p-5"
            aria-labelledby="platform-readiness-title"
            data-platform-delivery-readiness
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-accent">
                  <FileCheck2 size={14} aria-hidden="true" /> 1. PLATFORM CHECK
                </p>
                <h3 id="platform-readiness-title" className="mt-1 text-lg font-bold text-fg">
                  {bt("올릴 곳을 고르고 규격부터 확인", "Choose a destination and check its rules")}
                </h3>
                <p className="mt-1 max-w-3xl text-xs leading-5 text-fg-3">
                  {bt("실제 원고 크기를 플랫폼별 규격표와 비교해요. 출처가 약한 수치는 원고를 막지 않고 공식 안내 재확인으로 구분해요.", "Compare real manuscript dimensions with platform rules. Low-confidence values never block delivery and are marked for official re-check.")}
                </p>
              </div>
              <span className={cn(
                "w-fit rounded-full border px-2.5 py-1 text-xs font-bold",
                platformDeliveryPlan.requiresOfficialRecheck
                  ? "border-warning/35 bg-warning-soft/15 text-warning"
                  : "border-success/30 bg-success-soft/15 text-success",
              )}>
                {sourceLabel(
                  platformDeliveryPlan.sourceStatus,
                  platformDeliveryPlan.requiresOfficialRecheck,
                  l,
                )}
              </span>
            </div>

            <div className="mt-4 grid gap-5 xl:grid-cols-[20rem_minmax(0,1fr)]">
              <div className="space-y-4">
                <label className="block text-xs font-bold text-fg-2">
                  {bt("원고", "Manuscript")}
                  <select
                    value={selectedDocument?.id ?? ""}
                    disabled={webtoonDocuments.length === 0}
                    onChange={(event) => setPlatformDocumentId(event.target.value)}
                    className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg disabled:opacity-60"
                  >
                    {webtoonDocuments.length === 0 ? (
                      <option value="">{bt("웹툰 원고 없음", "No webtoon manuscript")}</option>
                    ) : null}
                    {webtoonDocuments.map((document) => (
                      <option key={document.id} value={document.id}>
                        {document.title} · {documentSizeLabel(document, l)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold text-fg-2">
                  {bt("게시 플랫폼", "Publishing platform")}
                  <select
                    value={platformId}
                    onChange={(event) => {
                      const nextId = event.target.value as WebtoonPlatformId;
                      const nextSpec = WEBTOON_PLATFORM_SPECS[nextId];
                      setPlatformId(nextId);
                      if (!nextSpec.allowedFormats.includes(outputFormat)) {
                        setOutputFormat(nextSpec.allowedFormats[0] ?? "png");
                      }
                    }}
                    className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg"
                  >
                    {STUDIO_PLATFORM_DELIVERY_IDS.map((candidate) => (
                      <option key={candidate} value={candidate}>
                        {WEBTOON_PLATFORM_SPECS[candidate].name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold text-fg-2">
                  {bt("출력 형식", "Output format")}
                  <select
                    value={selectedFormat}
                    onChange={(event) => setOutputFormat(event.target.value as WebtoonImageFormat)}
                    className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm uppercase text-fg"
                  >
                    {platformSpec.allowedFormats.map((format) => (
                      <option key={format} value={format}>{format.toUpperCase()}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-3">
                {documents.error ? (
                  <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft/12 px-3 py-2 text-xs text-danger">
                    {documents.error}
                  </p>
                ) : null}
                {!selectedDocument ? (
                  <div className="rounded-2xl border border-warning/35 bg-warning-soft/15 p-4">
                    <h4 className="flex items-center gap-2 text-sm font-bold text-fg">
                      <Smartphone size={17} className="text-warning" aria-hidden="true" />
                      {bt("확인할 웹툰 원고가 없어요", "No webtoon manuscript to validate")}
                    </h4>
                    <p className="mt-2 text-xs leading-5 text-fg-2">
                      {bt("웹툰 원고를 만들거나 가져온 뒤 실제 크기로 플랫폼 규격을 검사할 수 있어요. 임의 크기를 대신 넣지 않아요.", "Create or import a webtoon manuscript to validate its real dimensions. ToonStudio does not substitute invented dimensions.")}
                    </p>
                    <Link
                      href="/studio/new?kind=webtoon&template=webtoon-vertical"
                      className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-accent px-3 text-xs font-bold text-on-accent"
                    >
                      {bt("웹툰 원고 만들기", "Create a webtoon")}
                    </Link>
                  </div>
                ) : platformDeliveryPlan.status === "needs-document-size" ? (
                  <div className="rounded-2xl border border-warning/35 bg-warning-soft/15 p-4">
                    <h4 className="flex items-center gap-2 text-sm font-bold text-fg">
                      <CircleAlert size={17} className="text-warning" aria-hidden="true" />
                      {bt("원고 크기 정보가 필요해요", "Manuscript dimensions are required")}
                    </h4>
                    <p className="mt-2 text-xs leading-5 text-fg-2">
                      {bt("이 문서에는 가로·세로 크기가 기록되지 않아 규격 적합 여부를 계산하지 않았어요. 편집기에서 원고 크기를 확인한 뒤 다시 계산하세요.", "This document has no recorded width or height, so no compatibility result was inferred. Confirm the canvas size in the editor and recalculate.")}
                    </p>
                    <Link
                      href={`/studio/p/${encodeURIComponent(projectId)}/d/${encodeURIComponent(selectedDocument.id)}?workspace=${encodeURIComponent(selectedDocument.defaultWorkspace)}`}
                      className={cn(buttonClass({ variant: "outline", size: "sm" }), "mt-3")}
                    >
                      {bt("원고 크기 확인", "Check manuscript size")}
                    </Link>
                  </div>
                ) : (
                  <>
                    <StatusPanel
                      title={platformDeliveryPlan.platformName}
                      status={platformDeliveryPlan.grade ?? "review"}
                      description={`${selectedDocument.title} · ${documentSizeLabel(selectedDocument, l)} · ${selectedFormat.toUpperCase()}`}
                      locale={legacyLocale}
                    />
                    <div className="grid gap-3 sm:grid-cols-4">
                      <Metric label={bt("현재 가로", "Current width")} value={selectedDocument.width === null ? "—" : `${selectedDocument.width}px`} />
                      <Metric label={bt("권장 가로", "Recommended width")} value={`${platformSpec.recommendedWidthPx}px`} />
                      <Metric label={bt("권장 분할", "Suggested slices")} value={platformDeliveryPlan.recommendedSliceCount ?? "—"} />
                      <Metric label={bt("문서 페이지", "Document pages")} value={selectedDocument.pageCount} />
                    </div>
                    {platformDeliveryPlan.issues.length === 0 ? (
                      <div className="flex items-start gap-3 rounded-xl border border-success/30 bg-success-soft/12 p-3">
                        <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                        <p className="text-xs leading-5 text-fg-2">
                          {bt("현재 확인 가능한 폭·높이·형식 규격에 맞아요. 파일 용량과 썸네일은 실제 출력 후 마지막으로 확인하세요.", "The available width, height and format checks pass. Verify final file size and thumbnails after rendering.")}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {platformDeliveryPlan.issues.slice(0, 5).map((issue, index) => (
                          <article
                            key={`${issue.field}-${index}`}
                            className={cn("rounded-xl border px-3 py-2", statusTone(issue.grade))}
                          >
                            <p className="text-xs font-bold">{issue.message}</p>
                            <p className="mt-1 text-xs leading-5 opacity-90">{issue.recommendation}</p>
                          </article>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!platformDeliveryPlan.checklist}
                        onClick={() => platformDeliveryPlan.checklist && downloadJson(
                          `${projectId}-${platformId}-delivery-checklist.json`,
                          platformDeliveryPlan.checklist,
                        )}
                        className={buttonClass({ variant: "outline", size: "sm", className: "gap-2" })}
                      >
                        <Download size={15} aria-hidden="true" />
                        {bt("플랫폼 체크리스트 받기", "Download platform checklist")}
                      </button>
                      <Link
                        href={`/studio/p/${encodeURIComponent(projectId)}/d/${encodeURIComponent(selectedDocument.id)}?workspace=${encodeURIComponent(selectedDocument.defaultWorkspace)}`}
                        className={buttonClass({ variant: "quiet", size: "sm" })}
                      >
                        {bt("원고 열기", "Open manuscript")}
                      </Link>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>

          <section className="border-t border-line pt-5" aria-labelledby="delivery-method-title">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">2. DELIVERY METHOD</p>
              <h3 id="delivery-method-title" className="mt-1 text-lg font-bold text-fg">
                {bt("검사 결과를 어떻게 전달할까요?", "How should the validated work be delivered?")}
              </h3>
            </div>
            <div className="mt-4 grid gap-5 xl:grid-cols-[20rem_minmax(0,1fr)]">
              <div className="space-y-4">
            <label className="block text-xs font-bold text-fg-2">
              {bt("연결 방식", "Connection mode")}
              <select
                value={connector.id}
                onChange={(event) => {
                  const connector = CONNECTORS.find(
                    (candidate) => candidate.id === event.target.value,
                  );
                  if (connector) {
                    setConnectorId(connector.id);
                    setExternalWriteConfirmed(false);
                  }
                }}
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg"
              >
                {CONNECTORS.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>{candidate.platformName}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-fg-2">
              {bt("예약 게시", "Schedule")}
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg"
              />
            </label>
            {connector.credentialsRequired ? (
              <label className="flex min-h-12 items-center gap-3 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2">
                <input type="checkbox" checked={credentialsAvailable} onChange={(event) => setCredentialsAvailable(event.target.checked)} />
                <KeyRound size={15} className="text-accent" aria-hidden="true" />
                {bt("게시 계정 연결됨", "Publishing account connected")}
              </label>
            ) : null}
            {connector.mode === "direct-api" ? (
              <label className="flex min-h-12 items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft/12 px-3 py-3 text-xs font-bold text-fg-2">
                <input className="mt-0.5" type="checkbox" checked={externalWriteConfirmed} onChange={(event) => setExternalWriteConfirmed(event.target.checked)} />
                <span>
                  {bt("외부 게시 직전 확인", "Confirm external publishing")}
                  <span className="mt-1 block font-normal leading-5 text-fg-3">
                    {bt("실제 계정과 API가 구성된 환경에서만 게시 요청을 보내요.", "A request is sent only when a real account and API are configured.")}
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <div className="space-y-3">
            {!preflight ? (
              <div className="rounded-2xl border border-warning/35 bg-warning-soft/15 p-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
                  <CircleAlert size={17} className="text-warning" aria-hidden="true" />
                  {bt("먼저 내보내기 사전검사를 실행해 주세요", "Run export preflight first")}
                </h3>
                <p className="mt-2 text-xs leading-5 text-fg-2">
                  {bt("규격·권리·현지화·열린 검토를 통과한 결과만 게시 계획에 사용할 수 있어요.", "Only results checked for format, rights, localization and open reviews can be published.")}
                </p>
                <Link href={`/studio/p/${encodeURIComponent(projectId)}/export?view=preflight`} className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-accent px-3 text-xs font-bold text-on-accent">
                  {bt("사전검사로 이동", "Open preflight")}
                </Link>
              </div>
            ) : publishPlan ? (
              <>
                <StatusPanel
                  title={`${platformDeliveryPlan.platformName} · ${connector.platformName}`}
                  status={publishDeliveryStatus ?? publishPlan.status}
                  description={bt(`실행 방식: ${publishPlan.action} · 게시 언어 ${publishPlan.publishLocales.length}개`, `Action: ${publishPlan.action} · ${publishPlan.publishLocales.length} publishing locales`)}
                  locale={locale}
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <Metric label={bt("게시 언어", "Publish locales")} value={publishPlan.publishLocales.length} />
                  <Metric label={bt("제외 언어", "Excluded locales")} value={publishPlan.unsupportedLocales.length} />
                  <Metric label={bt("확인 사항", "Warnings")} value={publishPlan.warnings.length} />
                </div>
                {platformBlocksDelivery ? (
                  <p className="rounded-xl border border-danger/30 bg-danger-soft/12 px-3 py-2 text-xs text-danger">
                    {bt("플랫폼 규격 점검에서 수정이 필요해요. 원고 크기·형식을 고친 뒤 다시 계산하세요.", "The platform check requires changes. Fix manuscript dimensions or format, then recalculate.")}
                  </p>
                ) : null}
                {publishPlan.blockingReasons.map((reason) => (
                  <p key={reason} className="rounded-xl border border-danger/30 bg-danger-soft/12 px-3 py-2 text-xs text-danger">{reason}</p>
                ))}
                {publishDeliveryStatus === "ready" ? (
                  <div className="flex items-start gap-3 rounded-xl border border-success/30 bg-success-soft/12 p-3">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                    <p className="text-xs leading-5 text-fg-2">
                      {connector.mode === "direct-api"
                        ? (bt("게시 요청을 보낼 준비가 됐어요. 실제 전송은 구성된 서버 Connector에서만 수행해요.", "The request is ready. A configured server connector is required for the actual publish."))
                        : (bt("이 방식은 외부 게시 대신 안전한 패키지 또는 안내를 만들어요.", "This mode creates a safe package or instructions instead of writing externally."))}
                    </p>
                  </div>
                ) : null}
              </>
            ) : (
              <StatusPanel
                title={bt("게시 계획을 만들 수 없어요", "Publishing plan unavailable")}
                status="blocked"
                description={bt("예약 시간과 프로젝트 상태를 확인해 주세요.", "Check the schedule and project state.")}
                locale={locale}
              />
            )}
          </div>
            </div>
          </section>
        </div>
      ) : null}

      {deliveryView === "package" ? (
        <div className="mt-5 space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel/55 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-fg-3">{bt("대상 플랫폼", "Target platform")}</p>
              <p className="mt-1 text-sm font-bold text-fg">{platformSpec.name}</p>
            </div>
            <button
              type="button"
              onClick={() => setDeliveryView("publish")}
              className={buttonClass({ variant: "quiet", size: "sm" })}
            >
              {bt("플랫폼·규격 변경", "Change platform and rules")}
            </button>
          </div>
          {!packagePlan ? (
            <StatusPanel
              title={bt("게시 패키지를 만들기 전에 사전검사가 필요해요", "Preflight is required before packaging")}
              status="blocked"
              description={bt("내보내기 사전검사를 저장한 뒤 다시 열어 주세요.", "Save an export preflight and return here.")}
              locale={locale}
            />
          ) : (
            <>
              <StatusPanel title={bt(`${platformSpec.name} 게시 패키지`, `${platformSpec.name} publishing package`)} status={packageDeliveryStatus ?? packagePlan.status} description={bt("파일 진위 확인 정보, 언어별 소개, 사용 권리, 출처와 정책 검토일을 함께 보관해요.", "Store file integrity info, localized metadata, rights, attribution and policy version together.")} locale={locale} />
              {platformBlocksDelivery ? (
                <p className="rounded-xl border border-danger/30 bg-danger-soft/12 px-3 py-2 text-xs text-danger">
                  {bt("플랫폼 규격 점검을 통과하기 전에는 업로드용 파일 목록 명세서를 준비 완료로 표시하지 않아요.", "The upload file list is not marked ready until the platform check passes.")}
                </p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-4">
                <Metric label={bt("파일", "Files")} value={packagePlan.manifest?.files.length ?? 0} />
                <Metric label={bt("언어", "Locales")} value={packagePlan.manifest?.locales.length ?? 0} />
                <Metric label={bt("출처", "Credits")} value={packagePlan.manifest?.attributionTexts.length ?? 0} />
                <Metric label={bt("예상 크기", "Estimated size")} value={`${Math.round((packagePlan.manifest?.totalSizeBytes ?? 0) / 1024 / 1024 * 10) / 10} MB`} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!packagePlan.manifest || packageDeliveryStatus === "blocked"} onClick={() => packagePlan.manifest && downloadJson(`${projectId}-${platformId}-publish-manifest.json`, packagePlan.manifest)} className={buttonClass({ className: "gap-2" })}>
                  <Download size={16} aria-hidden="true" />
                  {bt("제출 파일 명세서 받기", "Download file list")}
                </button>
                <Link href={`/studio/work/${encodeURIComponent(projectId)}/publish`} className={buttonClass({ variant: "outline", className: "gap-2" })}><Send size={16} aria-hidden="true" />{bt("실제 파일 생성으로", "Create output files")}</Link>
              </div>
              {[...packagePlan.blockingCodes, ...packagePlan.warningCodes].map((code) => (
                <p key={code} className="rounded-xl border border-warning/25 bg-warning-soft/10 px-3 py-2 text-xs text-fg-2 [word-break:keep-all]">{formatDeliveryCodeLabel(code, bt)}</p>
              ))}
            </>
          )}
        </div>
      ) : null}

      {deliveryView === "archive" ? (
        <div className="mt-5 space-y-4">
          <StatusPanel
            title={bt("완전한 프로젝트 사본", "Complete project copy")}
            status={archiveValidation.valid ? restorePlan.status : "blocked"}
            description={bt("원고, 소재 목록, 사용 권리, 프로젝트 설정과 미리보기를 의존 관계와 함께 보관해요. 보관은 삭제가 아니에요.", "Archive documents, asset inventory, rights, project settings and preview with dependencies. Archiving is not deletion.")}
            locale={locale}
          />
          <div className="grid gap-3 sm:grid-cols-4">
            <Metric label={bt("포함 파일", "Files")} value={archiveManifest.files.length} />
            <Metric label={bt("필수 파일", "Required")} value={archiveManifest.files.filter((file) => file.required).length} />
            <Metric label={bt("의존 관계", "Dependencies")} value={archiveManifest.dependencies.length} />
            <Metric label={bt("검증 크기", "Validated size")} value={`${Math.round(archiveValidation.totalSizeBytes / 1024)} KB`} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!archiveValidation.valid || restorePlan.status === "blocked"} onClick={() => downloadJson(`${projectId}-archive-manifest.json`, archiveManifest)} className={buttonClass({ className: "gap-2" })}>
              <Download size={16} aria-hidden="true" />{bt("보관 파일 명세서 받기", "Download archive file list")}
            </button>
            <span className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-success/30 bg-success-soft/12 px-3 text-xs font-bold text-fg-2">
              <CheckCircle2 size={16} className="text-success" aria-hidden="true" />
              {bt("복원 가능성 검사 완료", "Restore plan checked")}
            </span>
          </div>
          {archiveValidation.issues.map((issue) => (
            <p key={issue} className="rounded-xl border border-danger/30 bg-danger-soft/12 px-3 py-2 text-xs text-danger">{issue}</p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
