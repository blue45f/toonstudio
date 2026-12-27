import type { StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { getStudioBg3dEnvironmentAsset, getStudioBg3dBundledAssetKind } from "./studio-bg3d-environment-catalog";

type LibraryItem = { readonly id: string; readonly source?: string };

// 원고에서 바로 쓸 수 있는 실내·거리·야외 구도를 먼저 보여 준다.
// 파일명은 번들 안에서만 대조한다. 같은 이름의 개인 파일에는 이 순서를 적용하지 않는다.
const suggested = [
  "kr_modern_apartment_living.glb",
  "kr_atelier_cafe_interior.glb",
  "kr_seoul_alley_street_hero.glb",
  "rofan_imperial_palace_hall_balcony.glb",
  "botanical_glasshouse.glb",
  "coastal_signal_station.glb",
  "botanical_illustration_room.glb",
  "hangang_riverside_pavilion.glb",
  "kr_highschool_classroom_corridor.glb",
  "kr_school_rooftop_hero.glb",
  "harbor_boat_repair_shed.glb",
];

// 세부 카메라의 유무와 별개로, 구도와 사물 배치를 잡는 데 적합한 모형만 표시한다.
const layoutModels = new Set([
  "fashion_boutique.glb",
  "police_interview_room.glb",
  "webtoon_rooftop_utility_platform.glb",
  "webtoon_street_prop_pack.glb",
]);

// 한 장면의 일부를 재현하는 배경은 생활 공간 전체를 감싼 세트와 구분한다.
const compactSets = new Set([
  "webtoon_neighborhood_bus_stop.glb",
  "webtoon_rooftop_stairwell_entry.glb",
  "webtoon_alley_food_cart.glb",
  "webtoon_one_room_furniture_cluster.glb",
  "webtoon_apartment_lobby_module.glb",
  "webtoon_hanok_courtyard_gate.glb",
  "webtoon_convenience_store_fixture_cluster.glb",
  "webtoon_neighborhood_police_box.glb",
]);

function displayFor(item: LibraryItem) {
  if (item.source !== undefined && item.source !== "sample") return;
  const asset = getStudioBg3dEnvironmentAsset(item.id);
  if (!asset || asset.kind === "prop") return;
  const index = suggested.indexOf(asset.fileName);
  const layout = layoutModels.has(asset.fileName);
  const compact = compactSets.has(asset.fileName);
  const order = index >= 0 ? index : suggested.length + (layout ? 2 : compact ? 1 : 0);
  return { order, layout, compact, subject: asset.detailCamera?.subject };
}

/** 필터를 통과한 번들 배경끼리만 자리를 바꾼다. 개인 모델과 소품은 원래 위치를 유지한다. */
export function orderStudioBg3dEnvironmentCards<T extends LibraryItem>(items: readonly T[]): readonly T[] {
  const slots: number[] = [];
  const backgrounds: { item: T; order: number }[] = [];
  items.forEach((item, index) => {
    const display = displayFor(item);
    if (!display) return;
    slots.push(index);
    backgrounds.push({ item, order: display.order });
  });
  if (backgrounds.length < 2) return items;
  const result = [...items];
  backgrounds.sort((a, b) => a.order - b.order);
  backgrounds.forEach(({ item }, index) => { result[slots[index]] = item; });
  return result;
}

export function describeStudioBg3dEnvironmentUse(item: LibraryItem, bt: (ko: string, en: string) => string) {
  const display = displayFor(item);
  if (display?.layout) return bt("구도용 모형", "Layout model");
  const subject = display?.subject;
  if (display?.compact && subject) return bt(`소형 세트 · ${subject.ko}`, `Small set · ${subject.en}`);
  return subject ? bt(`세부 구도 · ${subject.ko}`, `Detail shot · ${subject.en}`) : undefined;
}

export function classifyAssistantAsset(
  entry: { readonly id: string; readonly name: string },
  classifications: ReadonlyMap<string, string> | undefined,
): StudioBg3dAssistantGoal | null {
  const declared = classifications?.get(entry.id);
  if (declared === "character" || declared === "creature") return "character";
  if (declared === "environment") return "background";
  if (declared === "prop") return "props";
  const bundledKind = getStudioBg3dBundledAssetKind(entry.id);
  if (bundledKind === "character") return "character";
  if (bundledKind) return bundledKind === "prop" ? "props" : "background";
  const name = entry.name.toLocaleLowerCase();
  if (/character|avatar|girl|boy|woman|man|person|fairy|knight|witch|캐릭터|인물/u.test(name)) {
    return "character";
  }
  if (/background|environment|room|street|classroom|cafe|배경|공간/u.test(name)) return "background";
  return "props";
}
