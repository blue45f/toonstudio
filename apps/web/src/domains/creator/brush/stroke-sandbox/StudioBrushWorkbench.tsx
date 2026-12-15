import { StudioBrushV6DraftGuard } from "./StudioBrushDraftGuard";
import { isStudioBrushWorkOrRemixScope } from "./brush-studio-version-integration";
import { downloadBrushStudioSource } from "./brush-studio-source-download";
import { migrateBrushStudioV6LegacyMixboxAuthoring, serializeBrushStudioV6Authoring, type BrushStudioV6LegacyPigmentAuthoringMigration } from "./brush-studio-authoring-document";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { translateNow, useT } from "@/shared/lib/i18n";
import { r5CreatorStatusText } from "../../r5-cat1-status-i18n";

import "../../studio-brush-canvas-status-i18n";
import { StudioPigmentComparison } from "./pigment/StudioPigmentComparison";
import { StudioBrushV6ProviderPlan } from "./StudioBrushProviderPlan";
import { resolveCanonicalBrushStudioV6RecipeId } from "./brush-studio-recipe-dedupe";
import { StudioBrushV6RecipeShelf } from "./StudioBrushRecipeShelf";
import { brushStudioV6Topology } from "./brush-studio-topology-catalog";
import { isBrushStudioV6TopologyNodeCompatible } from "./brush-studio-topology-material";
import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { StudioBrushV6Experiments } from "./StudioBrushExperiments";
import {
  createBrushStudioV6EditHistory,
  parseBrushStudioV6Import,
  reduceBrushStudioV6EditHistory,
} from "./brush-studio-experiments";
import {
  brushStudioV6MaterialActiveTuningKeys,
  brushStudioV6MaterialNodeExecution,
  mapBrushStudioV6Pressure,
} from "./brush-studio-material-engine";
import {
  brushStudioV6ProductBrushHref,
  saveBrushStudioV6ProductBrush,
} from "./brush-studio-product-bridge";
import {
  BRUSH_STUDIO_V6_CANONICAL_RECIPES,
  BRUSH_STUDIO_V6_NODES,
  BRUSH_STUDIO_V6_RECIPES,
  analyzeBrushStudioV6Program,
  brushStudioV6Node,
  brushStudioV6NodesForSlot,
  detectBrushStudioV6Capabilities,
  nextBrushStudioV6Seed,
  optimizeBrushStudioV6Program,
  patchBrushStudioV6Input,
  patchBrushStudioV6Metadata,
  patchBrushStudioV6Tuning,
  replaceBrushStudioV6Slot,
  toggleBrushStudioV6Node,
  type BrushStudioV6Capabilities,
  type BrushStudioV6InputPolicy,
  type BrushStudioV6Issue,
  type BrushStudioV6NodeDescriptor,
  type BrushStudioV6Program,
  type BrushStudioV6Slot,
  type BrushStudioV6Tuning,
} from "./brush-studio-engine";
import {
  attachBrushStudioV6LivePreview,
  renderBrushStudioV6Preview,
  type BrushStudioV6LiveController,
  type BrushStudioV6Telemetry,
} from "./brush-studio-preview-lab";
import { estimateBrushStudioV6MotionResponseLength } from "./brush-studio-motion-runtime";
import { StudioClipStudioUnifiedUxPanel } from "../../drawing/StudioIllustrationUnifiedUxPanel";
import { evaluateStudioCspBenchmarkScorecard } from "../../drawing/studio-illustration-benchmark-scorecard";

const CARD = "rounded-2xl border border-line bg-card/60 p-4 shadow-sm";
const SUB = "rounded-xl border border-line bg-raised/55 p-3";
const INPUT = `min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg ${STUDIO_FOCUS_RING}`;
const BUTTON = `inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-bold text-fg transition-colors hover:border-line-strong hover:bg-raised ${STUDIO_FOCUS_RING}`;
const PRIMARY = `inline-flex min-h-11 items-center justify-center rounded-xl border border-accent/40 bg-accent px-3 py-2 text-sm font-bold text-on-accent hover:opacity-90 ${STUDIO_FOCUS_RING}`;

type Tab = "recipes" | "experiment" | "graph" | "input" | "material" | "physics" | "pattern" | "runtime";
type BrushStudioExperience = "guided" | "expert";

const BRUSH_STUDIO_EXPERIENCE_KEY = "toonstudio.brush-studio.experience";
const CANONICAL_RECIPE_COUNT = BRUSH_STUDIO_V6_CANONICAL_RECIPES.length;
const GUIDED_TABS: readonly { id: Tab; label: string }[] = [
  { id: "recipes", label: `시작 레시피 ${CANONICAL_RECIPE_COUNT}` },
  { id: "experiment", label: "비교·실험" },
  { id: "material", label: "재료·질감" },
  { id: "input", label: "입력·필압" },
  { id: "pattern", label: "패턴·문양" },
];
const EXPERT_TABS: readonly { id: Tab; label: string }[] = [
  ...GUIDED_TABS,
  { id: "graph", label: "엔진 조합" },
  { id: "physics", label: "물리" },
  { id: "runtime", label: "호환성·성능" },
];
const EXPERT_ONLY_TABS = new Set<Tab>(["graph", "physics", "runtime"]);

function readBrushStudioExperience(): BrushStudioExperience {
  try {
    return globalThis.localStorage?.getItem(BRUSH_STUDIO_EXPERIENCE_KEY) === "expert"
      ? "expert"
      : "guided";
  } catch {
    return "guided";
  }
}
type SingleSlot = Exclude<BrushStudioV6Slot, "input" | "physics" | "finish">;
type NumericKey = Exclude<keyof BrushStudioV6Tuning, "primaryColor" | "secondaryColor">;
interface SliderSpec { readonly key: NumericKey; readonly label: string; readonly hint?: string; readonly min: number; readonly max: number; readonly step: number; }

const SINGLE_SLOTS: readonly { slot: SingleSlot; label: string; description: string }[] = [
  { slot: "motion", label: "필기감", description: "직접 추종, 부드러운 추적, 스프링, 관성" },
  { slot: "carrier", label: "획 캐리어", description: "센터라인, 외곽선, 메시, 자연 붓자국, 붓털, 입자" },
  { slot: "tip", label: "촉", description: "원형, 납작 촉, 실물 종이결, 듀얼 팁, 무늬" },
  { slot: "surface", label: "표면", description: "매끄러운 필름, 종이 결 거칠기, 수채지, 캔버스" },
  { slot: "deposition", label: "도포", description: "잉크, 마커, 건식, 습식, 유화, 입자, 빛" },
  { slot: "pickup", label: "픽업", description: "강모 조합에서만 CPU 안료 저장량 보충·보조 색 혼합이 적용돼요. 캔버스 아래색을 읽는 스머지는 지원하지 않아요." },
  { slot: "pigment", label: "안료", description: "실물 물감 혼색과 디지털 혼합 방식을 선택하세요." },
  { slot: "pattern", label: "패턴", description: "톤, 해칭, 직조, 벽돌, 모티프 무늬" },
  { slot: "output", label: "출력 권위", description: "현재 획은 입력·설정을 저장하고 Canvas 접촉과 SVG 도형으로 재생해요. 가져온 다른 출력 선택은 설계 기록으로 보관하며 실제 출력은 이 공통 경로를 사용해요." },
];

