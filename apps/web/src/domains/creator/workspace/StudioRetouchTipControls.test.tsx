// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { setStudioSmudgeMixSettings } from "../brush/studio-smudge-mix-settings";
import { encodeStudioBrushTipAlphaMapBase64 } from "../brush/studio-brush-tip-stamp";
import { dodgeBurnBrushFalloff } from "./dodge-burn-brush";
import { studioRetouchToolHelp } from "./retouch-help";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import {
  createRetouchTipChoices, RETOUCH_TIP_TOOLS, type BrushInHand, type RetouchTipChoices, type RetouchTipTool,
} from "./retouch-tip-choice";
import { RETOUCH_TIP_I18N_EN as EN, RETOUCH_TIP_I18N_KO as KO } from "./retouch-tip-i18n";
import { placeRetouchTip } from "./retouch-tip-place";
import { smudgeBrushWeight } from "./smudge";
import { StudioDodgeBurnPanel } from "./StudioDodgeBurnPanel";
import { StudioRetouchTipControls } from "./StudioRetouchTipControls";
import { StudioSmudgePanel } from "./StudioSmudgePanel";
import { StudioWetMixPanel } from "./StudioWetMixPanel";

import type { StudioAsyncKeyValueStore } from "./local-database";
import type { ReactElement } from "react";

import { useI18n } from "@/shared/lib/i18n";

/** 시험마다 새로 연 탭의 진짜 기억(`createRetouchTipChoices`). 저장소만 가짜다. */
const tab = vi.hoisted((): { choices: RetouchTipChoices | null } => ({ choices: null }));
vi.mock("./retouch-tip-choice", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./retouch-tip-choice")>()),
  get retouchTips() { return tab.choices; },
}));

/** 브러시 목록에서 하나를 골라 든다. */
async function pick(id: string): Promise<BrushInHand> {
  const selection = await materializeStudioBrushCatalogSelection(id);
  if (!selection) throw new Error(`고를 수 없는 브러시: ${id}`);
  const { catalogName: name, runtimeBrushId: brushId, defaultWidth: strokeWidth, defaultOpacity: brushOpacity } = selection;
  const applied = { brushId, strokeWidth, brushOpacity, color: "#16100c" };
  return { name, brush: studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, applied), eraser: false };
}

/** 그림 파일에서 가져온 브러시. 32칸 붓끝 그림의 줄마다 왼쪽 inked 칸이 진하다. */
function imported(name: string, inked: number): BrushInHand {
  const cells = Uint8Array.from({ length: 32 * 32 }, (_, index) => (index % 32 < inked ? 255 : 0));
  const brushDynamics = normalizeStudioBrushDynamicsSettings({
    tip: { shape: "round", softness: 0, alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(cells), alphaMapSize: 32 },
  });
  return { name, brush: { ...DEFAULT_STUDIO_BRUSH_SNAPSHOT, brushDynamics }, eraser: false };
}

/** 같은 브러시에 올 무늬 질감 그림을 입힌다. */
function woven({ name, brush, eraser }: BrushInHand): BrushInHand {
  const grain = { amount: 0.6, tile: { kind: "builtin", id: "pattern:canvas-weave" } };
  const brushDynamics = normalizeStudioBrushDynamicsSettings({ ...brush.brushDynamics, grain });
  return { name: `올 ${name}`, brush: { ...brush, brushDynamics }, eraser };
}

const bar = imported("막대", 16);
const blank = imported("빈 그림", 0);
let chalk: BrushInHand;
let pen: BrushInHand;
let hatching: BrushInHand;
let grainyChalk: BrushInHand;
/** 작가가 촉에 막대 그림을 넣은 먹. */
let barWash: BrushInHand;
beforeAll(async () => {
  [chalk, pen, hatching, grainyChalk, barWash] = await Promise.all(
    [pick("chalk"), pick("gpen"), pick("web-hatch-color"), pick("v6:texture-chalk"), pick("ink-wash")],
  );
  barWash = { ...barWash, brush: { ...barWash.brush, brushDynamics: bar.brush.brushDynamics } };
});

const rows = new Map<string, string>();
const working: StudioAsyncKeyValueStore = {
  get: async (key) => rows.get(key) ?? null,
  set: async (key, value) => { rows.set(key, value); },
  delete: async (key) => { rows.delete(key); },
};
const openTab = (open: () => Promise<StudioAsyncKeyValueStore> = async () => working) => { tab.choices = createRetouchTipChoices(open); };
const choiceOf = (tool: RetouchTipTool) => tab.choices!.get(tool);

