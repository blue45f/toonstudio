import { act, fireEvent, screen } from "@testing-library/react";

const NAME = "소개·소리·숫자";

/** 더보기의 맨 끝 항목으로 들어간 소개·소리·숫자. 머리의 더보기를 열고 돌려준다. */
export function pageExtrasItem(moreName: string | RegExp = "더보기"): HTMLElement {
  if (!screen.queryByRole("menu")) {
    fireEvent.keyDown(screen.getAllByRole("button", { name: moreName })[0], { key: "Enter" });
  }
  return screen.getByRole("menuitem", { name: NAME });
}

/** 소개를 연다. 더보기가 있으면 그 안에서, 없으면 그림 귀퉁이 단추로 연다. 열린 판을 돌려준다. */
export async function openPageExtras(moreName?: string | RegExp): Promise<HTMLElement> {
  const [corner] = screen.queryAllByRole("button", { name: NAME });
  if (corner) {
    fireEvent.click(corner);
  } else {
    fireEvent.click(pageExtrasItem(moreName));
    // 메뉴가 사라지고 초점을 돌려준 다음에 판이 열린다.
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
  }
  const opened = corner ?? screen.getByRole("button", { name: `${NAME} 닫기` });
  const panel = document.getElementById(opened.getAttribute("aria-controls") ?? "");
  if (panel?.dataset.open !== "true") throw new Error("소개 판이 열리지 않았습니다.");
  return panel;
}
