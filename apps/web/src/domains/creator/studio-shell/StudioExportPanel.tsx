import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Film,
  Globe2,
  Layers,
  ListOrdered,
  RefreshCw,
} from "lucide-react";

import { Suspense, useId, useMemo, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { buildExportPreflightReport } from "../export/studio-export-preflight-report";
import {
  STUDIO_UNIFIED_PUBLISH_PROFILES,
  evaluateCommercialExportPreflight,
} from "../export/studio-unified-preflight-contract";
import {
  buildWebtoonPsdExportManifest,
  negotiateTimelapseWebmMimeType,
} from "../export/studio-timelapse-and-psd-exporter";
import type { StudioPublishProfile } from "../studio-publish-preflight";
import { studioProjectSectionHref } from "../studio-project-views";
import { studioExportSignal } from "./studio-export-signal";
import { StudioExportCheckFold } from "./StudioExportCheckFold";
import { StudioExportFormatFold } from "./StudioExportFormatFold";
import { StudioExportTargetPicker } from "./StudioExportTargetPicker";
import { StudioExportAdvancedDetails } from "./StudioExportAdvancedDetails";
import { StudioExportPreflightFindingsList } from "./StudioExportPreflightFindingsList";
import { StudioExportScopeSummaryCard } from "./StudioExportScopeSummaryCard";
import { StudioExportPageMap } from "./StudioWorkflowExamples";
import { useStudioExportPanelController } from "./useStudioExportPanelController";

const StudioBrowserCreationToolsHub = lazyRetry(
  () => import("../browser-creation-tools/StudioBrowserCreationToolsHub"),
  "StudioBrowserCreationToolsHub",
);

const StudioPublishMarketingPackPanel = lazyRetry(
  () =>
    import("../publishing/marketing-assets/StudioPublishMarketingPackPanel").then((module) => ({
      default: module.StudioPublishMarketingPackPanel,
    })),
  "StudioPublishMarketingPackPanel",
);

/** 넓은 화면에서는 접기를 두 줄로 놓고, 펼친 접기만 한 줄을 다 쓴다. */
const FOLD_CLASS = "min-w-0 lg:open:col-span-2";
const QUIET_LINK_CLASS =
  "inline-flex min-h-11 min-w-0 items-center gap-1.5 text-sm font-semibold text-fg-2 hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const FLAT_SUMMARY_CLASS =
  "flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] [&::-webkit-details-marker]:hidden";

/**
 * 초보자도 올릴 곳과 파일 형식만 고르면 실제 원고 해상도·선택 순서와 플랫폼 권장 규격·용량 추정치를 구분해 대조 점검하고,
 * 비로그인 로컬 편집기 파일 저장과 로그인 후 커뮤니티 공개 게시를 일치된 설정으로 이어 가는 출고 패널.
 */
interface StudioExportPanelProps {
  projectId: string;
  locale: "ko" | "en";
}

export function StudioExportPanel(props: StudioExportPanelProps) {
  const session = useSession();
  const owner = !session.ready ? undefined : session.status === "authenticated" ? session.data.user.id : null;
  return <StudioExportPanelContent key={JSON.stringify([props.projectId, session.ready, owner])} {...props} owner={owner} />;
}

function StudioExportPanelContent({ projectId, locale, owner }: StudioExportPanelProps & {
  owner: string | null | undefined;
}) {
  const bt = useBilingual("StudioExportPanel");
  const sectionId = useId();
  const {
    workspaceError,
    manuscript,
    target,
    profile,
    draft,
    effectiveDraft,
    recommendedDraft,
    scopeSummary,
    hasCustomSpec,
    isAtActualManuscriptSize,
    displayedResult,
    projectFacts,
    returnHref,
    editorHref,
    communityPublishHref,
    message,
    error,
    selectTarget,
    resetToRecommendedSpec,
    patch,
    retryFromError,
    handleChangeSelectionMode,
    handleChangeSelectionExpression,
    syncReturnStateInHistory,
    runPreflight,
  } = useStudioExportPanelController(projectId, locale, owner);

  const [publishProfile, setPublishProfile] = useState<StudioPublishProfile>("generic");
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [nextGenHubOpen, setNextGenHubOpen] = useState(false);
  const [marketingPackOpen, setMarketingPackOpen] = useState(false);
  const estimatedMb = Math.max(
    0.1,
    Math.round((draft.estimatedFileSizeBytes / 1024 / 1024) * 10) / 10,
  );
  const unifiedPreflight = useMemo(
    () =>
      evaluateCommercialExportPreflight({
        exportTarget: target,
        publishProfile,
        documentWidthPx: draft.width,
        documentHeightPx: draft.height,
        bubbles:
          effectiveDraft.minimumTextPx && effectiveDraft.minimumTextPx > 0
            ? [
                {
                  id: "min-text-sample",
                  text: "최소 대사 가독성 기준",
                  fontSizePx: effectiveDraft.minimumTextPx,
                  topY: 64,
                  bottomY: 128,
                },
              ]
            : [],
        assets:
          projectFacts.blockedAssets > 0
            ? [
                {
                  assetId: "blocked-rights-bom",
                  name: `권리 확인 필요 소재 ${projectFacts.blockedAssets}건`,
                  licenseCode: "NON-COMMERCIAL",
                },
              ]
            : [],
      }),
    [
      draft.height,
      draft.width,
      effectiveDraft.minimumTextPx,
      projectFacts.blockedAssets,
      publishProfile,
      target,
    ],
  );
  const plannedSliceCount = unifiedPreflight.smartSlice.sliceCount;
  // 규격·스마트폰·출처 표시를 한 보고서로 묶어 보여 준다. 내보내기 동작은 그대로다.
  const preflightReport = useMemo(() => {
    if (draft.width <= 0 || draft.height <= 0) return null;
    const boundaries = [...new Set(unifiedPreflight.smartSlice.safeSliceYs)]
      .filter((y) => y > 0 && y < draft.height)
      .sort((a, b) => a - b);
    const segmentHeightsPx = [...boundaries, draft.height].map(
      (bottom, index) => bottom - (boundaries[index - 1] ?? 0),
    );
    const sourceTotalHeight = scopeSummary.actual.sourceSelectedTotalHeight;
    const scaleY = sourceTotalHeight && sourceTotalHeight > 0
      ? draft.height / sourceTotalHeight
      : 1;
    let pageOffsetY = 0;
    const cuts = scopeSummary.actual.selectedPages.flatMap((page) => {
      const offsetY = pageOffsetY;
      pageOffsetY += page.height * scaleY;
      return (page.cutBounds ?? []).map((cut, index) => ({
        id: `${page.id}-cut-${index + 1}`,
        topY: offsetY + cut.y * scaleY,
        bottomY: offsetY + (cut.y + cut.height) * scaleY,
      }));
    });
    return buildExportPreflightReport({
      target,
      format: draft.format,
      widthPx: draft.width,
      heightPx: draft.height,
      segmentHeightsPx,
      estimatedTotalBytes: draft.estimatedFileSizeBytes,
      ...(publishProfile === "webtoon"
        ? { platformId: "webtoon-canvas" as const }
        : publishProfile === "tapas"
          ? { platformId: "tapas" as const }
          : {}),
      phone: {
        cuts,
        bubbles:
          effectiveDraft.minimumTextPx && effectiveDraft.minimumTextPx > 0
            ? [{
                id: "min-text-sample",
                text: "",
                fontSizePx: effectiveDraft.minimumTextPx,
                topY: 0,
                bottomY: 64,
              }]
            : [],
        sliceBoundaryYsPx: boundaries,
      },
      provenance: {
        aiGeneratedCount: effectiveDraft.aiGeneratedObjectIds.length,
        disclosurePrepared: effectiveDraft.aiDisclosurePrepared,
        plannedFormats: [draft.format],
        sidecarReceiptPlanned: false,
      },
    });
  }, [
    draft.estimatedFileSizeBytes,
    draft.format,
    draft.height,
    draft.width,
    effectiveDraft.aiDisclosurePrepared,
    effectiveDraft.aiGeneratedObjectIds.length,
    effectiveDraft.minimumTextPx,
    publishProfile,
    scopeSummary.actual.selectedPages,
    scopeSummary.actual.sourceSelectedTotalHeight,
    target,
    unifiedPreflight.smartSlice.safeSliceYs,
  ]);
  const psdAndTimelapseSpec = useMemo(() => {
    const psd = buildWebtoonPsdExportManifest({
      widthPx: draft.width,
      heightPx: draft.height,
      layers: [],
    });
    const webmMime = negotiateTimelapseWebmMimeType(
      typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
        ? (mime) => MediaRecorder.isTypeSupported(mime)
        : undefined,
    );
    return { psdGroupCount: psd.groups.length, webmMime };
  }, [draft.height, draft.width]);
  const signal = studioExportSignal({
    report: preflightReport,
    result: displayedResult,
    facts: projectFacts,
    requireRights: profile.requireRightsClearance === true,
  });

  const currentStep = displayedResult?.status === "pass" && scopeSummary.actual.selectionValid ? 2
    : displayedResult ? 1 : 0;
  const rememberSettings = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    syncReturnStateInHistory(false);
  };

  const steps = [
    { id: "target", label: bt("① 올릴 곳 선택", "1. Pick destination") },
    { id: "check", label: bt("② 현재 상태 검사", "2. Check status") },
    { id: "final", label: bt("③ 편집기에서 파일 저장", "3. Export file") },
  ];
  return (
    <section className="min-w-0" aria-labelledby="project-export-title" data-testid="studio-export-panel">
      {workspaceError || error ? (
        <div
          role="group"
          aria-label={bt("사전검사 오류 복구", "Preflight error recovery")}
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/35 bg-danger-soft/20 px-3 py-2 text-xs font-semibold text-danger"
        >
          <p role="alert" className="min-w-0 break-words">
            {error ?? workspaceError}
          </p>
          <button
            type="button"
            onClick={retryFromError}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-0 gap-1.5 break-words" })}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {bt("다시 시도", "Try again")}
          </button>
        </div>
      ) : null}

      <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-8">
        <div className="min-w-0">
          <h2 id="project-export-title" className="break-keep text-lg font-bold text-fg">
            {bt("어디에 올리나요", "Where will it go?")}
          </h2>
          <StudioExportTargetPicker
            id={`${sectionId}-target`}
            target={target}
            open={targetsOpen}
            onOpenChange={setTargetsOpen}
            onSelect={selectTarget}
          />
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <StudioExportPageMap actual={scopeSummary.actual} format={draft.format} />
        </div>

        <div className="min-w-0 space-y-4">
          {message ? (
            <p
              role="status"
              className="break-words rounded-xl border border-success/30 bg-success-soft/20 px-3 py-2 text-xs font-semibold text-success"
            >
              {message}
            </p>
          ) : null}
          <div id={`${sectionId}-check`} tabIndex={-1} className="min-w-0">
            <StudioExportCheckFold
              projectId={projectId}
              open={checksOpen}
              onOpenChange={setChecksOpen}
              signal={signal}
              report={preflightReport}
              result={displayedResult}
              gate={unifiedPreflight.gateReport}
              facts={projectFacts}
              requireRights={profile.requireRightsClearance === true}
              checking={owner === undefined}
              onRun={runPreflight}
            >
              {displayedResult?.findings.length ? (
                <StudioExportPreflightFindingsList
                  findings={displayedResult.findings}
                  baseEditorHref={manuscript?.localEditorHref ?? null}
                  returnHref={returnHref}
                  onBeforeJump={syncReturnStateInHistory}
                />
              ) : null}
            </StudioExportCheckFold>
          </div>

          <div
            id={`${sectionId}-final`}
            tabIndex={-1}
            role="group"
            aria-label={bt("최종 출력 이동", "Final export navigation")}
            className="min-w-0"
          >
            {scopeSummary.actual.selectionValid ? (
              <Link
                href={editorHref}
                data-testid="studio-export-finalize-link"
                className={buttonClass({
                  variant: signal.grade === "blocked" ? "outline" : "solid",
                  className: "min-h-12 w-full min-w-0 gap-2 break-keep",
                })}
              >
                {bt("편집기에서 최종 출력", "Finalize in editor")}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : (
              <button
                type="button"
                disabled
                data-testid="studio-export-finalize-link"
                className={buttonClass({ variant: "outline", className: "min-h-12 w-full min-w-0 gap-2 break-keep opacity-50" })}
              >
                {bt("페이지 범위 수정 후 최종 출력", "Fix page range to export")}
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-5">
              <Link
                href={manuscript?.localEditorHref ?? `/studio/p/${encodeURIComponent(projectId)}/cut`}
                data-testid="studio-export-return-workspace-link"
                className={QUIET_LINK_CLASS}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span>
                  {bt("작업공간으로 돌아가기", "Return to workspace")}
                  <span className="sr-only">{bt(" (파일 미생성)", " (no file saved)")}</span>
                </span>
              </Link>
              {manuscript ? (
                <Link href={communityPublishHref} data-testid="studio-export-community-publish" className={QUIET_LINK_CLASS}>
                  <Globe2 size={15} aria-hidden="true" />
                  <span>
                    {bt("커뮤니티 공개 게시", "Publish to community")}
                    <span className="sr-only">{bt(" (로그인)", " (sign in)")}</span>
                  </span>
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 grid min-w-0 items-start gap-3 lg:grid-cols-2">
        <StudioExportFormatFold
          className={FOLD_CLASS}
          profile={profile}
          draft={draft}
          recommendedDraft={recommendedDraft}
          hasCustomSpec={hasCustomSpec}
          isAtActualManuscriptSize={isAtActualManuscriptSize}
          estimatedMb={estimatedMb}
          plannedSliceCount={plannedSliceCount}
          extraSpec={psdAndTimelapseSpec}
          onFormatChange={(format) => patch("format", format)}
          onReset={resetToRecommendedSpec}
        />
        <SiteDisclosure
          className={FOLD_CLASS}
          title={bt("페이지와 용량", "Pages and size")}
          icon={Layers}
          badge={
            <span className={cn("text-sm font-semibold tabular-nums", scopeSummary.actual.selectionValid ? "text-fg-2" : "text-bad")}>
              {scopeSummary.actual.selectedPages.length}P
            </span>
          }
        >
          <StudioExportScopeSummaryCard
            format={draft.format}
            summary={scopeSummary}
            onChangeSelectionMode={handleChangeSelectionMode}
            onChangeSelectionExpression={handleChangeSelectionExpression}
          />
        </SiteDisclosure>
        <SiteDisclosure
          className={FOLD_CLASS}
          title={bt("연재 규격과 순서", "Publishing specs and steps")}
          icon={ListOrdered}
        >
          <ol aria-label={bt("내보내기 3단계 요약", "3-step export summary")} className="studio-export-route">
            {steps.map(({ id, label }, index) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={currentStep === index ? "step" : undefined}
                  aria-controls={`${sectionId}-${id}`}
                  onClick={() => {
                    // 접힌 칸은 초점을 받지 못하므로 먼저 펴서 그린 뒤에 옮긴다.
                    flushSync(() => {
                      if (id === "target") setTargetsOpen(true);
                      if (id === "check") setChecksOpen(true);
                    });
                    const target = document.getElementById(`${sectionId}-${id}`);
                    target?.focus({ preventScroll: true });
                    target?.scrollIntoView?.({ block: "start", inline: "nearest" });
                  }}
                >
                  {label}
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs tabular-nums text-fg-3">
            {bt(`규격 기준 ${profile.policyVersion} · 파일로 저장해도 공개되지 않아요`, `Specs ${profile.policyVersion} · Saving a file does not publish it`)}
          </p>
          <div
            role="group"
            aria-label={bt("연재 게시 프로필", "Publishing profile")}
            data-testid="studio-export-publish-profiles"
            className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/60 pt-3 text-xs"
          >
            <span className="font-bold text-fg-2">{bt("게시 프로필 연계", "Publish profile")}</span>
            {STUDIO_UNIFIED_PUBLISH_PROFILES.map((entry) => {
              const active = publishProfile === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`studio-export-profile-${entry.id}`}
                  onClick={() => setPublishProfile(entry.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {bt(entry.labelKo, entry.labelEn)}
                </button>
              );
            })}
            <span className="text-xs text-fg-3 break-keep">{unifiedPreflight.mobileLegibility.summaryKo}</span>
          </div>
        </SiteDisclosure>
        <StudioExportAdvancedDetails
          className={FOLD_CLASS}
          draft={effectiveDraft}
          profile={profile}
          estimatedMb={estimatedMb}
          onPatch={patch}
        />
        <SiteDisclosure className={FOLD_CLASS} title={bt("다음 화", "Next episode")} icon={CalendarDays}>
          <nav
            aria-label={bt("다음 화 준비", "Plan the next episode")}
            className="flex flex-wrap items-center gap-x-6"
            data-testid="studio-export-next-episode"
          >
            <Link
              href={studioProjectSectionHref(projectId, "story", "episodes")}
              onClick={rememberSettings}
              prefetch={false}
              className={QUIET_LINK_CLASS}
            >
              <BookOpen size={17} aria-hidden="true" />
              {bt("회차 목록", "Episodes")}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link href="/production" onClick={rememberSettings} prefetch={false} className={QUIET_LINK_CLASS}>
              <CalendarDays size={17} aria-hidden="true" />
              {bt("팀 마감", "Team deadlines")}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </nav>
        </SiteDisclosure>
        <SiteDisclosure className={FOLD_CLASS} title={bt("영상·표지", "Clips and covers")} icon={Film} bodyClassName="py-1 sm:py-2">
          <details
            data-testid="studio-export-nextgen-hub"
            open={nextGenHubOpen}
            onToggle={(event) => setNextGenHubOpen(event.currentTarget.open)}
            className="group/clips min-w-0"
          >
            <summary className={FLAT_SUMMARY_CLASS}>
              {bt("30초 컷츠와 웹용 영상 만들기", "Make 30-second clips and web videos")}
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-3 group-open/clips:rotate-180" />
            </summary>
            {nextGenHubOpen ? (
              <Suspense
                fallback={
                  <div role="status" className="py-3 text-xs font-semibold text-fg-2">
                    {bt("빠른 웹 인코딩 도구와 30초 컷츠 내보내기를 불러오는 중이에요…", "Loading fast web export & 30s Cuts tools…")}
                  </div>
                }
              >
                <StudioBrowserCreationToolsHub
                  projectId={projectId}
                  locale={locale}
                  manuscriptWidth={draft.width}
                  manuscriptHeight={draft.height}
                />
              </Suspense>
            ) : null}
          </details>
          <details
            data-testid="studio-export-marketing-pack"
            open={marketingPackOpen}
            onToggle={(event) => setMarketingPackOpen(event.currentTarget.open)}
            className="group/cover min-w-0 border-t border-line/60"
          >
            <summary className={FLAT_SUMMARY_CLASS}>
              {bt("공유용 이미지와 단행본 표지 만들기", "Make a share image or a print cover")}
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-3 group-open/cover:rotate-180" />
            </summary>
            {marketingPackOpen ? (
              <Suspense
                fallback={
                  <div role="status" className="py-3 text-xs font-semibold text-fg-2">
                    {bt("공유 이미지와 표지 도구를 불러오고 있어요…", "Loading OG share card & print cover generator…")}
                  </div>
                }
              >
                <StudioPublishMarketingPackPanel projectId={projectId} seriesTitle={manuscript?.documentTitle} />
              </Suspense>
            ) : null}
          </details>
        </SiteDisclosure>
      </div>
    </section>
  );
}
