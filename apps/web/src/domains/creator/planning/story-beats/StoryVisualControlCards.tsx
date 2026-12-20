/**
 * 카메라 구도(4종) · 조명 무드(4종) · 효과선(5종) · 화풍 DNA(8종+커스텀) 비주얼 카드 및
 * 선택 개수 반응형 컨텍스트 액션 바.
 */
import { Layers, Palette, PlusCircle, Wand2 } from "lucide-react";
import {
  PLOTR_CAMERA_FRAMING_ORDER,
  PLOTR_CAMERA_FRAMING_PRESETS,
  PLOTR_LIGHTING_MOOD_ORDER,
  PLOTR_LIGHTING_MOOD_PRESETS,
} from "./story-beat-visual-cut-renderer";
import {
  PLOTR_EFFECT_LINE_LABELS,
  type PlotrArtStyleDna,
  type PlotrArtStylePresetId,
  type PlotrCameraFramingId,
  type PlotrEffectLineKind,
  type PlotrLightingMoodId,
} from "./story-beat-types";

const EFFECT_LINE_ORDER: readonly PlotrEffectLineKind[] = Object.freeze([
  "none",
  "focus",
  "speed",
  "fall",
  "flash",
]);

const CARD_BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2 py-1 text-left text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function FramingThumbSvg({
  framingId,
  active,
}: {
  readonly framingId: PlotrCameraFramingId;
  readonly active: boolean;
}) {
  const stroke = active ? "currentColor" : "var(--color-accent)";
  return (
    <svg viewBox="0 0 28 20" aria-hidden="true" className="h-5 w-7 shrink-0">
      <rect
        x={1}
        y={1}
        width={26}
        height={18}
        rx={2.5}
        fill="var(--color-fg)"
        fillOpacity={0.08}
        stroke={stroke}
        strokeWidth={1.1}
      />
      {framingId === "closeup" ? (
        <g stroke={stroke} fill="none" strokeWidth={1.2}>
          <circle cx={14} cy={10.5} r={5.5} />
          <path d="M 4 6 L 4 3.5 L 7 3.5 M 24 6 L 24 3.5 L 21 3.5" />
        </g>
      ) : framingId === "bust" ? (
        <g fill={stroke} opacity={0.85}>
          <circle cx={14} cy={7.5} r={3.2} />
          <path d="M 7.5 18 C 8.5 12.5, 19.5 12.5, 20.5 18 Z" />
        </g>
      ) : framingId === "full" ? (
        <g stroke={stroke} fill="none" strokeWidth={1.1}>
          <line x1={2} y1={14.5} x2={26} y2={14.5} opacity={0.5} />
          <circle cx={14} cy={6.5} r={2} fill={stroke} />
          <line x1={14} y1={8.8} x2={14} y2={14.5} />
          <line x1={14} y1={14.5} x2={11.5} y2={17.5} />
          <line x1={14} y1={14.5} x2={16.5} y2={17.5} />
        </g>
      ) : (
        <g stroke={stroke} fill="none" strokeWidth={1.1}>
          <line x1={4} y1={3} x2={12} y2={17} strokeDasharray="2 2" />
          <line x1={24} y1={3} x2={16} y2={17} strokeDasharray="2 2" />
          <path d="M 14 4 L 14 11 M 11.5 8.5 L 14 11.5 L 16.5 8.5" strokeWidth={1.3} />
        </g>
      )}
    </svg>
  );
}

