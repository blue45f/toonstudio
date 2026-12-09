import {
  ChevronRight,
  Film,
  Palette,
  Scissors,
  Shirt,
  Sliders,
  Smile,
  User,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioBg3dProSuiteRuntime } from "./studio-bg3d-pro-suite-runtime-context";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";
import { StudioBg3dCharacterShotPanel } from "./StudioBg3dCharacterShotPanel";

import {
  SHAPER_ARCHETYPE_CATALOG,
  SHAPER_GENRE_FILTERS,
  SHAPER_HAIR_SILHOUETTES,
  SHAPER_OUTFIT_SETS,
  buildShaperCharacterMannequinPrimitives,
  createDefaultShaperCustomizerState,
  findShaperArchetypeSpec,
  type CharacterArchetype,
  type ShaperGenreFilterId,
  type ShaperHairSilhouetteId,
  type ShaperOutfitSetId,
  type ShaperWebtoonCustomizerState,
} from "../scene-3d/studio-3d-shaper-toon-maker";

import {
  clearPendingCharacterShaperHandoff,
  readPendingCharacterShaperHandoff,
  type Bg3dCharacterHandoffSnapshot,
} from "./studio-bg3d-character-handoff";
import { Studio3dCharacterStudioInspectorPanel } from "./Studio3dCharacterStudioInspectorPanel";
import { StudioBg3dKitbashCharacterModelerPanel } from "./StudioBg3dKitbashCharacterModelerPanel";

export interface StudioBg3dShaperCharacterStudioPanelProps {
  readonly onApplySceneCamera?: (camera: StudioBg3dCameraSettings, labelKo: string) => boolean;
  readonly baseCamera?: StudioBg3dCameraSettings;
  readonly onStatusChange?: (summaryKo: string) => void;
  readonly onInsertScenePrimitives?: StudioBg3dInsertScenePrimitives;
  readonly disabled?: boolean;
}

