// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { PublicStoryHero } from "./public-story-hero";

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(cleanup);

function study() {
  const { container } = render(
    <PublicStoryHero title="장면 읽기" description="같은 항구의 색과 선" image="world"
      imageAlt="항구의 오후" caption="갈매기와 작가" />,
  );
  const group = screen.getByRole("group", { name: "작품 관찰 방식" });
  const button = (name: string) => within(group).getByRole("button", { name });
  const artwork = container.querySelector("[data-artwork]");
  return { group, button, artwork };
}

describe("장면을 보며 색과 명암, 구도 비교하기", () => {
  it("그림을 바꾸지 않고 좌우 이동과 Home·End로 보기를 전환한다", () => {
    const { button, artwork, group } = study();
    expect(artwork?.getAttribute("data-artwork-view")).toBe("art");
    fireEvent.keyDown(button("작품"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(button("명암"));
    expect(artwork?.getAttribute("data-artwork-view")).toBe("values");
    expect(screen.getByText(/밝고 어두운 덩어리/)).toBeTruthy();
    fireEvent.keyDown(button("명암"), { key: "End" });
    expect(artwork?.getAttribute("data-artwork-view")).toBe("composition");
    expect(document.activeElement).toBe(button("구도"));
    expect(within(group).getAllByRole("button", { pressed: true })).toHaveLength(1);
    fireEvent.keyDown(button("구도"), { key: "Home" });
    expect(document.activeElement).toBe(button("작품"));
    fireEvent.keyDown(button("작품"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(button("구도"));
    expect(screen.getAllByRole("img")).toHaveLength(1);
  });

  it("키 조합을 가로채지 않고 클릭과 오른쪽에서 왼쪽으로 읽는 방향을 지원한다", () => {
    const { artwork, button, group } = study();
    fireEvent.click(button("구도"));
    expect(fireEvent.keyDown(button("구도"), { key: "ArrowLeft", altKey: true })).toBe(true);
    expect(fireEvent.keyDown(button("구도"), { key: "Home", isComposing: true })).toBe(true);
    expect(artwork?.getAttribute("data-artwork-view")).toBe("composition");
    group.style.direction = "rtl";
    fireEvent.keyDown(button("구도"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(button("명암"));
  });
});