export function CameraFramingVisualCards({
  cutId,
  sceneTitle,
  activeFraming,
  onSelect,
}: {
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly activeFraming: PlotrCameraFramingId;
  readonly onSelect: (framing: PlotrCameraFramingId) => void;
}) {
  return (
    <div role="group" aria-label={`${sceneTitle} 카메라 구도 전환`} className="flex flex-wrap items-center gap-1">
      {PLOTR_CAMERA_FRAMING_ORDER.map((framingId) => {
        const active = activeFraming === framingId;
        return (
          <button
            key={framingId}
            type="button"
            aria-pressed={active}
            data-testid={`plotr-cut-framing-${cutId}-${framingId}`}
            onClick={() => onSelect(framingId)}
            className={`${CARD_BTN} ${
              active
                ? "plotr-pill-active border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:text-fg"
            }`}
          >
            <FramingThumbSvg framingId={framingId} active={active} />
            <span>{PLOTR_CAMERA_FRAMING_PRESETS[framingId].labelKo}</span>
          </button>
        );
      })}
    </div>
  );
}

export function LightingMoodVisualCards({
  cutId,
  sceneTitle,
  activeMood,
  onSelect,
}: {
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly activeMood: PlotrLightingMoodId;
  readonly onSelect: (mood: PlotrLightingMoodId) => void;
}) {
  return (
    <div role="group" aria-label={`${sceneTitle} 조명 무드 전환`} className="flex flex-wrap items-center gap-1">
      {PLOTR_LIGHTING_MOOD_ORDER.map((id) => {
        const active = activeMood === id;
        const m = PLOTR_LIGHTING_MOOD_PRESETS[id];
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            data-testid={`plotr-cut-mood-${cutId}-${id}`}
            onClick={() => onSelect(id)}
            className={`${CARD_BTN} ${
              active
                ? "plotr-pill-active border-accent bg-accent-soft text-accent"
                : "border-line bg-panel text-fg-2 hover:text-fg"
            }`}
          >
            <span
              aria-hidden="true"
              className="h-5 w-7 shrink-0 rounded border border-line"
              style={{
                background: `linear-gradient(180deg, ${m.skyTopOklch} 0%, ${m.skyBottomOklch} 64%, ${m.groundOklch} 100%)`,
              }}
            />
            <span>{m.labelKo}</span>
          </button>
        );
      })}
    </div>
  );
}

function EffectLineThumbSvg({
  kind,
  active,
}: {
  readonly kind: PlotrEffectLineKind;
  readonly active: boolean;
}) {
  const stroke = active ? "currentColor" : "var(--color-accent)";
  return (
    <svg viewBox="0 0 24 18" aria-hidden="true" className="h-4.5 w-6 shrink-0">
      <rect
        x={1}
        y={1}
        width={22}
        height={16}
        rx={2}
        fill="var(--color-fg)"
        fillOpacity={0.06}
        stroke="var(--color-line)"
        strokeWidth={0.9}
      />
      {kind === "none" ? (
        <line x1={6} y1={13} x2={18} y2={5} stroke="var(--color-fg-3)" strokeWidth={1.2} />
      ) : kind === "focus" ? (
        <g stroke={stroke} strokeWidth={1.1}>
          <line x1={2} y1={2} x2={8} y2={7} />
          <line x1={22} y1={2} x2={16} y2={7} />
          <line x1={2} y1={16} x2={8} y2={11} />
          <line x1={22} y1={16} x2={16} y2={11} />
        </g>
      ) : kind === "speed" ? (
        <g stroke={stroke} strokeWidth={1.2}>
          <line x1={3} y1={5} x2={21} y2={4} />
          <line x1={3} y1={9.5} x2={21} y2={8.5} />
          <line x1={3} y1={14} x2={21} y2={13} />
        </g>
      ) : kind === "fall" ? (
        <g stroke={stroke} strokeWidth={1.2}>
          <line x1={6} y1={2.5} x2={6} y2={15.5} />
          <line x1={12} y1={2.5} x2={12} y2={15.5} />
          <line x1={18} y1={2.5} x2={18} y2={15.5} />
        </g>
      ) : (
        <g stroke={stroke} fill="none" strokeWidth={1.2}>
          <circle cx={12} cy={9} r={4.5} strokeDasharray="2.5 2" />
          <circle cx={12} cy={9} r={6.8} strokeDasharray="1.8 2.4" />
        </g>
      )}
    </svg>
  );
}

