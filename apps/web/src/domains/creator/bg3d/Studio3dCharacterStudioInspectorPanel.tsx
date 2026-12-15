import { useMemo, useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  computeTdCameraCompositionTransform, createDefaultTdBodyBoneValues, setTdEyeGazeDirection,
  TD_BONE_SLIDER_SPECS, TD_CAMERA_ANGLE_SPECS,
  TD_CAMERA_LENS_SPECS, TD_CAMERA_POSITION_SPECS, TD_GAZE_GRID_3X3,
  TD_SHOT_SIZE_SPECS, TD_STYLE_PART_CATEGORIES,
  type TdCameraAnglePreset, type TdCameraLensPreset, type TdCameraPositionPreset,
  type TdFacialExpressionState, type TdShotSizePreset,
} from "../scene-3d/studio-3d-character-studio-suite";
import { PRIMITIVE_DEFS, type BgPrimitive, type BgPrimitiveKind } from "../workspace/background-3d-metadata";
import {
  buildStudioCharacterComposition, createStudioCharacterCompositionDraft,
  createStudioCharacterPrimitive, parseStudioCharacterCompositionDraft,
  resolveStudioCharacterCamera, type StudioCharacterCompositionDraft,
} from "./studio-bg3d-character-composition";
import {
  buildParametricBackgroundKitbashPrimitives, KITBASH_BACKGROUND_ARCHETYPES,
} from "./studio-bg3d-kitbash-character-modeler";
import { Bg3dCharacterEditorLink } from "./Bg3dCharacterHandoffNotice";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";

export interface Studio3dCharacterStudioInspectorPanelProps {
  readonly disabled?: boolean;
  readonly bookmarkScope?: string;
  readonly onInsertScenePrimitives?: StudioBg3dInsertScenePrimitives;
  readonly onApplySceneCamera?: (camera: StudioBg3dCameraSettings, labelKo: string) => boolean;
  readonly baseCamera?: StudioBg3dCameraSettings;
  readonly onStatusChange?: (summary: string) => void;
}

type InspectorTab = "body21" | "style" | "action" | "expression" | "camera23" | "assetStore";
interface CompositionPreset { readonly id: string; readonly name: string; readonly draft: StudioCharacterCompositionDraft }
const presetKey = (scope: string) => `toonstudio.character-composition-presets:${encodeURIComponent(scope)}`;
const controlClass = "min-h-11 rounded-lg border border-line bg-field px-2 text-xs text-fg disabled:opacity-50";
const buttonClass = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50";

function readPresets(scope?: string): { presets: readonly CompositionPreset[]; failed: boolean } {
  if (!scope || typeof window === "undefined") return { presets: [], failed: false };
  try {
    const raw = window.localStorage.getItem(presetKey(scope));
    if (!raw) return { presets: [], failed: false };
    if (raw.length > 200_000) return { presets: [], failed: true };
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || values.length > 20) return { presets: [], failed: true };
    const presets: CompositionPreset[] = [];
    for (const value of values) {
      if (!value || typeof value !== "object" || !("id" in value) || !("name" in value) || !("draft" in value)) return { presets: [], failed: true };
      const draft = parseStudioCharacterCompositionDraft(value.draft);
      if (!draft || typeof value.id !== "string" || !value.id || value.id.length > 100 || typeof value.name !== "string" || !value.name.trim() || value.name.length > 80 || presets.some((item) => item.id === value.id)) return { presets: [], failed: true };
      presets.push({ id: value.id, name: value.name, draft });
    }
    return { presets, failed: false };
  } catch { return { presets: [], failed: true }; }
}

function ChoiceSelect<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: readonly { id: T; label: string }[];
  onChange: (value: T) => void; disabled: boolean;
}) {
  return <label className="flex flex-col gap-1 text-fg-2"><span>{label}</span>
    <select value={value} disabled={disabled} className={controlClass} onChange={(event) => {
      const selected = options.find((option) => option.id === event.target.value);
      if (selected) onChange(selected.id);
    }}>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
  </label>;
}

/** 배치 전 설정은 로컬 초안이며, 확정 동작은 기존 장면 명령을 통과한다. */
export function Studio3dCharacterStudioInspectorPanel(props: Studio3dCharacterStudioInspectorPanelProps): ReactElement {
  return <CharacterInspectorContent key={props.bookmarkScope ?? "session"} {...props} />;
}

