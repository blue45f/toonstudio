import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Presentation,
  RotateCcw,
  Users,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import {
  INITIAL_STAGE_STATUSES,
  PRODUCTION_WORKFLOW_STAGES,
  WORKFLOW_ROLES,
  calculateEpisodeReadiness,
  cycleMilestoneStatus,
  findNextBottleneckStage,
  type MilestoneStageStatus,
  type ProductionStageId,
  type RoleLocalizedText,
  type WorkflowRoleId,
} from "./role-workflow-data";

import { cx } from "@/shared/lib/cx";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";

export interface RoleWorkflowVisualizerSectionProps {
  readonly className?: string;
}

const pick = (text: RoleLocalizedText, locale: "ko" | "en"): string =>
  locale === "en" ? text.en : text.ko;

function statusLabel(status: MilestoneStageStatus, locale: "ko" | "en"): string {
  if (status === "approved") return locale === "en" ? "Approved" : "검수 통과";
  if (status === "in_progress") return locale === "en" ? "In progress" : "진행 중";
  return locale === "en" ? "Pending" : "대기";
}

function statusTokenClasses(status: MilestoneStageStatus): string {
  if (status === "approved") return "border-good/40 bg-good-soft text-good";
  if (status === "in_progress") return "border-warn/45 bg-warn/15 text-warn";
  return "border-line bg-panel text-fg-3";
}

function statusSvgColors(status: MilestoneStageStatus, isRoleActive: boolean): {
  readonly fill: string;
  readonly stroke: string;
  readonly badge: string;
} {
  if (status === "approved") {
    return {
      fill: isRoleActive ? "var(--color-card)" : "var(--color-panel)",
      stroke: "var(--color-good)",
      badge: "var(--color-good)",
    };
  }
  if (status === "in_progress") {
    return {
      fill: isRoleActive ? "var(--color-card)" : "var(--color-panel)",
      stroke: "var(--color-warn)",
      badge: "var(--color-warn)",
    };
  }
  return {
    fill: isRoleActive ? "var(--color-card)" : "var(--color-panel)",
    stroke: isRoleActive ? "var(--color-accent)" : "var(--color-line-strong)",
    badge: isRoleActive ? "var(--color-accent)" : "var(--color-fg-3)",
  };
}

