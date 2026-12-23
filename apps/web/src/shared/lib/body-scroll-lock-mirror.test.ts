// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { BODY_SCROLL_LOCKED_ATTRIBUTE, mirrorBodyScrollLock } from "./body-scroll-lock-mirror";

const locked = () => document.documentElement.hasAttribute(BODY_SCROLL_LOCKED_ATTRIBUTE);
/** 관찰자는 마이크로태스크에서 불린다. 화면을 그리기 전이다. */
const settle = () => Promise.resolve();

describe("body의 스크롤 잠금을 html에 비추기", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
    document.body.removeAttribute("style");
    document.body.removeAttribute("data-scroll-locked");
  });

  it("모달이 body의 overflow를 숨기면 화면을 그리기 전에 표시하고, 풀면 지운다", async () => {
    stop = mirrorBodyScrollLock();
    expect(locked()).toBe(false);
    document.body.style.overflow = "hidden";
    await settle();
    expect(locked()).toBe(true);
    document.body.style.overflow = "";
    await settle();
    expect(locked()).toBe(false);
  });

  it("Radix가 붙이는 잠금 표시도 따른다", async () => {
    stop = mirrorBodyScrollLock();
    document.body.setAttribute("data-scroll-locked", "1");
    await settle();
    expect(locked()).toBe(true);
    document.body.removeAttribute("data-scroll-locked");
    await settle();
    expect(locked()).toBe(false);
  });

  it("시작할 때 이미 잠겨 있으면 바로 표시하고, 멈추면 흔적을 남기지 않는다", async () => {
    document.body.style.overflow = "hidden";
    stop = mirrorBodyScrollLock();
    expect(locked()).toBe(true);
    stop();
    expect(locked()).toBe(false);
    document.body.style.color = "red";
    await settle();
    expect(locked()).toBe(false);
  });
});
