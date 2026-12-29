// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";
import { fitStudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";
import { TABLE_PROP_MODELS, STAGE_TABLE_PROPS } from "./studio-stage-table-props";

afterEach(cleanup);

describe("빈 장면에서 시작하는 소품 컷", () => {
  it("역 배경을 첫 화면에 두고 종류와 이름으로 찾거나 검색 조건을 초기화한다", () => {
    const h = { importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" } };
    render(<StudioWebtoonStageLibrary h={h} goal="props" busy={false} onAdd={vi.fn()} />);
    const filter = screen.getByRole("combobox", { name: "소품 종류" });
    const input = screen.getByRole("searchbox", { name: "건물과 소품 검색" });
    const visibleIds = () => screen.getAllByTestId(/^webtoon-stage-add-/u)
      .map(el => el.getAttribute("data-testid")?.slice("webtoon-stage-add-".length));
    expect(visibleIds().slice(0, 4)).toContain("station");
    const choose = (value: string) => fireEvent.change(filter, { target: { value } });
    choose("tabletop");
    expect(visibleIds()).toEqual(STAGE_TABLE_PROPS.map(({ entry }) => entry.id));
    choose("companion");
    expect(visibleIds().sort()).toEqual(["webtoon-ribbon-cat", "webtoon-scarf-corgi"]);
    choose("furniture");
    expect(visibleIds().sort()).toEqual([
      "caster-wheel-bench",
      "linden-stool",
      "linden-tea",
      "mint",
      "stage-prop-neon-bench",
      "stage-prop-rune-chest",
      "stage-prop-school-desk",
      "stage-prop-vending-machine",
    ]);
    fireEvent.change(input, { target: { value: "한옥 찻집" } });
    expect(screen.queryAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(0);
    choose("backdrop");
    expect(visibleIds()).toEqual(["teahouse-porch"]);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(visibleIds()).toHaveLength(12);
    expect(document.activeElement).toBe(input);
  });

  it.each([WORKSHOP_SEAT, ...STAGE_TABLE_PROPS])("$entry.labelKo의 실측 바닥점과 네 모서리를 가로·세로 프레임에 담는다", ({ entry, asset }) => {
    const add = vi.fn<AddWebtoonModels>();
    const captured: string[] = [];
    const h = { importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" }, sharedCharacterCaptureElementIds: captured };
    render(<StudioWebtoonStageLibrary h={h} goal="props" busy={false} onAdd={add} />);
    const field = screen.getByRole("searchbox", { name: "건물과 소품 검색" });
    fireEvent.change(field, { target: { value: asset.tags[0] + " " + entry.labelKo } });
    const button = screen.getByTestId("webtoon-stage-add-" + entry.id);
    expect(button.getAttribute("aria-label")).toContain("CC BY 4.0");
    expect(button.querySelector("img")?.getAttribute("src")).toBe(entry.thumbnailUrl);
    fireEvent.click(button);
    expect(add).toHaveBeenCalledOnce();
    const [label, models, current] = add.mock.calls[0];
    expect(label).toBe(entry.labelKo);
    expect(models).toHaveLength(1);
    const { initialCamera } = models[0];
    expect(models[0]).toMatchObject({ entry, positionOffset: [0, 0, 0] });
    if (!initialCamera || !current) throw new Error("첫 소품의 전용 구도가 없습니다.");
    expect(current()).toBe(true);
    for (const aspect of [375 / 812, 1, 1440 / 900]) {
      const view = fitStudioStageInitialCamera(initialCamera, aspect);
      if (!view) throw new Error("소품의 카메라 범위를 벗어났습니다.");
      const lens = new PerspectiveCamera(view.fovDegrees, aspect);
      lens.position.set(...view.position);
      lens.lookAt(...view.target);
      lens.zoom = view.zoom ?? 1;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      let extent = 0;
      for (const x of [-0.5, 0, 0.5]) for (const y of [0, 1]) for (const z of [-0.5, 0, 0.5]) {
        const pt = new Vector3(x * asset.bounds[0], y * asset.bounds[1], z * asset.bounds[2]).project(lens);
        expect(Math.abs(pt.z)).toBeLessThan(1);
        extent = Math.max(extent, Math.abs(pt.x), Math.abs(pt.y));
      }
      expect(extent).toBeCloseTo(0.86, 2);
    }
    captured.push("actor");
    expect(current()).toBe(false);
    fireEvent.click(button);
    expect(add).toHaveBeenLastCalledWith(entry.labelKo, [{ entry }]);
  });

  it("실행 취소로 비운 무대에서는 사용자가 맞춘 카메라를 유지한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const { entry } = TABLE_PROP_MODELS["eclipse-key"];
    const h = { importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" }, canRedo: true };
    render(<StudioWebtoonStageLibrary h={h} goal="props" busy={false} onAdd={add} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "단서" } });
    fireEvent.click(screen.getByTestId("webtoon-stage-add-" + entry.id));
    expect(add).toHaveBeenCalledExactlyOnceWith(entry.labelKo, [{ entry }]);
  });
});
