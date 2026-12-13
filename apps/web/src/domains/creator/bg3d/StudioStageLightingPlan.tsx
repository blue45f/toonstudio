"use no memo";
// 편집기가 공유하는 호스트의 참조는 그대로여도 조명과 카메라 값은 변경된다.
import { useEffect, useRef, useState } from "react";
import { Crosshair, Video } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { stageLightPlan, type StageLightBearing, type StageLightHost } from "./studio-stage-light-plan";

type Copy = ReturnType<typeof useBilingual>;

function direction(light: StageLightBearing | null, bt: Copy) {
  if (!light) return bt("꺼짐", "Off");
  if (light.azimuth === null) return light.elevation > 0 ? bt("바로 위", "Directly above") : bt("바로 아래", "Directly below");
  if (light.sector === null) return bt("방위", "Azimuth") + " " + Math.round(light.azimuth) + "°";
  return [
    bt("카메라 쪽", "Camera side"), bt("오른쪽 앞", "Front right"), bt("오른쪽", "Right"), bt("오른쪽 뒤", "Back right"),
    bt("역광", "Backlight"), bt("왼쪽 뒤", "Back left"), bt("왼쪽", "Left"), bt("왼쪽 앞", "Front left"),
  ][light.sector];
}

function Source({ fill, color }: { readonly fill: boolean; readonly color?: string }) {
  return fill
    ? <path d="M0-4.5 4.5 0 0 4.5-4.5 0Z" stroke="currentColor" strokeWidth="1.5" fill={color ?? "none"} />
    : <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle r="3.3" fill={color ?? "none"} />
      <path d="M0-7v1M0 6v1M-7 0h1M6 0h1M-5-5l1 1M4 4l1 1M-5 5l1-1M4-4l1-1" />
    </g>;
}

function LightArrow({ light, fill, offset }: { readonly light: StageLightBearing | null; readonly fill: boolean; readonly offset: number }) {
  if (light?.azimuth == null) return null;
  // 화면 아래가 +Z다. 같은 방향의 두 빛은 방위각을 바꾸지 않고 평행하게 표시한다.
  return (
    <g transform={`rotate(${-light.azimuth}) translate(${offset} 0)`} data-light={fill ? "fill" : "key"}>
      <g transform="translate(0 49)"><Source fill={fill} color={light.color} /></g>
      <path d="M0 40V34" stroke="currentColor" strokeWidth="2" strokeDasharray={fill ? "2 2" : undefined} />
      <path d="M-4 36L0 31L4 36Z" fill="currentColor" />
    </g>
  );
}

function LightingDiagram({ h }: { readonly h: StageLightHost }) {
  const bt = useBilingual("StudioStageLightingPlan");
  const plan = stageLightPlan(h);
  if (!plan) return <p className="text-xs text-fg">{bt("카메라를 연결하면 빛의 방향이 보여요.", "Light directions appear when the camera is ready.")}</p>;
  const { camera, actors, key, fill } = plan;
  const delta = key?.azimuth != null && fill?.azimuth != null ? (key.azimuth - fill.azimuth) * Math.PI / 180 : Math.PI;
  const offset = Math.cos(delta) <= 0.95 ? 0 : Math.sin(delta) < 0 ? -7 : 7;
  const cast = actors.length ? bt("인물 {n}명", "{n} in scene").replace("{n}", String(actors.length)) : bt("인물 없음", "No cast");
  const placement = actors.slice(0, 8).map(actor => {
    const metres = Math.hypot(actor.x, actor.z) / plan.scale;
    return actor.label + ", " + bt("시선 중심에서 {d}m", "{d}m from target").replace("{d}", metres.toFixed(1));
  });
  return (
    <figure aria-label={bt("위에서 본 조명", "Lighting from above")}
      className="grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 rounded-xl border border-line bg-card p-2 text-xs text-fg [word-break:keep-all]">
      <svg viewBox="-58 -58 116 116" className="w-full" role="img"
        aria-label={[bt("가운데는 카메라가 보는 지점", "The camera aims at the center"), cast, ...placement].join(", ")}>
        <circle r="42" stroke="currentColor" strokeOpacity=".32" fill="none" strokeDasharray="1.6 3" />
        <circle r="26" fill="var(--color-raised)" />
        <g stroke="currentColor" strokeWidth="1.5" fill="none">
          <circle r="6" />
          <path d="M-9 0h4M5 0h4M0-9v4M0 5v4" />
          {camera.azimuth !== null && <path d={`M0 0L${camera.x} ${camera.z}`} strokeDasharray="2 2" />}
        </g>
        <LightArrow light={fill} fill offset={-offset} />
        <LightArrow light={key} fill={false} offset={offset} />
        {actors.map(actor => <circle key={actor.id} data-stage-actor="" cx={actor.x} cy={actor.z}
          r={actors.length > 1 ? 2.8 : 3.6} fill="currentColor" strokeWidth="1" stroke="var(--color-card)"><title>{actor.label}</title></circle>)}
        {camera.azimuth !== null && (
          <g data-stage-camera="" transform={`translate(${camera.x} ${camera.z}) rotate(${-camera.azimuth})`}
            stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" fill="var(--color-card)">
            <rect x="-6" y="-2.5" width="12" height="7" rx="1.5" />
            <path d="M-2-3L-4-7H4L2-3Z" />
          </g>
        )}
      </svg>
      <figcaption className="grid min-w-0 gap-1.5 leading-snug">
        <strong>{camera.azimuth === null ? bt("수직 시점 · 빛의 방위", "Vertical view · azimuth")
          : bt("카메라 기준 빛의 방향", "Light from the camera view")}</strong>
        <dl className="grid gap-1">
          {([key, fill] as const).map((light, i) => (
            <div key={i} className="flex flex-wrap items-center gap-x-1.5 tabular-nums">
              <dt className="inline-flex items-center gap-0.5 font-semibold">
                <svg aria-hidden width="16" height="16" viewBox="-8 -8 16 16"><Source fill={i === 1} color={light?.color} /></svg>
                {i ? bt("보조광", "Fill") : bt("주광", "Key")}
              </dt>
              <dd>{direction(light, bt)}{light?.azimuth != null && (
                <span className="inline-block pl-1">{bt("고도", "Elev.")} {light.elevation}°</span>
              )}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1"><Video aria-hidden size={14} />{bt("카메라", "Camera")}</span>
          <span className="inline-flex items-center gap-1"><Crosshair aria-hidden size={14} />{bt("시선 중심", "Target")}</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-current" />{cast}</span>
        </div>
      </figcaption>
    </figure>
  );
}

/** 조명 카드가 화면에 들어올 때만 기존 편집기 갱신을 따라간다. 별도 렌더 루프나 카메라 조작은 없다. */
export function StudioStageLightingPlan({ h }: { readonly h: StageLightHost }) {
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={root} className="mt-2 min-h-32">{visible && <LightingDiagram h={h} />}</div>;
}
