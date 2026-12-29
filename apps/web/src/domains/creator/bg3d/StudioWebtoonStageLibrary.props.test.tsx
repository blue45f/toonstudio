// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { handPropLabel } from "../vrm/studio-vrm-prop-hands";
import { isStudioPropModelSelectable, isStudioVrmPropSelectable } from "../vrm/studio-vrm-prop-quality-policy";
import { VRM_PROPS } from "../vrm/studio-vrm-props";
import { isStudioSceneOnlyProp } from "../vrm/studio-vrm-scene-objects";
import { findStudioBg3dEssentialAsset, listStudioBg3dEssentialAssetsByCategory,
  resolveStudioBg3dRefinedV8PropCounterpart } from "./studio-bg3d-essential-pose-prop-catalog";
import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { importStageActors } from "./studio-stage-actor-spawner";
import * as review from "./studio-stage-catalog-review";
import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function shelf() {
  const add = vi.fn<AddWebtoonModels>();
  const host = { importMarketplaceModelFiles: vi.fn().mockResolvedValue(true) };
  const view = (busy: boolean) => <StudioWebtoonStageLibrary h={host} goal="props" busy={busy} onAdd={add} />;
  const { rerender } = render(view(false));
  const input = screen.getByRole("searchbox", { name: "건물과 소품 검색" });
  const search = (value: string) => fireEvent.change(input, { target: { value } });
  return { host, input, search, add, lock: () => rerender(view(true)) };
}

const readAsset: typeof fetch = async input => {
  const path = new URL(String(input), "https://toonstudio.test").pathname;
  return new Response(Uint8Array.from(readFileSync(join(import.meta.dirname, "../../../../public", path))));
};

describe("인물 편집에서 안내한 장면 소품 검색", () => {
  it("검색할 때만 우편함 두 판본을 구별해 보여 주고 선택한 원본 하나만 보낸다", () => {
    const { host, add, search, input, lock } = shelf();
    const id = "webtoon-stage-add-original-3d-mailbox";
    expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "소품 종류" }), { target: { value: "furniture" } });
    expect(screen.queryByTestId(id)).toBeNull();
    search("우편함");
    expect(screen.getAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(2);
    const original = screen.getByRole("button", { name: "거리 우편함 추가 · 원본" });
    expect(original.querySelector("img")).toBeNull();
    expect(original.querySelector('svg[viewBox="0 0 96 60"] path')?.getAttribute("d")).toBeTruthy();
    const refined = screen.getByRole("button", { name: /거리 우체통.*추가 · 개선형/u });
    expect(refined.querySelector("img")?.getAttribute("src")).toContain("/refined-v8/thumbnails/mailbox.png");
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(original);
    expect(add).toHaveBeenCalledExactlyOnceWith("거리 우편함", [{ entry: expect.objectContaining({
      id: "original-3d-mailbox", assetUrl: "/assets/3d/mailbox.glb", mount: "floor",
    }) }]);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId(id)).toBeNull();
    search("MAILBOX 개선형");
    expect(screen.queryByTestId(id)).toBeNull();
    lock();
    fireEvent.click(screen.getByRole("button", { name: /거리 우체통.*추가 · 개선형/u }));
    expect(add).toHaveBeenCalledTimes(1);
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("현재 선택 가능한 장면 소품의 한·영 이름이 모두 같은 파일 한 개로 이어진다", () => {
    const { add, search } = shelf();
    const entries = [...STUDIO_STAGE_QUICK_PROP_CATALOG.filter(entry => entry.besideCast), ...STAGE_SEARCH_PROPS];
    expect(new Set(entries.map(entry => entry.assetUrl)).size).toBe(entries.length);
    for (const prop of VRM_PROPS) {
      if (!isStudioSceneOnlyProp(prop.id) || !isStudioVrmPropSelectable(prop.id)) continue;
      const source = prop.geometrySource;
      if (source.kind !== "gltf") throw new Error(prop.id);
      const entry = entries.find(item => item.assetUrl === source.url);
      if (!entry) throw new Error(prop.id);
      for (const name of [prop.label, handPropLabel(prop.id, (_, en) => en)]) {
        search(name);
        fireEvent.click(screen.getByTestId("webtoon-stage-add-" + entry.id));
        expect(add).toHaveBeenLastCalledWith(entry.labelKo, [{ entry }]);
      }
    }
    for (const query of ["몬스테라", "라면", "monstera", "ramen"]) {
      search(query);
      expect(screen.queryAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(0);
    }
  });

  it("선택이 보류된 파일은 감추고 같은 계열의 다른 파일은 유지한다", () => {
    const selectable = review.canSelectStudioStageCatalogEntry;
    vi.spyOn(review, "canSelectStudioStageCatalogEntry").mockImplementation(entry =>
      entry.id !== "original-3d-mailbox" && selectable(entry));
    const { search } = shelf();
    search("우편함");
    expect(screen.queryByTestId("webtoon-stage-add-original-3d-mailbox")).toBeNull();
    expect(screen.getAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(1);
  });

  it("모든 파일의 길이·해시를 실제 가져오기로 검사하고 프리셋의 이름과 배치 방식을 지킨다", async () => {
    const originals = listStudioBg3dEssentialAssetsByCategory("original-scene-prop-3d");
    for (const entry of STAGE_SEARCH_PROPS) {
      const asset = findStudioBg3dEssentialAsset(entry.id);
      const original = originals.find(item => item.id === entry.id || resolveStudioBg3dRefinedV8PropCounterpart(item)?.id === entry.id);
      if (!asset || !original) throw new Error(entry.id);
      expect(isStudioPropModelSelectable(asset.glbUrl)).toBe(true);
      expect(entry).toMatchObject({ labelKo: asset.labelKo, labelEn: asset.labelEn, assetUrl: asset.glbUrl });
      const importer = vi.fn().mockResolvedValue(true);
      await expect(importStageActors({ importMarketplaceModelFiles: importer }, [{ entry }], readAsset), entry.id).resolves.toBe(true);
      expect(importer).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ size: entry.byteLength })],
        { status: "public-domain", licenseName: asset.license, commercialUse: true, attributionRequired: false },
        undefined, original.mount ?? "free", [{
          classification: "prop", label: asset.labelKo,
          ...(entry.besideCast?.liftMeters && { position: [0, entry.besideCast.liftMeters, 0] }),
          // 게임기의 화면은 원본 -Z를 향하므로 빈 장면에서도 정면 방향을 보존한다.
          ...(entry.id === "original-3d-arcade-game-cabinet" && { rotationYRadians: -Math.PI }),
        }], undefined, undefined, expect.any(Function));
    }
  });

  it("원고가 바뀌면 검색에서 시작한 가져오기도 취소한다", async () => {
    const { host, add, search } = shelf();
    search("우편함");
    fireEvent.click(screen.getByTestId("webtoon-stage-add-original-3d-mailbox"));
    const controller = new AbortController();
    const result = importStageActors({ ...host, beginStageImport: () => ({
      signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: true,
    }) }, add.mock.calls[0][1], readAsset);
    controller.abort();
    await expect(result).resolves.toBe(false);
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });
});
