"use no memo";
// 호스트가 같은 객체에서 모델과 원고 인물의 준비 상태를 갱신한다.

import { Check, Replace, Search, SlidersHorizontal, X } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { findAttributedStageModel } from "../contracts/studio-bg3d-attributed-props";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { parseStudioBg3dTemplateInstanceNodeId } from "./studio-bg3d-template-instance";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import {
  hasStudioStageSettingItems, isStudioStageSettingCurrent, readStudioStageSettingItems, type StudioStageSettingItem,
} from "./studio-bg3d-selected-model-replacement";
import { StudioStageEmptyPreview, StudioStageScenePreview, type StudioStagePreviewSurface } from "./StudioStageScenePreview";
import { startsWithLinkedCast } from "./studio-stage-linked-cast";
import { StudioStageAddCard } from "./StudioStageAddCard";
import { StudioStageBackdropReplacement } from "./StudioStageBackdropReplacement";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";
import { frameStageTableProp } from "./studio-stage-table-prop-camera";
import { STAGE_TABLE_PROPS } from "./studio-stage-table-props";
import { stagePropIllustration } from "./StudioScenePropIllustration";
import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { stageGenreItems, type StageGenreChoice } from "./studio-stage-genre";
import { StudioStagePoseTile } from "./StudioStagePoseTile";
import { STAGE_POSE_TILES } from "./useStageActingPoses";
import { StudioWebtoonCastPicker } from "./StudioWebtoonCastPicker";
import { isStudioStageCastModel, STUDIO_STAGE_QUICK_PROP_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { findStageCompanion, STAGE_COMPANIONS } from "./studio-stage-character-props";
import { stagePoseSheetForHash } from "./studio-stage-model-identity";
import { canFitStageSetting } from "./studio-stage-setting-fit";
import { CERAMIC_WORKSHOP, WORKSHOP_ASSETS, WORKSHOP_CAST, WORKSHOP_SCENE, WORKSHOP_SEAT } from "./studio-stage-workshop";
import { readStudioStageReplacementTarget, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import {
  inWebtoonScreenOrder, isWebtoonStageCast, planWebtoonStageScene, WEBTOON_STAGE_CAST, webtoonStageIllustration,
  WEBTOON_STAGE_PROPS, WEBTOON_STAGE_SCENES, webtoonStageModel, type StudioWebtoonScene, type WebtoonStageActor, type WebtoonStageCast,
} from "./studio-stage-webtoon-scenes";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type AddWebtoonModels = (label: string, models: readonly StageSpawnSpec[], isCurrent?: () => boolean) => void;

type Scenery = StudioWebtoonScene["scenery"];
const SCENERY_NAMES = {
  street: ["거리", "Street"], park: ["공원", "Park"], room: ["실내", "Room"],
  skyline: ["도심", "City"], mountains: ["산수", "Mountains"], plain: ["기본", "Plain"],
  river: ["강변", "River"], coast: ["해안", "Coast"],
} as const satisfies Record<Scenery, readonly [string, string]>;
const spaces = [...new Set(WEBTOON_STAGE_SCENES.map(scene => scene.scenery))];
const FEATURED_COUNT = 4;
const PAGE_SIZE = 12;

// 장면의 추천 조합은 유지하면서 네 장마다 공방 인물을 한 명씩 소개한다.
const castCards: (WebtoonStageActor | StudioStageActorCatalogEntry)[] = [...WEBTOON_STAGE_CAST];
WORKSHOP_CAST.forEach((entry, index) => castCards.splice((index + 1) * FEATURED_COUNT - 1, 0, entry));
const singleProps = [WORKSHOP_SEAT, ...STAGE_TABLE_PROPS];
const floorProps = STUDIO_STAGE_QUICK_PROP_CATALOG.filter(entry => entry.besideCast);
const propsWithSource = [...STAGE_BACKDROPS, ...singleProps];
// 첫 네 칸에서 동물과 공간을 모두 둘러볼 수 있게 두 카탈로그의 첫 장면을 나란히 둔다.
const propCards = [
  ...STAGE_COMPANIONS, STAGE_BACKDROPS[0].entry, WEBTOON_STAGE_PROPS[0], ...floorProps,
  ...singleProps.map(({ entry }) => entry), ...STAGE_BACKDROPS.slice(1).map(({ entry }) => entry),
  ...WEBTOON_STAGE_PROPS.slice(1),
];
const searchableProps = [...propCards, ...STAGE_SEARCH_PROPS];
const propFilters = ["backdrop", "furniture", "tabletop", "companion"] as const;
type PropFilter = (typeof propFilters)[number];
type LibraryFilter = Scenery | PropFilter;
const filterNames = {
  ...SCENERY_NAMES, backdrop: ["배경", "Sets"], furniture: ["가구", "Furniture"],
  tabletop: ["탁상 소품", "Tabletop"], companion: ["반려동물", "Pets"],
} as const;

function propFilter(id: string, mount: StudioStageActorCatalogEntry["mount"]): PropFilter {
  if (findStageCompanion(id)) return "companion";
  if (mount === "floor" || floorProps.some(entry => entry.id === id)) return "furniture";
  if (id === "original-3d-tea-set" || id === "original-3d-bonsai-tree") return "tabletop";
  if (id === WORKSHOP_SEAT.entry.id || id === "linden-stool" || id === "linden-tea" || id === "mint") return "furniture";
  return STAGE_TABLE_PROPS.some(({ entry }) => entry.id === id) ? "tabletop" : "backdrop";
}

const workshopTitle = ["공방에서 나눈 첫인사", "A first greeting in the workshop"] as const;

function searchTerms(value: string) {
  return value.normalize("NFKD").replace(/\p{M}+/gu, "").normalize("NFC")
    .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** 한글 띄어쓰기와 영문 악센트는 무시하되 서로 다른 항목을 붙여 새 단어를 만들지 않는다. */
function searchText(models: readonly StageSpawnSpec[], ...fields: string[]) {
  for (const { entry } of models) {
    fields.push(entry.labelKo, entry.labelEn, entry.summaryKo, entry.summaryEn, entry.badgeKo, entry.badgeEn);
  }
  return fields.map(field => searchTerms(field).join("")).join(" ");
}

interface Props {
  readonly h: StudioStageSpawnerHostLike
    & Pick<StudioBg3dSceneAssistantHost, "operation" | "liveSharedSceneSession" | "primitives" | "canUndo" | "canRedo">
    & Pick<StudioBg3dSceneAssistantHost, "placementActive" | "placementSession" | "isUploadingModel">
    & Pick<StudioUnifiedStageHostLike, "includeSharedCharactersInCapture" | "hasPendingSharedCharacter">;
  readonly busy: boolean;
  readonly goal: StudioBg3dAssistantGoal;
  readonly genre?: StageGenreChoice | null;
  readonly onAdd: AddWebtoonModels;
  readonly cast?: WebtoonStageCast | null;
  readonly preview?: StudioStagePreviewSurface | null;
  readonly onCastChange?: (cast: WebtoonStageCast | null) => void;
}

/** 추천 구도는 빈 무대에만 맞는다. 불러오는 중 장면이 달라지면 기존 배치를 지킨다. */
function emptyStage(h: Props["h"]) {
  const live = h.physicsRuntimeSourceRef?.current;
  return !h.frozenCut && !h.placementActive && h.placementSession?.phase !== "preview"
    && !h.hasPendingSharedCharacter && !h.liveSharedSceneSession?.enteringElementId
    && !h.sharedCharacters?.length && !h.sharedCharacterCaptureElementIds?.length
    && !h.getCustomModels?.()?.length && !h.customModels?.length && !live?.customModels?.length
    && !h.primitives?.length && !live?.primitives?.length && !live?.document?.nodes.length;
}

function workshopCard(bt: ReturnType<typeof useBilingual>) {
  const { models, thumbnailUrl } = WORKSHOP_SCENE;
  const authors = new Set<string>();
  const names: string[] = [];
  for (const { entry } of models) {
    const source = findAttributedStageModel("sha256:" + entry.sha256);
    if (!canSelectStudioStageCatalogEntry(entry) || !source || source.id !== entry.id
      || source.byteSize !== entry.byteLength || source.provenance.license !== entry.rightsLicenseTier
      || source.provenance.attribution !== entry.attribution) return null;
    authors.add(source.provenance.author);
    if (entry.kind === "rigged-character") names.push(bt(entry.labelKo, entry.labelEn));
  }
  if (models.length !== 3 || names.length !== 2 || !models.some(({ entry }) => entry.id === CERAMIC_WORKSHOP.id)) return null;
  const caption = [bt("공방과 두 인물", "Workshop and two characters"), ...names, ...authors, "CC BY 4.0"].join(" · ");
  return {
    id: WORKSHOP_SCENE.id, label: bt(...workshopTitle), caption, models, thumbnail: thumbnailUrl,
    layers: undefined, fullSource: undefined, text: searchText(models, ...workshopTitle, ...SCENERY_NAMES.room, caption),
  };
}

/** 촬영 목록이 비어 있어도 출력에서 뺀 인물이나 불러오지 못한 인물은 기다리지 않는다. */
function awaitingOpeningActor(h: Props["h"]) {
  return h.operation === "insert" && h.includeSharedCharactersInCapture === true && h.hasPendingSharedCharacter === true
    && !h.primitives?.length && !h.customModels?.length && !h.canUndo && !h.canRedo
    && !h.sharedCharacterCaptureElementIds?.length && h.sharedCharacters?.length === 1
    && h.sharedCharacters[0].elementId === h.liveSharedSceneSession?.enteringElementId
    && !h.sharedCharacters[0].compatibility?.previewOmissions.length;
}

function catalogTemplate(h: Props["h"]) {
  for (const node of h.primitives ?? []) {
    const item = parseStudioBg3dTemplateInstanceNodeId(node.id);
    if (item?.sourceKind === "catalog") return item.instanceId;
  }
}

/** 목록은 가벼운 정지 화면만 그린다. 실제 3D 모델은 선택한 묶음에 한해 불러온다. */
export function StudioWebtoonStageLibrary(props: Props) {
  const [localCast, setLocalCast] = useState<WebtoonStageCast | null>(null);
  if (!props.h.importMarketplaceModelFiles) return null;
  const target = props.goal === "background" ? readStudioStageReplacementTarget(props.h) : null;
  const cast = props.cast === undefined ? localCast : props.cast;
  const template = props.goal === "background" ? catalogTemplate(props.h) : undefined;
  // 실행 취소로 장소만 달라져도 숨겨진 소품 교체 선택을 새 장소로 넘기지 않는다.
  return <WebtoonStageChoices key={JSON.stringify([props.goal, target?.id, template])} {...props}
    target={target} template={template} preview={props.preview ?? null} genre={props.genre ?? null}
    cast={isWebtoonStageCast(cast) ? cast : null}
    onCastChange={next => {
      if (props.cast === undefined) setLocalCast(next);
      props.onCastChange?.(next);
    }} />;
}

function WebtoonStageChoices({ h, busy, goal, genre, onAdd, target, template, cast, onCastChange, preview }: Required<Props> & {
  readonly template: string | undefined;
  readonly target: ReturnType<typeof readStudioStageReplacementTarget>;
}) {
  const bt = useBilingual("StudioWebtoonStageLibrary");
  const title = useId();
  const castHint = useId();
  const [includeCast, setIncludeCast] = useState<boolean | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const filterRegion = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [space, setSpace] = useState<LibraryFilter | "">("");
  const [poseId, setPoseId] = useState("");
  const poseIndex = STAGE_POSE_TILES.findIndex(([id]) => id === poseId);
  const pose = poseIndex < 0 ? undefined : STAGE_POSE_TILES[poseIndex];
  const seatHint = useId();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const input = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusAfterExpand = useRef<number | null>(null);
  const [replaceSelected, setReplaceSelected] = useState(false);
  const [setting, updateSetting] = useState<readonly StudioStageSettingItem[] | null>(null);
  const [fitting, setFitting] = useState(false);
  function setSetting(next: Parameters<typeof updateSetting>[0]) {
    setFitting(false);
    updateSetting(next);
  }
  const profile = chooseStageAssetProfile(h);
  const background = goal === "background";
  const character = goal === "character";
  const filters: readonly LibraryFilter[] = background ? spaces : propFilters;
  const incoming = startsWithLinkedCast(h);
  function castChoiceLabel(addActors: boolean) {
    if (!incoming) return addActors ? bt("인물과 함께", "With cast") : bt("배경만", "Set only");
    if (!addActors) return bt("원고 인물 유지", "Keep linked cast");
    return cast ? bt("선택한 인물 추가", "Add selected cast") : bt("예시 인물 추가", "Add sample cast");
  }
  const hasActors = Boolean(incoming || h.sharedCharacters?.length
    || h.customModels?.some(model => isStudioStageCastModel(model, h.genericModelClassifications)));
  const replaceTarget = replaceSelected ? target : null;
  const targetName = target?.name || bt("선택한 배경", "Selected set");
  const withCast = setting === null && !replaceTarget && (includeCast ?? (!hasActors && !template));
  const setOnly = background && !withCast && !replaceTarget;
  const choices = setting && h.beginStageImport ? readStudioStageSettingItems(h) : [];
  const linked = setOnly && setting === null && incoming;
  // 자동으로 인물 구도를 잡을 때만 기다린다. 작가가 직접 고른 ‘배경만’이나 ‘인물과 함께’는 바로 놓는다.
  const autoCast = background && !replaceTarget && setting === null && includeCast === null;
  const awaitingCast = autoCast && awaitingOpeningActor(h);
  const selectedCast = replaceTarget || awaitingCast ? null : withCast;
  const anchor = setting?.[0];
  const stale = setting !== null && (!choices.length || (anchor !== undefined && !isStudioStageSettingCurrent(h, setting)));
  const canFit = Boolean(setting && !stale && canFitStageSetting(h, setting));
  const disabled = busy || awaitingCast || (setting !== null && (!anchor || stale || (fitting && !canFit)));
  const checkedIds = new Set(setting?.map(item => item.instanceId));
  const summary = setting?.map(item => `${item.ordinal}. ${item.name}`).join(" · ");
  const replacing = setting ? bt(`${setting.length}개`, `${setting.length} selected`) : replaceTarget ? targetName
    : template ? bt("현재 배경", "Current set") : null;
  const replaceId = replaceTarget?.id;
  const terms = searchTerms(query);
  const modelsToBrowse = character ? castCards : goal === "props" && (terms.length || genre) ? searchableProps : propCards;
  // 검색 입력과 미리보기 이동 때마다 배역·카메라 계획을 다시 만들지 않는다.
  const catalog = useMemo(() => (background
    ? WEBTOON_STAGE_SCENES.map(scene => {
        const models = planWebtoonStageScene(scene, profile, withCast, cast).map((item, index) => {
          if (index !== 0) return item;
          if (setting && anchor) return {
            ...item, replaceInstanceId: anchor.instanceId, replaceSetting: setting,
            ...(fitting && { fitSetting: scene.id }),
          };
          if (replaceId) return { ...item, replaceInstanceId: replaceId };
          if (template) return { ...item, replaceTemplateInstance: template };
          if (linked && item.initialCamera) return { ...item, initialCamera: { ...item.initialCamera, ...scene.withCast } };
          return item;
        });
        const people = inWebtoonScreenOrder(scene, models.filter(({ entry }) => entry.kind === "rigged-character"));
        const caption = (people.length ? people : models).map(({ entry }) => bt(entry.labelKo, entry.labelEn)).join(" · ");
        return {
          id: scene.id, label: bt(scene.labelKo, scene.labelEn), caption, models,
          scenery: scene.scenery,
          text: searchText(models, scene.labelKo, scene.labelEn, scene.scenery, ...SCENERY_NAMES[scene.scenery]),
          ...webtoonStageIllustration(scene.id, withCast, cast, people.length),
        };
      })
    : modelsToBrowse.map(model => {
        const entry: StudioStageActorCatalogEntry = typeof model === "string" ? webtoonStageModel(model, profile) : model;
        const models = [{ entry }];
        const source = entry.rightsLicenseTier === "CC BY 4.0"
          ? findAttributedStageModel("sha256:" + entry.sha256)?.provenance : undefined;
        const keywords: string[] = source ? [source.attribution] : [];
        if (entry.besideCast && entry.mount !== "free") keywords.push(...filterNames.furniture);
        if (source) {
          const asset = character ? WORKSHOP_ASSETS.find(item => item.id === entry.id)
            : propsWithSource.find(item => item.entry.id === entry.id)?.asset;
          if (asset) keywords.push(...asset.tags);
        }
        const height = entry.defaultHeightMeters ? `${Math.round(entry.defaultHeightMeters * 100)} cm · ` : "";
        const caption = source ? `${height}${source.author} · ${source.license}`
          : hasActors && ((entry.besideCast && !entry.mount) || findStageCompanion(entry.id)) ? bt("인물 옆에 놓기", "Place beside cast") : bt(entry.badgeKo, entry.badgeEn);
        return {
          id: typeof model === "string" ? model : model.id,
          label: bt(entry.labelKo, entry.labelEn), caption, models,
          thumbnail: entry.thumbnailUrl, fullSource: undefined, layers: undefined,
          scenery: character ? undefined : propFilter(typeof model === "string" ? model : model.id, entry.mount),
          text: searchText(models, ...keywords),
        };
      })).filter(({ models }) => models.every(({ entry }) => canSelectStudioStageCatalogEntry(entry))),
    [anchor, background, bt, cast, character, fitting, hasActors, linked, modelsToBrowse, profile, replaceId, setting, template, withCast]);
  const searching = terms.length > 0 || Boolean(space);
  const filtered = searching || Boolean(genre);
  const matches = searching ? catalog.filter(item =>
    (!space || item.scenery === space) && terms.every(term => item.text.includes(term))) : catalog;
  const recommended = genre ? stageGenreItems(matches, genre[goal]) : matches;
  const offerWorkshop = background && withCast && !cast && !replacing && !awaitingCast && (!space || space === "room")
    && emptyStage(h);
  const greeting = useMemo(() => offerWorkshop ? workshopCard(bt) : null, [offerWorkshop, bt]);
  const matchedWorkshop = greeting && terms.every(term => greeting.text.includes(term)) ? greeting : null;
  // 추천 밖의 인물이나 소품도 검색으로 바로 섞을 수 있다. 장르를 바꿔도 배역과 교체 대상은 유지한다.
  const outsideGenre = Boolean(genre && !recommended.length && !(genre.id === "modern" && matchedWorkshop)
    && (matches.length || matchedWorkshop));
  const cards = outsideGenre ? matches : recommended;
  const workshop = !genre || genre.id === "modern" || outsideGenre ? matchedWorkshop : null;
  // 추천 카드는 목록 맨 위에 두되 미리보기에서는 기존 첫 장면에서 ‘이전’으로 바로 닿게 한다.
  const previews = workshop ? [...cards, workshop] : cards;
  const resultCount = cards.length || (workshop ? 1 : 0);
  const previewIndex = Math.max(0, previews.findIndex(item => item.id === previewId));
  const active = background && preview && !replacing && !awaitingCast ? previews[previewIndex] : null;
  // 키보드로 더 보기를 누른 경우 새 카드들을 탭 순서에서 건너뛰지 않는다.
  useLayoutEffect(() => {
    const index = focusAfterExpand.current;
    focusAfterExpand.current = null;
    if (index !== null) grid.current?.querySelectorAll<HTMLButtonElement>("button")[index]?.focus();
  }, [limit]);
  function changeFilter(text: string, nextSpace: LibraryFilter | "") {
    setQuery(text);
    setSpace(nextSpace);
    focusAfterExpand.current = null;
    setLimit(PAGE_SIZE);
    setPreviewId(null);
  }
  function reset() {
    changeFilter("", "");
    input.current?.focus();
  }
  function addModels(label: string, models: readonly StageSpawnSpec[]) {
    // 출력에 인물을 다시 연결한 직후에는 카드가 갱신되기 전에 눌릴 수 있다.
    if (disabled || (autoCast && awaitingOpeningActor(h))) return;
    if (models === WORKSHOP_SCENE.models) {
      const isCurrent = () => emptyStage(h);
      if (workshop && !h.isUploadingModel && isCurrent() && models.every(({ entry }) => canSelectStudioStageCatalogEntry(entry))) {
        onAdd(label, models, isCurrent);
      }
      return;
    }
    const prop = models.length === 1 && singleProps.find(item => item.entry === models[0].entry);
    if (prop && !h.canUndo && !h.canRedo && emptyStage(h)) {
      onAdd(label, [{
        entry: prop.entry, positionOffset: [0, 0, 0], initialCamera: frameStageTableProp(prop.asset),
      }], () => emptyStage(h) && canSelectStudioStageCatalogEntry(prop.entry));
      return;
    }
    onAdd(label, models);
  }
  // 빈 무대에서는 장면 그림부터 보인다. 이미 놓은 인물이나 배경이 있으면 바꿀 것을 바로 고르게 펼쳐 둔다.
  const foldable = background && !template && !hasActors && !target && setting === null;
  const filtersFolded = foldable && !filtersOpen;
  const filterCount = [includeCast === false, cast && withCast, terms.length > 0, space].filter(Boolean).length;
  const castControls = background && (
          <div className="flex flex-wrap gap-0.5 rounded-xl border border-line bg-panel p-0.5" role="group"
            aria-label={bt("장면에 추가할 요소", "Include in the scene")}>
            {[true, false].map(value => (
              <button key={String(value)} type="button" disabled={busy} aria-pressed={selectedCast === value}
                onClick={() => { setIncludeCast(value); setReplaceSelected(false); setSetting(null); }}
                className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold disabled:opacity-50",
                  STUDIO_FOCUS_RING, selectedCast === value ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
                {selectedCast === value && <Check size={14} aria-hidden />}
                {castChoiceLabel(value)}
              </button>
            ))}
            {target && !template && (
              <button type="button" disabled={busy} aria-pressed={Boolean(replaceTarget)}
                onClick={() => { setReplaceSelected(true); setSetting(null); }}
                className={cn("inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold",
                  STUDIO_FOCUS_RING, replaceTarget ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
                <Replace size={14} aria-hidden />{bt("선택 교체", "Replace selected")}
              </button>
            )}
          </div>
        );
  const card = ({ id, thumbnail, layers, label, caption, models }: (typeof cards)[number]) => {
    // 단독 배역의 검증된 파일만 비교한다. 자동 배치에는 poseId를 보내지 않아 장면별 연기를 유지한다.
    const solo = character && pose && models.length === 1 ? models[0] : undefined;
    const sheet = solo && stagePoseSheetForHash("sha256:" + solo.entry.sha256);
    const height = solo?.entry.defaultHeightMeters;
    const choice = solo && pose && sheet ? {
      thumbnail: <StudioStagePoseTile src={sheet} index={poseIndex} />,
      caption: bt(pose[1], pose[2]) + (solo.entry.rightsLicenseTier === "CC BY 4.0" ? " · " + caption
        : height ? ` · ${Math.round(height * 100)} cm` : ""),
      models: [{ ...solo, poseId: pose[0] }],
    } : { thumbnail, caption, models };
    return <StudioStageAddCard key={id} testId={`webtoon-stage-add-${id}`}
      onPreview={active ? () => setPreviewId(id) : undefined}
      previewing={active?.id === id}
      thumbnail={choice.thumbnail ?? stagePropIllustration(id)} layers={layers} label={label} caption={choice.caption} disabled={disabled}
      {...(replacing ? { replaceTarget: replacing } : {})}
      onAdd={() => addModels(label, choice.models)} />;
  };
  const searchLabel = background ? bt("장면 검색", "Search scenes")
    : character ? bt("인물 검색", "Search cast") : bt("건물과 소품 검색", "Search buildings and props");
  const resetLabel = bt("검색 조건 초기화", "Reset filters");
  const more = cards.length > limit && (
    <button type="button" data-testid="webtoon-stage-show-more" disabled={busy}
      onClick={event => {
        if (event.detail === 0) focusAfterExpand.current = filtered ? limit : limit - FEATURED_COUNT;
        setLimit(value => value + PAGE_SIZE);
      }}
      className={cn("mt-2 min-h-11 min-w-11 w-full rounded-xl border border-line bg-panel px-2 text-sm font-semibold text-fg hover:bg-raised", STUDIO_FOCUS_RING)}>
      {bt("더 보기", "Show more")} · {limit} / {cards.length}
    </button>
  );
  return (
    <section aria-labelledby={title} aria-describedby={awaitingCast ? castHint : undefined}
      className="grid min-w-0 gap-2 [word-break:keep-all] [overflow-wrap:anywhere]"
      data-testid="webtoon-stage-library" data-profile={profile}>
      {active?.thumbnail && preview && (
        <StudioStageScenePreview surface={preview} title={active.label} caption={active.caption}
          showSetOnly={!withCast} busy={disabled} layers={active.layers} source={active.thumbnail} fullSource={active.fullSource}
          count={previews.length} index={previewIndex} onPick={index => setPreviewId(previews[index].id)}
          onAdd={() => addModels(active.label, active.models)} />
      )}
      {background && preview && !replacing && !resultCount && (
        <StudioStageEmptyPreview surface={preview} busy={busy} onReset={reset} />
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-1.5">
          <h4 id={title} className="text-sm font-bold text-fg">
            {background ? bt("한 컷 시작하기", "Start a scene")
              : character ? bt("포즈 인물", "Poseable cast") : bt("건물과 소품", "Buildings and props")}
          </h4>
          <span className="text-xs font-semibold tabular-nums text-fg-2" aria-live="polite" aria-atomic="true">
            <span className="sr-only">{searchLabel} </span>
            {resultCount === 1 ? bt("1개", "1 result") : bt(`${resultCount}개`, `${resultCount} results`)}
            {workshop && cards.length > 0 && <span>{bt(" + 추천 1개", " + 1 featured")}</span>}
          </span>
        </div>
        {foldable ? (
          <button type="button" data-testid="webtoon-stage-filter-toggle" aria-expanded={filtersOpen} aria-controls={filterRegion}
            onClick={() => setFiltersOpen(value => !value)}
            className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border bg-panel px-3 text-xs font-semibold hover:bg-raised",
              STUDIO_FOCUS_RING, filterCount ? "border-accent text-accent" : "border-line text-fg-2")}>
            <SlidersHorizontal size={15} aria-hidden />{bt("거르기", "Filter")}
            {filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
          </button>
        ) : castControls}
      </div>
      {foldable && <div hidden={filtersFolded} className={filtersFolded ? "hidden" : "flex"}>{castControls}</div>}
      {background && withCast && !filtersFolded && (
        <StudioWebtoonCastPicker cast={cast} profile={profile} busy={busy} onChange={onCastChange} />
      )}
      {template && <p className="text-xs leading-relaxed text-fg-2">
        {bt("장면을 고르면 현재 배경을 교체해요. 배치한 인물과 소품은 그대로 둬요.",
          "Choosing a scene replaces the current set and keeps placed characters and props.")}
      </p>}
      {!template && setOnly && setting === null && !searching && (
        <StudioStageBackdropReplacement host={h} busy={disabled} onAdd={onAdd} />
      )}
      {!template && setOnly && (setting !== null || (h.beginStageImport && hasStudioStageSettingItems(h))) && (
        <div className="grid min-w-0 gap-1.5 rounded-xl border border-line bg-panel p-1.5 text-xs text-fg">
          <button type="button" disabled={busy} aria-expanded={setting !== null}
            onClick={() => setSetting(setting ? null : [])}
            className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 font-semibold hover:bg-raised disabled:opacity-50", STUDIO_FOCUS_RING)}>
            <Replace size={15} aria-hidden />
            {setting ? bt("장소 교체 취소", "Cancel setting replacement") : bt("장소 교체", "Replace setting")}
          </button>
          {setting && (
            <>
              {!stale && (
                <fieldset disabled={busy} className="min-w-0">
                  <legend className="px-1 leading-relaxed text-fg-2">
                    {fitting ? bt("고른 배경과 소품을 함께 교체하고 인물은 그대로 둬요.", "Swap the selected set and props. Keep the cast in place.")
                      : bt("처음 고른 물체가 새 배경의 기준이에요. 함께 바꿀 소품도 체크하세요.",
                        "Pick the anchor first. Check any other props to replace.")}
                    {!canFit && canFitStageSetting(h, choices) && (
                      <span className="block">{bt("모두 선택하면 새 배경을 인물 위치에 맞출 수 있어요.",
                        "Select all to fit the new set to the cast.")}</span>
                    )}
                  </legend>
                  <div className="mt-1 grid max-h-44 min-w-0 gap-1 overflow-y-auto overscroll-contain p-1">
                    {choices.map(item => {
                      const checked = checkedIds.has(item.instanceId);
                      return (
                        <button key={item.instanceId} type="button" role="checkbox" aria-checked={checked}
                          disabled={busy} onClick={() => setSetting(current => {
                            if (!current) return null;
                            return current.some(selected => selected.instanceId === item.instanceId)
                              ? current.filter(selected => selected.instanceId !== item.instanceId) : [...current, item];
                          })}
                          className={cn("flex min-h-11 min-w-11 items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-raised",
                            STUDIO_FOCUS_RING, checked && "bg-accent-soft")}>
                          <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded border border-fg-2">
                            {checked && <Check size={15} />}
                          </span>
                          <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                            <strong>{item.ordinal}. {item.name}</strong>
                            <span className="text-fg-2">X {item.position[0].toFixed(1)} · Z {item.position[2].toFixed(1)}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {!stale && (canFit || fitting) && (
                <button type="button" aria-pressed={fitting} disabled={busy}
                  onClick={() => setFitting(!fitting)}
                  className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line px-2 font-semibold",
                    STUDIO_FOCUS_RING, fitting ? "bg-accent text-on-accent" : "bg-card hover:bg-raised")}>
                  {fitting && <Check size={15} aria-hidden />}
                  {bt("인물에 배경 맞춤", "Fit set to cast")}
                </button>
              )}
              <div role="status" className="grid min-w-0 gap-1 px-1 pb-1 leading-relaxed [overflow-wrap:anywhere]">
                {stale ? bt("장면이 바뀌었어요. 교체를 취소하고 대상을 다시 골라 주세요.",
                  "The scene changed. Cancel and choose the props again.") : anchor ? (
                  <>
                    <strong>{bt(`교체할 물체 ${setting.length}개`, `Objects to replace (${setting.length})`)} · {summary}</strong>
                    {fitting ? canFit
                      ? bt("인물과 구도는 그대로 두고 바닥과 기본 원경을 맞춰요. 몸이 가리면 교체를 멈춰요.",
                        "Keep the cast and camera still. Match the ground and preset scenery. Stop if the cast is obscured.")
                      : bt("인물 상태를 확인하거나 인물 맞춤을 꺼 주세요.", "Check the cast or turn off fitting.")
                      : bt(`아래에서 새 배경을 고르면 ‘${anchor.name}’ 자리에 놓아요. 인물과 나머지 소품, 조명과 구도는 유지해요.`,
                        `Pick a set below to place it at “${anchor.name}”. Keep the cast, other props, lighting and framing.`)}
                  </>
                ) : bt("잠금이나 연결이 없는 배경과 소품만 고를 수 있어요.", "Choose from unlocked, independent sets and props.")}
              </div>
            </>
          )}
        </div>
      )}
      {replaceTarget && (
        <p role="status" className="rounded-lg border border-line bg-accent-soft px-3 py-2 text-xs leading-relaxed text-fg [overflow-wrap:anywhere]">
          {bt(`‘${targetName}’ 하나만 새 배경으로 바꿔요. 인물과 다른 소품, 카메라는 그대로예요.`,
            `Replace only “${targetName}”. Keep the cast, other props and camera.`)}
        </p>
      )}
      {(awaitingCast || linked) && <p id={castHint} role="status"
        className="rounded-lg border border-line bg-accent-soft px-3 py-2 text-xs font-semibold leading-relaxed text-fg">
        {awaitingCast ? bt("원고 인물을 불러오고 있어요. 구도를 맞추지 않고 바로 놓으려면 ‘배경만’을 누르세요.",
          "Your character is loading. Choose “Set only” to place the background now without reframing.")
          : bt("작업실에서 만든 인물과 포즈를 그대로 두고 장소를 골라요.", "Choose a setting for your character and pose.")}
      </p>}
      <div role="search" id={filterRegion} hidden={filtersFolded} aria-labelledby={title}
        className={cn("min-w-0 items-center gap-1.5", filtersFolded ? "hidden" : "flex")}>
        <div className="relative min-w-0 flex-1">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-2" />
          <input type="search" ref={input} value={query} aria-label={searchLabel}
            data-studio-escape-scope={query || space ? "true" : undefined} disabled={busy} maxLength={100}
            autoComplete="off" spellCheck={false}
            placeholder={background ? (withCast ? bt("장소·인물·소품", "Place, cast, prop") : bt("장소·소품", "Place or prop"))
              : character ? bt("이름·옷차림", "Name or outfit") : bt("동물·건물·소품", "Pet, building or prop")}
            onChange={event => changeFilter(event.currentTarget.value, space)}
            onKeyDown={event => {
              if (event.key === "Escape" && (query || space)) {
                if (event.nativeEvent.isComposing) { event.stopPropagation(); return; }
                event.preventDefault();
                event.stopPropagation();
                reset();
              }
            }}
            className={cn("min-h-11 w-full min-w-0 rounded-xl border border-line bg-field pl-8 text-base text-fg placeholder:text-fg-2 md:text-sm [&::-webkit-search-cancel-button]:hidden",
              query || space ? "pr-11" : "pr-2", STUDIO_FOCUS_RING)} />
          {(query || space) && (
            <button type="button" disabled={busy} onClick={reset} title={resetLabel} aria-label={resetLabel}
              className={cn("absolute inset-y-0 right-0 grid min-h-11 min-w-11 place-items-center rounded-xl text-fg-2 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}>
              <X size={16} aria-hidden />
            </button>
          )}
        </div>
        {character && (
          <select data-select-native value={pose?.[0] ?? ""} aria-label={bt("배치할 포즈", "Pose on placement")}
            aria-describedby={pose?.[0] === "chair-seated" ? seatHint : undefined} disabled={busy}
            onChange={event => setPoseId(event.currentTarget.value)}
            className={cn("min-h-11 min-w-11 max-w-[44%] rounded-xl border bg-field px-2 text-sm font-medium",
              pose ? "border-accent text-fg" : "border-line text-fg-2", STUDIO_FOCUS_RING)}>
            <option value="">{bt("자동 포즈", "Auto pose")}</option>
            {STAGE_POSE_TILES.map(([id, ko, en]) => <option key={id} value={id}>{bt(ko, en)}</option>)}
          </select>
        )}
        {!character && (
          <select data-select-native value={space} disabled={busy}
            aria-label={background ? bt("공간 필터", "Filter by setting") : bt("소품 종류", "Prop type")}
            onChange={event => changeFilter(query, filters.find(id => id === event.currentTarget.value) ?? "")}
            className={cn("min-h-11 min-w-11 max-w-[44%] rounded-xl border bg-field px-2 text-sm font-medium",
              space ? "border-accent text-fg" : "border-line text-fg-2", STUDIO_FOCUS_RING)}>
            <option value="">{background ? bt("모든 공간", "All settings") : bt("모든 종류", "All types")}</option>
            {filters.map(id => {
              const [ko, en] = filterNames[id];
              return <option key={id} value={id}>{bt(ko, en)}</option>;
            })}
          </select>
        )}
      </div>
      {outsideGenre && <p role="status" className="text-xs leading-relaxed text-fg-2">
        {bt("추천 항목이 없어 모든 장르에서 찾았어요.", "No genre matches. Showing results from all genres.")}
      </p>}
      {character && pose?.[0] === "chair-seated" && (
        <p id={seatHint} role="status" className="text-xs leading-relaxed text-fg-2">
          {bt("앉는 자세만 적용돼요. 의자는 따로 놓아 주세요.", "The seated pose adds only the actor. Place a chair separately.")}
        </p>
      )}
      {workshop && <StudioStageAddCard horizontal testId="studio-workshop-scene" label={workshop.label}
        caption={workshop.caption} thumbnail={workshop.thumbnail} disabled={disabled || !!h.isUploadingModel}
        onPreview={preview ? () => setPreviewId(workshop.id) : undefined} previewing={active === workshop}
        onAdd={() => addModels(workshop.label, workshop.models)} />}
      {cards.length ? (
        <div ref={filtered ? grid : undefined} className="grid min-w-0 grid-cols-2 gap-2 @[440px]:grid-cols-3">
          {cards.slice(0, filtered ? limit : FEATURED_COUNT).map(card)}
        </div>
      ) : workshop ? null : (
        <div className="grid min-w-0 justify-items-center rounded-xl border border-line px-2 pt-3 text-center text-sm text-fg">
          {bt("조건에 맞는 항목이 없어요.", "No matches.")}
          <button type="button" disabled={busy} onClick={reset}
            className={cn("min-h-11 min-w-11 rounded-lg px-2 text-sm font-semibold text-fg underline underline-offset-4 hover:bg-raised", STUDIO_FOCUS_RING)}>
            {genre ? resetLabel : bt("전체 목록 보기", "Show all items")}
          </button>
        </div>
      )}
      {filtered ? more : cards.length > FEATURED_COUNT && (
        <details key={goal} className="group/more min-w-0">
          <summary className={cn("min-h-11 cursor-pointer rounded-xl border border-line bg-panel px-3 py-3 text-center text-sm font-semibold text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
            <span className="group-open/more:hidden">{bt("더 보기", "Show more")} · {FEATURED_COUNT} / {cards.length}</span>
            <span className="hidden group-open/more:inline">{bt("접기", "Collapse")}</span>
          </summary>
          <div ref={grid} className="mt-2 grid min-w-0 grid-cols-2 gap-2 @[440px]:grid-cols-3">{cards.slice(FEATURED_COUNT, limit).map(card)}</div>
          {more}
        </details>
      )}
      {background && !awaitingCast && !foldable && !replacing && cards.length > 0 && (
        <p className="text-xs leading-relaxed text-fg-2">
          {withCast
            ? bt("배경과 인물을 함께 놓고 각각 움직일 수 있어요.", "Move the set and each character independently.")
            : bt("지금 인물은 그대로 두고 배경만 추가해요.", "Keep your cast and add only the set.")}
        </p>
      )}
      {character && cards.length > 0 && (
        <p className="text-xs leading-relaxed text-fg-2">
          {bt("몸의 포즈를 바꿀 수 있어요. 얼굴과 헤어를 직접 꾸미려면 3D 캐릭터를 여세요.", "Pose the body here. Use 3D Character to edit faces and hair.")}
        </p>
      )}
    </section>
  );
}
