import { StudioBrushTopologyControls } from "./StudioBrushTopologyControls";
import { brushStudioV6Topology } from "./stroke-sandbox/brush-studio-topology-catalog";
import { useId, useState } from "react";
import { useT } from "@/shared/lib/i18n";

import "../studio-brush-canvas-status-i18n";
import { useNavigate } from "react-router-dom";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { createBrushStudioV6ExactEditorProgram, serializeBrushStudioV6Authoring } from "./stroke-sandbox/brush-studio-authoring-document";
import {
  brushStudioV6MaterialActiveTuningKeys,
  normalizeBrushStudioV6MaterialConfig,
  type BrushStudioV6MaterialConfig,
} from "./stroke-sandbox/brush-studio-material-engine";
import type { StudioBrushEngineProgramSet } from "./studio-brush-engine-program-set";
import type { StudioBrushSnapshot } from "./studio-brush-library";

const FIELDS = [
  { key: "friction", label: "붓 저항감(마찰)", hint: "높을수록 종이 위에서 붓이 미끄러지지 않고 걸리는 느낌이 나요", min: 0, max: 1, step: 0.01 },
  { key: "absorbency", label: "종이 스며듦(흡수율)", hint: "높을수록 물감이 종이에 빠르게 스며들어 번짐이 줄어들어요", min: 0, max: 1, step: 0.01 },
  { key: "edgeDarkening", label: "테두리 물감 모임", hint: "수채 물감이 마르며 가장자리에 진한 띠가 남는 정도예요", min: 0, max: 1, step: 0.01 },
  { key: "plasticity", label: "물감 굳기(형태 유지)", hint: "물감이 흐르지 않고 칠한 모양 그대로 버티는 힘이에요", min: 0, max: 1, step: 0.01 },
  { key: "gravity", label: "중력 방향·강도", hint: "젖은 물감이 아래나 위로 흘러내리는 정도예요", min: -1, max: 1, step: 0.01 },

  { key: "flow", label: "도포 유량", hint: "한 번 칠할 때 묻어 나오는 물감의 양이에요", min: 0, max: 1, step: 0.01 },
  { key: "spacing", label: "찍힘 간격", hint: "펜촉이 찍히는 거리예요. 낮을수록 선이 매끈하게 이어져요", min: 0.01, max: 4, step: 0.01 },
  { key: "surfaceTooth", label: "종이 결 거칠기", hint: "높을수록 거친 종이의 오돌토돌한 결이 선에 남아요", min: 0, max: 1, step: 0.01 },
  { key: "granulation", label: "물감 알갱이 가라앉기", hint: "종이 골짜기에 안료 입자가 고여 오톨도톨해지는 효과예요", min: 0, max: 1, step: 0.01 },
  { key: "reservoir", label: "붓에 머금은 물감량", hint: "한 번에 길게 칠할 수 있는 물감 양이에요", min: 0, max: 1, step: 0.01 },
  { key: "pickup", label: "바닥색 섞임·보충", hint: "칠하면서 바닥 색과 자연스럽게 섞이는 정도예요", min: 0, max: 1, step: 0.01 },
  { key: "viscosity", label: "물감 되직함(점도)", hint: "높을수록 꾸덕한 유화처럼, 낮을수록 묽은 수채처럼 퍼져요", min: 0, max: 1, step: 0.01 },
  { key: "wetness", label: "물기(수분)", hint: "높을수록 물감이 촉촉하게 번지고 색이 부드럽게 섞여요", min: 0, max: 1, step: 0.01 },
  { key: "diffusion", label: "번짐", hint: "물기가 종이 위로 번져 나가는 범위예요", min: 0, max: 1, step: 0.01 },
  { key: "relief", label: "물감 두께감(입체)", hint: "물감 능선에 빛과 그림자가 생겨 도톰하게 보여요", min: 0, max: 1, step: 0.01 },
  { key: "bristleStrands", label: "붓털 수", hint: "붓을 구성하는 털 가닥 수로 붓결 자국을 정해요", min: 8, max: 128, step: 8 },
  { key: "particleCount", label: "입자 수", hint: "뿌려지는 물감·가루 입자 개수예요", min: 16, max: 3240, step: 16 },
  { key: "reactionRate", label: "번짐 가지 속도", hint: "물감이 종이 결을 따라 가느다랗게 퍼지는 속도예요", min: 0, max: 1, step: 0.01 },
  { key: "patternDensity", label: "문양 촘촘함", hint: "무늬가 채워지는 밀도예요", min: 0, max: 1, step: 0.01 },
  { key: "patternScale", label: "문양 크기", hint: "반복되는 무늬의 크기예요", min: 0.1, max: 4, step: 0.01 },
  { key: "patternJitter", label: "흩어짐", hint: "무늬가 규칙에서 벗어나 자연스럽게 섞이는 정도예요", min: 0, max: 1, step: 0.01 },
] as const;

function materialLabel(material: BrushStudioV6MaterialConfig): string {
  const topology = brushStudioV6Topology(material.slots.carrier);
  if (topology) return `${topology.label} · 결합 브러시`;
  if (material.slots.pattern !== "pattern-none") return "문양·입자 브러시";
  if (material.slots.physics.includes("physics-bristle")) return "강모·안료 소모 브러시";
  if (material.slots.deposition === "deposit-particles") return "입자·성장 브러시";
  if (material.slots.deposition === "deposit-dry") return "종이 접촉·건식 브러시";
  if (material.slots.physics.includes("physics-height")) return "물감 능선·나이프 브러시";
  if (material.slots.deposition === "deposit-wet" || material.slots.deposition === "deposit-watercolor") return "번짐·과립 브러시";
  return "커스텀 재료 브러시";
}