const MATERIAL: readonly SliderSpec[] = [
  { key: "size", label: "크기", hint: "브러시 기본 지름이에요", min: 1, max: 240, step: 1 },
  { key: "opacity", label: "불투명도", hint: "한 획의 전체 진하기예요", min: 0, max: 1, step: 0.01 },
  { key: "flow", label: "도포 유량", hint: "한 번 지날 때 묻어 나오는 물감 양이에요", min: 0, max: 1, step: 0.01 },
  { key: "spacing", label: "찍힘 간격", hint: "붓자국이 찍히는 거리로 낮을수록 선이 매끈해요", min: 0.01, max: 4, step: 0.01 },
  { key: "surfaceTooth", label: "종이 결 거칠기", hint: "높을수록 거친 종이의 오돌토돌한 결이 선에 남아요", min: 0, max: 1, step: 0.01 },
  { key: "friction", label: "마찰", hint: "종이 위에서 붓이 걸리는 저항감이에요", min: 0, max: 1, step: 0.01 },
  { key: "absorbency", label: "흡수율", hint: "종이가 물기를 빨리 빨아들여 번짐을 줄이는 정도예요", min: 0, max: 1, step: 0.01 },
  { key: "granulation", label: "과립", hint: "물감 입자가 종이 골에 고여 거칠게 남는 정도예요", min: 0, max: 1, step: 0.01 },
  { key: "edgeDarkening", label: "테두리 물감 모임", hint: "물감 가장자리에 진한 띠가 남는 정도예요", min: 0, max: 1, step: 0.01 },
  { key: "pickup", label: "안료 보충·혼합", hint: "칠할 때 보조 색을 끌어와 섞는 정도예요", min: 0, max: 1, step: 0.01 },
  { key: "reservoir", label: "안료 저장량", hint: "붓에 한 번 머금고 길게 그을 수 있는 물감 양이에요", min: 0, max: 1, step: 0.01 },
  { key: "relief", label: "물감 두께감(입체)", hint: "물감 능선에 빛과 그림자가 생겨 도톰하게 보여요", min: 0, max: 1, step: 0.01 },
];
const PHYSICS: readonly SliderSpec[] = [
  { key: "wetness", label: "수분", hint: "높을수록 물감이 촉촉하게 퍼져요", min: 0, max: 1, step: 0.01 },
  { key: "diffusion", label: "확산", hint: "물기가 종이 위로 번져 나가는 범위예요", min: 0, max: 1, step: 0.01 },
  { key: "viscosity", label: "점도", hint: "높을수록 꾸덕한 유화처럼 버텨요", min: 0, max: 1, step: 0.01 },
  { key: "plasticity", label: "물감 굳기(형태 유지)", hint: "칠한 물감 모양이 무너지지 않고 유지되는 힘이에요", min: 0, max: 1, step: 0.01 },
  { key: "gravity", label: "중력", hint: "젖은 물감이 위아래로 흘러내리는 방향과 세기예요", min: -1, max: 1, step: 0.01 },
  { key: "bristleStrands", label: "강모 수", hint: "붓털 가닥 수로 붓결 자국을 조절해요", min: 8, max: 128, step: 8 },
  { key: "particleCount", label: "입자 수", hint: "뿌려지는 물감·가루 입자 수예요", min: 16, max: 3240, step: 16 },
  { key: "reactionRate", label: "번짐 가지 속도", hint: "물감이 종이 결을 따라 가느다랗게 퍼지는 속도예요", min: 0, max: 1, step: 0.01 },
];
const PATTERN: readonly SliderSpec[] = [
  { key: "patternDensity", label: "패턴 밀도", hint: "무늬가 채워지는 촘촘함이에요", min: 0, max: 1, step: 0.01 },
  { key: "patternScale", label: "패턴 크기", hint: "반복되는 무늬 하나의 크기예요", min: 0.1, max: 4, step: 0.01 },
  { key: "patternJitter", label: "불규칙성", hint: "무늬 배치가 자연스럽게 흐트러지는 정도예요", min: 0, max: 1, step: 0.01 },
];
const EMPTY_TELEMETRY: BrushStudioV6Telemetry = Object.freeze({ pointerType: "—", pressure: 0, tilt: 0, twist: 0, sampleRateHz: 0, rejectedPalm: false, transport: "auto" });

function materialNodeStatus(id: string, activeTuning: ReadonlySet<keyof BrushStudioV6Tuning>, topology = false): string {
  if (topology && !isBrushStudioV6TopologyNodeCompatible(id)) return "현재 획 구조와 미연결 · 실행하지 않음";
  if (id === "pickup-pigment-reservoir" && !activeTuning.has("pickup")) {
    return "강모 조합에서만 적용 · 현재 재료에서는 사용하지 않음";
  }
  const execution = brushStudioV6MaterialNodeExecution(id);
  if (execution === "native") return "공통 재료 계산기에 네이티브 연결됨";
  if (execution === "adapter") return "명시적 호환 어댑터로 연결됨 · 원본 엔진과 구분해 저장";
  return "설계 기록 · 현재 획에는 적용되지 않음";
}

function download(program: BrushStudioV6Program): void {
  downloadBrushStudioSource(serializeBrushStudioV6Authoring(program), `${program.name || "brush"}.brush.json`);
}

function Panel({ title, description, children }: { readonly title: string; readonly description: string; readonly children: ReactNode }) {
  return <section className={CARD}><h2 className="text-sm font-bold text-fg">{title}</h2><p className="mt-1 text-xs leading-relaxed text-fg-3">{description}</p><div className="mt-4">{children}</div></section>;
}

function Slider({ spec, value, onChange, inactive = false }: { readonly spec: SliderSpec; readonly value: number; readonly onChange: (value: number) => void; readonly inactive?: boolean }) {
  const id = `brush-v6-${spec.key}`;
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commitNumber = () => {
    const parsed = draft.trim() ? Number(draft) : Number.NaN;
    if (!Number.isFinite(parsed)) { setDraft(String(value)); return; }
    const next = Math.min(spec.max, Math.max(spec.min, parsed));
    setDraft(String(next));
    onChange(next);
  };
  return (
    <div className={`${SUB} ${inactive ? "opacity-55" : ""}`}>
      <div className="flex items-center justify-between gap-2 text-xs font-bold text-fg-2">
        <label htmlFor={id}>{spec.label}</label>
        <input type="number" aria-label={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "{v0} 직접 입력"), { v0: String(spec.label) })} min={spec.min} max={spec.max} step={spec.step} value={draft} disabled={inactive}
          onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commitNumber}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            else if (event.key === "Escape") setDraft(String(value));
          }}
          className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "min-h-8 w-20 rounded-md border border-line bg-card px-1.5 text-right tabular-nums text-fg {v0}"), { v0: String(STUDIO_FOCUS_RING) })} />
      </div>
      <input id={id} type="range" min={spec.min} max={spec.max} step={spec.step} value={value} disabled={inactive} onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.valueAsNumber)} className="mt-2 min-h-8 w-full accent-accent" />
      {spec.hint && !inactive ? <p className="mt-1 text-[11px] leading-snug text-fg-3">{spec.hint}</p> : null}
      {inactive ? <p className="mt-1 text-xs leading-4 text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "현재 재료 조합에서 사용하지 않음")}</p> : null}
    </div>
  );
}

function PressureCurve({ program }: { readonly program: BrushStudioV6Program }) {
  const path = Array.from({ length: 41 }, (_, index) => `${index ? "L" : "M"}${20 + index * 5},${140 - mapBrushStudioV6Pressure(index / 40, program.input) * 120}`).join(" ");
  return <figure className="mb-4 rounded-xl border border-line bg-raised/55 p-3">
    <figcaption className="text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "필압 반응 곡선")}</figcaption>
    <svg viewBox="0 0 240 165" role="img" aria-label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "가로축 입력 필압, 세로축 획에 적용되는 필압")} className="mt-2 h-40 w-full">
      <path d="M20 20V140H220 M20 80H220 M120 20V140" fill="none" className="stroke-line" />
      <path d="M20 140L220 20" fill="none" strokeDasharray="4 4" className="stroke-fg-3" opacity="0.35" />
      <path d={path} fill="none" strokeWidth="3" className="stroke-accent" />
      <text x="20" y="156" className="fill-fg-3 text-xs">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "가볍게")}</text>
      <text x="190" y="156" className="fill-fg-3 text-xs">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "강하게")}</text>
    </svg>
    <p className="text-xs leading-5 text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "입력 패드와 원고의 획에 쓰는 필압 변환이에요. 낮은 감마는 가벼운 터치에도 진하게, 높은 감마는 강하게 누를 때 진하게 반응해요.")}</p>
  </figure>;
}

