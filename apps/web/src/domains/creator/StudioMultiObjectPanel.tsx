import { ArrowDownToLine, ArrowLeft, ArrowRight, Box, ChevronDown, Copy, Minus, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioRoomLayoutPlan } from "./bg3d/StudioRoomLayoutPlan";
import { studioScenePropInitialYaw } from "./contracts/studio-floor-prop";
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { STUDIO_FOCUS_RING } from "./studio-panel-ui";
import { isStudioPropModelSelectable } from "./vrm/studio-vrm-prop-quality-policy";
import {
  STUDIO_3D_PROP_CATEGORY_LABELS,
  STUDIO_ROOM_LAYOUT_PRESETS,
  STUDIO_SCENE_PROP_LAYOUT_PRESETS,
  listStudio3DPropCatalogByCategory,
  type Studio3DObjectInstance,
  type Studio3DPropCatalogEntry,
  type StudioRoomLayoutPreset,
} from "./workspace/multi-object-layout";
import { findStudioRoomObjectPosition, planStudioRoomCatalogProp, studioRoomObjectHeading } from "./workspace/studio-room-object-spacing";

type PropFilter = NonNullable<Parameters<typeof listStudio3DPropCatalogByCategory>[0]>;

const MAX_OBJECTS = 32;
const MAX_SAME_MODEL = 3;
const PAGE_SIZE = 8;
const CONTROL = "min-h-11 min-w-11 touch-manipulation rounded-lg text-fg hover:bg-raised disabled:cursor-not-allowed disabled:text-fg-2 " + STUDIO_FOCUS_RING;
const BUTTON = CONTROL + " border border-line bg-card p-1 font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft";
const ICON = CONTROL + " grid place-items-center";
const GRID = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-1.5";

const rooms = [...STUDIO_ROOM_LAYOUT_PRESETS, ...STUDIO_SCENE_PROP_LAYOUT_PRESETS]
  .filter(({ objects }) => objects.every(({ modelUrl }) => isStudioPropModelSelectable(modelUrl)));
const primaryRooms = new Set(["classroom", "cafe", "cozy_living_kitchen", "dessert_ramen_bar"]);
const featured = ["v8_desk", "v8_chair", "v8_sofa", "prop_round_table", "prop_tea_set", "prop_everyday_mug", "prop_bonsai_tree", "prop_magic_chest"];

function cleanName(name: string) {
  return name.replace(/ \((?:v\d+|Poly Haven|Kenney)\)/giu, "");
}

function searchKey(value: string) {
  return value.toLowerCase().replace(/[\s._·-]+/gu, "");
}

function revealPosition(node: HTMLElement | null) {
  node?.scrollIntoView?.({ block: "nearest" });
}

const catalog = listStudio3DPropCatalogByCategory()
  .filter(({ modelUrl }) => isStudioPropModelSelectable(modelUrl))
  .map(entry => ({
    entry,
    key: searchKey([entry.name, entry.id, entry.modelUrl.split("/").at(-1)].join(" ")),
    rank: featured.includes(entry.id) ? featured.indexOf(entry.id) : featured.length,
  }))
  .sort((a, b) => a.rank - b.rank);

const roomLabels: Readonly<Record<string, readonly [string, string]>> = {
  classroom: ["교실", "Classroom"], cafe: ["카페", "Café"],
  cozy_living_kitchen: ["거실과 주방", "Living room and kitchen"], dessert_ramen_bar: ["디저트 찻상", "Tea and desserts"],
  street_food_alley: ["포장마차 골목", "Street food alley"], fantasy_throne_sanctum: ["왕좌와 성소", "Throne hall"],
  scifi_cyber_lounge: ["미래 도시 라운지", "Sci-fi lounge"], modular_study_hall: ["서재와 계단", "Study and stairs"],
  action_pose_staging: ["여러 인물의 동작", "Group poses"], polyhaven_cafe_terrace: ["카페 테라스", "Café terrace"],
  polyhaven_forest_camp: ["숲속 야영지", "Forest camp"], polyhaven_vintage_living: ["고풍스러운 응접실", "Vintage parlor"],
  polyhaven_gothic_bedroom: ["고딕풍 침실", "Gothic bedroom"], polyhaven_workshop_garage: ["정비소", "Workshop"],
  kenney_city_crossroad: ["도심 교차로", "City crossroads"], kenney_suburban_home: ["교외 주택", "Suburban home"],
  kenney_harbor_survival_camp: ["항구 야영지", "Harbor camp"], lumiere_royal_atelier: ["황실 공방", "Royal atelier"],
};