export function RoleWorkflowVisualizerSection({ className }: RoleWorkflowVisualizerSectionProps) {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const ko = locale === "ko";
  const uid = useId().replace(/[^A-Za-z0-9_-]/gu, "");
  const headingId = `${uid}-role-workflow-heading`;
  const arrowId = `role-flow-arrow-${uid}`;

  const [selectedRoleId, setSelectedRoleId] = useState<WorkflowRoleId>("solo");
  const [stageStatuses, setStageStatuses] = useState<Record<ProductionStageId, MilestoneStageStatus>>(
    () => ({ ...INITIAL_STAGE_STATUSES }),
  );

  const selectedRole = useMemo(
    () => WORKFLOW_ROLES.find((role) => role.id === selectedRoleId) ?? WORKFLOW_ROLES[0],
    [selectedRoleId],
  );
  const activeStageSet = useMemo(() => new Set(selectedRole.activeStages), [selectedRole]);
  const readiness = useMemo(() => calculateEpisodeReadiness(stageStatuses), [stageStatuses]);
  const nextBottleneck = useMemo(
    () => findNextBottleneckStage(stageStatuses, selectedRole.activeStages),
    [selectedRole.activeStages, stageStatuses],
  );

  const handleToggleStage = (stageId: ProductionStageId) => {
    setStageStatuses((prev) => ({
      ...prev,
      [stageId]: cycleMilestoneStatus(prev[stageId]),
    }));
  };

  const applyPreset = (preset: "kickoff" | "mid" | "ready") => {
    if (preset === "kickoff") {
      setStageStatuses({
        plan: "approved",
        script: "in_progress",
        storyboard: "pending",
        art3d: "pending",
        collab: "pending",
        reviewBom: "pending",
        lettering: "pending",
        delivery: "pending",
      });
      return;
    }
    if (preset === "mid") {
      setStageStatuses({ ...INITIAL_STAGE_STATUSES });
      return;
    }
    setStageStatuses({
      plan: "approved",
      script: "approved",
      storyboard: "approved",
      art3d: "approved",
      collab: "approved",
      reviewBom: "approved",
      lettering: "approved",
      delivery: "approved",
    });
  };

  const activeStageSpecs = useMemo(
    () => PRODUCTION_WORKFLOW_STAGES.filter((stage) => activeStageSet.has(stage.id)),
    [activeStageSet],
  );

  return (
    <section
      aria-labelledby={headingId}
      data-role-workflow-visualizer="true"
      className={cx(
        "grid gap-6 rounded-4xl border border-line/80 bg-panel/70 p-5 shadow-sm sm:p-7",
        className,
      )}
    >
      {/* 상단 제목 + PPT 발표 모드 진입 CTA 카드 */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="grid gap-2">
          <p className="eyebrow inline-flex items-center gap-1.5 text-accent">
            <Users size={14} aria-hidden="true" />
            {ko ? "ROLE WORKFLOW · 8 STAGES" : "ROLE WORKFLOW · 8 STAGES"}
          </p>
          <h2
            id={headingId}
            className="text-balance break-keep text-2xl font-bold tracking-tight text-fg sm:text-3xl"
          >
            {ko
              ? "직군별 8개 세부 공정 웹툰 제작 워크플로우 & 마일스톤 시뮬레이터"
              : "Role-Based 8-Step Webtoon Workflow & Milestone Simulator"}
          </h2>
          <p className="max-w-3xl break-keep text-sm leading-6 text-fg-2">
            {ko
              ? "담당 직군을 고르면 내 담당 공정과 인수인계 입출력이 그래프에 강조됩니다. 아래 8개 세부 공정 노드를 눌러 대기·진행 중·검수 통과를 전환하며 회차 준비율과 다음 병목을 바로 확인해 보세요."
              : "Choose your production role to highlight owned stages and handoffs. Click any of the 8 stage nodes to cycle Pending, In Progress, and Approved and see live episode readiness and the next bottleneck."}
          </p>
          <p className="max-w-3xl break-keep text-xs leading-5 text-fg-3">
            {ko
              ? "정본 5단계(기획·콘티 → 3D·소재·리서치 → 작화·채색·식자 → 검수·연재 협업 → 출고·독자 발견) 안의 세부 공정입니다."
              : "These are sub-steps inside the five production stages: planning & storyboards → 3D, materials & research → art, colour & lettering → review & collaboration → delivery & discovery."}
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-2xl border border-accent/40 bg-card p-4 shadow-sm sm:min-w-[18rem]">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-accent">
            <Presentation size={15} aria-hidden="true" />
            {ko ? "16:9 비주얼 PPT 덱 · Remotion 연동" : "16:9 Visual PPT Deck · Remotion"}
          </span>
          <p className="break-keep text-xs leading-5 text-fg-2">
            {ko
              ? "전체 기술 아키텍처와 8개 세부 공정 제작 파이프라인을 10장 슬라이드로 바로 발표할 수 있습니다."
              : "Present the full architecture and 8-step workflow in a 10-slide Calm Atelier deck."}
          </p>
          <Link
            href="/about/technology/deck/ppt"
            data-testid="role-workflow-open-ppt-deck"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-on-accent transition-colors duration-150 hover:bg-accent-2 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none motion-reduce:transform-none"
          >
            <Presentation size={15} aria-hidden="true" />
            <span>{ko ? "PPT 발표 모드로 보기" : "Open PPT Presentation Mode"}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* 6직군 선택 바 */}
      <div
        role="group"
        aria-label={ko ? "제작 직군 선택" : "Select production role"}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      >
        {WORKFLOW_ROLES.map((role) => {
          const selected = role.id === selectedRole.id;
          return (
            <button
              key={role.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setSelectedRoleId(role.id)}
              className={cx(
                "flex min-h-12 flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none motion-reduce:transform-none",
                selected
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg",
              )}
            >
              <span className="break-keep text-sm font-bold">{pick(role.label, locale)}</span>
              <span className={cx("text-xs font-bold tabular-nums", selected ? "text-on-accent/85" : "text-fg-3")}>
                {ko ? `핵심 ${role.activeStages.length}단계` : `${role.activeStages.length} key stages`}
              </span>
            </button>
          );
        })}
      </div>

      {/* 인터랙티브 SVG 8개 세부 공정 제작 플로우 노드 그래프 */}
      <div className="rounded-2xl border border-line bg-card/85 p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="break-keep text-xs font-bold text-fg-2">
            {ko
              ? `${selectedRole.label.ko} 관점 강조 · 노드를 클릭하면 마일스톤 상태(대기 → 진행 중 → 검수 통과)가 바뀝니다.`
              : `${selectedRole.label.en} highlight · Click any stage node to cycle Pending → In progress → Approved.`}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-fg-3">
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
              {ko ? "직군 담당 단계" : "Owned stage"}
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="size-2 rounded-full bg-good" />
              {ko ? "검수 통과" : "Approved"}
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
              {ko ? "진행 중" : "In progress"}
            </span>
          </div>
        </div>

        <svg
          role="group"
          aria-label={ko ? "직군별 8개 세부 공정 웹툰 제작 흐름 그래프" : "8-step role-based webtoon production flow graph"}
          data-testid="role-workflow-svg-graph"
          viewBox="0 0 920 264"
          className="block h-auto w-full"
        >
          <title>{ko ? "8개 세부 공정 웹툰 제작 파이프라인 노드 그래프" : "8-Step Webtoon Production Node Graph"}</title>
          <defs>
            <marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--color-accent)" />
            </marker>
          </defs>

          {PRODUCTION_WORKFLOW_STAGES.map((stage, idx) => {
            const col = idx % 4;
            const row = Math.floor(idx / 4);
            const x = 18 + col * 226;
            const y = 16 + row * 132;
            const isActive = activeStageSet.has(stage.id);
            const status = stageStatuses[stage.id];
            const palette = statusSvgColors(status, isActive);

            return (
              <g key={stage.id}>
                {col < 3 ? (
                  <line
                    x1={x + 204}
                    y1={y + 52}
                    x2={x + 220}
                    y2={y + 52}
                    stroke="var(--color-accent)"
                    strokeWidth={1.8}
                    opacity={isActive ? 0.9 : 0.35}
                    markerEnd={`url(#${arrowId})`}
                  />
                ) : null}

                {idx === 3 ? (
                  <path
                    d="M 800 120 L 800 134 L 118 134 L 118 144"
                    fill="none"
                    stroke="var(--color-accent)"
                    strokeWidth={1.6}
                    strokeDasharray="5 4"
                    opacity={0.55}
                    markerEnd={`url(#${arrowId})`}
                  />
                ) : null}

                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`${stage.order}. ${pick(stage.name, locale)} (${statusLabel(status, locale)}) — ${ko ? "눌러서 상태 변경" : "activate to change status"}`}
                  data-workflow-svg-node={stage.id}
                  data-role-active={isActive ? "true" : "false"}
                  data-stage-status={status}
                  onClick={() => handleToggleStage(stage.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handleToggleStage(stage.id);
                    }
                  }}
                  style={{ cursor: "pointer" }}
                >
                  <rect
                    x={x}
                    y={y}
                    width={202}
                    height={104}
                    rx={14}
                    fill={palette.fill}
                    stroke={palette.stroke}
                    strokeWidth={isActive ? 2.4 : 1.2}
                    opacity={isActive ? 1 : 0.62}
                  />
                  <rect x={x + 12} y={y + 12} width={34} height={20} rx={10} fill={palette.badge} />
                  <text x={x + 29} y={y + 26} textAnchor="middle" fontSize={10.5} fontWeight={800} fill="var(--color-on-accent)">
                    0{stage.order}
                  </text>
                  <text x={x + 190} y={y + 26} textAnchor="end" fontSize={10.5} fontWeight={800} fill={palette.badge}>
                    {statusLabel(status, locale)}
                  </text>
                  <text x={x + 14} y={y + 58} fontSize={14} fontWeight={800} fill="var(--color-fg)">
                    {pick(stage.shortName, locale)}
                  </text>
                  <text x={x + 14} y={y + 82} fontSize={10.5} fontWeight={600} fill="var(--color-fg-2)">
                    {isActive
                      ? (ko ? "담당 공정 · 클릭해 상태 전환" : "Owned · click to toggle")
                      : (ko ? "연계 공정 · 클릭해 상태 전환" : "Linked · click to toggle")}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>

        {/* 키보드·터치 접근성 8개 세부 공정 상태 토글 버튼 그리드 */}
        <div
          role="group"
          aria-label={ko ? "에피소드 마일스톤 단계 상태 조작" : "Episode milestone stage controls"}
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8"
        >
          {PRODUCTION_WORKFLOW_STAGES.map((stage) => {
            const status = stageStatuses[stage.id];
            const isRoleActive = activeStageSet.has(stage.id);
            return (
              <button
                key={stage.id}
                type="button"
                data-testid={`milestone-stage-btn-${stage.id}`}
                data-stage-status={status}
                onClick={() => handleToggleStage(stage.id)}
                className={cx(
                  "flex min-h-12 flex-col items-start justify-between rounded-xl border px-2.5 py-2 text-left transition-colors duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none motion-reduce:transform-none",
                  isRoleActive ? "border-accent/55 bg-panel" : "border-line bg-card/70 opacity-85",
                )}
              >
                <span className="break-keep text-xs font-extrabold text-fg">
                  {stage.order}. {pick(stage.shortName, locale)}
                </span>
                <span
                  className={cx(
                    "mt-1 inline-flex rounded-full border px-1.5 py-0.5 text-xs font-bold",
                    statusTokenClasses(status),
                  )}
                >
                  {statusLabel(status, locale)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 하단 2단: 좌측 에피소드 마일스톤 진척률 시뮬레이터 + 우측 선택 직군 인수인계·추천 도구 */}
      <div className="grid gap-4 lg:grid-cols-[0.95fr_1.05fr]">
        {/* 마일스톤 진척률 시뮬레이터 */}
        <div
          data-testid="episode-milestone-simulator"
          className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-card p-5"
        >
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-fg">
                {ko ? "에피소드 마일스톤 진척률 시뮬레이터" : "Episode Milestone Readiness Simulator"}
              </h3>
              <span
                data-testid="episode-readiness-percent"
                className="font-display text-2xl font-bold tabular-nums text-accent"
              >
                {readiness.percent}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-label={ko ? "전체 에피소드 준비율" : "Overall episode readiness"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={readiness.percent}
              className="h-2.5 w-full overflow-hidden rounded-full bg-panel"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-200 motion-reduce:transition-none"
                style={{ width: `${readiness.percent}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-fg-2 tabular-nums">
              <span>
                {ko
                  ? `검수 통과 ${readiness.approvedCount} / 8개 세부 공정 · 진행 중 ${readiness.inProgressCount}단계`
                  : `${readiness.approvedCount} / 8 approved · ${readiness.inProgressCount} in progress`}
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPreset("kickoff")}
                  className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
                >
                  {ko ? "초기 착수" : "Kickoff"}
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("mid")}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  {ko ? "D-7 기본" : "Reset D-7"}
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("ready")}
                  className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-fg"
                >
                  {ko ? "납품 완료" : "All done"}
                </button>
              </div>
            </div>
          </div>

          {/* 다음 병목 힌트 */}
          <div
            data-testid="episode-next-bottleneck"
            className={cx(
              "rounded-xl border p-4",
              nextBottleneck
                ? "border-warn/40 bg-warn/10"
                : "border-good/40 bg-good-soft/50",
            )}
          >
            {nextBottleneck ? (
              <div className="grid gap-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-warn">
                  <AlertCircle size={15} aria-hidden="true" />
                  {ko
                    ? `다음 병목 힌트 · ${nextBottleneck.order}단계 ${nextBottleneck.name.ko}`
                    : `Next bottleneck · Stage ${nextBottleneck.order} ${nextBottleneck.name.en}`}
                </p>
                <p className="break-keep text-xs leading-6 text-fg-2">
                  {pick(nextBottleneck.bottleneckHint, locale)}
                </p>
              </div>
            ) : (
              <div className="grid gap-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-good">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {ko ? "8개 세부 공정 모두 검수 통과 · SHA-256 납품 준비 완료" : "All 8 stages approved · Ready for SHA-256 delivery"}
                </p>
                <p className="break-keep text-xs leading-6 text-fg-2">
                  {ko
                    ? "Rights BOM 권리 검수와 식자·슬라이스 패키지가 모두 통과 상태입니다. 발행 데스크에서 최종 업로드를 진행할 수 있습니다."
                    : "Rights BOM, lettering, and slices are all cleared. Proceed to the publishing desk for final delivery."}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 선택 직군 인수인계 입출력 & 추천 ToonStudio 도구 */}
        <div
          data-testid="selected-role-handoff-panel"
          className="grid gap-4 rounded-2xl border border-line bg-card p-5"
        >
          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-fg">
                {ko ? `${selectedRole.label.ko} 핵심 인수인계 & 추천 도구` : `${selectedRole.label.en} Handoffs & Tools`}
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
                <Clock3 size={12} aria-hidden="true" />
                {ko ? `${activeStageSpecs.length}개 담당 단계` : `${activeStageSpecs.length} stages`}
              </span>
            </div>
            <p className="break-keep text-xs leading-6 text-fg-2">{pick(selectedRole.summary, locale)}</p>
          </div>

          <ul className="grid gap-2">
            {selectedRole.handoffChecklist.map((item) => (
              <li
                key={item.ko}
                className="flex items-start gap-2 rounded-xl border border-line/70 bg-panel/60 px-3 py-2 text-xs leading-5 text-fg-2"
              >
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                <span className="break-keep">{pick(item, locale)}</span>
              </li>
            ))}
          </ul>

          <div className="grid gap-2 sm:grid-cols-2">
            {activeStageSpecs.slice(0, 4).map((stage) => (
              <div key={stage.id} className="rounded-xl border border-line/75 bg-panel/45 p-3">
                <p className="text-xs font-extrabold text-fg">
                  0{stage.order} · {pick(stage.name, locale)}
                </p>
                <p className="mt-1 break-keep text-xs leading-5 text-fg-3">
                  <strong className="text-fg-2">{ko ? "입력:" : "In:"}</strong> {pick(stage.handoffInput, locale)}
                </p>
                <p className="break-keep text-xs leading-5 text-fg-3">
                  <strong className="text-fg-2">{ko ? "출력:" : "Out:"}</strong> {pick(stage.handoffOutput, locale)}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {stage.recommendedTools.map((tool) => (
                    <Link
                      key={tool.href + tool.label.ko}
                      href={tool.href}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-bold text-accent hover:border-accent"
                    >
                      <span>{pick(tool.label, locale)}</span>
                      <ArrowRight size={11} aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
