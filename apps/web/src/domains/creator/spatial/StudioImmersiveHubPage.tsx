import { useI18n } from "@/shared/lib/i18n";
import {
  useBilingual,
  useBilingualLocalizer,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  Box,
  Brush,
  Camera,
  CheckCircle2,
  CircleAlert,
  Clapperboard,
  Compass,
  Download,
  FileImage,
  Glasses,
  HardDrive,
  Layers3,
  Link2,
  MonitorSmartphone,
  Move3d,
  RefreshCcw,
  ShieldCheck,
  Upload,
  UserRound,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { StudioImmersiveTaskNavigation } from "./StudioImmersiveTaskNavigation";
import { STUDIO_IMMERSIVE_TASKS } from "./studio-immersive-tasks";

import Link from "@/shared/navigation/router-link";
import { XrWebtoonStudioHost } from "@/domains/creator/xr-webtoon/XrWebtoonStudioHost";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { cn } from "@/shared/lib/utils";
import {
  inspectStudioImmersiveCapabilities,
  studioImmersiveSupportLabel,
  type StudioImmersiveCapabilitySnapshot,
  type StudioImmersiveSupport,
} from "./studio-immersive-capabilities";
import {
  buildStudioImmersiveHubCsv,
  downloadImmersiveHubCsv,
  parseImmersiveStageParam,
  type ImmersiveStageFilter,
} from "./studio-immersive-hub-csv";
import {
  STUDIO_IMMERSIVE_STAGES,
  STUDIO_IMMERSIVE_STARTER_KITS,
  STUDIO_IMMERSIVE_WORKFLOWS,
  type StudioImmersiveIcon,
  type StudioImmersiveStage,
} from "./studio-immersive-workflows";
import { SpatialWebtoonReaderLauncher } from "./SpatialWebtoonReaderLauncher";

type Icon = ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;

const WORKFLOW_ICONS: Readonly<Record<StudioImmersiveIcon, Icon>> = Object.freeze({
  brush: Brush,
  character: UserRound,
  pose: Move3d,
  scene: Box,
  depth: Layers3,
  motion: Clapperboard,
  ar: Camera,
  vr: Glasses,
  publish: Upload,
});
const STAGE_TONE: Readonly<Record<StudioImmersiveStage, string>> = Object.freeze({
  draw: "border-accent/40 bg-accent/12 text-accent",
  character: "border-bad/40 bg-bad/12 text-bad",
  scene: "border-cool/40 bg-cool/12 text-cool",
  motion: "border-warn/40 bg-warn/12 text-warn",
  experience: "border-good/40 bg-good/12 text-good",
});

const KIT_TONE = Object.freeze({
  violet: "from-accent/20 to-accent/5",
  cyan: "from-cool/20 to-cool/5",
  amber: "from-warn/20 to-warn/5",
  rose: "from-bad/20 to-bad/5",
  emerald: "from-good/20 to-good/5",
});

function supportTone(state: StudioImmersiveSupport): string {
  if (state === "supported") return "border-good/40 bg-good/12 text-fg";
  if (state === "unsupported") return "border-line bg-panel text-fg-3";
  return "border-warn/40 bg-warn/12 text-fg";
}

function SupportGlyph({ state }: { readonly state: StudioImmersiveSupport }) {
  return state === "supported"
    ? <CheckCircle2 size={16} aria-hidden />
    : <CircleAlert size={16} aria-hidden />;
}
function CapabilityCard({
  icon: Icon,
  label,
  detail,
  state,
}: {
  readonly icon: Icon;
  readonly label: string;
  readonly detail: string;
  readonly state: StudioImmersiveSupport;
}) {
  const l = useBilingualLocalizer("studioImmersive.capability");
  return (
    <article className="rounded-2xl border border-line bg-card/75 p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-10 place-items-center rounded-xl border border-line bg-panel text-accent">
          <Icon size={18} aria-hidden />
        </span>
        <span className={cn(
          "inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-bold",
          supportTone(state),
        )}>
          <SupportGlyph state={state} />
          {l(studioImmersiveSupportLabel(state, "ko"), studioImmersiveSupportLabel(state, "en"))}
        </span>
      </div>
      <h3 className="mt-3 text-sm font-bold text-fg">{label}</h3>
      <p className="mt-1 text-xs leading-5 text-fg-3">{detail}</p>
    </article>
  );
}
function ImmersiveHeroVisual() {
  const bt = useBilingual("StudioImmersiveHubPage.hero");
  return (
    <div className="pointer-events-none relative min-h-72 select-none overflow-hidden rounded-[2rem] border border-line bg-[radial-gradient(circle_at_top_left,color-mix(in_oklch,var(--color-accent)_26%,transparent),transparent_42%),radial-gradient(circle_at_bottom_right,color-mix(in_oklch,var(--color-accent-2)_20%,transparent),transparent_44%),var(--color-panel)] p-5 shadow-sm">
      <div className="absolute inset-x-10 top-8 h-36 rounded-[50%] border border-accent/25" aria-hidden />
      <div className="absolute inset-x-16 top-14 h-36 rounded-[50%] border border-accent-2/20" aria-hidden />
      <div className="relative mx-auto mt-4 grid max-w-md grid-cols-[0.72fr_1fr_0.72fr] items-center gap-2" aria-hidden>
        <div className="aspect-[2/3] -rotate-6 rounded-xl border border-line bg-card/80 p-2 shadow-lg">
          <div className="h-2 w-2/3 rounded-full bg-fg-3/30" />
          <div className="mt-2 h-[70%] rounded-lg bg-gradient-to-br from-bad/25 to-accent/10" />
        </div>
        <div className="aspect-[3/4] rounded-2xl border border-accent/45 bg-card p-3 shadow-2xl">
          <div className="flex gap-1"><span className="size-1.5 rounded-full bg-accent" /><span className="size-1.5 rounded-full bg-accent-2" /></div>
          <div className="mt-3 h-[62%] rounded-xl bg-gradient-to-b from-accent/25 via-accent-2/10 to-panel" />
          <div className="mt-3 h-2 w-full rounded-full bg-fg-3/20" />
          <div className="mt-1.5 h-2 w-3/4 rounded-full bg-fg-3/15" />
        </div>
        <div className="aspect-[2/3] rotate-6 rounded-xl border border-line bg-card/80 p-2 shadow-lg">
          <div className="h-2 w-1/2 rounded-full bg-fg-3/30" />
          <div className="mt-2 h-[70%] rounded-lg bg-gradient-to-br from-accent-2/20 to-good/10" />
        </div>
      </div>
      <p className="relative mt-6 text-center text-xs font-bold tracking-wide text-fg-2">
        {bt("2D 원고 · 3D 장면 · AR/VR 검수", "2D artwork · 3D scenes · AR/VR review")}
      </p>
    </div>
  );
}
export function StudioImmersiveHubPage() {
  const bt = useBilingual("StudioImmersiveHubPage");
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const stageFilter = parseImmersiveStageParam(searchParams.get("stage"));
  const [copiedLink, setCopiedLink] = useState(false);
  const task = STUDIO_IMMERSIVE_TASKS.find(
    (item) => item.hash === location.hash || (item.id === "kits" && location.hash === "#kits"),
  );
  const activeTask = task?.id ?? (stageFilter !== "all" ? "kits" : "overview");
  const previousTask = useRef(activeTask);
  useEffect(() => { if (previousTask.current === activeTask) return; previousTask.current = activeTask; const heading = document.getElementById(task?.heading ?? "immersive-hub-title"); if (heading) { heading.tabIndex = -1; heading.focus(); } }, [activeTask, task]);
  const taskVisibility = (id: string) => activeTask === id ? undefined : { display: "none" };
  const locale = useI18n((state) => state.lang);
  const [capabilities, setCapabilities] = useState<StudioImmersiveCapabilitySnapshot | null>(null);
  const [inspectionError, setInspectionError] = useState(false);

  useEffect(() => {
    let active = true;
    void inspectStudioImmersiveCapabilities()
      .then((snapshot) => {
        if (active) setCapabilities(snapshot);
      })
      .catch(() => {
        if (active) setInspectionError(true);
      });
    return () => { active = false; };
  }, []);

  const selectStageFilter = (nextStage: ImmersiveStageFilter) => {
    if (nextStage === stageFilter) return;
    setCopiedLink(false);
    const next = new URLSearchParams(searchParams);
    if (nextStage === "all") next.delete("stage");
    else next.set("stage", nextStage);
    const qs = next.toString();
    void navigate(
      { pathname: location.pathname, search: qs ? `?${qs}` : "", hash: location.hash },
      { replace: true },
    );
  };

  const handleCopyImmersiveLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/immersive${suffix ? `?${suffix}` : ""}${location.hash}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportImmersiveCsv = () => {
    const csv = buildStudioImmersiveHubCsv(STUDIO_IMMERSIVE_WORKFLOWS, capabilities, stageFilter);
    downloadImmersiveHubCsv("toonstudio-immersive-workflows.csv", csv);
  };

  const visibleStarterKits = useMemo(
    () =>
      stageFilter === "all"
        ? STUDIO_IMMERSIVE_STARTER_KITS
        : STUDIO_IMMERSIVE_STARTER_KITS.filter((kit) => kit.stage === stageFilter),
    [stageFilter],
  );

  const workflowsByStage = useMemo(() => new Map(
    STUDIO_IMMERSIVE_STAGES.map((stage) => [
      stage.id,
      STUDIO_IMMERSIVE_WORKFLOWS.filter((workflow) => workflow.stage === stage.id),
    ]),
  ), []);
  const unknown: StudioImmersiveSupport = "unknown";
  const capabilityState = capabilities?.readiness === "ready"
    ? bt("이 기기에서 몰입형 검수를 시작할 수 있어요.", "Immersive review is available on this device.")
    : bt("2D 제작과 감상은 그대로 사용할 수 있으며, 지원되는 기기에서 AR/VR을 추가로 시작해요.", "2D creation and reading remain available; AR/VR is added on supported devices.");

  return (
    <div data-studio-immersive-hub="true" className="min-h-[calc(100dvh-4rem)] break-keep bg-canvas">
      <Container size="wide" className="pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-7 sm:py-12">
        <section className="grid items-center gap-7 lg:grid-cols-[1.05fr_0.95fr]" aria-labelledby="immersive-hub-title">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-accent">
              <Compass size={14} aria-hidden /> {bt("툰스튜디오 공간 작업실", "ToonStudio Spatial")}</p>
            <h1 id="immersive-hub-title" className="mt-3 max-w-3xl text-balance text-4xl font-bold tracking-[-0.035em] text-fg [word-break:keep-all] sm:text-5xl">
              {bt("공간에서 읽고 만들기", "Read and create in space")}
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-fg-2 [word-break:keep-all] sm:text-lg">
              {bt("2D 브러시 원고에서 캐릭터, 포즈, 3D 배경, 모션을 거쳐 AR/VR 프리뷰까지 이어지는 제작 동선이에요. 몰입형 기능이 없는 기기에서도 모든 원고를 2D로 열 수 있어요.", "Move from 2D brush artwork through characters, poses, 3D backgrounds and motion to AR/VR previews. Every page remains readable in 2D on devices without immersive support.")}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/studio/new" className={buttonClass({ size: "lg", className: "min-h-11 gap-2" })}>
                {bt("새 프로젝트 시작", "Start a project")}<ArrowRight size={17} aria-hidden />
              </Link>
              <Link href={`${location.pathname}${location.search}#spatial-reader`} className={buttonClass({ variant: "outline", size: "lg", className: "min-h-11 gap-2" })}>
                <Glasses size={17} aria-hidden />{bt("내 원고 공간에서 보기", "Preview my pages")}
              </Link>
              <button
                type="button"
                onClick={() => void handleCopyImmersiveLink()}
                className={buttonClass({ variant: "quiet", className: "min-h-11 gap-1.5" })}
              >
                <Link2 size={15} aria-hidden />
                {copiedLink ? bt("공간 동선 링크 복사됨", "Copied link") : bt("공간 동선 링크 복사", "Copy hub link")}
              </button>
              <button
                type="button"
                onClick={handleExportImmersiveCsv}
                className={buttonClass({ variant: "quiet", className: "min-h-11 gap-1.5" })}
              >
                <Download size={15} aria-hidden />
                {bt("공간 제작·진단 CSV", "Export spatial CSV")}
              </button>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-fg-3">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck size={15} aria-hidden />{bt("버튼을 누르기 전 권한 요청 없음", "No permission prompt on load")}</span>
              <span className="inline-flex items-center gap-1.5"><HardDrive size={15} aria-hidden />{bt("로컬 원고 서버 업로드 없음", "Local pages stay on device")}</span>
            </div>
          </div>
          <div className="hidden lg:block"><ImmersiveHeroVisual /></div>
        </section>
        <StudioImmersiveTaskNavigation active={activeTask} />
        <section style={taskVisibility("device")} data-immersive-task="device" className="mt-12 rounded-[2rem] border border-line bg-panel/70 p-5 shadow-sm sm:p-7" aria-labelledby="immersive-capability-title">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold tracking-wide text-accent">{bt("기기 사전 확인", "Device preflight")}</p>
              <h2 id="immersive-capability-title" className="mt-2 text-2xl font-bold text-fg">
                {bt("권한 없이 먼저 확인했어요", "Checked before asking for permissions")}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-2">{capabilityState}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setInspectionError(false);
                setCapabilities(null);
                void inspectStudioImmersiveCapabilities()
                  .then(setCapabilities)
                  .catch(() => setInspectionError(true));
              }}
              className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2 self-start sm:self-auto" })}
            >
              <RefreshCcw size={15} aria-hidden />{bt("다시 확인", "Check again")}
            </button>
          </div>
          {inspectionError ? (
            <p role="alert" className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-fg">
              {bt("기기 기능을 확인하지 못했어요. 2D 모드는 계속 사용할 수 있어요.", "Device capabilities could not be inspected. 2D mode remains available.")}
            </p>
          ) : null}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-live="polite">
            <CapabilityCard icon={MonitorSmartphone} label={bt("공간 렌더링", "Spatial rendering")} detail={bt("WebGL2 기반 3D·2.5D 프리뷰", "WebGL2-based 3D and 2.5D previews")} state={capabilities?.webgl2 ?? unknown} />
            <CapabilityCard icon={Camera} label={bt("AR 배치", "AR placement")} detail={bt("실공간 표면과 관람 크기 검수", "Real-world surface and scale review")} state={capabilities?.immersiveAr ?? unknown} />
            <CapabilityCard icon={Glasses} label={bt("VR 감상", "VR reading")} detail={bt("집중·곡면·벽면 원고 배치", "Focus, arc and wall page layouts")} state={capabilities?.immersiveVr ?? unknown} />
            <CapabilityCard icon={FileImage} label={bt("로컬 원고", "Local pages")} detail={bt("이미지 파일을 업로드 없이 열기", "Open image files without uploading")} state={capabilities?.localFiles ?? unknown} />
          </div>
          {capabilities?.inAppBrowser.inApp ? (
            <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-warn/40 bg-warn/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-bold text-fg">
                  {bt(`${capabilities.inAppBrowser.name ?? "인앱 브라우저"}에서는 AR/VR과 새 창 기능이 제한될 수 있어요.`, "AR/VR and auxiliary windows may be limited in this in-app browser.")}
                </p>
                <p className="mt-1 text-xs leading-5 text-fg-2">
                  {capabilities.inAppBrowser.escapeHint ?? (bt("기본 브라우저에서 열어 주세요.", "Open this page in your default browser."))}
                </p>
              </div>
              {capabilities.inAppBrowser.escapeHref ? (
                <a href={capabilities.inAppBrowser.escapeHref} className={buttonClass({ variant: "outline", className: "min-h-11 shrink-0" })}>
                  {bt("기본 브라우저로 열기", "Open in browser")}
                </a>
              ) : null}
            </div>
          ) : null}
          <p className="mt-4 text-xs leading-5 text-fg-3">
            {bt(`WebGPU ${studioImmersiveSupportLabel(capabilities?.webgpu ?? unknown, locale)} · 저장소 API ${studioImmersiveSupportLabel(capabilities?.storageApi ?? unknown, locale)} · 터치 포인트 ${capabilities?.touchPoints ?? 0}. 지원 표시는 권한 승인이나 기기 안전 인증을 의미하지 않아요.`, `WebGPU ${studioImmersiveSupportLabel(capabilities?.webgpu ?? unknown, locale)} · storage API ${studioImmersiveSupportLabel(capabilities?.storageApi ?? unknown, locale)} · touch points ${capabilities?.touchPoints ?? 0}. Capability status is not permission approval or device safety certification.`)}
          </p>
        </section>
        <section style={taskVisibility("workflow")} data-immersive-task="workflow" className="mt-14" aria-labelledby="immersive-workflow-title">
          <div className="max-w-3xl">
            <p className="text-xs font-bold tracking-wide text-accent">{bt("제작 흐름", "Production flow")}</p>
            <h2 id="immersive-workflow-title" className="mt-2 text-3xl font-bold tracking-tight text-fg">
              {bt("도구 목록이 아니라 하나의 제작 동선", "One production flow, not a pile of tools")}
            </h2>
            <p className="mt-3 text-sm leading-6 text-fg-2">
              {bt("각 단계는 독립적으로 시작할 수 있고, 표준 2D 원고를 기준 결과물로 유지해요. 3D와 XR은 제작 보조·검수 레이어로 더해져요.", "Start at any stage while keeping standard 2D artwork as the canonical result. 3D and XR remain assistive creation and review layers.")}
            </p>
          </div>
          <ol className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {STUDIO_IMMERSIVE_STAGES.map((stage, stageIndex) => (
              <li key={stage.id} className="flex min-w-0 flex-col gap-3" aria-labelledby={`immersive-stage-${stage.id}`}>
                <div className="flex items-start gap-3 rounded-2xl border border-line bg-panel/70 p-3">
                  <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full border text-sm font-bold", STAGE_TONE[stage.id])}>
                    {stageIndex + 1}
                  </span>
                  <div className="min-w-0">
                    <h3 id={`immersive-stage-${stage.id}`} className="text-sm font-bold text-fg">{bt(stage.labelKo, stage.labelEn)}</h3>
                    <p className="mt-0.5 text-xs leading-5 text-fg-3">{bt(stage.descriptionKo, stage.descriptionEn)}</p>
                  </div>
                  {stageIndex < STUDIO_IMMERSIVE_STAGES.length - 1 ? (
                    <ArrowRight size={16} className="ml-auto mt-3 hidden shrink-0 text-fg-3 xl:block" aria-hidden />
                  ) : null}
                </div>
                <ul className="grid gap-3">
                  {(workflowsByStage.get(stage.id) ?? []).map((workflow) => {
                    const Icon = WORKFLOW_ICONS[workflow.icon];
                    return (
                      <li key={workflow.id}>
                        <Link
                          href={workflow.href}
                          className="group flex h-full flex-col rounded-2xl border border-line bg-card p-4 shadow-sm transition-[background-color,border-color,color,transform,opacity] hover:-translate-y-0.5 hover:border-accent/45 hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <span className={cn("grid size-10 place-items-center rounded-xl border", STAGE_TONE[workflow.stage])}>
                              <Icon size={18} aria-hidden />
                            </span>
                            <ArrowRight size={16} className="text-fg-3 transition-transform group-hover:translate-x-1 group-hover:text-accent motion-reduce:transition-none" aria-hidden />
                          </div>
                          <h4 className="mt-3 text-sm font-bold text-fg">{bt(workflow.titleKo, workflow.titleEn)}</h4>
                          <p className="mt-1.5 flex-1 text-xs leading-5 text-fg-3">{bt(workflow.descriptionKo, workflow.descriptionEn)}</p>
                          <p className="mt-3 text-xs font-bold text-accent">
                            {bt(`결과 · ${workflow.outputKo}`, `Output · ${workflow.outputEn}`)}
                          </p>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </section>
        <section style={taskVisibility("kits")} data-immersive-task="kits" className="mt-14" aria-labelledby="immersive-kit-title">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold tracking-wide text-accent">{bt("스타터 키트", "Starter content")}</p>
              <h2 id="immersive-kit-title" className="mt-2 text-3xl font-bold tracking-tight text-fg">
                {bt("빈 화면 대신 제작 목적에서 시작", "Start from an outcome, not a blank screen")}
              </h2>
            </div>
            <Link href="/studio/assets" className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2 self-start sm:self-auto" })}>
              {bt("전체 작품 재료", "All project assets")}<ArrowRight size={15} aria-hidden />
            </Link>
          </div>
          <div role="group" aria-label={bt("스타터 단계 필터", "Starter stage filter")} className="mt-4 flex flex-wrap gap-2">
            {(
              [
                { id: "all" as const, ko: "전체 단계", en: "All stages" },
                ...STUDIO_IMMERSIVE_STAGES.map((s) => ({ id: s.id, ko: s.labelKo, en: s.labelEn })),
              ]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={stageFilter === item.id}
                onClick={() => selectStageFilter(item.id)}
                className={cn(
                  "min-h-11 min-w-11 rounded-full border px-3.5 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  stageFilter === item.id
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:bg-panel hover:text-fg",
                )}
              >
                {bt(item.ko, item.en)}
              </button>
            ))}
          </div>
          {visibleStarterKits.length > 0 ? (
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleStarterKits.map((kit) => (
                <Link
                  key={kit.id}
                  href={kit.href}
                  className={cn(
                    "group min-h-64 rounded-3xl border border-line bg-gradient-to-br p-5 shadow-sm transition-[background-color,border-color,color,transform,opacity] hover:-translate-y-0.5 hover:border-accent/45 hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    KIT_TONE[kit.accent],
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className={cn("rounded-full border px-2.5 py-1 text-xs font-bold", STAGE_TONE[kit.stage])}>
                      {(() => {
                        const stage = STUDIO_IMMERSIVE_STAGES.find((candidate) => candidate.id === kit.stage);
                        return stage ? bt(stage.labelKo, stage.labelEn) : kit.stage;
                      })()}
                    </span>
                    <ArrowRight size={16} className="text-fg-3 transition-transform group-hover:translate-x-1 group-hover:text-accent" aria-hidden />
                  </div>
                  <h3 className="mt-5 text-lg font-bold text-fg">{bt(kit.titleKo, kit.titleEn)}</h3>
                  <p className="mt-2 text-sm leading-6 text-fg-2">{bt(kit.descriptionKo, kit.descriptionEn)}</p>
                  <ul className="mt-4 space-y-2 text-xs font-semibold text-fg-3">
                    {kit.deliverablesKo.map((deliverableKo, index) => {
                      const deliverable = bt(deliverableKo, kit.deliverablesEn[index] ?? deliverableKo);
                      return (
                        <li key={deliverable} className="flex items-start gap-2">
                          <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                          <span>{deliverable}</span>
                        </li>
                      );
                    })}
                  </ul>
                </Link>
              ))}
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-dashed border-line bg-card p-6 text-center text-sm text-fg-2">
              <p>{bt("선택한 단계의 스타터 키트는 준비 중이에요. 전체 단계 보기로 전환해 보세요.", "No starter kits for this stage yet. Switch back to all stages.")}</p>
              <button type="button" onClick={() => selectStageFilter("all")} className={buttonClass({ variant: "outline", className: "mt-3 min-h-11" })}>
                {bt("전체 단계 보기", "Show all stages")}
              </button>
            </div>
          )}
        </section>

        <section style={taskVisibility("reader")} data-immersive-task="reader" id="spatial-reader" className="mt-14 scroll-mt-24 rounded-[2rem] border border-line bg-panel p-5 shadow-sm sm:p-8" aria-labelledby="spatial-reader-title">
          <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <p className="text-xs font-bold tracking-wide text-accent">{bt("로컬 공간 미리보기", "Local spatial preview")}</p>
              <h2 id="spatial-reader-title" className="mt-2 text-3xl font-bold tracking-tight text-fg">
                {bt("내 원고를 업로드 없이 바로 펼치기", "Open your pages in space without uploading")}
              </h2>
              <p className="mt-3 text-sm leading-6 text-fg-2">
                {bt("최대 64장의 이미지를 파일명 순서로 열고, 긴 세로 원고는 겹치는 읽기 구간으로 나눠요. AR/VR이 없거나 거절돼도 같은 설정으로 2D 감상을 계속해요.", "Open up to 64 images in filename order and split long vertical pages into overlapping reading segments. The same settings continue in 2D when AR/VR is unavailable or denied.")}
              </p>
            </div>
            <div>
              <SpatialWebtoonReaderLauncher workId="local:immersive-hub" title={bt("내 공간 웹툰", "My spatial webtoon")} />
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <Link href="/read/spatial" className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2" })}>
                  <Layers3 size={15} aria-hidden />
                  {bt("깊이 레이어·오디오 공간북 편집", "Edit depth layers and spatial audio book")}
                </Link>
                <Link href="/studio/bg3d" className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2" })}>
                  <Box size={15} aria-hidden />
                  {bt("3D 장면 AR/VR 검수", "Review a 3D scene in AR/VR")}
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section style={taskVisibility("xr")} data-immersive-task="xr" id="xr-webtoon-studio" className="mt-14 scroll-mt-24" aria-labelledby="xr-webtoon-studio-title">
          <div className="max-w-3xl">
            <p className="text-xs font-bold tracking-wide text-accent">{bt("XR 웹툰 스튜디오", "XR webtoon studio")}</p>
            <h2 id="xr-webtoon-studio-title" className="mt-2 text-3xl font-bold tracking-tight text-fg">
              {bt("웹툰을 입체로 읽고 AR·VR로 감상", "Read webtoons in depth, enjoy in AR and VR")}
            </h2>
            <p className="mt-3 text-sm leading-6 text-fg-2">
              {bt("스크롤 패럴랙스로 깊이 있게 읽고, 캐릭터를 AR로 소환하고, VR 시어터에서 감상하고, 3D 장면을 웹툰 컷으로 뽑아내세요. XR 기기가 없어도 모든 기능이 2D로 미리보기 돼요.", "Read with scroll parallax, summon characters in AR, watch in the VR theater, and render 3D sets into webtoon cuts. Everything previews in 2D without XR hardware.")}
            </p>
          </div>
          <div className="mt-6 rounded-[2rem] border border-accent/25 bg-canvas p-3 shadow-lg sm:p-5">
            <XrWebtoonStudioHost />
          </div>
        </section>

        <section style={taskVisibility("device")} className="mt-10 grid gap-4 lg:grid-cols-3" aria-label={bt("공간 제작 안전 원칙", "Spatial creation safety principles")}>
          {[
            { icon: ShieldCheck, title: bt("명시적 실행", "Explicit start"), body: bt("카메라와 XR 세션은 사용자가 AR/VR 버튼을 누를 때만 요청해요.", "Camera and XR sessions are requested only after the artist presses an AR/VR button.") },
            { icon: HardDrive, title: bt("로컬 우선", "Local first"), body: bt("가져온 원고 이미지는 임시 URL로 열고 리더를 닫을 때 해제해요.", "Imported pages use temporary object URLs that are released when the reader closes.") },
            { icon: MonitorSmartphone, title: bt("완전한 2D 폴백", "Complete 2D fallback"), body: bt("헤드셋, WebXR, 보안 연결이 없어도 읽기와 제작 동선은 막히지 않아요.", "Reading and production remain usable without a headset, WebXR or secure context.") },
          ].map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-2xl border border-line bg-card p-4">
              <Icon size={19} className="text-accent" aria-hidden />
              <h2 className="mt-3 text-sm font-bold text-fg">{title}</h2>
              <p className="mt-1 text-xs leading-5 text-fg-3">{body}</p>
            </article>
          ))}
        </section>
        <footer className="mt-10 flex flex-col gap-3 border-t border-line pt-6 text-xs leading-5 text-fg-3 sm:flex-row sm:items-center sm:justify-between">
          <p>
            {bt("몰입형 프리뷰는 제작 보조 기능이에요. 실제 배포 전에는 표준 2D 원고, 자막, 키보드 동선을 함께 검수하세요.", "Immersive preview is an assistive production mode. Review the standard 2D pages, captions and keyboard flow before delivery.")}
          </p>
          <Link href="/studio/manual" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 font-bold text-accent hover:bg-accent-soft">
            {bt("스튜디오 사용 설명서", "Studio manual")}<ArrowRight size={14} aria-hidden />
          </Link>
        </footer>
      </Container>
    </div>
  );
}
