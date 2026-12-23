import { ArrowRight, Box, CheckCircle2, CircleDashed, Download, FlaskConical, Images, Link2, ListOrdered, Plug, Plus, Scale, Search, Settings2, Terminal, Workflow, Wrench } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { ShowcaseMoreGrid } from "../publishing/ShowcaseMoreGrid";
import { StudioMcpCliBridgePanel } from "./StudioMcpCliBridgePanel";
import { StudioProductionEcosystemWorkbench } from "./StudioProductionEcosystemWorkbench";
import { resolveStudioEcosystemWorkbenchTabId } from "./studio-ecosystem-workbench-tabs";
import { StudioProductionJobWorkspace } from "./StudioProductionJobWorkspace";
import { StudioToonBridgeConnectionCard } from "./StudioToonBridgeConnectionCard";
import { focusToolchainSetup, TOOLCHAIN_SETUP_ID } from "./toolchain-setup";
import { ToolchainPipelineVisualHud } from "./ToolchainPipelineVisualHud";
import { ToolchainVisualHeroStrip } from "./ToolchainVisualHeroStrip";
import {
  ProfileSelector,
  ToolchainCategoryIcon,
  ToolchainPageHeader,
  ToolStatusBadge,
  type ToolchainPageMode,
} from "./ToolchainParts";
import {
  admitStudioProductionTool,
  groupStudioProductionTools,
  STUDIO_PRODUCTION_CATEGORIES,
  STUDIO_PRODUCTION_TOOLS,
  type StudioProductionTool,
  type StudioToolchainProfileId,
} from "./studio-production-toolchain";
import {
  buildStudioProductionToolchainCsv,
  downloadStudioProductionToolchainCsv,
  parseBridgeTrackParam,
  parseToolchainStateFilterParam,
  type BridgeTrackId,
  type ToolchainStateFilter,
} from "./studio-production-toolchain-csv";
import {
  categoryEnglish,
  commercialUseLabel,
  countToolStates,
  deploymentLabel,
  maturityLabel,
  resolveStudioToolState,
  TOOL_STATE_HINTS,
  TOOL_STATE_LABELS,
  TOOL_STATE_ORDER,
  type StudioToolState,
} from "./studio-production-toolchain-labels";
import {
  loadStudioToolchainProfile,
  saveStudioToolchainProfile,
} from "./studio-production-toolchain-preferences";
import { projectIdFromSearch, withProject } from "./toolchain-links";
import { useStudioToonBridgeConnection, type StudioToonBridgeConnectionState } from "./useStudioToonBridgeConnection";


const AREA_CARD_INITIAL = 6;

const FLOW_SCREENSHOTS: readonly {
  readonly src: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly altKo: string;
  readonly altEn: string;
}[] = [
  { src: "/brand/product-tour/02-plan.png", labelKo: "1 · 기획", labelEn: "1 · Plan", altKo: "작품 기획 화면", altEn: "Planning a work" },
  { src: "/brand/product-tour/03-draw.png", labelKo: "2 · 그리기", labelEn: "2 · Draw", altKo: "원고 그리기 화면", altEn: "Drawing a manuscript" },
  { src: "/brand/product-tour/07-production.png", labelKo: "3 · 제작·검토", labelEn: "3 · Produce & review", altKo: "제작과 검토 화면", altEn: "Producing and reviewing" },
];

function handleToggleGroupKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) {
    return;
  }
  const group = event.currentTarget.parentElement;
  if (!group) return;
  const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
  if (buttons.length === 0) return;
  const currentIndex = buttons.indexOf(event.currentTarget);
  if (currentIndex === -1) return;
  event.preventDefault();
  let nextIndex = currentIndex;
  if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (currentIndex + 1) % buttons.length;
  else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
  else if (event.key === "Home") nextIndex = 0;
  else if (event.key === "End") nextIndex = buttons.length - 1;
  buttons[nextIndex]?.focus();
}

function useToolStates(profile: StudioToolchainProfileId, connection: StudioToonBridgeConnectionState) {
  return useMemo(() => {
    const probeByTool = new Map(connection.probes.map((probe) => [probe.toolId, probe]));
    return new Map(STUDIO_PRODUCTION_TOOLS.map((tool) => [
      tool.id,
      { state: resolveStudioToolState(tool, profile, probeByTool.get(tool.id)), probe: probeByTool.get(tool.id) },
    ]));
  }, [connection.probes, profile]);
}

