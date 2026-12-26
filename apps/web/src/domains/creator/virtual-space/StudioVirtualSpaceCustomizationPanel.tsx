import { Compass, Trash2, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  STUDIO_VIRTUAL_ACCESSORY_KEYS,
  STUDIO_VIRTUAL_AURA_KEYS,
  STUDIO_VIRTUAL_DECOR_FRAME,
  STUDIO_VIRTUAL_DECOR_TYPES,
  STUDIO_VIRTUAL_NAMEPLATE_KEYS,
  STUDIO_VIRTUAL_TRAIL_KEYS,
  addStudioVirtualDecoration,
  removeStudioVirtualDecoration,
  studioVirtualDecorationPreset,
  type StudioVirtualCharacterCustomization,
  type StudioVirtualDecorationState,
  type StudioVirtualDecorPresetKey,
} from "./studio-virtual-space-customization";
import {
  STUDIO_VIRTUAL_SPACE_NICKNAME_MAX_GRAPHEMES,
  normalizeStudioVirtualSpaceNickname,
} from "./studio-virtual-space-entry-preference";
import type { StudioVirtualSpacePoint } from "./studio-virtual-space-model";
import { STUDIO_TOWN_DISTRICT_IDS, studioTownDistrictPresentation, type StudioTownDistrictId } from "./studio-virtual-space-town-layout";
import type { StudioVirtualSpaceWorldManifest } from "./studio-virtual-space-world-manifest";
import { StudioVirtualSpaceCustomFurniturePicker } from "./StudioVirtualSpaceCustomFurniturePicker";
import { addStudioVirtualDecorationSafely, studioVirtualDecorationNavigationWorld, studioVirtualDecorationPresetForWorld, type StudioDecorationLayoutResult } from "./studio-virtual-space-decoration-layout";
import { studioWorldCanOccupy } from "./studio-virtual-space-world-pathfinding";
import { StudioVirtualSpaceDecorationEditor } from "./StudioVirtualSpaceDecorationEditor";
import { StudioVirtualSpacePlacedFixturePanel } from "./StudioVirtualSpacePlacedFixturePanel";
import type { StudioBuildPlacementRequest } from "./studio-virtual-space-build-mode";
import type { StudioBuildPlacementPanelBinding } from "./studio-virtual-space-build-placement";
import { StudioVirtualSpaceTileEffectEditor } from "./StudioVirtualSpaceTileEffectEditor";
import type { StudioTileEffectDefinition } from "./studio-virtual-space-tile-effects";
import { DEFAULT_STUDIO_VIRTUAL_ART_STYLE, type StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";
import { studioSpaceTheme, type StudioSpaceThemeKey } from "./studio-virtual-space-theme";
import { StudioVirtualSpaceThemePicker } from "./StudioVirtualSpaceThemePicker";
import { StudioVirtualExperienceArtPreview } from "./StudioVirtualExperienceArtPreview";
import { STUDIO_VIRTUAL_CHARACTER_PRESETS } from "./studio-virtual-space-customization";
import type { StudioSpaceEmoteId } from "./studio-virtual-space-emote-catalog";
import { StudioVirtualSpaceSceneSnapshotSection } from "./StudioVirtualSpaceSceneSnapshotSection";
import type { StudioVirtualSceneSnapshotBinding } from "./studio-virtual-space-scene-snapshot";
import "./studio-virtual-space-decoration-editor.css";

const ACCESSORY_LABELS = {
  none: ["없음", "None"],
  headset: ["통화 헤드셋", "Headset"],
  beret: ["작가 베레모", "Beret"],
  star: ["별 핀", "Star pin"],
  glasses: ["편집 안경", "Glasses"],
  crown: ["MVP 왕관", "MVP crown"],
  "cat-ears": ["네온 귀", "Neon ears"],
  halo: ["검수 헤일로", "Halo ring"],
  "flower-crown": ["웰니스 화관", "Flower wreath"],
  "vr-visor": ["3D 바이저", "3D visor"],
  "pen-wing": ["펜촉 날개", "Stylus wing"],
  sprout: ["리프레시 새싹", "Sprout"],
  "coffee-cup": ["아틀리에 커피잔", "Coffee mug"],
  "deadline-fire": ["크런치 불꽃", "Crunch fire"],
  "music-beam": ["사운드 웨이브", "Sound beam"],
  "angel-wings": ["수호천사 날개", "Angel wings"],
} as const;
const AURA_LABELS = {
  none: ["없음", "None"],
  sparkle: ["스타라이트", "Starlight"],
  focus: ["집중 딥워크", "Focus aura"],
  neon: ["사이버 네온", "Neon"],
  aurora: ["오로라 파동", "Aurora"],
  prism: ["프리즘 검수", "Prism"],
  flame: ["마감 불꽃", "Flame"],
  lotus: ["요가 연꽃", "Lotus"],
} as const;
const TRAIL_LABELS = {
  none: ["없음", "None"],
  petal: ["꽃잎", "Petals"],
  star: ["별빛", "Stars"],
  pixel: ["픽셀", "Pixels"],
  "music-note": ["음표 리듬", "Music notes"],
  "ink-drop": ["만년필 잉크", "Ink drops"],
  rainbow: ["무지개 프리즘", "Rainbow"],
  leaf: ["초록 잎사귀", "Leaves"],
} as const;
const NAMEPLATE_LABELS = {
  violet: ["보라", "Violet"],
  rose: ["로즈", "Rose"],
  sky: ["하늘", "Sky"],
  amber: ["앰버", "Amber"],
  emerald: ["에메랄드", "Emerald"],
  cyber: ["사이버 시안", "Cyber"],
  gold: ["로열 골드", "Gold"],
  obsidian: ["옵시디언", "Obsidian"],
} as const;
const CORE_STUDIO_ACCESSORY_KEYS = [
  "none",
  "headset",
  "beret",
  "glasses",
  "coffee-cup",
  "pen-wing",
  "sprout",
] as const;
const WELLNESS_MOTION_ACTIONS: ReadonlyArray<{
  readonly id: StudioSpaceEmoteId;
  readonly icon: string;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "neck-stretch", icon: "💆", labelKo: "목·어깨 풀기", labelEn: "Neck stretch" },
  { id: "calisthenics", icon: "🤸", labelKo: "아침 체조", labelEn: "Morning stretch" },
  { id: "yoga", icon: "🧘", labelKo: "요가 명상", labelEn: "Yoga flow" },
  { id: "cheers", icon: "🥂", labelKo: "마감 건배", labelEn: "Deadline cheers" },
];
const PRESET_LABELS: Readonly<Record<StudioVirtualDecorPresetKey, readonly [string, string]>> = {
  minimal: ["미니멀", "Minimal"], "creator-garden": ["창작 정원", "Creator garden"],
  festival: ["페스티벌", "Festival"], "night-market": ["야시장", "Night market"],
};
const DISTRICT_LABELS = {
  "archive-grove": ["아카이브 숲", "Archive Grove"], "story-terrace": ["스토리 테라스", "Story Terrace"],
  "production-heights": ["프로덕션 하이츠", "Production Heights"], "atelier-gardens": ["아틀리에 정원", "Atelier Gardens"],
  "review-falls": ["리뷰 폭포", "Review Falls"], "commons-market": ["커먼즈 마켓", "Commons Market"],
  "sky-port": ["스카이 포트", "Sky Port"],
} as const;
const PRESENTATION_LABELS = {
  minimal: ["미니멀", "Minimal"], decorated: ["데코레이션", "Decorated"], festival: ["페스티벌", "Festival"],
} as const;
const DISTRICT_PREVIEW_URL = "/assets/virtual-studio/living-town-v6/sky-island/district-preview-sheet.webp";
const DECOR_LABELS = {
  tree: ["나무", "Tree"], "flower-bed": ["화단", "Flower bed"], bench: ["벤치", "Bench"],
  lamp: ["조명", "Lamp"], banner: ["배너", "Banner"], "market-stall": ["마켓 부스", "Market stall"],
  fountain: ["분수", "Fountain"], portal: ["포털", "Portal"], rug: ["러그", "Rug"],
  sign: ["안내판", "Sign"], parasol: ["파라솔", "Parasol"], pet: ["고양이", "Cat"],
  "drawing-desk": ["드로잉 데스크", "Drawing desk"], bookshelf: ["책장", "Bookshelf"],
  "review-board": ["원고 리뷰 보드", "Review board"], sofa: ["소파", "Sofa"],
  custom: ["내 가구", "My furniture"],
} as const;

