import { fireEvent, screen } from "@testing-library/react";

import { openPageExtras } from "@/shared/components/scene/page-extras.test-support";
import { useToastStore } from "@/shared/lib/toast-store";

/** 시험에서 쓰는 손동작: 새 화면의 둘째 줄 할 일은 더보기, 소개는 더보기의 맨 끝, 자료실 이동은 이름표 안에 있다. */

/** 더보기를 열고 그 안의 할 일을 돌려준다. 켜고 끄는 할 일은 menuitemcheckbox다. */
export function moreItem(name: string | RegExp): HTMLElement {
  if (!screen.queryByRole("menu")) {
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  }
  return screen.queryByRole("menuitem", { name }) ?? screen.getByRole("menuitemcheckbox", { name });
}

export function pickMore(name: string | RegExp): void {
  fireEvent.click(moreItem(name));
}

/** 고르지 않고 더보기를 닫는다. */
export function closeMore(): void {
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

/** 소개 패널 안의 요소가 지금 보이는지. 패널 밖의 요소면 던진다. */
export function isIntroShown(node: Element | null | undefined): boolean {
  const panel = node?.closest<HTMLElement>(".page-extras__panel");
  if (!panel) throw new Error("그림 귀퉁이 소개 안의 요소가 아닙니다.");
  return panel.dataset.open === "true";
}

/** 더보기 안(더보기가 없으면 그림 귀퉁이)의 소개를 연다. */
export async function openIntro(): Promise<void> {
  await openPageExtras();
}

/** 자료실 이름표를 열고 메뉴 창과 그 단추를 돌려준다. */
export function openLibrary(): { readonly trigger: HTMLElement; readonly panel: HTMLElement } {
  const trigger = screen.getByRole("button", { name: "자료실, 다른 화면으로" });
  fireEvent.click(trigger);
  return { trigger, panel: screen.getByRole("dialog", { name: "자료실" }) };
}

export function lastToast(): { readonly message: string; readonly tone: string } | undefined {
  const toasts = useToastStore.getState().toasts;
  const latest = toasts[toasts.length - 1];
  return latest ? { message: latest.message, tone: latest.tone } : undefined;
}