function ToolchainStartSteps({
  projectId,
  connected,
  readyCount,
}: {
  readonly projectId: string | null;
  readonly connected: boolean;
  readonly readyCount: number;
}) {
  const bt = useBilingual("ToolchainStartSteps");
  const steps = [
    {
      done: connected,
      title: bt("로컬 실행기 연결", "Connect the local runner"),
      status: connected ? bt("연결됨", "Connected") : bt("연결 필요", "Needs connection"),
      body: bt("원본 앱과 격리된 로컬 실행기(ToonBridge)", "Isolated local runner (ToonBridge) on this PC"),
      href: withProject("/studio/engines", projectId),
      action: bt("실행기 연결하기", "Connect the runner"),
    },
    {
      done: readyCount > 0,
      title: bt("설치된 도구 확인", "Check installed tools"),
      status: connected ? bt(`실행 준비 ${readyCount}개`, `${readyCount} ready`) : bt("연결 후 확인", "After connecting"),
      body: bt("설치·상업 라이선스 조건 자동 점검", "Auto-check install & commercial terms"),
      href: withProject("/studio/engines", projectId),
      action: bt("설치 상태 보기", "See install status"),
    },
    {
      done: false,
      title: bt("파일로 작업 실행", "Run a job with files"),
      status: readyCount > 0 ? bt("시작할 수 있어요", "Ready to start") : bt("도구 준비 후", "After tools are ready"),
      body: bt("결과·재현 영수증만 작업 이력에 보관", "Keep outputs & SHA-256 receipts in history"),
      href: withProject("/studio/jobs", projectId),
      action: bt("작업 큐 열기", "Open the job queue"),
    },
  ];
  return (
    <section aria-labelledby="toolchain-steps-title">
      <h2 id="toolchain-steps-title" className="font-display text-xl font-bold text-fg sm:text-2xl">{bt("3단계로 시작하기", "Get started in three steps")}</h2>
      <ol className="mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:thin] lg:grid lg:grid-cols-3 lg:overflow-visible lg:pb-0">
        {steps.map((step, index) => (
          <li key={step.title} className={cn("flex w-[82%] min-w-0 shrink-0 snap-start flex-col rounded-2xl border p-4 min-[480px]:w-[60%] sm:p-5 lg:w-auto", step.done ? "border-good/40 bg-good/8" : "border-line bg-panel/65")}>
            <div className="flex items-center justify-between gap-2">
              <span className={cn("grid size-9 place-items-center rounded-full text-sm font-bold", step.done ? "bg-good text-canvas" : "bg-accent-soft text-accent")} aria-hidden="true">
                {step.done ? <CheckCircle2 size={17} /> : index + 1}
              </span>
              <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", step.done ? "bg-good/15 text-fg" : "bg-raised text-fg-2")}>{step.status}</span>
            </div>
            <h3 className="mt-3 text-base font-bold text-fg">{step.title}</h3>
            <p className="mt-1 flex-1 text-xs leading-5 text-fg-3">{step.body}</p>
            <Link
              href={step.href}
              style={{ minHeight: "44px" }}
              className="mt-3 inline-flex min-h-11 scroll-my-24 items-center gap-1 self-start rounded-lg px-1 py-2 text-sm font-bold text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {step.action}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OverviewContent({
  profile,
  projectId,
  connection,
  initialTab,
  onProfileChange,
}: {
  readonly profile: StudioToolchainProfileId;
  readonly projectId: string | null;
  readonly connection: StudioToonBridgeConnectionState;
  readonly initialTab?: ReturnType<typeof resolveStudioEcosystemWorkbenchTabId>;
  readonly onProfileChange: (profile: StudioToolchainProfileId) => void;
}) {
  const bt = useBilingual("StudioProductionToolchainPage.overview");
  const [searchParams, setSearchParams] = useSearchParams();
  const [bridgeTrack, setBridgeTrack] = useState<BridgeTrackId>(() =>
    parseBridgeTrackParam(searchParams.get("track")),
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const groups = useMemo(() => groupStudioProductionTools(profile), [profile]);
  const states = useToolStates(profile, connection);
  const counts = useMemo(() => countToolStates([...states.values()].map((entry) => entry.state)), [states]);
  const admittedCount = groups.reduce((sum, group) => sum + group.tools.length, 0);
  const readyCount = counts.available;

  const selectBridgeTrack = (nextTrack: BridgeTrackId) => {
    setBridgeTrack(nextTrack);
    setCopiedLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTrack === "flamenco-render-queue") next.delete("track");
        else next.set("track", nextTrack);
        return next;
      },
      { replace: true },
    );
  };

  const handleCopyOverviewLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/toolchain${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportToolchainCsv = () => {
    const admittedTools = groups.flatMap((g) => g.tools);
    const stateMap = new Map([...states.entries()].map(([k, v]) => [k, v.state]));
    const csv = buildStudioProductionToolchainCsv(admittedTools, stateMap, profile);
    downloadStudioProductionToolchainCsv("toonstudio-production-toolchain.csv", csv);
  };

  return (
    <>
      <ToolchainPageHeader
        mode="overview"
        projectId={projectId}
        title={bt("제작 도구", "Toolchain")}
        lede={bt("외부 도구를 원본과 분리된 로컬 실행기로 연결하고 결과·재현 영수증만 남겨요.", "Connect external tools via an isolated local runner and keep only results and receipts.")}
        action={{ label: bt("작업 시작", "Start a job"), icon: Workflow, to: withProject("/studio/jobs", projectId) }}
        more={[
          { id: "copy-link", label: copiedLink ? bt("도구체인 링크 복사됨", "Copied link") : bt("도구체인 링크 복사", "Copy toolchain link"), icon: Link2, onSelect: () => { void handleCopyOverviewLink(); } },
          { id: "export-csv", label: bt("제작 도구·라이선스 CSV", "Export tools CSV"), icon: Download, onSelect: handleExportToolchainCsv },
        ]}
      />

      <ToolchainVisualHeroStrip />

      <ToolchainPipelineVisualHud
        connected={connection.connected}
        counts={counts}
        totalTools={STUDIO_PRODUCTION_TOOLS.length}
        activeTrack={bridgeTrack}
      />

      <div className="grid gap-3">
        <SiteDisclosure title={bt("시작 순서", "Getting started")} icon={ListOrdered} badge={<FoldCount value={3} />}>
      <ToolchainStartSteps projectId={projectId} connected={connection.connected} readyCount={readyCount} />
        </SiteDisclosure>
        <SiteDisclosure title={bt("영역별 도구", "Tools by area")} icon={Wrench} badge={<FoldCount value={admittedCount} />}>
      <section aria-labelledby="toolchain-areas-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-display text-xs font-bold uppercase tracking-wide text-accent">Connected workflows</p>
            <h2 id="toolchain-areas-title" className="mt-1 font-display text-xl font-bold text-fg sm:text-2xl">
              {bt("제작 영역별 도구", "Tools by production area")}
            </h2>
            <p className="mt-1 text-xs text-fg-3">
              {bt(`현재 프로필에서 ${admittedCount}개 도구 · ${groups.length}개 영역 · 전체 검토 ${STUDIO_PRODUCTION_TOOLS.length}개`, `${admittedCount} tools in ${groups.length} areas for this profile · ${STUDIO_PRODUCTION_TOOLS.length} reviewed in total`)}
            </p>
          </div>
          <Link
            href={withProject("/studio/engines", projectId)}
            style={{ minHeight: "44px" }}
            className="inline-flex min-h-11 scroll-my-24 items-center py-2 text-xs font-bold text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {bt("전체 상태 보기", "See every status")}
          </Link>
        </div>
        <div className="mt-4">
          <ShowcaseMoreGrid
            items={groups}
            itemKey={(group) => group.id}
            resetKey={profile}
            initial={AREA_CARD_INITIAL}
            step={AREA_CARD_INITIAL}
            className="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
            moreLabel={(remaining) => formatI18nTemplate(bt("더 보기 · 남은 영역 {count}개", "Show more · {count} areas left"), { count: remaining })}
            renderItem={(group) => (
              <article className="rounded-2xl border border-line bg-panel/55 p-4 sm:p-5" aria-labelledby={`toolchain-area-${group.id}`}>
                <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-card text-accent">
                    <ToolchainCategoryIcon categoryId={group.id} />
                  </span>
                  <div className="min-w-0">
                    <h3 id={`toolchain-area-${group.id}`} className="font-display text-base font-bold text-fg">{bt(group.name, categoryEnglish(group.id, group.name))}</h3>
                    <p className="text-xs text-fg-3">{bt(`${group.tools.length}개 도구`, `${group.tools.length} tools`)}</p>
                  </div>
                </div>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {group.tools.map((tool) => {
                    const state = states.get(tool.id)?.state ?? "unchecked";
                    return (
                      <li key={tool.id} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2">
                        <span aria-hidden="true" className={cn("size-1.5 rounded-full", state === "available" ? "bg-good" : state === "connector" ? "bg-cool" : "bg-fg-3")} />
                        {tool.name}
                        <span className="sr-only">· {bt(TOOL_STATE_LABELS[state].ko, TOOL_STATE_LABELS[state].en)}</span>
                      </li>
                    );
                  })}
                </ul>
              </article>
            )}
          />
        </div>
      </section>
        </SiteDisclosure>
        <SiteDisclosure title={bt("화면으로 보기", "See the screens")} icon={Images} badge={<FoldCount value={FLOW_SCREENSHOTS.length} />}>
      <section aria-labelledby="toolchain-flow-title">
        <p className="font-display text-xs font-bold uppercase tracking-wide text-accent">In screens</p>
        <h2 id="toolchain-flow-title" className="mt-1 font-display text-xl font-bold text-fg sm:text-2xl">
          {bt("화면으로 보는 제작 흐름", "The flow, in actual screens")}
        </h2>
        <p className="mt-1 text-xs text-fg-3">
          {bt("기획 · 그리기 · 제작이 한 프로젝트 안에서 이어져요.", "Planning, drawing and production stay in one project.")}
        </p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">
          {FLOW_SCREENSHOTS.map((shot) => (
            <li key={shot.src} className="min-w-0">
              <figure className="overflow-hidden rounded-2xl border border-line bg-panel/55">
                <img src={shot.src} alt={bt(shot.altKo, shot.altEn)} loading="lazy" decoding="async" className="block w-full" />
                <figcaption className="border-t border-line px-4 py-2.5 text-xs font-bold text-fg-2">{bt(shot.labelKo, shot.labelEn)}</figcaption>
              </figure>
            </li>
          ))}
        </ol>
      </section>
        </SiteDisclosure>
        <SiteDisclosure title={bt("연동 도구", "Connected tools")} icon={Plug} defaultOpen={Boolean(initialTab)}>
      <StudioProductionEcosystemWorkbench initialTab={initialTab} />
        </SiteDisclosure>
        <SiteDisclosure title={bt("사용 조건", "License terms")} icon={Scale}>
      <ProfileSelector profile={profile} onChange={onProfileChange} />
        </SiteDisclosure>
      <SiteDisclosure title={bt("전문 실행 트랙과 영수증 안내", "Advanced execution tracks and receipts")} icon={Workflow} badge={<FoldCount value={4} />} defaultOpen={bridgeTrack !== "flamenco-render-queue"}><section
        aria-label={bt("로컬 실행기 파이프라인 및 재현 영수증 인스펙터", "Local Runner Pipeline & Reproducible Receipt Inspector")}
        data-testid="toolchain-rea-pipeline-receipt-bar"
        className="grid gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 text-xs font-extrabold leading-snug text-fg break-words [overflow-wrap:anywhere]">
            {bt("Blender Flamenco · ComfyUI · OpenToonz/Natron · Scribus/Vivliostyle 재현 영수증 인스펙터", "Blender Flamenco / ComfyUI / OpenToonz·Natron / Scribus·Vivliostyle Receipt Inspector")}
          </span>
          <span
            data-testid="toolchain-rea-pipeline-receipt-status"
            className="min-w-0 rounded-xl bg-accent/15 px-2.5 py-1 font-mono text-xs font-bold leading-snug text-accent break-words [overflow-wrap:anywhere]"
          >
            {bridgeTrack === "flamenco-render-queue"
              ? bt("Flamenco·Deadline 분산 3D/6-Pass LT 배치 큐 · 원본 비파괴 격리 보장", "Flamenco/Deadline distributed 3D & 6-Pass LT queue · Non-destructive isolation")
              : bridgeTrack === "comfy-deterministic-seed"
                ? bt("ComfyUI·InvokeAI 시드/체크포인트 SHA-256 재현 영수증 + C2PA 매니페스트", "ComfyUI/InvokeAI seed & checkpoint SHA-256 receipt + C2PA manifest")
                : bridgeTrack === "natron-opentoonz-comp"
                  ? bt("OpenToonz·Tahoma2D·Natron·G'MIC 멀티패스 EXR/레이어 비파괴 합성", "OpenToonz/Tahoma2D/Natron/G'MIC multi-pass EXR non-destructive comp")
                  : bt("Scribus·Vivliostyle·Potrace·VTracer PDF/X-4 350DPI CMYK 인쇄 영수증", "Scribus/Vivliostyle/Potrace/VTracer PDF/X-4 350DPI CMYK print receipt")}
          </span>
        </div>
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          style={{ gap: "8px" }}
          role="group"
          aria-label={bt("로컬 실행기 파이프라인 트랙", "Local runner pipeline tracks")}
          data-testid="toolchain-rea-track-group"
        >
          {([
            ["flamenco-render-queue", bt("Flamenco · Deadline 3D/LT 렌더 큐", "Flamenco · Deadline 3D/LT Queue")],
            ["comfy-deterministic-seed", bt("ComfyUI · InvokeAI 재현 영수증", "ComfyUI · InvokeAI Seed Receipt")],
            ["natron-opentoonz-comp", bt("OpenToonz · Natron · G'MIC 합성", "OpenToonz · Natron · G'MIC Comp")],
            ["scribus-cmyk-preflight", bt("Scribus · Vivliostyle CMYK 조판", "Scribus · Vivliostyle CMYK Print")],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`toolchain-rea-track-${id}`}
              data-state={bridgeTrack === id ? "active" : "inactive"}
              aria-pressed={bridgeTrack === id}
              onClick={() => selectBridgeTrack(id)}
              onKeyDown={handleToggleGroupKeyDown}
              style={{ minHeight: "44px", minWidth: "44px" }}
              className={cn(
                "inline-flex min-h-11 min-w-11 max-w-full scroll-my-24 items-center justify-center rounded-lg border px-3.5 py-2 text-left text-xs font-bold leading-snug break-words [overflow-wrap:anywhere] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                bridgeTrack === id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
              )}
            >
              <span className="break-words [overflow-wrap:anywhere]">{label}</span>
            </button>
          ))}
        </div>
      </section></SiteDisclosure>
      </div>
    </>
  );
}

function ToolCard({ tool, state, reason, version }: { readonly tool: StudioProductionTool; readonly state: StudioToolState; readonly reason: string; readonly version: string | null }) {
  const bt = useBilingual("StudioProductionToolchainPage.tool");
  const deployment = deploymentLabel(tool.deployment);
  const commercial = commercialUseLabel(tool.commercialUse);
  const maturity = maturityLabel(tool.maturity);
  return (
    <article className="flex min-w-0 flex-col rounded-2xl border border-line bg-panel/65 p-4 sm:p-5" aria-labelledby={`tool-${tool.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-card text-accent">
            {tool.category === "research-nc" ? <FlaskConical size={18} aria-hidden="true" /> : tool.deployment === "connector" ? <Box size={18} aria-hidden="true" /> : <Wrench size={18} aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <h3 id={`tool-${tool.id}`} className="font-display text-base font-bold text-fg">{tool.name}</h3>
            <p className="mt-1 text-xs leading-5 text-fg-3" lang="ko">{tool.description}</p>
          </div>
        </div>
        <ToolStatusBadge state={state} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-md border border-line bg-card px-2 py-0.5 font-semibold text-fg-2">{bt(commercial.ko, commercial.en)}</span>
        <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-fg-3">{tool.license}</span>
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={bt(`${tool.name} 작업`, `${tool.name} operations`)}>
        {tool.operations.map((operation) => (
          <li key={operation.id} className="rounded-md bg-raised px-2 py-1 text-xs font-semibold text-fg-3">
            {operation.name}{operation.executable ? "" : bt(" · 연결 예정", " · planned")}
          </li>
        ))}
      </ul>
      <details className="mt-2.5 rounded-xl border border-line bg-card/70 px-3 text-xs">
        <summary className="min-h-11 cursor-pointer content-center font-semibold text-fg-2">{bt("상세 조건 · 상태 근거", "Details & status reason")}</summary>
        <p className="border-t border-line pt-2 leading-5 text-fg-2">{bt(TOOL_STATE_HINTS[state].ko, TOOL_STATE_HINTS[state].en)}</p>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 pb-2.5 text-fg-3">
          <dt className="font-bold text-fg-2">{bt("실행 위치", "Runs via")}</dt><dd>{bt(deployment.ko, deployment.en)}</dd>
          <dt className="font-bold text-fg-2">{bt("성숙도", "Maturity")}</dt><dd>{bt(maturity.ko, maturity.en)}</dd>
          <dt className="font-bold text-fg-2">{bt("상태 근거", "Why")}</dt><dd lang="ko">{reason}</dd>
        </dl>
        {version ? (
          <pre className="mb-2.5 max-h-20 overflow-auto whitespace-pre-wrap rounded-lg bg-canvas px-3 py-2 text-xs leading-5 text-fg-3">{version}</pre>
        ) : null}
      </details>
      <a
        href={tool.source}
        target="_blank"
        rel="noreferrer"
        style={{ minHeight: "44px" }}
        className="mt-auto inline-flex min-h-11 scroll-my-24 items-center gap-1 self-start pt-2 text-xs font-bold text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {bt("원본 프로젝트·라이선스 확인", "Upstream project & license")}
        <span className="sr-only">{bt(" (새 탭)", " (new tab)")}</span>
        <ArrowRight size={13} aria-hidden="true" />
      </a>
    </article>
  );
}

function EngineCenterContent({
  profile,
  projectId,
  connection,
  onProfileChange,
}: {
  readonly profile: StudioToolchainProfileId;
  readonly projectId: string | null;
  readonly connection: StudioToonBridgeConnectionState;
  readonly onProfileChange: (profile: StudioToolchainProfileId) => void;
}) {
  const bt = useBilingual("StudioProductionToolchainPage.engines");
  const [setupOpen, setSetupOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const states = useToolStates(profile, connection);
  const [filter, setFilter] = useState<ToolchainStateFilter>(() =>
    parseToolchainStateFilterParam(searchParams.get("status")),
  );
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase());
  const counts = countToolStates([...states.values()].map((entry) => entry.state));
  const visible = STUDIO_PRODUCTION_TOOLS.filter((tool) => {
    const state = states.get(tool.id)?.state ?? "unchecked";
    const matchesState = filter === "all" || state === filter;
    const matchesQuery = !deferredQuery
      || `${tool.name} ${tool.description} ${tool.license}`.toLocaleLowerCase().includes(deferredQuery);
    return matchesState && matchesQuery;
  });
  const categories = STUDIO_PRODUCTION_CATEGORIES
    .map((category) => ({ category, tools: visible.filter((tool) => tool.category === category.id) }))
    .filter((entry) => entry.tools.length > 0);

  const syncEngineUrl = (patch: { status?: ToolchainStateFilter; q?: string }) => {
    const nextStatus = patch.status ?? filter;
    const nextQ = patch.q ?? query;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextStatus === "all") next.delete("status");
        else next.set("status", nextStatus);
        if (!nextQ.trim()) next.delete("q");
        else next.set("q", nextQ);
        return next;
      },
      { replace: true },
    );
  };

  const handleExportVisibleCsv = () => {
    const stateMap = new Map([...states.entries()].map(([k, v]) => [k, v.state]));
    const csv = buildStudioProductionToolchainCsv(visible, stateMap, profile);
    downloadStudioProductionToolchainCsv("toonstudio-production-toolchain.csv", csv);
  };

  return (
    <>
      <ToolchainPageHeader
        mode="engines"
        projectId={projectId}
        title={bt("설치 상태", "Installs")}
        lede={bt("실행 파일과 번들·로컬·외부·비상업 라이선스 조건을 정직하게 구분해요.", "Detects real executables and separates bundled, local, external and non-commercial licenses.")}
        action={connection.connected
          ? { label: bt("작업 큐 열기", "Open job queue"), icon: Workflow, to: withProject("/studio/jobs", projectId) }
          : setupOpen ? undefined : { label: bt("실행기 연결", "Connect runner"), icon: Plug, onSelect: () => { setSetupOpen(true); focusToolchainSetup(); } }}
        more={[
          ...(connection.connected ? [] : [{ id: "jobs", label: bt("작업 큐 열기", "Open job queue"), icon: Workflow, to: withProject("/studio/jobs", projectId) }]),
          { id: "export-csv", label: bt("제작 도구·라이선스 CSV", "Export tools CSV"), icon: Download, onSelect: handleExportVisibleCsv },
        ]}
      />

      <ToolchainPipelineVisualHud
        connected={connection.connected}
        counts={counts}
        totalTools={STUDIO_PRODUCTION_TOOLS.length}
      />
      <div className="grid gap-3">
        <RunnerSetupFold connection={connection} open={setupOpen} onToggle={setSetupOpen} />
        <SiteDisclosure title={bt("도구 상태", "Tool status")} icon={Wrench} badge={<FoldCount value={STUDIO_PRODUCTION_TOOLS.length} />} defaultOpen={filter !== "all" || Boolean(query)}>
      <section aria-labelledby="engine-tools-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="engine-tools-title" className="font-display text-xl font-bold text-fg sm:text-2xl">{bt("제작 도구 상태", "Tool status")}</h2>
            <p className="mt-1 text-xs text-fg-3">{bt(`${visible.length}/${STUDIO_PRODUCTION_TOOLS.length}개 표시`, `Showing ${visible.length} of ${STUDIO_PRODUCTION_TOOLS.length}`)}</p>
          </div>
          <label
            style={{ minHeight: "44px" }}
            className="flex min-h-11 scroll-my-24 w-full items-center gap-2 rounded-xl border border-line bg-card px-3 focus-within:border-accent focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent sm:w-72"
          >
            <Search size={16} className="shrink-0 text-fg-3" aria-hidden="true" />
            <span className="sr-only">{bt("도구 검색", "Search tools")}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                const nextVal = event.target.value;
                setQuery(nextVal);
                syncEngineUrl({ q: nextVal });
              }}
              placeholder={bt("도구 이름·라이선스 검색", "Search name or license")}
              style={{ minHeight: "44px" }}
              className="min-h-11 w-full min-w-0 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
            />
          </label>
        </div>
        <div
          className="flex flex-wrap items-center gap-2"
          style={{ gap: "8px" }}
          role="group"
          aria-label={bt("상태로 거르기", "Filter by status")}
          data-testid="toolchain-engine-status-group"
        >
          <FilterChip active={filter === "all"} onClick={() => { setFilter("all"); syncEngineUrl({ status: "all" }); }} label={bt("전체", "All")} count={STUDIO_PRODUCTION_TOOLS.length} />
          {TOOL_STATE_ORDER.map((state) => (
            <FilterChip
              key={state}
              active={filter === state}
              onClick={() => { setFilter(state); syncEngineUrl({ status: state }); }}
              label={bt(TOOL_STATE_LABELS[state].ko, TOOL_STATE_LABELS[state].en)}
              count={counts[state]}
            />
          ))}
        </div>
        {categories.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong bg-panel/40 px-5 py-10 text-center">
            <CircleDashed size={22} className="mx-auto text-fg-3" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-fg">{bt("조건에 맞는 도구가 없어요.", "No tools match.")}</p>
            <button
              type="button"
              onClick={() => { setFilter("all"); setQuery(""); syncEngineUrl({ status: "all", q: "" }); }}
              style={{ minHeight: "44px" }}
              className="mt-3 inline-flex min-h-11 scroll-my-24 items-center rounded-xl border border-line px-4 py-2 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bt("필터 초기화", "Reset filters")}
            </button>
          </div>
        ) : categories.map(({ category, tools }) => (
          <section key={category.id} aria-labelledby={`engine-category-${category.id}`}>
            <h3 id={`engine-category-${category.id}`} className="mb-2 flex items-center gap-2 text-sm font-bold text-fg-2">
              <span className="text-accent"><ToolchainCategoryIcon categoryId={category.id} size={16} /></span>
              {bt(category.name, categoryEnglish(category.id, category.name))}
              <span className="font-semibold text-fg-3">{tools.length}</span>
            </h3>
            <div className="grid gap-3 lg:grid-cols-2">
              {tools.map((tool) => {
                const entry = states.get(tool.id);
                const state = entry?.state ?? "unchecked";
                return <ToolCard key={tool.id} tool={tool} state={state} reason={toolReason(tool, profile, entry?.probe?.reason)} version={entry?.probe?.version ?? null} />;
              })}
            </div>
          </section>
        ))}
      </section>
        </SiteDisclosure>
        <SiteDisclosure title={bt("명령으로 연결", "Connect by command")} icon={Terminal}>
          <StudioMcpCliBridgePanel showGuideLink />
        </SiteDisclosure>
        <SiteDisclosure title={bt("사용 조건", "License terms")} icon={Scale}>
          <ProfileSelector profile={profile} onChange={onProfileChange} />
        </SiteDisclosure>
      </div>
    </>
  );
}

function toolReason(tool: StudioProductionTool, profile: StudioToolchainProfileId, probeReason: string | undefined): string {
  return probeReason ?? admitStudioProductionTool(tool, profile).reason;
}

function FilterChip({ active, onClick, label, count }: { readonly active: boolean; readonly onClick: () => void; readonly label: string; readonly count: number }) {
  return (
    <button
      type="button"
      data-state={active ? "active" : "inactive"}
      aria-pressed={active}
      onClick={onClick}
      onKeyDown={handleToggleGroupKeyDown}
      style={{ minHeight: "44px", minWidth: "44px" }}
      className={cn(
        "inline-flex min-h-11 min-w-11 max-w-full scroll-my-24 items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-bold leading-snug break-words [overflow-wrap:anywhere] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
      )}
    >
      <span className="break-words [overflow-wrap:anywhere]">{label}</span>
      <span className={cn("rounded-full px-1.5 text-xs tabular-nums", active ? "bg-accent text-on-accent" : "bg-raised text-fg-3")}>{count}</span>
    </button>
  );
}

function FoldCount({ value }: { readonly value: number }) {
  return <span className="text-sm tabular-nums text-fg-2">{value}</span>;
}

/** 주소·토큰·시작 명령은 연결할 때만 펼친다. */
function RunnerSetupFold({ connection, open, onToggle }: {
  readonly connection: StudioToonBridgeConnectionState;
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
}) {
  const bt = useBilingual("RunnerSetupFold");
  return (
    <SiteDisclosure id={TOOLCHAIN_SETUP_ID} title={bt("직접 설정", "Manual setup")} icon={Settings2} open={open} onToggle={onToggle}>
      <StudioToonBridgeConnectionCard connection={connection} embedded />
    </SiteDisclosure>
  );
}

function JobsContent({
  profile,
  projectId,
  connection,
  onProfileChange,
}: {
  readonly profile: StudioToolchainProfileId;
  readonly projectId: string | null;
  readonly connection: StudioToonBridgeConnectionState;
  readonly onProfileChange: (profile: StudioToolchainProfileId) => void;
}) {
  const bt = useBilingual("StudioProductionToolchainPage.jobs");
  const [setupOpen, setSetupOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const states = useToolStates(profile, connection);
  const counts = countToolStates([...states.values()].map((entry) => entry.state));
  return (
    <>
      <ToolchainPageHeader
        mode="jobs"
        projectId={projectId}
        title={bt("작업 큐", "Job queue")}
        lede={bt("파일을 현재 컴퓨터의 로컬 실행기로 보내고 결과, 해시, 라이선스 영수증을 프로젝트별로 보관해요.", "Send files to the local runner on this computer and keep results, hashes and license receipts per project.")}
        action={connection.connected
          ? composing ? undefined : { label: bt("새 작업", "New job"), icon: Plus, onSelect: () => setComposing(true) }
          : setupOpen ? undefined : { label: bt("실행기 연결", "Connect runner"), icon: Plug, onSelect: () => { setSetupOpen(true); focusToolchainSetup(); } }}
      />
      <ToolchainPipelineVisualHud connected={connection.connected} counts={counts} totalTools={STUDIO_PRODUCTION_TOOLS.length} />
      <RunnerSetupFold connection={connection} open={setupOpen} onToggle={setSetupOpen} />
      <StudioProductionJobWorkspace projectId={projectId} profile={profile} connection={connection} composing={composing} onComposingChange={setComposing} />
      <SiteDisclosure title={bt("사용 조건", "License terms")} icon={Scale}>
        <ProfileSelector profile={profile} onChange={onProfileChange} />
      </SiteDisclosure>
    </>
  );
}

function StudioProductionToolchainRoute({ mode }: { readonly mode: ToolchainPageMode }) {
  const location = useLocation();
  const projectId = projectIdFromSearch(location.search);
  const initialTab = resolveStudioEcosystemWorkbenchTabId(new URLSearchParams(location.search).get("tab"));
  const [profile, setProfile] = useState<StudioToolchainProfileId>(loadStudioToolchainProfile);
  const connection = useStudioToonBridgeConnection();

  const changeProfile = (next: StudioToolchainProfileId) => {
    saveStudioToolchainProfile(next);
    setProfile(next);
  };
  const props = { profile, projectId, connection, onProfileChange: changeProfile };

  return (
    <Container size="wide" className="space-y-6 break-keep py-6 sm:space-y-8 sm:py-10 lg:py-12">
      {mode === "overview" ? <OverviewContent {...props} initialTab={initialTab} /> : null}
      {mode === "engines" ? <EngineCenterContent {...props} /> : null}
      {mode === "jobs" ? <JobsContent {...props} /> : null}
    </Container>
  );
}

export function StudioProductionToolchainPage() {
  return <StudioProductionToolchainRoute mode="overview" />;
}

export function StudioEngineCenterPage() {
  return <StudioProductionToolchainRoute mode="engines" />;
}

export function StudioProductionJobsPage() {
  return <StudioProductionToolchainRoute mode="jobs" />;
}
