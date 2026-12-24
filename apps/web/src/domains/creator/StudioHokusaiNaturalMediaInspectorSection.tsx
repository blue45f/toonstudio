import { panelStatusText } from "./studio-panel-primary-status-i18n";
import {
  Brush,
  Check,
  ChevronDown,
  Feather,
  Highlighter,
  LoaderCircle,
  Paintbrush,
  Pencil,
  RefreshCw,
  Compass,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  STUDIO_HOKUSAI_MATERIAL_PROFILES,
  STUDIO_HOKUSAI_NATURAL_MEDIA_PRESETS,
  studioHokusaiDefaultMaterialProfileId,
  studioHokusaiMaterialProfileIsCompatible,
  type StudioHokusaiMaterialProfileId,
  type StudioHokusaiNaturalMediaPresetId,
} from "./render/studio-hokusai-natural-media-contract";
import {
  STUDIO_FOCUS_RING,
  StudioSliderRow,
} from "./studio-panel-ui";

import type { StudioHokusaiNaturalMediaProductResult } from "./render/studio-hokusai-natural-media-product";
import type { DrawEl, El } from "./studio-element-model";
import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { formatNumber } from "@/shared/lib/format";

export interface StudioHokusaiNaturalMediaInspectorSectionProps {
  readonly selected: El | null;
  readonly currentColor: string;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly pageId: string;
  readonly masterEditMode: boolean;
  readonly disabled: boolean;
  readonly disabledReason: string | null;
  /** Moves the editor into object-selection mode so the artist can pick a finished stroke. */
  readonly onRequestSelectStroke?: () => void;
  readonly onReplace: (
    result: StudioHokusaiNaturalMediaProductResult,
    targetPageId: string,
    targetMasterEditMode: boolean,
  ) => boolean;
}

type Copy = readonly [ko: string, en: string];

const PRESET_ICONS: Readonly<Record<
  StudioHokusaiNaturalMediaPresetId,
  LucideIcon
>> = Object.freeze({
  pencil: Pencil,
  charcoal: Feather,
  oil: Paintbrush,
  calligraphy: Brush,
  marker: Highlighter,
});
/**
 * Two-language labels for the material transfer applied over a carrier's MYB dab alpha.
 *
 * The carrier preset chooses the libmypaint dab dynamics; the material profile chooses the
 * per-pixel texture pass. Several profiles share one carrier, so a carrier alone cannot select
 * them — `studioHokusaiDefaultMaterialProfileId` only ever resolves the carrier's legacy profile.
 */
const MATERIAL_PROFILE_LABELS: Readonly<Record<
  StudioHokusaiMaterialProfileId,
  Readonly<{ label: Copy; description: Copy }>
>> = Object.freeze({
  pencil: { label: ["흑연", "Graphite"], description: ["연필 결", "Pencil grain"] },
  charcoal: { label: ["목탄", "Charcoal"], description: ["거친 탄가루", "Rough charcoal dust"] },
  chalk: { label: ["초크", "Chalk"], description: ["분필 미네랄 결", "Chalky grain"] },
  crayon: { label: ["크레용", "Crayon"], description: ["왁스 긁힘 결", "Scratched wax"] },
  pastel: { label: ["파스텔", "Pastel"], description: ["분말·종이 비침", "Powder with paper showing"] },
  "oil-pastel": { label: ["오일파스텔", "Oil pastel"], description: ["유막 위 왁스", "Wax over oil"] },
  oil: { label: ["유화", "Oil"], description: ["유화 필름", "Oil paint film"] },
  acrylic: { label: ["아크릴", "Acrylic"], description: ["폴리머 평탄 도막", "A flat, even coat"] },
  gouache: { label: ["과슈", "Gouache"], description: ["무광 불투명", "Matte and opaque"] },
  painterly: { label: ["회화", "Painterly"], description: ["브로큰 컬러", "Broken color"] },
  calligraphy: { label: ["서예", "Calligraphy"], description: ["치즐 획", "Chisel strokes"] },
  marker: { label: ["마커", "Marker"], description: ["틸트 치즐", "Tilted chisel"] },
});

