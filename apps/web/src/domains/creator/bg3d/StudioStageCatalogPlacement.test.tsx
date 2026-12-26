// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioStageCatalogPlacement } from "./StudioStageCatalogPlacement";
import { resolveGenreStarterBundleSpawnPlan } from "./studio-stage-mcp-asset-packs";

afterEach(cleanup);

it("남은 책상을 확인할 수 없으면 보류하고 명시적으로 한 묶음 더 놓을 때는 새 구도를 전달한다", async () => {
  const id = "noir-detective-nightshift";
  const full = resolveGenreStarterBundleSpawnPlan(id, []);
  const desk = full[0];
  const h = {
    customModels: [{ id: "desk", modelId: "stored", visible: false }],
    attachmentByStorageModelIdRef: { current: new Map([["stored", { hash: "sha256:" + desk.sha256 }]]) },
    isTransforming: false,
  };
  const onNotice = vi.fn();
  const onSpawnBundle = vi.fn().mockResolvedValue(undefined);
  render(<StudioStageCatalogPlacement h={h} profile="desktop" busy={false} onNotice={onNotice} onSpawnBundle={onSpawnBundle} />);
  const click = () => act(async () => { fireEvent.click(screen.getByTestId("unified-genre-bundle-" + id)); });
  await click();
  expect(onNotice).toHaveBeenLastCalledWith(expect.stringContaining("원래 자리"));
  expect(onSpawnBundle).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: "묶음에 이미 있는 소재도 추가" }));
  h.isTransforming = true;
  await click();
  expect(onNotice).toHaveBeenLastCalledWith(expect.stringContaining("편집이 끝나면"));
  expect(onSpawnBundle).not.toHaveBeenCalled();
  h.isTransforming = false;
  await click();
  expect(onSpawnBundle).toHaveBeenCalledTimes(1);
  expect(onSpawnBundle.mock.calls[0][1]).toHaveLength(full.length);
  expect(onSpawnBundle.mock.calls[0][1][0].initialCamera).toBeDefined();
});
