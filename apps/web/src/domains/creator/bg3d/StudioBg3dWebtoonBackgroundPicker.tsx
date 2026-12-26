// "3D 배경" 템플릿 탭의 원클릭 웹툰 배경 선택기 — 교실·복도·거리를 사람 키 기준 실제 크기로 한 번에 만든다.
//
// 기존 씬 템플릿은 장난감 비례라 사람을 세운 구도에 맞지 않았다. 여기 항목은 룸 빌더·거리 생성기로 짠 사람 크기 스펙이다
// (studio-bg3d-webtoon-background-templates.ts). 장면 변경은 부모가 가진 "도형 묶음 추가" 경로(addGeneratedParts)에
// 맡긴다: 이 컴포넌트는 (기존 도형 수, 카메라 뷰) → 도형 묶음을 돌려주는 함수만 만들어 넘긴다. 그래서 노드 한도 검사·한 번의
// 되돌리기 단계·첫 도형 선택은 방 만들기·복합 오브젝트와 같은 곳에서 처리된다.
//
// 자동 단면(카메라 쪽 벽 숨김)은 이 선택기에서 기본으로 켜져 있다. 켜진 채로 벽을 숨기면 그 사실을 안내하고, 숨긴 조각을
// 한 번에 되살리는 버튼을 함께 보여 준다(visible:false 도형은 뷰포트 클릭도 받지 않으므로 되살릴 길이 눈에 보여야 한다).
//
// 이 파일은 지연 청크(studio-bg3d-editor-runtime-bindings.ts 의 createLazyComponent)로만 불러온다.

import { Building2, DoorOpen, GraduationCap, Compass } from "lucide-react";
import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioBg3dBuildNotice } from "./StudioBg3dBuildNotice";
import {
  describeStudioBg3dBuildNotice,
  STUDIO_BG3D_AUTO_CUTAWAY_LABEL,
  STUDIO_BG3D_BUILD_FAILED_NOTICE,
  STUDIO_BG3D_PICKER_CUTAWAY_HELP,
  STUDIO_BG3D_PICKER_INTRO,
  summarizeStudioBg3dHiddenWalls,
  type StudioBg3dHiddenWallSummary,
} from "./studio-bg3d-build-notice";
import { TemplateToggleRow } from "./StudioBg3dTemplateControls";
import {
  buildStudioBg3dWebtoonBackground,
  getStudioBg3dWebtoonBackground,
  STUDIO_BG3D_WEBTOON_BACKGROUNDS,
  type StudioBg3dWebtoonBackgroundBuild,
  type StudioBg3dWebtoonBackgroundEntry,
  type StudioBg3dWebtoonBackgroundId,
} from "./studio-bg3d-webtoon-background-templates";
import {
  STUDIO_BG3D_MOOD_IDS,
  STUDIO_BG3D_MOOD_PALETTES,
  STUDIO_BG3D_WEBTOON_UNIVERSES,
  blendStudioBg3dWorldShaperSliders,
  buildStudioBg3dWebtoonWorldSpec,
  getStudioBg3dWebtoonUniverse,
  instantiateStudioBg3dWebtoonWorld,
  type StudioBg3dMoodId,
  type StudioBg3dWebtoonUniverseId,
} from "./studio-bg3d-webtoon-world-sculpt";
import {
  STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES,
  STUDIO_ASSET3D_WEBTOON_PROP_ASSETS,
  evaluateAsset3dDioramaScenePlacement,
  suggestDioramaProps,
  type StudioAsset3dIsometricDioramaEntry,
} from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { GEN3D_MCP_GENERATED_MODELS } from "../scene-3d/studio-gen3d-customizer-engine";
import {
  STUDIO_BG3D_REA_COMPETITOR_PROFILES,
  buildTripoBg3dProceduralTwinPrimitives,
  buildAsset3dDioramaDetailedPrimitives,
  buildAsset3dPropDetailedPrimitives,
  toBgPrimitives,
} from "./studio-bg3d-rea-webtoon-background-engine";
import { StudioBg3dSetStylePicker } from "./StudioBg3dSetStylePicker";
import {
  fitStudioBg3dSetDecor,
  planStudioBg3dSetRoom,
  tintStudioBg3dSetParts,
  type StudioBg3dSetDirection,
} from "./studio-bg3d-set-direction";
import { StudioBg3dBackgroundObjectClusterSection } from "./StudioBg3dBackgroundObjectClusterSection";