/** 캔버스에 그린 그림의 투명도(칸마다의 진하기)와 색. jsdom 은 그리지 못하므로 넘긴 픽셀을 적어 둔다. */
let painted: Uint8Array[] = [];
let inks: number[][] = [];
beforeEach(() => {
  rows.clear();
  openTab();
  painted = [];
  inks = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: ({ data }: ImageData) => {
      painted.push(Uint8Array.from({ length: data.length / 4 }, (_, index) => data[index * 4 + 3]!));
      inks.push([...data.subarray(0, 3)]);
    },
  }) as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

/** 읽고 저장하는 일이 끝나 화면에 반영될 때까지 기다린다. */
const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

const group = () => screen.getByRole("group", { name: "브러시 모양" });
const button = (name: string) => within(group()).getByRole<HTMLButtonElement>("button", { name });
const takeButton = () => button("지금 브러시 모양 쓰기");
const pressed = () => within(group()).getAllByRole("button")
  .filter((each) => each.hasAttribute("aria-pressed"))
  .map((chip) => [chip.textContent, chip.getAttribute("aria-pressed") === "true"]);
const picture = (name: string) => within(group()).getByRole("img", { name: `‘${name}’ 붓끝 모양` });
const describedBy = (element: HTMLElement) => element.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!);
const description = (element: HTMLElement) => describedBy(element).map(({ textContent }) => textContent).join(" ");
const hint = () => description(group());

type Sentence = keyof typeof KO extends `studio.retouchTip.${infer Name}` ? Name : never;
const said = (...names: Sentence[]) => names.map((name) => KO[`studio.retouchTip.${name}`]).join(" ");

async function show(inHand: BrushInHand, { tool = "smudge", disabled = false, hardness = 0 }: { tool?: RetouchTipTool; disabled?: boolean; hardness?: number } = {}) {
  const controls = (drawingBrush: BrushInHand, edge: number) =>
    <StudioRetouchTipControls tool={tool} drawingBrush={drawingBrush} hardness={edge} disabled={disabled} />;
  const { rerender } = render(controls(inHand, hardness));
  await settle();
  return { hold: (next: BrushInHand) => rerender(controls(next, hardness)), harden: (edge: number) => rerender(controls(inHand, edge)) };
}

