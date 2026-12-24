import { Archive, CheckCircle2, CircleAlert, Download, FileArchive, FileCheck2, RefreshCw, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatNumber } from "@/shared/lib/format";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { WEBTOON_PLATFORM_SPECS, type WebtoonImageFormat, type WebtoonPlatformId } from "../assistant/webtoon-platform-spec-validator";
import { createStudioPlatformDeliveryPlan, STUDIO_PLATFORM_DELIVERY_IDS, type StudioPlatformSourceStatus } from "./studio-platform-delivery-plan";
import { readSavedDocumentCanvas, type SavedDocumentCanvas } from "./studio-manuscript-export-facts";
import { useStudioProjectDocuments } from "./useStudioProjectDocuments";
import { useStudioProjectWorkspace } from "./useStudioProjectWorkspace";

const FIELD_CLASS = "mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg";

function statusTone(status: string): string {
  if (status === "pass") return "border-success/30 bg-success-soft/15 text-success";
  if (status === "fail") return "border-danger/35 bg-danger-soft/15 text-danger";
  return "border-warning/35 bg-warning-soft/15 text-warning";
}

function labelForStatus(status: string, bt: (ko: string, en: string) => string): string {
  if (status === "pass") return bt("규격 적합", "Pass");
  if (status === "fail") return bt("수정 필요", "Fix required");
  return bt("확인 필요", "Review");
}

function sourceLabel(
  status: StudioPlatformSourceStatus,
  requiresOfficialRecheck: boolean,
  bt: (ko: string, en: string) => string,
): string {
  if (status === "official") {
    return requiresOfficialRecheck
      ? bt("공식 문서 간 차이", "Official sources differ")
      : bt("공식 출처", "Official source");
  }
  return status === "unverified"
    ? bt("미검증 수치 포함", "Includes unverified values")
    : bt("외부 출처 포함", "Includes external sources");
}

