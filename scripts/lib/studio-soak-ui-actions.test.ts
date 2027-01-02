// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

import { closeStudioSoakBrushSurfaces, selectStudioSoakDesktopBrush } from "./studio-soak-brush-selection";
import { shouldChurnStudioSoakHistory } from "./studio-soak-evidence";
import { clickStudioSoakHistoryAction, exerciseBoundedHistoryChurn } from "./studio-soak-history-ui";
import { snoozeStudioSoakLatencyRestNudge } from "./studio-soak-pointer-route";

import type { Locator, Page } from "playwright";

const source = readFileSync(resolve(__dirname, "../verify-studio-five-hour-soak.mts"), "utf8");
const ast = ts.createSourceFile("soak.mts", source, ts.ScriptTarget.ESNext, true);
function harnessFunction(name: string, globals: Record<string, unknown>, parsed = ast) {
  const node = parsed.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  if (!node) throw new Error("실제 소크 함수 없음: " + name);
  const compiled = ts.transpileModule(node.getText(parsed).replace(/^export /, ""), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return runInNewContext(compiled + "\n" + name, globals) as (...args: unknown[]) => Promise<unknown>;
}

/** 실제 CSS·숨김·클릭 후 DOM 변화를 읽는 최소 Locator이며 브라우저 레이아웃 측정을 대신하지 않는다. */
function fixture(html: string) {
  document.body.innerHTML = html;
  let now = 0;
  const events: string[] = [];
  const state = { onWait: (_ms: number) => undefined as void, onClick: (_node: HTMLElement) => undefined as void };
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const visible = (element: HTMLElement) => {
    for (let node: HTMLElement | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || style.display === "none" || style.visibility === "hidden") return false;
    }
    return true;
  };
  const resolvers = new WeakMap<object, () => HTMLElement[]>();
  const locator = (resolve: () => HTMLElement[]): Locator => {
    const next = (read: () => HTMLElement[]) => locator(read);
    const single = () => {
      const nodes = resolve();
      if (nodes.length !== 1) throw new Error("조작 대상 " + nodes.length + "개");
      return nodes[0]!;
    };
    const result = {
      locator: (selector: string) => next(() => resolve().flatMap((node) => [...node.querySelectorAll<HTMLElement>(selector)])),
      and: (other: Locator) => next(() => {
        const matches = new Set(resolvers.get(other)!());
        return resolve().filter((node) => matches.has(node));
      }),
      getByRole: (role: string, options?: { name?: string | RegExp; exact?: boolean }) => next(() => {
        const selector = role === "button" ? 'button, [role="button"]'
          : role === "searchbox" ? 'input[type="search"], [role="searchbox"]' : '[role="' + role + '"]';
        return resolve().flatMap((node) => [...node.querySelectorAll<HTMLElement>(selector)]).filter((node) => {
          const name = node.getAttribute("aria-label") ?? node.textContent ?? "";
          return options?.name === undefined || (typeof options.name === "string" ? name === options.name : options.name.test(name));
        });
      }),
      filter: ({ visible: expected }: { visible: boolean }) => next(() => resolve().filter((node) => visible(node) === expected)),
      first: () => next(() => resolve().slice(0, 1)),
      count: async () => resolve().length,
      isVisible: async () => resolve().length === 0 ? false : visible(single()),
      isDisabled: async () => (single() as HTMLButtonElement).disabled,
      getAttribute: async (name: string) => single().getAttribute(name),
      evaluate: async (read: (element: HTMLElement) => unknown) => read(single()),
      waitFor: async ({ state: expected = "visible" }: { state?: string }) => {
        if (expected === "hidden") {
          if (resolve().some(visible)) throw new Error("표면이 닫히지 않았습니다");
        } else {
          const node = single();
          if (expected === "visible" && !visible(node)) throw new Error("표면이 보이지 않습니다");
        }
      },
      scrollIntoViewIfNeeded: async () => { single(); },
      fill: async (value: string) => {
        const node = single() as HTMLInputElement;
        node.value = value; events.push("search:" + value);
        node.dispatchEvent(new Event("input", { bubbles: true }));
      },
      click: async () => {
        const node = single() as HTMLButtonElement;
        if (!visible(node) || node.disabled) throw new Error("조작 불가능한 버튼입니다");
        events.push(node.id || "click"); node.click(); state.onClick(node);
      },
    } as unknown as Locator;
    resolvers.set(result, resolve);
    return result;
  };
  const page = {
    locator: (selector: string) => locator(() => [...document.querySelectorAll<HTMLElement>(selector)]),
    keyboard: { press: async (key: string) => {
      events.push(key); document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    } },
    waitForTimeout: async (ms: number) => { now += ms; state.onWait(ms); },
  } as unknown as Page;
  return { page, state, events, now: () => now };
}