export function EffectLineVisualCards({
  cutId,
  sceneTitle,
  activeEffect,
  onSelect,
}: {
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly activeEffect: PlotrEffectLineKind;
  readonly onSelect: (effect: PlotrEffectLineKind) => void;
}) {
  return (
    <div
      role="group"
      aria-label={`${sceneTitle} 효과선 5종 선택`}
      data-testid={`story-effect-cards-${cutId}`}
      className="flex flex-wrap items-center gap-1"
    >
      {EFFECT_LINE_ORDER.map((kind) => {
        const active = activeEffect === kind;
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={active}
            data-testid={`story-cut-effect-${cutId}-${kind}`}
            onClick={() => onSelect(kind)}
            className={`${CARD_BTN} ${
              active
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:text-fg"
            }`}
          >
            <EffectLineThumbSvg kind={kind} active={active} />
            <span>{kind === "none" ? "없음" : PLOTR_EFFECT_LINE_LABELS[kind]}</span>
          </button>
        );
      })}
    </div>
  );
}

const ART_STYLE_PALETTES: Readonly<
  Record<PlotrArtStylePresetId, readonly [string, string, string]>
> = Object.freeze({
  rough: ["oklch(0.32 0.02 255)", "oklch(0.68 0.02 255)", "oklch(0.92 0.01 90)"],
  anime: ["oklch(0.66 0.19 340)", "oklch(0.62 0.19 250)", "oklch(0.84 0.14 85)"],
  "anime-3d": ["oklch(0.56 0.17 245)", "oklch(0.75 0.14 205)", "oklch(0.9 0.04 230)"],
  watercolor: ["oklch(0.76 0.12 35)", "oklch(0.78 0.1 175)", "oklch(0.88 0.08 85)"],
  "bw-manga": ["oklch(0.2 0.01 260)", "oklch(0.55 0.01 260)", "oklch(0.94 0.01 260)"],
  cinematic: ["oklch(0.3 0.06 250)", "oklch(0.68 0.15 55)", "oklch(0.82 0.08 215)"],
  "fantasy-photo": ["oklch(0.42 0.1 230)", "oklch(0.68 0.14 150)", "oklch(0.8 0.12 75)"],
  "fantasy-illust": ["oklch(0.62 0.21 315)", "oklch(0.68 0.18 220)", "oklch(0.82 0.17 80)"],
  custom: ["oklch(0.64 0.18 275)", "oklch(0.72 0.16 165)", "oklch(0.82 0.14 60)"],
});