export function StudioVirtualSpaceCustomizationPanel({
  stageKind, nickname, character, decorations, selfPoint, onNickname, onCharacter, onDecorations, onSelectDistrict, world, artStyle = DEFAULT_STUDIO_VIRTUAL_ART_STYLE,
  spaceTheme, onSpaceThemeChange, tileEffects, onTileEffectsChange, placedFixtureRequests, onPlacedFixtureRequests, directPlacement, onTriggerEmote,
  sceneSnapshotBinding, fallbackHour, decorationSyncEnabled = false, decorationSyncStatus, onRecoverDecorations,
}: {
  readonly stageKind?: StudioVirtualStageKind;
  readonly artStyle?: StudioVirtualArtStyleKey;
  readonly spaceTheme?: StudioSpaceThemeKey;
  readonly onSpaceThemeChange?: (theme: StudioSpaceThemeKey) => void;
  readonly nickname: string;
  readonly character: StudioVirtualCharacterCustomization;
  readonly decorations: StudioVirtualDecorationState;
  readonly decorationSyncEnabled?: boolean;
  readonly decorationSyncStatus?: "local" | "conflict" | "device-error" | null;
  readonly onRecoverDecorations?: (choice: "retry" | "device" | "server") => void;
  readonly selfPoint: StudioVirtualSpacePoint;
  readonly onNickname: (nickname: string) => void;
  readonly onCharacter: (value: StudioVirtualCharacterCustomization) => void;
  readonly onDecorations: (value: StudioVirtualDecorationState) => void;
  readonly onSelectDistrict?: (district: StudioTownDistrictId) => void;
  readonly world?: StudioVirtualSpaceWorldManifest;
  /** 타일 이펙트 배치(포털·사일런트 구역·인월드 앱 등). 페이지가 소유하고 저장한다. */
  readonly tileEffects?: readonly StudioTileEffectDefinition[];
  readonly onTileEffectsChange?: (effects: readonly StudioTileEffectDefinition[]) => void;
  /** 빌드 모드로 배치한 상태 가구 요청. 페이지가 소유하고 이 브라우저에 저장한다. */
  readonly placedFixtureRequests?: readonly StudioBuildPlacementRequest[];
  readonly onPlacedFixtureRequests?: (requests: readonly StudioBuildPlacementRequest[]) => void;
  /** 지도 직접 배치 세션 바인딩. 배치 패널로 그대로 전달된다. */
  readonly directPlacement?: StudioBuildPlacementPanelBinding;
  /** 오피스 웰니스·댄스 모션을 즉시 실행하는 콜백. */
  readonly onTriggerEmote?: (emoteId: StudioSpaceEmoteId) => void;
  /** 재배치 전 카메라·조명·가구 통합 스냅샷 바인딩. */
  readonly sceneSnapshotBinding?: StudioVirtualSceneSnapshotBinding;
  readonly fallbackHour?: number;
}) {
  const bt = useBilingual("StudioVirtualSpaceCustomizationPanel");
  const isOffice2d = stageKind === "office2d";
  const [nicknameDraft, setNicknameDraft] = useState(nickname);
  useEffect(() => setNicknameDraft(nickname), [nickname]);
  const normalizedNickname = normalizeStudioVirtualSpaceNickname(nicknameDraft);
  const patchCharacter = (patch: Partial<StudioVirtualCharacterCustomization>) => onCharacter({ ...character, ...patch });
  const activeTheme = spaceTheme ? studioSpaceTheme(spaceTheme) : null;
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<{ past: StudioVirtualDecorationState[]; future: StudioVirtualDecorationState[] }>({ past: [], future: [] });
  const accepted = useRef(decorations);
  const pendingSnapshotBeforeRef = useRef<StudioVirtualDecorationState | null>(null);
  useEffect(() => {
    if (accepted.current !== decorations) {
      if (pendingSnapshotBeforeRef.current) {
        const before = pendingSnapshotBeforeRef.current;
        pendingSnapshotBeforeRef.current = null;
        setHistory((current) => ({ past: [...current.past.slice(-23), before], future: [] }));
      } else {
        setHistory({ past: [], future: [] });
      }
    }
    accepted.current = decorations;
  }, [decorations]);
  useEffect(() => { setHistory({ past: [], future: [] }); setNotice(""); }, [world]);
  const commit = (result: StudioDecorationLayoutResult) => {
    if (!result.ok) {
      setNotice(result.reason === "limit" ? bt("최대 36개까지 배치할 수 있어요. 기존 가구를 이동하거나 지워 주세요.", "You can place up to 36 objects. Move or remove an existing object.")
        : result.reason === "bounds" ? bt("가구 전체가 지도 안에 들어오도록 배치해 주세요.", "Keep the whole object inside the map.")
          : result.reason === "occupied" ? bt("다른 가구와 겹쳐요. 비어 있는 바닥을 선택해 주세요.", "Another object is in the way. Choose an empty floor area.")
            : bt("출입구·작업 자리·이동 동선을 비워 주세요. 기존 배치는 유지했어요.", "Keep entrances, work seats and walking routes clear. Your layout was preserved."));
      return;
    }
    if (result.state === decorations) return;
    const next = { ...result.state, revision: Math.max(decorations.revision + 1, result.state.revision) };
    setHistory((current) => ({ past: [...current.past.slice(-23), decorations], future: [] }));
    accepted.current = next;
    onDecorations(next);
    setNotice(bt("배치를 적용했어요. 실행 취소로 되돌릴 수 있어요.", "Layout applied. You can undo this change."));
  };
  const applyPresentationMeta = (
    patch: Partial<Pick<StudioVirtualDecorationState, "districtKey" | "presentationMode">>,
  ) => {
    const next: StudioVirtualDecorationState = {
      ...decorations,
      ...patch,
      revision: decorations.revision + 1,
    };
    accepted.current = next;
    setHistory((current) => ({
      past: current.past.map((entry) => ({ ...entry, ...patch })),
      future: current.future.map((entry) => ({ ...entry, ...patch })),
    }));
    onDecorations(next);
  };
  const restore = (direction: "undo" | "redo") => {
    const stack = direction === "undo" ? history.past : history.future, previous = stack.at(-1);
    if (!previous) return;
    const next = { ...previous, revision: decorations.revision + 1 };
    if (world && !studioWorldCanOccupy(studioVirtualDecorationNavigationWorld(world, next), selfPoint)) {
      setNotice(bt("현재 위치에 가구가 겹쳐 되돌리지 않았어요. 빈 곳으로 이동한 뒤 다시 시도해 주세요.", "The restored furniture would overlap your current position. Move to an empty spot, then try again."));
      return;
    }
    setHistory(direction === "undo" ? { past: history.past.slice(0, -1), future: [...history.future, decorations] }
      : { past: [...history.past, decorations], future: history.future.slice(0, -1) });
    accepted.current = next; onDecorations(next);
    setNotice(direction === "undo" ? bt("이전 배치로 되돌렸어요.", "Previous layout restored.") : bt("배치를 다시 적용했어요.", "Layout reapplied."));
  };
  const applyThemeHarmony = () => {
    if (!activeTheme) return;
    const harmony = activeTheme.recommendedCharacterCustomization;
    onCharacter({
      ...character,
      accessoryKey: harmony.accessory,
      auraKey: harmony.aura,
      trailKey: harmony.trail,
      nameplateKey: harmony.nameplate,
    });
    const presetKey = activeTheme.recommendedDecorPreset;
    commit(world ? studioVirtualDecorationPresetForWorld(presetKey, world, selfPoint)
      : { ok: true, state: studioVirtualDecorationPreset(presetKey) });
    setNotice(bt(`${activeTheme.labelKo} 테마에 맞춰 캐릭터 치장과 사무실 오브젝트를 조화롭게 배치했어요.`, `Applied ${activeTheme.labelEn} harmony for your character and studio layout.`));
  };
  const decorationSyncNotice = <>
    {decorationSyncStatus === "conflict" && <div>
      <p role="status">{bt("다른 기기에서 배치를 바꿨어요. 현재 보이는 배치는 이 기기의 편집본이에요.", "Another device changed the layout. You are viewing this device’s draft.")}</p>
      <button type="button" className="min-h-11" onClick={() => onRecoverDecorations?.("server")}>{bt("서버 배치 사용", "Use server layout")}</button>
      <button type="button" className="min-h-11" onClick={() => onRecoverDecorations?.("device")}>{bt("이 기기 배치로 저장", "Save this device’s layout")}</button>
    </div>}
    {decorationSyncStatus === "device-error" && <div role="status">
      <p>{bt("현재 배치를 이 기기에 저장하지 못했어요.", "The current layout could not be saved on this device.")}</p>
      <button type="button" className="min-h-11" onClick={() => onRecoverDecorations?.("retry")}>{bt("기기 저장 다시 시도", "Retry device save")}</button>
    </div>}
    {decorationSyncStatus === "local" && <div>
      <p role="status">{bt("서버 저장 대기 중이에요. 연결이 돌아오면 다시 저장해요.", "Waiting to save. The layout will sync when the connection returns.")}</p>
      <button type="button" className="min-h-11" onClick={() => onRecoverDecorations?.("retry")}>{bt("서버 저장 다시 시도", "Retry server save")}</button>
    </div>}
  </>;
  return <section className="vs2-panel studio-vspace-customization overscroll-contain [word-break:keep-all]" data-space-interactive="true">
    <header>
      <div><h2>{bt("캐릭터·업무 공간 설정", "Character & workspace setup")}</h2></div>
      <Compass size={19} aria-hidden />
    </header>
    <fieldset className="studio-vspace-customization-identity">
      <legend>{bt("내 닉네임", "My nickname")}</legend>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!normalizedNickname) return;
        setNicknameDraft(normalizedNickname);
        onNickname(normalizedNickname);
      }}>
        <label htmlFor="studio-vspace-customization-nickname"><UserRound size={15} aria-hidden />{bt("공개 이름", "Public name")}</label>
        <div>
          <input id="studio-vspace-customization-nickname" value={nicknameDraft}
            maxLength={STUDIO_VIRTUAL_SPACE_NICKNAME_MAX_GRAPHEMES} autoComplete="nickname"
            aria-invalid={nicknameDraft.length > 0 && !normalizedNickname}
            onChange={(event) => setNicknameDraft(event.target.value)} />
          <button type="submit" disabled={!normalizedNickname || normalizedNickname === nickname}>{bt("저장", "Save")}</button>
        </div>
        <small data-invalid={nicknameDraft.length > 0 && !normalizedNickname || undefined}>{normalizedNickname
          ? bt("팀원 목록과 캐릭터 이름표에 즉시 반영돼요.", "Updates teammate lists and your character nameplate immediately.")
          : bt("2~16자의 한글, 영문, 숫자, 공백을 사용해 주세요.", "Use 2–16 letters, numbers or spaces.")}</small>
      </form>
    </fieldset>
    <fieldset data-office-role-presets="true">
      <legend>{bt(`오피스 직군 · 워크모드 원클릭 코디 (${STUDIO_VIRTUAL_CHARACTER_PRESETS.length}종)`, `Office role & work-mode presets (${STUDIO_VIRTUAL_CHARACTER_PRESETS.length})`)}</legend>
      <div className="studio-vspace-customization-options">
        {STUDIO_VIRTUAL_CHARACTER_PRESETS.map((preset) => {
          const active =
            character.accessoryKey === preset.customization.accessoryKey &&
            character.auraKey === preset.customization.auraKey &&
            character.trailKey === preset.customization.trailKey &&
            character.nameplateKey === preset.customization.nameplateKey;
          return (
            <button
              key={preset.id}
              type="button"
              data-office-preset-id={preset.id}
              aria-pressed={active}
              title={bt(preset.roleSummaryKo, preset.roleSummaryEn)}
              onClick={() => {
                onCharacter(preset.customization);
                setNotice(bt(`${preset.labelKo} 코디를 적용했어요.`, `Applied ${preset.labelEn} outfit.`));
              }}
            >
              {`${preset.icon} ${bt(preset.labelKo, preset.labelEn)}`}
            </button>
          );
        })}
      </div>
    </fieldset>
    {spaceTheme && onSpaceThemeChange ? <StudioVirtualSpaceThemePicker value={spaceTheme} onChange={onSpaceThemeChange} /> : null}
    {activeTheme ? <div className="studio-vspace-customization-harmony">
      <button type="button" className="space-link-row" data-theme-harmony-apply="true" onClick={applyThemeHarmony}>
        <Compass size={16} aria-hidden />
        {bt(`${activeTheme.labelKo} 맞춤 캐릭터·오피스 원클릭 코디`, `Apply ${activeTheme.labelEn} character & office harmony`)}
      </button>
    </div> : null}
    {onTriggerEmote ? (
      <fieldset data-office-wellness-stage="true">
        <legend>{bt("작업 중 스트레칭 · 짧은 휴식", "Studio stretch & quick break")}</legend>
        <div className="studio-vspace-customization-options">
          {WELLNESS_MOTION_ACTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-wellness-motion={item.id}
              onClick={() => onTriggerEmote(item.id)}
            >
              {`${item.icon} ${bt(item.labelKo, item.labelEn)}`}
            </button>
          ))}
        </div>
      </fieldset>
    ) : null}
    <fieldset>
      <legend>{bt("작업실 소품", "Studio accessory")}</legend>
      <div className="studio-vspace-customization-options">
        {CORE_STUDIO_ACCESSORY_KEYS.map((key) => <button key={key} type="button"
          aria-pressed={character.accessoryKey === key} onClick={() => patchCharacter({ accessoryKey: key })}>
          {bt(ACCESSORY_LABELS[key][0], ACCESSORY_LABELS[key][1])}
        </button>)}
      </div>
    </fieldset>
    <fieldset>
      <legend>{bt("이름표 색상", "Nameplate color")}</legend>
      <div className="studio-vspace-customization-options">
        {STUDIO_VIRTUAL_NAMEPLATE_KEYS.map((key) => <button key={key} type="button" data-nameplate={key}
          aria-pressed={character.nameplateKey === key} onClick={() => patchCharacter({ nameplateKey: key })}>
          {bt(NAMEPLATE_LABELS[key][0], NAMEPLATE_LABELS[key][1])}
        </button>)}
      </div>
    </fieldset>
    <details className="rounded-xl border border-line bg-card/60 p-2.5 [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer select-none items-center text-xs font-semibold text-fg">
        {isOffice2d
          ? bt("추가 액세서리", "More accessories")
          : bt("추가 액세서리 · 오라 · 배경 구역", "More accessories, aura & background district")}
      </summary>
      <div className="mt-2.5 space-y-2.5">
        <fieldset>
          <legend>{bt("추가 액세서리", "More accessories")}</legend>
          <div className="studio-vspace-customization-options">
            {STUDIO_VIRTUAL_ACCESSORY_KEYS.filter((key) => !(CORE_STUDIO_ACCESSORY_KEYS as readonly string[]).includes(key)).map((key) => (
              <button key={key} type="button" aria-pressed={character.accessoryKey === key} onClick={() => patchCharacter({ accessoryKey: key })}>
                {bt(ACCESSORY_LABELS[key][0], ACCESSORY_LABELS[key][1])}
              </button>
            ))}
          </div>
        </fieldset>
        {!isOffice2d ? <fieldset>
          <legend>{bt("오라·이동 이펙트", "Aura & movement effect")}</legend>
          <div className="studio-vspace-customization-options">
            {STUDIO_VIRTUAL_AURA_KEYS.map((key) => <button key={key} type="button"
              aria-pressed={character.auraKey === key} onClick={() => patchCharacter({ auraKey: key })}>
              {bt(AURA_LABELS[key][0], AURA_LABELS[key][1])}
            </button>)}
          </div>
          <div className="studio-vspace-customization-options">
            {STUDIO_VIRTUAL_TRAIL_KEYS.map((key) => <button key={key} type="button"
              aria-pressed={character.trailKey === key} onClick={() => patchCharacter({ trailKey: key })}>
              {bt(TRAIL_LABELS[key][0], TRAIL_LABELS[key][1])}
            </button>)}
          </div>
        </fieldset> : null}
        {!isOffice2d ? <fieldset>
          <legend>{bt("배경 장소", "Background district")}</legend>
          <p>{bt("장소마다 식생, 조명, 환경음, 랜드마크 연출이 달라져요.", "Each district changes foliage, lighting, ambience and landmark presentation.")}</p>
          <p>{decorationSyncEnabled
            ? bt("이 장소의 배경과 가구 배치는 내 계정에 저장해요. 시간대와 날씨는 이 브라우저의 모든 장소에 적용돼요.", "Your account saves this district and furniture layout. Time and weather apply to every place in this browser.")
            : bt("이 브라우저에 장소별 배경과 가구 배치를 저장해요. 시간대와 날씨는 모든 장소에 적용돼요.", "This browser saves the district and furniture for each place. Time and weather apply to all places.")}</p>
          {decorationSyncNotice}
          <div className="studio-vspace-customization-districts">
            {STUDIO_TOWN_DISTRICT_IDS.map((district, index) => {
              const presentation = studioTownDistrictPresentation(district);
              return <button key={district} type="button" aria-pressed={decorations.districtKey === district}
                onClick={() => {
                  applyPresentationMeta({ districtKey: district });
                  onSelectDistrict?.(district);
                }}>
                <span className="studio-vspace-customization-district-preview" aria-hidden style={{
                  backgroundImage: `url(${DISTRICT_PREVIEW_URL})`,
                  backgroundSize: `${STUDIO_TOWN_DISTRICT_IDS.length * 100}% 100%`,
                  backgroundPosition: `${index / Math.max(1, STUDIO_TOWN_DISTRICT_IDS.length - 1) * 100}% 50%`,
                }} />
                <strong>{bt(DISTRICT_LABELS[district][0], DISTRICT_LABELS[district][1])}</strong>
                <small>{bt(presentation.noteKo, presentation.noteEn)}</small>
              </button>;
            })}
          </div>
        </fieldset> : null}
        {!isOffice2d ? <fieldset>
          <legend>{bt("배경 밀도", "Background density")}</legend>
          <div className="studio-vspace-customization-options">
            {(["minimal", "decorated", "festival"] as const).map((mode) => <button key={mode} type="button"
              aria-pressed={decorations.presentationMode === mode}
              onClick={() => applyPresentationMeta({ presentationMode: mode })}>
              {bt(PRESENTATION_LABELS[mode][0], PRESENTATION_LABELS[mode][1])}
            </button>)}
          </div>
        </fieldset> : null}
      </div>
    </details>
    {isOffice2d ? decorationSyncNotice : null}
    <fieldset>
      <legend>{bt("공간 프리셋", "Space preset")}</legend>
      <p>{bt("기능과 충돌 영역은 유지하고 안전한 내장 오브젝트만 배치해요.", "Keep tools and collision rules while placing safe bundled objects only.")}</p>
      <div className="studio-vspace-customization-presets">
        {(Object.keys(PRESET_LABELS) as StudioVirtualDecorPresetKey[]).map((key) => <button key={key} type="button"
          aria-pressed={decorations.presetKey === key} onClick={() => commit(world ? studioVirtualDecorationPresetForWorld(key, world, selfPoint)
            : { ok: true, state: studioVirtualDecorationPreset(key) })}>
          {bt(PRESET_LABELS[key][0], PRESET_LABELS[key][1])}
        </button>)}
      </div>
    </fieldset>
    {sceneSnapshotBinding ? (
      <details className="rounded-xl border border-line bg-card/60 p-2.5 [word-break:keep-all]" data-testid="space-custom-snapshots-disclosure">
        <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-xs font-semibold text-fg">
          <span>{bt("작업실 장면 스냅샷", "Studio scene snapshots")}</span>
          {sceneSnapshotBinding.snapshots.length > 0 ? (
            <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
              {sceneSnapshotBinding.snapshots.length}
            </span>
          ) : null}
        </summary>
        <div className="mt-2.5">
          <StudioVirtualSpaceSceneSnapshotSection
            binding={{
              ...sceneSnapshotBinding,
              onRestore: (id) => {
                pendingSnapshotBeforeRef.current = decorations;
                sceneSnapshotBinding.onRestore(id);
              },
            }}
            {...(fallbackHour !== undefined ? { fallbackHour } : {})}
          />
        </div>
      </details>
    ) : null}
    <details className="rounded-xl border border-line bg-card/60 p-2.5 [word-break:keep-all]" data-testid="space-custom-furniture-disclosure">
      <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-xs font-semibold text-fg">
        <span>{bt("내 가구 이미지 올리기", "Upload custom furniture")}</span>
      </summary>
      <div className="mt-2.5">
        <StudioVirtualSpaceCustomFurniturePicker
          decorations={decorations}
          selfPoint={selfPoint}
          {...(world ? { world } : {})}
          onDecorations={(next) => commit({ ok: true, state: next })}
        />
      </div>
    </details>
    <details className="rounded-xl border border-line bg-card/60 p-2.5 [word-break:keep-all]" data-testid="space-custom-placement-disclosure">
      <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-xs font-semibold text-fg">
        <span>{bt("가구 배치 · 위치 편집", "Place & edit furniture")}</span>
        <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
          {decorations.placements.length} / 36
        </span>
      </summary>
      <div className="mt-2.5 space-y-2.5">
        <fieldset>
          <legend>{bt("내 주변에 배치", "Place near me")}</legend>
          <div className="studio-vspace-customization-catalog">
            {STUDIO_VIRTUAL_DECOR_TYPES.filter((type) => type !== "custom").map((type) => {
              const frame = STUDIO_VIRTUAL_DECOR_FRAME[type];
              return <button key={type} type="button" disabled={decorations.placements.length >= 36}
                onClick={() => commit(world ? addStudioVirtualDecorationSafely(decorations, type, selfPoint, world)
                  : { ok: true, state: addStudioVirtualDecoration(decorations, type, selfPoint) })}>
                <StudioVirtualExperienceArtPreview kind="furniture" artStyle={artStyle} frame={frame} className="studio-vspace-customization-decor-preview" />
                <span>{bt(DECOR_LABELS[type][0], DECOR_LABELS[type][1])}</span>
              </button>;
            })}
          </div>
          <p>{bt(`${decorations.placements.length} / 36개 배치됨`, `${decorations.placements.length} / 36 placed`)}</p>
        </fieldset>
        <div className="studio-decoration-history" role="group" aria-label={bt("가구 배치 기록", "Furniture layout history")}>
          <button type="button" className="min-h-11" disabled={!history.past.length} onClick={() => restore("undo")}>{bt("배치 실행 취소", "Undo layout")}</button>
          <button type="button" className="min-h-11" disabled={!history.future.length} onClick={() => restore("redo")}>{bt("배치 다시 실행", "Redo layout")}</button>
        </div>
        {notice ? <p className="studio-decoration-notice" role="status">{notice}</p> : null}
        {world ? <StudioVirtualSpaceDecorationEditor artStyle={artStyle} world={world} decorations={decorations} selfPoint={selfPoint} onChange={commit} /> : null}
        {!isOffice2d && world && placedFixtureRequests && onPlacedFixtureRequests ? <StudioVirtualSpacePlacedFixturePanel world={world} decorations={decorations} selfPoint={selfPoint} requests={placedFixtureRequests} onRequestsChange={onPlacedFixtureRequests} directPlacement={directPlacement} /> : null}
        {!isOffice2d && world && tileEffects && onTileEffectsChange ? <fieldset>
          <legend>{bt("타일 이펙트", "Tile effects")}</legend>
          <p>{bt("포털·지정 영역·인월드 앱 같은 타일 단위 효과를 배치해요. 배치는 이 브라우저에 저장되고, 타일을 밟으면 바로 실행돼요.", "Place tile-level effects like portals, zones and in-world apps. Layouts save in this browser and trigger as soon as a tile is stepped on.")}</p>
          <StudioVirtualSpaceTileEffectEditor effects={tileEffects} onChange={onTileEffectsChange} />
        </fieldset> : null}
      </div>
    </details>
    {!world && decorations.placements.length > 0 ? <details className="rounded-xl border border-line bg-card/60 p-2.5 [word-break:keep-all]" data-testid="space-custom-placed-disclosure">
      <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-xs font-semibold text-fg">
        <span>{bt("배치한 오브젝트 관리", "Manage placed objects")}</span>
        <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
          {decorations.placements.length}
        </span>
      </summary>
      <div className="studio-vspace-customization-placed overscroll-contain">
        {decorations.placements.map((item) => <button key={item.id} type="button" className="min-h-11"
          onClick={() => commit({ ok: true, state: removeStudioVirtualDecoration(decorations, item.id) })}>
          <span>{bt(DECOR_LABELS[item.type][0], DECOR_LABELS[item.type][1])}</span><Trash2 size={14} aria-hidden />
        </button>)}
      </div>
    </details> : null}
  </section>;
}