function library(id: string, hidden = false) {
  return '<div id="' + id + '" data-studio-brush-library="true" data-studio-brush-catalog-session="true"'
    + (hidden ? " hidden" : "") + '><input type="search">'
    + '<button id="' + id + '-wrong" data-studio-brush-select="other" aria-pressed="false">같은 표시 이름</button>'
    + '<button id="' + id + '-pen" data-studio-brush-select="pen" aria-pressed="false">같은 표시 이름</button></div>';
}
const pill = '<div data-studio-draw-options="true"><button id="pill" data-studio-brush-active-pill="true">브러시</button></div>';
const floating = (hidden = true) => '<section id="floating" role="dialog" data-studio-brush-floating="paint"'
  + (hidden ? " hidden" : "") + '><button id="close" aria-label="브러시 전체 라이브러리 닫기"></button>'
  + library("floating-library") + "</section>";
const dock = (hidden = false) => '<aside id="dock" data-studio-brush-workbench-dock="true"'
  + (hidden ? " hidden" : "") + ">" + library("docked-library") + "</aside>";

function brushFixture(options: { docked?: boolean; pending?: boolean; selectOther?: boolean; keepOpen?: boolean; hiddenDock?: boolean } = {}) {
  const f = fixture(pill + floating() + (options.docked || options.hiddenDock ? dock(!options.docked) : ""));
  document.getElementById("pill")!.onclick = () => { document.getElementById("floating")!.hidden = false; };
  document.getElementById("close")!.onclick = () => {
    if (!options.keepOpen) document.getElementById("floating")!.hidden = true;
  };
  for (const id of ["floating-library", "docked-library"]) {
    const root = document.getElementById(id);
    if (!root) continue;
    root.querySelector<HTMLElement>('[data-studio-brush-select="pen"]')!.onclick = () => {
      root.setAttribute("data-studio-brush-selection-pending", String(options.pending ?? false));
      root.querySelector('[data-studio-brush-select="' + (options.selectOther ? "other" : "pen") + '"]')!.setAttribute("aria-pressed", "true");
    };
  }
  const ensurePenReady = vi.fn(async () => true);
  const select = harnessFunction("selectBrush", {
    profile: null, closeBrushSurfaces: closeStudioSoakBrushSurfaces, selectStudioSoakDesktopBrush, ensurePenReady,
  });
  return { ...f, ensurePenReady, select: () => select(f.page, { id: "pen", name: "매끈한 펜" }) };
}

afterEach(() => { vi.restoreAllMocks(); document.onkeydown = null; document.body.replaceChildren(); });

