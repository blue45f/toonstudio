/** Watercolor engine program controls and shared MixerCard container for `StudioBrushEngineMixer.tsx`. */
import { TriangleAlert } from "lucide-react";
import type { ChangeEvent, ReactNode } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { resolveStudioBrushRenderFamily } from "./brush";
import {
  studioBrushWatercolorProgramSetFrom,
  type StudioBrushEngineProgramSet,
} from "./studio-brush-engine-program-set";

import { cn } from "@/shared/lib/utils";

export function MixerCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card/45 p-3">
      <h3 className="text-sm font-bold text-fg">{title}</h3>
      {description ? (
        <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{description}</p>
      ) : null}
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

const STUDIO_WET_EDGE_BLOOM_PROGRAM_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "edge-bloom": "가장자리 마름 띠",
  "granulating-wash": "물감 알갱이 가라앉기",
  "fiber-feather": "한지 결 따라 번짐",
  "chroma-halo": "색 테두리 번짐",
});

const STUDIO_LIVING_INK_BAKE_PROGRAM_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "sumi-flow-bake": "먹물 번짐 굳히기",
  "fluid-feather-lite": "가벼운 수채 번짐",
});

const STUDIO_WATERCOLOR_PROGRAM_RECIPES = Object.freeze([
  { id: "lane", label: "레인 기본", bloom: "", bake: "" },
  { id: "edge", label: "건조 링", bloom: "edge-bloom", bake: "" },
  { id: "granular", label: "과립 침전", bloom: "granulating-wash", bake: "" },
  { id: "fiber", label: "생지 번짐", bloom: "fiber-feather", bake: "" },
  { id: "chroma", label: "크로마 후광", bloom: "chroma-halo", bake: "" },
  { id: "sumi", label: "수묵 정착", bloom: "", bake: "sumi-flow-bake" },
  { id: "fluid", label: "유체 페더", bloom: "", bake: "fluid-feather-lite" },
] as const);

export function StudioBrushWatercolorProgramControls({
  brushId,
  programSet,
  onChange,
}: {
  brushId: string;
  programSet: StudioBrushEngineProgramSet | null;
  onChange?: ((next: StudioBrushEngineProgramSet | null) => void) | undefined;
}) {
  if (resolveStudioBrushRenderFamily(brushId) !== "watercolor") return null;
  const current = programSet?.watercolor ?? null;
  const bloomId = current?.wetEdgeBloomProgramId ?? "";
  const bakeId = current?.livingInkBakeProgramId ?? "";
  const conflicting = Boolean(bloomId && bakeId);

  function emit(nextBloom: string, nextBake: string) {
    if (!onChange) return;
    if (!nextBloom && !nextBake) {
      onChange(null);
      return;
    }
    onChange(studioBrushWatercolorProgramSetFrom({
      ...(nextBloom ? { wetEdgeBloomProgramId: nextBloom } : {}),
      ...(nextBake ? { livingInkBakeProgramId: nextBake } : {}),
    }));
  }

  const renderSelect = (
    label: string,
    value: string,
    options: Readonly<Record<string, string>>,
    onPick: (next: string) => void,
    hint: string,
  ) => (
    <label className="block rounded-xl border border-line bg-card/55 px-3 py-2.5">
      <span className="text-xs font-semibold text-fg-2">{label}</span>
      <select
        value={value}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => onPick(event.currentTarget.value)}
        className={cn(
          "mt-1.5 h-10 w-full rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg",
          STUDIO_FOCUS_RING,
        )}
      >
        <option value="">레인 기본값</option>
        {Object.entries(options).map(([id, text]) => (
          <option key={id} value={id}>{text}</option>
        ))}
      </select>
      <span className="mt-1 block text-xs leading-relaxed text-fg-3">{hint}</span>
    </label>
  );

  return (
    <MixerCard
      title="수채 엔진 프로그램"
      description="물 번짐·알갱이 가라앉기 또는 마른 뒤 종이에 굳히기를 선택해요. 두 효과 중 하나만 실행해 결과를 쉽게 예측해요."
    >
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {STUDIO_WATERCOLOR_PROGRAM_RECIPES.map((recipe) => {
          const selected = bloomId === recipe.bloom && bakeId === recipe.bake;
          return (
            <button
              key={recipe.id}
              type="button"
              aria-pressed={selected}
              onClick={() => emit(recipe.bloom, recipe.bake)}
              className={cn(
                "min-h-9 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors",
                selected
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-card/45 text-fg-3 hover:bg-raised",
                STUDIO_FOCUS_RING,
              )}
            >
              {recipe.label}
            </button>
          );
        })}
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {renderSelect(
          "젖은 테두리 번짐",
          bloomId,
          STUDIO_WET_EDGE_BLOOM_PROGRAM_LABELS,
          (next) => emit(next, next ? "" : bakeId),
          "번짐을 고르면 건조 후 굳히기를 끄고 젖은 가장자리 효과 하나만 적용해요.",
        )}
        {renderSelect(
          "건조 후 종이에 굳히기",
          bakeId,
          STUDIO_LIVING_INK_BAKE_PROGRAM_LABELS,
          (next) => emit(next ? "" : bloomId, next),
          "굳히기를 고르면 번짐을 끄고 마른 뒤의 종이 스며듦 효과만 적용해요.",
        )}
      </div>
      {conflicting ? (
        <button
          type="button"
          onClick={() => emit(bloomId, "")}
          className={cn(
            "mt-2 flex w-full items-center gap-1.5 rounded-lg border border-warn/35 bg-warn/5 px-2.5 py-2 text-left text-xs font-medium text-warn",
            STUDIO_FOCUS_RING,
          )}
        >
          <TriangleAlert size={13} aria-hidden /> 동시 저장된 두 프로그램을 블룸 하나로 정리
        </button>
      ) : null}
    </MixerCard>
  );
}
