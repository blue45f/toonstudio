// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { ImageEl } from "../studio-element-model";
import { StudioLegacyFilterCompatibilityDrawer } from "./StudioLegacyFilterCompatibilityDrawer";

const selected: ImageEl = {
  id: "cut", src: "cut.png", type: "image", width: 128, height: 128, x: 0, y: 0, rotation: 0,
  vibrance: { vibrance: 16, saturation: -12 },
};

function renderDrawer() {
  const onPatch = vi.fn();
  render(
    <StudioLegacyFilterCompatibilityDrawer
      selected={selected}
      onPatch={onPatch}
      titles={{
        basicFilter: "기본 필터", colorBalance: "색상 균형", channelMixer: "채널 믹서",
        selectiveColor: "선택 색상", vibrance: "생동감", photoFilter: "사진", colorToAlpha: "색상 투명화",
        gradientMap: "그라데이션 맵", clarity: "명료도", shadowHighlight: "명암", glow: "빛",
        outline: "윤곽선", halftone: "망점", grain: "입자", inkWash: "수묵", blurFx: "흐림",
        distort: "왜곡", stylize: "표현", light: "조명", detail: "세부 묘사", sketch: "스케치",
      }}
      loadingLabel="필터 불러오는 중"
    />,
  );
  return onPatch;
}

afterEach(cleanup);

it("저장된 필터만 펼치고 부분 수정·프리셋·초기화는 선택한 속성에만 적용한다", async () => {
  const onPatch = renderDrawer();
  const amount = await screen.findByRole("slider", { name: /생동감/ }, { timeout: 4_000 });
  expect(screen.getByRole("button", { name: "수묵" }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "수묵화" })).toBeNull();
  fireEvent.change(amount, { target: { value: "35" } });
  expect(onPatch).toHaveBeenLastCalledWith({ vibrance: { vibrance: 35, saturation: -12 } });
  fireEvent.click(screen.getByRole("button", { name: "생기있게" }));
  expect(onPatch).toHaveBeenLastCalledWith({ vibrance: { vibrance: 40, saturation: 0 } });
  fireEvent.click(screen.getByRole("button", { name: "원본으로" }));
  expect(onPatch.mock.calls.at(-1)?.[0]).toStrictEqual({ vibrance: undefined });
});

it("새로 연 수묵 패널은 효과가 없는 프리셋을 고르면 해당 필드만 비운다", async () => {
  const onPatch = renderDrawer();
  fireEvent.click(screen.getByRole("button", { name: "수묵" }));
  fireEvent.click(await screen.findByRole("button", { name: "수묵화" }, { timeout: 4_000 }));
  expect(onPatch).toHaveBeenLastCalledWith({ inkWash: expect.objectContaining({ strength: expect.any(Number) }) });
  fireEvent.click(screen.getByRole("button", { name: "없음" }));
  expect(onPatch.mock.calls.at(-1)?.[0]).toStrictEqual({ inkWash: undefined });
});
