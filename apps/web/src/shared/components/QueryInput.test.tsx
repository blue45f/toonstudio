// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Suspense, use, useState } from "react";
import { MemoryRouter, useNavigate, useSearchParams } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { QueryInput } from "./QueryInput";

afterEach(cleanup);

const field = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "찾기" });
const type = (text: string) => act(async () => void fireEvent.change(field(), { target: { value: text } }));
const address = () => screen.getByRole("status").textContent;

/** 주소가 바뀌어도 `arrive`를 부를 때까지 화면이 따라오지 못하는 느린 화면. */
function SlowPage({ gates }: { readonly gates: Map<string, Promise<void>> }) {
  const [value, setValue] = useState("");
  return (
    <Suspense fallback="…">
      <QueryInput type="search" aria-label="찾기" value={value} onChange={(event) => setValue(event.target.value)} />
      <Result value={value} gates={gates} />
    </Suspense>
  );
}

function Result({ value, gates }: { readonly value: string; readonly gates: Map<string, Promise<void>> }) {
  const gate = gates.get(value);
  if (gate) use(gate);
  return <output>{value}</output>;
}

function slowPage(...values: string[]) {
  const open = new Map<string, () => void>();
  const gates = new Map(values.map((value) => [value, new Promise<void>((resolve) => open.set(value, resolve))] as const));
  render(<SlowPage gates={gates} />);
  return { arrive: (value: string) => act(async () => open.get(value)?.()) };
}

function RouterPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const search = (value: string) => setParams(value.trim() ? { q: value.trim() } : {});
  return (
    <>
      <QueryInput type="search" aria-label="찾기" value={params.get("q") ?? ""} onChange={(event) => search(event.target.value)} />
      <button type="button" onClick={() => search("")}>지우기</button>
      <button type="button" onClick={() => void navigate(-1)}>뒤로</button>
      <output>{params.get("q") ?? ""}</output>
    </>
  );
}

const routerPage = (first = "/") => render(<MemoryRouter initialEntries={[first]}><RouterPage /></MemoryRouter>);
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("QueryInput", () => {
  it("화면이 따라오기 전에도 친 글자가 그대로 남는다", async () => {
    const { arrive } = slowPage("ㄱ", "가", "가ㄴ", "가나");
    for (const text of ["ㄱ", "가", "가ㄴ", "가나"]) {
      await type(text);
      expect(field().value).toBe(text);
      expect(address()).toBe("");
    }
    await arrive("가나");
    expect(field().value).toBe("가나");
    expect(address()).toBe("가나");
  });

  it("주소에서 앞뒤 빈칸이 잘려도 낱말 사이 빈칸을 칠 수 있다", async () => {
    routerPage();
    await type("brick ");
    expect(address()).toBe("brick");
    expect(field().value).toBe("brick ");
    await type("brick w");
    expect(address()).toBe("brick w");
  });

  it("처음 주소에 담긴 글을 보인다", () => {
    routerPage("/?q=벽돌");
    expect(field().value).toBe("벽돌");
  });

  it("지우기와 뒤로 가기처럼 밖에서 바뀐 값은 따른다", async () => {
    routerPage("/?q=벽돌");
    await type("벽돌벽");
    await press("지우기");
    expect(field().value).toBe("");
    await press("뒤로");
    expect(field().value).toBe("벽돌벽");
    await press("뒤로");
    expect(field().value).toBe("벽돌");
  });
});