const MOTION_FEEL: Record<string, { label: string; description: string }> = {
  "motion-direct": { label: "직접 추종", description: "펜 끝을 그대로 따라가요. 지연이 가장 적지만 손떨림이 그대로 남아요." },
  "motion-adaptive-ema": { label: "부드러운 추종", description: "움직임 속도에 맞춰 다듬어요. 보통 필기에 가장 무난해요." },
  "motion-spring": { label: "스프링", description: "탄력 있게 따라오며 획 끝맺음에 탄성이 생겨요." },
  "motion-google-ink": { label: "Google Ink", description: "외부 예측 모델 방식이에요. 이 브라우저에서 쓸 수 없으면 선택이 잠겨요." },
  "motion-brush-inertia": { label: "관성", description: "무거운 붓처럼 미끄러지듯 따라와요. 길게 긋는 선에 어울려요." },
  "motion-lazy-leash": { label: "게으른 목줄", description: "짧은 흔들림은 무시하고 일정 거리를 벗어나야 따라와요. 세밀한 묘사에 좋아요." },
};

/** 입력·필압 탭의 스트로크 다듬기(스무딩) 조절 — 필기감 슬롯과 안정화 강도를 기본 편집에서도 연다. */
function StrokeSmoothingPanel({ program, onChooseMotion, onPatchTuning }: {
  readonly program: BrushStudioV6Program;
  readonly onChooseMotion: (id: string) => void;
  readonly onPatchTuning: (key: NumericKey, value: number) => void;
}) {
  const options = brushStudioV6NodesForSlot("motion").map((node) => ({
    id: node.id,
    label: MOTION_FEEL[node.id]?.label ?? node.label,
    disabled: brushStudioV6MaterialNodeExecution(node.id) === "unavailable",
  }));
  const feel = MOTION_FEEL[program.slots.motion];
  const responseLength = estimateBrushStudioV6MotionResponseLength({
    motionId: program.slots.motion,
    stabilization: program.tuning.stabilization,
    size: program.tuning.size,
    friction: program.tuning.friction,
  });
  const sizeRatioPct = Math.max(1, Math.round((responseLength / Math.max(1, program.tuning.size)) * 100));
  return (
    <Panel title="스트로크 다듬기" description="펜 입력이 획으로 바뀌기 전 손떨림을 다듬는 방식을 정해요. 실제 입력 필기 패드와 원고의 획에 바로 반영돼요.">
      <Select id="brush-v6-motion" label="다듬기 방식" value={program.slots.motion} options={options} onChange={onChooseMotion} />
      {feel ? <p className="mt-2 text-xs leading-5 text-fg-3">{feel.description}</p> : null}
      <div className="mt-3">
        <Slider spec={{ key: "stabilization", label: "다듬기 강도", min: 0, max: 1, step: 0.01 }} value={program.tuning.stabilization} onChange={(value) => onPatchTuning("stabilization", value)} />
      </div>
      <p className="mt-2 text-xs leading-5 text-fg-3" role="status">
        {program.slots.motion === "motion-direct"
          ? "다듬기를 끈 상태예요. 펜 입력이 지연 없이 획에 반영돼요."
          : responseLength > 0
            ? `펜 끝을 따라잡는 거리 ≈ ${responseLength.toFixed(1)}px (브러시 크기의 약 ${sizeRatioPct}%). 강도가 높을수록 매끈하지만 살짝 늦게 따라와요.`
            : "외부 예측 모델이 입력 보정을 맡아요. 이 브라우저에서 쓸 수 없으면 선택이 잠겨요."}
      </p>
    </Panel>
  );
}

function Select({ id, label, value, options, onChange }: { readonly id: string; readonly label: string; readonly value: string; readonly options: readonly { id: string; label: string; disabled?: boolean }[]; readonly onChange: (value: string) => void }) {
  return (
    <label htmlFor={id} className="block text-xs font-bold text-fg-2">{label}
      <select id={id} value={value} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(event.currentTarget.value)} className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} mt-1.5"), { v0: String(INPUT) })}>
        {options.map((option) => <option key={option.id} value={option.id} disabled={option.disabled}>{option.label}</option>)}
      </select>
    </label>
  );
}

function ToggleNode({ node, selected, onChange, topology = false }: { readonly node: BrushStudioV6NodeDescriptor; readonly selected: boolean; readonly onChange: () => void; readonly topology?: boolean }) {
  const execution = brushStudioV6MaterialNodeExecution(node.id);
  const connected = execution !== "unavailable" && (!topology || isBrushStudioV6TopologyNodeCompatible(node.id));
  const badge = execution === "native" ? "네이티브" : execution === "adapter" ? "호환 어댑터" : "설계 기록";
  const detail = execution === "native"
    ? "공통 접촉 계산에 직접 적용해요. 관련 재료·촉 조합에 따라 표현이 달라져요."
    : execution === "adapter"
      ? "외부 엔진의 선택 의미를 보존한 명시적 호환 경로예요. 네이티브 실행과 구분해 저장해요."
      : r5CreatorStatusText("r5cat1.creator.brushV6.notAppliedToCurrentStroke", "현재 획에는 적용되지 않아요. 가져온 설정은 보관해요.");
  return (
    <button type="button" aria-pressed={selected} disabled={!connected && !selected} onClick={onChange} className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} min-h-[92px] text-left transition-colors disabled:opacity-50 {v1} {v2}"), { v0: String(SUB), v1: String(selected ? "border-accent/60 bg-accent/10" : "hover:border-line-strong"), v2: String(STUDIO_FOCUS_RING) })}>
      <span className="flex items-start justify-between gap-2"><span className="text-sm font-bold text-fg">{node.label}</span><span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs font-bold text-accent">{badge}</span></span>
      <span className="mt-1 block text-xs leading-relaxed text-fg-3">{detail}</span>
    </button>
  );
}

function Metric({ label, value }: { readonly label: string; readonly value: number }) {
  return <div className={SUB}><div className="flex justify-between text-xs font-bold text-fg-2"><span>{label}</span><span>{value}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent" style={{ width: `${value}%` }} /></div></div>;
}

function Issue({ issue }: { readonly issue: BrushStudioV6Issue }) {
  const tone = issue.severity === "error" ? "border-bad/40 bg-bad/10" : issue.severity === "warning" ? "border-warn/40 bg-warn/10" : "border-line bg-raised/55";
  return <article className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "rounded-xl border p-3 {v0}"), { v0: String(tone) })}><div className="flex justify-between gap-2"><h3 className="text-xs font-bold text-fg">{issue.title}</h3><span className="text-xs font-bold uppercase text-fg-3">{issue.severity}</span></div><p className="mt-1 text-xs text-fg-3">{issue.detail}</p>{issue.fix ? <p className="mt-2 text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "해결: ")}{issue.fix}</p> : null}</article>;
}

function nodeOptions(slot: BrushStudioV6Slot, topology = false): readonly { id: string; label: string; disabled: boolean }[] {
  return brushStudioV6NodesForSlot(slot).map((node) => {
    const execution = brushStudioV6MaterialNodeExecution(node.id);
    const suffix = execution === "adapter" ? " · 호환 어댑터" : execution === "unavailable" ? " · 설계 기록" : "";
    return { id: node.id, label: `${node.label}${suffix}`,
      disabled: execution === "unavailable" || topology && slot !== "carrier" && !isBrushStudioV6TopologyNodeCompatible(node.id) };
  });
}

function capabilityRows(capabilities: BrushStudioV6Capabilities): readonly { label: string; enabled: boolean }[] {
  return [
    ["WebGPU", capabilities.webgpu], ["WASM", capabilities.wasm], ["WebGL2", capabilities.webgl2], ["SharedArrayBuffer", capabilities.sharedArrayBuffer],
    ["pointerrawupdate", capabilities.pointerRawUpdate], ["Coalesced", capabilities.coalescedEvents], ["Predicted", capabilities.predictedEvents],
    ["Pressure", capabilities.pressure], ["Tilt", capabilities.tilt], ["Twist", capabilities.twist], ["Hover", capabilities.hover],
  ].map(([label, enabled]) => ({ label: String(label), enabled: Boolean(enabled) }));
}

