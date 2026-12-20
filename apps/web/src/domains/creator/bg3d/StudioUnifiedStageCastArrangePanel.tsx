"use no memo";
import type { FormEvent } from "react";
import { LocateFixed, ShieldCheck } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { HEIGHT_PRESET_CM, type StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export interface StudioUnifiedStageCastArrangePanelProps {
  readonly busy: boolean;
  readonly totalCastCount: number;
  readonly heightCm: number | null;
  readonly selectedModel: NonNullable<StudioUnifiedStageHostLike["selectedCustomModel"]>;
  readonly onApplyHeightCm: (cm: number) => void;
  readonly onUpdateAxis: (field: "position" | "rotation" | "scale", axis: 0 | 1 | 2, value: number) => void;
  readonly onGroundSnap: () => void;
  readonly onSeparateOverlaps: () => void;
}

export function StudioUnifiedStageCastArrangePanel({
  busy,
  totalCastCount,
  heightCm,
  selectedModel,
  onApplyHeightCm,
  onUpdateAxis,
  onGroundSnap,
  onSeparateOverlaps,
}: StudioUnifiedStageCastArrangePanelProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");

  return (
    <div className="space-y-3" data-testid="unified-cast-free-placement-panel">
      <div>
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="font-medium text-fg-2">{bt("캐릭터 키", "Character Height")}</span>
          <span className="font-semibold tabular-nums text-fg" data-testid="studio-cast-height">
            {heightCm === null ? bt("측정 중", "Measuring") : `${heightCm}cm`}
          </span>
        </div>
        <input
          type="range"
          min={100}
          max={220}
          step={1}
          value={heightCm ?? 100}
          disabled={busy || heightCm === null}
          aria-valuetext={heightCm === null ? bt("측정 중", "Measuring") : `${heightCm}cm`}
          aria-label={bt("캐릭터 신장(cm)", "Character height in cm")}
          onChange={(event) => onApplyHeightCm(Number(event.currentTarget.value))}
          className="h-11 w-full accent-accent disabled:opacity-45"
        />
        <div className="mt-1.5 grid grid-cols-[repeat(auto-fit,minmax(3.25rem,1fr))] gap-1">
          {HEIGHT_PRESET_CM.map((cm) => (
            <button
              key={cm}
              type="button"
              disabled={busy || heightCm === null}
              aria-pressed={heightCm === cm}
              onClick={() => onApplyHeightCm(cm)}
              className={cn(
                "min-h-11 min-w-11 rounded-md border px-1 text-xs font-semibold tabular-nums transition-colors disabled:opacity-45",
                heightCm === cm
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              {cm}cm
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-line bg-card/60 p-2.5">
        <span className="mb-2 block text-xs font-semibold text-fg-2 [word-break:keep-all]">
          {bt("3D 공간 자유 좌표 · 회전 · 크기", "Free 3D Placement (XYZ · Yaw · Scale)")}
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {([
            { axis: 0 as const, label: "X (m)", value: selectedModel.position?.[0] ?? 0 },
            { axis: 1 as const, label: "Y (m)", value: selectedModel.position?.[1] ?? 0 },
            { axis: 2 as const, label: "Z (m)", value: selectedModel.position?.[2] ?? 0 },
          ]).map((item) => (
            <label key={item.axis} className="flex flex-col gap-0.5 text-xs text-fg-3">
              <span className="font-medium">{item.label}</span>
              <input
                type="number"
                step={0.05}
                min={-15}
                max={15}
                aria-label={item.label}
                data-testid={`unified-cast-pos-${item.axis}`}
                value={Number((item.value ?? 0).toFixed(2))}
                onChange={(event: FormEvent<HTMLInputElement>) =>
                  onUpdateAxis("position", item.axis, Number(event.currentTarget.value))
                }
                disabled={busy}
                className="min-h-11 w-full rounded-md border border-line bg-panel px-2 text-xs tabular-nums text-fg"
              />
            </label>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-0.5 text-xs text-fg-3">
            <span>{bt("Y 회전 (°)", "Yaw (°)")}</span>
            <input
              type="number"
              step={5}
              min={-180}
              max={180}
              aria-label={bt("Y 회전 각도", "Yaw degrees")}
              data-testid="unified-cast-yaw-deg"
              value={Math.round(((selectedModel.rotation?.[1] ?? 0) * 180) / Math.PI)}
              onChange={(event: FormEvent<HTMLInputElement>) =>
                onUpdateAxis("rotation", 1, (Number(event.currentTarget.value) * Math.PI) / 180)
              }
              disabled={busy}
              className="min-h-11 w-full rounded-md border border-line bg-panel px-2 text-xs tabular-nums text-fg"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-fg-3">
            <span>{bt("균일 크기 (×)", "Scale (×)")}</span>
            <input
              type="number"
              step={0.05}
              min={0.3}
              max={3}
              aria-label={bt("균일 크기 배율", "Uniform scale")}
              data-testid="unified-cast-uniform-scale"
              value={Number((selectedModel.scale?.[1] ?? 1).toFixed(2))}
              onChange={(event: FormEvent<HTMLInputElement>) => {
                const s = Math.max(0.25, Math.min(3.5, Number(event.currentTarget.value)));
                if (!Number.isFinite(s)) return;
                onUpdateAxis("scale", 0, s);
                onUpdateAxis("scale", 1, s);
                onUpdateAxis("scale", 2, s);
              }}
              disabled={busy}
              className="min-h-11 w-full rounded-md border border-line bg-panel px-2 text-xs tabular-nums text-fg"
            />
          </label>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy}
            data-testid="unified-cast-ground-snap-btn"
            onClick={onGroundSnap}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg hover:border-accent/60 hover:text-accent [word-break:keep-all]"
          >
            <LocateFixed size={13} aria-hidden />
            {bt("바닥 자동 맞춤", "Ground Snap")}
          </button>
          <button
            type="button"
            disabled={busy || totalCastCount < 2}
            data-testid="unified-cast-separate-collision-btn"
            onClick={onSeparateOverlaps}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:border-accent/60 hover:text-fg disabled:opacity-45 [word-break:keep-all]"
          >
            <ShieldCheck size={13} aria-hidden />
            {bt("겹침 자동 띄우기", "Separate Overlaps")}
          </button>
        </div>
      </div>
    </div>
  );
}
