import { Cpu, HardDrive, Layers, PenTool, Sparkles } from "lucide-react";
import type { ReactElement } from "react";

import type { BrushRuntimeCertification, BrushRuntimePhase } from "./brush-studio-v5-runtime-types";

export interface BrushRuntimeVisualDiagramProps {
  readonly certification: BrushRuntimeCertification;
  readonly stagePassCounts: Readonly<Record<Exclude<BrushRuntimePhase, "hover">, number>>;
  readonly latencyMs: number;
  readonly budgetMs: number;
  readonly jitterMs: number;
  readonly stable: boolean;
  readonly title: string;
  readonly subtitle: string;
}

const PIPELINE_STAGES: readonly { readonly id: Exclude<BrushRuntimePhase, "hover">; readonly label: string }[] = [
  { id: "preview", label: "미리보기" },
  { id: "live", label: "실시간" },
  { id: "settle", label: "안정화" },
  { id: "commit", label: "확정" },
  { id: "export", label: "내보내기" },
];

const BRUSH_CAPABILITY_MATRIX_ICONS = [
  { key: "gpu", label: "연산", Icon: Cpu },
  { key: "layers", label: "타일", Icon: Layers },
  { key: "memory", label: "격리", Icon: HardDrive },
  { key: "input", label: "펜 입력", Icon: PenTool },
  { key: "quality", label: "질감", Icon: Sparkles },
] as const;

export function BrushCapabilityMatrixStrip(): ReactElement {
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="하드웨어 기능 범주">
      {BRUSH_CAPABILITY_MATRIX_ICONS.map(({ key, label, Icon }) => (
        <span key={key} className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2 py-1 text-xs font-medium text-fg-2 [word-break:keep-all]">
          <Icon className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>{label}</span>
        </span>
      ))}
    </div>
  );
}

function stageStrokeColor(active: boolean, certification: BrushRuntimeCertification): string {
  if (!active) return "var(--color-line-strong)";
  if (certification === "certified") return "var(--color-good)";
  if (certification === "conditional") return "var(--color-warn)";
  if (certification === "blocked") return "var(--color-bad)";
  return "var(--color-accent)";
}

export function BrushRuntimeVisualDiagram({
  certification,
  stagePassCounts,
  latencyMs,
  budgetMs,
  jitterMs,
  stable,
  title,
  subtitle,
}: BrushRuntimeVisualDiagramProps): ReactElement {
  const safeBudget = Math.max(1, budgetMs);
  const latencyRatio = Math.min(1, Math.max(0.06, latencyMs / (safeBudget * 1.5)));
  const budgetMarkRatio = Math.min(0.95, Math.max(0.15, safeBudget / (safeBudget * 1.5)));
  const jitterRatio = Math.min(1, Math.max(0.06, jitterMs / 16));
  const latencyOver = latencyMs > safeBudget;
  const jitterOver = !stable || jitterMs > 8;

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-line bg-panel/70 p-3 [word-break:keep-all]">
      <div className="flex flex-wrap items-center gap-3">
        <img
          src="/brand/luminous-atelier-20261114/icon-studio-pen-ink.webp"
          alt="브러시 엔진 펜촉 아틀리에 아이콘"
          loading="lazy"
          decoding="async"
          className="size-11 shrink-0 rounded-xl border border-line bg-card object-cover"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-fg">{title}</p>
          <p className="mt-0.5 text-xs text-fg-2">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {BRUSH_CAPABILITY_MATRIX_ICONS.map(({ key, Icon, label }) => (
            <span key={key} title={label} className="grid size-7 place-items-center rounded-lg border border-line bg-card text-fg-2">
              <Icon className="size-3.5" aria-hidden="true" />
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[1.45fr_1fr]">
        <svg viewBox="0 0 500 84" role="img" aria-label="5단계 브러시 실행 파이프라인: 미리보기, 실시간, 안정화, 확정, 내보내기" className="h-20 w-full rounded-lg border border-line bg-card p-1">
          {PIPELINE_STAGES.map((stage, index) => {
            const x = 10 + index * 98;
            const passCount = stagePassCounts[stage.id] ?? 0;
            const active = passCount > 0;
            const stroke = stageStrokeColor(active, certification);
            return (
              <g key={stage.id}>
                {index > 0 ? <path d={`M ${x - 14} 42 L ${x - 2} 42`} stroke={active ? stroke : "var(--color-line-strong)"} strokeWidth={2} strokeLinecap="round" /> : null}
                <rect x={x} y={12} width={84} height={60} rx={10} fill={certification === "blocked" && active ? "var(--color-bad)" : "var(--color-panel)"} fillOpacity={certification === "blocked" && active ? 0.14 : 1} stroke={stroke} strokeWidth={active ? 2 : 1.25} />
                <text x={x + 42} y={36} textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">{stage.label}</text>
                <text x={x + 42} y={56} textAnchor="middle" fill={active ? stroke : "var(--color-fg-2)"} fontSize="10" fontWeight="600">{passCount} pass</text>
              </g>
            );
          })}
        </svg>

        <svg viewBox="0 0 280 84" role="img" aria-label={`지연 ${latencyMs.toFixed(1)}밀리초, 변동성 ${jitterMs.toFixed(1)}밀리초 품질 허용 기준 막대`} className="h-20 w-full rounded-lg border border-line bg-card p-1">
          <text x={12} y={20} fill="var(--color-fg-2)" fontSize="10" fontWeight="600">지연(Latency)</text>
          <text x={268} y={20} textAnchor="end" fill="var(--color-fg)" fontSize="10" fontWeight="700">{latencyMs.toFixed(1)} / {safeBudget.toFixed(1)}ms</text>
          <rect x={12} y={26} width={256} height={10} rx={5} fill="var(--color-panel)" stroke="var(--color-line)" />
          <rect x={12} y={26} width={Math.round(256 * latencyRatio)} height={10} rx={5} fill={latencyOver ? "var(--color-bad)" : "var(--color-good)"} />
          <line x1={12 + Math.round(256 * budgetMarkRatio)} y1={23} x2={12 + Math.round(256 * budgetMarkRatio)} y2={39} stroke="var(--color-fg)" strokeWidth={1.5} />
          <text x={12} y={56} fill="var(--color-fg-2)" fontSize="10" fontWeight="600">지터(Jitter)</text>
          <text x={268} y={56} textAnchor="end" fill="var(--color-fg)" fontSize="10" fontWeight="700">{jitterMs.toFixed(1)}ms · {stable ? "안정" : "변동"}</text>
          <rect x={12} y={62} width={256} height={10} rx={5} fill="var(--color-panel)" stroke="var(--color-line)" />
          <rect x={12} y={62} width={Math.round(256 * jitterRatio)} height={10} rx={5} fill={jitterOver ? "var(--color-warn)" : "var(--color-cool)"} />
        </svg>
      </div>
    </div>
  );
}
