// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findAttributedStageModel } from "../contracts/studio-bg3d-attributed-props";
import * as review from "./studio-stage-catalog-review";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES } from "./studio-stage-webtoon-scenes";
import { CERAMIC_WORKSHOP, WORKSHOP_SCENE } from "./studio-stage-workshop";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";

const title = "공방에서 나눈 첫인사";
const host = { importMarketplaceModelFiles: vi.fn() };
const prop = { id: "bench", modelId: "seat", name: "의자" };
const card = () => screen.getByRole("button", { name: /^공방에서 나눈 첫인사 추가/u });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("빈 장면에서 공방과 두 인물 놓기", () => {
  it("휴대폰에서는 첫 장면과 공방을 오가며 살펴본 뒤 아래 단추 하나로 지금 고른 장면을 시작한다", () => {
    const add = vi.fn<AddWebtoonModels>(), onExpand = vi.fn();
    const target = document.createElement("div"), start = document.createElement("div");
    const h = { ...host, deviceQuality: { profile: "mobile" } };
    const view = (compact: boolean) => <StudioWebtoonStageLibrary h={h} busy={false} goal="background" onAdd={add}
      preview={{ target, onClose: vi.fn(), compact: compact ? { sheet: "full", onExpand, start } : null }} />;
    const { rerender } = render(view(true));
    const preview = within(target);
    const enlarge = preview.getByRole("button", { name: "장면 크게 보기" });
    expect(enlarge.textContent).toContain(WEBTOON_STAGE_SCENES[0].labelKo);
    fireEvent.click(preview.getByRole("button", { name: "이전 장면 보기" }));
    expect(enlarge.textContent).toContain(title);
    expect(within(start).getByRole("button", { name: "이 장면으로 시작 · " + title })).toBeTruthy();
    fireEvent.click(enlarge);
    expect(onExpand).toHaveBeenCalledOnce();
    rerender(view(false));
    expect(preview.getByRole("img").getAttribute("alt")).toBe(title);
    fireEvent.click(preview.getByRole("button", { name: "다음 장면 보기" }));
    expect(preview.getByRole("img").getAttribute("alt")).toBe(WEBTOON_STAGE_SCENES[0].labelKo);
    rerender(view(true));
    expect(add).not.toHaveBeenCalled();
    const scene = WEBTOON_STAGE_SCENES[1];
    fireEvent.focus(screen.getByTestId("webtoon-stage-add-" + scene.id));
    fireEvent.click(within(start).getByRole("button", { name: "이 장면으로 시작 · " + scene.labelKo }));
    expect(add).toHaveBeenCalledExactlyOnceWith(scene.labelKo, planWebtoonStageScene(scene, "mobile", true));
  });

  it.each(["desktop", "mobile"] as const)("%s에서 카드와 미리보기가 같은 모델 세 개를 한 번에 전달한다", profile => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const target = document.createElement("div"), start = document.createElement("div");
    const compact = profile === "mobile" ? { sheet: "full" as const, onExpand: vi.fn(), start } : null;
    render(<StudioWebtoonStageLibrary h={{ ...host, deviceQuality: { profile } }} goal="background"
      preview={{ target, compact, onClose: vi.fn() }} busy={false} onAdd={onAdd} />);
    const button = card();
    const { thumbnailUrl, models } = WORKSHOP_SCENE;
    expect(button.querySelector("img")?.getAttribute("src")).toBe(thumbnailUrl);
    expect(button.textContent).toContain("CC BY 4.0");
    expect(models).toHaveLength(3);
    expect(models.filter(({ entry }) => entry.kind === "stage-prop").map(({ entry }) => entry.id)).toEqual([CERAMIC_WORKSHOP.id]);
    for (const { entry } of models) {
      const model = findAttributedStageModel("sha256:" + entry.sha256);
      if (!model) throw new Error(entry.id);
      expect(button.textContent).toContain(model.provenance.author);
      if (entry.kind === "rigged-character") expect(button.textContent).toContain(entry.labelKo);
    }
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("data-stage-previewing")).toBe("true");
    expect(target.querySelector("img")?.getAttribute("src")).toBe(thumbnailUrl);
    expect(onAdd).not.toHaveBeenCalled();
    if (compact) fireEvent.click(within(start).getByRole("button", { name: "이 장면으로 시작 · " + title }));
    else fireEvent.click(button, { detail: 0 });
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(title, models, expect.any(Function));
  });

  it("공방만 검색해도 실제 미리보기가 남고 배경만 요청하거나 다른 배역을 고르면 제안하지 않는다", () => {
    const onAdd = vi.fn<AddWebtoonModels>(), target = document.createElement("div");
    const { rerender } = render(<StudioWebtoonStageLibrary h={host} goal="background" onAdd={onAdd}
      preview={{ target, onClose: vi.fn() }} busy={false} />);
    fireEvent.click(screen.getByTestId("webtoon-stage-filter-toggle"));
    const search = screen.getByRole("searchbox", { name: "장면 검색" });
    fireEvent.change(search, { target: { value: "공방에서 나눈 첫인사 CC BY" } });
    expect(within(target).getByRole("img").getAttribute("alt")).toBe(title);
    expect(within(target).queryByRole("button", { name: "이전 장면 보기" })).toBeNull();
    expect(within(target).queryByRole("button", { name: "다음 장면 보기" })).toBeNull();
    expect(screen.queryByText("조건에 맞는 항목이 없어요.")).toBeNull();
    fireEvent.click(within(target).getByRole("button", { name: "이 장면으로 시작" }));
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(title, WORKSHOP_SCENE.models, expect.any(Function));
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    expect(screen.queryByTestId("studio-workshop-scene")).toBeNull();
    expect(within(target).queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "인물과 함께" }));
    expect(card()).toBeTruthy();
    rerender(<StudioWebtoonStageLibrary h={host} goal="background" busy={false} cast={["hajun", "eunha"]} onAdd={onAdd} />);
    expect(screen.queryByTestId("studio-workshop-scene")).toBeNull();
  });

  it("가져오는 동안은 버튼을 잠그고 클릭 이후에도 새로 들어온 물체를 확인한다", () => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const live = { customModels: [] as (typeof prop)[] };
    const h = { ...host, physicsRuntimeSourceRef: { current: live } };
    const view = (busy: boolean) => <StudioWebtoonStageLibrary h={h} goal="background" busy={busy} onAdd={onAdd} />;
    const { rerender } = render(view(true));
    expect(card().hasAttribute("disabled")).toBe(true);
    fireEvent.click(card());
    expect(onAdd).not.toHaveBeenCalled();
    rerender(view(false));
    const button = card();
    fireEvent.click(button);
    const current = onAdd.mock.calls[0][2];
    expect(current?.()).toBe(true);
    live.customModels.push(prop);
    expect(current?.()).toBe(false);
    fireEvent.click(button);
    expect(onAdd).toHaveBeenCalledOnce();
    rerender(view(false));
    expect(screen.queryByTestId("studio-workshop-scene")).toBeNull();
  });

  it("선택 교체 중이거나 모델 하나라도 검수 보류 상태이면 공방 묶음을 열지 않는다", () => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const h = { ...host, customModels: [prop], selectedIds: new Set([prop.id]),
      genericModelClassifications: new Map([[prop.modelId, "prop"]]) };
    const { rerender } = render(<StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 교체" }));
    expect(screen.queryByTestId("studio-workshop-scene")).toBeNull();
    const selectable = review.canSelectStudioStageCatalogEntry;
    vi.spyOn(review, "canSelectStudioStageCatalogEntry").mockImplementation(entry =>
      entry.id !== CERAMIC_WORKSHOP.id && selectable(entry));
    rerender(<StudioWebtoonStageLibrary h={host} goal="background" busy={false} onAdd={onAdd} />);
    expect(screen.queryByTestId("studio-workshop-scene")).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
  });
});

it("인물 검색은 공방 손님과 선생님을 함께 찾고 각 배우의 태그와 출처로 좁힌다", () => {
  const onAdd = vi.fn<AddWebtoonModels>();
  render(<StudioWebtoonStageLibrary h={host} goal="character" busy={false} onAdd={onAdd} />);
  const search = screen.getByRole("searchbox", { name: "인물 검색" });
  const find = (value: string) => fireEvent.change(search, { target: { value } });
  find("공방");
  expect(screen.getByRole("button", { name: /^도예 선생님 추가/u })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^전시 기획자 추가/u })).toBeTruthy();
  find("갤러리 CC BY");
  expect(screen.getByRole("button", { name: /^전시 기획자 추가/u })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^도예 선생님 추가/u })).toBeNull();
  find("판타지 천문대");
  expect(screen.getByRole("button", { name: /^별지도 기록관 추가/u })).toBeTruthy();
  expect(onAdd).not.toHaveBeenCalled();
});
