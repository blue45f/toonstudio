// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  studioProceduralSvgRenderUri,
  studioProceduralSvgSourceUri,
  type StudioProceduralSvgSource,
} from "@toonstudio/contracts/studio-procedural-svg";

import { useI18n } from "@/shared/lib/i18n-core";
import { BUILTIN_STUDIO_WORKFLOW_PACKS } from "../assistant/studio-workflow-pack";
import { resolveWorkflowPackRuntimeBindings } from "../assistant/studio-workflow-pack-runtime-bridge";
import { setLatestWorkflowPackRuntimeBindings } from "../assistant/use-workflow-pack-runtime-consumer";
import { STUDIO_RASTER_ASSETS } from "../render/studio-raster-assets";
import type { ImageEl } from "../studio-element-model";
import type { ExportFormat } from "./studio-export";
import { resetStudioExportGeometryDraft } from "./studio-export-geometry-draft";
import { resetStudioPdfPrintSpecDraft } from "./studio-export-print-spec";
import { StudioExportMenuPanel, type StudioExportMenuPanelProps } from "./StudioExportMenuPanel";

function StatefulExportPanel(overrides: Partial<StudioExportMenuPanelProps> = {}) {
  const [exportFormat, setExportFormat] = useState<ExportFormat>(overrides.exportFormat ?? "png");
  const [exportScale, setExportScaleState] = useState<number>(overrides.exportScale ?? 1);
  const [exportPresetId, setExportPresetId] = useState<string | null>(overrides.exportPresetId ?? null);
  const [exportTransparent, setExportTransparent] = useState<boolean>(overrides.exportTransparent ?? false);
  const [watermark, setWatermark] = useState(
    overrides.watermark ?? { enabled: false, text: "", opacity: 0.2, position: "br" as const, size: 0.028 },
  );

  return (
    <StudioExportMenuPanel
      canvasWidth={800}
      canvasHeight={2600}
      isExporting={false}
      exportTitle="1화 테스트"
      pageCount={2}
      pageLabels={["1", "2"]}
      setExportScale={(next) => {
        if (next !== null) setExportScaleState(next);
        overrides.setExportScale?.(next);
      }}
      setExportFormat={(next) => {
        setExportFormat(next);
        overrides.setExportFormat?.(next);
      }}
      setExportTransparent={(next) => {
        setExportTransparent(next);
        overrides.setExportTransparent?.(next);
      }}
      setWatermark={(next) => {
        setWatermark(next);
        overrides.setWatermark?.(next);
      }}
      onCopyToClipboard={vi.fn()}
      onDownloadCurrentPage={vi.fn()}
      capturePagesForPreset={vi.fn(async () => [])}
      exportCurrentPageToPsd={vi.fn(async () => ({
        blob: new Blob([new Uint8Array([56, 66, 80, 83])]),
        skipped: [],
        layerCount: 1,
        rubyReceipts: [],
      }))}
      {...overrides}
      setExportPresetId={(next) => {
        setExportPresetId(next);
        overrides.setExportPresetId?.(next);
      }}
      exportFormat={exportFormat}
      exportScale={exportScale}
      exportPresetId={exportPresetId}
      exportTransparent={exportTransparent}
      watermark={watermark}
    />
  );
}

