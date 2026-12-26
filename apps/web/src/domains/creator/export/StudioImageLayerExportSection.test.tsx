// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAutoColorPairFixture } from "../fill/studio-auto-color-layer-pair-test-fixture";
import { StudioImageLayerExportSection } from "./StudioImageLayerExportSection";
import { setStudioDraftExportChoice } from "./studio-draft-export";
import { downloadBlob } from "./studio-export";
import type { StudioImageLayerExportOptions, StudioImageLayerExportResult } from "./studio-image-layer-export-contract";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("./studio-export", () => ({ downloadBlob: vi.fn() }));
afterEach(() => { cleanup(); setStudioDraftExportChoice("ask"); vi.clearAllMocks(); });

const elements = [
  { id: "hidden", type: "image" as const, src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 5, height: 6, rotation: 0, hidden: true },
  { id: "selected", type: "image" as const, src: "data:image/png;base64,BBBB", x: 0, y: 0, width: 5, height: 6, rotation: 0 },
];
const result: StudioImageLayerExportResult = { blob: new Blob(["png"], { type: "image/png" }), fileName: "native.png", exportedCount: 1, totalCount: 1, issues: [] };
function props() {
  return {
    context: { pageIndices: [0], canExport: true, busy: false, rangeLabel: "1페이지", capturePages: vi.fn(async () => ({ pages: [], indices: [0], rangeLabel: "1페이지" })) },
    pageId: "page", elements, selectedId: "selected", masterEditMode: false,
    exportImages: vi.fn(async (_options: StudioImageLayerExportOptions) => result),
    onBusyChange: vi.fn(),
  };
}

