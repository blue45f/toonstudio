// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MotionBookParallaxBridge } from "./MotionBookParallaxBridge";
import type { MotionBookSerialAssetInput } from "./page-to-motion-adapter";

const ASSETS: readonly MotionBookSerialAssetInput[] = [
  {
    assetId: "bg-city",
    name: "야간 도시 배경",
    role: "serial-bg",
    contentHash: `sha256:${"1".repeat(64)}`,
    palette: ["#101828"],
  },
  {
    assetId: "fg-hero",
    name: "주인공 스탠딩",
    role: "serial-fg",
    contentHash: `sha256:${"2".repeat(64)}`,
    palette: ["#e0e7ff"],
  },
  {
    assetId: "prop-rain",
    name: "빗줄기 이펙트",
    role: "serial-prop",
    contentHash: `sha256:${"3".repeat(64)}`,
    palette: ["#94a3b8"],
  },
];

afterEach(cleanup);

describe("MotionBookParallaxBridge", () => {
  it("층 슬롯 3칸에 역할별 자산만 필터링하고 정직한 단층 분리 한계를 표시한다", () => {
    render(<MotionBookParallaxBridge serialAssets={ASSETS} />);

    expect(screen.getByText(/단층 PNG 분리 이동이라 가려진 뒷면이 비어 보일 수 있어요/)).toBeTruthy();

    const bgSelect = screen.getByLabelText("배경") as HTMLSelectElement;
    const fgSelect = screen.getByLabelText("인물") as HTMLSelectElement;
    const propSelect = screen.getByLabelText("전경·소품") as HTMLSelectElement;

    expect([...bgSelect.options].map((o) => o.textContent)).toEqual(["선택 안 함", "야간 도시 배경"]);
    expect([...fgSelect.options].map((o) => o.textContent)).toEqual(["선택 안 함", "주인공 스탠딩"]);
    expect([...propSelect.options].map((o) => o.textContent)).toEqual(["선택 안 함", "빗줄기 이펙트"]);

    expect(screen.getByTestId("parallax-live-stage").querySelector('[data-plane="bg-sky"]')?.getAttribute("data-z-depth")).toBe("-2");
    expect(screen.getByTestId("parallax-live-stage").querySelector('[data-plane="character"]')?.getAttribute("data-z-depth")).toBe("0");
    expect(screen.getByTestId("parallax-live-stage").querySelector('[data-plane="foreground-fx"]')?.getAttribute("data-z-depth")).toBe("0.72");
  });

  it("9:16·16:9 전환, 세이프존 토글, 카메라 프리셋 5종 선택이 즉시 반영된다", () => {
    render(<MotionBookParallaxBridge serialAssets={ASSETS} />);

    const stage = screen.getByTestId("parallax-live-stage");
    expect(stage.getAttribute("data-aspect")).toBe("reels-9x16");
    expect(screen.getByTestId("parallax-safezone-overlay")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "16:9 유튜브" }));
    expect(stage.getAttribute("data-aspect")).toBe("youtube-16x9");

    fireEvent.click(screen.getByRole("button", { name: "세이프존 표시" }));
    expect(screen.queryByTestId("parallax-safezone-overlay")).toBeNull();

    const presetButtons = [
      "켄 번즈 드리프트",
      "돌리 줌 긴장감",
      "액션 임팩트 셰이크",
      "세로 팬 리빌",
      "스피드라인 펄스",
    ];
    for (const label of presetButtons) {
      expect(screen.getByRole("button", { name: new RegExp(label) })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole("button", { name: /돌리 줌 긴장감/ }));
    expect(stage.getAttribute("data-preset")).toBe("dolly-zoom-tension");

    fireEvent.change(screen.getByLabelText("프레임 탐색"), { target: { value: "60" } });
    expect(screen.getByText(/^61 \/ /)).toBeTruthy();
  });
});