function materialProfilesForCarrier(
  presetId: StudioHokusaiNaturalMediaPresetId,
): readonly StudioHokusaiMaterialProfileId[] {
  return STUDIO_HOKUSAI_MATERIAL_PROFILES
    .filter((profile) => profile.carrierPresetId === presetId)
    .map((profile) => profile.id);
}

/** 붓 종류의 영어 이름과 설명. 한국어는 `STUDIO_HOKUSAI_NATURAL_MEDIA_PRESETS`에서 온다. */
const PRESETS_EN: Readonly<Record<StudioHokusaiNaturalMediaPresetId, Copy>> = {
  pencil: ["Pencil", "Soft pencil lines that darken and widen with pressure"],
  charcoal: ["Charcoal", "Charcoal lines that show the paper grain"],
  oil: ["Oil", "Thick painterly strokes that mix pigment"],
  calligraphy: ["Calligraphy", "Flat brush and pen lines that follow tilt and direction"],
  marker: ["Marker", "Firm marker lines that change with tilt"],
};

/** 엔진이 알려 주는 말은 한국어뿐이다. 영어 화면에서는 할 일로 바꿔 적는다. */
function engineMessage(message: string, korean: boolean): string {
  return korean || !/[가-힣]/u.test(message) ? message : "The converter ran into a problem. Try again, or reopen the editor.";
}

const COLOR_PATTERN = /^#[0-9a-f]{6}$/iu;

function selectedFreehand(value: El | null): DrawEl | null {
  return value?.type === "draw"
    && (value.kind ?? "freehand") === "freehand"
    && value.mode !== "eraser"
    && value.points.length >= 4
    ? value
    : null;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim().slice(0, 320)
    : fallback;
}

function sourceColor(
  selected: DrawEl | null,
  currentColor: string,
): string {
  if (selected && COLOR_PATTERN.test(selected.stroke)) {
    return selected.stroke.toLowerCase();
  }
  return COLOR_PATTERN.test(currentColor)
    ? currentColor.toLowerCase()
    : "#202124";
}

function sourceOpacity(selected: DrawEl | null): number {
  const opacity = selected?.opacity;
  return typeof opacity === "number"
    && Number.isFinite(opacity)
    && opacity > 0
    && opacity <= 1
    ? opacity
    : 1;
}

