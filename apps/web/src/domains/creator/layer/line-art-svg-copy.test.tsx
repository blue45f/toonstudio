// @vitest-environment jsdom

/** «벡터 선화 SVG 복사»가 임시 직선이 아니라 페이지에 실제로 그린 획을 담는지 지킨다. */

import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { setStudioDraftExportChoice } from "../export/studio-draft-export";
import { resetStudioDestructiveActionLedger, setStudioDestructiveConfirmPresenter } from "../workspace/destructive-action-preview";

import { LAYER_SELECTION_LIMIT } from "./layers";
import { lineArtToCopy } from "./line-art-svg-copy";
import { StudioLayerCompsPanel } from "./StudioLayerCompsPanel";

import type { El } from "../studio-element-model";
import type { SvgExportPageInput, SvgExportResult } from "../export/studio-svg-export-types";

const broken = vi.hoisted(() => ({ message: "" }));
/** 정해 두면 직렬화기 대신 이 결과를 준다. */
const exported = vi.hoisted((): { result: SvgExportResult | null } => ({ result: null }));

// jsdom에는 Worker가 없다. 복사를 누르면 제품과 같은 직렬화기를 이 자리에서 돌린다.
vi.mock("../export/studio-document-export-loaders", () => ({
  loadStudioSvgExportWorkerClientModule: async () => {
    if (broken.message) throw new Error(broken.message);
    const client = await vi.importActual<typeof import("../export/studio-svg-export-worker-client")>("../export/studio-svg-export-worker-client");
    return { ...client, runStudioSvgExportWorker: async (page: SvgExportPageInput) => exported.result ? { result: exported.result } : client.runStudioSvgExportWorker(page, { executionBackend: "direct" }) };
  },
}));

const stroke = (id: string, color: string, points: number[], more: Record<string, unknown> = {}) =>
  ({ id, type: "draw", kind: "line", points, stroke: color, strokeWidth: 4, ...more }) as unknown as El;
const HAIR = stroke("hair", "#c0ffee", [120, 40, 260, 300]);
const EYES = stroke("eyes", "#123abc", [30, 200, 90, 210]);
const DRAFT = stroke("draft", "#dead01", [5, 5, 9, 9], { hidden: true });
const FOLDED = stroke("folded", "#dead02", [5, 5, 9, 9], { groupId: "sketches" });
const PHOTO = { id: "photo", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 80, height: 60, rotation: 0 } as unknown as El;
const PAGE = [PHOTO, DRAFT, FOLDED, HAIR, EYES];
const GROUPS = [{ id: "sketches", name: "Sketches", hidden: true }];

let copied: string[] = [];
const allowClipboard = (writeText: (text: string) => Promise<void> = async (text) => { copied.push(text); }) =>
  vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText } });

async function openTemplates(elements: readonly El[], selectedIds: readonly string[] = []) {
  const { container } = render(
    <StudioLayerCompsPanel
      layers={elements.map(({ id }) => ({ id, visible: true, opacity: 1 }))} groups={GROUPS} onApplyComp={vi.fn()}
      lineArt={{ elements, groups: GROUPS, width: 640, height: 900, theme: "classic", selectedIds }}
    />,
  );
  await waitFor(() => expect(container.querySelector("details")).toBeTruthy(), { timeout: 10_000 });
  return { container, status: () => container.querySelector("details p[role='status']")?.textContent ?? "" };
}
const copyButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "벡터 선화 SVG 복사" });

beforeEach(() => { copied = []; broken.message = ""; exported.result = null; showStudioIn("ko"); allowClipboard(); });
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  showStudioIn("ko");
});