export function StudioBrushV6Workbench({ scope, initialProgram }: {
  readonly scope: string; readonly initialProgram?: BrushStudioV6Program;
}) {
  return <StudioBrushV6DraftGuard key={scope} scope={scope} initialProgram={initialProgram}>{(program, sourceAlreadyStored) =>
    <StudioBrushV6Editor scope={scope} initialProgram={program} preserveInitialDraft={sourceAlreadyStored && isStudioBrushWorkOrRemixScope(scope)} />}</StudioBrushV6DraftGuard>;
}

function StudioBrushV6Editor({ scope, initialProgram, preserveInitialDraft }: {
  readonly scope: string; readonly initialProgram: BrushStudioV6Program; readonly preserveInitialDraft: boolean;
}) {
  const t = useT();
  const storageKey = `toonstudio.brush-program-v6:${encodeURIComponent(scope)}`;
  const [history, dispatchHistory] = useReducer(reduceBrushStudioV6EditHistory, initialProgram, createBrushStudioV6EditHistory);
  const program = history.present;
  const [reference, setReference] = useState<BrushStudioV6Program>(program);
  const [saving, setSaving] = useState(false);
  const [pendingMigration, setPendingMigration] = useState<{ readonly migration: BrushStudioV6LegacyPigmentAuthoringMigration; readonly filename: string } | null>(null);
  const [savedHref, setSavedHref] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("recipes");
  const [experience, setExperience] = useState<BrushStudioExperience>(readBrushStudioExperience);
  const [showCspUnifiedDock, setShowCspUnifiedDock] = useState(false);
  const [status, setStatus] = useState("설정은 이 브라우저에 자동 저장돼요. 비교·실험에서 기준을 고정하고 변경을 되돌릴 수 있어요.");
  const [telemetry, setTelemetry] = useState<BrushStudioV6Telemetry>(EMPTY_TELEMETRY);
  const [capabilities, setCapabilities] = useState<BrushStudioV6Capabilities>(() => detectBrushStudioV6Capabilities());
  const fileRef = useRef<HTMLInputElement>(null);
  const workbenchRef = useRef<HTMLElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<BrushStudioV6LiveController | null>(null);
  const currentRef = useRef(program);
  const editGenerationRef = useRef(0);
  const lastSavedProgram = useRef(preserveInitialDraft ? program : null);
  currentRef.current = program;

  const analysis = analyzeBrushStudioV6Program(program, capabilities);
  const cspScorecard = evaluateStudioCspBenchmarkScorecard({
    deviceFormFactor:
      program.deviceProfile === "tablet-pen"
        ? "tablet"
        : program.deviceProfile === "touch-hybrid"
          ? "compact"
          : "desktop",
    strokeWidthPx: program.tuning.size,
    brushOpacity: program.tuning.opacity,
    stabilizerLevel: Math.round(program.tuning.stabilization * 10),
    wetMixEnabled: program.tuning.wetness > 0,
    grainDepth: program.tuning.surfaceTooth,
    bristleCount: program.tuning.bristleStrands,
    colorMixingMode: "latent-pigment",
  });
  const physicsNodes = brushStudioV6NodesForSlot("physics");
  const finishNodes = brushStudioV6NodesForSlot("finish");
  const activeTuning = brushStudioV6MaterialActiveTuningKeys(program);
  const topology = brushStudioV6Topology(program.slots.carrier);

  useEffect(() => () => { editGenerationRef.current += 1; }, []);
  useEffect(() => setCapabilities(detectBrushStudioV6Capabilities()), []);
  useEffect(() => {
    try { globalThis.localStorage?.setItem(BRUSH_STUDIO_EXPERIENCE_KEY, experience); } catch { /* UI preference is optional */ }
  }, [experience]);
  useEffect(() => {
    if (lastSavedProgram.current !== program) {
      try {
        globalThis.localStorage?.setItem(storageKey, serializeBrushStudioV6Authoring(program));
        lastSavedProgram.current = program;
      } catch {
        setStatus(translateNow("studio.brushCanvasStatus.brushLab.v6AutosaveFailed", "설정 자동 저장에 실패했어요. 현재 설정을 JSON으로 내보내 보관하세요."));
      }
    }
    globalThis.dispatchEvent?.(new CustomEvent("toonspectrum:brush-v6-program", { detail: program }));
  }, [program, storageKey]);
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const render = () => renderBrushStudioV6Preview(canvas, program);
    render();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(render);
    observer?.observe(canvas);
    return () => observer?.disconnect();
  }, [program]);
  useEffect(() => {
    const canvas = liveRef.current;
    if (!canvas) return;
    const controller = attachBrushStudioV6LivePreview(canvas, () => currentRef.current, setTelemetry);
    controllerRef.current = controller;
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => (controller.resize ? controller.resize() : controller.clear()));
    observer?.observe(canvas);
    return () => { observer?.disconnect(); controller.destroy(); if (controllerRef.current === controller) controllerRef.current = null; };
  }, []);
  useEffect(() => controllerRef.current?.clear(), [program.id, program.seed, program.slots.surface]);
  useEffect(() => {
    const root = workbenchRef.current;
    if (!root) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const target = event.target;
      // Native text undo remains local to the edited field.
      if (target instanceof HTMLElement && (target.isContentEditable
        || target.closest("textarea,input:not([type=range]):not([type=color]),select"))) return;
      const type = event.key.toLowerCase() === "z" ? event.shiftKey ? "redo" : "undo"
        : event.key.toLowerCase() === "y" && event.ctrlKey ? "redo" : null;
      if (!type) return;
      event.preventDefault();
      editGenerationRef.current += 1;
      setSavedHref(null);
      dispatchHistory({ type });
      setPendingMigration(null);
      setStatus(type === "undo" ? "이전 브러시 설정으로 되돌렸어요." : "브러시 설정 변경을 다시 적용했어요.");
    };
    const endGroup = () => dispatchHistory({ type: "end-group" });
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Shift" || event.key === "Control" || event.key === "Alt" || event.key === "Meta") return;
      endGroup();
    };
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("keyup", onKeyUp);
    root.addEventListener("pointerup", endGroup);
    root.addEventListener("focusout", endGroup);
    return () => {
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("keyup", onKeyUp);
      root.removeEventListener("pointerup", endGroup);
      root.removeEventListener("focusout", endGroup);
    };
  }, []);

  const replace = (next: BrushStudioV6Program, message?: string, group?: string) => {
    editGenerationRef.current += 1;
    dispatchHistory({ type: "edit", program: next, group });
    setPendingMigration(null);
    setSavedHref(null);
    if (message) setStatus(message);
  };
  useEffect(() => {
    const onReaPreset = (event: Event) => {
      if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return;
      const detail = event.detail as { kernelMode?: string; stylusCurve?: string };
      let next = currentRef.current;
      let message = "";
      if (detail.kernelMode === "dual-tip-multiply") {
        next = patchBrushStudioV6Tuning(replaceBrushStudioV6Slot(replaceBrushStudioV6Slot(next, "tip", "tip-krita-dual"), "deposition", "deposit-ink"), { surfaceTooth: 0.45 });
        message = "듀얼 팁 Multiply 합성 커널을 브러시 설정에 적용했어요.";
      } else if (detail.kernelMode === "rebelle-wet-pigment") {
        next = patchBrushStudioV6Tuning(replaceBrushStudioV6Slot(next, "deposition", "deposit-wet"), { wetness: 0.72, diffusion: 0.58, granulation: 0.44 });
        message = "Rebelle 습식 안료 확산 커널을 브러시 설정에 적용했어요.";
      } else if (detail.kernelMode === "gpen-velocity-taper") {
        next = patchBrushStudioV6Tuning(replaceBrushStudioV6Slot(replaceBrushStudioV6Slot(next, "tip", "tip-round-sdf"), "deposition", "deposit-ink"), { spacing: 0.06, flow: 0.92 });
        message = "G펜 속도 감응 칼끝 테이퍼 커널을 브러시 설정에 적용했어요.";
      }
      if (detail.stylusCurve === "scurve-soft-ink") {
        next = patchBrushStudioV6Input(next, { pressureOnset: 0.04, pressureSaturation: 0.88, pressureGamma: 0.85, tiltEnabled: true });
        message = message || "S-커브 소프트 잉크 필압 곡선을 적용했어요.";
      } else if (detail.stylusCurve === "linear-precision") {
        next = patchBrushStudioV6Input(next, { pressureOnset: 0, pressureSaturation: 1, pressureGamma: 1, tiltEnabled: false });
        message = message || "선형 정밀 드로잉 응답 곡선을 적용했어요.";
      } else if (detail.stylusCurve === "heavy-chisel-tilt") {
        next = patchBrushStudioV6Input(replaceBrushStudioV6Slot(next, "tip", "tip-chisel-sdf"), { pressureOnset: 0.12, pressureSaturation: 0.95, pressureGamma: 1.45, tiltEnabled: true, tiltDeadZoneDeg: 4 });
        message = message || "고필압 치즐 기울기 보정 곡선을 적용했어요.";
      }
      if (next !== currentRef.current) replace(next, message);
    };
    globalThis.addEventListener?.("toonspectrum:brush-lab-rea-preset", onReaPreset);
    return () => globalThis.removeEventListener?.("toonspectrum:brush-lab-rea-preset", onReaPreset);
  }, []);
  const patchInput = (delta: Partial<BrushStudioV6InputPolicy>) => replace(patchBrushStudioV6Input(program, delta), undefined, `input:${Object.keys(delta).join(",")}`);
  const patchTuning = <K extends keyof BrushStudioV6Tuning>(key: K, value: BrushStudioV6Tuning[K]) => replace(patchBrushStudioV6Tuning(program, { [key]: value }), undefined, `tuning:${key}`);
  const choose = (slot: SingleSlot, id: string) => replace(replaceBrushStudioV6Slot(program, slot, id));
  const chooseRecipe = (id: string) => { const recipe = BRUSH_STUDIO_V6_RECIPES.find((entry) => entry.id === id) ?? BRUSH_STUDIO_V6_RECIPES.find((entry) => entry.id === resolveCanonicalBrushStudioV6RecipeId(id)); if (!recipe) return; controllerRef.current?.clear(); setTelemetry(EMPTY_TELEMETRY); replace(recipe.create(), `${recipe.label} 레시피를 불러왔어요.`); setTab("material"); };
  const importProgram = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (!file) return;
    const generation = ++editGenerationRef.current;
    setPendingMigration(null);
    try {
      if (file.size > 1_048_576) throw new Error(t("studio.brushCanvasStatus.brushLab.v6FileTooLarge", "브러시 파일이 허용 크기를 초과했어요."));
      const serialized = await file.text();
      if (generation !== editGenerationRef.current) return;
      try {
        replace(parseBrushStudioV6Import(serialized), `${file.name}에서 브러시 설정을 가져왔어요.`);
      } catch (error) {
        const migration = migrateBrushStudioV6LegacyMixboxAuthoring(serialized);
        if (!migration) throw error;
        setPendingMigration({ migration, filename: file.name });
        setStatus("이 파일의 이전 Mixbox 혼색을 자체 잠재 안료로 가져올 수 있어요. 현재 브러시는 유지돼요.");
      }
    } catch (error) {
      if (generation === editGenerationRef.current) setStatus(t("studio.brushCanvasStatus.brushLab.v6ImportFailedKept", { message: error instanceof Error ? error.message : t("studio.brushCanvasStatus.brushLab.v5FileReadFailed", "브러시 파일을 읽지 못했어요.") }, "{message} 현재 브러시 설정은 유지돼요."));
    }
  };

  const moveHistory = (type: "undo" | "redo") => {
    editGenerationRef.current += 1;
    setPendingMigration(null);
    setSavedHref(null);
    dispatchHistory({ type });
    setStatus(type === "undo" ? "이전 브러시 설정으로 되돌렸어요." : "브러시 설정 변경을 다시 적용했어요.");
  };
  const saveToStudio = async () => {
    if (saving || !analysis.valid) return;
    const generation = editGenerationRef.current;
    setSaving(true);
    try {
      const saved = await saveBrushStudioV6ProductBrush(program);
      // The committed row may remain in the library, but its receipt belongs only
      // to the captured edit generation, including changes made before React renders.
      if (generation !== editGenerationRef.current) return;
      setSavedHref(brushStudioV6ProductBrushHref(saved.id, scope));
      setStatus(`‘${saved.name}’ 브러시를 라이브러리에 저장하고 다시 읽어 확인했어요. 원고에서 사용하기로 그릴 수 있어요.`);
    } catch (error) {
      if (generation !== editGenerationRef.current) return;
      setStatus(error instanceof Error ? t("studio.brushCanvasStatus.brushLab.v6SaveFailedWithMessage", { message: error.message }, "브러시 저장 실패: {message}") : t("studio.brushCanvasStatus.brushLab.v6SaveFailed", "브러시를 저장하지 못했어요. 설정은 유지돼요."));
    } finally { setSaving(false); }
  };

  const tabs = experience === "expert" ? EXPERT_TABS : GUIDED_TABS;
  const changeExperience = (next: BrushStudioExperience) => {
    setExperience(next);
    if (next === "guided" && EXPERT_ONLY_TABS.has(tab)) setTab("material");
    setStatus(next === "expert"
      ? "전문가 설정을 열었어요. 엔진 조합·물리·호환성 정보를 확인할 수 있어요."
      : "기본 편집으로 돌아왔어요. 결과에 직접 영향을 주는 설정만 표시해요.");
  };

  return (
    <section ref={workbenchRef} className="space-y-4">
      <div className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-accent">BRUSH STUDIO · FULL EDIT</p>
            <h2 className="mt-1 text-lg font-bold text-fg">브러시 만들기·전체 편집</h2>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">{BRUSH_STUDIO_V6_CANONICAL_RECIPES.length}개 정본 시작 레시피에서 골라 실제 획을 비교하세요. 기본 편집은 결과 중심으로 단순하게, 전문가 설정은 12슬롯 엔진과 물리까지 단계적으로 열어요.</p>
            <div role="group" aria-label="브러시 편집 깊이" className="mt-3 inline-flex rounded-xl border border-line bg-raised/55 p-1">
              <button type="button" aria-pressed={experience === "guided"} onClick={() => changeExperience("guided")} className={`min-h-[44px] rounded-lg px-3 text-xs font-bold ${experience === "guided" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised"} ${STUDIO_FOCUS_RING}`}>기본 편집</button>
              <button type="button" aria-pressed={experience === "expert"} onClick={() => changeExperience("expert")} className={`min-h-[44px] rounded-lg px-3 text-xs font-bold ${experience === "expert" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised"} ${STUDIO_FOCUS_RING}`}>전문가 설정</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} disabled:opacity-50"), { v0: String(PRIMARY) })} disabled={saving || !analysis.valid} title={analysis.valid ? undefined : translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "실행할 수 없는 엔진 조합은 저장하지 않아요.")} onClick={() => { void saveToStudio(); }}>{saving ? translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "브러시 저장 중…") : translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "브러시로 저장")}</button>
            {savedHref ? <a href={savedHref} className={PRIMARY}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "원고에서 사용하기")}</a> : null}
            <button type="button" className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} disabled:opacity-45"), { v0: String(BUTTON) })} disabled={!history.past.length} onClick={() => moveHistory("undo")} title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "실행 취소 (⌘/Ctrl+Z)")}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "실행 취소")}</button>
            <button type="button" className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} disabled:opacity-45"), { v0: String(BUTTON) })} disabled={!history.future.length} onClick={() => moveHistory("redo")} title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "다시 실행 (⌘/Ctrl+Shift+Z)")}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "다시 실행")}</button>
            <details className="rounded-xl border border-line px-3"><summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg-2">파일·질감 도구</summary><div className="flex flex-wrap gap-2 pb-3">
            <button type="button" className={PRIMARY} onClick={() => replace(optimizeBrushStudioV6Program(program, capabilities), "장치 기능과 품질 목표에 맞게 입력·재료 설정을 조정했어요.")}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "이 기기에 맞게 조정")}</button>
            <button type="button" className={BUTTON} onClick={() => replace(patchBrushStudioV6Metadata(program, { seed: nextBrushStudioV6Seed(program.seed) }), "결정적 개성 시드를 변경했어요.")}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "질감 배치 바꾸기")}</button>
            <button type="button" className={BUTTON} onClick={() => download(program)}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "내보내기")}</button>
            <button type="button" className={BUTTON} onClick={() => fileRef.current?.click()}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "가져오기")}</button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={importProgram} />
            </div></details>
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <label htmlFor="brush-v6-name" className="text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "브러시 이름")}<input id="brush-v6-name" value={program.name} onChange={(event: ChangeEvent<HTMLInputElement>) => replace(patchBrushStudioV6Metadata(program, { name: event.currentTarget.value }), undefined, "name")} className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} mt-1.5"), { v0: String(INPUT) })} /></label>
          <details className="md:col-span-3"><summary className="min-h-11 cursor-pointer rounded-xl border border-line px-3 py-3 text-xs font-semibold text-fg-2">기기·품질 설정</summary><div className="mt-3 grid gap-3 md:grid-cols-3">
          <Select id="brush-v6-goal" label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "품질 목표")} value={program.qualityGoal} options={[{ id: "responsive", label: "최저 지연" }, { id: "balanced", label: "균형" }, { id: "material", label: "재료 충실도" }, { id: "cinematic", label: "출력 극대화" }]} onChange={(value) => replace(patchBrushStudioV6Metadata(program, { qualityGoal: value as BrushStudioV6Program["qualityGoal"] }))} />
          <Select id="brush-v6-device" label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "대상 장치")} value={program.deviceProfile} options={[{ id: "desktop-pen", label: "데스크톱 펜" }, { id: "tablet-pen", label: "태블릿 펜" }, { id: "touch-hybrid", label: "펜+터치" }, { id: "mouse", label: "마우스" }]} onChange={(value) => replace(patchBrushStudioV6Metadata(program, { deviceProfile: value as BrushStudioV6Program["deviceProfile"] }))} />
          <div className={SUB}><p className="text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "조합 진단")}</p><p className="mt-1 text-sm font-bold text-fg">{analysis.valid ? translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "조합 검사 통과") : translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "확인할 조합 있음")}</p><p className="mt-1 text-xs text-fg-3">{analysis.issues.filter((issue) => issue.severity !== "info").length}{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "개 확인 사항 · 설정 자동 저장")}</p></div>
          </div></details>
        </div>
        <p role="status" className="mt-3 rounded-xl border border-line bg-raised/55 px-3 py-2 text-xs text-fg-2">{status}{!analysis.valid ? <strong className="mt-1 block font-semibold text-fg">{analysis.issues.find((issue) => issue.severity === "error")?.title}</strong> : null}</p>
      </div>

      {pendingMigration ? <section aria-label="이전 안료 브러시 가져오기" className={CARD}>
        <h3 className="text-sm font-bold text-fg">자체 안료로 가져오기 확인</h3>
        <p className="mt-2 text-xs leading-5 text-fg-2">이전 Mixbox 브러시는 자체 잠재 안료로 혼색하며 색 결과가 달라질 수 있어요. 원본 파일을 내려받을 수 있고, 가져오기를 선택하기 전까지 현재 설정을 유지해요. 원고의 예전 획은 별도 확인 후 원본을 보존한 자체 혼색 사본으로 전환해요.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={() => downloadBrushStudioSource(pendingMigration.migration.sourceAuthoring, pendingMigration.filename)}>원본 파일 내려받기</button>
          <button type="button" className={PRIMARY} onClick={() => replace(pendingMigration.migration.program, "자체 잠재 안료로 가져왔어요. 새 획의 색은 이전 Mixbox 결과와 다를 수 있어요.")}>자체 안료로 가져오기</button>
          <button type="button" className={BUTTON} onClick={() => { setPendingMigration(null); setStatus("가져오기를 취소하고 현재 브러시를 유지했어요."); }}>가져오기 취소</button>
        </div>
      </section> : null}

      <nav aria-label="브러시 스튜디오 영역" className="flex gap-2 overflow-x-auto rounded-2xl border border-line bg-card/45 p-2">
        {tabs.map((item) => <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => setTab(item.id)} className={`min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-bold ${tab === item.id ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised"} ${STUDIO_FOCUS_RING}`}>{item.label}</button>)}
      </nav>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.75fr)]">
        <aside className="space-y-4 xl:order-last xl:sticky xl:top-4 xl:self-start">
          <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "실제 입력 필기 패드")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "펜·마우스·허용된 터치로 필압·틸트·팜 차단과 재질 반응을 확인해요.")}><canvas ref={liveRef} aria-label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "브러시 스튜디오 실제 입력 필기 패드")} className="h-72 w-full cursor-crosshair rounded-xl border border-line bg-card" /><div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><div className={SUB}><p className="font-bold text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "입력률")}</p><p className="mt-1 font-bold text-fg">{telemetry.sampleRateHz}Hz</p></div><div className={SUB}><p className="font-bold text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "필압")}</p><p className="mt-1 font-bold text-fg">{telemetry.pressure.toFixed(2)}</p></div><div className={SUB}><p className="font-bold text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "Tilt")}</p><p className="mt-1 font-bold text-fg">{telemetry.tilt.toFixed(0)}°</p></div></div><div className="mt-2 flex items-center justify-between gap-2 text-xs text-fg-3"><span>{telemetry.pointerType} {translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "· twist ")}{telemetry.twist.toFixed(0)}° · {telemetry.rejectedPalm ? translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "팜 차단") : translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "입력 수락")}</span><button type="button" className={BUTTON} onClick={() => controllerRef.current?.clear()}>{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "지우기")}</button></div></Panel>
          <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "결정적 질감 시험지")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "동일 seed로 종이·안료·입자·습식·강모·패턴 결과를 비교해요.")}><canvas ref={previewRef} role="img" aria-label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "현재 브러시의 결정적 질감 시험지")} className="h-64 w-full rounded-xl border border-line bg-card" /></Panel>
          <details className="rounded-2xl border border-line bg-card px-4"><summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-fg-2">진단·비교 정보</summary>
          <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "조합 진단·품질 추정")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "설정에서 계산한 참고 점수예요. 오류와 경고는 조합의 제약을 알려주며 실제 속도와 결과는 직접 그려서 확인하세요.")}><div className="grid grid-cols-2 gap-2"><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "필기감")} value={analysis.metrics.handFeel} /><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "재료")} value={analysis.metrics.materialFidelity} /><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "색")} value={analysis.metrics.colorFidelity} /><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "시간 물리")} value={analysis.metrics.temporalFidelity} /><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "개성")} value={analysis.metrics.uniqueness} /><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "성능")} value={analysis.metrics.performance} /><Metric label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "결정성")} value={analysis.metrics.determinism} /></div><div className="mt-3 space-y-2">{analysis.issues.length ? analysis.issues.map((entry) => <Issue key={entry.id} issue={entry} />) : <p className="rounded-xl border border-accent/35 bg-accent/10 p-3 text-xs font-bold text-accent">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "그래프 조합 검사에서 확인할 사항이 없어요.")}</p>}</div></Panel>
          <Panel
            title="표준 기준선 대비 성능·품질 비교"
            description="스튜디오 기본 기준선 대비 성능·품질·기능 배율 및 내재화 엔진 상태예요."
          >
            <div data-studio-csp-benchmark-card="true" className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border border-accent/40 bg-accent/10 px-3 py-2">
                <span className="text-xs font-bold text-fg">
                  종합 우위 {cspScorecard.compositeRatio.toFixed(2)}x
                </span>
                <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold text-on-accent">
                  {cspScorecard.meetsTwoXTarget ? "2.0x 목표 달성" : "벤치마크 측정 중"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className={SUB}>
                  <p className="text-xs font-bold text-fg-3">성능 배율</p>
                  <p className="mt-1 font-bold tabular-nums text-fg">
                    {cspScorecard.performanceRatio.toFixed(2)}x
                  </p>
                </div>
                <div className={SUB}>
                  <p className="text-xs font-bold text-fg-3">품질 배율</p>
                  <p className="mt-1 font-bold tabular-nums text-fg">
                    {cspScorecard.qualityRatio.toFixed(2)}x
                  </p>
                </div>
                <div className={SUB}>
                  <p className="text-xs font-bold text-fg-3">기능·UX 배율</p>
                  <p className="mt-1 font-bold tabular-nums text-fg">
                    {cspScorecard.featureRatio.toFixed(2)}x
                  </p>
                </div>
              </div>
              <ul className="space-y-1.5 text-xs text-fg-2">
                {cspScorecard.internalizedEngines.map((engine) => (
                  <li key={engine.id} className="rounded-lg border border-line bg-raised/55 px-2.5 py-1.5">
                    <span className="font-bold text-fg">{engine.labelKo}</span>
                    <span className="mt-0.5 block text-xs text-fg-3">
                      {engine.highlightsKo}
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                aria-expanded={showCspUnifiedDock}
                onClick={() => setShowCspUnifiedDock((prev) => !prev)}
                className={`${BUTTON} w-full text-xs`}
              >
                {showCspUnifiedDock
                  ? "다중 도구 통합 작업 도크 닫기"
                  : "다중 도구 통합 작업 도크 열기 (6탭 전체)"}
              </button>
            </div>
          </Panel>
          {experience === "expert" ? <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "선택한 재료·엔진 구성")} description={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "{v0}/{v1}개 타입 노드가 현재 프로그램을 구성해요."), { v0: String(analysis.nodes.length), v1: String(BRUSH_STUDIO_V6_NODES.length) })}><div className="flex flex-wrap gap-1.5">{analysis.nodes.map((node) => <span key={node.id} title={node.description} className="rounded-full border border-line bg-raised px-2.5 py-1 text-xs font-bold text-fg-2">{node.label}</span>)}</div></Panel> : null}
          </details>
        </aside>
        <div className="space-y-4 xl:order-first">
          {tab === "experiment" ? <StudioBrushV6Experiments program={program} reference={reference}
            onPin={() => { setReference(program); setStatus("현재 브러시 전체 설정을 비교 기준으로 고정했어요."); }}
            onRestore={() => replace(reference, "비교 기준의 전체 설정을 복원했어요. 실행 취소로 돌아갈 수 있어요.")}
            onChange={replace} /> : null}
          {tab === "recipes" ? <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "시그니처 레시피")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "이름·용도·영문 ID로 찾아 실제 질감과 조절값을 확인하세요.")}><StudioBrushV6RecipeShelf selectedId={program.id} onChoose={chooseRecipe} dedupeCanonical /></Panel> : null}

          {tab === "graph" ? <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "Engine Graph")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "실제 획은 공통 CPU 접촉 계산기를 사용해요. 회색 항목은 아직 연결되지 않은 설계 기록이며, 외부 엔진을 실행하지 않아요.")}><div className="grid gap-4 lg:grid-cols-2">{SINGLE_SLOTS.map(({ slot, label, description }) => { const selected = program.slots[slot]; const node = brushStudioV6Node(selected); return <div key={slot} className={SUB}><Select id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "brush-v6-slot-{v0}"), { v0: String(slot) })} label={label} value={selected} options={nodeOptions(slot, Boolean(topology))} onChange={(id) => choose(slot, id)} /><p className="mt-2 text-xs text-fg-3">{description}</p><p className="mt-1 text-xs font-bold text-accent">{materialNodeStatus(node.id, activeTuning, Boolean(topology))}</p></div>; })}</div></Panel> : null}
          {tab === "graph" && topology ? <Panel title={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "{v0} · 구조 설정"), { v0: String(topology.label) })} description={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "{v0} 구조 전환 시 미지원 물리·패턴은 해제돼요. 종이·도포·안료·네온은 재조합할 수 있어요."), { v0: String(topology.description) })}><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{topology.controls.map((spec) => <Slider key={spec.key} spec={spec} value={program.tuning[spec.key]} inactive={!activeTuning.has(spec.key)} onChange={(value) => patchTuning(spec.key, value)} />)}</div></Panel> : null}

          {tab === "input" ? <><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "입력·장치 정책")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "필압·틸트·호버·팜리젝션을 조절해요. 손가락 물붓은 현재 미지원이며, 해당 정책이 있는 이전 파일에서는 손가락으로 물을 칠할 수 없어요.")}><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><Select id="brush-v6-transport" label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "입력 전송")} value={program.input.transport} options={[{ id: "auto", label: "자동" }, { id: "raw-coalesced", label: "고정밀 즉시 입력 (펜 생데이터)" }, { id: "move-coalesced", label: "표준 정밀 입력 (묶음 샘플)" }, { id: "move-basic", label: "기본 입력" }]} onChange={(value) => patchInput({ transport: value as BrushStudioV6InputPolicy["transport"] })} /><Select id="brush-v6-touch" label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "터치 정책")} value={program.input.touchPolicy} options={[{ id: "pen-only", label: "펜 전용" }, { id: "pen-draw-finger-pan", label: "펜 그림·손가락 이동" }, { id: "pen-draw-two-finger-gesture", label: "펜 그림·두 손가락 제스처" }, { id: "pen-ink-finger-water", label: "손가락 물붓 · 미지원", disabled: true }, { id: "touch-draw", label: "터치 그리기" }]} onChange={(value) => patchInput({ touchPolicy: value as BrushStudioV6InputPolicy["touchPolicy"] })} /></div><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{([[
            "팜리젝션", "큰 접촉과 펜 동시 입력 차단", "palmRejection"], ["호버 프리뷰", "촉·틸트 예상 면적 표시", "hoverPreview"], ["틸트 인식", "접촉 폭·치즐·강모 방향", "tiltEnabled"]] as const).map(([label, detail, key]) => <button key={key} type="button" aria-pressed={program.input[key]} onClick={() => patchInput({ [key]: !program.input[key] })} className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "{v0} text-left {v1} {v2}"), { v0: String(SUB), v1: String(program.input[key] ? "border-accent/60 bg-accent/10" : ""), v2: String(STUDIO_FOCUS_RING) })}><span className="text-xs font-bold text-fg">{label}</span><span className="mt-1 block text-xs text-fg-3">{detail}</span></button>)}</div></Panel><StrokeSmoothingPanel program={program} onChooseMotion={(id) => choose("motion", id)} onPatchTuning={patchTuning} /><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "필압·방향 교정")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "현재 펜에 맞게 접촉 시작과 힘의 범위를 조절해요.")}><PressureCurve program={program} /><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[
            { key: "pressureOnset", label: "접촉 시작", min: 0, max: 0.4, step: 0.01 }, { key: "pressureSaturation", label: "포화", min: 0.5, max: 1, step: 0.01 }, { key: "pressureGamma", label: "감마", min: 0.2, max: 3, step: 0.01 }, { key: "tiltDeadZoneDeg", label: "틸트 데드존", min: 0, max: 20, step: 0.5 },
          ].map((spec) => <label key={spec.key} htmlFor={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "brush-v6-input-{v0}"), { v0: String(spec.key) })} className={SUB}><span className="flex justify-between text-xs font-bold text-fg-2"><span>{spec.label}</span><span>{Number(program.input[spec.key as keyof BrushStudioV6InputPolicy]).toFixed(2)}</span></span><input id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "brush-v6-input-{v0}"), { v0: String(spec.key) })} type="range" min={spec.min} max={spec.max} step={spec.step} value={Number(program.input[spec.key as keyof BrushStudioV6InputPolicy])} onChange={(event: ChangeEvent<HTMLInputElement>) => patchInput({ [spec.key]: event.currentTarget.valueAsNumber })} className="mt-2 min-h-8 w-full accent-accent" /></label>)}</div></Panel></> : null}

          {tab === "material" ? <Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "재료·표면")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "종이 접촉, 도포, 안료 pickup과 높이 표현을 직접 조절해요.")}><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{MATERIAL.map((spec) => <Slider key={spec.key} spec={spec} value={program.tuning[spec.key]} inactive={!activeTuning.has(spec.key)} onChange={(value) => patchTuning(spec.key, value)} />)}<label htmlFor="brush-v6-primary" className={SUB}><span className="text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "기본 색")}</span><input id="brush-v6-primary" type="color" value={program.tuning.primaryColor} onChange={(event: ChangeEvent<HTMLInputElement>) => patchTuning("primaryColor", event.currentTarget.value)} className="mt-2 h-10 w-full rounded-lg" /></label><label htmlFor="brush-v6-secondary" className={SUB}><span className="text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "혼합·패턴 색")}</span><input id="brush-v6-secondary" type="color" value={program.tuning.secondaryColor} disabled={!activeTuning.has("secondaryColor")} aria-describedby={!activeTuning.has("secondaryColor") ? translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "brush-v6-secondary-inactive") : undefined} onChange={(event: ChangeEvent<HTMLInputElement>) => patchTuning("secondaryColor", event.currentTarget.value)} className="mt-2 h-10 w-full rounded-lg disabled:opacity-55" />{!activeTuning.has("secondaryColor") ? <span id="brush-v6-secondary-inactive" className="mt-1 block text-xs leading-4 text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "현재 재료 조합에서 사용하지 않음")}</span> : null}</label></div></Panel> : null}

          {tab === "material" ? <StudioPigmentComparison primary={program.tuning.primaryColor}
            secondary={program.tuning.secondaryColor} node={program.slots.pigment}
            secondaryActive={activeTuning.has("secondaryColor")} onSelect={(id) => choose("pigment", id)} /> : null}

          {tab === "physics" ? <><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "물리 엔진")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "강모 접촉·안료 소모·입자·번짐 근사를 조합해요. 실제 유체 격자나 캔버스 아래색 픽업은 실행하지 않아요.")}><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{physicsNodes.map((node) => <ToggleNode key={node.id} topology={Boolean(topology)} node={node} selected={program.slots.physics.includes(node.id)} onChange={() => replace(toggleBrushStudioV6Node(program, "physics", node.id))} />)}</div></Panel><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "물리 파라미터")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "현재 획에 실제로 쓰이는 설정만 조절할 수 있어요. 회색 설정은 다른 재료 조합에서 활성화돼요.")}><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(topology?.controls ?? PHYSICS).map((spec) => <Slider key={spec.key} spec={spec} value={program.tuning[spec.key]} inactive={!activeTuning.has(spec.key)} onChange={(value) => patchTuning(spec.key, value)} />)}</div></Panel><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "마감 패스")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "현재 재료 계산에 연결된 마감만 선택할 수 있어요. 회색 항목은 실행되지 않는 설계 기록이에요.")}><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{finishNodes.map((node) => <ToggleNode key={node.id} topology={Boolean(topology)} node={node} selected={program.slots.finish.includes(node.id)} onChange={() => replace(toggleBrushStudioV6Node(program, "finish", node.id))} />)}</div></Panel></> : null}

          {tab === "pattern" ? <><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "패턴·문양")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "반복 토폴로지와 문서 위상이 다른 패턴은 독립 브러시 정체성으로 유지해요.")}><Select id="brush-v6-pattern" label={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "패턴 프로그램")} value={program.slots.pattern} options={nodeOptions("pattern", Boolean(topology))} onChange={(id) => choose("pattern", id)} /><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{PATTERN.map((spec) => <Slider key={spec.key} spec={spec} value={program.tuning[spec.key]} inactive={!activeTuning.has(spec.key)} onChange={(value) => patchTuning(spec.key, value)} />)}</div><p className="mt-3 text-xs leading-5 text-fg-3">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "같은 개성 시드와 접촉 간격은 저장·다시 열기·내보내기에도 보존돼요.")}</p></Panel></> : null}

          {tab === "runtime" ? <><StudioBrushV6ProviderPlan plan={analysis.providerPlan} /><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "실행 패스")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "선택한 그래프의 실행 설계예요. 아래 비용과 백엔드는 설계 추정이며 측정된 실행 결과가 아니에요.")}><div className="space-y-2">{analysis.passes.map((pass) => <article key={pass.id} className={SUB}><div className="flex flex-wrap justify-between gap-2"><h3 className="text-xs font-bold text-fg">{pass.label}</h3><span className="text-xs font-bold text-accent">{pass.phase} · {pass.domain} · {pass.budgetMs.toFixed(2)}ms</span></div><p className="mt-1 text-xs text-fg-3">{pass.nodeIds.map((id) => brushStudioV6Node(id).provider).filter((value, index, values) => values.indexOf(value) === index).join(" + ")} · {pass.nodeIds.map((id) => brushStudioV6Node(id).label).join(" → ") || translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "presentation")}</p></article>)}</div></Panel><Panel title={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "설계상 리소스 추정")} description={translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "그래프 모델에서 산출한 예상 필드와 메모리예요. 현재 브라우저가 실제 할당한 메모리와 다를 수 있어요.")}><div className="grid gap-2 sm:grid-cols-2">{analysis.resources.map((resource) => <div key={resource.id} className={SUB}><div className="flex justify-between text-xs font-bold text-fg"><span>{resource.id}</span><span>{resource.format}</span></div><p className="mt-1 text-xs text-fg-3">{resource.owner} {translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "· scale ")}{resource.scale}</p><p className="mt-1 text-xs font-bold text-fg-2">{translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "약 ")}{resource.estimatedMb.toFixed(1)}MB</p></div>)}</div></Panel><details className="rounded-2xl border border-line bg-card/60 px-4 py-2"><summary className="min-h-11 cursor-pointer py-2 text-xs font-bold text-fg-2">브라우저 엔진·입력 지원 세부 진단</summary><div className="pt-2 pb-3"><p className="mb-2 text-xs text-fg-3">브라우저가 제공하는 기능 유무예요. 지원 여부가 개별 외부 엔진 실행을 보장하지는 않아요.</p><div className="flex flex-wrap gap-2">{capabilityRows(capabilities).map((item) => <span key={item.label} className={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "en", "rounded-full border px-3 py-1.5 text-xs font-bold {v0}"), { v0: String(item.enabled ? "border-accent/40 bg-accent/10 text-accent" : "border-line bg-raised text-fg-3") })}>{item.label} · {item.enabled ? translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "지원") : translateCurrentStaticSourceText("domains.creator.brush.lab.StudioBrushV6Workbench", "ko", "미지원")}</span>)}</div></div></details></> : null}
        </div>

      </div>
      {showCspUnifiedDock ? (
        <StudioClipStudioUnifiedUxPanel
          onSelectColorHex={(hex) =>
            replace(
              patchBrushStudioV6Tuning(program, { primaryColor: hex }),
              `통합 색상 팔레트에서 기본 색(${hex.toUpperCase()})을 적용했어요.`,
            )
          }
          onSelectBrushShapePreset={(presetId) => {
            const wet = presetId === "watercolor" || presetId === "rough_watercolor" || presetId === "gouache";
            const dry = presetId === "chalk" || presetId === "pencil_v3_1" || presetId === "dry_india_ink";
            const chisel = presetId === "flat_marker";
            const nextTip = chisel ? "tip-chisel-sdf" : dry ? "tip-grain-exemplar" : "tip-round-sdf";
            const nextDeposition = wet ? "deposit-wet" : dry ? "deposit-dry" : presetId === "flat_marker" ? "deposit-marker" : "deposit-ink";
            const nextSpacing = presetId === "dotted_line" ? 0.55 : presetId === "dashed_line" ? 0.25 : 0.08;
            const next = patchBrushStudioV6Tuning(
              replaceBrushStudioV6Slot(replaceBrushStudioV6Slot(program, "tip", nextTip), "deposition", nextDeposition),
              { spacing: nextSpacing, wetness: wet ? 0.68 : program.tuning.wetness, surfaceTooth: dry ? 0.58 : program.tuning.surfaceTooth },
            );
            replace(next, `브러시 모양 프리셋(${presetId})을 적용했어요.`);
          }}
        />
      ) : null}
    </section>
  );
}
