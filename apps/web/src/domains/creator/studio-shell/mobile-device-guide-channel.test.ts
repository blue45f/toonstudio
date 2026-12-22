// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openStudioMobileDeviceGuideFromCommand, subscribeStudioMobileDeviceGuide } from "./mobile-device-guide-channel";

beforeEach(() => window.history.replaceState(null, "", "/studio/canvas"));
afterEach(() => { document.body.replaceChildren(); });

function openFrom(focusSelector: string) {
  const open = vi.fn<(trigger: HTMLElement) => void>();
  const unsubscribe = subscribeStudioMobileDeviceGuide("studio-editor-canvas", open);
  document.querySelector<HTMLElement>(focusSelector)?.focus();
  openStudioMobileDeviceGuideFromCommand();
  unsubscribe();
  expect(open).toHaveBeenCalledTimes(1);
  return open.mock.calls[0]?.[0];
}

it("메뉴 항목에서 열면 곧 사라질 항목 대신 메뉴를 연 단추를 복귀 대상으로 넘긴다", () => {
  document.body.innerHTML = `<button id="more" data-studio-clarity-menu-trigger="true">메뉴</button>
    <div role="menu"><button id="item" role="menuitem">이 기기에서 할 수 있는 작업</button></div>`;
  expect(openFrom("#item")?.id).toBe("more");
});

it("메뉴 밖의 단추에서 열면 그 단추로 돌아온다", () => {
  document.body.innerHTML = `<button id="more" data-studio-clarity-menu-trigger="true">메뉴</button><button id="other">다른 단추</button>`;
  expect(openFrom("#other")?.id).toBe("other");
});
