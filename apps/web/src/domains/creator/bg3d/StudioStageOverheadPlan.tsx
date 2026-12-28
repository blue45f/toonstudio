"use no memo";
// 편집기 호스트와 뷰포트 참조가 유지되는 동안에도 물체와 촬영 방향이 바뀐다.
import { ArrowDown, LockKeyhole, Video } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStagePlanAxes, readStagePlanObjects } from "./studio-stage-overhead-objects";
import { StudioStagePlanMovement } from "./StudioStagePlanMovement";
import { stageOverheadPlan, type StageOverheadPlan as Plan, type StagePlanOption } from "./studio-stage-overhead-plan";
import { useStagePlanDrag } from "./useStagePlanDrag";
import { useStagePlanMovement } from "./useStagePlanMovement";
import { stageToolScrollPanel } from "./useStageAssistantSheet";
import { useBg3dLayoutFlag } from "./studio-bg3d-layout-flags";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly nodes: readonly StagePlanOption[];
  readonly onPick: (id: string) => void;
  readonly busy: boolean;
}

type Marker = Plan["markers"][number];

function NumberKey({ marker }: { readonly marker: Marker }) {
  return <span aria-hidden className={"grid size-6 shrink-0 place-items-center border text-xs font-bold tabular-nums "
    + (marker.item.kind === "character" ? "rounded-full " : "rounded-md ")
    + (marker.item.active ? "border-accent bg-accent text-on-accent" : "border-fg-2 bg-card text-fg")}>
    {marker.number}
  </span>;
}

function PlanGrid({ plan }: { readonly plan: Plan }) {
  const gridId = useId();
  const unit = plan.scale * (plan.scale < 40 ? 1 : 0.5);
  return <svg aria-hidden className="pointer-events-none absolute inset-0 size-full text-fg"
    viewBox={`0 0 ${plan.width} ${plan.height}`} preserveAspectRatio="none">
    <defs>
      <pattern id={gridId} x={plan.grid.x % unit} y={plan.grid.y % unit} width={unit} height={unit} patternUnits="userSpaceOnUse">
        <path d={`M${unit} 0H0V${unit}`} fill="none" stroke="currentColor" opacity=".18" />
      </pattern>
    </defs>
    <rect width={plan.width} height={plan.height} fill={`url(#${gridId})`} />
    {plan.markers.map(({ item, outline }) => outline && <polygon key={item.id}
      points={outline.map(p => p.x + "," + p.y).join(" ")}
      className={item.active ? "text-accent" : "text-fg-2"} fill="currentColor" fillOpacity=".08" stroke="currentColor"
      strokeDasharray={item.kind === "environment" ? "5 3" : undefined} />)}
    {plan.markers.map(({ item, point, badge }) => <g key={item.id} className={item.active ? "text-accent" : "text-fg"}>
      {badge && <line x1={point.x} y1={point.y} x2={badge.x} y2={badge.y} stroke="currentColor" strokeDasharray="3 2" />}
      <circle cx={point.x} cy={point.y} r="3" fill="currentColor" />
    </g>)}
  </svg>;
}

