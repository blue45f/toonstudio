import { useMemo, useState, type CSSProperties, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ShaperBodySliderValues } from "./studio-sculpt-model";
import {
  STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS,
  STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES,
  STUDIO_ASSET3D_MOTION_PRESETS,
  STUDIO_ASSET3D_CHARACTER_ARCHETYPES,
  STUDIO_ASSET3D_WEBTOON_PROP_ASSETS,
  composeAsset3dCharacterLabLoadout,
  evaluateAsset3dDioramaScenePlacement,
  suggestDioramaProps,
  resolveAsset3dArchetypeMannequinApplication,
  type StudioAsset3dMannequinPosePresetId,
  type StudioAsset3dTurnaroundAngle,
} from "./studio-asset3d-character-lab-diorama-catalog";
import {
  STUDIO_ASSET3D_12VIEW_CAMERA_RING,
  STUDIO_ASSET3D_POINT_POLICIES,
  STUDIO_ASSET3D_PREPARATION_PLANS,
  planAsset3dPartBinding,
  planAsset3dTextureView,
  type StudioAsset3d12ViewAngle,
  type StudioAsset3d12ViewMapFamily,
} from "./studio-asset3d-vibe-pipeline-canonical-bridge";
import { StudioAsset3dFullPlatformDeck } from "./StudioAsset3dFullPlatformDeck";

const TURNAROUND_ANGLES: readonly StudioAsset3dTurnaroundAngle[] = Object.freeze([
  "front",
  "back",
  "left",
  "right",
]);

const MV12_FAMILY_LABELS: Readonly<Record<StudioAsset3d12ViewMapFamily, string>> = Object.freeze({
  mvImages: "다각도 원화",
  mvAlbedo: "기본 색상",
  mvOrm: "질감·금속감",
});

const MV12_FAMILIES: readonly StudioAsset3d12ViewMapFamily[] = Object.freeze([
  "mvImages",
  "mvAlbedo",
  "mvOrm",
]);

const DEFERRED_CATALOG_CONTAINER_STYLE: CSSProperties = {
  contentVisibility: "auto",
  containIntrinsicSize: "auto none auto 280px",
};

export interface StudioAsset3dCatalogExecutionPanelProps {
  readonly accordionGroupName: string;
  readonly onApplyMannequinBodySliders?: (
    sliders: ShaperBodySliderValues,
    options?: {
      readonly posePresetId?: StudioAsset3dMannequinPosePresetId;
      readonly archetypeLabelKo?: string;
      readonly motionLabelKo?: string;
    },
  ) => void;
}