describe("소크 실제 선택 함수와 floating·dock UI", () => {
  it("pill이 body의 floating 창만 열어도 정확한 ID를 선택하고 실제 닫기로 캔버스에 복귀한다", async () => {
    const f = brushFixture({ hiddenDock: true });
    await expect(f.select()).resolves.toBe(true);
    expect(f.ensurePenReady).toHaveBeenCalledExactlyOnceWith(f.page);
    expect(f.events).toEqual(["pill", "search:매끈한 펜", "floating-library-pen", "close"]);
    expect(document.getElementById("floating")!.hidden).toBe(true);
    expect(document.getElementById("docked-library-pen")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("이미 열린 dock는 pill로 확장하지 않고 현재 라이브러리에서 선택한다", async () => {
    const f = brushFixture({ docked: true });
    await expect(f.select()).resolves.toBe(true);
    expect(f.events).toEqual(["search:매끈한 펜", "docked-library-pen"]);
    expect(document.getElementById("dock")!.hidden).toBe(false);
    expect(document.getElementById("floating")!.hidden).toBe(true);
  });

  it("active만 먼저 바뀌면 pending 종료를 기다린 후 닫는다", async () => {
    const f = brushFixture({ pending: true });
    f.state.onWait = () => {
      expect(document.getElementById("floating")!.hidden).toBe(false);
      document.getElementById("floating-library")!.removeAttribute("data-studio-brush-selection-pending");
      f.events.push("applied");
    };
    await expect(f.select()).resolves.toBe(true);
    expect(f.events.slice(-2)).toEqual(["applied", "close"]);
  });

  it.each([{ pending: true }, { selectOther: true }])("선택이 확정되지 않으면 5초 뒤 성공·닫기로 바꾸지 않는다: %j", async (options) => {
    const f = brushFixture(options);
    await expect(f.select()).resolves.toBe(false);
    expect(f.now()).toBe(5_000);
    expect(f.events).not.toContain("close");
  });

  it("선택 확인 뒤 닫히지 않는 창은 성공을 반환하지 않는다", async () => {
    const f = brushFixture({ keepOpen: true });
    await expect(f.select()).rejects.toThrow("닫히지 않았습니다");
  });

  it("선택 중 floating이 사라져도 dock의 과거 활성 상태로 성공을 대신하지 않는다", async () => {
    const f = brushFixture({ hiddenDock: true });
    document.getElementById("floating-library-pen")!.onclick = () => {
      document.getElementById("floating")!.hidden = true;
      document.getElementById("dock")!.hidden = false;
      document.getElementById("docked-library-pen")!.setAttribute("aria-pressed", "true");
    };
    await expect(f.select()).rejects.toThrow("0개");
    expect(f.events).not.toContain("docked-library-pen");
  });

  it("두 visible 라이브러리나 동일 ID 버튼을 첫 번째 대상으로 임의 선택하지 않는다", async () => {
    const f = fixture(pill + floating(false) + dock());
    await expect(selectStudioSoakDesktopBrush(f.page, { id: "pen", name: "펜" })).rejects.toThrow("2개");
    document.getElementById("dock")!.hidden = true;
    const duplicate = document.getElementById("floating-library-pen")!.cloneNode(true);
    document.getElementById("floating-library")!.append(duplicate);
    await expect(selectStudioSoakDesktopBrush(f.page, { id: "pen", name: "펜" })).rejects.toThrow("2개");
    expect(f.events).not.toContain("floating-library-pen");
  });

  it("떠 있는 창을 닫은 뒤 남는 dock와 숨은 이전 창을 잘못 닫지 않는다", async () => {
    const f = brushFixture({ docked: true });
    document.getElementById("floating")!.hidden = false;
    await expect(closeStudioSoakBrushSurfaces(f.page)).resolves.toBe(true);
    expect(f.events).toEqual(["close"]);
    expect(document.getElementById("dock")!.hidden).toBe(false);
  });

  it("모바일 카탈로그와 그 아래 그리기 시트를 각각 실제 Escape로 닫는다", async () => {
    const f = fixture('<section id="draw" data-studio-mobile-sheet="draw">' + library("mobile-library") + "</section>");
    document.onkeydown = (event) => {
      if (event.key !== "Escape") return;
      const catalog = document.getElementById("mobile-library")!;
      if (!catalog.hidden) catalog.hidden = true;
      else document.getElementById("draw")!.hidden = true;
    };
    await expect(closeStudioSoakBrushSurfaces(f.page)).resolves.toBe(true);
    expect(f.events).toEqual(["Escape", "Escape"]);
    expect(document.getElementById("draw")!.hidden).toBe(true);
  });

  it("모바일 시트가 Escape 뒤에도 남으면 실패한다", async () => {
    const f = fixture('<section data-studio-mobile-sheet="draw"></section>');
    await expect(closeStudioSoakBrushSurfaces(f.page)).rejects.toThrow("닫히지 않았습니다");
  });
});

describe("비교 획의 휴식 알림 표준 상태", () => {
  const bar = (id: string, placement = "floating", phase = "nudge", hidden = false) =>
    '<aside id="' + id + '" data-studio-rest-nudge-placement="' + placement + '" data-studio-rest-nudge-bar="' + phase + '"' + (hidden ? " hidden" : "")
    + '><button id="' + id + '-snooze" data-studio-rest-nudge-action="snooze">15분 뒤 다시</button>'
    + '<button id="' + id + '-dismiss" data-studio-rest-nudge-action="dismiss">닫기</button></aside>';

  it("휴식 알림이 없으면 인라인 미리보기나 숨은 알림을 조작하지 않는다", async () => {
    const f = fixture(bar("inline", "inline") + bar("hidden", "floating", "nudge", true));
    await expect(snoozeStudioSoakLatencyRestNudge(f.page)).resolves.toBe(false);
    expect(f.events).toEqual([]);
  });

  it("실제 floating 알림의 연기 버튼으로만 닫고 화면에서 사라졌는지 확인한다", async () => {
    const f = fixture(bar("inline", "inline") + bar("floating"));
    document.getElementById("floating-snooze")!.onclick = () => { document.getElementById("floating")!.hidden = true; };
    await expect(snoozeStudioSoakLatencyRestNudge(f.page)).resolves.toBe(true);
    expect(f.events).toEqual(["floating-snooze"]);
    expect(document.getElementById("inline")!.hidden).toBe(false);
  });

  it.each([bar("one") + bar("two"), bar("resting", "floating", "resting")])("예상 밖의 휴식 표면은 강제로 닫지 않는다", async (html) => {
    const f = fixture(html);
    await expect(snoozeStudioSoakLatencyRestNudge(f.page)).rejects.toThrow("예상과 다릅니다");
    expect(f.events).toEqual([]);
  });

  it("연기가 실제로 알림을 닫지 못하면 비교 준비 성공으로 바꾸지 않는다", async () => {
    const f = fixture(bar("floating"));
    await expect(snoozeStudioSoakLatencyRestNudge(f.page)).rejects.toThrow("닫히지 않았습니다");
    expect(f.events).toEqual(["floating-snooze"]);
  });
});

function historyFixture(locale: "ko" | "en" | "legacy" = "ko", noOp = false) {
  const name = locale === "en" ? ["Undo", "Redo"] : ["되돌리기 · 실행취소", "다시 · 다시실행"];
  const controls = locale === "legacy"
    ? '<button id="undo" data-studio-primary-action="undo"></button><button id="redo" data-studio-command-bar-command="redo"></button>'
    : '<div class="studio-drawing-clarity-history" role="toolbar" aria-label="편집 기록"><button id="undo" aria-label="' + name[0]
      + '"></button><button id="redo" aria-label="' + name[1] + '"></button></div>';
  const f = fixture('<div id="count" data-studio-layer-available-count="10"></div>' + controls
    + '<div hidden><button data-studio-primary-action="undo">숨은 이전 명령</button></div>');
  const state = { layers: 10, undos: 0, redos: 0 };
  const update = () => {
    document.getElementById("count")!.setAttribute("data-studio-layer-available-count", String(state.layers));
    (document.getElementById("undo") as HTMLButtonElement).disabled = state.layers === 0;
    (document.getElementById("redo") as HTMLButtonElement).disabled = state.layers === 10;
  };
  document.getElementById("undo")!.onclick = () => { if (!noOp) state.layers -= 1; state.undos += 1; update(); };
  document.getElementById("redo")!.onclick = () => { if (!noOp) state.layers += 1; state.redos += 1; update(); };
  update();
  return { ...f, history: state, churn: () => exerciseBoundedHistoryChurn(f.page, 10, 0), update };
}

function dockHistoryFixture() {
  // 폰: 상단 편집 행 없이 하단 독에 되돌리기·다시가 늘 보인다(접근 이름 "되돌리기"/"다시 하기").
  const f = historyFixture("legacy");
  const undo = document.getElementById("undo")!, redo = document.getElementById("redo")!;
  undo.setAttribute("aria-label", "되돌리기");
  redo.removeAttribute("data-studio-command-bar-command");
  redo.setAttribute("data-studio-primary-action", "redo");
  redo.setAttribute("aria-label", "다시 하기");
  // 독 표식(data-studio-mobile-editing-dock)은 레이어 수 판독을 모바일 레이어 시트 경로로 바꾸므로, 기록 명령만 재현한다.
  const dock = document.createElement("nav");
  dock.setAttribute("aria-label", "스튜디오 모바일 도구막대");
  dock.append(undo, redo);
  document.body.append(dock);
  return f;
}

describe("현재 사용자 기록 버튼으로 실행하는 실제 bounded churn", () => {
  it.each(["ko", "en", "legacy"] as const)("%s UI에서 Undo 10회·Redo 3회·Undo 3회 뒤 실제 baseline으로 복귀한다", async (locale) => {
    const f = historyFixture(locale);
    await expect(f.churn()).resolves.toBe(16);
    expect(f.history).toEqual({ layers: 0, undos: 13, redos: 3 });
  });

  it("현재 Clarity 버튼이 있으면 함께 보이는 legacy 슬롯보다 현재 기록 영역을 조작한다", async () => {
    const f = historyFixture();
    document.body.insertAdjacentHTML("beforeend", '<button id="legacy" data-studio-primary-action="undo"></button>');
    await expect(clickStudioSoakHistoryAction(f.page, "undo")).resolves.toBe(true);
    expect(f.events).toEqual(["undo"]);
  });

  it("disabled나 중복된 현재 Undo를 우회해서 다른 버튼으로 성공시키지 않는다", async () => {
    const f = historyFixture();
    (document.getElementById("undo") as HTMLButtonElement).disabled = true;
    await expect(f.churn()).rejects.toThrow("Undo became unavailable after 0 of 10");
    expect(f.history.undos).toBe(0);
    document.getElementById("undo")!.parentElement!.append(document.getElementById("undo")!.cloneNode(true));
    await expect(clickStudioSoakHistoryAction(f.page, "undo")).rejects.toThrow("2개");
  });

  it("클릭 성공만으로 Undo를 증명하지 않고 실제 문서가 baseline에 돌아오지 않으면 실패한다", async () => {
    const f = historyFixture("ko", true);
    await expect(f.churn()).rejects.toThrow("Bounded undo ended at 10 layers instead of 0");
    expect(f.history).toEqual({ layers: 10, undos: 10, redos: 0 });
  });

  it("accumulate는 같은 획 수에서도 Undo 검사로 기록하지 않고 bounded만 실행한다", async () => {
    const f = historyFixture();
    if (shouldChurnStudioSoakHistory("accumulate", 10, 10)) await f.churn();
    expect(f.events).toEqual([]);
    if (shouldChurnStudioSoakHistory("bounded-churn", 10, 10)) await f.churn();
    expect(f.history.undos).toBe(13);
  });
});

describe("폰 하단 독에 늘 보이는 기록 명령", () => {
  it("펼칠 편집 행 없이 독의 Undo·Redo로 bounded churn을 끝낸다", async () => {
    const f = dockHistoryFixture();
    expect(await f.page.locator("#undo").isVisible()).toBe(true);
    await expect(f.churn()).resolves.toBe(16);
    expect(f.history).toEqual({ layers: 0, undos: 13, redos: 3 });
    expect(f.events).toEqual([...Array<string>(10).fill("undo"), ...Array<string>(3).fill("redo"), ...Array<string>(3).fill("undo")]);
  });

  it("예전 편집 행 표식이 숨어 남아 있어도 누르지 않고 독의 기록 명령만 실행한다", async () => {
    const f = dockHistoryFixture();
    document.body.insertAdjacentHTML("beforeend", '<div hidden><button id="edit" aria-controls="studio-mobile-edit-options" aria-expanded="false">편집</button><div id="studio-mobile-edit-options"></div></div>');
    await expect(clickStudioSoakHistoryAction(f.page, "undo")).resolves.toBe(true);
    expect(f.events).toEqual(["undo"]);
  });

  it("disabled 독 Undo를 성공으로 바꾸지 않는다", async () => {
    const f = dockHistoryFixture();
    (document.getElementById("undo") as HTMLButtonElement).disabled = true;
    await expect(f.churn()).rejects.toThrow("Undo became unavailable after 0 of 10");
    expect(f.events).toEqual([]);
    expect(f.history.undos).toBe(0);
  });

  it("보이는 독 Undo가 둘이면 임의의 하나를 선택하지 않는다", async () => {
    const f = dockHistoryFixture();
    const undo = document.getElementById("undo")!;
    undo.parentElement!.append(undo.cloneNode(true));
    await expect(clickStudioSoakHistoryAction(f.page, "undo")).rejects.toThrow("2개");
    expect(f.events).toEqual([]);
    expect(f.history.undos).toBe(0);
  });

  it("큰 화면의 숨은 모바일 toggle은 누르지 않고 보이는 기존 명령을 실행한다", async () => {
    const f = historyFixture("legacy");
    document.body.insertAdjacentHTML("beforeend", '<div hidden><button id="edit" aria-controls="studio-mobile-edit-options" aria-expanded="false">편집</button><div id="studio-mobile-edit-options"></div></div>');
    await expect(clickStudioSoakHistoryAction(f.page, "undo")).resolves.toBe(true);
    expect(f.events).toEqual(["undo"]);
  });
});

describe("모바일 소크는 집중 화면에서 실제 도크를 먼저 연다", () => {
  const mobileAst = ts.createSourceFile("mobile.ts", readFileSync(resolve(__dirname, "studio-soak-mobile-pen.ts"), "utf8"), ts.ScriptTarget.ESNext, true);
  const mobilePen = (ensureStudioFullTools: unknown) => harnessFunction("ensureStudioSoakMobilePen", { Date, ensureStudioFullTools }, mobileAst);

  it("숨겨진 모바일 도크를 PC 경로로 오인하지 않고 잔여 예산으로 펜을 활성화한다", async () => {
    const f = fixture('<button id="full">모든 도구 보기</button><div id="mobile" data-studio-mobile-editing-dock="true" hidden>'
      + '<button id="pen" aria-pressed="false">펜</button></div>');
    document.getElementById("full")!.onclick = () => { document.getElementById("mobile")!.hidden = false; };
    document.getElementById("pen")!.onclick = () => { document.getElementById("pen")!.setAttribute("aria-pressed", "true"); };
    const ensureStudioFullTools = vi.fn(async (page: Page, timeout: number) => {
      expect(timeout).toBe(30_000);
      await page.locator("#full").click({ timeout });
      await page.waitForTimeout(100);
      return true;
    });
    const ensureStudioSoakDesktopPen = vi.fn(async () => false);
    const ready = harnessFunction("ensurePenReady", { profile: { id: "instagram-ios-390" }, Date, ensureStudioSoakMobilePen: mobilePen(ensureStudioFullTools), ensureStudioSoakDesktopPen });
    await expect(ready(f.page, 30_000)).resolves.toBe(true);
    expect(f.events).toEqual(["full", "pen"]);
    expect(ensureStudioSoakDesktopPen).not.toHaveBeenCalled();
    expect(f.now()).toBe(180);
  });

  it("모바일 전체 도구 전환이 예산을 소진하면 PC 경로로 전환하거나 성공하지 않는다", async () => {
    const f = fixture('<div data-studio-mobile-editing-dock="true" hidden></div>');
    const ensureStudioFullTools = vi.fn(async (page: Page, timeout: number) => { await page.waitForTimeout(timeout); return true; });
    const ensureStudioSoakDesktopPen = vi.fn(async () => true);
    const ready = harnessFunction("ensurePenReady", { profile: { id: "instagram-ios-390" }, Date, ensureStudioSoakMobilePen: mobilePen(ensureStudioFullTools), ensureStudioSoakDesktopPen });
    await expect(ready(f.page, 30_000)).rejects.toThrow("모바일 소크의 펜 준비 예산");
    expect(ensureStudioSoakDesktopPen).not.toHaveBeenCalled();
  });

  it("모바일 브러시 선택에서 숨겨진 도크는 PC 라이브러리로 전환하지 않는다", async () => {
    const f = fixture('<div data-studio-mobile-editing-dock="true" hidden></div>');
    const selectStudioSoakDesktopBrush = vi.fn(async () => true);
    const ensurePenReady = vi.fn(async () => true);
    const select = harnessFunction("selectBrush", { profile: { id: "instagram-ios-390" }, selectStudioSoakDesktopBrush, ensurePenReady });
    await expect(select(f.page, { id: "pen", name: "펜" })).resolves.toBe(false);
    expect(selectStudioSoakDesktopBrush).not.toHaveBeenCalled();
    expect(ensurePenReady).not.toHaveBeenCalled();
  });

  it("PC 프로필은 기존 PC 준비 경로와 예산을 유지한다", async () => {
    const f = fixture('<div data-studio-mobile-editing-dock="true" hidden></div>');
    const ensureStudioFullTools = vi.fn();
    const ensureStudioSoakDesktopPen = vi.fn(async () => true);
    const ready = harnessFunction("ensurePenReady", { profile: null, Date, ensureStudioSoakMobilePen: mobilePen(ensureStudioFullTools), ensureStudioSoakDesktopPen });
    await expect(ready(f.page, 30_000)).resolves.toBe(true);
    expect(ensureStudioSoakDesktopPen).toHaveBeenCalledExactlyOnceWith(f.page, 30_000);
    expect(ensureStudioFullTools).not.toHaveBeenCalled();
  });
});
