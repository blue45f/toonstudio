// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";

import { emptyPromoProject, type PromoProject } from "../promo-model";
import { PROMO_BRAND_BATCH_HONEST_NOTICE_KO } from "./promo-brand-batch-queue";
import { StudioPromoBrandBatchPanel } from "./StudioPromoBrandBatchPanel";

const hoisted = vi.hoisted(() => ({
  downloadPromoBlob: vi.fn(),
}));

vi.mock("../promo-media", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../promo-media")>();
  return {
    ...actual,
    downloadPromoBlob: (blob: Blob, filename: string) => {
      hoisted.downloadPromoBlob(blob, filename);
      return actual.downloadPromoBlob(blob, filename);
    },
  };
});

const PNG = "data:image/png;base64,aGVsbG8=";

function sampleProject(): PromoProject {
  return {
    ...emptyPromoProject(),
    title: "테스트 예고편",
    cta: "지금 보기",
    panels: [
      { id: "c1", src: PNG, description: "오프닝", caption: "첫 대사", motion: "push-in", fit: "contain", weight: 1 },
    ],
  };
}

afterEach(() => {
  cleanup();
  hoisted.downloadPromoBlob.mockClear();
  vi.restoreAllMocks();
});

describe("StudioPromoBrandBatchPanel", () => {
  it("정직한 기술 경계 고지와 2탭 전환, 일괄 큐 실행·부분 실패 재시도를 제공한다", async () => {
    let firstRun = true;
    const encodeJob = vi.fn(async ({ job, localizedProject }) => {
      if (job.brand.id === "kit-1" && firstRun) {
        firstRun = false;
        throw new Error("일시적 인코딩 실패");
      }
      return {
        backend: "storyboard-json-fallback" as const,
        codecString: null,
        mimeType: "application/json",
        encodedFrames: 3,
        totalBytes: 24,
        projectJson: JSON.stringify(localizedProject),
        srt: "",
        vtt: "WEBVTT\n",
        storyboardJson: "{}",
        brandOverlayJson: "{}",
        warnings: [],
        summaryKo: "ok",
      };
    });

    render(
      <StudioPromoBrandBatchPanel
        project={sampleProject()}
        loadBrands={async () => ({
          brands: [{
            id: "kit-1",
            name: "블루 스튜디오",
            brandColor: "#1d4ed8",
            headingFont: "Pretendard, sans-serif",
            bodyFont: "Pretendard, sans-serif",
            paletteColors: ["#1d4ed8"],
            logo: null,
            sourceKind: "brand-kit",
          }],
          warningKo: null,
        })}
        encodeJob={encodeJob}
      />,
    );

    expect(screen.getByText(PROMO_BRAND_BATCH_HONEST_NOTICE_KO)).toBeTruthy();
    expect(screen.getByTestId("export-rights-gate-empty")).toBeTruthy();

    fireEvent.click(await screen.findByLabelText(/블루 스튜디오/u));
    expect(screen.getByTestId("promo-batch-combo-count").textContent).toContain("2 / 12건");

    fireEvent.click(screen.getByTestId("promo-batch-start-btn"));
    await waitFor(() => {
      expect(screen.getByText(/실패 항목 재시도 \(1\)/u)).toBeTruthy();
    });
    expect(screen.getByTestId("promo-batch-zip-btn").hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /실패 항목 재시도 \(1\)/u }));
    await waitFor(() => {
      expect(screen.getByTestId("promo-batch-zip-btn").textContent).toContain("(2)");
    });
    expect(encodeJob).toHaveBeenCalledTimes(3);
  });

  it("외부 영상 툴 인계 ZIP 탭에서 비상업 소재를 차단하고 개인 백업 확인 체크 후에만 활성화한다", async () => {
    render(
      <StudioPromoBrandBatchPanel
        project={sampleProject()}
        loadBrands={async () => ({ brands: [], warningKo: null })}
        rightsAssets={[{
          assetId: "asset-nc",
          name: "비상업 음원",
          licenseCode: "CC-BY-NC",
          commercialAllowed: false,
          verified: true,
        }]}
      />,
    );

    fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
    const panel = screen.getByRole("tabpanel", { name: "외부 영상 툴 인계 ZIP" });
    expect(within(panel).getByText("script/screenplay.fountain")).toBeTruthy();
    expect(within(panel).getByText("timeline/markers.edl")).toBeTruthy();
    expect(within(panel).getByText("rights-manifest.json")).toBeTruthy();

    expect(screen.getByTestId("export-rights-gate-blocked")).toBeTruthy();
    const downloadBtn = screen.getByTestId("promo-handoff-zip-btn");
    expect(downloadBtn.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "개인 백업 모드" }));
    expect(screen.getByTestId("export-rights-gate-override")).toBeTruthy();
    expect(downloadBtn.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByTestId("export-rights-gate-ack-checkbox"));
    expect(downloadBtn.hasAttribute("disabled")).toBe(false);
  });

  it("외부 영상 툴 인계 ZIP 다운로드 시 프로젝트 컷 키프레임과 생성된 애니매틱 바이트를 실제 ZIP에 포함한다", async () => {
    const capturedBlobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return "blob:handoff-zip";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const fakeAnimaticBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);
    const generateAnimatic = vi.fn(async () => ({
      fileName: "preview-animatic.webm",
      bytes: fakeAnimaticBytes,
      mimeType: "video/webm",
    }));

    render(
      <StudioPromoBrandBatchPanel
        project={sampleProject()}
        loadBrands={async () => ({ brands: [], warningKo: null })}
        generateAnimatic={generateAnimatic}
      />,
    );

    fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
    const panel = screen.getByRole("tabpanel", { name: "외부 영상 툴 인계 ZIP" });
    expect(within(panel).getByText("animatic/keyframes/c1.png")).toBeTruthy();

    fireEvent.click(screen.getByTestId("promo-handoff-zip-btn"));
    await waitFor(() => {
      expect(capturedBlobs).toHaveLength(1);
    });
    expect(generateAnimatic).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const zipBytes = new Uint8Array(await capturedBlobs[0]!.arrayBuffer());
    const unzipped = unzipSync(zipBytes);
    expect(new TextDecoder().decode(unzipped["animatic/keyframes/c1.png"])).toBe("hello");
    expect(unzipped["animatic/preview-animatic.webm"]).toEqual(fakeAnimaticBytes);
    expect(unzipped["timeline/project-handoff.json"]).toBeTruthy();
  });

  it("인계 ZIP 생성 중 exportPromoFrames 단계에서 취소(AbortError)하면 다운로드를 막고 중단 안내를 표시한다", async () => {
    const origVideoEncoder = (globalThis as Record<string, unknown>).VideoEncoder;
    const origVideoFrame = (globalThis as Record<string, unknown>).VideoFrame;

    const supportDeferred: { resolve: ((value: { readonly supported: boolean }) => void) | null } = { resolve: null };
    class DeferredVideoEncoder {
      static isConfigSupported() {
        return new Promise<{ readonly supported: boolean }>((resolve) => {
          supportDeferred.resolve = resolve;
        });
      }
    }
    class DummyVideoFrame {
      close() { /* no-op */ }
    }

    Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: DeferredVideoEncoder });
    Object.defineProperty(globalThis, "VideoFrame", { configurable: true, value: DummyVideoFrame });

    try {
      render(
        <StudioPromoBrandBatchPanel
          project={sampleProject()}
          loadBrands={async () => ({ brands: [], warningKo: null })}
        />,
      );

      fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
      fireEvent.click(screen.getByTestId("promo-handoff-zip-btn"));

      const cancelBtn = await screen.findByTestId("promo-handoff-cancel-btn");
      fireEvent.click(cancelBtn);
      supportDeferred.resolve?.({ supported: true });

      await waitFor(() => {
        expect(screen.getByText("인계 ZIP 만들기를 멈췄어요.")).toBeTruthy();
      });
      expect(hoisted.downloadPromoBlob).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      if (origVideoEncoder === undefined) Reflect.deleteProperty(globalThis, "VideoEncoder");
      else Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: origVideoEncoder });
      if (origVideoFrame === undefined) Reflect.deleteProperty(globalThis, "VideoFrame");
      else Object.defineProperty(globalThis, "VideoFrame", { configurable: true, value: origVideoFrame });
    }
  });

  it("generateAnimatic이 AbortError를 던져도 오류 배너 없이 다운로드를 생략하고 중단 안내를 표시한다", async () => {
    const generateAnimatic = vi.fn(async () => {
      throw new DOMException("사용자 취소", "AbortError");
    });

    render(
      <StudioPromoBrandBatchPanel
        project={sampleProject()}
        loadBrands={async () => ({ brands: [], warningKo: null })}
        generateAnimatic={generateAnimatic}
      />,
    );

    fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
    fireEvent.click(screen.getByTestId("promo-handoff-zip-btn"));

    await waitFor(() => {
      expect(screen.getByText("인계 ZIP 만들기를 멈췄어요.")).toBeTruthy();
    });
    expect(generateAnimatic).toHaveBeenCalledTimes(1);
    expect(hoisted.downloadPromoBlob).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("일괄 영상 생성 뒤 프로젝트 문구·컷을 수정하면 인계 ZIP이 이전 배치 영상을 재사용하지 않고 새 영상을 요청한다", async () => {
    const baseProject = sampleProject();
    const editedProject = {
      ...baseProject,
      panels: baseProject.panels.map((panel, index) => (
        index === 0 ? { ...panel, caption: "수정된 자막" } : panel
      )),
    };
    const encodeJob = vi.fn(async (job) => ({
      backend: "webcodecs" as const,
      codecString: "vp09.00.10.08",
      mimeType: "video/webm",
      encodedFrames: 30,
      totalBytes: 4,
      videoBytes: new Uint8Array([1, 2, 3, 4]),
      videoExtension: "webm" as const,
      projectJson: JSON.stringify(baseProject),
      srt: "",
      vtt: "",
      storyboardJson: "{}",
      brandOverlayJson: "{}",
      warnings: [],
      summaryKo: `${job.slug} 완료`,
    }));
    const freshVideoBytes = new Uint8Array([9, 8, 7, 6]);
    const generateAnimatic = vi.fn(async (_project: PromoProject, _signal: AbortSignal) => ({
      fileName: "fresh-animatic.webm",
      bytes: freshVideoBytes,
      mimeType: "video/webm",
    }));

    const { rerender } = render(
      <StudioPromoBrandBatchPanel
        project={baseProject}
        loadBrands={async () => ({ brands: [], warningKo: null })}
        encodeJob={encodeJob}
        generateAnimatic={generateAnimatic}
      />,
    );

    fireEvent.click(screen.getByTestId("promo-batch-start-btn"));
    await waitFor(() => {
      expect(encodeJob).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByText(/일괄 제작 완료 1건/)).toBeTruthy();
    });

    rerender(
      <StudioPromoBrandBatchPanel
        project={editedProject}
        loadBrands={async () => ({ brands: [], warningKo: null })}
        encodeJob={encodeJob}
        generateAnimatic={generateAnimatic}
      />,
    );
    fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
    fireEvent.click(screen.getByTestId("promo-handoff-zip-btn"));

    await waitFor(() => {
      expect(generateAnimatic).toHaveBeenCalledTimes(1);
    });
    expect(generateAnimatic.mock.calls[0]?.[0]).toBe(editedProject);
  });
});