function PlanSurface({ h, plan, movement, name, disabled, choose }: {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly plan: Plan;
  readonly movement: ReturnType<typeof useStagePlanMovement> | null;
  readonly name: (marker: Marker) => string;
  readonly disabled: (marker: Marker) => boolean;
  readonly choose: (marker: Marker) => void;
}) {
  const bt = useBilingual("StudioStageOverheadPlan");
  const { preview, enabled, bind } = useStagePlanDrag(h, plan, movement);
  const hint = useId();
  const dx = (preview?.across ?? 0) * plan.scale / 10;
  const dy = (preview?.depth ?? 0) * plan.scale / 10;
  const moving = dx !== 0 || dy !== 0;
  const rotation = Math.atan2(dx, -dy) * 180 / Math.PI;
  return <>
    <div data-stage-plan-grid data-studio-escape-scope={preview ? "true" : undefined}
      className="relative isolate overflow-hidden rounded-lg bg-panel shadow-inner" style={{ height: plan.height }}>
      <PlanGrid plan={plan} />
      {enabled && <span id={hint} className="sr-only">{bt("끌어서 옮기고 Esc로 취소하세요. 아래 이동 버튼도 사용할 수 있어요.",
        "Drag to move and press Escape to cancel, or use the movement buttons below.")}</span>}
      {plan.markers.map(marker => {
        if (!marker.badge) return null;
        const draggable = enabled && marker.item.active;
        return <button key={marker.item.id} type="button" {...bind(marker, choose)}
          aria-label={bt("평면에서 {n} 선택", "Pick {n} on the plan").replace("{n}", name(marker))}
          aria-pressed={Boolean(marker.item.active)} aria-describedby={draggable ? hint : undefined} disabled={disabled(marker)}
          data-stage-plan-draggable={draggable || undefined}
          className={"absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full hover:bg-accent-soft disabled:cursor-default focus-visible:-outline-offset-2 "
            + (draggable ? "cursor-grab select-none active:cursor-grabbing " : "")
            + (draggable && moving ? "opacity-50 " : "") + STUDIO_FOCUS_RING}
          style={{ left: marker.badge.x / plan.width * 100 + "%", top: marker.badge.y,
            touchAction: draggable ? "none" : undefined }}>
          {marker.angle !== null && <svg aria-hidden className="pointer-events-none absolute inset-0 size-full"
            viewBox="0 0 44 44" style={{ transform: "rotate(" + marker.angle + "deg)" }}>
            <path d="M22 1 27 8H17Z" fill="currentColor" />
          </svg>}
          <NumberKey marker={marker} />
        </button>;
      })}
      {moving && <svg aria-hidden data-stage-plan-preview data-blocked={preview?.warning ? "true" : undefined}
        className="pointer-events-none absolute inset-0 z-10 size-full text-accent data-[blocked=true]:text-fg"
        viewBox={`0 0 ${plan.width} ${plan.height}`} preserveAspectRatio="none">
        {plan.markers.map(({ item, point }) => (item.active || item.id === preview?.seatId) && <g key={item.id} opacity={item.id === preview?.id ? 1 : 0.75}>
          <line x1={point.x} y1={point.y} x2={point.x + dx} y2={point.y + dy}
            stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
          <g transform={`translate(${point.x + dx} ${point.y + dy}) rotate(${preview?.warning ? 0 : rotation})`}>
            <circle r="6" stroke="currentColor" fill="var(--color-card)" />
            {preview?.warning ? <path d="M-3 -3 3 3 M3 -3 -3 3" stroke="currentColor" strokeWidth="2" />
              : <path d="M0 -4 4 3 0 1.5-4 3Z" fill="currentColor" />}
          </g>
        </g>)}
      </svg>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-x-2 text-fg-2">
      <span className="inline-flex items-center gap-1"><ArrowDown aria-hidden size={13} /><Video aria-hidden size={14} />
        {bt("카메라 쪽", "Camera side")}</span>
      {preview ? <span role="status" className="font-bold tabular-nums text-fg">
        {preview.warning ?? (preview.seatId ? bt("의자와 함께 이동 {n} cm", "Move with seat {n} cm")
          : bt("이동 {n} cm", "Move {n} cm")).replace("{n}", String(Math.round(Math.hypot(preview.across, preview.depth) * 10)))}
      </span> : movement?.message ? (
        // 경고를 별도 행에 추가하면 다음 터치 때 평면도가 밀려서 포인터 캡처가 풀린다.
        <span role="status" className="font-bold text-fg">{movement.message}</span>
      ) : <span>{bt("한 칸", "Grid")} {plan.scale < 40 ? "1 m" : "50 cm"}</span>}
    </div>
  </>;
}

function PlanSpacing({ spacing }: { readonly spacing: NonNullable<Plan["spacing"]> }) {
  const bt = useBilingual("StudioStageOverheadPlan");
  const { from, number, distance, depth } = spacing;
  return <div className="flex flex-wrap justify-between gap-x-2 rounded-md bg-panel px-2 py-1.5 font-semibold tabular-nums">
    <span>{(spacing.seated ? bt("{a}·{b}번 좌석", "Seats {a} & {b}") : bt("{a}번과 {b}번", "{a} to {b}"))
      .replace("{a}", String(from)).replace("{b}", String(number))}
      {" · "}{distance.toFixed(2)} m</span>
    <span>{depth ? bt("{n}번이 {d} cm 앞", "{n} is {d} cm closer")
      .replace("{n}", String(depth > 0 ? from : number)).replace("{d}", String(Math.abs(depth)))
      : bt("같은 깊이", "Same depth")}</span>
  </div>;
}

/** 편집기에서 이미 갱신하는 위치·선택은 그대로 쓰고, 화면에 보일 때만 카메라의 수평축을 추적한다. */
function usePlanView(h: StudioBg3dSceneAssistantHost) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(180);
  const [, refresh] = useState(0);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const resize = () => {
      const next = Math.floor(element.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    resize();
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    size?.observe(element);
    let visible = true;
    const visibility = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
    });
    visibility?.observe(element);
    let last = readStagePlanAxes(h);
    const timer = window.setInterval(() => {
      if (!visible || document.hidden) return;
      const next = readStagePlanAxes(h);
      if (next?.right.x === last?.right.x && next?.right.z === last?.right.z
        && next?.toward.x === last?.toward.x && next?.toward.z === last?.toward.z && !h.isTransforming) return;
      last = next;
      refresh(value => value + 1);
    }, 200);
    return () => {
      window.clearInterval(timer);
      visibility?.disconnect();
      size?.disconnect();
    };
  }, [h]);
  return { root, width, axes: readStagePlanAxes(h) };
}

