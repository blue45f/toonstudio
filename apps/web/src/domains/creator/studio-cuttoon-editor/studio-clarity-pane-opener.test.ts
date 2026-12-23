// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { studioClarityPaneOpener } from "./studio-clarity-pane-opener";

const button = (html: string) => {
  document.body.insertAdjacentHTML("beforeend", html);
  const found = document.body.querySelector<HTMLElement>("[data-probe]");
  if (!found) throw new Error("시험 단추가 없습니다");
  return found;
};

afterEach(() => { document.body.replaceChildren(); });

describe("칸을 닫았을 때 돌아갈 곳", () => {
  it.each([
    ["선택 막대의 단추", '<button data-probe>속성</button>'],
    ["작업 캔버스", '<div data-probe tabindex="0" aria-label="작업 캔버스"></div>'],
  ])("쓰던 자리가 화면에 남으면 그 자리다: %s", (_where, html) => {
    const used = button(`${html}<button data-studio-clarity-layers-btn="true">레이어</button>`);
    used.focus();
    expect(studioClarityPaneOpener("layers")).toBe(used);
  });

  it.each([
    ["사라질 시트 안", '<div data-studio-sheet-id="props"><button data-probe>설정 닫기</button></div>'],
    ["곧 닫힐 기능 찾기 창 안", '<div role="dialog"><button data-probe>불투명도</button></div>'],
    ["열릴 칸 안", '<section class="studio-drawing-clarity-pane"><button data-probe>찾기</button></section>'],
  ])("%s에서 열었으면 머리 줄의 레이어 단추로 돌린다", (_where, html) => {
    button(html).focus();
    document.body.insertAdjacentHTML("beforeend", '<button data-studio-clarity-menu-trigger="true">⋯</button><button data-studio-clarity-layers-btn="true">레이어</button>');
    expect(studioClarityPaneOpener("layers").textContent).toBe("레이어");
  });

  it.each([
    ["전체 구성은 찾기 단추", "layers", '<button data-studio-clarity-find-tools="true">찾기</button>', "찾기"],
    ["휴대전화는 더보기", "layers", '<summary data-studio-clarity-more-trigger="true">더보기</summary>', "더보기"],
    ["전체 구성에서 페이지는 머리 줄의 페이지 단추", "pages", '<button data-studio-rail-tool-id="cut-split">컷</button><button data-studio-instrument-pod="page">1페이지</button>', "1페이지"],
    ["간단히에서 페이지는 메뉴(레일의 컷은 컷 창을 연다)", "pages", '<button data-studio-rail-tool-id="panel">컷·말풍선</button><button data-studio-clarity-menu-trigger="true">⋯</button>', "⋯"],
    ["레일이 없으면 메뉴", "pages", '<button data-studio-clarity-menu-trigger="true">⋯</button>', "⋯"],
  ] as const)("구성에 따라 있는 단추가 다르다: %s", (_when, panel, html, label) => {
    document.body.innerHTML = html;
    expect(studioClarityPaneOpener(panel).textContent).toBe(label);
  });

  it("돌아갈 단추가 하나도 없어도 칸은 열 수 있게 본문을 준다", () => {
    expect(studioClarityPaneOpener("layers")).toBe(document.body);
  });
});