import type { BgPrimitive } from "../workspace/background-3d-metadata";

/** 호스트가 현재 카메라(월드 좌표)를 넘겨 주는 모양. 자동 단면과 대사 장면 가구 배치에만 쓴다. */
export interface StudioBg3dWebtoonCameraView {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

export type StudioBg3dWebtoonBuildParts = (
  existingCount: number,
  view: StudioBg3dWebtoonCameraView,
) => BgPrimitive[];

export interface StudioBg3dWebtoonBackgroundPickerProps {
  readonly disabled?: boolean;
  readonly autoCutaway: boolean;
  readonly onAutoCutawayChange: (next: boolean) => void;
  /** 호스트의 도형 묶음 추가: 장면에 반영했으면 true(또는 더한 도형 목록), 한도·준비 상태 때문에 못 했으면 false. */
  readonly onBuild: (
    buildParts: StudioBg3dWebtoonBuildParts,
    options?: { readonly labelKo?: string; readonly selectAll?: boolean; readonly immediateHistory?: boolean },
  ) => boolean | readonly BgPrimitive[] | undefined;
  /** "숨긴 벽 되돌리기": 이 id 의 도형을 다시 보이게 한다. 주지 않으면 버튼을 그리지 않는다. */
  readonly onShowParts?: ((ids: readonly string[]) => void) | undefined;
  /** "새로 만든 곳 보기": 방금 선택된 새 배경으로 화면을 맞춘다. 주지 않으면 버튼을 그리지 않는다. */
  readonly onFocusBuilt?: (() => void) | undefined;
}

const ENTRY_ICON: Record<StudioBg3dWebtoonBackgroundId, typeof Building2> = {
  classroom: GraduationCap,
  corridor: DoorOpen,
  street: Building2,
};

const STREET_SWATCH = "#4a4a50";

const COMPACT_WORLD_SLIDERS = Object.freeze({
  widthScale: 0.85,
  depthScale: 0.85,
  ceilingScale: 0.95,
  windowDensity: 0.5,
  furnitureDensity: 0.5,
  aisleRatio: 0.4,
  propScale: 0.85,
});

const EXPANDED_WORLD_SLIDERS = Object.freeze({
  widthScale: 1.35,
  depthScale: 1.35,
  ceilingScale: 1.25,
  windowDensity: 1,
  furnitureDensity: 1,
  aisleRatio: 0.25,
  propScale: 1.25,
});

function swatchColor(entry: StudioBg3dWebtoonBackgroundEntry): string {
  return entry.kind === "room" ? entry.spec.floorColor : STREET_SWATCH;
}

type PickerNotice =
  | { readonly kind: "failed" }
  | {
      readonly kind: "built";
      readonly label: string;
      readonly objectCount: number;
      readonly hiddenWalls: StudioBg3dHiddenWallSummary;
      readonly wallsRestored: boolean;
      readonly wholeSetSelected?: true;
      readonly anchorX: number;
    };

function mapDioramaToWorldUniverseAndMood(
  diorama: StudioAsset3dIsometricDioramaEntry,
): { readonly universeId: StudioBg3dWebtoonUniverseId; readonly moodId: StudioBg3dMoodId } {
  if (diorama.id === "diorama_hospital_room") {
    return { universeId: "medical-drama-ward", moodId: "hospital-clean" };
  }
  if (
    diorama.id === "diorama_open_office" ||
    diorama.id === "diorama_chaebol_penthouse" ||
    diorama.id === "diorama_subway_car"
  ) {
    return { universeId: "modern-office-noir", moodId: "noir-night" };
  }
  if (
    diorama.id === "diorama_modern_cafe" ||
    diorama.id === "diorama_studio_oneroom" ||
    diorama.id === "diorama_convenience_store_patio" ||
    diorama.id === "diorama_traditional_market" ||
    diorama.id === "diorama_residential_alley" ||
    diorama.id === "diorama_webtoon_creator_studio"
  ) {
    return { universeId: "daily-cafe-street", moodId: "sunset-romance" };
  }
  switch (diorama.genre) {
    case "romance-fantasy":
      return { universeId: "romance-fantasy-palace", moodId: "arcane-fantasy" };
    case "murim":
    case "joseon-historical":
      return { universeId: "murim-martial-courtyard", moodId: "murim-ink" };
    case "hunter-action":
      return { universeId: "hunter-dungeon-altar", moodId: "noir-night" };
    case "cyberpunk":
      return { universeId: "cyberpunk-neon-alley", moodId: "noir-night" };
    case "daily-school":
    default:
      return { universeId: "school-romance", moodId: "daylight" };
  }
}

function kitLabel(name: string) {
  return name.replace(/ [(][^()]*[)]/gu, "").replace("모듈러 커스터마이징 키트", "세트");
}

export function StudioBg3dWebtoonBackgroundPicker({
  disabled = false,
  autoCutaway,
  onAutoCutawayChange,
  onBuild,
  onShowParts,
  onFocusBuilt,
}: StudioBg3dWebtoonBackgroundPickerProps) {
  const bt = useBilingual("StudioBg3dWebtoonBackgroundPicker");
  const layoutHint = useId();
  const [notice, setNotice] = useState<PickerNotice | null>(null);
  const [shaperOpen, setShaperOpen] = useState(false);
  const [universeId, setUniverseId] = useState<StudioBg3dWebtoonUniverseId>("school-romance");
  const [moodId, setMoodId] = useState<StudioBg3dMoodId>("daylight");
  const [blendPercent, setBlendPercent] = useState(50);
  const [selectedDioramaId, setSelectedDioramaId] = useState<string>(
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES[0]!.id,
  );
  const [pickedPropIds, setPickedPropIds] = useState<readonly string[] | null>(null);
  const selectedPropIds = pickedPropIds ?? suggestDioramaProps(selectedDioramaId);
  const [style, setStyle] = useState(STUDIO_BG3D_REA_COMPETITOR_PROFILES[0]);
  const bg3dTripoModels = GEN3D_MCP_GENERATED_MODELS.filter((m) => m.domain === "bg3d");
  const [selectedTripoBgId, setSelectedTripoBgId] = useState<string>(
    bg3dTripoModels[0]?.id ?? "tripo3d-p2-bg-street-cafe-kit",
  );
  const activeTripoBgModel =
    bg3dTripoModels.find((m) => m.id === selectedTripoBgId) ?? bg3dTripoModels[0]!;
  const [enabledTripoPartIds, setEnabledTripoPartIds] = useState<readonly string[]>(() =>
    activeTripoBgModel.customizableParts.map((p) => p.id),
  );
  const selectedDioramaPlan = evaluateAsset3dDioramaScenePlacement({
    dioramaId: selectedDioramaId,
    propIds: selectedPropIds,
  });

  const selectedUniverse = getStudioBg3dWebtoonUniverse(universeId);
  const blendedSliders =
    blendPercent === 50
      ? selectedUniverse.defaultSliders
      : blendPercent < 50
        ? blendStudioBg3dWorldShaperSliders(
            COMPACT_WORLD_SLIDERS,
            selectedUniverse.defaultSliders,
            blendPercent / 50,
          )
        : blendStudioBg3dWorldShaperSliders(
            selectedUniverse.defaultSliders,
            EXPANDED_WORLD_SLIDERS,
            (blendPercent - 50) / 50,
          );
  const previewWorldSpec = buildStudioBg3dWebtoonWorldSpec(universeId, blendedSliders, moodId);

  const build = (id: StudioBg3dWebtoonBackgroundId) => {
    const built: { current: StudioBg3dWebtoonBackgroundBuild | null } = { current: null };
    const accepted = onBuild((existingCount, view) => {
      built.current = buildStudioBg3dWebtoonBackground(id, existingCount, {
        autoCutawayCamera: autoCutaway ? view : null,
      });
      return built.current?.primitives ?? [];
    });
    const result = built.current;
    setNotice(
      accepted && result
        ? {
            kind: "built",
            label: result.entry.label,
            objectCount: result.primitives.length,
            hiddenWalls: summarizeStudioBg3dHiddenWalls(result.primitives),
            wallsRestored: false,
            anchorX: result.anchorX,
          }
        : { kind: "failed" },
    );
  };

  // 세 가지 배치 경로가 새 도형 한 묶음만 연출하고 같은 Undo 경계를 쓴다.
  const placeSet = (
    label: string,
    plan: (existingCount: number, direction: StudioBg3dSetDirection) =>
      { readonly primitives: BgPrimitive[]; readonly anchorX: number } | null,
  ) => {
    const built: { primitives: BgPrimitive[]; anchorX: number } = { primitives: [], anchorX: 0 };
    const accepted = onBuild((existingCount, view) => {
      const next = plan(existingCount, { style, view, autoCutaway });
      if (!next) return [];
      built.anchorX = next.anchorX;
      built.primitives = tintStudioBg3dSetParts(next.primitives, style);
      return built.primitives;
    }, { labelKo: `${label} · ${style.set.labelKo}`, selectAll: true, immediateHistory: true });
    setNotice(
      accepted && built.primitives.length > 0
        ? {
            kind: "built", label, objectCount: built.primitives.length,
            hiddenWalls: summarizeStudioBg3dHiddenWalls(built.primitives),
            wallsRestored: false, anchorX: built.anchorX, wholeSetSelected: true,
          }
        : { kind: "failed" },
    );
  };

  const buildWorldUniverse = () => placeSet(selectedUniverse.labelKo, (existingCount, direction) =>
    instantiateStudioBg3dWebtoonWorld({
      universeId, sliders: blendedSliders, moodId, existingCount, direction,
    }));

  const buildDioramaAndProps = () => {
    const { diorama, props, mappedBg3dTemplateId } = selectedDioramaPlan;
    const mapped = mapDioramaToWorldUniverseAndMood(diorama);
    const palette = STUDIO_BG3D_MOOD_PALETTES[moodId];
    placeSet(`${diorama.labelKo} (+소품 ${props.length}종)`, (existingCount, direction) => {
      const corridor = mappedBg3dTemplateId === "corridor";
      let primitives: BgPrimitive[];
      let anchorX: number;
      if (corridor) {
        const entry = getStudioBg3dWebtoonBackground("corridor");
        if (entry?.kind !== "room") return null;
        const hall = planStudioBg3dSetRoom({
          ...entry.spec, floorColor: palette.floorColor, wallColor: palette.wallColor,
        }, existingCount, diorama, direction);
        primitives = hall.primitives;
        anchorX = hall.anchorX;
      } else {
        const world = instantiateStudioBg3dWebtoonWorld({
          universeId: mapped.universeId, sliders: blendedSliders, moodId, existingCount, direction,
        });
        anchorX = world.anchorX;
        const details = buildAsset3dDioramaDetailedPrimitives(diorama, { competitorId: style.id });
        primitives = fitStudioBg3dSetDecor(world, toBgPrimitives(details), existingCount);
      }

      props.forEach((prop, index) => {
        // 양쪽 끝의 빈 벽에 붙여 교실 문 4개와 중앙 통로를 비운다.
        const desk = corridor && prop.id === "prop_school_desk_chair";
        const locker = corridor && prop.id === "prop_school_steel_lockers";
        const x = desk ? -6.5 : locker ? 6.45 : (index - (props.length - 1) / 2) * 1.85;
        const z = desk ? -0.69 : locker ? -0.84 : 0.6;
        const parts = buildAsset3dPropDetailedPrimitives(prop, [anchorX + x, z], `varco3d_prop_${existingCount}_${index}`);
        for (const prim of toBgPrimitives(parts)) {
          primitives.push(prim.tags?.includes("varco3d-prop") ? {
            ...prim,
            color: desk || locker ? prim.color : palette.propAccentColor,
            componentRef: { id: prop.id, name: prop.labelKo },
            tags: ["varco3d-prop", prop.category, prop.id],
          } : prim);
        }
      });
      return { primitives, anchorX };
    });
  };

  const buildTripoBgKitAndWorld = () => placeSet(
    `${kitLabel(activeTripoBgModel.nameKo)} (${enabledTripoPartIds.length}파츠)`,
    (existingCount, direction) => {
      const world = instantiateStudioBg3dWebtoonWorld({
        universeId, sliders: blendedSliders, moodId, existingCount, direction,
      });
      const items = buildTripoBg3dProceduralTwinPrimitives(activeTripoBgModel.id, {
        enabledPartIds: enabledTripoPartIds, anchorXZ: [world.anchorX, -0.8],
      });
      const kit = toBgPrimitives(items).map((prim, idx) => ({
        ...prim, id: `${prim.id}_${existingCount + idx}`,
        name: kitLabel(prim.name ?? activeTripoBgModel.nameKo),
      }));
      return { primitives: [...world.primitives, ...kit], anchorX: world.anchorX };
    },
  );

  const toggleTripoPart = (partId: string) => {
    setEnabledTripoPartIds((prev) => {
      if (prev.includes(partId)) {
        return prev.length > 1 ? prev.filter((id) => id !== partId) : prev;
      }
      return [...prev, partId];
    });
  };

  const togglePropSelection = (propId: string) => {
    setPickedPropIds((previous) => {
      const ids = previous ?? selectedPropIds;
      return ids.includes(propId) ? ids.filter((id) => id !== propId) : [...ids, propId];
    });
  };

  const restoreWalls = () => {
    if (notice?.kind !== "built") return;
    onShowParts?.(notice.hiddenWalls.ids);
    setNotice({ ...notice, wallsRestored: true });
  };

  const built = notice?.kind === "built" ? notice : null;
  const message = built
    ? describeStudioBg3dBuildNotice(built)
    : notice?.kind === "failed"
      ? STUDIO_BG3D_BUILD_FAILED_NOTICE
      : null;

  return (
    <section aria-labelledby="bg3d-webtoon-background-title">
      <h3
        id="bg3d-webtoon-background-title"
        className="mb-2 flex items-center gap-1.5 text-sm font-bold text-fg"
      >
        <Compass size={15} className="text-accent" aria-hidden />
        원클릭 웹툰 배경
      </h3>
      <p className="mb-2.5 text-xs leading-relaxed text-fg-3">{STUDIO_BG3D_PICKER_INTRO}</p>

      <div className="space-y-2">
        {STUDIO_BG3D_WEBTOON_BACKGROUNDS.map((entry) => {
          const Icon = ENTRY_ICON[entry.id];
          return (
            <button
              key={entry.id}
              type="button"
              disabled={disabled}
              className="flex w-full items-start gap-2.5 rounded-lg border border-line bg-card px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              onClick={() => build(entry.id)}
            >
              <span
                className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md border border-line/70"
                style={{ backgroundColor: swatchColor(entry) }}
                aria-hidden
              >
                <Icon size={15} className="text-on-scrim/85 mix-blend-luminosity" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-fg">{entry.label} 만들기</span>
                <span className="mt-0.5 block text-xs leading-snug text-fg-3">{entry.description}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* 3D Shaper 8-Universe Customizer */}
      <div
        data-testid="bg3d-world-shaper-box"
        className="mt-2.5 rounded-xl border border-line bg-card/70 p-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-fg">
            {bt("웹툰 배경과 소품", "Webtoon sets and props")} ({STUDIO_BG3D_WEBTOON_UNIVERSES.length})
          </span>
          <button
            type="button"
            disabled={disabled}
            aria-expanded={shaperOpen}
            data-testid="bg3d-world-shaper-toggle"
            onClick={() => setShaperOpen((prev) => !prev)}
            className="min-h-11 min-w-11 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45"
          >
            {shaperOpen ? bt("배경 목록 접기", "Hide sets") : bt("배경 고르기", "Choose a set")}
          </button>
        </div>

        {shaperOpen ? (
          <div
            data-testid="bg3d-world-shaper-section"
            className="mt-2 space-y-2 border-t border-line/60 pt-2"
          >
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-1.5">
              <label className="min-w-0 text-xs font-semibold text-fg-2">
                {bt("공간", "Location")}
                <select
                  aria-label={bt("웹툰 세계관 선택", "Choose a location")}
                  data-testid="bg3d-world-shaper-universe-select"
                  disabled={disabled}
                  value={universeId}
                  onChange={(event) => {
                    const nextId = event.target.value as StudioBg3dWebtoonUniverseId;
                    const nextUni = getStudioBg3dWebtoonUniverse(nextId);
                    setUniverseId(nextId);
                    setMoodId(nextUni.defaultMood);
                  }}
                  className="mt-0.5 min-h-11 w-full min-w-0 rounded border border-line bg-panel px-1.5 py-1 text-xs text-fg"
                >
                  {STUDIO_BG3D_WEBTOON_UNIVERSES.map((uni) => (
                    <option key={uni.id} value={uni.id}>
                      {uni.labelKo}
                    </option>
                  ))}
                </select>
              </label>

              <label className="min-w-0 text-xs font-semibold text-fg-2">
                {bt("기본 색감", "Base palette")}
                <select
                  aria-label={bt("무드 팔레트 선택", "Choose a base palette")}
                  data-testid="bg3d-world-shaper-mood-select"
                  disabled={disabled}
                  value={moodId}
                  onChange={(event) => setMoodId(event.target.value as StudioBg3dMoodId)}
                  className="mt-0.5 min-h-11 w-full min-w-0 rounded border border-line bg-panel px-1.5 py-1 text-xs text-fg"
                >
                  {STUDIO_BG3D_MOOD_IDS.map((mId) => (
                    <option key={mId} value={mId}>
                      {STUDIO_BG3D_MOOD_PALETTES[mId].labelKo}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-xs font-semibold text-fg-2 [word-break:keep-all]">
              {bt("공간 크기와 밀도", "Room size and density")} ({blendPercent}%) · {previewWorldSpec.width}m × {previewWorldSpec.depth}m × {previewWorldSpec.wallHeight}m
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={disabled}
                aria-label={bt("공간 크기와 밀도", "Room size and density")}
                data-testid="bg3d-world-shaper-blend-range"
                value={blendPercent}
                onChange={(event) => setBlendPercent(Number(event.target.value))}
                className="min-h-11 w-full accent-accent"
              />
            </label>

            <StudioBg3dSetStylePicker
              value={style}
              onChange={setStyle}
              palette={STUDIO_BG3D_MOOD_PALETTES[moodId]}
              disabled={disabled}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
              <span>
                {bt("대표 소품", "Featured prop")} · <strong className="text-fg">{selectedUniverse.varcoPropSlot.labelKo}</strong>
              </span>
              <button
                type="button"
                disabled={disabled}
                data-testid="bg3d-world-shaper-build-btn"
                onClick={buildWorldUniverse}
                className="min-h-11 min-w-11 rounded-md border border-accent/60 bg-accent-soft px-2.5 py-1 text-xs font-bold text-fg hover:bg-accent/20 disabled:opacity-45"
              >
                {bt("공간 배치", "Place room")}
              </button>
            </div>

            <div
              data-testid="bg3d-varco3d-diorama-catalog-section"
              className="mt-2 space-y-1.5 rounded-lg border border-line/60 bg-card/90 p-2 shadow-sm"
            >
              <label className="block min-w-0 text-xs font-semibold text-fg-2">
                {bt("도형으로 만드는 배경", "Editable 3D sets")} ({STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.length})
                <select
                  aria-label={bt("도형 배경 선택", "Choose an editable set")}
                  data-testid="bg3d-varco3d-diorama-select"
                  disabled={disabled}
                  value={selectedDioramaId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setSelectedDioramaId(nextId);
                    const diorama = STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.find(
                      (item) => item.id === nextId,
                    );
                    if (diorama) {
                      const mapped = mapDioramaToWorldUniverseAndMood(diorama);
                      setUniverseId(mapped.universeId);
                      setMoodId(mapped.moodId);
                    }
                  }}
                  className="mt-1 min-h-11 w-full min-w-0 rounded border border-line bg-panel px-1.5 py-1 text-xs text-fg"
                >
                  {STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {scene.labelKo}
                    </option>
                  ))}
                </select>
              </label>

              <div
                className="flex max-h-28 flex-wrap gap-1 overflow-y-auto rounded border border-line/50 bg-panel/60 p-1"
                role="group"
                aria-label={bt("한국 웹툰 소품 선택", "Choose props")}
              >
                {STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.map((prop) => {
                  const active = selectedPropIds.includes(prop.id);
                  return (
                    <button
                      key={prop.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      data-testid={`bg3d-varco3d-prop-${prop.id}`}
                      onClick={() => togglePropSelection(prop.id)}
                      className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs transition-colors [word-break:keep-all] ${
                        active
                          ? "border-accent bg-accent-soft font-semibold text-fg"
                          : "border-line bg-card text-fg-3"
                      }`}
                    >
                      {prop.labelKo}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
                <span data-testid="bg3d-varco3d-diorama-summary" className="[word-break:keep-all]">
                  {bt("선택 소품", "Selected props")} <strong className="text-fg">{selectedDioramaPlan.props.length}</strong> ({selectedDioramaPlan.totalFootprintAreaSqMeters}㎡)
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="bg3d-varco3d-diorama-build-btn"
                  onClick={buildDioramaAndProps}
                  className="min-h-11 shrink-0 rounded-md border border-accent bg-accent px-2.5 py-1 text-xs font-bold text-on-accent shadow-sm transition-opacity hover:opacity-95 disabled:opacity-45"
                >
                  {bt("배경과 소품 배치", "Place set and props")}
                </button>
              </div>
            </div>

            <div
              data-testid="bg3d-tripo-and-rea-catalog-section"
              className="mt-2 min-w-0 space-y-1.5 rounded-lg border border-line/60 bg-card/90 p-2"
            >
              <label className="block text-xs font-semibold text-fg-2">
                {bt("Tripo 배경 구도 연습", "Tripo layout studies")} ({bg3dTripoModels.length})
                <select
                  aria-label={bt("Tripo 배경 구도 선택", "Choose a Tripo layout")}
                  aria-describedby={layoutHint}
                  data-testid="bg3d-tripo3d-kit-select"
                  disabled={disabled}
                  value={selectedTripoBgId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setSelectedTripoBgId(nextId);
                    const nextModel = bg3dTripoModels.find((m) => m.id === nextId);
                    if (nextModel) {
                      setEnabledTripoPartIds(nextModel.customizableParts.map((p) => p.id));
                    }
                  }}
                  className="mt-1 min-h-11 w-full min-w-0 rounded border border-line bg-panel px-1.5 py-1 text-xs text-fg"
                >
                  {bg3dTripoModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {kitLabel(model.nameKo)}
                    </option>
                  ))}
                </select>
              </label>

              <p id={layoutHint} className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                {bt("선택한 부분의 위치와 크기를 간단한 도형으로 잡아 봐요.", "Use simple shapes to block out the selected parts.")}
              </p>
              <div
                className="flex flex-wrap gap-1 rounded border border-line/50 bg-panel/60 p-1"
                role="group"
                aria-label={bt("Tripo 배경에 넣을 부분", "Parts to include in the Tripo layout")}
              >
                {activeTripoBgModel.customizableParts.map((part) => {
                  const active = enabledTripoPartIds.includes(part.id);
                  return (
                    <button
                      key={part.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      data-testid={`bg3d-tripo3d-part-${part.id}`}
                      onClick={() => toggleTripoPart(part.id)}
                      className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs transition-colors [word-break:keep-all] ${
                        active
                          ? "border-accent bg-accent-soft font-semibold text-fg"
                          : "border-line bg-card text-fg-3"
                      }`}
                    >
                      {part.labelKo}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
                <span data-testid="bg3d-tripo3d-kit-summary">
                  {bt("선택한 부분", "Parts selected")} <strong className="text-fg">{enabledTripoPartIds.length}/{activeTripoBgModel.customizableParts.length}</strong>
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="bg3d-tripo3d-kit-build-btn"
                  onClick={buildTripoBgKitAndWorld}
                  className="min-h-11 min-w-11 rounded-md border border-accent bg-accent px-2.5 py-1 text-xs font-bold text-on-accent transition-opacity hover:opacity-95 disabled:opacity-45"
                >
                  {bt("연습용 도형 배치", "Place layout shapes")}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <StudioBg3dBackgroundObjectClusterSection
        disabled={disabled}
        onBuildGenerated={(buildCluster, meta) => {
          let built: { readonly primitives: BgPrimitive[]; readonly anchorX: number } = { primitives: [], anchorX: 0 };
          const accepted = onBuild(
            (existingCount) => {
              built = buildCluster(existingCount);
              return built.primitives;
            },
            { labelKo: meta.labelKo, selectAll: true, immediateHistory: true },
          );
          setNotice(
            accepted && built.primitives.length > 0
              ? { kind: "built", label: meta.labelKo, objectCount: built.primitives.length, hiddenWalls: summarizeStudioBg3dHiddenWalls(built.primitives), wallsRestored: false, anchorX: built.anchorX }
              : { kind: "failed" },
          );
        }}
      />

      <div className="mt-2.5 rounded-xl border border-line bg-card/70 px-3">
        <TemplateToggleRow
          checked={autoCutaway}
          label={STUDIO_BG3D_AUTO_CUTAWAY_LABEL}
          disabled={disabled}
          onChange={onAutoCutawayChange}
        />
        <p className="pb-2 text-xs leading-relaxed text-fg-3">{STUDIO_BG3D_PICKER_CUTAWAY_HELP}</p>
      </div>

      <StudioBg3dBuildNotice
        message={message}
        disabled={disabled}
        onRestoreWalls={built && built.hiddenWalls.ids.length > 0 && !built.wallsRestored && onShowParts ? restoreWalls : undefined}
        onFocusBuilt={built && (built.wholeSetSelected || built.anchorX > 0) ? onFocusBuilt : undefined}
      />
    </section>
  );
}