export default function StudioStageOverheadPlan({ h, nodes, busy, onPick }: Props) {
  useBg3dLayoutFlag("overheadPlan", true);
  const bt = useBilingual("StudioStageOverheadPlan");
  const { root, width, axes } = usePlanView(h);
  const plan = axes && stageOverheadPlan(readStagePlanObjects(h, nodes), axes, width);
  const chosen = plan?.markers.filter(marker => marker.item.active) ?? [];
  const ids = h.selectedIds;
  const incomplete = (!!ids?.size && (chosen.length !== ids.size || chosen.some(({ item }) => !ids.has(item.id))))
    || nodes.some(node => node.active && !chosen.some(marker => marker.item.id === node.id));
  const controls = useStagePlanMovement(h, busy);
  const movement = !incomplete && chosen.length && chosen.every(marker => !marker.item.locked) ? controls : null;
  const disabled = (marker: Marker) => busy || Boolean(marker.item.locked || h.frozenCut);
  const reveal = useRef(true);
  useLayoutEffect(() => {
    // 번호를 선택하면 위쪽의 대상별 편집기가 바뀌어 평면도와 이동 버튼이 밀릴 수 있다.
    if (!reveal.current || !plan) return;
    reveal.current = false;
    const target = root.current;
    const content = target?.closest<HTMLElement>(".scene-assistant__panel-scroll");
    if (!target || !content) return;
    // 시트 바깥까지 스크롤하면 위쪽 촬영 화면과 아래쪽 단계 버튼이 밀려난다.
    const panel = stageToolScrollPanel(content);
    const bounds = panel.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const narrow = window.matchMedia?.("(max-width: 1023px)")?.matches;
    if (narrow || rect.top < bounds.top || rect.height > bounds.height) panel.scrollTop += rect.top - bounds.top - 2;
    else if (rect.bottom > bounds.bottom) panel.scrollTop += rect.bottom - bounds.bottom;
  });
  const choose = (marker: Marker) => {
    if (disabled(marker)) return;
    reveal.current = true;
    onPick(marker.item.id);
  };
  const name = ({ item }: Marker) => item.name + (item.locked ? bt(" · 잠김", " · Locked") : "");
  return <div ref={root} data-stage-overhead-plan role="group" aria-label={bt("위에서 본 장면", "Overhead scene")}
    className="grid min-w-0 grid-cols-1 gap-1.5 py-1 text-xs leading-snug text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
    {!plan ? <span role="status">{axes
      ? bt("위치를 확인할 수 있는 물체가 없어요.", "No object locations are available.")
      : bt("카메라 방향을 확인할 수 없어요. 수직 구도나 90° 기울기를 조금 바꿔 주세요.",
        "Change the camera angle slightly if it points straight up or down or is rolled 90°.")}</span> : <>
      <PlanSurface h={h} plan={plan} movement={movement} name={name} disabled={disabled} choose={choose} />
      {/* 번호는 평면도의 표시 순서다. 아래 범례를 재정렬하면 키보드 초점과 끌던 번호가 바뀐다. */}
      {!incomplete && chosen.length > 0 && (
        <div data-stage-plan-selection aria-live="polite" aria-atomic="true"
          className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 rounded-lg bg-accent-soft px-2 py-1 font-semibold text-fg">
          {chosen.map(marker => (
            <span key={marker.item.id} className="flex min-w-0 max-w-full items-center gap-1.5">
              <NumberKey marker={marker} />
              <span className="min-w-0">
                <span className="sr-only">{bt("{n}번 선택", "Selected {n}").replace("{n}", String(marker.number))} </span>
                {name(marker)}
              </span>
            </span>
          ))}
        </div>
      )}
      {plan.spacing && !incomplete && <PlanSpacing spacing={plan.spacing} />}
      {incomplete ? <span role="status">{bt(
        "선택한 물체가 모두 보일 때 함께 옮길 수 있어요. 위 목록에서 여섯 개까지 선택해 주세요.",
        "To move together, all selected objects must be on the plan. Choose up to six from the list above.",
      )}</span> : movement && <StudioStagePlanMovement {...movement} />}
      <div className="flex min-w-0 flex-wrap gap-1">
        {plan.markers.map(marker => <button type="button" key={marker.item.id}
          className={"flex min-h-11 min-w-11 max-w-full items-center gap-1 rounded-lg px-1 py-1 text-left font-semibold hover:bg-raised aria-pressed:bg-accent-soft " + STUDIO_FOCUS_RING}
          aria-label={marker.number + ". " + name(marker)}
          aria-pressed={Boolean(marker.item.active)} disabled={disabled(marker)} onClick={() => choose(marker)}>
          <NumberKey marker={marker} />
          <span className="min-w-0">{marker.item.name}</span>
          {marker.item.locked && <LockKeyhole aria-hidden size={13} className="shrink-0" />}
        </button>)}
      </div>
      {plan.more > 0 && <span className="text-fg-2">{bt("다른 물체는 위 목록에서 선택하세요.", "Choose other objects from the list above.")}</span>}
    </>}
  </div>;
}
