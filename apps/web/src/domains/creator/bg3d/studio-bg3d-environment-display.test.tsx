// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { AssetCard } from "./StudioBg3dSceneAssistantChrome";
import { copyStudioBg3dBundledEnvironmentLibraryEntries } from "./studio-bg3d-bundled-environment-library";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { describeStudioBg3dEnvironmentUse, orderStudioBg3dEnvironmentCards } from "./studio-bg3d-environment-display";

afterEach(cleanup);
const entries = Object.freeze(copyStudioBg3dBundledEnvironmentLibraryEntries());
const ko = (label: string) => label;
function entryFor(fileName: string) {
  const entry = entries.find(item => getStudioBg3dEnvironmentAsset(item.id)?.fileName === fileName);
  if (!entry) throw new Error(`선택 가능한 번들에서 ${fileName}을 찾을 수 없습니다.`);
  return entry;
}

describe("3D 배경 카드 표시", () => {
  it("추천 장소를 먼저 보여 주고 구도용 모형은 뒤에 두되 허용된 항목을 그대로 보존한다", () => {
    const ordered = orderStudioBg3dEnvironmentCards(entries);
    expect(ordered.slice(0, 8).map(item => getStudioBg3dEnvironmentAsset(item.id)?.fileName)).toEqual([
      "kr_modern_apartment_living.glb", "kr_atelier_cafe_interior.glb",
      "kr_seoul_alley_street_hero.glb", "rofan_imperial_palace_hall_balcony.glb",
      "botanical_glasshouse.glb", "coastal_signal_station.glb",
      "botanical_illustration_room.glb", "hangang_riverside_pavilion.glb",
    ]);
    expect(ordered).toHaveLength(entries.length);
    expect(new Set(ordered)).toEqual(new Set(entries));
    const environments = ordered.filter(item => getStudioBg3dEnvironmentAsset(item.id)?.kind !== "prop");
    const models = environments.filter(item => describeStudioBg3dEnvironmentUse(item, ko) === "구도용 모형");
    const sets = environments.filter(item => describeStudioBg3dEnvironmentUse(item, ko)?.startsWith("소형 세트"));
    expect(sets).toHaveLength(8);
    expect(describeStudioBg3dEnvironmentUse(entryFor("webtoon_neighborhood_bus_stop.glb"), ko)).toBe("소형 세트 · 정류장 벤치 앞");
    expect(models).toHaveLength(4);
    expect(environments.slice(-12)).toEqual([...sets, ...models]);
    expect(environments.slice(-models.length)).toEqual(models);
    expect(models).toContain(entryFor("webtoon_street_prop_pack.glb"));
    expect(orderStudioBg3dEnvironmentCards(ordered)).toEqual(ordered);
  });

  it("개인 모델과 단품 소품의 위치를 유지하고 검색에서 제외된 항목을 되살리지 않는다", () => {
    const guide = entryFor("webtoon_neighborhood_bus_stop.glb");
    const local = { ...guide, source: "sqlite-opfs" as const, id: "local" };
    const apartment = entryFor("kr_modern_apartment_living.glb");
    const props = entries.filter(item => getStudioBg3dEnvironmentAsset(item.id)?.kind === "prop");
    expect(props).toEqual(expect.arrayContaining([
      entryFor("neighborhood-bench-desktop.glb"), entryFor("study-desk-desktop.glb"),
      entryFor("reading-lamp-desktop.glb"), entryFor("pottery-wheel.glb"),
    ]));
    const group = [guide, local, ...props, apartment];
    expect(orderStudioBg3dEnvironmentCards(group)).toEqual([apartment, local, ...props, guide]);
    for (const item of [local, ...props]) expect(describeStudioBg3dEnvironmentUse(item, ko)).toBeUndefined();
    expect(orderStudioBg3dEnvironmentCards([guide])).toEqual([guide]);
  });

  it("버튼 이름과 이미지, 비활성 상태, 선택할 원본을 유지하며 용도만 번역한다", () => {
    const item = entryFor("stylized_cafe_interior.glb");
    const onAdd = vi.fn();
    const { lang, setLang } = useI18n.getState();
    const card = (disabled: boolean) => <AssetCard asset={item} disabled={disabled} onAdd={onAdd} />;
    const view = render(card(true));
    try {
      const button = screen.getByRole("button", {
        name: `${item.name} 장면에 놓고 위치를 정해요`, description: "세부 구도 · 카페 카운터",
      });
      expect(button.querySelector("img")?.getAttribute("src")).toBe(item.thumbnail);
      fireEvent.click(button);
      expect(onAdd).not.toHaveBeenCalled();
      view.rerender(card(false));
      fireEvent.click(button);
      expect(onAdd).toHaveBeenCalledWith(item);
      act(() => setLang("en"));
      expect(screen.getByText("Detail shot · Café counter")).toBeTruthy();
      view.rerender(<AssetCard asset={entryFor("fashion_boutique.glb")} disabled={false} onAdd={onAdd} />);
      expect(screen.getByText("Layout model")).toBeTruthy();
    } finally {
      act(() => setLang(lang));
    }
  });
});
