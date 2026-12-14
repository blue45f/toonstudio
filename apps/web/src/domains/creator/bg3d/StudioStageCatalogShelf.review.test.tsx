// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageCatalogShelf } from "./StudioStageCatalogShelf";

afterEach(cleanup);

describe("Stage 실제 소재 선반의 시각 보류", () => {
  it("기본·검색·기존 장면에서 보류 배경과 묶음을 노출하지 않고 나머지 배경은 선택한다", () => {
    const onItem = vi.fn();
    const onBundle = vi.fn();
    render(<StudioStageCatalogShelf busy={false} onItem={onItem} onBundle={onBundle} />);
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
    expect(screen.getByTestId("unified-stage-previous-scenes").contains(screen.getByTestId("unified-tripo-item-tripo-stage-street-cafe"))).toBe(true);
    expect(onBundle).not.toHaveBeenCalled();
  });
});