export function ArtStyleVisualCards({
  presets,
  activeLabelKo,
  onSelect,
}: {
  readonly presets: readonly PlotrArtStyleDna[];
  readonly activeLabelKo: string;
  readonly onSelect: (preset: PlotrArtStyleDna) => void;
}) {
  return (
    <div
      role="group"
      aria-label="화풍 DNA 비주얼 프리셋 선택"
      data-testid="story-art-style-visual-grid"
      className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
    >
      {presets.map((preset) => {
        const active = activeLabelKo === preset.labelKo;
        const [c1, c2, c3] =
          ART_STYLE_PALETTES[preset.presetId] ?? ART_STYLE_PALETTES.custom;
        return (
          <button
            key={`${preset.presetId}-${preset.labelKo}`}
            type="button"
            aria-pressed={active}
            data-testid={`story-art-style-${preset.presetId}-${preset.labelKo}`}
            onClick={() => onSelect(preset)}
            className={`plotr-btn-tactile flex min-h-11 flex-col items-start gap-1.5 rounded-xl border p-2 text-left [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              active
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
            }`}
          >
            <div className="flex w-full items-center justify-between gap-1">
              <svg viewBox="0 0 36 16" aria-hidden="true" className="h-4 w-9 shrink-0">
                <rect x={0.5} y={0.5} width={35} height={15} rx={3} fill={c3} stroke={c1} strokeWidth={0.9} />
                <path
                  d="M 4 12 Q 12 3, 20 9 T 32 5"
                  fill="none"
                  stroke={c1}
                  strokeWidth={Math.max(1.2, preset.lineWeight)}
                  strokeLinecap="round"
                />
                <circle cx={28} cy={11} r={2.6} fill={c2} />
              </svg>
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                {[c1, c2, c3].map((dot, idx) => (
                  <span
                    key={idx}
                    className="size-2 rounded-full border border-line/60"
                    style={{ backgroundColor: dot }}
                  />
                ))}
              </span>
            </div>
            <span className="text-xs font-bold">{preset.labelKo}</span>
            <span className="text-xs tabular-nums opacity-80">
              선 {preset.lineWeight}px · 질감 {preset.textureGrain}%
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function StoryContextPromptBar({
  mode,
  badgeKo,
  labelKo,
  hintKo,
  buttonLabelKo,
  activeRefCount,
  artStyleLabelKo,
  promptInput,
  canRestyleOnly,
  onPromptInputChange,
  onSubmit,
  onRestyleOnly,
}: {
  readonly mode: "create" | "edit" | "compose-ref";
  readonly badgeKo: string;
  readonly labelKo: string;
  readonly hintKo: string;
  readonly buttonLabelKo: string;
  readonly activeRefCount: number;
  readonly artStyleLabelKo: string;
  readonly promptInput: string;
  readonly canRestyleOnly: boolean;
  readonly onPromptInputChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onRestyleOnly: () => void;
}) {
  return (
    <section
      aria-label="상황별 컷 액션 바"
      data-testid="plotr-context-action-bar"
      data-prompt-mode={mode}
      className="space-y-2 rounded-xl border border-line bg-panel p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-bold text-fg">
          {mode === "create" ? (
            <PlusCircle className="size-4 text-accent" aria-hidden="true" />
          ) : mode === "edit" ? (
            <Wand2 className="size-4 text-accent" aria-hidden="true" />
          ) : (
            <Layers className="size-4 text-accent" aria-hidden="true" />
          )}
          <span>{labelKo}</span>
          <span
            data-testid="story-context-mode-badge"
            className={`rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${
              mode === "compose-ref"
                ? "border-accent bg-accent text-on-accent"
                : mode === "edit"
                  ? "border-accent/50 bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2"
            }`}
          >
            {badgeKo}
          </span>
        </span>
        <span className="text-fg-3 tabular-nums">
          {activeRefCount > 0 ? `소재 ${activeRefCount} 참조 · ` : ""}
          그림체: {artStyleLabelKo}
        </span>
      </div>
      <p className="text-xs text-fg-2 [word-break:keep-all]">{hintKo}</p>
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={promptInput}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && promptInput.trim()) {
              e.preventDefault();
              onSubmit();
            }
          }}
          onChange={(e) => onPromptInputChange(e.target.value)}
          placeholder="예: 비 오는 유리창 너머로 두 인물이 마주 보는 로우앵글"
          aria-label="컷 지시문 입력"
          className="min-h-11 min-w-[14rem] flex-1 rounded-lg border border-line bg-card px-3 text-xs text-fg"
        />
        <button
          type="button"
          data-testid="plotr-context-submit-btn"
          disabled={!promptInput.trim()}
          title={!promptInput.trim() ? "컷에 반영할 지시문을 입력해 주세요" : undefined}
          onClick={onSubmit}
          className={`${CARD_BTN} border-accent bg-accent px-3 text-on-accent disabled:opacity-40`}
        >
          {buttonLabelKo}
        </button>
        {canRestyleOnly ? (
          <button
            type="button"
            data-testid="plotr-restyle-only-btn"
            onClick={onRestyleOnly}
            className={`${CARD_BTN} border-accent/50 bg-accent-soft px-3 text-accent`}
          >
            <Palette className="size-3.5" aria-hidden="true" />
            <span>화풍만 변경</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}