export function StudioAsset3dCatalogExecutionPanel({
  accordionGroupName,
  onApplyMannequinBodySliders,
}: StudioAsset3dCatalogExecutionPanelProps): ReactElement {
  const bt = useBilingual("StudioAsset3dCatalogExecutionPanel");
  const [selectedArchetypeId, setSelectedArchetypeId] = useState<string>(
    "char_rofan_villainess_empress",
  );
  const [selectedWigId, setSelectedWigId] = useState<string>("charlab_wig_rofan_hime_wave");
  const [selectedOutfitId, setSelectedOutfitId] = useState<string>(
    "charlab_outfit_rofan_crimson_gown",
  );
  const [selectedWeaponId, setSelectedWeaponId] = useState<string>(
    "charlab_weapon_paladin_greatsword",
  );
  const [selectedAccessoryId, setSelectedAccessoryId] = useState<string>(
    "charlab_acc_rofan_ruby_tiara",
  );
  const [selectedWingId, setSelectedWingId] = useState<string>("charlab_wings_archangel_six");
  const [selectedTurnaroundAngle, setSelectedTurnaroundAngle] =
    useState<StudioAsset3dTurnaroundAngle>("front");
  const [selectedDioramaId, setSelectedDioramaId] = useState<string>(
    "diorama_rofan_imperial_ballroom",
  );
  const [pickedPropIds, setPickedPropIds] = useState<readonly string[] | null>(null);
  const selectedPropIds = useMemo(
    () => pickedPropIds ?? suggestDioramaProps(selectedDioramaId), [pickedPropIds, selectedDioramaId],
  );
  const [selected12ViewFamily, setSelected12ViewFamily] =
    useState<StudioAsset3d12ViewMapFamily>("mvAlbedo");
  const [selected12ViewAngle, setSelected12ViewAngle] =
    useState<StudioAsset3d12ViewAngle>("front");
  const [selectedMotionId, setSelectedMotionId] = useState(STUDIO_ASSET3D_MOTION_PRESETS[0]?.id ?? "");
  const [selectedPlanId, setSelectedPlanId] = useState(STUDIO_ASSET3D_PREPARATION_PLANS[0]?.id ?? "");
  const [selectedPolicyKey, setSelectedPolicyKey] = useState("task:AI_RIG");
  const viewAdvice = {
    front: bt("정면에서 가발과 눈썹이 겹치는지 살펴보세요.", "Check where the hair meets the eyebrows from the front."),
    back: bt("뒷면에서 머리카락과 의상 사이의 간격을 확인하세요.", "Check the space between the hair and outfit from behind."),
    left: bt("왼쪽에서 손과 소품이 몸에 가려지는지 확인하세요.", "Look for hidden hands or props from the left."),
    right: bt("오른쪽에서 팔을 움직일 공간이 충분한지 확인하세요.", "Check that the arms have room to move on the right."),
  };
  const wigOptions = useMemo(
    () => STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.filter((item) => item.slot === "head-hair"),
    [],
  );
  const outfitOptions = useMemo(
    () => STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.filter((item) => item.slot === "outfit-set"),
    [],
  );
  const weaponOptions = useMemo(
    () =>
      STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.filter(
        (item) => item.slot === "weapon-r" || item.slot === "weapon-l",
      ),
    [],
  );
  const accessoryOptions = useMemo(
    () =>
      STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.filter((item) => item.slot === "head-accessory"),
    [],
  );
  const wingOptions = useMemo(
    () => STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.filter((item) => item.slot === "back-wings"),
    [],
  );

  const characterLabLoadout = useMemo(
    () =>
      composeAsset3dCharacterLabLoadout({
        archetypeId: selectedArchetypeId,
        itemIds: [
          selectedWigId,
          selectedOutfitId,
          selectedWeaponId,
          selectedAccessoryId,
          selectedWingId,
        ].filter(Boolean),
      }),
    [
      selectedArchetypeId,
      selectedWigId,
      selectedOutfitId,
      selectedWeaponId,
      selectedAccessoryId,
      selectedWingId,
    ],
  );

  const dioramaPlacementPlan = useMemo(
    () =>
      evaluateAsset3dDioramaScenePlacement({
        dioramaId: selectedDioramaId,
        propIds: selectedPropIds,
      }),
    [selectedDioramaId, selectedPropIds],
  );

  const wigPlan = useMemo(() => {
    const activeWig =
      STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.find((item) => item.id === selectedWigId) ??
      STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS[0]!;
    return planAsset3dPartBinding(activeWig);
  }, [selectedWigId]);

  const texturePlan = useMemo(
    () =>
      planAsset3dTextureView({
        angle: selected12ViewAngle,
        mapFamily: selected12ViewFamily,
      }),
    [selected12ViewAngle, selected12ViewFamily],
  );

  const selectedPlan = useMemo(
    () =>
      STUDIO_ASSET3D_PREPARATION_PLANS.find(
        (entry) => entry.id === selectedPlanId,
      ) ?? STUDIO_ASSET3D_PREPARATION_PLANS[0]!,
    [selectedPlanId],
  );

  const archetypeMannequinApp = useMemo(
    () =>
      resolveAsset3dArchetypeMannequinApplication({
        archetypeId: selectedArchetypeId,
        motionId: selectedMotionId,
      }),
    [selectedArchetypeId, selectedMotionId],
  );

  const togglePropSelection = (propId: string): void => {
    setPickedPropIds((previous) => {
      const ids = previous ?? selectedPropIds;
      return ids.includes(propId) ? ids.filter((id) => id !== propId) : [...ids, propId];
    });
  };

  return (
    <>
      <details
        name={accordionGroupName}
        data-testid="varco3d-details-character-lab-diorama"
        style={DEFERRED_CATALOG_CONTAINER_STYLE}
        className="rounded-xl border border-line/60 bg-card/90 px-3 py-2 shadow-[0px_2px_4px_-1px_rgba(0,0,0,0.28)]"
      >
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold text-fg">
          <span>
            {bt("인형 체형과 포즈", "Mannequin shape and pose")} · {bt("부품 조합과 배경 구도", "Part and scene planning")}
          </span>
          <span className="text-xs text-fg-2">{bt("체형", "Shapes")} {STUDIO_ASSET3D_CHARACTER_ARCHETYPES.length} · {bt("부품", "Parts")} {STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.length}</span>
        </summary>
        <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("인형에 적용할 수 있는 항목은 체형과 포즈예요. 부품은 조합을 위한 참고 목록이며, 모델 파일의 출처와 사용 권한은 확인되지 않았어요.",
            "You can apply the body shape and pose to your mannequin. Parts are for planning only. Model sources and usage rights are unverified.")}
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2.5 text-xs text-fg-2 md:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-medium text-fg">
              {bt("체형과 부품 선택", "Choose a body shape and parts")}
            </span>
            <select
              aria-label={bt("캐릭터 기본 체형", "Body shape")}
              data-testid="varco3d-charlab-archetype-select"
              value={selectedArchetypeId}
              onChange={(e) => setSelectedArchetypeId(e.target.value)}
              className="min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-xs text-fg"
            >
              {STUDIO_ASSET3D_CHARACTER_ARCHETYPES.map((arch) => (
                <option key={arch.id} value={arch.id}>
                  {arch.labelKo} ({arch.headTallRatio}등신)
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1" role="group" aria-label="가발 슬롯">
              {wigOptions.map((wig) => (
                <button
                  key={wig.id}
                  type="button"
                  data-testid={`varco3d-charlab-wig-${wig.id}`}
                  aria-pressed={selectedWigId === wig.id}
                  onClick={() => setSelectedWigId(wig.id)}
                  className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                    selectedWigId === wig.id
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {bt(wig.labelKo, wig.labelEn)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="의상 슬롯">
              {outfitOptions.map((outfit) => (
                <button
                  key={outfit.id}
                  type="button"
                  data-testid={`varco3d-charlab-outfit-${outfit.id}`}
                  aria-pressed={selectedOutfitId === outfit.id}
                  onClick={() => setSelectedOutfitId(outfit.id)}
                  className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                    selectedOutfitId === outfit.id
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {bt(outfit.labelKo, outfit.labelEn)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="액세서리 및 날개 슬롯">
              {accessoryOptions.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  data-testid={`varco3d-charlab-acc-${acc.id}`}
                  aria-pressed={selectedAccessoryId === acc.id}
                  onClick={() =>
                    setSelectedAccessoryId((prev) => (prev === acc.id ? "" : acc.id))
                  }
                  className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                    selectedAccessoryId === acc.id
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {bt(acc.labelKo, acc.labelEn)}
                </button>
              ))}
              {wingOptions.map((wing) => (
                <button
                  key={wing.id}
                  type="button"
                  data-testid={`varco3d-charlab-wing-${wing.id}`}
                  aria-pressed={selectedWingId === wing.id}
                  onClick={() => setSelectedWingId((prev) => (prev === wing.id ? "" : wing.id))}
                  className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                    selectedWingId === wing.id
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {bt(wing.labelKo, wing.labelEn)}
                </button>
              ))}
            </div>
            <span data-testid="varco3d-charlab-loadout-readout" className="text-xs text-fg-3">
              {bt("선택한 부품", "Selected parts")} <strong>{characterLabLoadout.selectedItems.length}</strong> ·{" "}
              {bt("예상 삼각형 수", "Estimated triangles")} <strong>{characterLabLoadout.totalPolygonBudget.toLocaleString()}</strong> ·{" "}
              {bt("장르 일치도", "Genre match")} <strong>{characterLabLoadout.genreSynergyScore}%</strong>
            </span>
            <label className="mt-1 flex min-w-0 flex-col gap-1 font-medium text-fg">
              {bt("포즈 선택", "Choose a pose")}
              <select
                data-testid="varco3d-retargeted-motion-select"
                value={selectedMotionId}
                onChange={(e) => setSelectedMotionId(e.target.value)}
                className="min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-xs text-fg"
              >
                {STUDIO_ASSET3D_MOTION_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>{preset.labelKo}</option>
                ))}
              </select>
            </label>
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              {bt("선택한 동작과 가까운 인형 포즈 한 장을 적용해요.", "Apply one mannequin pose that approximates the selected movement.")}
            </p>
            {onApplyMannequinBodySliders ? (
              <button
                type="button"
                data-testid="varco3d-apply-archetype-motion-to-mannequin"
                onClick={() =>
                  onApplyMannequinBodySliders(archetypeMannequinApp.mannequinSliders, {
                    posePresetId: archetypeMannequinApp.posePresetId,
                    archetypeLabelKo: archetypeMannequinApp.archetype.labelKo,
                    motionLabelKo: archetypeMannequinApp.motionPreset?.labelKo,
                  })
                }
                className="mt-1 min-h-11 rounded-md border border-cool/70 bg-cool px-2.5 py-1 text-xs font-semibold text-on-cool shadow-sm transition-opacity hover:opacity-95"
              >
                {bt("인형에 체형과 포즈 적용", "Apply shape and pose to the mannequin")}
              </button>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-medium text-fg">
              {bt("방향별 확인 사항", "View checklist")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div
                aria-hidden="true"
                data-testid="varco3d-turnaround-2x2-minigrid"
                className="grid h-[44px] w-[44px] shrink-0 grid-cols-2 grid-rows-2 gap-[1px] overflow-hidden rounded-lg border border-line-strong bg-panel"
              >
                {TURNAROUND_ANGLES.map((ang) => (
                  <span
                    key={ang}
                    className={`flex items-center justify-center text-xs font-bold uppercase ${
                      selectedTurnaroundAngle === ang
                        ? "bg-accent-soft text-accent"
                        : "bg-raised text-fg-3"
                    }`}
                  >
                    {ang[0]}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TURNAROUND_ANGLES.map((angle) => (
                  <button
                    key={angle}
                    type="button"
                    data-testid={`varco3d-turnaround-angle-${angle}`}
                    aria-pressed={selectedTurnaroundAngle === angle}
                    onClick={() => setSelectedTurnaroundAngle(angle)}
                    className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs uppercase transition-colors motion-reduce:transition-none ${
                      selectedTurnaroundAngle === angle
                        ? "border-accent bg-accent-soft font-semibold text-accent"
                        : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                    }`}
                  >
                    {angle}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="varco3d-charlab-weapon-murim"
                  onClick={() => setSelectedWeaponId("charlab_weapon_murim_jade_sword")}
                  className="min-h-11 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none"
                >
                  {bt("무림 장검 선택", "Select the sword")}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("무기 부품 선택", "Choose a weapon")}>
              {weaponOptions.map((weapon) => (
                <button
                  key={weapon.id}
                  type="button"
                  data-testid={`varco3d-charlab-weapon-${weapon.id}`}
                  aria-pressed={selectedWeaponId === weapon.id}
                  onClick={() => setSelectedWeaponId(weapon.id)}
                  className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs transition-colors motion-reduce:transition-none ${
                    selectedWeaponId === weapon.id
                      ? "border-accent bg-accent-soft font-semibold text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {bt(weapon.labelKo, weapon.labelEn)}
                </button>
              ))}
            </div>
            <p data-testid="varco3d-turnaround-advice" aria-live="polite" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {viewAdvice[selectedTurnaroundAngle]}
            </p>
            <ul className="space-y-1 text-xs text-fg-2 [overflow-wrap:anywhere]">
              {characterLabLoadout.selectedItems.map((item) => (
                <li key={item.id}>{bt(item.labelKo, item.labelEn)} · {item.attachBoneName}</li>
              ))}
            </ul>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-medium text-fg">
              3D 배경 아이소메트릭 디오라마 ({STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.length}종) &
              한국 웹툰 소품 ({STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.length}종) 배치 계획
            </span>
            <select
              aria-label="3D 배경 아이소메트릭 디오라마 선택"
              data-testid="varco3d-diorama-select"
              value={selectedDioramaId}
              onChange={(e) => setSelectedDioramaId(e.target.value)}
              className="min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-xs text-fg"
            >
              {STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.labelKo} ({scene.ambientKelvin}K)
                </option>
              ))}
            </select>
            <div
              className="flex max-h-28 flex-wrap gap-1 overflow-y-auto rounded border border-line/50 bg-panel/60 p-1"
              role="group"
              aria-label="한국 웹툰 3D 소품 배치 토글"
            >
              {STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.map((prop) => {
                const active = selectedPropIds.includes(prop.id);
                return (
                  <button
                    key={prop.id}
                    type="button"
                    data-testid={`varco3d-prop-toggle-${prop.id}`}
                    aria-pressed={active}
                    onClick={() => togglePropSelection(prop.id)}
                    className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                      active
                        ? "border-accent bg-accent-soft font-semibold text-fg"
                        : "border-line bg-card text-fg-2"
                    }`}
                  >
                    {prop.labelKo}
                  </button>
                );
              })}
            </div>
            <p data-testid="varco3d-diorama-plan-readout" aria-live="polite" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {bt("화각", "Field of view")} <strong>{dioramaPlacementPlan.diorama.cameraFovDeg}°</strong> ·{" "}
              {bt("고도각", "Elevation")} <strong>{dioramaPlacementPlan.diorama.cameraElevationDeg}°</strong> ·{" "}
              {bt("방위각", "Azimuth")} <strong>{dioramaPlacementPlan.diorama.cameraAzimuthDeg}°</strong> ·{" "}
              {bt("소품 면적", "Prop area")} <strong>{dioramaPlacementPlan.totalFootprintAreaSqMeters}㎡</strong>
            </p>
            {dioramaPlacementPlan.mappedBg3dTemplateId === "corridor" && (
              <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                {bt("3D 배경에서 ‘복도’를 고르면 창과 교실 문이 있는 학교 복도를 바로 만들 수 있어요.",
                  "Choose Corridor in 3D backgrounds to build a school hallway with windows and classroom doors.")}
              </p>
            )}
            <div className="mt-2 rounded-lg border border-line bg-panel p-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              <strong className="text-fg">{bt("내 3D 파일 가져오기", "Import your own 3D file")}</strong>
              <p className="mt-1">{bt(
                "3D 장면의 모델 라이브러리에서 ‘3D 모델 및 연결 파일 가져오기’를 선택하세요. 사용 권한이 있는 GLB 파일을 열어 배경과 함께 배치할 수 있어요.",
                "Open the Model library in your 3D scene and choose Import 3D models and linked files. Pick a GLB you have permission to use and place it in your scene.",
              )}</p>
            </div>
          </div>
        </div>
      </details>

      <details
        name={accordionGroupName}
        data-testid="varco3d-details-vibe-pipeline-canonical"
        style={DEFERRED_CATALOG_CONTAINER_STYLE}
        className="rounded-xl border border-line/60 bg-card/90 px-3 py-2 shadow-[0px_2px_4px_-1px_rgba(0,0,0,0.28)]"
      >
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-fg">
          {bt("부품 고정 위치와 재질 작업 계획", "Part placement and material planning")}
        </summary>
        <div className="mt-2 grid min-w-0 grid-cols-1 gap-3 text-xs text-fg-2 [word-break:keep-all] md:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-2">
            <strong className="text-fg">{bt("가발 고정 위치 예시", "Suggested hair binding")}</strong>
            <span data-testid="varco3d-canonical-part-readout" className="[overflow-wrap:anywhere]">
              {wigPlan.label} · {wigPlan.binding.kind} · {wigPlan.binding.targetBone}
            </span>
            <span data-testid="varco3d-part-evidence">
              {bt("참고용 조합이에요. 파일과 이용 허락은 직접 확인해 주세요.",
                "This is a planning reference. Verify the file and permission before use.")}
            </span>
            <label className="flex min-w-0 flex-col gap-1">
              {bt("모델 준비 예시", "Model preparation examples")}
              <select
                data-testid="varco3d-preparation-select"
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-xs text-fg"
              >
                {STUDIO_ASSET3D_PREPARATION_PLANS.map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.labelKo}</option>
                ))}
              </select>
            </label>
            <span data-testid="varco3d-preparation-readout" aria-live="polite">
              {selectedPlan.operation} {selectedPlan.topology} {selectedPlan.polygonCount?.toLocaleString()}
            </span>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-medium text-fg">{bt("재질을 확인할 방향", "Texture review angles")}</span>
            <div className="flex flex-wrap gap-1">
              {MV12_FAMILIES.map((family) => (
                <button
                  key={family}
                  type="button"
                  data-testid={`varco3d-12view-family-${family}`}
                  aria-pressed={selected12ViewFamily === family}
                  onClick={() => setSelected12ViewFamily(family)}
                  className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                    selected12ViewFamily === family
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {MV12_FAMILY_LABELS[family]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="12-View 카메라 각도 선택">
              {STUDIO_ASSET3D_12VIEW_CAMERA_RING.map((ang) => (
                <button
                  key={ang}
                  type="button"
                  data-testid={`varco3d-12view-angle-${ang}`}
                  aria-pressed={selected12ViewAngle === ang}
                  onClick={() => setSelected12ViewAngle(ang)}
                  className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs [word-break:keep-all] ${
                    selected12ViewAngle === ang
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {ang}
                </button>
              ))}
            </div>
            <span data-testid="varco3d-12view-stage-readout" aria-live="polite" className="text-fg-2 [overflow-wrap:anywhere]">
              {bt("방향", "View")} #{texturePlan.ringIndex + 1} · {texturePlan.angle} · {MV12_FAMILY_LABELS[texturePlan.mapFamily]}
            </span>
            <p className="leading-relaxed">{bt("선택한 방향과 재질은 촬영 계획에만 사용해요. 이미지를 생성하거나 내려받지 않아요.",
              "The view and texture are for planning. No images are generated or downloaded.")}</p>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <label className="flex min-w-0 flex-col gap-1">
              {bt("작업 유형 참고", "Operation reference")}
              <select
                data-testid="varco3d-point-policy-select"
                value={selectedPolicyKey}
                onChange={(e) => setSelectedPolicyKey(e.target.value)}
                className="min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-xs text-fg"
              >
                {STUDIO_ASSET3D_POINT_POLICIES.map((policy) => (
                  <option key={policy.targetKey} value={policy.targetKey}>{policy.labelKo}</option>
                ))}
              </select>
            </label>
            <span data-testid="varco3d-operation-readout" className="[overflow-wrap:anywhere]">{selectedPolicyKey}</span>
            <p className="leading-relaxed">{bt("목록에서 선택해도 외부 작업을 요청하거나 결제하지 않아요. 실제 요금과 사용 조건은 해당 서비스에서 확인하세요.",
              "Selecting an operation does not place an order or charge your account. Check prices and usage terms with your provider.")}</p>
          </div>
        </div>
      </details>

      <StudioAsset3dFullPlatformDeck accordionGroupName={accordionGroupName} />
    </>
  );
}
