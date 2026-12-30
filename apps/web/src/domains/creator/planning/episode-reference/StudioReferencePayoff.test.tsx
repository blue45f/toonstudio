// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioEpisodeSequence } from "../StudioEpisodeSequence";
import type { EpisodeSequenceDraft } from "../story-continuation";
import { StudioEpisodeReference } from "./StudioEpisodeReference";

const body = "8화 도착\n1컷 은우: 편지는 어디에 숨겼어?\n2컷 약속을 잊지 마.\n10화\n1컷 기차가 온다.\n2컷 약속을 지켰어.\n3컷 편지를 기다렸다.";
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = () => change("빈 회차에 이어 쓸 소재", "payoff:편지");
const target = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "복선을 회수할 화" });
const beats = () => screen.getByRole("list", { name: "소재별 사건 미리보기" });
const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "이 소재와 분량으로 5편 미리보기" });

async function setup() {
  const preview = vi.fn();
  const props = {
    title: "원작", body: "1컷 원래 대본", start: 11, count: 5, reserved: new Set([1]), written: [2],
    ko: true, onPreview: preview, problem: "", settingsProblem: "",
  };
  const root = render(<StudioEpisodeReference {...props} direction="clue" />);
  click("여러 화 붙여넣기");
  change("분석할 대본", body);
  click("원고 분석하기");
  await screen.findByRole("option", { name: /편지 · 미회수 후보/u }, { timeout: 8000 });
  return { preview, props, root };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("웹툰·대본 분석에서 고른 복선 회수", () => {
  it("회수한 약속은 제외하고 빈 화만 제안한다. 작가가 선택할 때까지 원고나 기획을 바꾸지 않는다", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { preview } = await setup();
    expect(screen.getByRole("option", { name: /편지 · 미회수 후보/u })).toBeDefined();
    expect(screen.queryByRole("option", { name: /약속 · 미회수 후보/u })).toBeNull();
    expect(screen.queryByLabelText("복선을 회수할 화")).toBeNull();
    choose();
    expect(button().disabled).toBe(true);
    expect(Array.from(target().options).map(option => option.value)).toEqual(["", "11", "14", "15"]);
    const evidence = screen.getByText("복선을 찾은 회차와 컷");
    fireEvent.click(evidence);
    expect(evidence.parentElement?.textContent).toContain("8화");
    expect(evidence.parentElement?.textContent).toContain("10화");
    expect(evidence.parentElement?.textContent).toContain("3컷");
    change("복선을 회수할 화", "14");
    expect(within(beats()).getAllByRole("listitem")).toHaveLength(2);
    expect(beats().textContent).toContain("14화");
    expect(beats().textContent).not.toContain("15화");
    expect(beats().textContent).not.toMatch(/은우|어디에 숨겼어|기다렸다/u);
    expect(preview).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(preview).toHaveBeenCalledExactlyOnceWith({
      motif: { payoff: "편지", episode: 14 }, repeat: [2, 3], targets: [2, 0, 2, 3, 2], rhythm: undefined,
    });
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "분석할 대본" }).value).toBe(body);
    expect(network).not.toHaveBeenCalled();
  });

  it("사건을 쓴 화로 바뀌면 다시 선택하도록 하고 다른 원고에 이전 결말을 남기지 않는다", async () => {
    const { preview, props, root } = await setup();
    choose();
    change("복선을 회수할 화", "15");
    const clue = beats().textContent;
    root.rerender(<StudioEpisodeReference {...props} direction="relationship" />);
    expect(beats().textContent).not.toBe(clue);
    root.rerender(<StudioEpisodeReference {...props} direction="relationship" written={[2, 4]} />);
    expect(target().value).toBe("");
    expect(button().disabled).toBe(true);
    root.rerender(<StudioEpisodeReference {...props} direction="relationship" />);
    expect(target().value).toBe("");
    change("분석할 대본", "1화\n1컷 편지의 주인이 드러났다.");
    click("원고 분석하기");
    await screen.findByText("분석한 원고 1편", {}, { timeout: 8000 });
    expect(screen.queryByLabelText("복선을 회수할 화")).toBeNull();
    expect(screen.queryByRole("option", { name: /미회수 후보/u })).toBeNull();
    expect(preview).not.toHaveBeenCalled();
  });

  it("작가가 같은 이름을 내 소품으로 찾아도 회수 후보를 별도로 선택할 수 있다", async () => {
    const { preview, props, root } = await setup();
    root.rerender(<StudioEpisodeReference {...props} defaultPanels={12} direction="clue" />);
    fireEvent.click(screen.getByText("내 소품 찾기"));
    change("찾을 소품 이름", "편지");
    click("원고 분석하기");
    expect((await screen.findByRole<HTMLOptionElement>("option", { name: /편지 · 내 소품/u }, { timeout: 8000 })).value).toBe("편지");
    choose();
    change("복선을 회수할 화", "11");
    expect(within(beats()).getAllByRole("listitem")).toHaveLength(1);
    click("이 소재로 5편 미리보기");
    expect(preview).toHaveBeenLastCalledWith({ motif: { payoff: "편지", episode: 11 }, rhythm: undefined });
    change("빈 회차에 이어 쓸 소재", "편지");
    expect(screen.queryByLabelText("복선을 회수할 화")).toBeNull();
    click("이 소재로 5편 미리보기");
    expect(preview).toHaveBeenLastCalledWith({ motif: { prop: "편지" }, rhythm: undefined });
    choose();
    expect(target().value).toBe("");
  });

  it("작가가 선택한 빈 화에서만 복선을 회수하고 직접 쓴 사건과 끝 장면을 보존한다", async () => {
    const create = vi.fn<(drafts: readonly EpisodeSequenceDraft[]) => boolean>(() => true);
    const source = { title: "8화", number: 9, body: "장면 1 — 정류장\n하은: 내 우산 가져갔어?", synopsis: "", logline: "" };
    render(<StudioEpisodeSequence projectId="cloud" sourceId="rain" source={source} available={90} canAppend onCreate={create} onCancel={vi.fn()} />);
    click("웹툰·대본 분석");
    await screen.findByRole("region", { name: "원고 분석" }, { timeout: 8000 });
    click("여러 화 붙여넣기");
    change("분석할 대본", "6화\n1컷 은우: 편지는 어디에 숨겼어?\n2컷 약속을 잊지 마.\n8화\n1컷 기차가 온다.\n2컷 약속을 지켰어.\n3컷 편지를 기다렸다.");
    click("원고 분석하기");
    await screen.findByText("분석한 원고 2편", {}, { timeout: 8000 });
    change("전개 방향", "clue");
    change("회차별 사건", "\n중간에 직접 쓴 사건");
    change("마지막 화의 끝 장면", "밖에서 종이 울린다.");
    change("빈 회차에 이어 쓸 소재", "payoff:편지");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "이 소재와 분량으로 3편 미리보기" }).disabled).toBe(true);
    const target = screen.getByRole<HTMLSelectElement>("combobox", { name: "복선을 회수할 화" });
    expect(Array.from(target.options).map(option => option.value)).toEqual(["", "9", "11"]);
    fireEvent.change(target, { target: { value: "11" } });
    const beats = within(screen.getByRole("list", { name: "소재별 사건 미리보기" })).getAllByRole("listitem");
    expect(beats.map(item => item.querySelector("strong")?.textContent)).toEqual(["9화", "11화"]);
    const answer = beats[1]?.textContent?.split(" · 회수 · ")[1];
    expect(answer).toContain("편지의 접힌 모서리");
    if (!answer) throw new Error("payoff action missing");
    click("이 소재와 분량으로 3편 미리보기");
    expect(create).not.toHaveBeenCalled();
    click("대본 3편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.[0]?.body).not.toContain(answer);
    expect(drafts?.[1]?.body).toContain("중간에 직접 쓴 사건");
    expect(drafts?.[2]?.body).toContain(answer);
    expect(drafts?.[2]?.body.endsWith("밖에서 종이 울린다.")).toBe(true);
    expect(JSON.stringify(drafts)).not.toMatch(/은우|어디에 숨겼어|기다렸다/u);
  });
});