export interface StudioMultiObjectPanelProps {
  readonly objects: readonly Studio3DObjectInstance[];
  readonly onObjectsChange: (objects: readonly Studio3DObjectInstance[]) => void;
  readonly onDuplicate: (id: string) => void;
  readonly onRemove: (id: string) => void;
  readonly onSnapToFloor: (id: string) => void;
  readonly onApplyRoomPreset: (presetId: string) => void;
  readonly onAddCatalogProp?: (propId: string) => void;
  readonly hasTabletopProps?: (id: string) => boolean;
  readonly onReleaseTabletopProps?: (id: string) => void;
}

function PropPicker({ remaining, count, add }: {
  readonly remaining: number;
  readonly count: (url: string) => number;
  readonly add: (entry: Studio3DPropCatalogEntry) => boolean;
}) {
  const bt = useBilingual("StudioMultiObjectPanel");
  const catalogTitle = useRef<HTMLHeadingElement>(null);
  const pageNumber = useRef<HTMLSpanElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PropFilter>("all");
  const [page, setPage] = useState(0);
  const quick = [
    ["all", bt("전체", "All") + " (" + catalog.length + ")"],
    ["furniture", bt(STUDIO_3D_PROP_CATEGORY_LABELS.furniture, "Furniture & home")],
    ["food", bt(STUDIO_3D_PROP_CATEGORY_LABELS.food, "Food & dishes")],
  ] as const;
  const more = [
    ["street", bt("거리·배경", "Street")], ["fantasy", bt("판타지", "Fantasy")],
    ["scifi", bt("미래·공상 과학", "Sci-fi")], ["architecture", bt("건물·실내", "Architecture")],
    ["nature", bt("자연·식물", "Nature")], ["mannequin", bt("포즈 인형", "Pose figures")],
    ["refined-v8", bt("생활 소품", "Everyday items")], ["blender-hero-v12", bt("주요 장식", "Centerpieces")],
    ["blender-precision-bg-v14", bt("건물과 거리", "Buildings and streets")],
    ["blender-artisan-v15", bt("공방·장식", "Studio & decor")], ["blender-lumiere-v16", bt("궁전·전시", "Palace & display")],
    ["polyhaven-pbr", bt("사실적인 소품", "Realistic props")], ["kenney-blockout", bt("단순한 모형", "Simple models")],
  ] as const satisfies readonly (readonly [PropFilter, string])[];
  const allowed = filter === "all" ? null : new Set(listStudio3DPropCatalogByCategory(filter));
  const needle = searchKey(query);
  const results = catalog.filter(({ entry, key }) => (!allowed || allowed.has(entry)) && key.includes(needle));
  const pages = Math.ceil(results.length / PAGE_SIZE);
  function choose(next: PropFilter) {
    setFilter(next);
    setPage(0);
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5 @[900px]/roomplan:grid-cols-[minmax(0,1fr)_minmax(7rem,0.48fr)]">
      <div className="col-span-full grid min-w-0 grid-cols-1 items-center gap-1.5 @[900px]/roomplan:grid-cols-[auto_minmax(0,1fr)]">
        <h4 ref={catalogTitle} tabIndex={-1} className={"text-sm font-semibold " + STUDIO_FOCUS_RING}>{bt("소품 담기", "Add props")}</h4>
        <input type="search" className={CONTROL + " w-full border border-line bg-card px-2 text-base"}
          aria-label={bt("소품 검색", "Search props")} placeholder={bt("소품 검색", "Search props")}
          value={query} onChange={event => { setQuery(event.currentTarget.value); setPage(0); }} />
      </div>
      <div className="flex flex-wrap gap-1">
        {quick.map(([id, label]) => <button key={id} type="button" className={BUTTON + " flex-1"}
          aria-pressed={filter === id} onClick={() => choose(id)}>{label}</button>)}
      </div>
      <select aria-label={bt("소품 분류", "Prop category")} className={CONTROL + " w-full border border-line bg-card px-2"}
        value={more.some(([id]) => id === filter) ? filter : ""}
        onChange={event => choose(more.find(([id]) => id === event.currentTarget.value)?.[0] ?? "all")}>
        <option value="">{bt("다른 분류 보기", "More categories")}</option>
        {more.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      {results.length === 0 && <p className="col-span-full" role="status">{bt("검색어나 분류를 바꿔 보세요.", "Try another search or category.")}</p>}
      <div className={GRID + " col-span-full @[1240px]/roomplan:grid-cols-4"} role="group" aria-label={bt("검색 결과", "Search results")}>
        {results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(({ entry }) => {
          const copies = count(entry.modelUrl);
          return (
            <button key={entry.id} type="button" title={entry.name} data-testid={"stage-layout-prop-" + entry.id}
              disabled={remaining <= 0 || copies >= MAX_SAME_MODEL}
              onClick={() => {
                if (add(entry) && (remaining === 1 || copies + 1 === MAX_SAME_MODEL)) catalogTitle.current?.focus();
              }}
              className={BUTTON + " flex items-center gap-1.5 text-left"}>
              {entry.thumbnailUrl ? (
                <img src={entry.thumbnailUrl} alt="" loading="lazy" decoding="async" width={36} height={36}
                  className="size-9 shrink-0 rounded object-contain" />
              ) : <Box size={18} className="shrink-0" aria-hidden />}
              <span className="min-w-0">{cleanName(entry.name)}{copies > 0 && " (" + copies + "/" + MAX_SAME_MODEL + ")"}</span>
            </button>
          );
        })}
      </div>
      {pages > 1 && <div className="col-span-full flex flex-wrap items-center justify-between gap-1">
        <button type="button" className={CONTROL} disabled={page === 0} onClick={() => {
          if (page === 1) pageNumber.current?.focus();
          setPage(page - 1);
        }}>{bt("이전", "Prev")}</button>
        <span ref={pageNumber} tabIndex={-1} aria-live="polite" className={"tabular-nums " + STUDIO_FOCUS_RING}>{page + 1} / {pages}</span>
        <button type="button" className={CONTROL} disabled={page + 1 >= pages} onClick={() => {
          if (page + 2 === pages) pageNumber.current?.focus();
          setPage(page + 1);
        }}>{bt("다음", "Next")}</button>
      </div>}
    </div>
  );
}

/** 원고에 보내기 전 목록만 편집한다. 위치의 정본은 부모가 가진 인스턴스다. */
export function StudioMultiObjectPanel({
  objects, onObjectsChange, onDuplicate, onRemove, onSnapToFloor, onApplyRoomPreset, onAddCatalogProp,
  hasTabletopProps, onReleaseTabletopProps,
}: StudioMultiObjectPanelProps): ReactElement {
  const bt = useBilingual("StudioMultiObjectPanel");
  const listTitle = useRef<HTMLHeadingElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [blockedList, setBlockedList] = useState<readonly Studio3DObjectInstance[] | null>(null);
  const noSpace = blockedList === objects;
  // 배치 후 목록을 비우면 개별 추가 시 같은 ID가 다시 생겨도 이전 위치 도구를 열지 않는다.
  const active = objects.find(item => item.id === selectedId);
  if (selectedId !== null && !active) setSelectedId(null);
  const full = objects.length >= MAX_OBJECTS;
  const count = (url: string) => objects.filter(item => item.modelUrl === url).length;
  const canAdd = (url: string) => !full && count(url) < MAX_SAME_MODEL && isStudioPropModelSelectable(url);

  function add(entry: Studio3DPropCatalogEntry) {
    if (!canAdd(entry.modelUrl)) return false;
    const item = planStudioRoomCatalogProp(entry, objects);
    if (!item) {
      setBlockedList(objects);
      return false;
    }
    setBlockedList(null);
    if (onAddCatalogProp) {
      onAddCatalogProp(entry.id);
      return true;
    }
    let index = objects.length + 1;
    const prefix = "obj_" + entry.id + "_";
    while (objects.some(item => item.id === prefix + index)) index += 1;
    onObjectsChange([...objects, { ...item, id: prefix + index }]);
    return true;
  }

  function turn(obj: Studio3DObjectInstance, step: -1 | 0 | 1) {
    const front = studioScenePropInitialYaw(obj.modelUrl, 0) ?? 0;
    const angle = step === 0 ? front : obj.rotation[1] + step * Math.PI / 12;
    const yaw = Math.atan2(Math.sin(angle), Math.cos(angle));
    onObjectsChange(objects.map(item => item.id === obj.id ? { ...item, rotation: [0, yaw, 0] } : item));
  }

  function move(obj: Studio3DObjectInstance, axis: 0 | 1 | 2, next: number) {
    if (!Number.isFinite(next)) return;
    const position: [number, number, number] = [...obj.position];
    position[axis] = Math.round(Math.min(10, Math.max(-10, next)) * 100000) / 100000;
    onObjectsChange(objects.map(item => item.id === obj.id ? { ...item, position } : item));
  }

  function presetButton(preset: StudioRoomLayoutPreset) {
    const label = roomLabels[preset.id];
    return (
      <button type="button" key={preset.id} data-testid={"stage-room-preset-" + preset.id} className={BUTTON}
        onClick={() => { setSelectedId(null); onApplyRoomPreset(preset.id); }}>
        {label ? bt(...label) : preset.label} ({preset.objects.length})
      </button>
    );
  }

  const axes = [bt("X 좌우", "X horizontal"), bt("Y 높이", "Y height"), bt("Z 앞뒤", "Z depth")];
  const hasPlan = objects.some(item => item.visible);
  const sets = GRID + " @[900px]/roomplan:grid-cols-2";
  return (
    <section className={"grid min-w-0 grid-cols-1 items-start gap-3 break-keep text-xs leading-relaxed text-fg [overflow-wrap:anywhere] " +
      "@[900px]/roomplan:grid-cols-[1fr_1.5fr_1.25fr]" +
      (hasPlan ? " @[1160px]/roomplan:grid-cols-[0.92fr_1.64fr_1.16fr_1.07fr]" : "")}
      data-studio-shortcut-boundary="true" aria-label={bt("소품 배치 준비", "Prepare a prop layout")}>
      <div className="min-w-0 space-y-1.5">
        <h4 className="text-sm font-semibold">{bt("장면별 세트", "Scene sets")}</h4>
        <p>{bt("세트를 고르면 배치 목록이 바뀝니다.", "Choosing a set replaces the current list.")}</p>
        <div className={sets}>{rooms.filter(preset => primaryRooms.has(preset.id)).map(presetButton)}</div>
        <details>
          <summary className={CONTROL + " cursor-pointer py-3 font-semibold"}>{bt("다른 세트 보기", "More sets")}</summary>
          <div className={sets + " @[900px]/roomplan:max-h-40 @[900px]/roomplan:overflow-y-auto @[900px]/roomplan:p-1"}>{rooms.filter(preset => !primaryRooms.has(preset.id)).map(presetButton)}</div>
        </details>
      </div>

      <PropPicker remaining={MAX_OBJECTS - objects.length} count={count} add={add} />

      <div className="min-w-0 space-y-1.5" data-testid="stage-layout-objects">
        <div className="flex flex-col gap-1.5 @[900px]/roomplan:flex-row @[900px]/roomplan:flex-wrap @[900px]/roomplan:items-baseline @[900px]/roomplan:justify-between">
          <h4 ref={listTitle} tabIndex={-1} className={"text-sm font-semibold " + STUDIO_FOCUS_RING} aria-live="polite">{bt("배치 목록", "Layout list")} ({objects.length}/{MAX_OBJECTS})</h4>
          <p role={noSpace ? "alert" : undefined} ref={noSpace ? revealPosition : undefined}>{noSpace
            ? bt("빈자리가 없습니다. 소품을 옮기거나 지운 뒤 다시 시도하세요.", "No space left. Move or remove a prop and try again.")
            : full
              ? bt("목록이 꽉 찼습니다. 소품을 지운 뒤 추가하세요.", "List full. Remove a prop to add another.")
              : bt("같은 소품은 3개까지", "Up to 3 of each prop")}</p>
        </div>
        {objects.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-2">
            {r3c07StatusText("studio.panelStatus.r3c07.multiObject.objectsEmpty", "배치된 3D 소품이 없어요. 룸 프리셋을 적용하거나 모델을 추가하세요.")}
          </p>
        ) : (
          <ul className="max-h-80 space-y-1 overflow-y-auto p-1 @[900px]/roomplan:space-y-0.5">
            {objects.map((obj, index) => {
              const selected = obj.id === selectedId;
              const name = cleanName(obj.name);
              const degrees = Math.round(studioRoomObjectHeading(obj));
              return (
                <li key={obj.id} className="rounded-lg border border-line bg-card">
                  <div className="flex flex-wrap items-center">
                    <button type="button" aria-expanded={selected} className={CONTROL + " flex flex-1 basis-24 items-center gap-1 px-1 text-left font-semibold aria-expanded:bg-accent-soft"}
                      aria-label={name + " " + bt("위치 조절", "Position")}
                      onClick={() => setSelectedId(selected ? null : obj.id)}>
                      <ChevronDown size={16} aria-hidden className={selected ? "shrink-0 rotate-180" : "shrink-0"} />
                      {obj.visible && <span aria-hidden className={"hidden size-5 shrink-0 items-center justify-center rounded-full tabular-nums @[1160px]/roomplan:inline-flex " +
                        (selected ? "bg-accent text-on-accent" : "bg-raised text-fg")}>{index + 1}</span>}
                      <span className="min-w-0">{name}<span className="block font-normal">{bt("위치 조절", "Position")}</span></span>
                    </button>
                    <div className="ml-auto flex flex-wrap">
                      <button type="button" className={ICON} onClick={() => onSnapToFloor(obj.id)}
                        aria-label={name + " " + bt("바닥 스냅", "Snap to floor")} title={bt("바닥에 놓기", "Snap to floor")}>
                        <ArrowDownToLine size={17} aria-hidden />
                      </button>
                      <button type="button" className={ICON} disabled={!canAdd(obj.modelUrl)}
                        onClick={event => {
                          if (!findStudioRoomObjectPosition(obj, objects)) {
                            setBlockedList(objects);
                            return;
                          }
                          setBlockedList(null);
                          if (objects.length + 1 === MAX_OBJECTS || count(obj.modelUrl) + 1 === MAX_SAME_MODEL) {
                            event.currentTarget.closest("li")?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus();
                          }
                          onDuplicate(obj.id);
                        }}
                        aria-label={name + " " + bt("복제", "Duplicate")} title={bt("복제", "Duplicate")}>
                        <Copy size={16} aria-hidden />
                      </button>
                      <button type="button" className={ICON} onClick={event => {
                        // 제거 직후의 Delete나 실행 취소가 뒤쪽 장면으로 전달되지 않게 한다.
                        const row = event.currentTarget.closest("li");
                        const nearby = row?.nextElementSibling ?? row?.previousElementSibling;
                        (nearby?.querySelector<HTMLButtonElement>("button[aria-expanded]") ?? listTitle.current)?.focus();
                        if (selected) setSelectedId(null);
                        onRemove(obj.id);
                      }}
                        aria-label={name + " " + bt("삭제", "Remove")} title={bt("삭제", "Remove")}>
                        <Trash2 size={16} aria-hidden />
                      </button>
                    </div>
                  </div>
                  {selected && <div ref={revealPosition} className="space-y-1 px-2 pb-2">
                    {onReleaseTabletopProps && hasTabletopProps?.(obj.id) && (
                      <div className="space-y-1 rounded-lg bg-accent-soft p-2">
                        <p>{bt("상판 위 소품도 함께 움직이고 회전합니다. 받침을 삭제하면 소품은 바닥으로 내려갑니다. 높이를 유지하려면 먼저 연결을 해제하세요.",
                          "Tabletop props move and turn with this table. Removing it lowers them to the floor. Detach first to keep their height.")}</p>
                        <button type="button" className={BUTTON + " w-full"} onClick={event => {
                          event.currentTarget.closest("li")?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus();
                          onReleaseTabletopProps(obj.id);
                        }}>{bt("상판 소품 연결 해제", "Detach tabletop props")}</button>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold tabular-nums">{bt("방향", "Facing")} {degrees}°</span>
                      <div className="flex items-center">
                        <button type="button" className={ICON} onClick={() => turn(obj, -1)}
                          aria-label={name + " " + bt("왼쪽으로 15도", "Turn left 15 degrees")}>
                          <ArrowLeft aria-hidden size={16} />
                        </button>
                        <button type="button" className={BUTTON} onClick={() => turn(obj, 0)}
                          aria-label={name + " " + bt("정면", "Face front")}>{bt("정면", "Front")}</button>
                        <button type="button" className={ICON} onClick={() => turn(obj, 1)}
                          aria-label={name + " " + bt("오른쪽으로 15도", "Turn right 15 degrees")}>
                          <ArrowRight aria-hidden size={16} />
                        </button>
                      </div>
                    </div>
                    {([0, 1, 2] as const).map(axis => {
                      const label = name + " " + axes[axis];
                      const value = obj.position[axis];
                      return (
                        <div key={axis}>
                          <div className="flex flex-wrap justify-between gap-1 font-semibold">
                            <span>{axes[axis]}</span><span className="tabular-nums">{value.toFixed(3)} m</span>
                          </div>
                          <div className="flex items-center">
                            <button type="button" className={ICON} aria-label={label + " " + bt("1cm 줄이기", "Decrease by 1 cm")}
                              disabled={value <= -10} onClick={event => {
                                if (value <= -9.99) event.currentTarget.parentElement?.querySelector("input")?.focus();
                                move(obj, axis, value - 0.01);
                              }}>
                              <Minus size={16} aria-hidden />
                            </button>
                            <input type="range" className={"h-11 min-w-11 flex-1 accent-accent " + STUDIO_FOCUS_RING}
                              aria-label={label} aria-valuetext={value.toFixed(3) + " m"} value={value}
                              min={-10} max={10} step={0.01} onChange={event => move(obj, axis, event.currentTarget.valueAsNumber)} />
                            <button type="button" className={ICON} aria-label={label + " " + bt("1cm 늘리기", "Increase by 1 cm")}
                              disabled={value >= 10} onClick={event => {
                                if (value >= 9.99) event.currentTarget.parentElement?.querySelector("input")?.focus();
                                move(obj, axis, value + 0.01);
                              }}>
                              <Plus size={16} aria-hidden />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {hasPlan && <StudioRoomLayoutPlan objects={objects} selectedId={selectedId} selectedName={active && cleanName(active.name)} />}
    </section>
  );
}