function downloadJson(fileName: string, value: unknown): void {
  const href = URL.createObjectURL(new Blob([`${JSON.stringify(value, null, 2)}\n`], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.click();
  URL.revokeObjectURL(href);
}

function Metric({ label, value }: { readonly label: string; readonly value: string | number }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <p className="text-xs font-semibold text-fg-3">{label}</p>
      <b className="mt-1 block truncate text-base text-fg">{value}</b>
    </div>
  );
}

/**
 * 저장된 원고의 크기를 연재처 규격표와 견준다. 그림과 원본 파일은 여기서 만들지 않고,
 * 실제로 만드는 편집기 메뉴로 보낸다.
 */
export function StudioProjectDeliveryPanel({ projectId }: { readonly projectId: string }) {
  const bt = useBilingual("StudioProjectDeliveryPanel");
  const l = useBilingualLocalizer("studioDelivery");
  const language = useI18n((state) => state.lang);
  const locale = language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
  const session = useSession();
  const owner = !session.ready ? undefined : session.status === "authenticated" ? session.data.user.id : null;
  const workspace = useStudioProjectWorkspace(projectId, locale);
  const documents = useStudioProjectDocuments(projectId, locale, "active");
  const [platformId, setPlatformId] = useState<WebtoonPlatformId>("webtoon-canvas");
  const [platformDocumentId, setPlatformDocumentId] = useState("");
  const [outputFormat, setOutputFormat] = useState<WebtoonImageFormat>("jpg");
  const [readAt, setReadAt] = useState(() => new Date().toISOString());
  const [reading, setReading] = useState<{ readonly key: string; readonly canvas: SavedDocumentCanvas | null } | null>(null);

  const webtoonDocuments = useMemo(() => documents.documents.filter((document) => (
    document.kind === "webtoon" || document.defaultWorkspace === "comic"
  )), [documents.documents]);
  const reviewDocumentId = workspace.state?.reviewSession.documentId;
  const selectedDocument = useMemo(() => (
    webtoonDocuments.find((document) => document.id === platformDocumentId)
      ?? webtoonDocuments.find((document) => document.id === reviewDocumentId)
      ?? webtoonDocuments[0]
      ?? null
  ), [platformDocumentId, reviewDocumentId, webtoonDocuments]);

  // 편집기에서 바꾼 폭과 늘린 쪽은 문서 목록에 적히지 않으므로 저장된 원고를 직접 읽는다.
  const readKey = selectedDocument && owner !== undefined ? JSON.stringify([projectId, selectedDocument.id, owner, readAt]) : null;
  useEffect(() => {
    if (!readKey || !selectedDocument || owner === undefined) return undefined;
    let current = true;
    void readSavedDocumentCanvas(window.localStorage, projectId, selectedDocument, owner).then((canvas) => {
      if (current) setReading({ key: readKey, canvas });
    });
    return () => { current = false; };
  }, [owner, projectId, readKey, selectedDocument]);
  const settled = readKey !== null && reading?.key === readKey;
  const saved = settled ? reading.canvas : null;
  const checkedDocument = useMemo(
    () => (selectedDocument && saved ? { ...selectedDocument, ...saved } : selectedDocument),
    [saved, selectedDocument],
  );

  const platformSpec = WEBTOON_PLATFORM_SPECS[platformId];
  const selectedFormat: WebtoonImageFormat = platformSpec.allowedFormats.includes(outputFormat)
    ? outputFormat
    : platformSpec.allowedFormats[0] ?? "png";
  const plan = useMemo(() => createStudioPlatformDeliveryPlan({
    projectId,
    document: checkedDocument,
    platformId,
    format: selectedFormat,
    generatedAt: readAt,
  }), [checkedDocument, platformId, projectId, readAt, selectedFormat]);
  const documentHref = selectedDocument
    ? `/studio/p/${encodeURIComponent(projectId)}/d/${encodeURIComponent(selectedDocument.id)}?workspace=${encodeURIComponent(selectedDocument.defaultWorkspace)}`
    : null;

  const sizeText = (document: { readonly width: number | null; readonly height: number | null }) => (
    document.width === null || document.height === null
      ? bt("크기 정보 없음", "Dimensions unavailable")
      : `${formatNumber(document.width)} × ${formatNumber(document.height)}px`
  );

  return (
    <section className="rounded-3xl border border-line bg-card p-4 pb-24 shadow-sm sm:p-6 sm:pb-6" aria-labelledby="delivery-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="delivery-title" className="flex items-center gap-2 text-xl font-bold tracking-tight text-fg">
            <FileCheck2 size={18} className="shrink-0 text-accent" aria-hidden="true" />
            {bt("올릴 곳을 고르고 규격부터 확인", "Choose a destination and check its rules")}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
            {bt("저장된 원고의 크기를 플랫폼별 규격표와 비교해요. 출처가 약한 수치는 원고를 막지 않고 공식 안내 재확인으로 구분해요.", "Compare the saved manuscript size with platform rules. Low-confidence values never block your work and are marked for official re-check.")}
          </p>
        </div>
        <span className={cn(
          "w-fit shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold",
          plan.requiresOfficialRecheck
            ? "border-warning/35 bg-warning-soft/15 text-warning"
            : "border-success/30 bg-success-soft/15 text-success",
        )}>
          {sourceLabel(plan.sourceStatus, plan.requiresOfficialRecheck, l)}
        </span>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[20rem_minmax(0,1fr)]" data-platform-delivery-readiness>
        <div className="space-y-4">
          <label className="block text-xs font-bold text-fg-2">
            {bt("원고", "Manuscript")}
            <select
              value={selectedDocument?.id ?? ""}
              disabled={webtoonDocuments.length === 0}
              onChange={(event) => setPlatformDocumentId(event.target.value)}
              className={cn(FIELD_CLASS, "disabled:opacity-60")}
            >
              {webtoonDocuments.length === 0 ? <option value="">{bt("웹툰 원고 없음", "No webtoon manuscript")}</option> : null}
              {webtoonDocuments.map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
            </select>
          </label>
          <label className="block text-xs font-bold text-fg-2">
            {bt("게시 플랫폼", "Publishing platform")}
            <select
              value={platformId}
              onChange={(event) => setPlatformId(event.target.value as WebtoonPlatformId)}
              className={FIELD_CLASS}
            >
              {STUDIO_PLATFORM_DELIVERY_IDS.map((candidate) => (
                <option key={candidate} value={candidate}>{WEBTOON_PLATFORM_SPECS[candidate].name}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-bold text-fg-2">
            {bt("출력 형식", "Output format")}
            <select
              value={selectedFormat}
              onChange={(event) => setOutputFormat(event.target.value as WebtoonImageFormat)}
              className={cn(FIELD_CLASS, "uppercase")}
            >
              {platformSpec.allowedFormats.map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}
            </select>
          </label>
        </div>

        <div className="space-y-3">
          {documents.error ? (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft/12 px-3 py-2 text-xs text-danger">{documents.error}</p>
          ) : null}
          {!selectedDocument ? (
            <div className="rounded-2xl border border-warning/35 bg-warning-soft/15 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
                <Smartphone size={17} className="text-warning" aria-hidden="true" />
                {bt("확인할 웹툰 원고가 없어요", "No webtoon manuscript to validate")}
              </h3>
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
          ) : !settled ? (
            <p role="status" className="rounded-2xl border border-line bg-panel p-4 text-xs text-fg-2">
              {bt("저장된 원고의 크기를 읽고 있어요.", "Reading the saved manuscript size.")}
            </p>
          ) : !checkedDocument || plan.status === "needs-document-size" ? (
            <div className="rounded-2xl border border-warning/35 bg-warning-soft/15 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
                <CircleAlert size={17} className="text-warning" aria-hidden="true" />
                {bt("원고 크기 정보가 필요해요", "Manuscript dimensions are required")}
              </h3>
              <p className="mt-2 text-xs leading-5 text-fg-2">
                {bt("이 문서의 크기를 찾지 못해 규격에 맞는지 계산하지 않았어요. 편집기에서 원고를 열어 저장한 뒤 다시 읽어 주세요.", "We could not find this document's size, so no result was worked out. Open and save it in the editor, then read it again.")}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-panel p-4">
                <div>
                  <h3 className="text-sm font-bold text-fg">{plan.platformName}</h3>
                  <p className="mt-1 text-xs leading-5 text-fg-2">{`${selectedDocument.title} · ${sizeText(checkedDocument)} · ${selectedFormat.toUpperCase()}`}</p>
                  <p data-testid="delivery-size-source" className="mt-1 text-xs leading-5 text-fg-3">
                    {saved
                      ? saved.pageCount > 1
                        ? formatI18nTemplate(bt("이 기기에 저장된 원고 {count}쪽을 이어 붙인 크기예요.", "This is the size of {count} saved pages joined together."), { count: saved.pageCount })
                        : bt("이 기기에 저장된 원고에서 읽은 크기예요.", "This size was read from the manuscript saved on this device.")
                      : bt("저장된 원고를 찾지 못해 문서를 만들 때 정한 크기로 비교했어요.", "No saved manuscript was found, so this uses the size chosen when the document was created.")}
                  </p>
                </div>
                <span className={cn("shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold", statusTone(plan.grade ?? "warn"))}>
                  {labelForStatus(plan.grade ?? "warn", l)}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <Metric label={bt("현재 가로", "Current width")} value={checkedDocument.width === null ? "—" : `${checkedDocument.width}px`} />
                <Metric label={bt("권장 가로", "Recommended width")} value={`${platformSpec.recommendedWidthPx}px`} />
                <Metric label={bt("권장 분할", "Suggested slices")} value={plan.recommendedSliceCount ?? "—"} />
                <Metric label={bt("문서 페이지", "Document pages")} value={checkedDocument.pageCount} />
              </div>
              {plan.issues.length === 0 ? (
                <div className="flex items-start gap-3 rounded-xl border border-success/30 bg-success-soft/12 p-3">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                  <p className="text-xs leading-5 text-fg-2">
                    {bt("현재 확인 가능한 폭·높이·형식 규격에 맞아요. 파일 용량과 썸네일은 실제 출력 후 마지막으로 확인하세요.", "The available width, height and format checks pass. Verify final file size and thumbnails after rendering.")}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {plan.issues.slice(0, 5).map((issue, index) => (
                    <article key={`${issue.field}-${index}`} className={cn("rounded-xl border px-3 py-2", statusTone(issue.grade))}>
                      <p className="text-xs font-bold">{issue.message}</p>
                      <p className="mt-1 text-xs leading-5 opacity-90">{issue.recommendation}</p>
                    </article>
                  ))}
                </div>
              )}
              <button
                type="button"
                disabled={!plan.checklist}
                onClick={() => plan.checklist && downloadJson(`${projectId}-${platformId}-delivery-checklist.json`, plan.checklist)}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-2" })}
              >
                <Download size={15} aria-hidden="true" />
                {bt("플랫폼 체크리스트 받기", "Download platform checklist")}
              </button>
            </>
          )}
          {selectedDocument ? (
            <button
              type="button"
              onClick={() => setReadAt(new Date().toISOString())}
              className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 gap-2" })}
            >
              <RefreshCw size={15} aria-hidden="true" />
              {bt("원고 다시 읽기", "Read the manuscript again")}
            </button>
          ) : null}
        </div>
      </div>

      <section className="mt-6 border-t border-line pt-5" aria-labelledby="delivery-files-title">
        <h3 id="delivery-files-title" className="text-lg font-bold text-fg">{bt("실제 파일 받기", "Get the actual files")}</h3>
        <p className="mt-1 text-sm leading-6 text-fg-2">{bt("그림과 원본 파일은 편집기에서 만들어요.", "Images and originals are made in the editor.")}</p>
        <ul className="mt-3 grid gap-3 lg:grid-cols-2">
          <li className="rounded-2xl border border-line bg-panel p-4">
            <p className="flex items-center gap-2 text-sm font-bold text-fg"><FileArchive size={16} className="text-accent" aria-hidden="true" />{bt("파일 → 게시 패키지", "File → Publish package")}</p>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              {bt("규격에 맞춘 그림과 썸네일, 크레딧을 ZIP 하나로 받아요. 게시 전 점검에서 막힌 항목이 없어야 만들 수 있어요.", "Get images cut to the spec, thumbnails and credits in one ZIP. It can be made once the pre-publish checks have no blocking items.")}
            </p>
          </li>
          <li className="rounded-2xl border border-line bg-panel p-4">
            <p className="flex items-center gap-2 text-sm font-bold text-fg"><Archive size={16} className="text-accent" aria-hidden="true" />{bt("파일 → 아카이브 백업", "File → Archive backup")}</p>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              {bt("원고와 쓴 그림, 마스크를 한 파일에 담아요. 다른 기기로 옮기거나 오래 보관할 때 이 파일을 남겨 두세요.", "Keep the manuscript, its images and masks in one file. Save it when you move to another device or want a long-term copy.")}
            </p>
          </li>
        </ul>
        {documentHref ? (
          <Link href={documentHref} className={buttonClass({ variant: "outline", className: "mt-3 min-h-11" })}>
            {bt("원고 열고 파일 받기", "Open the manuscript")}
          </Link>
        ) : null}
      </section>
    </section>
  );
}
