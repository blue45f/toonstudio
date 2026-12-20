import { Building2, ChevronDown, Download, Plus } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";

import { StudioPrecision3dCraftPanel } from "../precision-3d-craft";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import {
  buildSketchUpArchitecturalComponentPrimitives,
  type SketchUpArchitecturalComponentKind,
} from "./studio-bg3d-mesh-full-engine";
import type { StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";

import "./studio-bg3d-panels-i18n";

export interface StudioBg3dArchitecturalModelingPanelProps {
  readonly disabled?: boolean;
  readonly onStatusChange?: (messageKo: string) => void;
  readonly onInsertScenePrimitives?: StudioBg3dInsertScenePrimitives;
}

const COMPONENT_OPTIONS: readonly {
  readonly id: SketchUpArchitecturalComponentKind;
  readonly labelKo: string;
  readonly exampleFile?: string;
}[] = [
  { id: "staircase-straight", labelKo: "직선형 계단" },
  { id: "staircase-l-landing", labelKo: "L자형 참 계단", exampleFile: "landing-stair.glb" },
  { id: "staircase-spiral", labelKo: "나선형 계단" },
  { id: "roof-gable", labelKo: "박공 지붕" },
  { id: "roof-hip", labelKo: "모임 지붕" },
  { id: "roof-hanok", labelKo: "한옥 팔작 지붕" },
  { id: "window-bay", labelKo: "돌출 베이 윈도우", exampleFile: "bay-window.glb" },
  { id: "door-arch", labelKo: "아치형 정문", exampleFile: "stone-portal.glb" },
  { id: "street-colonnade", labelKo: "열주 회랑" },
  { id: "storefront-awning", labelKo: "상가 쇼윈도·어닝" },
  { id: "rooftop-mechanical", labelKo: "옥상 물탱크·실외기" },
  { id: "street-bus-shelter", labelKo: "버스정류장 쉘터" },
];

const QUICK_WEBTOON_ARCH_PRESETS: readonly {
  readonly id: string;
  readonly labelKo: string;
  readonly kind: SketchUpArchitecturalComponentKind;
  readonly width: string;
  readonly height: string;
  readonly depth: string;
  readonly count: number;
}[] = [
  { id: "school-stair", labelKo: "학교 복도 계단", kind: "staircase-l-landing", width: "3.4", height: "3.3", depth: "4.6", count: 12 },
  { id: "tower-spiral", labelKo: "마탑 나선계단", kind: "staircase-spiral", width: "3.2", height: "4.2", depth: "3.2", count: 14 },
  { id: "hanok-roof", labelKo: "한옥 팔작 대문", kind: "roof-hanok", width: "6.4", height: "2.4", depth: "4.2", count: 8 },
  { id: "academy-arcade", labelKo: "아카데미 회랑", kind: "street-colonnade", width: "9.6", height: "4.0", depth: "3.0", count: 6 },
  { id: "grand-arch", labelKo: "유럽풍 아치 정문", kind: "door-arch", width: "3.0", height: "3.6", depth: "0.8", count: 8 },
];

type InputKey = "width" | "height" | "depth" | "x" | "y" | "z";

const INPUT_FIELDS: readonly {
  readonly key: InputKey;
  readonly labelKo: string;
  readonly min: number;
  readonly max: number;
}[] = [
  { key: "width", labelKo: "가로 (m)", min: 0.8, max: 24 },
  { key: "height", labelKo: "높이 (m)", min: 0.8, max: 18 },
  { key: "depth", labelKo: "깊이 (m)", min: 0.6, max: 24 },
  { key: "x", labelKo: "배치 X (m)", min: -1000, max: 1000 },
  { key: "y", labelKo: "배치 Y (m)", min: -1000, max: 1000 },
  { key: "z", labelKo: "배치 Z (m)", min: -1000, max: 1000 },
];

type Preview = ReturnType<typeof import("./studio-bg3d-architecture-preview").createArchitecturePreview>;

function ArchitecturePreview({ parts }: { readonly parts: readonly BgPrimitive[] }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<Preview | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable">("loading");
  const [angle, setAngle] = useState(32);
  const [top, setTop] = useState(false);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const unavailable = () => { if (active) setPhase("unavailable"); };
    target.addEventListener("webglcontextlost", unavailable);
    void import("./studio-bg3d-architecture-preview").then(({ createArchitecturePreview }) => {
      if (!active) return;
      preview.current = createArchitecturePreview(target);
      setPhase("ready");
    }).catch(unavailable);
    return () => {
      active = false;
      target.removeEventListener("webglcontextlost", unavailable);
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);
  useEffect(() => {
    if (phase !== "ready") return;
    const frame = requestAnimationFrame(() => {
      try { preview.current?.draw(parts, angle, top); }
      catch { setPhase("unavailable"); }
    });
    return () => cancelAnimationFrame(frame);
  }, [parts, angle, top, phase]);
  const title = t("studio.bg3d.architecture.preview", "배치 전 미리보기");
  return (
    <div className="space-y-1 text-xs text-fg-2" role="group" aria-label={title}>
      <div className="flex items-center justify-between gap-1">
        <span className="font-semibold">{title}</span>
        {phase === "ready" ? <button type="button" aria-pressed={top} onClick={() => setTop(!top)}
          className="min-h-11 rounded-lg border border-line px-3 font-semibold hover:bg-raised aria-pressed:border-accent aria-pressed:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {t("studio.bg3d.architecture.top", "평면 보기")}
        </button> : null}
      </div>
      <canvas ref={canvas} hidden={phase !== "ready"} role="img" aria-label={title}
        className="aspect-[5/3] w-full rounded-lg border border-line bg-panel" />
      {phase === "ready" ? (
        <label className="flex items-center gap-2">
          <span className="shrink-0">{t("studio.bg3d.architecture.angle", "시점 회전")}</span>
          <input type="range" value={angle} min={-180} max={180} aria-valuetext={angle + "°"}
            onChange={(event) => setAngle(Number(event.target.value))}
            className="min-h-11 min-w-0 flex-1 accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
          <span aria-hidden className="w-10 text-right tabular-nums">{angle}°</span>
        </label>
      ) : <p>{phase === "loading" ? t("studio.bg3d.architecture.previewLoading", "미리보기를 준비하고 있어요.")
        : t("studio.bg3d.architecture.unavailable", "미리보기를 열 수 없어요. 치수 입력과 배치는 계속할 수 있어요.")}</p>}
    </div>
  );
}

/** 건축 요소를 치수와 위치에 맞춰 만들고 실제 장면의 편집 명령으로 배치한다. */
export function StudioBg3dArchitecturalModelingPanel({
  disabled = false,
  onStatusChange,
  onInsertScenePrimitives,
}: StudioBg3dArchitecturalModelingPanelProps) {
  const t = useT();
  const inputId = useId();
  const [kind, setKind] = useState<SketchUpArchitecturalComponentKind>("staircase-straight");
  const selectedOption = COMPONENT_OPTIONS.find((option) => option.id === kind);
  const [count, setCount] = useState(8);
  const [stonePairs, setStonePairs] = useState(8);
  const [panes, setPanes] = useState(3);
  const [inputs, setInputs] = useState<Record<InputKey, string>>({
    width: "3.6", height: "3.2", depth: "4.2", x: "0", y: "0", z: "0",
  });
  const [status, setStatus] = useState<string | null>(null);
  const [precisionCraftOpen, setPrecisionCraftOpen] = useState(false);
  const usesDepth = kind !== "staircase-spiral";
  const usesCount =
    kind.startsWith("staircase-")
    || kind === "street-colonnade"
    || kind === "storefront-awning"
    || kind === "rooftop-mechanical"
    || kind === "street-bus-shelter";
  const values = {
    width: Number(inputs.width), height: Number(inputs.height), depth: Number(inputs.depth),
    x: Number(inputs.x), y: Number(inputs.y), z: Number(inputs.z),
  };
  const invalidField = INPUT_FIELDS.find(({ key, min, max }) => (key !== "depth" || usesDepth)
    && (inputs[key].trim() === "" || !Number.isFinite(values[key]) || values[key] < min || values[key] > max));
  const validationError = invalidField
    ? t("studio.bg3d.architecture.invalidInput", {
      label: t(`studio.bg3d.architecture.field.${invalidField.key}`, invalidField.labelKo),
      min: invalidField.min, max: invalidField.max,
    }, "{label}에 {min}~{max} 사이의 숫자를 입력하세요.")
    : null;
  const depthMeters = usesDepth ? values.depth : 4.2;
  const result = useMemo(() => validationError ? null : buildSketchUpArchitecturalComponentPrimitives({
    kind, widthMeters: values.width, heightMeters: values.height, depthMeters,
    stepOrBayCount: count, archStonePairs: stonePairs, frontPanes: panes,
  }), [kind, count, stonePairs, panes, validationError, values.width, values.height, depthMeters]);

  const updateStatus = (messageKo: string) => {
    setStatus(messageKo);
    onStatusChange?.(messageKo);
  };
  const insert = () => {
    if (disabled || validationError || !result || !onInsertScenePrimitives) return;
    const primitives: BgPrimitive[] = result.primitives.map((primitive) => ({
      ...primitive,
      position: [primitive.position[0] + values.x, primitive.position[1] + values.y, primitive.position[2] + values.z],
    }));
    let inserted: boolean;
    try {
      inserted = onInsertScenePrimitives(primitives, result.labelKo);
    } catch {
      updateStatus(t("studio.bg3d.architecture.insertError", "건축 요소를 배치하지 못했어요. 장면 상태를 확인한 뒤 다시 시도하세요."));
      return;
    }
    updateStatus(inserted
      ? t("studio.bg3d.architecture.inserted", {
        label: t(`studio.bg3d.architecture.kind.${kind}`, selectedOption?.labelKo ?? result.labelKo),
        count: primitives.length,
      }, "{label} {count}개 요소를 현재 3D 장면에 배치했어요.")
      : t("studio.bg3d.architecture.insertRejected", "건축 요소를 배치하지 못했어요. 장면의 편집 잠금과 도형 한도를 확인하세요."));
  };

  return (
    <section data-testid="bg3d-architectural-modeling-panel" aria-label={t("studio.bg3d.architecture.title", "배경 건축 도구")} className="space-y-3 rounded-xl border border-line bg-card p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <Building2 className="size-4 text-accent" aria-hidden />{t("studio.bg3d.architecture.title", "배경 건축 도구")}
      </h3>
      <p className="text-xs text-fg-2">{t("studio.bg3d.architecture.description", "계단, 지붕, 창호, 회랑을 만들고 장면에 배치하세요. 배치한 요소는 3D 편집기에서 선택하고 이동할 수 있어요.")}</p>
      <p className="text-xs text-fg-2">{t("studio.bg3d.architecture.dimensionScope", "치수는 기본 부품과 배치 간격의 기준이에요. 처마·회전 계단을 포함한 전체 외곽 크기는 입력값과 다를 수 있어요.")}</p>
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-line/70 bg-panel/60 p-2" role="group" aria-label="웹툰 건축 빠른 프리셋">
        {QUICK_WEBTOON_ARCH_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            data-testid={`spatial-modeler-arch-preset-${preset.id}`}
            onClick={() => {
              setKind(preset.kind);
              setCount(preset.count);
              if (preset.kind === "door-arch") setStonePairs(8);
              setInputs((prev) => ({
                ...prev,
                width: preset.width,
                height: preset.height,
                depth: preset.depth,
              }));
            }}
            className="min-h-11 rounded-full border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/50 hover:bg-raised hover:text-fg enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45 [word-break:keep-all]"
          >
            {preset.labelKo}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="group" aria-label={t("studio.bg3d.architecture.kindLabel", "건축 요소 종류")}>
        {COMPONENT_OPTIONS.map((option) => (
          <button key={option.id} type="button" disabled={disabled} aria-pressed={kind === option.id}
            data-testid={`spatial-modeler-arch-kind-${option.id}`} onClick={() => setKind(option.id)}
            className={`min-h-11 rounded-lg border px-2 py-1.5 text-left text-xs transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all] ${kind === option.id ? "border-accent bg-accent/15 font-bold text-accent" : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"}`}>
            {t(`studio.bg3d.architecture.kind.${option.id}`, option.labelKo)}
          </button>
        ))}
      </div>
      {selectedOption?.exampleFile ? (
        <div className="rounded-lg border border-line bg-panel px-2 pb-2 text-xs [word-break:keep-all] [overflow-wrap:anywhere]">
          <a href={`/assets/3d/studio-presets/${selectedOption.exampleFile}`} download
            aria-describedby={`${inputId}-example-scope`}
            className="flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-1 font-semibold text-fg underline underline-offset-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <Download className="size-4 shrink-0" aria-hidden />
            {t("studio.bg3d.architecture.downloadExample", {
              label: t(`studio.bg3d.architecture.kind.${kind}`, selectedOption.labelKo),
            }, "{label} 예제 GLB 다운로드")}
          </a>
          <p id={`${inputId}-example-scope`} className="px-1 text-fg-2">
            {t("studio.bg3d.architecture.downloadScope", "고정된 상세 예제 파일이에요. 현재 편집한 값은 반영되지 않아요.")}
          </p>
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        {INPUT_FIELDS.map(({ key, labelKo, min, max }) => (
          <label key={key} htmlFor={`${inputId}-${key}`} className="space-y-1 text-xs text-fg-2">
            <span>{t(`studio.bg3d.architecture.field.${key}`, labelKo)}</span>
            <input id={`${inputId}-${key}`} type="number" min={min} max={max} step="any" disabled={disabled || (key === "depth" && !usesDepth)}
              value={inputs[key]} aria-invalid={invalidField?.key === key}
              aria-describedby={key === "depth" && !usesDepth ? `${inputId}-depth-unused` : invalidField?.key === key ? `${inputId}-error` : undefined}
              onChange={(event) => setInputs((previous) => ({ ...previous, [key]: event.target.value }))}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
          </label>
        ))}
      </div>
      {!usesDepth ? <p id={`${inputId}-depth-unused`} className="text-xs text-fg-2">{t("studio.bg3d.architecture.depthUnused", "나선형 계단은 가로를 기준으로 원형 배치하므로 깊이 입력을 사용하지 않아요.")}</p> : null}
      {kind === "door-arch" || kind === "window-bay" ? (
        <label className="block text-xs font-semibold text-fg-2">
          {kind === "door-arch"
            ? t("studio.bg3d.architecture.stones", { count: 2 * stonePairs + 1 }, "아치돌 수: {count}개")
            : t("studio.bg3d.architecture.panes", { count: panes }, "전면 창 분할: {count}칸")}
          <input type="range" min={kind === "door-arch" ? 3 : 1} max={kind === "door-arch" ? 16 : 8}
            value={kind === "door-arch" ? stonePairs : panes} disabled={disabled}
            aria-valuetext={String(kind === "door-arch" ? 2 * stonePairs + 1 : panes)}
            onChange={(event) => (kind === "door-arch" ? setStonePairs : setPanes)(Number(event.target.value))}
            className="block min-h-11 w-full accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
      ) : null}
      <label hidden={!usesCount} htmlFor={`${inputId}-count`} className="space-y-1 text-xs text-fg-2">
        <span>{t("studio.bg3d.architecture.count", { count }, "계단 단수 / 열주 경간 수: {count}")}</span>
        <input id={`${inputId}-count`} type="range" min="3" max="24" step="1" disabled={disabled || !usesCount}
          aria-describedby={!usesCount ? `${inputId}-count-unused` : undefined}
          aria-label={t("studio.bg3d.architecture.countLabel", "건축 컴포넌트 분할 수")} value={count}
          onChange={(event) => setCount(Number(event.target.value))} className="min-h-11 w-full accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
      </label>
      {result ? <ArchitecturePreview parts={result.primitives} /> : null}
      {!usesCount ? <p hidden id={`${inputId}-count-unused`} className="text-xs text-fg-2">{t("studio.bg3d.architecture.countUnused", "분할 수는 계단 단수와 열주 회랑 경간에만 사용해요. 선택한 건축 요소에는 적용하지 않아요.")}</p> : null}
      {validationError ? <p id={`${inputId}-error`} role="alert" className="text-xs text-danger">{validationError}</p> : null}
      {!onInsertScenePrimitives ? <p className="text-xs text-fg-2">{t("studio.bg3d.architecture.noScene", "3D 배경 편집기에서 장면을 열면 건축 요소를 배치할 수 있어요.")}</p> : null}
      <button type="button" data-testid="spatial-modeler-arch-insert-scene-btn"
        disabled={disabled || !onInsertScenePrimitives || Boolean(validationError)} onClick={insert}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
        <Plus className="size-4" aria-hidden />{t("studio.bg3d.architecture.insert", "현재 3D 장면에 건축 요소 배치")}{result ? t("studio.bg3d.architecture.elementCount", { count: result.primitiveCount }, " ({count}개)") : ""}
      </button>
      <p role="status" aria-live="polite" data-testid="bg3d-architecture-status" className="text-xs text-fg-2">{status ?? t("studio.bg3d.architecture.ready", "건축 요소를 고른 뒤 치수와 배치 위치를 입력하세요.")}</p>
      <details
        data-testid="studio-precision-3d-craft-disclosure"
        className="group/p3d-craft rounded-xl border border-line bg-panel"
        onToggle={(event) => setPrecisionCraftOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span className="[word-break:keep-all]">
            {t("studio.bg3d.precisionCraft.summary", "최정밀 3D 품질 엔진 · 매니폴드 0 · 베벨 · PBR · GLB 예산")}
          </span>
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/p3d-craft:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        {precisionCraftOpen ? (
          <div className="border-t border-line p-2.5">
            <StudioPrecision3dCraftPanel />
          </div>
        ) : null}
      </details>
    </section>
  );
}
