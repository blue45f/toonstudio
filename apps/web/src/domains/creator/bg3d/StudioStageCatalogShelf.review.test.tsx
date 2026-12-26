// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageCatalogShelf } from "./StudioStageCatalogShelf";
import { STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES } from "./studio-stage-mcp-asset-packs";

afterEach(cleanup);

describe("Stage 실제 소재 선반의 시각 보류", () => {
  it("묶음을 추가하기 전에 각 장르의 실제 배치 사진을 보여 준다", () => {
    const onBundle = vi.fn();
    render(<StudioStageCatalogShelf busy={false} onItem={vi.fn()} onBundle={onBundle}
      placed={[]} includeExisting={false} onIncludeExisting={vi.fn()} />);
    for (const bundle of STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES) {
      const button = screen.getByTestId("unified-genre-bundle-" + bundle.id);
      const image = button.querySelector("img");
      expect(image?.getAttribute("src")).toBe("/assets/3d/webtoon-scenes/catalog/" + bundle.id + ".webp");
      expect(image?.getAttribute("loading")).toBe("lazy");
      expect(image?.getAttribute("alt")).toBe("");
    }
    const card = screen.getByTestId("unified-genre-bundle-palace-pets");
    const photo = card.querySelector("img");
    if (!photo) throw new Error("묶음 사진이 없습니다.");
    fireEvent.error(photo);
    expect(card.querySelector("img")).toBeNull();
    fireEvent.click(card);
    expect(onBundle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "palace-pets" }));
  });

  it("기본 목록과 검색에서 보류 배경과 묶음을 노출하지 않고 나머지 배경은 선택한다", () => {
    const onItem = vi.fn();
    const onBundle = vi.fn();
    render(<StudioStageCatalogShelf busy={false} onItem={onItem} onBundle={onBundle}
      placed={[]} includeExisting={false} onIncludeExisting={vi.fn()} />);
    const assertHeldAbsent = () => {
      for (const id of ["tripo-stage-vip-hospital-ward", "tripo-stage-supreme-courtroom", "tripo-stage-kpop-dance-studio"]) {
        expect(screen.queryByTestId(`unified-tripo-item-${id}`)).toBeNull();
      }
      for (const id of ["medical-drama-vip-ward", "legal-thriller-courtroom", "kpop-trainee-dance-practice"]) {
        expect(screen.queryByTestId(`unified-genre-bundle-${id}`)).toBeNull();
      }
    };
    assertHeldAbsent();
    const search = screen.getByRole("searchbox", { name: "배경과 소품 검색" });
    for (const query of ["병실", "법정", "연습실", "courtroom", "VIP", "dance"]) {
      fireEvent.change(search, { target: { value: query } });
      assertHeldAbsent();
    }
    fireEvent.change(search, { target: { value: "" } });
    const classroom = screen.getByTestId("unified-tripo-item-tripo-stage-classroom-kit");
    fireEvent.click(classroom);
    expect(onItem).toHaveBeenCalledWith(expect.objectContaining({ id: "tripo-stage-classroom-kit" }));
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-street-cafe")).toBeNull();
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-convenience-store")).toBeNull();
    fireEvent.change(search, { target: { value: "카페" } });
    expect(screen.getByTestId("unified-meshy-item-webtoon-coffeehouse")).toBeTruthy();
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-street-cafe")).toBeNull();
    expect(onBundle).not.toHaveBeenCalled();
  });
});