describe("픽셀 붓의 브러시 모양 칸", () => {
  it("처음에는 둥근 붓이다. 한 번 누르면 지금 브러시의 모양을 가져와 그 붓에만 쓴다", async () => {
    await show(chalk);
    expect(pressed()).toEqual([["둥근 붓", true]]);
    // 마우스를 올려야 보이는 말은 화면 낭독기와 손가락에 닿지 않는다. 단추의 설명에도 넣는다.
    expect(description(takeButton())).toBe(`${said("takeTip")} 지금 브러시: 초크`);
    expect(takeButton().title).toBe(said("takeTip"));
    fireEvent.click(takeButton());
    expect(pressed()).toEqual([["둥근 붓", false], ["초크", true]]);
    expect(RETOUCH_TIP_TOOLS.map((tool) => choiceOf(tool).shaped)).toEqual([true, false, false]);
  });

  it("그리기 브러시를 바꿔도 가져온 모양은 그대로다. 둥근 붓과 오가도 남는다", async () => {
    const { hold } = await show(chalk);
    fireEvent.click(takeButton());
    hold(pen);
    expect(description(takeButton())).toContain(`지금 브러시: ${pen.name}`);
    expect(pressed()).toEqual([["둥근 붓", false], ["초크", true]]);
    fireEvent.click(button("둥근 붓"));
    expect(pressed()).toEqual([["둥근 붓", true], ["초크", false]]);
    expect(choiceOf("smudge").shaped).toBe(false);
    fireEvent.click(button("초크"));
    expect(choiceOf("smudge")).toMatchObject({ shaped: true, kept: { name: "초크" } });
  });

  it("그림은 획에 쓰는 붓끝 그대로이고, 오른쪽으로 그을 때의 방향으로 누워 있다", async () => {
    await show(hatching);
    fireEvent.click(takeButton());
    const { cells, angle } = retouchTipOfBrush(hatching.brush)!;
    expect(angle).toBeCloseTo(Math.PI / 4);
    expect(Buffer.compare(painted.at(-1)!, cells)).toBe(0);
    expect(Number(/^rotate\((.+)rad\)$/u.exec(picture("해치 채색(평행)").style.transform)?.[1])).toBeCloseTo(angle);
  });

  it.each<[RetouchTipTool, (away: number, hardness: number) => number]>([
    ["smudge", (away, hardness) => smudgeBrushWeight(away, 0, 1, hardness)],
    ["dodge-burn", (away, hardness) => dodgeBurnBrushFalloff(away, 1, hardness)],
    ["wet-mix", (away, hardness) => dodgeBurnBrushFalloff(away, 1, hardness)],
  ])("%s: 둥근 붓일 때는 그 붓이 정말 쓰는 세기를 돌리지 않고 보여 주고, 가장자리 단단함을 바꾸면 따라 바뀐다", async (tool, weight) => {
    const { harden } = await show(hatching, { tool });
    fireEvent.click(takeButton());
    fireEvent.click(button("둥근 붓"));
    expect(picture("둥근 붓").style.transform).toBe("rotate(0rad)");
    for (const hardness of [0, 0.5, 1]) {
      harden(hardness);
      const cells = painted.at(-1)!, side = Math.sqrt(cells.length), radius = side / 2 - 1;
      for (const [x, y] of [[64, 64], [90, 70], [30, 20], [64, 120], [1, 1], [127, 60]] as const) {
        const away = Math.hypot(x - (side - 1) / 2, y - (side - 1) / 2) / radius;
        expect(cells[y * side + x]).toBe(Math.round(255 * weight(away, hardness)));
      }
    }
  });

  it("붓끝은 밝은 바탕에 짙은 먹색으로 찍는다", async () => {
    await show(chalk);
    fireEvent.click(takeButton());
    expect(inks.at(-1)!.every((value) => value < 40)).toBe(true);
  });

  it("지우개를 들고 있으면 가져올 수 없다고 알려 준다. 쓰던 모양은 그대로 쓴다", async () => {
    const { hold } = await show(chalk);
    fireEvent.click(takeButton());
    hold({ ...pen, eraser: true });
    expect(takeButton().disabled).toBe(true);
    expect(description(takeButton())).toBe(said("eraser"));
    expect(pressed()).toEqual([["둥근 붓", false], ["초크", true]]);
    expect(button("둥근 붓").disabled).toBe(false);
  });

  it("붓끝을 찾지 못하면 쓰던 모양을 두고 그렇다고 알린다. 다른 브러시를 들거나 다른 것을 고르면 그 말은 사라진다", async () => {
    const { hold } = await show(hatching);
    fireEvent.click(takeButton());
    hold(blank);
    fireEvent.click(takeButton());
    expect(hint()).toBe(said("failed", "hintHardness"));
    expect(pressed()).toEqual([["둥근 붓", false], ["해치 채색(평행)", true]]);
    // 편집기는 화면을 그릴 때마다 브러시 객체를 새로 만든다. 같은 브러시면 말이 남아야 한다.
    hold({ ...blank, brush: { ...blank.brush, strokeWidth: 40 } });
    expect(hint()).toBe(said("failed", "hintHardness"));

    hold(bar);
    expect(hint()).toBe(said("hintShape", "hintHardness"));
    hold(blank);
    fireEvent.click(takeButton());
    fireEvent.click(button("둥근 붓"));
    expect(hint()).toBe(said("hintRound"));
  });

  it("고른 모양이 어떻게 그어지는지 알려 준다", async () => {
    const { hold } = await show(chalk);
    expect(hint()).toBe(said("hintRound"));
    const hints = [chalk, pen, hatching, grainyChalk, bar, woven(bar), woven(chalk), barWash].map((inHand) => {
      hold(inHand);
      fireEvent.click(takeButton());
      return hint();
    });
    expect(hints).toEqual([
      said("hintPaper", "hintHardness"), said("hintLookalike", "hintHardness"), said("hintShape", "hintHardness"),
      said("hintLookalike", "hintHardness"), said("hintShape", "hintHardness"), said("hintTexture", "hintHardness"),
      said("hintTexture", "hintHardness"), // 질감 그림을 고른 마른 브러시는 그릴 때 종이를 타지 않는다.
      said("hintShape", "hintHardness"), // 먹은 모양을 빌리지만, 작가가 넣은 그림은 그대로 쓴다.
    ]);
  });

  it("종이나 질감에 닿는다고 말한 브러시만 획에도 그 결이 들어간다", () => {
    const layers = [chalk, pen, hatching, grainyChalk, bar, woven(bar), woven(chalk)].map(({ brush }) =>
      placeRetouchTip(retouchTipOfBrush(brush)!, brush, { width: 40 }, 40, 40).layers.length);
    expect(layers).toEqual([1, 0, 0, 0, 0, 1, 1]);
  });

  it("기억해 둔 모양을 다 읽을 때까지 읽는 중이라고 알리고, 읽으면 바로 보여 준다", async () => {
    await show(chalk);
    fireEvent.click(takeButton());
    await settle();
    cleanup();

    let answer: (store: StudioAsyncKeyValueStore) => void = () => undefined;
    openTab(() => new Promise((resolve) => { answer = resolve; }));
    await show(pen);
    expect(hint()).toBe(said("loading"));
    answer(working);
    await settle();
    expect(pressed()).toEqual([["둥근 붓", false], ["초크", true]]);
    expect(hint()).toBe(said("hintPaper", "hintHardness"));
  });

  it("읽지 못했으면 둥근 붓일 때만 그렇게 알리고, 새로 가져온 모양은 저장하지 못했다고 알린다", async () => {
    openTab(() => Promise.reject(new Error("막힘")));
    await show(chalk);
    expect(hint()).toBe(said("unavailable"));
    fireEvent.click(takeButton());
    expect(hint()).toBe(said("hintPaper", "hintHardness"));
    await settle();
    expect(hint()).toBe(said("unsaved", "hintHardness"));
    cleanup();
    // 모양을 가져온 적 없는 붓에는 저장하지 못한 모양도 없다.
    await show(chalk, { tool: "wet-mix" });
    expect(hint()).toBe(said("hintRound"));
  });

  it("문서가 잠기면 모두 잠근다", async () => {
    tab.choices!.take("smudge", chalk);
    await show(pen, { disabled: true });
    expect([button("둥근 붓"), button("초크"), takeButton()].map(({ disabled }) => disabled)).toEqual([true, true, true]);
    fireEvent.click(button("둥근 붓"));
    fireEvent.click(takeButton());
    expect(choiceOf("smudge")).toMatchObject({ shaped: true, kept: { name: "초크" } });
  });

  it("손가락으로 누를 단추는 모두 44px 이상이고, 긴 이름은 줄을 바꿔 다 보여 준다", async () => {
    const long = "아주 길게 이름을 붙인 거친 분필 브러시".repeat(4);
    tab.choices!.take("smudge", { ...chalk, name: long });
    await show(pen);
    for (const each of within(group()).getAllByRole("button")) expect(each.className).toContain("pointer-coarse:min-h-11");
    expect(button(long).className).toMatch(/max-w-full.*overflow-wrap:anywhere/u);
  });

  it("바뀐 안내는 읽어 주되, 패널에 하나뿐인 상태 줄을 늘리지 않는다", async () => {
    await show(chalk);
    expect(describedBy(group())[0]!.getAttribute("aria-live")).toBe("polite");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("영어 화면에서는 영어로 보이고, 두 언어의 문구가 짝이 맞는다", async () => {
    expect(Object.keys(EN)).toEqual(Object.keys(KO));
    useI18n.setState({ lang: "en" });
    await show(chalk);
    expect(screen.getByRole("group", { name: "Brush shape" })).toBeTruthy();
    expect(screen.getByText("Current brush: 초크")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use the current brush's shape" }));
    expect(screen.getByRole("img", { name: "Tip shape of “초크”" })).toBeTruthy();
  });

  it("도구 줄이 영어로 부르는 내장 브러시는 여기서도 같은 이름이다. 작가가 붙인 이름은 그대로 둔다", async () => {
    useI18n.setState({ lang: "en" });
    const smooth: BrushInHand = { name: "매끈한 펜", brush: DEFAULT_STUDIO_BRUSH_SNAPSHOT, eraser: false };
    const { hold } = await show(smooth);
    expect(screen.getByText("Current brush: Smooth pen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use the current brush's shape" }));
    expect(screen.getByRole("button", { name: "Smooth pen" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Tip shape of “Smooth pen”" })).toBeTruthy();
    expect(choiceOf("smudge").kept?.name).toBe("매끈한 펜"); // 언어를 바꾸면 이름도 다시 바뀐다.
    hold({ ...smooth, name: "내 먹선" });
    expect(screen.getByText("Current brush: 내 먹선")).toBeTruthy();
  });
});

const none = () => undefined;
/** 문지르기의 가장자리 단단함은 패널이 받지 않고 탭의 설정을 읽는다. */
beforeEach(() => { setStudioSmudgeMixSettings({ hardnessPercent: 40 }); });
interface Given { readonly drawingBrush?: BrushInHand; readonly disabled?: boolean }
const PANELS: readonly (readonly [RetouchTipTool, number, (given: Given) => ReactElement])[] = [
  ["smudge", 0.4, (given) => (
    <StudioSmudgePanel
      active={false} radius={20} strength={40} {...given}
      onToggleActive={none} onRadiusChange={none} onStrengthChange={none}
    />
  )],
  ["dodge-burn", 0.7, (given) => (
    <StudioDodgeBurnPanel
      active={false} mode="dodge" range="midtones" sponge="saturate" radiusPx={20} hardness={0.7} exposure={30} {...given}
      onToggleActive={none} onModeChange={none} onRangeChange={none} onSpongeChange={none}
      onRadiusChange={none} onHardnessChange={none} onExposureChange={none}
    />
  )],
  ["wet-mix", 0.7, (given) => (
    <StudioWetMixPanel
      active={false} radius={20} strength={40} wetness={40} pickup={40} hardness={0.7} paintColor="#ffd300" {...given}
      onToggleActive={none} onRadiusChange={none} onStrengthChange={none}
      onWetnessChange={none} onPickupChange={none} onHardnessChange={none}
    />
  )],
];

describe.each(PANELS)("%s 패널", (tool, hardness, panel) => {
  const slider = () => screen.getByRole<HTMLInputElement>("slider", { name: /^가장자리 단단함/u });

  it("펜 필압 바로 위에 칸이 있고, 그 붓의 모양을 바꾼다", async () => {
    render(panel({ drawingBrush: chalk }));
    await settle();
    expect(group().nextElementSibling?.getAttribute("data-testid")).toBe("retouch-pressure");
    fireEvent.click(takeButton());
    expect(RETOUCH_TIP_TOOLS.filter((each) => choiceOf(each).shaped)).toEqual([tool]);
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("패널이 잠기면 이 칸도 잠긴다", async () => {
    render(panel({ drawingBrush: chalk, disabled: true }));
    await settle();
    expect([button("둥근 붓").disabled, takeButton().disabled]).toEqual([true, true]);
  });

  it("모양을 쓰는 동안 가장자리 단단함은 값을 지닌 채 쉬고, 둥근 붓으로 돌아오면 다시 듣는다", async () => {
    render(panel({ drawingBrush: chalk }));
    await settle();
    const states = [takeButton, () => button("둥근 붓")].map((control) => {
      fireEvent.click(control());
      return [slider().disabled, Number(slider().value)];
    });
    const shown = tool === "smudge" ? hardness * 100 : hardness; // 문지르기의 슬라이더는 퍼센트다.
    expect(states).toEqual([[true, shown], [false, shown]]);
  });

  it("둥근 붓의 그림은 이 패널의 가장자리 단단함으로 그린다", async () => {
    render(panel({ drawingBrush: chalk }));
    await settle();
    const cells = painted.at(-1)!, side = Math.sqrt(cells.length), away = 0.75, at = Math.round((side - 1) / 2 + away * (side / 2 - 1));
    const real = Math.abs(at - (side - 1) / 2) / (side / 2 - 1), centre = Math.hypot(real, 0.5 / (side / 2 - 1));
    const weight = tool === "smudge" ? smudgeBrushWeight(centre, 0, 1, hardness) : dodgeBurnBrushFalloff(centre, 1, hardness);
    expect(cells[(side / 2) * side + at]).toBe(Math.round(255 * weight));
  });

  it("그리기 브러시를 알려 주지 않는 화면에는 칸이 없다", () => {
    render(panel({}));
    expect(screen.queryByRole("group", { name: "브러시 모양" })).toBeNull();
    expect(slider().disabled).toBe(false);
  });

  it("처음 쓰는 사람에게도 이 칸을 알려 준다", () => {
    expect(studioRetouchToolHelp(tool).steps[1].body).toMatch(/ ‘브러시 모양’에서 그리기 브러시의 붓끝으로 바꿀 수 있어요\.$/u);
  });
});