export function StudioHokusaiNaturalMediaInspectorSection({
  selected,
  currentColor,
  documentWidth,
  documentHeight,
  pageId,
  masterEditMode,
  disabled,
  disabledReason,
  onRequestSelectStroke,
  onReplace,
}: StudioHokusaiNaturalMediaInspectorSectionProps): ReactElement {
  const materialProfileGroupId = useId().replace(/:/gu, "");
  const materialProfileHintId = `${materialProfileGroupId}-hint`;
  const selectedDraw = selectedFreehand(selected);
  const selectedDefaultColor = sourceColor(selectedDraw, currentColor);
  const selectedDefaultOpacity = sourceOpacity(selectedDraw);
  const [open, setOpen] = useState(false);
  const [presetId, setPresetId] =
    useState<StudioHokusaiNaturalMediaPresetId>("pencil");
  const [materialProfileId, setMaterialProfileId] =
    useState<StudioHokusaiMaterialProfileId>(
      () => studioHokusaiDefaultMaterialProfileId("pencil"),
    );
  const [color, setColor] = useState(selectedDefaultColor);
  const [sizeScale, setSizeScale] = useState(1);
  const [opacity, setOpacity] = useState(selectedDefaultOpacity);
  const [seed, setSeed] = useState(0x48_4f_4b_55);
  const [capability, setCapability] =
    useState<"idle" | "checking" | "ready" | "unavailable">("idle");
  const [capabilityMessage, setCapabilityMessage] = useState<string | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const probeRef = useRef<AbortController | null>(null);
  const generationRef = useRef<AbortController | null>(null);
  const onReplaceRef = useRef(onReplace);
  const selectedId = selectedDraw?.id ?? null;
  const initializedSelectionIdRef = useRef<string | null>(selectedId);

  useEffect(() => {
    onReplaceRef.current = onReplace;
  }, [onReplace]);

  useEffect(() => {
    if (initializedSelectionIdRef.current === selectedId) return;
    initializedSelectionIdRef.current = selectedId;
    setColor(selectedDefaultColor);
    setOpacity(selectedDefaultOpacity);
  }, [selectedDefaultColor, selectedDefaultOpacity, selectedId]);

  useEffect(() => {
    generationRef.current?.abort();
    generationRef.current = null;
    setBusy(false);
    setError(null);
    setMessage(null);
  }, [selectedId]);

  useEffect(() => () => {
    probeRef.current?.abort();
    generationRef.current?.abort();
  }, []);

  const bt = useBilingual("studio.naturalMedia");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const korean = useI18n((state) => state.lang).startsWith("ko");

  const probe = (): void => {
    probeRef.current?.abort();
    const controller = new AbortController();
    probeRef.current = controller;
    setCapability("checking");
    setCapabilityMessage(null);
    setError(null);
    void import("./render/studio-hokusai-natural-media-product")
      .then(({ probeStudioHokusaiNaturalMediaProduct }) =>
        probeStudioHokusaiNaturalMediaProduct(controller.signal))
      .then((result) => {
        if (controller.signal.aborted) return;
        setCapability(result.available ? "ready" : "unavailable");
        setCapabilityMessage(result.message);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        const detail = errorMessage(
          cause,
          panelStatusText("studio.panelStatus.hokusaiNaturalMedia.engineCheckFailed", "Hokusai 자연매체 엔진을 확인하지 못했어요."),
        );
        setCapability("unavailable");
        setCapabilityMessage(detail);
      })
      .finally(() => {
        if (probeRef.current === controller) probeRef.current = null;
      });
  };

  const generate = (): void => {
    if (
      busy
      || disabled
      || capability !== "ready"
      || !selectedDraw
      || !COLOR_PATTERN.test(color)
      || !studioHokusaiMaterialProfileIsCompatible(
        presetId,
        materialProfileId,
      )
    ) return;
    const controller = new AbortController();
    const sourceSnapshot = selectedDraw;
    const targetPageId = pageId;
    const targetMasterEditMode = masterEditMode;
    generationRef.current = controller;
    setBusy(true);
    setError(null);
    setMessage(null);
    void import("./render/studio-hokusai-natural-media-product")
      .then(({ generateStudioHokusaiNaturalMediaProduct }) =>
        generateStudioHokusaiNaturalMediaProduct(
          sourceSnapshot,
          {
            presetId,
            materialProfileId,
            color: color.toLowerCase() as `#${string}`,
            sizeScale,
            opacity,
            seed,
          },
          {
            documentWidth,
            documentHeight,
            signal: controller.signal,
          },
        ))
      .then((result) => {
        if (controller.signal.aborted) return;
        // The document authority may change while the Worker is rendering.
        // Always ask the latest StudioPage transaction closure to validate the
        // source revision, page, locks and undo frontier before committing.
        if (!onReplaceRef.current(
          result,
          targetPageId,
          targetMasterEditMode,
        )) {
          throw new Error(
            bt("선택한 획이 바뀌어서 자연매체 결과를 적용하지 않았어요. 획을 다시 고른 뒤 변환해 주세요.", "The stroke changed, so the result wasn't applied. Select it again, then convert."),
          );
        }
        setMessage(result.message);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(cause, panelStatusText("studio.panelStatus.hokusaiNaturalMedia.transformFailed", "자연매체 획 변환에 실패했어요.")));
      })
      .finally(() => {
        if (generationRef.current === controller) {
          generationRef.current = null;
          setBusy(false);
        }
      });
  };

  const carrierMaterialProfiles = materialProfilesForCarrier(presetId);
  const materialProfileCompatible = studioHokusaiMaterialProfileIsCompatible(
    presetId,
    materialProfileId,
  );
  const controlsDisabled =
    disabled || busy || capability !== "ready";
  const actionDisabled =
    controlsDisabled || selectedDraw === null || !materialProfileCompatible;
  const statusLabel =
    busy
      ? bt("변환 중", "Converting")
      : capability === "checking"
        ? panelStatusText("studio.panelStatus.hokusaiNaturalMedia.checking", "확인 중")
        : capability === "ready"
          ? bt("사용 가능", "Ready")
          : capability === "unavailable"
            ? panelStatusText("studio.panelStatus.hokusaiNaturalMedia.unavailable", "사용 불가")
            : bt("확인 전", "Not checked yet");

  return (
    <details
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        setOpen(next);
        if (next && capability === "idle") probe();
        if (!next) {
          probeRef.current?.abort();
          probeRef.current = null;
        }
      }}
      data-studio-hokusai-natural-media="true"
      className="rounded-lg border border-line/65 bg-panel/30"
    >
      <summary
        className={cn(
          "flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 text-left",
          "transition-colors hover:bg-raised/70",
          STUDIO_FOCUS_RING,
          "[&::-webkit-details-marker]:hidden",
        )}
      >
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-accent/25 bg-accent-soft/40 text-accent"
        >
          <Paintbrush size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-bold text-fg">
            {bt("자연매체 붓질 변환 · 실험 기능", "Natural media · experimental")}
          </span>
          <span className="block truncate text-xs text-fg-3">
            {bt("선택 선화 → 연필 · 목탄 · 오일 · 붓 · 마커", "Selected stroke → pencil, charcoal, oil, brush, marker")}
          </span>
        </span>
        <span
          role="status"
          className={cn(
            "shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-semibold",
            capability === "ready" && !busy
              ? "border-good/30 bg-good/10 text-good"
              : capability === "unavailable"
                ? "border-warn/35 bg-warn/10 text-warn"
                : "border-line bg-card text-fg-3",
          )}
        >
          {busy || capability === "checking" ? (
            <LoaderCircle
              size={10}
              aria-hidden
              className="mr-1 inline animate-spin motion-reduce:animate-none"
            />
          ) : null}
          {statusLabel}
        </span>
        <ChevronDown
          size={14}
          aria-hidden
          className={cn(
            "shrink-0 text-fg-3 transition-transform",
            open && "rotate-180",
          )}
        />
      </summary>

      {open ? (
        <div className="space-y-3 border-t border-line/55 p-2.5">
          <div className="rounded-lg border border-line/60 bg-card/55 px-2.5 py-2">
            <p className="text-xs font-semibold text-fg-2">
              {selectedDraw
                ? say("선택 획 · {name} · {count}점", "Selected stroke · {name} · points: {count}", { name: selectedDraw.name ?? selectedDraw.brush ?? bt("펜", "Pen"), count: formatNumber(Math.floor(selectedDraw.points.length / 2)) })
                : bt("캔버스에서 완성된 자유곡선 선화를 먼저 선택해 주세요.", "First select a finished freehand stroke on the canvas.")}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
              {bt("변환에 성공하면 원본 벡터는 숨겨서 보존하고, 같은 위치에 투명 래스터를 만들어요. 실행 취소로 바로 되돌릴 수 있어요.", "The original stroke is kept but hidden, and a transparent image takes its place. Undo brings it back.")}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-warn">
              {bt("품질과 처리량 기준을 아직 통과하지 않은 실험 기능이라 직접 실행할 때만 변환해요. 기본 연필, 목탄, 오일 브러시에는 자동으로 적용되지 않아요.", "This is experimental, so it runs only when you start it. The normal pencil, charcoal, and oil brushes don't use it.")}
            </p>
            {!selectedDraw && onRequestSelectStroke ? (
              <button
                type="button"
                disabled={disabled || busy}
                onClick={onRequestSelectStroke}
                className={cn(
                  "mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft/45 px-3 text-xs font-bold text-accent hover:bg-accent-soft/70",
                  STUDIO_FOCUS_RING,
                  "disabled:cursor-not-allowed disabled:opacity-45",
                )}
              >
                <Compass size={14} aria-hidden />
                {bt("선화 선택하기", "Pick a stroke")}
              </button>
            ) : null}
          </div>

          <fieldset
            disabled={controlsDisabled}
            className="min-w-0"
          >
            <legend className="mb-1.5 text-xs font-semibold text-fg-2">
              {bt("자연매체 프로필", "Medium")}
            </legend>
            <div className="grid grid-cols-2 gap-1.5">
              {STUDIO_HOKUSAI_NATURAL_MEDIA_PRESETS.map((preset) => {
                const Icon = PRESET_ICONS[preset.id];
                return (
                  <label
                    key={preset.id}
                    title={bt(preset.description, PRESETS_EN[preset.id][1])}
                    className={cn(
                      "flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors",
                      "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
                      presetId === preset.id
                        ? "border-accent/60 bg-accent-soft/50 text-fg"
                        : "border-line bg-card text-fg-2 hover:bg-raised",
                      controlsDisabled && "cursor-not-allowed opacity-45",
                    )}
                  >
                    <input
                      type="radio"
                      name="studio-hokusai-preset"
                      value={preset.id}
                      checked={presetId === preset.id}
                      className="sr-only"
                      onChange={() => {
                        setPresetId(preset.id);
                        setMaterialProfileId(
                          studioHokusaiDefaultMaterialProfileId(preset.id),
                        );
                      }}
                    />
                    <Icon size={14} aria-hidden className="shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">
                        {bt(preset.label, PRESETS_EN[preset.id][0])}
                      </span>
                      <span className="block truncate text-xs text-fg-3">
                        {bt(preset.description, PRESETS_EN[preset.id][1])}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {carrierMaterialProfiles.length > 1 ? (
            <fieldset
              disabled={controlsDisabled}
              aria-describedby={materialProfileHintId}
              className="min-w-0"
            >
              <legend className="mb-1.5 text-xs font-semibold text-fg-2">
                {bt("재질 결", "Surface")}
              </legend>
              <p
                id={materialProfileHintId}
                className="mb-2 text-xs leading-relaxed text-fg-3"
              >
                {bt("붓 움직임은 그대로 두고 표면의 입자와 도막만 바꿔요.", "Keeps the brush movement and changes only the grain and coat.")}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {carrierMaterialProfiles.map((profileId) => {
                  const { label: [labelKo, labelEn], description: [descriptionKo, descriptionEn] } = MATERIAL_PROFILE_LABELS[profileId];
                  const profile = { label: bt(labelKo, labelEn), description: bt(descriptionKo, descriptionEn) };
                  const inputId = `${materialProfileGroupId}-${profileId}`;
                  const selectedProfile = materialProfileId === profileId;
                  return (
                    <label
                      key={profileId}
                      htmlFor={inputId}
                      title={profile.description}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors",
                        "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
                        selectedProfile
                          ? "border-accent/60 bg-accent-soft/50 text-fg"
                          : "border-line bg-card text-fg-2 hover:bg-raised",
                        controlsDisabled && "cursor-not-allowed opacity-45",
                      )}
                    >
                      <input
                        id={inputId}
                        type="radio"
                        name="studio-hokusai-material-profile"
                        value={profileId}
                        checked={selectedProfile}
                        aria-label={`${profile.label} · ${profile.description}`}
                        aria-describedby={materialProfileHintId}
                        className="sr-only"
                        onChange={() => setMaterialProfileId(profileId)}
                      />
                      <span
                        aria-hidden
                        className={cn(
                          "grid size-4 shrink-0 place-items-center rounded-full border",
                          selectedProfile
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line-strong bg-panel text-transparent",
                        )}
                      >
                        <Check size={10} strokeWidth={3} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold">
                          {profile.label}
                        </span>
                        <span className="block break-words text-xs leading-relaxed text-fg-3">
                          {profile.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
            <label className="min-w-0 text-xs font-semibold text-fg-2">
              {bt("안료 색상", "Paint color")}
              <span className="mt-1 flex gap-1.5">
                <input
                  type="color"
                  aria-label={bt("변환 물감 색상", "Paint color")}
                  value={COLOR_PATTERN.test(color) ? color : "#202124"}
                  disabled={controlsDisabled}
                  onChange={(event) => setColor(event.currentTarget.value)}
                  className="size-11 shrink-0 cursor-pointer rounded-lg border border-line bg-card p-1 disabled:cursor-not-allowed"
                />
                <input
                  type="text"
                  aria-label={bt("변환 물감 색상 코드", "Paint color code")}
                  value={color}
                  maxLength={7}
                  disabled={controlsDisabled}
                  onChange={(event) => setColor(event.currentTarget.value)}
                  className={cn(
                    "min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 font-mono text-xs uppercase text-fg",
                    STUDIO_FOCUS_RING,
                  )}
                />
              </span>
            </label>
            <div className="text-xs font-semibold text-fg-2">
              <span>{bt("시드", "Seed")}</span>
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => setSeed((value) =>
                  (Math.imul(value ^ 0x9e37_79b9, 1_664_525)
                    + 1_013_904_223) >>> 0)}
                className={cn(
                  "mt-1 flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-line bg-card text-xs text-fg-2 hover:bg-raised",
                  STUDIO_FOCUS_RING,
                )}
              >
                <RefreshCw size={13} aria-hidden />
                {bt("변경", "Change")}
              </button>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-line/60 bg-card/45 p-2.5">
            <StudioSliderRow
              label={bt("붓 크기", "Brush size")}
              min={0.25}
              max={3}
              step={0.05}
              value={sizeScale}
              disabled={controlsDisabled}
              onChange={setSizeScale}
              readout={`${sizeScale.toFixed(2)}×`}
            />
            <StudioSliderRow
              label={bt("안료 불투명도", "Paint opacity")}
              min={0.1}
              max={1}
              step={0.01}
              value={opacity}
              disabled={controlsDisabled}
              onChange={setOpacity}
              readout={`${Math.round(opacity * 100)}%`}
            />
          </div>

          <p
            role="status"
            aria-live="polite"
            className={cn(
              "rounded-lg border px-2.5 py-2 text-xs leading-relaxed",
              error
                ? "border-danger/35 bg-danger/10 text-danger"
                : "border-line/65 bg-card/50 text-fg-3",
            )}
          >
            {engineMessage(error
              ?? message
              ?? disabledReason
              ?? capabilityMessage
              ?? bt("자연매체 변환 엔진 준비를 확인한 뒤 선택한 획을 바꿀 수 있어요.", "You can convert the stroke once the converter is ready."), korean)}
          </p>

          <div className="flex gap-2">
            {busy ? (
              <button
                type="button"
                onClick={() => generationRef.current?.abort()}
                className={cn(
                  "min-h-11 flex-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised",
                  STUDIO_FOCUS_RING,
                )}
              >
                {bt("취소", "Cancel")}
              </button>
            ) : null}
            <button
              type="button"
              disabled={actionDisabled}
              onClick={generate}
              className={cn(
                "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent shadow-sm",
                STUDIO_FOCUS_RING,
                "disabled:cursor-not-allowed disabled:opacity-40",
              )}
            >
              {busy ? (
                <LoaderCircle
                  size={14}
                  aria-hidden
                  className="animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Compass size={14} aria-hidden />
              )}
              {busy ? bt("자연매체 변환 중", "Converting the stroke") : bt("선택 획을 자연매체로 변환", "Convert the stroke")}
            </button>
          </div>
        </div>
      ) : null}
    </details>
  );
}
