import { buildColorizePsdBridgePlan } from "./colorize-psd-bridge";

/** 선택 페이지의 채색 층 구성을 PSD 순서로 보여 준다. 없는 층은 없다고 적는다. */
export function StudioColorizePsdBridgeSection({
  autoColorRoles,
}: {
  readonly autoColorRoles: readonly ("color" | "lineart" | "background")[];
}) {
  const plan = buildColorizePsdBridgePlan({ autoColorRoles });
  return (
    <div className="rounded-lg border border-line bg-card/40 p-3" aria-label="채색 층 PSD 구성">
      <p className="text-xs font-bold text-fg">채색 층 구성 (PSD 순서)</p>
      <ul className="mt-2 space-y-1 text-xs text-fg-2">
        {[...plan.layers].reverse().map((layer) => (
          <li key={layer.kind} className="flex flex-wrap items-baseline gap-x-2">
            <strong className="text-fg">{layer.labelKo}</strong>
            <span>{layer.state === "separated" ? "분리됨" : layer.state === "merged" ? "합쳐짐" : "없음"}</span>
            <span className="text-fg-3">{layer.noteKo}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs leading-relaxed text-fg-3 break-keep">{plan.summaryKo}</p>
    </div>
  );
}