export function StudioBg3dShaperCharacterStudioPanel({
  onApplySceneCamera,
  baseCamera,
  onStatusChange,
  onInsertScenePrimitives,
  disabled = false,
}: StudioBg3dShaperCharacterStudioPanelProps) {
  const bt = useBilingual("studio-character-workbench");
  const runtime = useStudioBg3dProSuiteRuntime();
  const placementDisabled = disabled || !onInsertScenePrimitives || Boolean(runtime?.disabled);
  const [placementStatus, setPlacementStatus] = useState("");
  const [activeTab, setActiveTab] = useState<"shaper" | "tooning" | "storyboard">("shaper");

  // Shaper Genre Filter & Full Webtoon Customizer State (consumes /studio/character handoff if present)
  const [incomingHandoff, setIncomingHandoff] = useState<Bg3dCharacterHandoffSnapshot | null>(() =>
    readPendingCharacterShaperHandoff(),
  );
  const [genreFilter, setGenreFilter] = useState<ShaperGenreFilterId>("all");
  const [customizer, setCustomizer] = useState<ShaperWebtoonCustomizerState>(() => {
    const initial = readPendingCharacterShaperHandoff();
    const base = createDefaultShaperCustomizerState(initial?.archetype ?? "shonen-hero-8head");
    return initial ? { ...base, headRatio: initial.headRatio } : base;
  });
  const filteredArchetypes = useMemo(
    () =>
      genreFilter === "all"
        ? SHAPER_ARCHETYPE_CATALOG
        : SHAPER_ARCHETYPE_CATALOG.filter((item) => item.genre === genreFilter),
    [genreFilter],
  );

  const liveSceneBuild = useMemo(
    () => buildShaperCharacterMannequinPrimitives(customizer),
    [customizer],
  );

  const handleSelectArchetype = (id: CharacterArchetype) => {
    const spec = findShaperArchetypeSpec(id);
    setCustomizer((prev) => ({
      ...prev,
      archetype: id,
      headRatio: spec.defaultHeadRatio,
      shoulderBalance: spec.defaultShoulderBalance,
      jawVLine: spec.defaultJawVLine,
      eyeSizeTilt: spec.defaultEyeSizeTilt,
      hairSilhouetteId: spec.defaultHairSilhouetteId,
      outfitSetId: spec.defaultOutfitSetId,
    }));
  };

  const handlePlaceCharacterInScene = () => {
    if (placementDisabled || !onInsertScenePrimitives) return;
    try {
      if (!onInsertScenePrimitives(liveSceneBuild.primitives, liveSceneBuild.labelKo)) {
        const message = bt("장면을 변경하지 못했습니다. 캐릭터 설정은 유지됩니다.", "The scene was not changed. Character settings are preserved.");
        setPlacementStatus(message);
        onStatusChange?.(message);
        return;
      }
      const message = bt(`장면에 캐릭터를 배치했습니다 · ${liveSceneBuild.labelKo}`, `Character added to the scene · ${liveSceneBuild.labelKo}`);
      setPlacementStatus(message);
      onStatusChange?.(message);
      if (incomingHandoff) {
        clearPendingCharacterShaperHandoff();
        setIncomingHandoff(null);
      }
    } catch {
      const message = bt("캐릭터 배치에 실패했습니다. 설정은 유지됩니다.", "Could not place the character. Settings are preserved.");
      setPlacementStatus(message);
      onStatusChange?.(message);
    }
  };

  const setSceneLineArt = (enabled: boolean) => {
    if (disabled || runtime?.disabled || !runtime?.onSetLineArtPreview) return;
    try { runtime.onSetLineArtPreview(enabled); }
    catch { setPlacementStatus(bt("선화 미리보기를 변경하지 못했습니다.", "Could not change the line-art preview.")); }
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs text-fg">
      {/* Luminous Atelier Shaper Header */}
      <div className="flex items-center gap-2.5 rounded-xl border border-line bg-card p-2.5">
        <img
          src="/brand/luminous-atelier-20261114/icon-studio-3d-pose.webp"
          alt=""
          aria-hidden="true"
          className="h-10 w-10 shrink-0 rounded-lg border border-line object-cover"
          loading="lazy"
          decoding="async"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold tracking-tight text-fg [word-break:keep-all]">
              장면 캐릭터 편집
            </span>
            <span className="rounded-md bg-accent/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-accent">
              11 아키타입
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-snug text-fg-3 [word-break:keep-all]">
            배경 위 배치·등신대·표정·조명 맞춤 · 얼굴·의상 세부 조형은 <a href="/studio/character" className="underline underline-offset-2 text-accent">캐릭터 셰이퍼</a>
          </p>
        </div>
      </div>

      {incomingHandoff ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent-soft/45 px-2.5 py-2"
          data-testid="bg3d-shaper-handoff-banner"
        >
          <p className="min-w-0 text-xs font-semibold text-fg [word-break:keep-all]">
            셰이퍼 캐릭터 도착: {incomingHandoff.labelKo} ({incomingHandoff.metricHeightMeters.toFixed(2)}m)
          </p>
          <button
            type="button"
            disabled={placementDisabled}
            onClick={handlePlaceCharacterInScene}
            className="min-h-11 rounded-lg bg-accent px-2.5 py-1 text-xs font-bold text-on-accent"
          >
            지금 3D 배경에 세우기
          </button>
        </div>
      ) : null}

      {/* 3 Master Modes */}
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-card p-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setActiveTab("shaper")}
          className={`flex min-h-11 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
            activeTab === "shaper"
              ? "border border-line bg-raised text-fg shadow-sm"
              : "text-fg-3 hover:text-fg"
          }`}
        >
          <User className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>장면 캐릭터</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => setActiveTab("tooning")}
          className={`flex min-h-11 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
            activeTab === "tooning"
              ? "border border-line bg-raised text-fg shadow-sm"
              : "text-fg-3 hover:text-fg"
          }`}
        >
          <Smile className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("표정·모션·잉킹", "Expression, motion & inking")}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => setActiveTab("storyboard")}
          className={`flex min-h-11 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
            activeTab === "storyboard"
              ? "border border-line bg-raised text-fg shadow-sm"
              : "text-fg-3 hover:text-fg"
          }`}
        >
          <Film className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>세로 연출 &amp; PSD</span>
        </button>
      </div>

      {/* Tab 1: Shaper Character & Styling Maker */}
      {activeTab === "shaper" && (
        <div className="flex flex-col gap-3">
          {/* Genre Filter Chips */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-fg-2 [word-break:keep-all]">
              웹툰 장르 필터
            </span>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="웹툰 장르 필터">
              {SHAPER_GENRE_FILTERS.map((genre) => (
                <button
                  key={genre.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={genreFilter === genre.id}
                  data-testid={`shaper-genre-chip-${genre.id}`}
                  onClick={() => setGenreFilter(genre.id)}
                  className={`min-h-11 rounded-lg border px-2 py-1.5 text-center text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
                    genreFilter === genre.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                  }`}
                >
                  {genre.labelKo}
                </button>
              ))}
            </div>
          </div>

          {/* Archetype Grid */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold tabular-nums text-fg-2 [word-break:keep-all]">
              웹툰 체형 프로포션 (아키타입 · {filteredArchetypes.length}종)
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {filteredArchetypes.map((archetype) => (
                <button
                  key={archetype.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={customizer.archetype === archetype.id}
                  data-testid={`shaper-archetype-${archetype.id}`}
                  onClick={() => handleSelectArchetype(archetype.id)}
                  className={`flex min-h-11 items-center rounded-lg border p-2 text-left text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
                    customizer.archetype === archetype.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
                  }`}
                >
                  {archetype.labelKo}
                </button>
              ))}
            </div>
          </div>

          {/* Continuous Webtoon Customizer Sliders */}
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-card/70 p-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
              <Sliders className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>연속 체형, 안면, 투톤 정밀 슬라이더</span>
            </div>

            <label className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex justify-between">
                <span>등신비 (4.0~9.0등신)</span>
                <strong className="tabular-nums text-fg">{customizer.headRatio.toFixed(1)}등신</strong>
              </div>
              <input
                type="range"
                aria-label="등신비 슬라이더"
                data-testid="shaper-slider-head-ratio"
                min={4.0}
                max={9.0}
                step={0.1}
                disabled={disabled}
                value={customizer.headRatio}
                onChange={(e) =>
                  setCustomizer((prev) => ({ ...prev, headRatio: Number(e.target.value) }))
                }
                className="w-full accent-accent"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex justify-between">
                <span>어깨·체형 밸런스</span>
                <strong className="tabular-nums text-fg">{customizer.shoulderBalance.toFixed(2)}</strong>
              </div>
              <input
                type="range"
                aria-label="어깨·체형 밸런스 슬라이더"
                data-testid="shaper-slider-shoulder-balance"
                min={-1}
                max={1}
                step={0.05}
                disabled={disabled}
                value={customizer.shoulderBalance}
                onChange={(e) =>
                  setCustomizer((prev) => ({ ...prev, shoulderBalance: Number(e.target.value) }))
                }
                className="w-full accent-accent"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex justify-between">
                <span>V라인 턱선</span>
                <strong className="tabular-nums text-fg">{customizer.jawVLine.toFixed(2)}</strong>
              </div>
              <input
                type="range"
                aria-label="V라인 턱선 슬라이더"
                data-testid="shaper-slider-jaw-vline"
                min={-1}
                max={1}
                step={0.05}
                disabled={disabled}
                value={customizer.jawVLine}
                onChange={(e) =>
                  setCustomizer((prev) => ({ ...prev, jawVLine: Number(e.target.value) }))
                }
                className="w-full accent-accent"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex justify-between">
                <span>눈 크기·눈매 각도</span>
                <strong className="tabular-nums text-fg">{customizer.eyeSizeTilt.toFixed(2)}</strong>
              </div>
              <input
                type="range"
                aria-label="눈 크기·눈매 각도 슬라이더"
                data-testid="shaper-slider-eye-tilt"
                min={-1}
                max={1}
                step={0.05}
                disabled={disabled}
                value={customizer.eyeSizeTilt}
                onChange={(e) =>
                  setCustomizer((prev) => ({ ...prev, eyeSizeTilt: Number(e.target.value) }))
                }
                className="w-full accent-accent"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex justify-between">
                <span>헤어 볼륨·투톤 그라데이션</span>
                <strong className="tabular-nums text-fg">{Math.round(customizer.hairVolumeOmbre * 100)}%</strong>
              </div>
              <input
                type="range"
                aria-label="헤어 볼륨·투톤 그라데이션 슬라이더"
                data-testid="shaper-slider-hair-ombre"
                min={0}
                max={1}
                step={0.05}
                disabled={disabled}
                value={customizer.hairVolumeOmbre}
                onChange={(e) =>
                  setCustomizer((prev) => ({ ...prev, hairVolumeOmbre: Number(e.target.value) }))
                }
                className="w-full accent-accent"
              />
            </label>
          </div>

          {/* Hair Silhouette Selector */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <Scissors className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>헤어 실루엣 선택 (6종)</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="헤어 실루엣 선택">
              {SHAPER_HAIR_SILHOUETTES.map((hair) => (
                <button
                  key={hair.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={customizer.hairSilhouetteId === hair.id}
                  data-testid={`shaper-hair-${hair.id as ShaperHairSilhouetteId}`}
                  onClick={() =>
                    setCustomizer((prev) => ({ ...prev, hairSilhouetteId: hair.id }))
                  }
                  className={`flex min-h-11 items-center rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
                    customizer.hairSilhouetteId === hair.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
                  }`}
                >
                  {hair.labelKo}
                </button>
              ))}
            </div>
          </div>

          {/* Webtoon Outfit Sets */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <Shirt className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>웹툰 의상 코디 세트 (6종)</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="웹툰 의상 코디 세트">
              {SHAPER_OUTFIT_SETS.map((outfit) => (
                <button
                  key={outfit.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={customizer.outfitSetId === outfit.id}
                  data-testid={`shaper-outfit-${outfit.id as ShaperOutfitSetId}`}
                  onClick={() => setCustomizer((prev) => ({ ...prev, outfitSetId: outfit.id }))}
                  className={`flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all] ${
                    customizer.outfitSetId === outfit.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 rounded-full border border-line"
                    style={{ backgroundColor: outfit.primaryHex }}
                  />
                  <span>{outfit.labelKo}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-line bg-card/70 p-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-fg-2">
              <Palette className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              {bt("장면 선화 미리보기", "Scene line-art preview")}
            </div>
            <p className="text-fg-3">{bt("현재 장면의 렌더 설정을 변경합니다. 조명과 패스별 출력은 장면 연출·출력 도구에서 조정하세요.", "Change the scene render setting. Adjust lighting and rendered passes with the scene and export tools.")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={disabled || runtime?.disabled || !runtime?.onSetLineArtPreview} onClick={() => setSceneLineArt(true)} className="min-h-11 rounded-lg border border-line px-3 py-2 disabled:opacity-50">{bt("선화 켜기", "Enable line art")}</button>
              <button type="button" disabled={disabled || runtime?.disabled || !runtime?.onSetLineArtPreview} onClick={() => setSceneLineArt(false)} className="min-h-11 rounded-lg border border-line px-3 py-2 disabled:opacity-50">{bt("선화 끄기", "Disable line art")}</button>
            </div>
          </div>

          {/* Live Summary & 3D Scene Placement Action */}
          <div className="flex flex-col gap-2 rounded-xl border border-accent/35 bg-accent/10 p-2.5">
            <p
              className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
              data-testid="shaper-live-character-summary"
            >
              {bt(`배치 준비: ${liveSceneBuild.labelKo} · ${liveSceneBuild.primitives.length}개 도형`, `Ready to place: ${liveSceneBuild.labelKo} · ${liveSceneBuild.primitives.length} objects`)}
            </p>
            <button
              type="button"
              disabled={placementDisabled}
              data-testid="shaper-place-scene-btn"
              onClick={handlePlaceCharacterInScene}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-bg shadow-sm transition-[background-color,border-color,color,transform] duration-150 hover:opacity-90 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]"
            >
              <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>현재 캐릭터 설정 요약 &amp; 3D 씬 배치</span>
            </button>
          </div>

          <p className="rounded-xl border border-line bg-card/60 p-2.5 text-fg-3">
            {bt("3D 표면 직접 잉킹 (3D Inking)은 캐릭터 편집기의 모델을 열어 사용하세요.", "Open a model in the character editor to use surface inking.")}
            <a href="/studio/character" className="ml-2 inline-flex min-h-11 items-center text-accent underline">{bt("캐릭터 편집기 열기", "Open character editor")}</a>
          </p>
        </div>
      )}

      {activeTab === "tooning" && (
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3">
          <p className="text-fg-2">{bt("리그의 표정·포즈·모션과 표면 잉킹은 캐릭터 편집기에서 실제 모델에 적용합니다. 배치용 마네킹의 눈·눈썹·입과 시선은 아래 정밀 인스펙터에서 조절할 수 있습니다.", "Apply rig expressions, poses, motion and surface inking to a model in the character editor. Use the inspector below to adjust a composition mannequin’s eyes, brows, mouth and gaze.")}</p>
          <a href="/studio/character" className="flex min-h-11 items-center justify-center rounded-lg border border-accent px-3 py-2 font-semibold text-accent">{bt("캐릭터 편집기 열기", "Open character editor")}</a>
        </div>
      )}

      {activeTab === "storyboard" && <StudioBg3dCharacterShotPanel disabled={disabled} />}
      {placementStatus && <p role="status" className="rounded-lg bg-raised p-2 text-fg-2">{placementStatus}</p>}

      {/* 파라메트릭 3D 캐릭터 아나토미·복식·포즈 블록아웃 & 배경 킷배시 모델러 */}
      <details
        className="group rounded-xl border border-line bg-card/60"
        data-testid="shaper-kitbash-disclosure"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg transition-[background-color,color] duration-150 hover:bg-raised/60 motion-reduce:transition-none">
          <span className="flex items-center gap-1.5 [word-break:keep-all]">
            <ChevronRight
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
            />
            <span>아나토미·복식 블록아웃 &amp; 배경 킷배시</span>
          </span>
          <span className="shrink-0 rounded-md bg-raised px-1.5 py-0.5 text-xs font-medium text-fg-3">
            고급 조형
          </span>
        </summary>
        <div className="border-t border-line/70 p-2">
          <StudioBg3dKitbashCharacterModelerPanel
            defaultMode="character"
            disabled={disabled}
            onStatusChange={onStatusChange}
            onInsertScenePrimitives={onInsertScenePrimitives}
          />
        </div>
      </details>

      {/* Tooning 3D Studio (TD) Complete 5-Tab Inspector, 23 Camera Presets & 3D Asset Store */}
      <details
        className="group rounded-xl border border-line bg-card/60"
        data-testid="shaper-character-inspector-disclosure"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg transition-[background-color,color] duration-150 hover:bg-raised/60 motion-reduce:transition-none">
          <span className="flex items-center gap-1.5 [word-break:keep-all]">
            <ChevronRight
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
            />
            <span>3D 캐릭터 정밀 인스펙터 &amp; 카메라</span>
          </span>
          <span className="shrink-0 rounded-md bg-raised px-1.5 py-0.5 text-xs font-medium tabular-nums text-fg-3">
            {bt("체형 21항목 · 구도 23종", "21 body controls · 23 camera presets")}
          </span>
        </summary>
        <div className="border-t border-line/70 p-2">
          <Studio3dCharacterStudioInspectorPanel
            disabled={disabled || Boolean(runtime?.disabled)}
            baseCamera={baseCamera ?? runtime?.baseCamera}
            bookmarkScope={runtime?.characterBookmarkScope}
            onApplySceneCamera={onApplySceneCamera}
            onInsertScenePrimitives={onInsertScenePrimitives}
            onStatusChange={onStatusChange}
          />
        </div>
      </details>
    </div>
  );
}