/** Material strokes bypass legacy oil switches; expose only fields the contact solver consumes. */
export function StudioMaterialBrushControls({ material, programSet, currentSnapshot, onChange }: {
  readonly material: BrushStudioV6MaterialConfig;
  readonly programSet: StudioBrushEngineProgramSet;
  readonly currentSnapshot?: Pick<StudioBrushSnapshot, "strokeWidth" | "color" | "brushOpacity">;
  readonly onChange: (next: StudioBrushEngineProgramSet | null) => void;
}) {
  const t = useT();
  const instanceId = useId();
  const navigate = useNavigate();
  const [notice, setNotice] = useState("");
  const active = brushStudioV6MaterialActiveTuningKeys(material);
  const topology = brushStudioV6Topology(material.slots.carrier);
  const topologyKeys = new Set(topology?.controls.map((control) => control.key));
  const fields = [...FIELDS.filter((field) => active.has(field.key) && !topologyKeys.has(field.key)), ...(topology?.controls.filter((control) => active.has(control.key)) ?? [])];
  const label = materialLabel(material);
  const openEditor = () => {
    try {
      const editorId = `material-${crypto.randomUUID()}`;
      const program = createBrushStudioV6ExactEditorProgram(material, editorId, label, currentSnapshot);
      const key = `toonstudio.brush-program-v6:${encodeURIComponent(`brush:${editorId}`)}`;
      const serialized = serializeBrushStudioV6Authoring(program);
      window.localStorage.setItem(key, serialized);
      if (window.localStorage.getItem(key) !== serialized) throw new Error(t("studio.brushCanvasStatus.brush.materialSaveMismatch", "편집 설정의 저장 결과가 일치하지 않아요."));
      navigate(`/studio/assets/brushes/${editorId}/edit`);
    } catch (error) {
      setNotice(t("studio.brushCanvasStatus.brush.materialTransferFailed", { detail: error instanceof Error ? error.message : t("studio.brushCanvasStatus.brush.materialSettingsKept", "현재 원고 설정은 유지돼요.") }, "브러시 편집기로 설정을 전달하지 못했어요. {detail}"));
    }
  };

  return <section className="space-y-3 rounded-2xl border border-line bg-card/35 p-3" aria-label="커스텀 재료 브러시 설정">
    <div className="rounded-xl border border-line bg-raised/60 p-3">
      <h3 className="text-sm font-bold text-fg">{label}</h3>
      <p className="mt-1 text-xs leading-5 text-fg-3">다음 획부터 반영돼요. 크기·기본 색·불투명도는 브러시의 기본 도구 설정에서 조절하세요.</p>
    </div>
    <StudioBrushTopologyControls material={material} onChange={(next) => onChange({ ...programSet, material: next })} />
    <div className="space-y-2">
      {fields.map((field) => {
        const hintText = "hint" in field && typeof field.hint === "string" ? field.hint : null;
        return (
          <div key={field.key} className="block rounded-xl border border-line bg-card/55 px-3 py-2">
            <div className="flex justify-between gap-3 text-xs font-semibold text-fg-2"><label htmlFor={`${instanceId}-${field.key}`}>{field.label}</label><span className="tabular-nums">{material.tuning[field.key]}</span></div>
            <input id={`${instanceId}-${field.key}`} type="range" min={field.min} max={field.max} step={field.step} value={material.tuning[field.key]}
              onChange={(event) => {
                const next = normalizeBrushStudioV6MaterialConfig({ ...material, tuning: { ...material.tuning, [field.key]: event.currentTarget.valueAsNumber } });
                if (next) onChange({ ...programSet, material: next });
              }} className="mt-1 min-h-8 w-full accent-accent" />
            {hintText ? <p className="mt-0.5 text-[11px] text-fg-3">{hintText}</p> : null}
          </div>
        );
      })}
    </div>
    <label htmlFor={`${instanceId}-secondary`} className="flex min-h-11 items-center justify-between gap-3 text-xs font-semibold text-fg-2">혼합·문양 색
      <input id={`${instanceId}-secondary`} type="color" value={material.tuning.secondaryColor} disabled={!active.has("secondaryColor")}
        aria-describedby={!active.has("secondaryColor") ? `${instanceId}-secondary-inactive` : undefined} className="h-9 w-16 rounded-lg disabled:opacity-55"
        onChange={(event) => {
          const next = normalizeBrushStudioV6MaterialConfig({ ...material, tuning: { ...material.tuning, secondaryColor: event.currentTarget.value } });
          if (next) onChange({ ...programSet, material: next });
        }} />
    </label>
    {!active.has("secondaryColor") ? <p id={`${instanceId}-secondary-inactive`} className="text-xs leading-4 text-fg-3">현재 재료 조합에서 사용하지 않음</p> : null}
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={openEditor} className={`inline-flex min-h-11 items-center rounded-xl border border-line px-3 py-2 text-xs font-semibold text-fg transition-colors hover:bg-raised ${STUDIO_FOCUS_RING}`}>브러시 편집기에서 비교·실험</button>
      <button type="button" onClick={() => onChange(null)} className={`min-h-11 rounded-xl border border-line px-3 py-2 text-xs font-semibold text-fg-3 transition-colors hover:bg-raised ${STUDIO_FOCUS_RING}`}>기본 브러시로 전환</button>
    </div>
    {notice ? <p role="status" className="text-xs leading-5 text-fg-3">{notice}</p> : null}
  </section>;
}
