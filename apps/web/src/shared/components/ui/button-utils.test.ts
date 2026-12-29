import { describe, expect, it } from "vitest";

import { buttonClass, type Size } from "./button-utils";

/**
 * 터치 승격 계약. 이 토큰은 스튜디오 패널 대부분의 상시 조작(재생·클립 추가·닫기)을 그리므로,
 * 여기서 `pointer-coarse` 승격이 빠지면 모바일 전역에서 32~40px 타깃이 되살아난다.
 */
describe("buttonClass touch targets", () => {
  it.each<[Size, string]>([
    ["sm", "pointer-coarse:h-11"],
    ["md", "pointer-coarse:h-11"],
    ["icon", "pointer-coarse:size-11"],
  ])("promotes size=%s to a 44px target on coarse pointers", (size, expected) => {
    expect(buttonClass({ size })).toContain(expected);
  });

  it("keeps the dense desktop height alongside the promotion", () => {
    expect(buttonClass({ size: "sm" })).toContain("h-8");
    expect(buttonClass({ size: "md" })).toContain("h-10");
    expect(buttonClass({ size: "icon" })).toContain("h-9");
  });

  it("leaves lg alone — 48px already clears the contract", () => {
    const large = buttonClass({ size: "lg" });
    expect(large).toContain("h-12");
    expect(large).not.toContain("pointer-coarse:h-11");
  });

  it("아직 누를 수 없는 기본 버튼은 글자를 흐리지 않고 바탕색으로 구분한다", () => {
    const classes = buttonClass().split(/\s+/u);
    expect(classes).toEqual(expect.arrayContaining([
      "disabled:pointer-events-none", "disabled:bg-raised", "disabled:text-(--color-disabled-fg)", "disabled:opacity-100",
    ]));
    expect(classes).not.toContain("disabled:opacity-45");
  });

  it("keeps quiet labels on the primary foreground token across signature themes", () => {
    const classes = buttonClass({ variant: "quiet", size: "sm" }).split(/\s+/u);
    expect(classes).toContain("text-fg");
    expect(classes).not.toContain("text-fg-2");
  });

  it("still composes variant and caller classes", () => {
    const composed = buttonClass({ size: "sm", variant: "outline", className: "gap-1.5" });
    expect(composed).toContain("gap-1.5");
    expect(composed.split(/\s+/u)).toContain("border-line-strong");
  });

  it.each(["solid", "outline", "ghost", "quiet"] as const)("%s의 색과 동작은 선택한 테마·모션 설정을 따른다", (variant) => {
    const classes = buttonClass({ variant });
    expect(classes).not.toMatch(/oklch\(|rgb\(|#[\da-f]{3,8}\b/iu);
    expect(classes).toContain("motion-reduce:transition-none");
    expect(classes).not.toMatch(/(?:^|\s)active:scale-/u);
  });
});