function CharacterInspectorContent({ disabled = false, bookmarkScope, onInsertScenePrimitives, onApplySceneCamera, baseCamera, onStatusChange }: Studio3dCharacterStudioInspectorPanelProps): ReactElement {
  const bt = useBilingual("studio-character-composition");
  const [tab, setTab] = useState<InspectorTab>("body21");
  const [draft, setDraft] = useState(createStudioCharacterCompositionDraft);
  const [boneGroup, setBoneGroup] = useState("상체");
  const [shotSize, setShotSize] = useState<TdShotSizePreset>("BustShot");
  const [angle, setAngle] = useState<TdCameraAnglePreset>("EyeLevelAngle");
  const [position, setPosition] = useState<TdCameraPositionPreset>("FrontLeft");
  const [lens, setLens] = useState<TdCameraLensPreset>("Standard");
  const [primitive, setPrimitive] = useState<BgPrimitiveKind>("box");
  const [presetStore, setPresetStore] = useState(() => readPresets(bookmarkScope));
  const [presetName, setPresetName] = useState("");
  const [status, setStatus] = useState("");
  const parts = useMemo(() => buildStudioCharacterComposition(draft), [draft]);
  const camera = useMemo(() => computeTdCameraCompositionTransform({ shotSize, angle, position, lens }), [shotSize, angle, position, lens]);
  const report = (message: string) => { setStatus(message); onStatusChange?.(message); };
  const insert = (primitives: readonly BgPrimitive[], label: string) => {
    if (disabled || !onInsertScenePrimitives) return;
    try {
      const accepted = onInsertScenePrimitives(primitives, label);
      report(accepted ? bt(`${label} · 장면에 배치했습니다.`, `${label} was added to the scene.`) : bt("장면이 변경되지 않았습니다. 편집 가능 상태를 확인해 주세요.", "The scene was not changed. Check whether editing is available."));
    } catch { report(bt("장면 배치에 실패했습니다. 설정은 유지됩니다.", "Could not add the objects. Your settings are preserved.")); }
  };
  const setExpression = (patch: Partial<TdFacialExpressionState>) => setDraft((previous) => ({ ...previous, expression: { ...previous.expression, ...patch } }));
  const savePresets = (presets: readonly CompositionPreset[]) => {
    try {
      if (disabled || presetStore.failed) return;
      const raw = JSON.stringify(presets);
      if (presets.length > 20 || raw.length > 200_000) throw new Error("북마크 보관 한도를 넘었습니다.");
      if (bookmarkScope) {
        const key = presetKey(bookmarkScope);
        window.localStorage.setItem(key, raw);
        if (window.localStorage.getItem(key) !== raw) throw new Error("북마크 저장 결과를 확인하지 못했습니다.");
      }
      setPresetStore({ presets, failed: false });
      report(bookmarkScope ? bt("이 문서의 캐릭터 설정을 브라우저에 저장했습니다.", "Character settings for this document were saved in this browser.") : bt("현재 패널에서만 유지됩니다. 저장된 문서를 연 뒤 북마크를 다시 저장하세요.", "Settings stay in this panel only. Open a saved document and save the bookmark again."));
    } catch { report(bt("북마크 저장을 확인하지 못했습니다. 현재 목록과 설정은 유지됩니다.", "Bookmark saving could not be verified. Your current list and settings are preserved.")); }
  };
  const tabs: readonly { id: InspectorTab; ko: string; en: string; testId?: string }[] = [
    { id: "body21", ko: "체형 21항목", en: "21 body controls", testId: "td-body-21-bones-tab" },
    { id: "style", ko: "스타일", en: "Style" }, { id: "action", ko: "포즈·소품", en: "Pose & props" },
    { id: "expression", ko: "비대칭·시선", en: "Asymmetry & gaze", testId: "td-asymmetric-expression-tab" },
    { id: "camera23", ko: "23종 카메라", en: "23 camera presets", testId: "td-camera-23-presets-tab" },
    { id: "assetStore", ko: "도형·배경", en: "Primitives & backgrounds", testId: "td-3d-asset-store-tab" },
  ];

  return <section aria-label={bt("3D 캐릭터 정밀 인스펙터", "3D character inspector")} data-testid="tooning-3d-studio-inspector-panel" className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-card/70 p-3 text-xs text-fg [word-break:keep-all]">
    <h3 className="font-bold">{bt("캐릭터 조형 · 카메라 · 소재", "Character composition, camera and assets")}</h3>
    <p className="leading-relaxed text-fg-3">{bt("체형·색상·포즈·표정 설정으로 배치용 마네킹을 만듭니다. 아래 배치 버튼을 누르면 실제 장면 오브젝트로 추가되며 장면의 저장·실행 취소를 사용합니다.", "Configure a mannequin for scene composition. The add button creates real scene objects using the scene’s save and undo commands.")}</p>
    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3" role="group" aria-label={bt("인스펙터 항목", "Inspector sections")}>
      {tabs.map((item) => <button type="button" key={item.id} data-testid={item.testId} aria-pressed={tab === item.id} className={`${buttonClass} ${tab === item.id ? "border-accent bg-accent/10 text-accent" : ""}`} onClick={() => setTab(item.id)}>{bt(item.ko, item.en)}</button>)}
    </div>

    {tab === "body21" && <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-1">{[{ ko: "머리·목", en: "Head & neck" }, { ko: "상체", en: "Torso" }, { ko: "팔·손", en: "Arms & hands" }, { ko: "하체·발", en: "Legs & feet" }].map((group) => <button key={group.ko} type="button" className={buttonClass} aria-pressed={boneGroup === group.ko} onClick={() => setBoneGroup(group.ko)}>{bt(group.ko, group.en)}</button>)}</div>
      {TD_BONE_SLIDER_SPECS.filter((spec) => spec.groupKo === boneGroup).map((spec) => <label key={spec.key} className="flex flex-col gap-1">
        <span className="flex justify-between"><span>{bt(spec.labelKo, spec.key.replace(/([A-Z])/g, " $1"))}</span><span aria-hidden="true" className="tabular-nums">{draft.body[spec.key]}</span></span>
        <input aria-label={bt(spec.labelKo, spec.key.replace(/([A-Z])/g, " $1"))} type="range" min={spec.min} max={spec.max} step={1} value={draft.body[spec.key]} disabled={disabled} onChange={(event) => setDraft((previous) => ({ ...previous, body: { ...previous.body, [spec.key]: Number(event.target.value) } }))} className="min-h-11 w-full accent-accent" />
      </label>)}
      <button type="button" disabled={disabled} className={buttonClass} onClick={() => setDraft((previous) => ({ ...previous, body: createDefaultTdBodyBoneValues() }))}>{bt("체형 초기화", "Reset body")}</button>
    </div>}

    {tab === "style" && <div className="flex flex-col gap-3">
      <ChoiceSelect label={bt("헤어 모양", "Hair shape")} value={draft.model.hair} disabled={disabled} options={[
        { id: "short-layered", label: bt("짧은 레이어", "Short layers") }, { id: "long-flowing", label: bt("긴 머리", "Long hair") }, { id: "high-ponytail", label: bt("포니테일", "Ponytail") }, { id: "hooded-cloak", label: bt("후드", "Hood") },
      ]} onChange={(hair) => setDraft((previous) => ({ ...previous, model: { ...previous.model, hair } }))} />
      <ChoiceSelect label={bt("의상 모양", "Outfit shape")} value={draft.model.outfit} disabled={disabled} options={[
        { id: "school-blazer", label: bt("교복", "School blazer") }, { id: "noir-longcoat", label: bt("긴 코트", "Long coat") }, { id: "knight-pauldrons", label: bt("기사 갑옷", "Knight armor") }, { id: "street-hoodie", label: bt("후드티", "Hoodie") },
      ]} onChange={(outfit) => setDraft((previous) => ({ ...previous, model: { ...previous.model, outfit } }))} />
      <div className="grid grid-cols-2 gap-2">{TD_STYLE_PART_CATEGORIES.map((slot) => {
        const label = slot.type === "HairSide" ? bt("눈썹", "Eyebrows") : bt(slot.labelKo, slot.type.replace(/([A-Z])/g, " $1").trim());
        const hasPart = slot.type === "HairBack"
          ? draft.model.hair === "long-flowing" || draft.model.hair === "high-ponytail"
          : slot.type !== "SetOutfit" || draft.model.outfit === "noir-longcoat" || draft.model.outfit === "knight-pauldrons";
        return <label key={slot.type} className={`flex items-center justify-between gap-2 ${hasPart ? "" : "text-fg-3"}`}>
          <span>{label}</span><input type="color" aria-label={bt(`${label} 색상`, `${label} color`)} disabled={disabled || !hasPart} value={draft.style.find((part) => part.partType === slot.type)?.mainColorHex ?? "#334155"} className="h-11 w-12 rounded border border-line disabled:opacity-50" onChange={(event) => {
            if (disabled || !hasPart) return;
            setDraft((previous) => ({ ...previous, style: previous.style.map((part) => part.partType === slot.type ? { ...part, mainColorHex: event.target.value } : part) }));
          }} />
        </label>;
      })}</div>
      <p className="text-fg-3">{bt("뒷머리는 긴 머리·포니테일에서, 세트 의상은 긴 코트·갑옷에서 색상을 바꿀 수 있습니다.", "Back-hair color is available for long hair and ponytails. Set-outfit color is available for long coats and armor.")}</p>
    </div>}

    {tab === "action" && <div className="flex flex-col gap-3">
      <ChoiceSelect label={bt("배치 포즈", "Composition pose")} value={draft.model.pose} disabled={disabled} options={[
        { id: "contrapposto-idle", label: bt("서 있기", "Standing") }, { id: "sword-guard", label: bt("검 방어", "Sword guard") }, { id: "action-dash", label: bt("달리기", "Dash") }, { id: "heroic-landing", label: bt("착지", "Landing") }, { id: "desk-seated", label: bt("앉기", "Seated") },
      ]} onChange={(pose) => setDraft((previous) => ({ ...previous, model: { ...previous.model, pose } }))} />
      <ChoiceSelect label={bt("손 소품", "Hand prop")} value={draft.model.handProp} disabled={disabled} options={[
        { id: "none", label: bt("없음", "None") }, { id: "rune-greatsword", label: bt("대검", "Greatsword") }, { id: "arcane-staff", label: bt("지팡이", "Staff") }, { id: "smartphone", label: bt("스마트폰", "Phone") }, { id: "grimoire-book", label: bt("책", "Book") },
      ]} onChange={(handProp) => setDraft((previous) => ({ ...previous, model: { ...previous.model, handProp } }))} />
      <p className="text-fg-3">{bt("이 패널은 정지된 조형 오브젝트를 만듭니다. 리그 포즈와 모션 편집은 캐릭터 편집기에서 진행하세요.", "This panel builds static geometry. Edit rig poses and motion in the character editor.")}</p>
      <Bg3dCharacterEditorLink className={`${buttonClass} justify-center`}>{bt("3D 캐릭터 열기", "Open 3D Character")}</Bg3dCharacterEditorLink>
    </div>}

    {tab === "expression" && <div className="flex flex-col gap-3">
      <p className="text-fg-3">{bt("마네킹의 눈·눈썹·입 도형과 시선을 조절합니다.", "Adjust the mannequin’s eye, eyebrow and mouth geometry and gaze.")}</p>
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.expression.isAsymmetric} disabled={disabled} onChange={(event) => setDraft((previous) => ({ ...previous, expression: event.target.checked ? { ...previous.expression, isAsymmetric: true } : { ...previous.expression, isAsymmetric: false, rightEyeIntensity: previous.expression.leftEyeIntensity, rightEyebrowIntensity: previous.expression.leftEyebrowIntensity } }))} />{bt("좌우 비대칭", "Asymmetric face")}</label>
      {([
        { key: "leftEyebrowIntensity", ko: "왼쪽 눈썹 올리기", en: "Left eyebrow lift" }, { key: "rightEyebrowIntensity", ko: "오른쪽 눈썹 올리기", en: "Right eyebrow lift" },
        { key: "leftEyeIntensity", ko: "왼쪽 눈 감기", en: "Left eye closure" }, { key: "rightEyeIntensity", ko: "오른쪽 눈 감기", en: "Right eye closure" }, { key: "mouthIntensity", ko: "입 벌리기", en: "Mouth opening" },
      ] as const).filter((region) => draft.expression.isAsymmetric || !region.key.startsWith("right")).map((region) => <label key={region.key} className="flex flex-col gap-1"><span>{bt(region.ko, region.en)} · {draft.expression[region.key]}</span><input type="range" min={0} max={100} disabled={disabled} value={draft.expression[region.key]} aria-label={bt(region.ko, region.en)} onChange={(event) => setExpression({ [region.key]: Number(event.target.value) })} className="min-h-11 w-full accent-accent" /></label>)}
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" disabled={disabled} checked={draft.expression.isDirectionLink} onChange={(event) => setExpression({ isDirectionLink: event.target.checked, rightEyeGaze: event.target.checked ? draft.expression.leftEyeGaze : draft.expression.rightEyeGaze })} />{bt("양쪽 시선 연결", "Link eye directions")}</label>
      {(["left", "right"] as const).filter((side) => side === "left" || !draft.expression.isDirectionLink).map((side) => <fieldset key={side}><legend className="mb-1">{side === "left" ? bt("왼눈 시선", "Left eye gaze") : bt("오른눈 시선", "Right eye gaze")}</legend><div className="grid grid-cols-3 gap-1">{TD_GAZE_GRID_3X3.map((gaze) => <button key={gaze.direction} type="button" className={buttonClass} disabled={disabled} aria-pressed={(side === "left" ? draft.expression.leftEyeGaze : draft.expression.rightEyeGaze) === gaze.direction} onClick={() => setDraft((previous) => ({ ...previous, expression: setTdEyeGazeDirection(previous.expression, side, gaze.direction) }))}>{bt(gaze.labelKo, gaze.direction)}</button>)}</div></fieldset>)}
    </div>}

    {tab === "camera23" && <div className="flex flex-col gap-3">
      <p className="text-fg-3">{bt("장면 원점의 캐릭터를 기준으로 구도를 적용합니다. 이동한 캐릭터는 뷰포트에서 구도를 조정하세요.", "Frame a character at the scene origin. Adjust framing in the viewport for moved characters.")}</p>
      <ChoiceSelect label={bt("샷 크기", "Shot size")} value={shotSize} disabled={disabled} options={TD_SHOT_SIZE_SPECS.map((item) => ({ id: item.id, label: bt(item.labelKo, item.id) }))} onChange={setShotSize} />
      <ChoiceSelect label={bt("카메라 높이", "Camera angle")} value={angle} disabled={disabled} options={TD_CAMERA_ANGLE_SPECS.map((item) => ({ id: item.id, label: bt(item.labelKo, item.id) }))} onChange={setAngle} />
      <ChoiceSelect label={bt("카메라 방향", "Camera direction")} value={position} disabled={disabled} options={TD_CAMERA_POSITION_SPECS.map((item) => ({ id: item.id, label: bt(item.labelKo, item.id) }))} onChange={setPosition} />
      <ChoiceSelect label={bt("렌즈", "Lens")} value={lens} disabled={disabled} options={TD_CAMERA_LENS_SPECS.map((item) => ({ id: item.id, label: bt(item.labelKo, item.id) }))} onChange={setLens} />
      <button type="button" disabled={disabled || !onApplySceneCamera} className={buttonClass} onClick={() => {
        if (disabled || !onApplySceneCamera) return;
        try { report(onApplySceneCamera(resolveStudioCharacterCamera(camera, baseCamera), bt("캐릭터 카메라 구도", "Character camera composition")) ? bt("카메라 구도를 장면에 적용했습니다.", "Camera composition was applied to the scene.") : bt("카메라를 변경하지 못했습니다.", "The camera was not changed.")); }
        catch { report(bt("카메라 구도 적용에 실패했습니다.", "Could not apply the camera composition.")); }
      }}>{bt("장면 카메라에 적용", "Apply to scene camera")} · {camera.fovDeg}°</button>
      {!onApplySceneCamera && <p className="text-fg-3">{bt("3D 장면을 열면 카메라를 적용할 수 있습니다.", "Open a 3D scene to apply a camera.")}</p>}
    </div>}

    {tab === "assetStore" && <div className="flex flex-col gap-3">
      <p className="text-fg-3">{bt("프로젝트에 포함된 도형과 배경 모듈을 실제 장면에 추가합니다.", "Add built-in primitives and background modules to the scene.")}</p>
      <ChoiceSelect label={bt("기본 도형", "Primitive")} value={primitive} disabled={disabled} options={Object.entries(PRIMITIVE_DEFS).flatMap(([id, definition]) => {
        const kinds: readonly BgPrimitiveKind[] = ["box", "cylinder", "plane", "sphere", "hemisphere", "cone", "pyramid", "triangularPrism", "hexPrism", "torus", "tube", "ring", "capsule"];
        const kind = kinds.find((value) => value === id); return kind ? [{ id: kind, label: bt(definition.label, id) }] : [];
      })} onChange={setPrimitive} />
      <button type="button" disabled={disabled || !onInsertScenePrimitives} className={buttonClass} onClick={() => insert([createStudioCharacterPrimitive(primitive)], bt("기본 도형", "Primitive"))}>{bt("도형 배치", "Add primitive")}</button>
      {KITBASH_BACKGROUND_ARCHETYPES.map((asset) => <button key={asset.id} type="button" disabled={disabled || !onInsertScenePrimitives} className={`${buttonClass} text-left`} onClick={() => {
        const result = buildParametricBackgroundKitbashPrimitives({ archetype: asset.id, bayCount: 3, floorCount: 2, detailDensity: "rich", bevelTrimAccent: true, paletteMood: "daylight-warm" });
        insert(result.primitives, result.labelKo);
      }}>{bt(asset.labelKo, asset.id.replaceAll("-", " "))}</button>)}
    </div>}

    {tab !== "camera23" && tab !== "assetStore" && <button type="button" disabled={disabled || !onInsertScenePrimitives} data-testid="character-composition-insert" className={`${buttonClass} border-accent bg-accent/10 text-accent`} onClick={() => insert(parts, bt("캐릭터 조형 마네킹", "Character composition mannequin"))}>{bt("현재 설정으로 새 마네킹 배치", "Add a mannequin with these settings")} · {parts.length}</button>}
    {!onInsertScenePrimitives && <p className="text-fg-3">{bt("3D 장면을 열면 설정한 오브젝트를 배치할 수 있습니다.", "Open a 3D scene to add the configured objects.")}</p>}

    <details className="rounded-lg border border-line p-2"><summary className="min-h-11 cursor-pointer font-semibold">{bt("캐릭터 설정 북마크", "Character setting bookmarks")} · {presetStore.presets.length}/20</summary>
      <p className="mb-2 text-fg-3">{bt("배치 전 설정을 현재 문서별로 보관합니다. 저장되지 않은 문서는 패널을 닫으면 북마크가 사라집니다. 장면과 카메라는 장면 저장을 사용하세요.", "Bookmarks belong to the current document. For unsaved documents they last only while this panel is open. Save scenes and cameras with the scene controls.")}</p>
      {presetStore.failed && <p role="alert" className="mb-2 text-fg-2">{bt("기존 북마크를 읽지 못했습니다. 데이터 덮어쓰기를 막기 위해 저장을 중지했습니다.", "Bookmarks could not be read. Saving is blocked to prevent overwriting them.")}</p>}
      <div className="flex flex-wrap gap-2"><input value={presetName} maxLength={80} disabled={disabled} aria-label={bt("북마크 이름", "Bookmark name")} className={`${controlClass} min-w-0 flex-1`} onChange={(event) => setPresetName(event.target.value)} placeholder={bt("캐릭터 설정 이름", "Setting name")} /><button type="button" disabled={disabled || presetStore.failed || presetStore.presets.length >= 20 || !presetName.trim()} className={buttonClass} onClick={() => { savePresets([...presetStore.presets, { id: crypto.randomUUID(), name: presetName.trim(), draft }]); }}>{bt("북마크 저장", "Save bookmark")}</button></div>
      {presetStore.presets.map((preset) => <div key={preset.id} className="mt-2 flex items-center gap-2"><span className="min-w-0 flex-1 break-words">{preset.name}</span><button type="button" disabled={disabled} className={buttonClass} onClick={() => { setDraft(preset.draft); report(bt("북마크 설정을 불러왔습니다. 배치 버튼으로 장면에 추가하세요.", "Bookmark settings loaded. Use the add button to insert them.")); }}>{bt("불러오기", "Load")}</button><button type="button" disabled={disabled} className={buttonClass} aria-label={bt(`${preset.name} 북마크 삭제`, `Delete ${preset.name} bookmark`)} onClick={() => savePresets(presetStore.presets.filter((item) => item.id !== preset.id))}>{bt("삭제", "Delete")}</button></div>)}
    </details>
    {status && <p role="status" aria-live="polite" className="rounded-lg bg-raised p-2 text-fg-2">{status}</p>}
  </section>;
}
