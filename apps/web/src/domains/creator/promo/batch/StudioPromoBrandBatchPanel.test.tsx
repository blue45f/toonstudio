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

  it("프로젝트를 수정하면 이전 성공·실패 결과를 보존하되 재시도와 ZIP 저장은 새 배치 완료 전까지 막는다", async () => {
    const original = sampleProject();
    const edited = { ...original, panels: original.panels.map(panel => ({ ...panel, caption: "새 대사" })) };
    const loadBrands = async () => ({
      brands: [{
        id: "kit-1", name: "블루 스튜디오", brandColor: "#1d4ed8",
        headingFont: "Pretendard, sans-serif", bodyFont: "Pretendard, sans-serif",
        paletteColors: ["#1d4ed8"], logo: null, sourceKind: "brand-kit" as const,
      }], warningKo: null,
    });
    const encodeJob = vi.fn(async ({ job, localizedProject }) => {
      if (job.brand.id === "kit-1" && localizedProject.panels[0]?.caption === original.panels[0]?.caption) {
        throw new Error("첫 프로젝트 인코딩 실패");
      }
      return {
        backend: "storyboard-json-fallback" as const, codecString: null, mimeType: "application/json",
        encodedFrames: 3, totalBytes: 24, projectJson: JSON.stringify(localizedProject),
        srt: "", vtt: "WEBVTT\\n", storyboardJson: "{}", brandOverlayJson: "{}", warnings: [], summaryKo: "ok",
      };
    });
    const panel = (project: PromoProject) => <StudioPromoBrandBatchPanel project={project} loadBrands={loadBrands} encodeJob={encodeJob} />;
    const view = render(panel(original));
    fireEvent.click(await screen.findByLabelText(/블루 스튜디오/u));
    fireEvent.click(screen.getByTestId("promo-batch-start-btn"));
    await waitFor(() => expect(screen.getByRole("button", { name: /실패 항목 재시도/ })).toBeTruthy());
    expect(encodeJob).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("promo-batch-zip-btn").hasAttribute("disabled")).toBe(false);

    view.rerender(panel(edited));
    expect(screen.getByText(/프로젝트 또는 번역 초안이 바뀌었어요/)).toBeTruthy();
    const retryAll = screen.getByRole("button", { name: /실패 항목 재시도/ });
    const retryOne = screen.getByRole("button", { name: "재시도" });
    const zip = screen.getByTestId("promo-batch-zip-btn");
    for (const action of [retryAll, retryOne, zip]) {
      expect(action.hasAttribute("disabled")).toBe(true);
      fireEvent.click(action);
    }
    expect(screen.getByText("완료 1 · 실패 1")).toBeTruthy();
    expect(encodeJob).toHaveBeenCalledTimes(2);
    expect(hoisted.downloadPromoBlob).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("promo-batch-start-btn"));
    await waitFor(() => expect(screen.getByTestId("promo-batch-zip-btn").textContent).toContain("(2)"));
    await waitFor(() => expect(screen.getByTestId("promo-batch-zip-btn").hasAttribute("disabled")).toBe(false));
    expect(encodeJob).toHaveBeenCalledTimes(4);
    expect(screen.queryByText(/프로젝트 또는 번역 초안이 바뀌었어요/)).toBeNull();
  });

  it("같은 프로젝트에서 번역 초안 파일만 다시 읽어도 이전 배치 영상·재시도·ZIP을 사용하지 않는다", async () => {
    const project = sampleProject();
    const loadBrands = async () => ({ brands: [], warningKo: null });
    const encodeJob = vi.fn(async ({ job, localizedProject }) => {
      if (job.locale === "en") throw new Error("영어 인코딩 실패");
      return {
        backend: "webcodecs" as const, codecString: "vp09.00.10.08", mimeType: "video/webm",
        encodedFrames: 30, totalBytes: 4, videoBytes: new Uint8Array([1, 2, 3, 4]), videoExtension: "webm" as const,
        projectJson: JSON.stringify(localizedProject), srt: "", vtt: "", storyboardJson: "{}", brandOverlayJson: "{}",
        warnings: [], summaryKo: "ok",
      };
    });
    const generateAnimatic = vi.fn(async (_project: PromoProject, _signal: AbortSignal) => ({
      fileName: "fresh-animatic.webm", bytes: new Uint8Array([9, 8, 7, 6]), mimeType: "video/webm",
    }));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:handoff");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    render(<StudioPromoBrandBatchPanel project={project} loadBrands={loadBrands} encodeJob={encodeJob} generateAnimatic={generateAnimatic} />);
    function translationFile(name: string, text: string) {
      const json = JSON.stringify([{
        id: "d1", pageId: "p1", elementId: "b1", source: "첫 대사", locale: "en",
        text, approved: true, updatedAt: "2026-12-28T09:00:00.000Z",
      }]);
      const file = new File([json], name, { type: "application/json" });
      // jsdom에서 Blob.text가 없을 때만 같은 합성 파일의 내용을 제공한다. 실제 JSON 검증기를 실행한다.
      if (typeof file.text !== "function") Object.defineProperty(file, "text", { value: async () => json });
      return file;
    }
    fireEvent.change(screen.getByLabelText(/번역 초안 JSON/), { target: { files: [translationFile("old.json", "First line")] } });
    await screen.findByText(/번역 초안\(old\.json\)/);
    fireEvent.click(screen.getByTestId("promo-batch-start-btn"));
    await waitFor(() => expect(screen.getByRole("button", { name: /실패 항목 재시도/ })).toBeTruthy());
    expect(encodeJob).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
    expect(screen.getByText(/^animatic\/animatic-.*\.webm$/)).toBeTruthy();
    expect(generateAnimatic).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("promo-batch-tab-batch"));

    fireEvent.change(screen.getByLabelText(/번역 초안 JSON/), { target: { files: [translationFile("new.json", "Revised line")] } });
    await screen.findByText(/번역 초안\(new\.json\)/);
    expect(screen.getByText(/프로젝트 또는 번역 초안이 바뀌었어요/)).toBeTruthy();
    for (const action of [
      screen.getByRole("button", { name: /실패 항목 재시도/ }),
      screen.getByRole("button", { name: "재시도" }),
      screen.getByTestId("promo-batch-zip-btn"),
    ]) {
      expect(action.hasAttribute("disabled")).toBe(true);
      fireEvent.click(action);
    }
    expect(encodeJob).toHaveBeenCalledTimes(2);
    expect(hoisted.downloadPromoBlob).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("promo-batch-tab-handoff"));
    expect(screen.queryByText(/^animatic\/animatic-.*\.webm$/)).toBeNull();
    fireEvent.click(screen.getByTestId("promo-handoff-zip-btn"));
    await waitFor(() => expect(hoisted.downloadPromoBlob).toHaveBeenCalledTimes(1));
    expect(generateAnimatic).toHaveBeenCalledExactlyOnceWith(project, expect.any(AbortSignal));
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
