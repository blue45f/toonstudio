import {
  ArrowRight,
  ArrowRightLeft,
  CircleUserRound,
  Palette,
  PersonStanding,
  RotateCcw,
  Scissors,
  Search,
  SlidersHorizontal,
  Compass,
  Wand2,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { CharacterStylePortrait } from "./CharacterStylePortrait";
import {
  avatarForgeBangStyleOptions,
  AVATAR_FORGE_FACE_ACCENT_OPTIONS,
  AVATAR_FORGE_FACE_LIMITS,
  AVATAR_FORGE_HAIR_LIMITS,
  AVATAR_FORGE_HAIR_STYLE_OPTIONS,
  AVATAR_FORGE_PRESETS,
  DEFAULT_AVATAR_FORGE_STATE,
  applyAvatarForgeHairStyleRecipe,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  serializeAvatarForgeState,
  setAvatarForgeSemanticFaceMorph,
  type AvatarForgeFaceAccentId,
  type AvatarForgeFaceParams,
  type AvatarForgeHairParams,
  type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { useAvatarForgeText } from "./studio-vrm-avatar-forge-i18n";
import { avatarForgeBangNameId, useAvatarForgeNames } from "./studio-vrm-avatar-forge-names-i18n";
import { carryAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { resolveStudioVrmAvatarForgeVisualProportionMetrics } from "./studio-vrm-avatar-forge-face-controller";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import {
  applyStudioVrmCharacterVariant,
  listStudioVrmCharacterVariantSummaries,
} from "./studio-vrm-character-variants";
import {
  resolveStudioVrmProportionMetrics,
  STUDIO_VRM_PROPORTION_KEYS,
  STUDIO_VRM_PROPORTION_LIMITS,
  STUDIO_VRM_PROPORTION_PRESETS,
  type StudioVrmProportionKey,
  type StudioVrmProportionMetrics,
} from "./studio-vrm-proportion-core";
import {
  countStudioVrmAvatarForgeChanges,
  describeStudioVrmAvatarForgeState,
  StudioVrmAvatarForgePreview,
} from "./StudioVrmAvatarForgePreview";
import { StudioVrmAvatarForgeGenerateSection } from "./StudioVrmAvatarForgeGenerateSection";
import { StudioVrmForgeRangeControl } from "./StudioVrmForgeRangeControl";

import type { StudioVrmSemanticFaceMorphProfile } from "./studio-vrm-semantic-face-morph";

/** 정밀 파라미터 슬라이더 순서 — 라벨/범위는 AVATAR_FORGE_HAIR_LIMITS가 단일 소스. */
const HAIR_DETAIL_KEYS = ["strandWidth", "fringe", "curl", "shine", "wave", "ahoge", "tailHeight"] as const;
const ORDERED_PROPORTION_PRESETS = Object.freeze(
  [...STUDIO_VRM_PROPORTION_PRESETS].sort(
    (left, right) => left.targetHeadUnits - right.targetHeadUnits,
  ),
);

type ForgeView = "presets" | "body" | "hair" | "face";
type ForgePresetFilter = "all" | "romance" | "modern" | "action" | "fantasy";

const FORGE_PRESET_FILTERS: ReadonlyArray<{
  readonly id: ForgePresetFilter;
  readonly keywords: readonly string[];
}> = [
  { id: "all", keywords: [] },
  { id: "romance", keywords: ["romance", "soft", "long", "bob", "diva", "로맨스", "소프트"] },
  { id: "modern", keywords: ["natural", "short", "pop", "modern", "senior", "내추럴", "숏", "팝"] },
  { id: "action", keywords: ["action", "pony", "fire", "wolf", "액션", "파이어"] },
  { id: "fantasy", keywords: ["elegant", "silver", "mint", "gold", "fantasy", "엘리건트", "실버"] },
] as const;

const FACE_SHAPE_PRESETS: ReadonlyArray<{
  readonly id: "balanced" | "soft-round" | "oval" | "sharp" | "soft-volume" | "chibi";
  readonly face: AvatarForgeFaceParams;
}> = [
  {
    id: "balanced",
    face: { ...DEFAULT_AVATAR_FORGE_STATE.face },
  },
  {
    id: "soft-round",
    face: { headWidth: 1.1, headHeight: 0.96, headDepth: 1.02, cheekVolume: 0.72, chinLength: 0.94 },
  },
  {
    id: "oval",
    face: { headWidth: 0.98, headHeight: 1.08, headDepth: 1, cheekVolume: 0.42, chinLength: 1.05 },
  },
  {
    id: "sharp",
    face: { headWidth: 0.91, headHeight: 1.05, headDepth: 1.02, cheekVolume: 0.18, chinLength: 1.1 },
  },
  {
    id: "soft-volume",
    face: { headWidth: 1.04, headHeight: 1.02, headDepth: 0.96, cheekVolume: 0.66, chinLength: 0.98 },
  },
  {
    id: "chibi",
    face: { headWidth: 1.14, headHeight: 0.93, headDepth: 1.06, cheekVolume: 0.8, chinLength: 0.9 },
  },
] as const;

const HAIR_COLOR_PRESETS = [
  { id: "ink", baseColor: "#171515", shadowColor: "#070606", tipColor: "#5d5551" },
  { id: "espresso", baseColor: "#2b1d18", shadowColor: "#110b09", tipColor: "#8d6756" },
  { id: "honey", baseColor: "#91611f", shadowColor: "#3c260b", tipColor: "#f4d67f" },
  { id: "silver", baseColor: "#777b86", shadowColor: "#30333a", tipColor: "#f0f1f5" },
  { id: "rose", baseColor: "#713344", shadowColor: "#2b1119", tipColor: "#efa8bb" },
  { id: "violet", baseColor: "#33254f", shadowColor: "#130d20", tipColor: "#aa91dc" },
  { id: "ocean", baseColor: "#173a58", shadowColor: "#071724", tipColor: "#70b9dc" },
  { id: "mint", baseColor: "#174b48", shadowColor: "#071e1d", tipColor: "#8be0d5" },
] as const;

function deriveHairShadowColor(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return "#111111";
  const value = Number.parseInt(match[1], 16);
  const channel = (shift: number) => Math.round(((value >> shift) & 0xff) * 0.38)
    .toString(16)
    .padStart(2, "0");
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

function presetMatchesFilter(
  preset: (typeof AVATAR_FORGE_PRESETS)[number],
  filter: ForgePresetFilter,
): boolean {
  if (filter === "all") return true;
  const group = FORGE_PRESET_FILTERS.find((candidate) => candidate.id === filter);
  if (!group) return true;
  const haystack = `${preset.id} ${preset.label} ${preset.hint}`.toLocaleLowerCase("ko-KR");
  return group.keywords.some((keyword) => haystack.includes(keyword.toLocaleLowerCase("ko-KR")));
}

function sameFace(left: AvatarForgeFaceParams, right: AvatarForgeFaceParams): boolean {
  return (Object.keys(left) as Array<keyof AvatarForgeFaceParams>)
    .every((key) => Math.abs(left[key] - right[key]) < 1e-6);
}

type StudioVrmAvatarForgePanelProps = {
  state: AvatarForgeState;
  /**
   * 지금 조형 중인 대상의 신원(로드된 모델 id). 바뀌면 패널이 기억하던 편집 의도를 버린다 —
   * 상태 서명만으로는 새 모델 설치를 알아볼 수 없다(둘 다 순정이면 서명이 같다).
   */
  sculptSessionId?: string;
  disabled?: boolean;
  detectedOriginalHairCount?: number;
  proportionMetrics?: StudioVrmProportionMetrics | null;
  proportionMetricsLabel?: string;
  proportionPresetNote?: string | null;
  proportionUnavailableReason?: string | null;
  semanticFaceMorphProfile?: StudioVrmSemanticFaceMorphProfile | null;
  onChange: (state: AvatarForgeState) => void;
  onGeneratedFile?: (file: File) => void;
};

const VIEWS: ReadonlyArray<{
  id: ForgeView;
  icon: typeof Wand2;
}> = [
  { id: "presets", icon: Wand2 },
  { id: "body", icon: PersonStanding },
  { id: "hair", icon: Scissors },
  { id: "face", icon: CircleUserRound },
];

export function StudioVrmAvatarForgePanel({
  state,
  sculptSessionId,
  disabled = false,
  detectedOriginalHairCount = 0,
  proportionMetrics: runtimeProportionMetrics = null,
  proportionMetricsLabel,
  proportionPresetNote = null,
  proportionUnavailableReason = null,
  semanticFaceMorphProfile = null,
  onChange,
  onGeneratedFile,
}: StudioVrmAvatarForgePanelProps) {
  const text = useAvatarForgeText();
  const name = useAvatarForgeNames();
  const headUnits = (value: number) => Number.isFinite(value) && value > 0
    ? text("headUnits", { value: (Math.round(value * 10) / 10).toFixed(1) })
    : "—";
  const controlId = useId();
  const [view, setView] = useState<ForgeView>("presets");
  const [presetQuery, setPresetQuery] = useState("");
  const [presetFilter, setPresetFilter] = useState<ForgePresetFilter>("all");
  const [precisionMode, setPrecisionMode] = useState(false);
  // 헤어 실루엣을 **직접 골랐는지**를 기억한다. 기본값이 이미 "없음"이라 목록에서 "없음"을
  // 눌러도 상태가 그대로여서, 상태 비교만으로는 의도한 민머리를 알아볼 수 없다.
  const [hairStyleChosen, setHairStyleChosen] = useState(false);
  const baselineRef = useRef({
    sessionId: sculptSessionId,
    state: sanitizeAvatarForgeState(state),
  });
  if (baselineRef.current.sessionId !== sculptSessionId) {
    baselineRef.current = {
      sessionId: sculptSessionId,
      state: sanitizeAvatarForgeState(state),
    };
  }

  // 이 의도는 **지금 편집 중인 조형 상태**에만 붙는다. 새 VRM 을 설치하면 부모가 조형 상태를
  // 통째로 초기화하는데(useStudioVrmPoserInstall) 패널은 마운트된 채로 남으므로, 그대로 두면
  // 이전 캐릭터에서 고른 헤어 의도가 살아남아 새 캐릭터를 민머리로 생성한다. 패널이 방금
  // 내보낸 값이 아닌 상태가 들어오면 외부 교체로 보고 의도를 지운다.
  //
  // 부모가 `parseAvatarForgeState` 로 정규화해 되돌려 주므로 객체 동일성으로는 우리 편집을
  // 알아볼 수 없다. 같은 정규화를 거친 서명으로 비교한다.
  const forgeSignature = useMemo(() => JSON.stringify(serializeAvatarForgeState(state)), [state]);
  const emittedSignatureRef = useRef<string | null>(null);
  const seenSignatureRef = useRef(forgeSignature);
  const seenSessionRef = useRef(sculptSessionId);
  if (seenSessionRef.current !== sculptSessionId) {
    // 다른 모델로 갈아탔다. 서명 비교로는 못 잡는 경우가 있다 — 순정 상태에서 "헤어 없음"을
    // 고른 뒤 새 모델이 설치되면 양쪽 상태가 모두 순정이라 서명이 같다.
    seenSessionRef.current = sculptSessionId;
    seenSignatureRef.current = forgeSignature;
    emittedSignatureRef.current = null;
    if (hairStyleChosen) setHairStyleChosen(false);
  } else if (seenSignatureRef.current !== forgeSignature) {
    const mine = emittedSignatureRef.current === forgeSignature;
    seenSignatureRef.current = forgeSignature;
    emittedSignatureRef.current = null;
    if (!mine && hairStyleChosen) setHairStyleChosen(false);
  }

  /** 조형 상태를 부모로 올린다. 되돌아온 상태가 우리 것인지 알아보려고 서명을 남긴다. */
  const emit = (next: AvatarForgeState) => {
    emittedSignatureRef.current = JSON.stringify(serializeAvatarForgeState(next));
    onChange(next);
  };

  const updateFace = <K extends keyof AvatarForgeFaceParams>(key: K, value: AvatarForgeFaceParams[K]) => {
    emit({ ...state, presetId: undefined, face: { ...state.face, [key]: value } });
  };

  const updateSemanticFaceMorph = (
    id: Parameters<typeof setAvatarForgeSemanticFaceMorph>[1],
    value: number,
  ) => {
    emit(setAvatarForgeSemanticFaceMorph(state, id, value));
  };

  const updateProportion = (key: StudioVrmProportionKey, value: number) => {
    emit(sanitizeAvatarForgeState({
      ...state,
      presetId: undefined,
      bodyPresetId: undefined,
      proportions: {
        ...state.proportions,
        presetId: undefined,
        [key]: value,
      },
    }));
  };

  const updateHair = <K extends keyof AvatarForgeHairParams>(key: K, value: AvatarForgeHairParams[K]) => {
    emit({ ...state, presetId: undefined, hair: { ...state.hair, [key]: value } });
  };

  /**
   * 헤어 카드/캐릭터 레시피는 사용자가 "겹쳐 얹기"가 아니라 "교체"로 인식한다.
   * 분리 가능한 원본 헤어가 있을 때는 새 실루엣을 고르는 순간 원본을 자동으로 숨긴다.
   * 아래 비교 토글을 끄면 언제든 원본과 생성 헤어를 함께 볼 수 있다.
   */
  const withAutomaticHairReplacement = (next: AvatarForgeState): AvatarForgeState => (
    detectedOriginalHairCount > 0
      ? { ...next, hair: { ...next.hair, replaceOriginal: true } }
      : next
  );

  const updateAccent = (
    id: AvatarForgeFaceAccentId,
    patch: Partial<NonNullable<AvatarForgeState["faceAccents"]>[number]>
  ) => {
    emit({
      ...state,
      presetId: undefined,
      faceAccents: (state.faceAccents ?? []).map((accent) =>
        accent.id === id ? { ...accent, ...patch } : accent
      ),
    });
  };
  const proportionMetrics = runtimeProportionMetrics
    ?? resolveStudioVrmProportionMetrics(state.proportions);
  const visualProportionMetrics = resolveStudioVrmAvatarForgeVisualProportionMetrics(
    proportionMetrics,
    state.face,
  );
  const visualHeadUnitsDiffer = Math.abs(
    visualProportionMetrics.headUnits - proportionMetrics.headUnits,
  ) >= 0.05;
  const proportionControlsDisabled = disabled || Boolean(proportionUnavailableReason);
  const selectedProportionPreset = STUDIO_VRM_PROPORTION_PRESETS.find(
    (preset) => preset.id === state.proportions.presetId,
  );
  const visualSummary = describeStudioVrmAvatarForgeState(state, baselineRef.current.state, name);
  const changedControlCount = countStudioVrmAvatarForgeChanges(
    state,
    baselineRef.current.state,
  );
  const normalizedPresetQuery = presetQuery.trim().toLocaleLowerCase("ko-KR");
  const filteredPresets = useMemo(
    () => AVATAR_FORGE_PRESETS.filter((preset) => {
      if (!presetMatchesFilter(preset, presetFilter)) return false;
      if (!normalizedPresetQuery) return true;
      return `${preset.label} ${preset.hint} ${preset.id} ${name(`preset.${preset.id}.label`)} ${name(`preset.${preset.id}.hint`)}`
        .toLocaleLowerCase("ko-KR")
        .includes(normalizedPresetQuery);
    }),
    [name, normalizedPresetQuery, presetFilter],
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-accent/30 bg-[linear-gradient(145deg,var(--color-card),color-mix(in_oklch,var(--color-accent)_7%,var(--color-panel)))] shadow-[0_12px_36px_oklch(0_0_0/0.12)]">
      <div className="border-b border-line/70 px-3.5 pb-3 pt-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-fg">
                <Compass size={15} className="text-accent" aria-hidden />
                {text("title")}
              </h3>
              <span className="rounded-full border border-accent/30 bg-accent-soft px-1.5 py-0.5 text-xs font-extrabold tracking-wide text-accent">
                LIVE 3D
              </span>
            </div>
            <p className="mt-1 max-w-[34rem] text-xs leading-relaxed text-fg-3">
              {text("intro")}
            </p>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              // 조형 상태를 통째로 되돌리면 "머리 없음을 골랐다"는 의도도 같이 사라져야 한다.
              // 남겨 두면 초기화한 패널이 기본 프리셋 대신 대머리를 만든다.
              setHairStyleChosen(false);
              emit(createAvatarForgeState());
            }}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-3 transition-colors hover:bg-raised hover:text-fg disabled:opacity-40"
            aria-label={text("reset")}
            title={text("resetHint")}
          >
            <RotateCcw size={16} aria-hidden />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-[7.4rem_minmax(0,1fr)] gap-3 rounded-2xl border border-line/70 bg-card/75 p-3 shadow-sm">
          <div className="overflow-hidden rounded-xl border border-line/80 bg-panel/70">
            <StudioVrmAvatarForgePreview
              state={state}
              variant="hero"
              label={text("currentPreview")}
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-extrabold text-accent">
                {text("liveMix")}
              </span>
              <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-bold text-fg-3">
                {text("changes", { count: changedControlCount })}
              </span>
            </div>
            <p className="mt-2 text-xs font-extrabold text-fg">
              {visualSummary.face} · {visualSummary.hair}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
              {text("summaryGuide", { bangs: visualSummary.bangs, body: visualSummary.body })}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={precisionMode}
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-bold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => setPrecisionMode((active) => !active)}
              >
                <SlidersHorizontal size={12} aria-hidden />
                {text(precisionMode ? "quickEdit" : "preciseEdit")}
              </button>
              <button
                type="button"
                disabled={disabled || changedControlCount === 0}
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-bold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-35"
                onClick={() => emit(sanitizeAvatarForgeState(baselineRef.current.state))}
              >
                <RotateCcw size={12} aria-hidden />
                {text("startState")}
              </button>
            </div>
          </div>
        </div>

        <div role="tablist" aria-label={text("steps")} className="mt-3 grid grid-cols-4 gap-1 rounded-xl border border-line/70 bg-panel/65 p-1">
          {VIEWS.map((item) => {
            const Icon = item.icon;
            const selected = item.id === view;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                title={text(`view.${item.id}.hint`)}
                onClick={() => setView(item.id)}
                className={`flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border px-1 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${selected
                    ? "border-accent/45 bg-accent-soft text-accent shadow-sm"
                    : "border-transparent text-fg-3 hover:bg-raised hover:text-fg"}`}
              >
                <Icon size={14} className="shrink-0 max-[360px]:hidden" aria-hidden />
                <span className="min-w-0 truncate">{text(`view.${item.id}`)}</span>
                <span aria-hidden="true" className="sr-only">{text(`view.${item.id}.hint`)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3.5">
        {view === "presets" ? (
          <div role="tabpanel" aria-label={text("stylePresets")} className="space-y-3.5">
            <div>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-extrabold text-fg">{text("completeStyles")}</p>
                  <p className="mt-0.5 text-xs text-fg-3">{text("completeStylesHint")}</p>
                </div>
                <span className="shrink-0 text-xs tabular-nums text-fg-3">{text("styleCount", { count: filteredPresets.length })}</span>
              </div>
              <label className="relative mt-2 block">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
                <input
                  type="search"
                  value={presetQuery}
                  aria-label={text("styleSearch")}
                  placeholder={text("styleSearchPlaceholder")}
                  className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  onChange={(event) => setPresetQuery(event.currentTarget.value)}
                />
              </label>
              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]" role="radiogroup" aria-label={text("styleFilter")}>
                {FORGE_PRESET_FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    role="radio"
                    aria-checked={presetFilter === filter.id}
                    className={`min-h-9 shrink-0 rounded-full border px-3 text-xs font-bold transition-colors ${
                      presetFilter === filter.id
                        ? "border-accent/60 bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg"
                    }`}
                    onClick={() => setPresetFilter(filter.id)}
                  >
                    {text(`filter.${filter.id}`)}
                  </button>
                ))}
              </div>
            </div>

            {filteredPresets.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {filteredPresets.map((preset) => {
                  const selected = state.presetId === preset.id;
                  const label = name(`preset.${preset.id}.label`);
                  const hint = name(`preset.${preset.id}.hint`);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={selected}
                      aria-label={text("applyStyle", { name: label, hint })}
                      onClick={() => {
                        setHairStyleChosen(false);
                        emit(withAutomaticHairReplacement(carryAvatarForgeVrmAuthoring(createAvatarForgeState(preset.id), state)));
                      }}
                      className={`group min-h-[10.5rem] overflow-hidden rounded-2xl border text-left transition-[border-color,background-color,transform] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
                        selected
                          ? "border-accent bg-accent-soft text-accent shadow-sm"
                          : "border-line bg-card text-fg hover:-translate-y-0.5 hover:bg-raised"
                      }`}
                    >
                      <span className="block aspect-square w-full max-h-40 overflow-hidden border-b border-line/60 bg-panel/60">
                        <CharacterStylePortrait id={preset.id} label={text("mixPreview", { name: label })}>
                          <StudioVrmAvatarForgePreview state={preset.state} variant="card" showBody label={text("mixPreview", { name: label })} />
                        </CharacterStylePortrait>
                      </span>
                      <span className="block p-2.5">
                        <span className="line-clamp-2 text-xs font-extrabold">{label}</span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-fg-3">{hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-line bg-card/55 p-4 text-center text-xs text-fg-3">
                {frozenStatus5Text("studio.frozenStatus5.forge.stylesEmpty", "검색 조건과 일치하는 스타일이 없어요.")}
              </div>
            )}

            <details className="group rounded-xl border border-line bg-card/55 p-3">
              <summary className="flex min-h-9 cursor-pointer list-none items-center text-xs font-bold text-fg-2 [&::-webkit-details-marker]:hidden">
                {text("variants")}
                <span className="ml-auto text-xs text-fg-3">{text("variantsHint")}</span>
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line/60 pt-3">
                {listStudioVrmCharacterVariantSummaries().map((variant) => {
                  const previewState = applyStudioVrmCharacterVariant(state, variant.id);
                  const label = name(`variant.${variant.id}.label`);
                  const hint = name(`variant.${variant.id}.hint`);
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      disabled={disabled}
                      aria-label={text("applyVariant", { name: label, hint })}
                      title={name(`variant.${variant.id}.tags`)}
                      onClick={() => emit(withAutomaticHairReplacement(previewState))}
                      className="overflow-hidden rounded-xl border border-line bg-card text-left text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
                    >
                      <span className="block h-20 overflow-hidden border-b border-line/60 bg-panel/60 px-1">
                        <StudioVrmAvatarForgePreview state={previewState} variant="compact" label={text("preview", { name: label })} />
                      </span>
                      <span className="block p-2.5">
                        <span className="line-clamp-2 text-xs font-extrabold">{label}</span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-fg-3">{hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </details>

            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-accent/25 bg-accent-soft/30 p-2">
              {(["face", "hair", "body"] as const).map((target) => (
                <button
                  key={target}
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() => setView(target)}
                >
                  {text(`jump.${target}`)}
                  <ArrowRight size={11} aria-hidden />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {view === "body" ? (
          <div role="tabpanel" aria-label={text("bodyTab")} className="space-y-3.5">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-fg-2">{text("headPresets")}</p>
                <span className="text-xs text-fg-3">{text("headPresetsHint")}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {ORDERED_PROPORTION_PRESETS.map((preset) => {
                  const selected = state.proportions.presetId === preset.id;
                  const label = name(`proportionPreset.${preset.id}.label`);
                  const hint = name(`proportionPreset.${preset.id}.hint`);
                  const previewState = sanitizeAvatarForgeState({
                    ...state,
                    presetId: undefined,
                    bodyPresetId: undefined,
                    proportions: { ...preset.proportions, bodyShape: state.proportions.bodyShape },
                  });
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={proportionControlsDisabled}
                      aria-pressed={selected}
                      aria-label={text("applyBody", { name: label, hint })}
                      onClick={() => emit(previewState)}
                      className={`min-h-[8.5rem] overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
                        selected
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg hover:bg-raised"
                      }`}
                    >
                      <span className="block h-[5.2rem] overflow-hidden border-b border-line/60 bg-panel/60 px-1">
                        <StudioVrmAvatarForgePreview state={previewState} variant="compact" label={text("bodyPreview", { name: label })} />
                      </span>
                      <span className="block p-2">
                        <span className="line-clamp-2 text-xs font-extrabold">{label}</span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-fg-3">{hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-line bg-card/70 p-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-fg-2">{text("safeBody")}</p>
                <span className="rounded-full border border-accent/25 bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
                  {text("jointMove")}
                </span>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-fg-3">
                {text("safeBodyHint")}
              </p>
              <div className="space-y-3">
                {STUDIO_VRM_PROPORTION_KEYS.map((key) => {
                  const limit = STUDIO_VRM_PROPORTION_LIMITS[key];
                  return (
                    <StudioVrmForgeRangeControl
                      key={key}
                      label={name(`proportion.${key}.label`)}
                      hint={name(`proportion.${key}.hint`)}
                      value={state.proportions[key]}
                      minimum={limit.min}
                      maximum={limit.max}
                      step={limit.step}
                      defaultValue={DEFAULT_AVATAR_FORGE_STATE.proportions[key]}
                      unit={limit.unit ?? "%"}
                      disabled={proportionControlsDisabled}
                      onChange={(value) => updateProportion(key, value)}
                    />
                  );
                })}
              </div>
            </div>

            <p
              role="status"
              aria-live="polite"
              className="rounded-lg border border-line/70 bg-panel/55 px-3 py-2 text-xs leading-relaxed text-fg-3"
            >
              <span className="font-bold text-fg-2">
                {text("metrics", {
                  heads: headUnits(proportionMetrics.headUnits),
                  source: runtimeProportionMetrics ? proportionMetricsLabel ?? text("measured") : text("estimated"),
                  height: proportionMetrics.totalHeight.toFixed(2),
                })}
              </span>
              {visualHeadUnitsDiffer
                ? ` · ${text("visualHeads", { heads: headUnits(visualProportionMetrics.headUnits) })}`
                : ""}
              {selectedProportionPreset
                ? proportionPresetNote
                  ? ` · ${proportionPresetNote}`
                  : ` · ${text("presetActive", { name: name(`proportionPreset.${selectedProportionPreset.id}.label`) })}`
                : ` · ${text("customActive")}`}
            </p>
            {proportionUnavailableReason ? (
              <p role="alert" className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-danger">
                {disabled
                  ? frozenStatus5Text("studio.frozenStatus5.forge.rigPaused", { reason: proportionUnavailableReason }, "리그를 안전한 상태로 확인할 때까지 아바타 조형을 잠시 중단했어요. {reason}")
                  : frozenStatus5Text("studio.frozenStatus5.forge.rigUnsupported", { reason: proportionUnavailableReason }, "이 모델은 리그 안전 체형 편집을 사용할 수 없어요. {reason} 헤어·얼굴 편집은 계속 사용할 수 있어요.")}
              </p>
            ) : null}
          </div>
        ) : null}

        {view === "hair" ? (
          <div role="tabpanel" aria-label={text("hairTab")} className="space-y-3.5">
            <div>
              <p className="mb-2 text-xs font-bold text-fg-2">{text("hairSilhouette")}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {AVATAR_FORGE_HAIR_STYLE_OPTIONS.map((option) => {
                  const selected = state.hair.style === option.id;
                  const label = name(`hair.${option.id}.label`);
                  const previewState = applyAvatarForgeHairStyleRecipe(state, option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={disabled}
                      aria-label={label}
                      aria-pressed={selected}
                      title={name(`hair.${option.id}.hint`)}
                      onClick={() => {
                        setHairStyleChosen(true);
                        emit(withAutomaticHairReplacement(
                          applyAvatarForgeHairStyleRecipe(state, option.id),
                        ));
                      }}
                      className={`min-h-[7.5rem] overflow-hidden rounded-xl border text-xs font-bold transition-colors disabled:opacity-40 ${
                        selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
                      }`}
                    >
                      <span className="block h-[4.8rem] overflow-hidden border-b border-line/60 bg-panel/60 px-1">
                        <StudioVrmAvatarForgePreview state={previewState} variant="compact" showBody={false} label={text("hairPreview", { name: label })} />
                      </span>
                      <span className="block px-1.5 py-2 text-center">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-bold text-fg-2">{text("bangShape")}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {avatarForgeBangStyleOptions(state.hair.style).map((option) => {
                  const selected = !state.hair.frontPart && state.hair.bangStyle === option.id;
                  const nameId = avatarForgeBangNameId(state.hair.style, option.id);
                  const label = name(`${nameId}.label`);
                  const previewState = sanitizeAvatarForgeState({
                    ...state,
                    presetId: undefined,
                    hair: { ...state.hair, bangStyle: option.id, frontPart: undefined },
                  });
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={disabled || state.hair.style === "none"}
                      aria-label={label}
                      aria-pressed={selected}
                      title={name(`${nameId}.hint`)}
                      onClick={() => emit(previewState)}
                      className={`min-h-[6.8rem] overflow-hidden rounded-xl border text-xs font-bold transition-colors disabled:opacity-40 ${
                        selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
                      }`}
                    >
                      <span className="block h-[4.1rem] overflow-hidden border-b border-line/60 bg-panel/60 px-1">
                        <StudioVrmAvatarForgePreview state={previewState} variant="compact" showBody={false} label={text("bangPreview", { name: label })} />
                      </span>
                      <span className="block px-1.5 py-1.5 text-center">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-fg-2">{text("hairColors")}</p>
                <button
                  type="button"
                  disabled={disabled || state.hair.style === "none"}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-3 hover:bg-raised hover:text-fg disabled:opacity-35"
                  onClick={() => emit({
                    ...state,
                    presetId: undefined,
                    hair: {
                      ...state.hair,
                      baseColor: state.hair.tipColor,
                      tipColor: state.hair.baseColor,
                    },
                  })}
                >
                  <ArrowRightLeft size={11} aria-hidden />
                  {text("swapColors")}
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {HAIR_COLOR_PRESETS.map((palette) => {
                  const selected = state.hair.baseColor === palette.baseColor
                    && (state.hair.shadowColor ?? deriveHairShadowColor(state.hair.baseColor)) === palette.shadowColor
                    && state.hair.tipColor === palette.tipColor;
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      disabled={disabled || state.hair.style === "none"}
                      aria-label={text("applyHairColor", { name: text(`hairColor.${palette.id}`) })}
                      aria-pressed={selected}
                      title={text(`hairColor.${palette.id}`)}
                      className={`min-h-12 rounded-xl border p-1 transition-colors disabled:opacity-35 ${
                        selected ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised"
                      }`}
                      onClick={() => emit({
                        ...state,
                        presetId: undefined,
                        hair: {
                          ...state.hair,
                          baseColor: palette.baseColor,
                          shadowColor: palette.shadowColor,
                          tipColor: palette.tipColor,
                        },
                      })}
                    >
                      <span
                        aria-hidden
                        className="block h-7 rounded-lg border border-on-scrim/15"
                        style={{ background: `linear-gradient(135deg, ${palette.baseColor}, ${palette.tipColor})` }}
                      />
                      <span className="sr-only">{text(`hairColor.${palette.id}`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(["baseColor", "shadowColor", "tipColor"] as const).map((key) => {
                const label = text(key);
                const value = key === "shadowColor"
                  ? state.hair.shadowColor ?? deriveHairShadowColor(state.hair.baseColor)
                  : state.hair[key];
                return (
                  <label key={key} className="flex min-h-12 min-w-0 flex-col justify-center gap-1 rounded-xl border border-line bg-card px-2 text-xs font-bold text-fg-2">
                    <span className="flex items-center gap-1 truncate">
                      <Palette size={11} className="shrink-0 text-fg-3" aria-hidden />
                      {label}
                    </span>
                    <input
                      type="color"
                      value={value}
                      disabled={disabled || state.hair.style === "none"}
                      onChange={(event) => updateHair(key, event.target.value)}
                      className="h-8 w-full cursor-pointer rounded-lg border border-line bg-transparent p-0 disabled:opacity-35 pointer-coarse:h-11"
                      aria-label={text("hairColorInput", { name: label })}
                    />
                  </label>
                );
              })}
            </div>

            <div className="space-y-3 rounded-xl border border-line bg-card/70 p-3">
              {(["volume", "length"] as const).map((key) => {
                const limit = AVATAR_FORGE_HAIR_LIMITS[key];
                return (
                  <StudioVrmForgeRangeControl
                    key={key}
                    label={name(`hairLimit.${key}.label`)}
                    value={state.hair[key]}
                    minimum={limit.min}
                    maximum={limit.max}
                    step={limit.step}
                    defaultValue={DEFAULT_AVATAR_FORGE_STATE.hair[key]}
                    unit={limit.unit ?? "%"}
                    disabled={disabled || state.hair.style === "none"}
                    onChange={(value) => updateHair(key, value)}
                  />
                );
              })}
            </div>

            {precisionMode ? (
              <div className="space-y-3 rounded-xl border border-accent/25 bg-accent-soft/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-fg-2">{text("hairDetails")}</p>
                    <p className="mt-0.5 text-xs text-fg-3">{text("hairDetailsHint")}</p>
                  </div>
                  <span className="shrink-0 rounded-full border border-accent/30 bg-card px-2 py-0.5 text-xs font-bold text-accent">
                    {text("hairDetailCount", { count: HAIR_DETAIL_KEYS.length })}
                  </span>
                </div>
                {HAIR_DETAIL_KEYS.map((key) => {
                  const limit = AVATAR_FORGE_HAIR_LIMITS[key];
                  return (
                    <StudioVrmForgeRangeControl
                      key={key}
                      label={name(`hairLimit.${key}.label`)}
                      value={state.hair[key]}
                      minimum={limit.min}
                      maximum={limit.max}
                      step={limit.step}
                      defaultValue={DEFAULT_AVATAR_FORGE_STATE.hair[key]}
                      unit={limit.unit ?? "%"}
                      disabled={disabled || state.hair.style === "none"}
                      onChange={(value) => updateHair(key, value)}
                    />
                  );
                })}
              </div>
            ) : (
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-between rounded-xl border border-dashed border-line bg-card/55 px-3 text-left text-xs font-bold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => setPrecisionMode(true)}
              >
                <span>
                  {text("openHairDetails")}
                  <span className="mt-0.5 block text-xs font-normal text-fg-3">{text("openHairDetailsHint", { count: HAIR_DETAIL_KEYS.length })}</span>
                </span>
                <SlidersHorizontal size={15} className="text-accent" aria-hidden />
              </button>
            )}

            <div className="flex min-h-12 items-center gap-2.5 rounded-xl border border-line bg-panel/55 px-3">
              <input
                id={`${controlId}-replace-original`}
                type="checkbox"
                checked={state.hair.replaceOriginal}
                disabled={disabled || detectedOriginalHairCount === 0}
                onChange={(event) => updateHair("replaceOriginal", event.target.checked)}
                className="size-4 accent-accent pointer-coarse:size-5"
              />
              <label htmlFor={`${controlId}-replace-original`} className="min-w-0 flex-1 cursor-pointer">
                <span className="block text-xs font-bold text-fg-2">{text("replaceHair")}</span>
                <span className="block text-xs text-fg-3">
                  {detectedOriginalHairCount > 0
                    ? text("replaceHairHint", { count: detectedOriginalHairCount })
                    : text("replaceHairUnavailable")}
                </span>
              </label>
            </div>
          </div>
        ) : null}

        {view === "face" ? (
          <div role="tabpanel" aria-label={text("faceTab")} className="space-y-3.5">
            <div>
              <div className="mb-2 flex items-end justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-fg-2">{text("facePresets")}</p>
                  <p className="mt-0.5 text-xs text-fg-3">{text("facePresetsHint")}</p>
                </div>
                <span className="shrink-0 text-xs text-fg-3">{text("faceKindCount", { count: FACE_SHAPE_PRESETS.length })}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {FACE_SHAPE_PRESETS.map((preset) => {
                  const selected = sameFace(state.face, preset.face);
                  const label = text(`face.${preset.id}`);
                  const hint = text(`face.${preset.id}.hint`);
                  const previewState = sanitizeAvatarForgeState({
                    ...state,
                    presetId: undefined,
                    face: preset.face,
                  });
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={disabled}
                      aria-label={text("applyFace", { name: label, hint })}
                      aria-pressed={selected}
                      title={hint}
                      className={`min-h-[7.4rem] overflow-hidden rounded-xl border text-xs font-bold transition-colors disabled:opacity-40 ${
                        selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
                      }`}
                      onClick={() => emit({
                        ...state,
                        presetId: undefined,
                        face: { ...preset.face },
                      })}
                    >
                      <span className="block h-[4.7rem] overflow-hidden border-b border-line/60 bg-panel/60 px-1">
                        <StudioVrmAvatarForgePreview state={previewState} variant="compact" showBody={false} label={text("facePreview", { name: label })} />
                      </span>
                      <span className="block px-1 py-1.5 text-center">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-card/70 p-3">
              <p className="mb-1 text-xs font-bold text-fg-2">{text("safeFace")}</p>
              <p className="mb-3 text-xs leading-relaxed text-fg-3">
                {text("safeFaceHint")}
              </p>
              <div className="space-y-3">
                {(Object.keys(AVATAR_FORGE_FACE_LIMITS) as Array<keyof AvatarForgeFaceParams>).map((key) => {
                  const limit = AVATAR_FORGE_FACE_LIMITS[key];
                  return (
                    <StudioVrmForgeRangeControl
                      key={key}
                      label={name(`faceLimit.${key}.label`)}
                      value={state.face[key]}
                      minimum={limit.min}
                      maximum={limit.max}
                      step={limit.step}
                      defaultValue={DEFAULT_AVATAR_FORGE_STATE.face[key]}
                      unit={limit.unit ?? "%"}
                      disabled={disabled}
                      onChange={(value) => updateFace(key, value)}
                    />
                  );
                })}
              </div>
            </div>

            <div
              className="rounded-xl border border-accent/25 bg-accent-soft/20 p-3"
              data-studio-vrm-semantic-face-morphs={semanticFaceMorphProfile?.status ?? "unavailable"}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-fg-2">{text("faceMorphs")}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                    {text("faceMorphsHint")}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-accent/30 bg-card px-2 py-0.5 text-xs font-bold text-accent">
                  {text("faceKindCount", { count: semanticFaceMorphProfile?.controls.length ?? 0 })}
                </span>
              </div>
              {semanticFaceMorphProfile?.status === "ready" ? (
                <div className="mt-3 space-y-3">
                  {semanticFaceMorphProfile.controls.map((control) => (
                    <StudioVrmForgeRangeControl
                      key={control.id}
                      label={name(`faceMorph.${control.id}.label`)}
                      hint={`${control.provider === "native-morph" ? text("nativeMorph") : text("adaptiveMesh", { count: control.adaptiveMeshCount })} · ${name(`faceMorph.${control.id}.hint`)}`}
                      value={state.semanticFaceMorphs?.[control.id] ?? 0}
                      minimum={control.minimum}
                      maximum={control.maximum}
                      step={0.01}
                      defaultValue={0}
                      unit="%"
                      disabled={disabled}
                      onChange={(value) => updateSemanticFaceMorph(control.id, value)}
                    />
                  ))}
                  <details className="rounded-lg border border-line/70 bg-card/60 p-2.5">
                    <summary className="min-h-8 cursor-pointer text-xs font-bold text-fg-2">
                      {text("morphSources")}
                    </summary>
                    <div className="mt-2 space-y-1 border-t border-line/60 pt-2">
                      {semanticFaceMorphProfile.controls.map((control) => (
                        <p key={control.id} className="break-all text-xs leading-relaxed text-fg-3">
                          <b className="text-fg-2">{name(`faceMorph.${control.id}.label`)}</b> · {control.provider === "native-morph"
                            ? `${text("nativeMorph")} · ${control.targetNames.join(" · ")}`
                            : text("adaptiveFaceMesh", { count: control.adaptiveMeshCount })}
                        </p>
                      ))}
                    </div>
                  </details>
                </div>
              ) : (
                <p className="mt-3 rounded-lg border border-line bg-card/60 px-3 py-2 text-xs leading-relaxed text-fg-3">
                  {semanticFaceMorphProfile
                    ? text("faceMorphsUnavailable")
                    : frozenStatus5Text("studio.frozenStatus5.forge.faceProfileFallback", "모델을 불러오면 native morph와 적응형 얼굴 메시를 함께 검사해요.")}
                </p>
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-bold text-fg-2">{text("faceDetails")}</p>
              <div className="space-y-2">
                {AVATAR_FORGE_FACE_ACCENT_OPTIONS.map((option) => {
                  const accent = state.faceAccents?.find((entry) => entry.id === option.id);
                  if (!accent) return null;
                  const label = name(`accent.${option.id}.label`);
                  return (
                    <div key={option.id} className="rounded-xl border border-line bg-card p-2.5">
                      <div className="flex min-h-9 items-center gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            id={`${controlId}-${option.id}`}
                            type="checkbox"
                            checked={accent.enabled}
                            disabled={disabled}
                            onChange={(event) => updateAccent(option.id, { enabled: event.target.checked })}
                            className="size-4 accent-accent pointer-coarse:size-5"
                          />
                          <label htmlFor={`${controlId}-${option.id}`} className="min-w-0 cursor-pointer">
                            <span className="block text-xs font-bold text-fg-2">{label}</span>
                            <span className="line-clamp-2 text-xs text-fg-3">{name(`accent.${option.id}.hint`)}</span>
                          </label>
                        </div>
                        <input
                          type="color"
                          value={accent.color}
                          disabled={disabled || !accent.enabled}
                          onChange={(event) => updateAccent(option.id, { color: event.target.value })}
                          className="size-8 cursor-pointer rounded-lg border border-line bg-transparent p-0 pointer-coarse:size-11"
                          aria-label={text("accentColor", { name: label })}
                        />
                      </div>
                      {accent.enabled ? (
                        <label className="mt-2 flex items-center gap-2 text-xs text-fg-3">
                          {text("intensity")}
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.01}
                            value={accent.intensity}
                            disabled={disabled}
                            onChange={(event) => updateAccent(option.id, { intensity: Number(event.target.value) })}
                            className="h-2 flex-1 accent-accent"
                          />
                          <output className="w-9 text-right tabular-nums">{Math.round(accent.intensity * 100)}%</output>
                        </label>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <StudioVrmAvatarForgeGenerateSection
        state={state}
        sessionKey={sculptSessionId}
        allowDefaultPreset={!hairStyleChosen}
        disabled={disabled}
        onChange={emit}
        onGeneratedFile={onGeneratedFile}
      />
    </section>
  );
}