describe("벡터 선화 SVG 복사", () => {
  it("보이는 획만 페이지에 그린 자리와 색 그대로 담는다", async () => {
    const { status } = await openTemplates(PAGE);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toBe("벡터 선화 SVG를 클립보드에 복사했어요 (2개 획)"), { timeout: 40_000 });
    const [svg] = copied;
    expect(copied).toHaveLength(1);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="640" height="900"/u);
    expect(svg).toContain("#c0ffee");
    expect(svg).toContain("#123abc");
    expect(svg).toContain("120 40");
    expect(svg).toContain("260 300");
    expect(svg, "숨긴 획과 이미지, 종이는 넣지 않는다").not.toMatch(/#dead0|<image|<rect/u);
  }, 60_000);

  it("방금 그어 아직 목록에 없는 획까지 원고에 넣고 나서 담는다", async () => {
    const JUST_DRAWN = stroke("just-drawn", "#77aa11", [10, 10, 40, 40]);
    function Page() {
      const [elements, setElements] = useState<readonly El[]>([HAIR]);
      return <StudioLayerCompsPanel layers={[]} onApplyComp={vi.fn()} lineArt={{
        elements, groups: GROUPS, width: 640, height: 900, theme: "classic", selectedIds: [], settleStrokes: () => { flushSync(() => { setElements([HAIR, JUST_DRAWN]); }); },
      }} />;
    }
    const { container } = render(<Page />);
    await waitFor(() => expect(container.querySelector("details")).toBeTruthy(), { timeout: 10_000 });
    fireEvent.click(copyButton());
    await waitFor(() => expect(container.querySelector("details p[role='status']")?.textContent).toContain("(2개 획)"), { timeout: 10_000 });
    expect(copied[0]).toContain("#77aa11");
    const shell = readFileSync("apps/web/src/domains/creator/StudioInspectorAsideShell.tsx", "utf8");
    expect(shell).toContain('settleStrokes: () => handleLayerNavigatorAction({ type: "settle-strokes" })');
  }, 60_000);

  it("고른 획이 있으면 그 획만 담는다", async () => {
    const { status } = await openTemplates(PAGE, ["photo", "eyes"]);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toBe("벡터 선화 SVG를 클립보드에 복사했어요 (1개 획)"), { timeout: 10_000 });
    expect(copied[0]).toContain("#123abc");
    expect(copied[0]).not.toContain("#c0ffee");
  }, 60_000);

  it("획이 아주 많은 레이어를 통째로 골라도 목록이 골라 둘 수 있는 만큼만 담지 않는다", () => {
    const layer = Array.from({ length: LAYER_SELECTION_LIMIT + 120 }, (_, index) => stroke(`ink-${index}`, "#111111", [index, 0, index, 9], { groupId: "ink" }));
    const page = { elements: [...layer, HAIR], groups: [{ id: "ink", name: "Ink" }] };
    const cut = layer.slice(0, LAYER_SELECTION_LIMIT).map(({ id }) => id);
    expect(lineArtToCopy({ ...page, selectedIds: cut }).strokes).toBe(layer.length);
    // 손으로 하나 뺀 것과, 캔버스에서 더 많이 두른 것은 고른 그대로다.
    expect(lineArtToCopy({ ...page, selectedIds: cut.slice(1) }).strokes).toBe(cut.length - 1);
    expect(lineArtToCopy({ ...page, selectedIds: layer.slice(0, LAYER_SELECTION_LIMIT + 3).map(({ id }) => id) }).strokes).toBe(LAYER_SELECTION_LIMIT + 3);
  });

  it("«나만 숨기기»나 레이어 하나만 보기로 화면에 없는 획은 담지 않고, 모두 없으면 누를 수 없다", async () => {
    const page = { elements: PAGE, groups: GROUPS, selectedIds: [], localHiddenIds: new Set(["hair"]) };
    expect(lineArtToCopy(page)).toMatchObject({ strokes: 1, parts: [EYES] });
    expect(lineArtToCopy({ ...page, selectedIds: ["hair"] }).parts).toEqual([EYES]);
    expect(lineArtToCopy({ ...page, localHiddenIds: new Set(["hair", "eyes"]) }).strokes).toBe(0);
    expect(readFileSync("apps/web/src/domains/creator/StudioInspectorAsideShell.tsx", "utf8")).toContain("localHiddenIds: localHiddenElementIds");
  });

  describe("보이는 밑그림이 있을 때", () => {
    const ROUGH = stroke("rough", "#0badf0", [20, 20, 80, 80], { layerRole: "rough" });
    const ask = vi.fn<() => boolean | "dismissed">();
    const copyPage = async (elements: readonly El[], selectedIds: readonly string[] = []) => {
      const { status } = await openTemplates(elements, selectedIds);
      fireEvent.click(copyButton());
      await waitFor(() => expect(status()).not.toMatch(/^$|만들고 있어요/u), { timeout: 10_000 });
      return status();
    };
    beforeEach(() => { ask.mockReset(); setStudioDestructiveConfirmPresenter(ask); });
    afterEach(() => { setStudioDraftExportChoice("ask"); resetStudioDestructiveActionLedger(); });

    it("다른 내보내기처럼 한 번 묻고, 빼기로 하면 밑그림 없이 담고 그 답을 계속 쓴다", async () => {
      ask.mockReturnValue(true);
      expect(await copyPage([ROUGH, HAIR])).toBe("벡터 선화 SVG를 클립보드에 복사했어요 (1개 획) · 밑그림 1개는 뺐어요");
      cleanup();
      await copyPage([ROUGH, HAIR]);
      expect(ask).toHaveBeenCalledOnce();
      expect(copied).toHaveLength(2);
      for (const svg of copied) expect(svg).not.toContain("#0badf0");
    }, 60_000);

    it("함께 내보내기로 정했거나 작가가 직접 고른 밑그림은 담는다", async () => {
      setStudioDraftExportChoice("include");
      expect(await copyPage([ROUGH, HAIR])).toContain("(2개 획)");
      setStudioDraftExportChoice("exclude");
      cleanup();
      await copyPage([ROUGH, HAIR], ["rough"]);
      expect(copied[1]).toContain("#0badf0");
      expect(ask).not.toHaveBeenCalled();
    }, 60_000);

    it("고르지 않고 닫거나 밑그림뿐이면 복사하지 않고 그렇게 말한다", async () => {
      ask.mockReturnValue("dismissed");
      expect(await copyPage([ROUGH, HAIR])).toBe("복사하지 않았어요.");
      setStudioDraftExportChoice("exclude");
      cleanup();
      expect(await copyPage([ROUGH])).toBe("밑그림을 빼면 담을 획이 없어서 복사하지 않았어요.");
      expect(copied).toEqual([]);
    }, 60_000);
  });

  it("컷 밖으로 나간 획은 화면처럼 컷에서 잘린다", async () => {
    const panel = { id: "panel", type: "frame", x: 100, y: 20, width: 200, height: 200, stroke: "#000000", strokeWidth: 3 } as unknown as El;
    const { status } = await openTemplates([panel, HAIR]);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toContain("(1개 획)"), { timeout: 10_000 });
    expect(copied[0]).toMatch(/<clipPath|clip-path/u);
  }, 60_000);

  it("지우개로 지운 자리도 화면처럼 비우고, 획의 수에는 넣지 않는다", async () => {
    const erased = stroke("erased", "#000000", [100, 100, 200, 200], { mode: "eraser", kind: "freehand" });
    const { status } = await openTemplates([HAIR, erased, EYES], ["hair"]);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toBe("벡터 선화 SVG를 클립보드에 복사했어요 (1개 획)"), { timeout: 10_000 });
    expect(copied[0]).toMatch(/<mask /u);
    expect(copied[0]).not.toContain("#123abc");
  }, 60_000);

  it("아래 레이어로 자른 획은 자르지 않은 채 담긴다고 경고한다", async () => {
    const { container, status } = await openTemplates([HAIR, stroke("shade", "#445566", [130, 60, 200, 90], { clipBelow: true })]);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toBe(
      "벡터 선화 SVG를 클립보드에 복사했어요 (2개 획) · 아래 레이어로 자르기(클리핑 마스크)는 SVG에서 지원되지 않아 자르지 않고 표시돼요.",
    ), { timeout: 10_000 });
    expect(container.querySelector("details p[role='status']")?.className).toContain("warning");
  }, 60_000);

  it("옮기지 못한 획은 복사한 수에 넣지 않고, 하나도 옮기지 못하면 빈 SVG를 복사하지 않는다", async () => {
    const answer = (dropped: readonly string[]) => { exported.result = { svg: "<svg/>", skipped: dropped.map((id) => ({ id, type: "draw", mode: "skipped", label: "" })), fontFamilies: [], caveats: [], elementCount: 1 }; };
    answer(["eyes"]);
    const { status } = await openTemplates(PAGE);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toBe("벡터 선화 SVG를 클립보드에 복사했어요 (1개 획) · 옮기지 못한 획 1개"), { timeout: 10_000 });
    answer(["eyes", "hair"]);
    copied = [];
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toMatch(/^이 획들은 SVG로 옮길 수 없어서/u), { timeout: 10_000 });
    expect(copied).toEqual([]);
  }, 60_000);

  it("담을 획이 없으면 누를 수 없고 까닭을 알려 준다", async () => {
    await openTemplates([PHOTO, DRAFT]);
    expect(copyButton().disabled).toBe(true);
    expect(copyButton().title).toBe("이 페이지에 보이는 획이 없어요.");
  }, 60_000);

  it("복사하지 못하면 복사했다고 말하지 않는다", async () => {
    allowClipboard(async () => { throw new DOMException("denied", "NotAllowedError"); });
    const { status } = await openTemplates(PAGE);
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toMatch(/^클립보드에 복사하지 못했어요/u), { timeout: 10_000 });
    broken.message = "SVG 내보내기 Worker를 사용할 수 없어요.";
    fireEvent.click(copyButton());
    await waitFor(() => expect(status()).toMatch(/^선화를 SVG로 만들지 못했어요/u), { timeout: 10_000 });
    expect(copied).toEqual([]);
  }, 60_000);

  it("사파리처럼 누른 순간에 쓰기를 시작해야 하는 브라우저에는 약속을 먼저 건넨다", async () => {
    const parts: Promise<Blob>[] = [];
    vi.stubGlobal("ClipboardItem", class { constructor(items: Record<string, Promise<Blob>>) { parts.push(items["text/plain"]!); } });
    const write = vi.fn(async () => { await parts[0]; });
    vi.stubGlobal("navigator", { ...window.navigator, clipboard: { write, writeText: vi.fn() } });
    const { status } = await openTemplates(PAGE);
    fireEvent.click(copyButton());
    expect(write).toHaveBeenCalledOnce();
    await waitFor(() => expect(status()).toContain("복사했어요"), { timeout: 10_000 });
    expect((await parts[0]!).size).toBeGreaterThan(200);
  }, 60_000);

  it("영어 화면에서도 단추와 결과가 영어다", async () => {
    showStudioIn("en");
    const { container, status } = await openTemplates(PAGE);
    fireEvent.click(screen.getByRole("button", { name: "Copy vector line art as SVG" }));
    await waitFor(() => expect(status()).toBe("Copied the vector line art as SVG (strokes: 2)"), { timeout: 10_000 });
    expect(hangulOnScreen(container)).toEqual([]);
  }, 60_000);
});
