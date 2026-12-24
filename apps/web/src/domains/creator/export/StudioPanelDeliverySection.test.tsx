// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_WATERMARK } from "../publishing/watermark";
import { setStudioDestructiveConfirmPresenter } from "../workspace/destructive-action-preview";
import { setStudioDraftExportChoice } from "./studio-draft-export";
import { exportMenuText } from "./studio-export-menu-i18n";
import { StudioPanelDeliverySection } from "./StudioPanelDeliverySection";
import { useStudioExportedPages } from "./use-studio-draft-export";

import type { PanelPage } from "./studio-panel-delivery";
import type { StudioExportMenuPackageContext } from "./StudioExportMenuPanel";

const files = vi.hoisted(() => ({ saved: [] as { name: string; blob: Blob }[] }));
vi.mock("./studio-export", async (original) => ({
  ...(await original<typeof import("./studio-export")>()),
  downloadBlob: (blob: Blob, name: string) => { files.saved.push({ name, blob }); },
}));
vi.mock("./studio-panel-delivery", async (original) => ({
  ...(await original<typeof import("./studio-panel-delivery")>()),
  renderPanelDelivery: async () => ({ blob: new Blob(["png"]), extension: "png" }),
}));

const PAGES = [{
  id: "first", groups: [],
  elements: [
    { id: "cut", type: "frame", x: 0, y: 0, width: 300, height: 200 },
    { id: "said", type: "bubble", variant: "speech", text: "다녀올게", x: 20, y: 20, width: 80, height: 40, fill: "#ffffff" },
    { id: "note", type: "text", text: "여기서 문이 닫힌다", x: 40, y: 90, width: 120, fill: "#111111", layerRole: "storyboard" },
  ],
}] as unknown as readonly PanelPage[];

const ignoreBusy = () => {};

/** 내보내기 창처럼, 고른 대로 밑그림을 뺀 페이지와 원고의 페이지를 함께 넘긴다. */
function Window({ capturePages }: { readonly capturePages: StudioExportMenuPackageContext["capturePages"] }) {
  const pages = useStudioExportedPages(PAGES);
  const context: StudioExportMenuPackageContext = { pageIndices: [0], canExport: true, busy: false, rangeLabel: "1페이지", capturePages };
  return <StudioPanelDeliverySection context={context} pages={pages} documentPages={PAGES} title="원고" width={720} watermark={DEFAULT_WATERMARK} transparent={false} onBusyChange={ignoreBusy} />;
}

const button = (key: Parameters<typeof exportMenuText>[0]) => screen.getByRole<HTMLButtonElement>("button", { name: exportMenuText(key) });

async function openSection(capturePages: StudioExportMenuPackageContext["capturePages"] = async () => ({ pages: [], indices: [], rangeLabel: "" })) {
  render(<Window capturePages={capturePages} />);
  const details = screen.getByText(exportMenuText("panelTitle")).closest("details");
  if (details) { details.open = true; fireEvent(details, new Event("toggle")); } else fireEvent.click(screen.getByText(exportMenuText("panelTitle")));
  await waitFor(() => expect(button("panelSheet").disabled).toBe(false));
}

beforeEach(() => { files.saved.length = 0; });
afterEach(() => {
  cleanup();
  setStudioDestructiveConfirmPresenter(null);
  act(() => setStudioDraftExportChoice("ask"));
});

describe("컷별로 내보내기", () => {
  it("캡처하다가 밑그림을 빼기로 골라도 하던 일을 멈추지 않고 저장한다", async () => {
    await openSection(async () => {
      act(() => setStudioDraftExportChoice("exclude"));
      return { pages: [document.createElement("canvas")], indices: [0], rangeLabel: "1페이지" };
    });
    fireEvent.click(button("panelSheet"));
    await waitFor(() => expect(files.saved.map(({ name }) => name)).toEqual(["원고-four-up.png"]));
  });

  it("글콘티를 저장할 때 글이 든 밑그림이 보이면 묻고, 빼면 그 글을 적지 않는다", async () => {
    const answers = [true, "dismissed" as const];
    setStudioDestructiveConfirmPresenter(() => answers.shift()!);
    await openSection();
    fireEvent.click(button("panelText"));
    await waitFor(() => expect(files.saved).toHaveLength(1));
    const script = await files.saved[0]!.blob.text();
    expect(script).toContain("다녀올게");
    expect(script).not.toContain("문이 닫힌다");
    act(() => setStudioDraftExportChoice("ask"));
    fireEvent.click(button("panelText"));
    await screen.findByText(exportMenuText("panelCancelled"));
    expect(files.saved).toHaveLength(1);
  });
});
