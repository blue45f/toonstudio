// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EPISODE_CHECK_REPLIES, EPISODE_SCRIPT } from "./assist/__fixtures__/episode-check-replies";
import { EPISODE_MATERIAL_REPLIES } from "./assist/__fixtures__/episode-material-replies";
import { EPISODE_MATERIALS, type EpisodeMaterialId } from "./assist/assist-episode-materials";
import { toScriptNote } from "./assist/script-cut-lines";
import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioEpisodeMaterialsPanel } from "./StudioEpisodeMaterialsPanel";
import { StudioWebtoonEpisodicDoctorPanel } from "./StudioWebtoonEpisodicDoctorPanel";

import { assistParse } from "@/shared/ai/assist/assist-transport";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

const parseMock = vi.mocked(assistParse);
const writeText = vi.fn<(text: string) => Promise<void>>();
const received = (reply: unknown) =>
  ({ message: { model: "claude-haiku-5-5", usage: { input_tokens: 900, output_tokens: 300 } }, parsed: reply }) as never;

beforeEach(() => {
  parseMock.mockReset();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  useI18n.setState({ lang: "ko" });
});
afterEach(cleanup);

function Workspace({ script: initial = EPISODE_SCRIPT }: { readonly script?: string }) {
  const [script, setScript] = useState(initial);
  return (
    <>
      <output data-testid="script">{script}</output>
      <StudioEpisodeMaterialsPanel
        assistInput={{ scriptText: script }}
        onAppendDirectionLine={(line) => setScript((current) => `${current}\n${toScriptNote(line)}`)}
      />
    </>
  );
}

const ALL_MATERIALS = EPISODE_MATERIALS.map((material) => [material.label[0], material] as const);
const panel = () => screen.getByTestId("studio-episode-materials-panel");
const tabOf = (id: EpisodeMaterialId) => screen.getByTestId(`episode-material-tab-${id}`);
const body = () => within(within(panel()).getByRole("tabpanel"));
const runButton = () => within(panel()).getByRole<HTMLButtonElement>("button", { name: /만들기$/u });
const source = () => screen.getByTestId("episode-material-source").textContent;

async function make(id: EpisodeMaterialId, reply: unknown = EPISODE_MATERIAL_REPLIES[id]) {
  fireEvent.click(tabOf(id));
  parseMock.mockResolvedValueOnce(received(reply));
  await act(async () => { fireEvent.click(runButton()); });
}

const copyAll = async () => {
  for (const button of body().getAllByRole("button", { name: /복사하기$/u })) await act(async () => { fireEvent.click(button); });
  return writeText.mock.calls.map(([text]) => text);
};

describe("AI를 실행하기 전", () => {
  it.each(ALL_MATERIALS)("%s: 무엇을 쓰는지만 알리고 예시 글을 보여 주지 않는다", (_label, material) => {
    render(<Workspace />);
    fireEvent.click(tabOf(material.id));
    expect(body().getByText(material.about[0])).toBeTruthy();
    expect(source()).toContain("아직 AI 결과가 없어요");
    expect(body().getAllByRole("button")).toEqual([runButton()]);
    expect(parseMock).not.toHaveBeenCalled();
  });

  it("글자를 키우면 칸 수가 줄고, 상자 옆 여백은 글자와 함께 커지지 않는다", async () => {
    render(<Workspace />);
    await make("four-panels");
    expect(within(panel()).getByRole("tablist").className).toContain("auto-fit");
    const growing = [panel(), ...panel().querySelectorAll("*")]
      .flatMap((element) => [...element.classList])
      .filter((name) => /^p[xlr]?-[\d.]+$/u.test(name));
    expect(growing).toEqual([]);
  });

  it("대본이 비어 있으면 만들 수 없고 이유를 알린다", () => {
    render(<Workspace script="" />);
    expect(runButton().disabled).toBe(true);
    expect(source()).toContain("대본이 비어 있어요");
  });
});