describe("실제 출력 메뉴의 이미지 레이어 실행", () => {
  it("편집용 사본의 권한은 직접 확인한 이미지 묶음에만 적용한다", async () => {
    const p = props();
    const context = { ...p.context, canExport: false, canConfirmEditingCopy: true };
    const view = render(<StudioImageLayerExportSection {...p} context={context} />);
    const action = () => screen.getByRole("button", { name: "선택 이미지 원본 크기 PNG", hidden: true });
    expect(action().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText(/편집용으로 저장할 권한/u));
    expect(action().hasAttribute("disabled")).toBe(false);
    fireEvent.click(action());
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(context.canExport).toBe(false);
    view.rerender(<StudioImageLayerExportSection {...p} context={context} elements={[...elements]} />);
    expect(action().hasAttribute("disabled")).toBe(true);
    view.rerender(<StudioImageLayerExportSection {...p} context={{ ...context, canConfirmEditingCopy: false }} />);
    expect(screen.queryByLabelText(/편집용으로 저장할 권한/u)).toBeNull();
    expect(action().hasAttribute("disabled")).toBe(true);
  });

  it("선택 원본 PNG 버튼은 선택 ID와 취소 신호를 정본 호스트에 전달한다", async () => {
    const p = props(); render(<StudioImageLayerExportSection {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 원본 크기 PNG", hidden: true }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledExactlyOnceWith(result.blob, result.fileName));
    expect(p.exportImages).toHaveBeenCalledWith(expect.objectContaining({ kind: "native", selectedId: "selected", signal: expect.any(AbortSignal) }));
    expect(p.onBusyChange).toHaveBeenCalledWith(true); expect(p.onBusyChange).toHaveBeenLastCalledWith(false);
  });
  it("부분 ZIP 저장 수와 제외된 실제 레이어 사유를 표시한다", async () => {
    const p = props();
    p.exportImages.mockResolvedValue({ ...result, fileName: "partial.zip", totalCount: 2, issues: [{ layerId: "hidden", name: "숨김 원본", reason: "자산을 읽지 못함" }] });
    render(<StudioImageLayerExportSection {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "모든 이미지 레이어 PNG ZIP", hidden: true }));
    await screen.findByText("2개 중 1개를 저장했어요. 제외된 레이어와 사유를 확인해 주세요.");
    expect(screen.getByText("숨김 원본")).toBeTruthy();
    expect(p.exportImages).toHaveBeenCalledWith(expect.objectContaining({ kind: "layers" }));
  });
  it("밑그림을 빼기로 골랐으면 저장할 이미지 수에서도 뺀다", () => {
    const p = { ...props(), elements: [...elements, { ...elements[1]!, id: "sketch", layerRole: "rough" as const }] };
    render(<StudioImageLayerExportSection {...p} />);
    expect(screen.getByText(/^이미지 3개를/u)).toBeTruthy();
    act(() => setStudioDraftExportChoice("exclude"));
    expect(screen.getByText(/^이미지 2개를/u)).toBeTruthy();
  });
  it("취소 뒤 늦게 도착한 파일은 다운로드하지 않는다", async () => {
    const p = props(); let resolve: ((value: StudioImageLayerExportResult) => void) | undefined;
    p.exportImages.mockImplementation(() => new Promise(done => { resolve = done; }));
    render(<StudioImageLayerExportSection {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "모든 이미지 레이어 PNG ZIP", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "이미지 내보내기 취소", hidden: true }));
    expect(p.exportImages.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    await act(async () => { resolve?.(result); });
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(p.onBusyChange).toHaveBeenLastCalledWith(false);
  });
  it("조명 결과 묶음 버튼은 같은 정본 호스트에 명시적인 lighting 의도를 전달한다", async () => {
    const p = props();
    const source = { ...elements[0]!, normalLightingAttachment: { ownerId: "selected", role: "source" as const } };
    const owner = { ...elements[1]!, normalLighting: {
      kind: "studio-normal-lighting" as const, version: 1 as const,
      settings: { lights: [], ambient: 0.35, ambientColor: "#ffffff", convention: "opengl" as const },
      sourceLayerId: "hidden", normalLayerId: null, outputLayerIds: [], output: "bake" as const,
    } };
    render(<StudioImageLayerExportSection {...p} elements={[source, owner]} />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 조명 결과 묶음", hidden: true }));
    await waitFor(() => expect(p.exportImages).toHaveBeenCalledWith(expect.objectContaining({ kind: "lighting", selectedId: "selected" })));
  });
  it("채색 출력 선택은 취소 신호와 함께 같은 정본 호스트에 묶음 의도를 전달한다", async () => {
    const p = props(); const family = createAutoColorPairFixture();
    render(<StudioImageLayerExportSection {...p} elements={family} selectedId={family[1]!.id} />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 채색 결과 묶음", hidden: true }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledExactlyOnceWith(result.blob, result.fileName));
    expect(p.exportImages).toHaveBeenCalledWith(expect.objectContaining({ kind: "autocolor", selectedId: family[1]!.id, signal: expect.any(AbortSignal) }));
  });
  it("관계 없는 원본이나 이전 이미지로는 채색 묶음을 추정하지 않는다", () => {
    const p = props(); const family = createAutoColorPairFixture();
    const view = render(<StudioImageLayerExportSection {...p} elements={family} selectedId={family[0]!.id} />);
    const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "선택한 채색 결과 묶음", hidden: true });
    expect(button().disabled).toBe(true);
    view.rerender(<StudioImageLayerExportSection {...p} />);
    expect(button().disabled).toBe(true);
    view.rerender(<StudioImageLayerExportSection {...p} elements={family} selectedId={family[2]!.id} />);
    expect(button().disabled).toBe(false);
  });
  it("다른 출력이 실행 중이거나 이미지 선택이 없으면 해당 버튼이 잠긴다", () => {
    const p = props(); const view = render(<StudioImageLayerExportSection {...p} selectedId={null} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "선택 이미지 원본 크기 PNG", hidden: true }).disabled).toBe(true);
    view.rerender(<StudioImageLayerExportSection {...p} context={{ ...p.context, busy: true }} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "모든 이미지 레이어 PNG ZIP", hidden: true }).disabled).toBe(true);
  });
});