beforeEach(() => {
  resetStudioExportGeometryDraft();
  resetStudioPdfPrintSpecDraft();
  setLatestWorkflowPackRuntimeBindings(null);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  act(() => setLatestWorkflowPackRuntimeBindings(null));
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

describe("투고처 원탭 출고 카드와 fail-closed Rights BOM 차단", () => {
  it("첫 화면에 투고처 3종 카드를 우선 배치하고 직접 고르기는 단일 깊이 접힘으로 닫아 둔다", () => {
    render(<StatefulExportPanel />);
    const webtoon = screen.getByTestId("studio-export-destination-webtoon");
    const sns = screen.getByTestId("studio-export-destination-sns");
    const print = screen.getByTestId("studio-export-destination-print");

    expect(webtoon.textContent).toContain("웹툰 연재 투고");
    expect(sns.textContent).toContain("SNS 카드");
    expect(print.textContent).toContain("단행본 인쇄");

    for (const card of [webtoon, sns, print]) {
      expect(card.className).toContain("min-h-11");
      expect(card.className).toContain("[word-break:keep-all]");
      expect(card.getAttribute("aria-pressed")).toBe("false");
    }

    const manual = screen.getByTestId("studio-export-manual-controls") as HTMLDetailsElement;
    expect(manual.open).toBe(false);
    expect(manual.querySelector("details")).toBeNull();
    expect(manual.querySelector("summary")?.textContent).toContain("직접 고르기");
    expect(manual.querySelector("summary")?.className).toContain("min-h-11");
  });

  it("웹툰 연재 투고를 원탭하면 세로 분할 프리셋을 즉시 적용하고 분할 준비 상태를 보여 준다", () => {
    const onSlice = vi.fn(async () => ({ files: 3, oversized: 0, targetWidth: 800, format: "jpg" as const }));
    render(<StatefulExportPanel exportPresetSlicesFromDocument={onSlice} />);

    fireEvent.click(screen.getByTestId("studio-export-destination-webtoon"));

    expect(screen.getByTestId("studio-export-destination-webtoon").getAttribute("aria-pressed")).toBe("true");
    const readiness = screen.getByTestId("studio-export-destination-readiness");
    expect(readiness.textContent).toContain("세로 1280px 분할");
    expect(readiness.textContent).toContain("3장");
    expect(readiness.textContent).toContain("상업 권리 확인됨");
    expect(screen.getByRole("button", { name: "JPG로 내려받기" })).toBeTruthy();

    const sliceButton = screen.getByTestId("studio-export-webtoon-slice-action");
    expect(sliceButton.className).toContain("min-h-11");
    fireEvent.click(sliceButton);
    expect(onSlice).toHaveBeenCalledOnce();
  });

  it("SNS 카드와 단행본 인쇄 원탭 시 규격·300 DPI·준비 안내를 즉시 반영한다", () => {
    render(<StatefulExportPanel canvasWidth={800} canvasHeight={1200} />);

    fireEvent.click(screen.getByTestId("studio-export-destination-sns"));
    expect(screen.getByTestId("studio-export-destination-sns").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("studio-export-destination-readiness").textContent).toContain("1080×1620 sRGB PNG");

    fireEvent.click(screen.getByTestId("studio-export-destination-print"));
    expect(screen.getByTestId("studio-export-destination-print").getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByTestId("export-geometry-dpi") as HTMLInputElement).value).toBe("300");
    expect(screen.getByTestId("studio-export-destination-readiness").textContent).toContain("300 DPI");
    expect(screen.getByTestId("studio-export-destination-readiness").textContent).toContain("도련 3mm");
  });

  it("직접 고르기에서 PNG·JPG·WebP·PSD와 배율·DPI·품질을 제공하고 WebP 선택 시 활성 투고처를 깨끗이 해제한다", () => {
    render(<StatefulExportPanel />);
    fireEvent.click(screen.getByTestId("studio-export-destination-webtoon"));
    expect(screen.getByTestId("studio-export-destination-webtoon").getAttribute("aria-pressed")).toBe("true");

    const manual = screen.getByTestId("studio-export-manual-controls") as HTMLDetailsElement;
    fireEvent.click(manual.querySelector("summary")!);
    expect(manual.open).toBe(true);
    expect(within(manual).getByRole("button", { name: "PNG" })).toBeTruthy();
    expect(within(manual).getByRole("button", { name: "JPG" })).toBeTruthy();
    expect(within(manual).getByRole("button", { name: "WebP" })).toBeTruthy();
    expect(within(manual).getByTestId("studio-export-manual-psd")).toBeTruthy();
    expect(within(manual).getByRole("group", { name: "해상도 DPI" })).toBeTruthy();
    expect(manual.textContent).toContain("품질 92%");

    fireEvent.click(within(manual).getByRole("button", { name: "WebP" }));
    expect(screen.getByTestId("studio-export-destination-webtoon").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("studio-export-destination-sns").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("studio-export-destination-print").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "WebP로 내려받기" })).toBeTruthy();
  });

  it("비상업 Workflow Pack Rights BOM이 감지되면 fail-closed로 출고를 차단하고 1줄 사유와 해결 이동 버튼을 제공한다", () => {
    const basePack = BUILTIN_STUDIO_WORKFLOW_PACKS[0]!;
    const blockedPack = {
      ...basePack,
      rightsBom: [
        ...basePack.rightsBom,
        { assetLabel: "비상업 무료 배경", license: "CC-BY-NC" as const },
      ],
    };
    setLatestWorkflowPackRuntimeBindings(resolveWorkflowPackRuntimeBindings(blockedPack));
    const onDownload = vi.fn();
    const onOpenRightsFix = vi.fn();

    render(
      <StatefulExportPanel
        onDownloadCurrentPage={onDownload}
        onOpenRightsFix={onOpenRightsFix}
      />,
    );

    const blockAlert = screen.getByTestId("studio-export-rights-block");
    expect(blockAlert.getAttribute("role")).toBe("alert");
    expect(blockAlert.textContent).toContain("상업 출고 불가");
    expect(blockAlert.textContent).toContain("CC-BY-NC");

    const fixButton = screen.getByTestId("studio-export-rights-fix-action");
    expect(fixButton.className).toContain("min-h-11");
    fireEvent.click(fixButton);
    expect(onOpenRightsFix).toHaveBeenCalledOnce();

    const downloadButton = screen.getByRole("button", { name: "권리 확인 전 저장 불가" });
    expect(downloadButton.hasAttribute("disabled")).toBe(true);
    fireEvent.click(downloadButton);
    expect(onDownload).not.toHaveBeenCalled();

    // 직접 고르기에서 WebP로 바꿔도 fail-closed 상업 권리 차단을 우회할 수 없다.
    const manual = screen.getByTestId("studio-export-manual-controls") as HTMLDetailsElement;
    fireEvent.click(manual.querySelector("summary")!);
    fireEvent.click(within(manual).getByRole("button", { name: "WebP" }));
    expect(screen.getByRole("button", { name: "권리 확인 전 저장 불가" }).hasAttribute("disabled")).toBe(true);
  });

  it.each(["/models/unverified.webp", "//example.test/scene.png", "", "data:text/plain,fixture"])(
    "로컬 작업 이미지가 아닌 경로 %s에는 출고 예외를 적용하지 않는다",
    (src) => {
      const element = { id: "actor", type: "image" as const, src, x: 0, y: 0, width: 400, height: 400, rotation: 0 };
      render(<StatefulExportPanel dialoguePages={[{ id: "cut", elements: [element] }]} />);
      expect(screen.getByTestId("studio-export-rights-block")).toBeTruthy();
      expect(screen.getByRole("button", { name: "권리 확인 전 저장 불가" }).hasAttribute("disabled")).toBe(true);
    },
  );

  it("페이지와 레이어 키를 합치면 같은 문자열이 되어도 다른 컷의 외부 소재가 가려지지 않는다", () => {
    const image = {
      id: "student:hair", type: "image" as const, src: "https://example.test/hair.webp",
      x: 0, y: 0, width: 400, height: 400, rotation: 0,
    };
    const local = { ...image, id: "hair", src: "data:image/png;base64,AAAA" };
    render(<StatefulExportPanel dialoguePages={[
      { id: "cut", elements: [image] },
      { id: "cut:student", elements: [local] },
    ]} />);
    expect(screen.getByTestId("studio-export-rights-block")).toBeTruthy();
  });

  it("출처 미확인 외부 이미지가 원고에 있으면 fail-closed 차단과 권리 점검 이동 링크를 표시한다", () => {
    const onNavigateToPublish = vi.fn();
    render(
      <StatefulExportPanel
        sourceWorkId="work-77"
        onNavigateToPublish={onNavigateToPublish}
        dialoguePages={[
          {
            id: "p1",
            elements: [
              {
                id: "ext-1",
                type: "image",
                src: "https://example.test/unverified.png",
                x: 0,
                y: 0,
                width: 400,
                height: 400,
                rotation: 0,
              } as never,
            ],
          },
        ]}
      />,
    );

    const blockAlert = screen.getByTestId("studio-export-rights-block");
    expect(blockAlert.textContent).toContain("권리 미확인 외부 소재");
    const fixLink = screen.getByTestId("studio-export-rights-fix-action");
    expect(fixLink.tagName).toBe("A");
    expect(fixLink.getAttribute("href")).toBe("/studio/work/work-77/publish");
    fireEvent.click(fixLink);
    expect(onNavigateToPublish).toHaveBeenCalledWith("/studio/work/work-77/publish");
    expect(screen.getByRole("button", { name: "권리 확인 전 저장 불가" }).hasAttribute("disabled")).toBe(true);
  });

  it("로컬 이미지는 저장할 수 있고 권리가 확인되지 않은 AI 레이어만 상업 출고를 막는다", () => {
    const localImage: ImageEl = {
      id: "local-upload-1",
      type: "image",
      src: "data:image/png;base64,AAAA",
      x: 0,
      y: 0,
      width: 400,
      height: 400,
      rotation: 0,
    };
    const aiImage: ImageEl = {
      ...localImage,
      id: "studio-ai-1",
      src: "data:image/png;base64,BBBB",
      aiProvenance: {
        action: "generated",
        provider: "cloudflare",
        model: "test-lineart",
        transport: "server",
        promptVersion: 1,
      },
    };

    const { rerender } = render(
      <StatefulExportPanel dialoguePages={[{ id: "p1", elements: [localImage] }]} />,
    );
    expect(screen.queryByTestId("studio-export-rights-block")).toBeNull();
    expect(screen.getByRole("button", { name: "PNG로 내려받기" }).hasAttribute("disabled")).toBe(false);

    rerender(<StatefulExportPanel dialoguePages={[{ id: "p1", elements: [localImage, aiImage] }]} />);
    const blocked = screen.getByRole("list", { name: "출고 차단 소재 목록" });
    expect(within(blocked).getAllByRole("listitem")).toHaveLength(1);
    expect(blocked.textContent).toContain(aiImage.id);
    expect(screen.getByRole("button", { name: "권리 확인 전 저장 불가" }).hasAttribute("disabled")).toBe(true);
  });

  it("상업 승인된 내장 소재와 명시적 미확인 자산 배열을 정확히 판정한다", () => {
    const cleared = render(
      <StatefulExportPanel
        dialoguePages={[
          {
            id: "p1",
            elements: [
              {
                id: "builtin-1",
                type: "image",
                src: "data:image/png;base64,AAAA",
                builtinRasterAssetId: STUDIO_RASTER_ASSETS[0]!.id,
                x: 0,
                y: 0,
                width: 400,
                height: 400,
                rotation: 0,
              } as never,
            ],
          },
        ]}
      />,
    );
    expect(screen.queryByTestId("studio-export-rights-block")).toBeNull();
    expect(screen.getByRole("button", { name: "PNG로 내려받기" }).hasAttribute("disabled")).toBe(false);
    cleared.unmount();

    render(
      <StatefulExportPanel
        rightsAssets={[{ assetId: "ext-9", name: "미검증 텍스처", licenseCode: "UNKNOWN" }]}
      />,
    );
    expect(screen.getByTestId("studio-export-rights-block")).toBeTruthy();
    expect(screen.getByRole("button", { name: "권리 확인 전 저장 불가" }).hasAttribute("disabled")).toBe(true);
  });

  it("영문 로케일에서는 3종 투고처 카드·직접 고르기·차단 사유에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <StatefulExportPanel
        rightsAssets={[{ assetId: "nc-1", name: "Free texture", licenseCode: "CC-BY-NC" }]}
      />,
    );

    const destinations = screen.getByTestId("studio-export-destinations");
    const manual = screen.getByTestId("studio-export-manual-controls");
    expect(destinations.textContent).toContain("Webtoon serialization");
    expect(destinations.textContent).toContain("SNS card");
    expect(destinations.textContent).toContain("Print edition");
    expect(destinations.textContent).toContain("Commercial export blocked");
    expect(destinations.textContent).toContain("Fix in Rights BOM & preflight");
    expect(manual.querySelector("summary")?.textContent).toContain("Choose manually");
    expect(destinations.textContent).not.toMatch(/[가-힣]/u);
    expect(manual.textContent).not.toMatch(/[가-힣]/u);
  });

  it("투고처 3종 카드에 16:9 WebP 썸네일을 연결하고 이미지 오류 시 아이콘 폴백으로 전환한다", () => {
    render(<StatefulExportPanel />);
    const expected: readonly [string, string][] = [
      ["webtoon", "/brand/atelier-editorial/export-webtoon-platform.webp"],
      ["sns", "/brand/atelier-editorial/export-social.webp"],
      ["print", "/brand/atelier-editorial/export-print.webp"],
    ];

    for (const [id, src] of expected) {
      const card = screen.getByTestId(`studio-export-destination-${id}`);
      const img = card.querySelector("img");
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toBe(src);
      expect(img?.getAttribute("width")).toBe("1280");
      expect(img?.getAttribute("height")).toBe("720");
      expect(img?.className).toContain("object-cover");
      expect(card.className).not.toContain("transition-all");
      expect(card.className).not.toContain("backdrop-blur");
      expect(card.className).not.toContain("bg-surface");

      fireEvent.error(img!);
      expect(card.querySelector("img")).toBeNull();
      expect(card.querySelector("svg")).not.toBeNull();
    }
  });

  it("SNS 카드는 정사각 1080×1080 대신 비율 유지 가로 1080px 피드 안내를 표시한다", () => {
    render(<StatefulExportPanel />);
    const sns = screen.getByTestId("studio-export-destination-sns");
    expect(sns.textContent).toContain("가로 1080px 피드");
    expect(sns.textContent).not.toContain("1080×1080");
  });

  it("검증된 procedural-svg 벡터 요소는 통과시키고, 손상된 procedural-svg나 외부 URL은 차단한다 (#4182)", () => {
    const validSvg: StudioProceduralSvgSource = {
      version: 1,
      generatorVersion: 1,
      kind: "bubble",
      params: {
        shapeType: "Ellipse",
        emotionType: "General",
        width: 240,
        height: 140,
        numPoints: 16,
        sharpness: 1,
        radiusVariance: 0,
        angleVariance: 0,
        normalSpacing: 16,
        innerRatio: 0.7,
        normalLength: 20,
        lengthVariance: 0,
        taperWidth: 16,
        numCurves: 8,
        convexity: 0.5,
        exponent: 2,
        hasTail: false,
        tailThickness: 12,
        tailTipOffset: [0, 0],
      },
    };
    const cleared = render(
      <StatefulExportPanel
        dialoguePages={[
          {
            id: "p1",
            elements: [
              {
                id: "proc-render-1",
                type: "image",
                src: studioProceduralSvgRenderUri(validSvg),
                proceduralSvg: validSvg,
                x: 0,
                y: 0,
                width: 240,
                height: 140,
                rotation: 0,
              } as never,
              {
                id: "proc-ref-2",
                type: "image",
                src: studioProceduralSvgSourceUri("proc-ref-2"),
                proceduralSvg: validSvg,
                x: 10,
                y: 10,
                width: 240,
                height: 140,
                rotation: 0,
              } as never,
            ],
          },
        ]}
      />,
    );
    expect(screen.queryByTestId("studio-export-rights-block")).toBeNull();
    expect(screen.getByRole("button", { name: "PNG로 내려받기" }).hasAttribute("disabled")).toBe(false);
    cleared.unmount();

    for (const badElement of [
      { id: "bad-missing", type: "image", src: "procedural-svg://missing", x: 0, y: 0, width: 200, height: 200, rotation: 0 },
      { id: "bad-uri", type: "image", src: "procedural-svg:render/%zz", proceduralSvg: validSvg, x: 0, y: 0, width: 200, height: 200, rotation: 0 },
      { id: "bad-http", type: "image", src: "https://external.example/leak.png", proceduralSvg: validSvg, x: 0, y: 0, width: 200, height: 200, rotation: 0 },
    ]) {
      const blocked = render(
        <StatefulExportPanel dialoguePages={[{ id: "p1", elements: [badElement as never] }]} />,
      );
      expect(screen.getByTestId("studio-export-rights-block")).toBeTruthy();
      expect(screen.getByRole("button", { name: "권리 확인 전 저장 불가" }).hasAttribute("disabled")).toBe(true);
      blocked.unmount();
    }
  });

  it("웹툰 투고 활성 시 배율·DPI 변경은 투고처를 해제하고, 기본 내려받기 CTA는 분할 내보내기를 실행한다 (#4161)", async () => {
    const onDownloadSingle = vi.fn();
    const setExportPresetId = vi.fn();
    const onSlice = vi.fn(async () => ({ files: 3, oversized: 0, targetWidth: 800, format: "jpg" as const }));
    render(
      <StatefulExportPanel
        onDownloadCurrentPage={onDownloadSingle}
        setExportPresetId={setExportPresetId}
        exportPresetSlicesFromDocument={onSlice}
      />,
    );

    const webtoon = screen.getByTestId("studio-export-destination-webtoon");
    fireEvent.click(webtoon);
    expect(webtoon.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("studio-export-destination-readiness").textContent).toContain("세로 1280px 분할");

    // 웹툰 투고 활성 상태에서 주 내려받기 CTA는 단일 페이지가 아니라 세로 분할 내보내기를 실행한다.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "JPG로 내려받기" }));
    });
    expect(onSlice).toHaveBeenCalledOnce();
    expect(onDownloadSingle).not.toHaveBeenCalled();

    // 배율을 바꾸면 exportPresetId와 함께 웹툰 투고처도 한 번만 해제된다.
    setExportPresetId.mockClear();
    const manual = screen.getByTestId("studio-export-manual-controls") as HTMLDetailsElement;
    fireEvent.click(manual.querySelector("summary")!);
    fireEvent.click(within(manual).getByRole("button", { name: "2×" }));
    expect(setExportPresetId).toHaveBeenCalledExactlyOnceWith(null);
    expect(webtoon.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("studio-export-webtoon-slice-action")).toBeNull();

    // 다시 웹툰 투고 선택 후 인쇄·PDF DPI 또는 권장 배율을 바꿔도 투고처가 해제된다.
    fireEvent.click(webtoon);
    expect(webtoon.getAttribute("aria-pressed")).toBe("true");
    const more = document.querySelector<HTMLDetailsElement>('[data-studio-export-more="true"]');
    if (more && !more.open) fireEvent.click(more.querySelector(":scope > summary")!);
    const printSection = document.querySelector<HTMLDetailsElement>('[data-studio-export-section="print"]');
    if (printSection && !printSection.open) fireEvent.click(printSection.querySelector(":scope > summary")!);
    fireEvent.change(screen.getByTestId("export-geometry-dpi"), { target: { value: "150" } });
    expect(webtoon.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("studio-export-webtoon-slice-action")).toBeNull();

    fireEvent.click(webtoon);
    expect(webtoon.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("export-geometry-preset-print300-b6"));
    expect(webtoon.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(webtoon);
    expect(webtoon.getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByTestId("export-geometry-trim-w"), { target: { value: "148" } });
    fireEvent.change(screen.getByTestId("export-geometry-trim-h"), { target: { value: "210" } });
    fireEvent.click(screen.getByTestId("export-geometry-recommend-scale"));
    expect(webtoon.getAttribute("aria-pressed")).toBe("false");

    // 웹툰 투고 선택 후 직접 고르기에서 PNG(또는 JPG)를 고르면 exportPresetId까지 함께 해제되어 단일 페이지 내보내기로 돌아간다.
    fireEvent.click(webtoon);
    expect(webtoon.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(manual).getByRole("button", { name: "PNG" }));
    expect(webtoon.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("studio-export-webtoon-slice-action")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "PNG로 내려받기" }));
    });
    expect(onDownloadSingle).toHaveBeenCalledOnce();

    // 단행본 인쇄 선택 후 직접 고르기에서 배율 또는 형식을 바꾸면 인쇄 카드 선택이 해제된다.
    const printCard = screen.getByTestId("studio-export-destination-print");
    fireEvent.click(printCard);
    expect(printCard.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(manual).getByRole("button", { name: "2×" }));
    expect(printCard.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(printCard);
    expect(printCard.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(manual).getByRole("button", { name: "JPG" }));
    expect(printCard.getAttribute("aria-pressed")).toBe("false");
  });
});