describe("만든 글", () => {
  it("보이는 글을 그대로 복사하고, 누른 단추에만 복사했다고 알린다", async () => {
    render(<Workspace />);
    await make("intro");
    const copies = body().getAllByRole("button", { name: /복사하기$/u });
    expect(copies.map((button) => button.getAttribute("aria-label"))).toEqual(["한 줄 소개: 복사하기", "소개 글: 복사하기", "태그: 복사하기"]);
    await act(async () => { fireEvent.click(copies[1]!); });
    expect(writeText.mock.calls).toEqual([[EPISODE_MATERIAL_REPLIES.intro.introduction]]);
    expect(body().getByText(EPISODE_MATERIAL_REPLIES.intro.introduction)).toBeTruthy();
    expect(body().getByRole("button", { name: "소개 글: 복사했어요" })).toBeTruthy();
    expect(body().getAllByRole("button", { name: /복사하기$/u })).toHaveLength(2);
  });

  it("퀴즈를 복사하면 정답은 빠지고, 화면에는 정답이 보인다", async () => {
    render(<Workspace />);
    await make("reader-quiz", { ...EPISODE_MATERIAL_REPLIES["reader-quiz"], items: [{ ...EPISODE_MATERIAL_REPLIES["reader-quiz"].items[0], answerNumber: 3 }] });
    expect(body().getByText("3. 책", { exact: true })).toBeTruthy();
    const [copied] = await copyAll();
    expect(copied).toContain("3. 책");
    expect(copied).not.toContain("정답");
  });

  it("클립보드를 쓸 수 없으면 복사하지 못했다고 알린다", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<Workspace />);
    await make("goods");
    await copyAll();
    expect(body().getByRole("alert").textContent).toMatch(/복사/u);
    expect(body().queryByRole("button", { name: /복사했어요/u })).toBeNull();
  });

  it("움직일 장면의 할 일은 그 컷의 메모로 넣는다", async () => {
    render(<Workspace />);
    await make("motion-prompts");
    fireEvent.click(body().getByRole("button", { name: "대본에 메모로 넣기" }));
    expect(screen.getByTestId("script").textContent).toBe(`${EPISODE_SCRIPT}\n※ [컷 4] ${EPISODE_MATERIAL_REPLIES["motion-prompts"].items[0].stageLineKo}`);
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
  });

  it("만들 것이 없다는 답은 이유와 함께 그대로 알린다", async () => {
    render(<Workspace />);
    await make("prop-prompts", { summaryKo: "대본에 물건이 나오지 않아요.", items: [] });
    expect(body().getByText("대본에 물건이 나오지 않아요.")).toBeTruthy();
    expect(body().getByText("AI 답에 만든 글이 없어요.")).toBeTruthy();
  });
});

it("연재 점검과 나란히 써도 서로의 결과를 지우지 않는다", async () => {
  const openDocument = { documentKey: "new", instanceId: "first" };
  const open = () => render(
    <StudioDocumentRuntimeContext value={openDocument}>
      <StudioWebtoonEpisodicDoctorPanel assistInput={{ scriptText: EPISODE_SCRIPT }} onAppendDirectionLine={() => {}} onChangeScript={() => {}} />
      <Workspace />
    </StudioDocumentRuntimeContext>,
  );
  const view = open();
  await make("goods");
  parseMock.mockResolvedValueOnce(received(EPISODE_CHECK_REPLIES["reading-flow"]));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "AI로 이 항목 점검하기" })); });
  view.unmount();
  open();
  expect(screen.getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
  fireEvent.click(tabOf("goods"));
  expect(body().getByText(EPISODE_MATERIAL_REPLIES.goods.summaryKo)).toBeTruthy();
});

it.each(ALL_MATERIALS)("%s: 영어 화면의 이름과 단추에 한국어가 남지 않는다", async (_label, material) => {
  useI18n.setState({ lang: "en" });
  // AI 답은 한국어로 오므로 글자를 영어로 바꾼 답을 써서 화면이 붙인 말만 살핀다.
  const english = JSON.parse(JSON.stringify(EPISODE_MATERIAL_REPLIES[material.id]).replace(/[가-힣]+/gu, "text")) as unknown;
  render(<Workspace script={EPISODE_SCRIPT.replace(/[가-힣]+/gu, "text")} />);
  fireEvent.click(tabOf(material.id));
  parseMock.mockResolvedValueOnce(received(english));
  await act(async () => { fireEvent.click(within(panel()).getByRole("button", { name: "Make this with AI" })); });
  expect(within(panel()).getAllByRole("button", { name: /: Copy$/u }).length).toBeGreaterThan(0);
  expect(panel().textContent).not.toMatch(/[가-힣]/u);
  for (const node of panel().querySelectorAll("[aria-label]")) expect(node.getAttribute("aria-label")).not.toMatch(/[가-힣]/u);
});
