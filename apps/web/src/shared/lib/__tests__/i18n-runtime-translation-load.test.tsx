// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerI18nEnglishSourceEntries, registerI18nLocaleEntries, useI18n, useT } from "../i18n";

const HOOKS = 40;
const originalLang = useI18n.getState().lang;
const requested = new Map<string, number>();
let running = 0;
let busiest = 0;

/** 번역 훅 하나를 쓰는 카드. 목록 화면에서는 이런 카드가 한꺼번에 수십 장 붙는다. */
function Card({ id }: { readonly id: string }) {
  const t = useT();
  return <p>{t(id)}</p>;
}

function register(prefix: string, count: number): string[] {
  const ids = Array.from({ length: count }, (_, index) => `test.runtimeLoad.${prefix}.${index}`);
  registerI18nLocaleEntries("ko", Object.fromEntries(ids.map((id) => [id, `한국어 ${id}`])));
  registerI18nEnglishSourceEntries(Object.fromEntries(ids.map((id) => [id, `English ${id}`])));
  return ids;
}

const requestsOf = (prefix: string) => [...requested].filter(([text]) => text.includes(`runtimeLoad.${prefix}.`));
const total = () => [...requested.values()].reduce((sum, times) => sum + times, 0);
/** 조건이 맞고, 뒤이어 나가던 요청까지 모두 끝나 잠잠해질 때까지 기다린다. */
const settle = async (check: () => boolean) => {
  let quiet = 0;
  for (let turn = 0, seen = -1; turn < 400 && quiet < 8; turn += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    quiet = check() && running === 0 && total() === seen ? quiet + 1 : 0;
    seen = total();
  }
};

beforeEach(() => {
  requested.clear();
  running = 0;
  busiest = 0;
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    const text = url.searchParams.get("q");
    if (!text) return new Response("{}", { status: 404 });
    requested.set(text, (requested.get(text) ?? 0) + 1);
    running += 1;
    busiest = Math.max(busiest, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running -= 1;
    return Response.json({ responseStatus: 200, responseData: { translatedText: `번역 ${text}` } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  act(() => useI18n.setState({ lang: originalLang }));
});

describe("화면에 번역 훅이 많을 때의 기계 번역 요청", () => {
  it("함께 붙은 훅이 같은 글을 한 번씩만 요청한다", async () => {
    const ids = register("together", HOOKS);
    act(() => useI18n.setState({ lang: "fr" }));
    render(<>{ids.map((id) => <Card key={id} id={id} />)}</>);
    await settle(() => requestsOf("together").length === HOOKS);
    expect(requestsOf("together")).toHaveLength(HOOKS);
    expect(Math.max(...requestsOf("together").map(([, times]) => times))).toBe(1);
    expect(busiest).toBeLessThanOrEqual(8);
  });

  it("번역이 도는 동안 새로 붙은 훅도 남은 글을 한 번씩만 요청한다", async () => {
    const first = register("running", HOOKS);
    act(() => useI18n.setState({ lang: "it" }));
    const view = render(<>{first.map((id) => <Card key={id} id={id} />)}</>);
    for (let turn = 0; turn < 100 && requestsOf("running").length < 9; turn += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    }
    const late = register("late", HOOKS);
    view.rerender(<>{[...first, ...late].map((id) => <Card key={id} id={id} />)}</>);
    await settle(() => requestsOf("late").length === HOOKS);
    expect(requestsOf("late")).toHaveLength(HOOKS);
    expect(Math.max(...[...requestsOf("running"), ...requestsOf("late")].map(([, times]) => times))).toBe(1);
    expect(busiest).toBeLessThanOrEqual(8);
  });
});
