import type { TemplateBalloon, TemplateCutLayout } from "./studio-template-cut-layouts";

import { SCENES } from "@/shared/components/scene/scene-media";

function Balloon({ balloon }: { readonly balloon: TemplateBalloon }) {
  return (
    <span
      data-template-balloon="true"
      className="absolute grid place-content-center gap-[12%] rounded-[50%] border border-scrim/60 bg-on-scrim px-[4%]"
      style={{ left: `${balloon.x}%`, top: `${balloon.y}%`, width: `${balloon.w}%`, height: `${balloon.h}%` }}
    >
      {balloon.tail ? (
        <span
          className="absolute -bottom-0.5 size-1.5 rotate-45 border-b border-r border-scrim/60 bg-on-scrim"
          style={balloon.tail === "left" ? { left: "22%" } : { right: "22%" }}
        />
      ) : null}
      <span className="relative mx-auto block h-px w-4 max-w-full bg-scrim/60" />
      <span className="relative mx-auto block h-px w-2.5 max-w-full bg-scrim/60" />
    </span>
  );
}

/** 흰 원고 한 쪽에 칸과 말풍선을 실제 비율로 놓는다. 칸 사이 여백은 종이가 그대로 비친다. */
export function StudioTemplateCutSheet({ layout, accent }: { readonly layout: TemplateCutLayout; readonly accent: string }) {
  return (
    <div className="relative size-full overflow-hidden bg-on-scrim" aria-hidden>
      {layout.titled ? (
        <span className="absolute left-[6%] top-[5%] block h-[4%] w-[46%] rounded-full" style={{ backgroundColor: accent }} />
      ) : null}
      {layout.cuts.map((cut, index) => {
        const scene = SCENES[layout.scenes[index % layout.scenes.length] ?? "desk"];
        return (
          <span
            key={index}
            data-template-cut={index + 1}
            className="absolute block overflow-hidden"
            style={{ left: `${cut.x}%`, top: `${cut.y}%`, width: `${cut.w}%`, height: `${cut.h}%`, ...(cut.clip ? { clipPath: cut.clip } : {}) }}
          >
            <img src={scene.wide.small} alt="" loading="lazy" decoding="async" draggable={false}
              className="absolute inset-0 size-full object-cover" style={{ objectPosition: scene.wide.focus }} />
            {cut.clip ? null : <span className="absolute inset-0 border border-scrim/60" />}
          </span>
        );
      })}
      {layout.speedLines ? (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-x-0 top-[30%] h-[27%] w-full">
          {[[0, 8], [0, 22], [0, 84], [0, 95], [100, 6], [100, 20], [100, 70], [100, 86]].map(([x = 0, y = 0]) => (
            <line key={`${x}-${y}`} x1={x} y1={y} x2={x === 0 ? 34 : 66} y2={50 + (y - 50) * 0.35} stroke="var(--color-on-scrim)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      ) : null}
      {(layout.balloons ?? []).map((balloon) => <Balloon key={`${balloon.x}-${balloon.y}`} balloon={balloon} />)}
    </div>
  );
}
