// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BoxGeometry, Group, Mesh } from "three";
import { afterEach, expect, it, vi } from "vitest";

import { WORKSHOP_STOOL } from "../contracts/studio-bg3d-attributed-props";
import { createHost } from "./studio-bg3d-assistant-test-host";
import * as contact from "./studio-stage-floor-contact";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";
import { StudioStageSeatTools, type AddStageFurniture } from "./StudioStageSeatTools";
import { useStageDialoguePair } from "./useStageDialoguePair";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Controls({ h, onAdd }: { h: ReturnType<typeof createHost>; onAdd: AddStageFurniture }) {
  return <StudioStageSeatTools h={h} pair={useStageDialoguePair(h)} busy={false} onAdd={onAdd} />;
}

it("네온 벤치에는 의자를 겹쳐 놓지 않고 다운로드 도중 원고·가구 변환이 바뀌면 취소한다", () => {
  const entry = findStageCatalogProp("original-3d-neom-bench-prop");
  if (!entry) throw new Error("네온 벤치가 없습니다.");
  const body = new Group(), bench = new Group().add(new Mesh(new BoxGeometry(1.9, 1, 0.4)));
  const actor = { id: "a", modelId: "webtoon-seoyun", position: [0, 0, 0] as const };
  const models = () => [actor, {
    id: "b", modelId: "stored", position: bench.position.toArray(), rotation: [0, bench.rotation.y, 0] as const,
  }];
  const h = createHost({
    cutDocumentKey: "page-1", customModels: models(), getCustomModels: models,
    primitiveObjectsRef: { current: new Map([["a", body], ["b", bench]]) },
    attachmentByStorageModelIdRef: { current: new Map([["stored", { hash: "sha256:" + entry.sha256 }]]) },
    genericModelClassifications: new Map([["webtoon-seoyun", "character"], ["stored", "prop"]]),
    importMarketplaceModelFiles: vi.fn(async () => true),
  });
  vi.spyOn(contact, "stageBodySeat").mockReturnValue({
    center: [0, 0.44, 0], floorY: 0, width: 0.32, depth: 0.32, rotationY: 0,
  });
  const add = vi.fn<AddStageFurniture>();
  const { rerender } = render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  const place = screen.getByRole("button", { name: "청자빛 의자 놓기" });
  fireEvent.click(place);
  expect(add).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("기존 가구");
  bench.position.x = 3;
  fireEvent.click(place);
  expect(add).toHaveBeenCalledTimes(1);
  const [, , isCurrent] = add.mock.calls[0];
  expect(isCurrent()).toBe(true);
  // 반 바퀴 회전하면 경계는 같지만 원고에 있던 가구의 방향은 바뀌었다.
  bench.rotation.y = Math.PI;
  expect(isCurrent()).toBe(false);
  bench.rotation.y = 0;
  bench.position.x = 0;
  expect(isCurrent()).toBe(false);
  bench.position.x = 3;
  expect(isCurrent()).toBe(true);
  rerender(<Controls h={{ ...h, cutDocumentKey: "page-2" }} onAdd={add} />);
  expect(isCurrent()).toBe(false);
});

it.each([1, 2])("%i명에게 놓을 의자를 구분하고 파일이 도착하기 전에 인물이 움직이면 취소한다", count => {
  const models = [
    { id: "a", modelId: "webtoon-seoyun", position: [-0.62, 0, 0] as const },
    { id: "b", modelId: "webtoon-dojin", position: [0.62, 0, 0] as const },
  ].slice(0, count);
  const current = new Map(models.map(model => {
    const body = new Group();
    body.position.fromArray(model.position);
    return [model.id, body] as const;
  }));
  const h = createHost({
    customModels: models, primitiveObjectsRef: { current },
    genericModelClassifications: new Map(models.map(model => [model.modelId, "character" as const])),
    importMarketplaceModelFiles: vi.fn(async () => true),
  });
  vi.spyOn(contact, "stageBodySeat").mockImplementation(body => ({
    center: [body.position.x, 0.44, 0], rotationY: body.position.x < 0 ? Math.PI / 2 : -Math.PI / 2,
    floorY: 0, width: 0.32, depth: 0.32,
  }));
  const add = vi.fn<AddStageFurniture>();
  const { unmount } = render(<Controls h={h} onAdd={add} />);
  fireEvent.click(screen.getByText("앉은 인물에 가구 맞추기"));
  expect(Boolean(screen.queryByRole("button", { name: "의자와 찻상" }))).toBe(count === 2);
  fireEvent.click(screen.getByRole("button", { name: "청자빛 의자 놓기" }));
  expect(add.mock.calls[0][1][0].entry.id).toBe("webtoon-linden-stool");
  const button = screen.getByRole("button", { name: "작업 의자 놓기" });
  expect(button.querySelector("img")?.getAttribute("src")).toBe(WORKSHOP_SEAT.asset.thumbnailUrl);
  fireEvent.click(screen.getByText("작업 의자 출처와 이용 조건"));
  expect(screen.getByText(WORKSHOP_STOOL.provenance.attribution)).toBeTruthy();
  expect(screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(WORKSHOP_STOOL.provenance.licenseUrl);
  fireEvent.click(button);
  const [, specs, isCurrent] = add.mock.calls[1];
  expect(specs).toHaveLength(1);
  expect(specs[0].entry.id).toBe(WORKSHOP_STOOL.id);
  expect(specs[0].additionalPlacements ?? []).toHaveLength(count - 1);
  expect(isCurrent()).toBe(true);
  current.get("a")!.position.x += 0.2;
  expect(isCurrent()).toBe(false);
  fireEvent.click(button);
  expect(add).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("status").textContent).toContain("다시 시도");
  unmount();
  expect(isCurrent()).toBe(false);
});
