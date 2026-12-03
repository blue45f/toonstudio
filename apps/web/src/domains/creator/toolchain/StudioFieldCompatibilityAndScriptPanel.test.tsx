// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioFieldCompatibilityAndScriptPanel } from "./StudioFieldCompatibilityAndScriptPanel";
import {
  SAMPLE_DIALOGUE_EXCHANGE_ROWS,
  exportDialogueToCsv,
} from "./studio-dialogue-csv-exchange";
import type {
  FieldDeviceGuardGlobalsLike,
  FileSystemChangeRecordLike,
} from "./studio-field-device-guard";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

function makePsdHeaderBytes(width = 1600, height = 22000): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x38;
  bytes[1] = 0x42;
  bytes[2] = 0x50;
  bytes[3] = 0x53;
  view.setUint16(4, 1, false);
  view.setUint16(12, 4, false);
  view.setUint32(14, height, false);
  view.setUint32(18, width, false);
  view.setUint16(22, 8, false);
  view.setUint16(24, 3, false);
  return bytes;
}

afterEach(cleanup);

describe("StudioFieldCompatibilityAndScriptPanel", () => {
  it("제품명 대신 파일 형식과 레이어 보존을 인계 체크리스트에 설명한다", () => {
    render(<StudioFieldCompatibilityAndScriptPanel />);
    const title = screen.getByText(".clip 원고를 .psd 또는 .psb로 인계하는 체크리스트");
    const checklist = title.closest("details");
    expect(checklist).not.toBeNull();
    fireEvent.click(title);
    expect(checklist?.hasAttribute("open")).toBe(true);
    const steps = within(checklist!);
    expect(steps.getAllByRole("listitem")).toHaveLength(5);
    expect(steps.getByText(/레이어를 유지하는 \.psd 또는 대형 문서용 \.psb를 선택/)).toBeTruthy();
    expect(checklist?.textContent).not.toMatch(/Clip Studio Paint|Photoshop/i);
  });
  it("대사표 CSV 양방향 교환 Diff 반영, 표준 PSD 규약 검수, 드롭 헤더 분석, stream-pack CLI 명령 생성을 수행한다", async () => {
    render(<StudioFieldCompatibilityAndScriptPanel />);

    expect(screen.getByTestId("studio-field-compatibility-script-panel")).toBeTruthy();

    // 1. 기기 성능 적응형 가드 (JSDOM 기본: 안전 모드 + 6대 웹 API + 수동 폴백 정직 안내)
    await waitFor(() => {
      expect(screen.getByTestId("device-guard-active-tier-badge").getAttribute("data-device-tier")).toBe(
        "mobile-low-memory-safe",
      );
    });
    expect(screen.getByTestId("device-guard-web-api-grid").children.length).toBe(6);
    expect(screen.getByTestId("start-psd-folder-watch-btn")).toBeTruthy();
    expect((screen.getByTestId("start-psd-folder-watch-btn") as HTMLButtonElement).disabled).toBe(true);

    // 2. 대사표 CSV/JSON 교환 + 수정본 CSV 붙여넣기 -> 말풍선 Diff -> 반영
    expect(screen.getByTestId("dialogue-qa-summary-bar").textContent).toContain("1.45× 초과 2건");
    const modifiedRows = [
      {
        ...SAMPLE_DIALOGUE_EXCHANGE_ROWS[0],
        targetEn: "Hold on, stop!",
        targetId: "Tunggu, berhenti!",
      },
      {
        cutId: "CUT_005",
        balloonId: "B005",
        speaker: "도현",
        sourceKo: "준비됐어.",
        targetEn: "Ready.",
        targetJa: "準備できた。",
        targetId: "Siap.",
        targetVi: "Sẵn sàng.",
        targetTh: "พร้อมแล้ว",
        sfxNote: "",
        verticalJa: false,
        status: "reviewed" as const,
      },
    ];
    const modifiedCsv = exportDialogueToCsv(modifiedRows, { includeBom: true });
    fireEvent.change(screen.getByTestId("dialogue-import-textarea"), {
      target: { value: modifiedCsv },
    });

    const diffPreview = screen.getByTestId("dialogue-diff-preview");
    expect(diffPreview.textContent).toContain("추가 1");
    expect(diffPreview.textContent).toContain("수정 1");
    fireEvent.click(screen.getByTestId("dialogue-apply-diff-btn"));
    expect(screen.getByTestId("dialogue-qa-summary-bar").textContent).toContain("말풍선 5개");
    expect(screen.getByTestId("dialogue-qa-summary-bar").textContent).toContain("1.45× 초과 0건");

    // 3. 표준 .psd 레이어 명명 규약 검수 (오류 -> 정상 8폴더 전환 + .psd 파일 헤더 검사)
    expect(screen.getByTestId("psd-validation-status-badge").getAttribute("data-status")).toBe("fail");
    fireEvent.click(screen.getByTestId("psd-load-valid-sample-btn"));
    expect(screen.getByTestId("psd-validation-status-badge").getAttribute("data-status")).toBe("pass");
    expect(screen.getByTestId("psd-validation-status-badge").textContent).toContain("100점");

    const psdBytes = makePsdHeaderBytes(1600, 26000);
    const psdFile = new File([psdBytes], "ep49-cut001.psd", { type: "image/vnd.adobe.photoshop" });
    Object.defineProperty(psdFile, "slice", {
      value: () => ({ arrayBuffer: async () => psdBytes.buffer }),
    });
    fireEvent.change(screen.getByTestId("asset-header-file-input"), {
      target: { files: [psdFile] },
    });

    const headerResult = await screen.findByTestId("asset-header-inspection-result");
    expect(headerResult.textContent).toContain("1600×26000px");
    expect(headerResult.textContent).toContain("브라우저 직접 로드 가능");

    // 4. stream-pack CLI 명령 생성기 (파일 드롭 시 경로 자동 반영 + 청크 크기/dry-run 옵션 반영)
    expect(screen.getByTestId("stream-pack-cli-command-output").textContent).toContain(
      "npx toonstudio stream-pack ./assets/ep49-cut001.psd --max-chunk-mb 64 --out ./chunks",
    );
    fireEvent.change(screen.getByLabelText("청크 최대 크기 MiB"), { target: { value: "32" } });
    fireEvent.click(screen.getByLabelText(/사전 계획만 확인/u));
    expect(screen.getByTestId("stream-pack-cli-command-output").textContent).toBe(
      "npx toonstudio stream-pack ./assets/ep49-cut001.psd --max-chunk-mb 32 --out ./chunks --dry-run",
    );
  });

  it("고성능 PC + Chromium 133+ 환경에서는 풀파워 티어(6/6 API)와 로컬 .psd 폴더 실시간 감시 자동 재검증이 동작한다", async () => {
    const observerState: {
      callback: ((records: readonly FileSystemChangeRecordLike[]) => void) | null;
    } = { callback: null };
    const disconnectSpy = vi.fn();

    const chromiumPcGlobals: FieldDeviceGuardGlobalsLike = {
      navigator: {
        gpu: {
          requestAdapter: async () => ({
            limits: {
              maxBufferSize: 1 * GIB,
              maxStorageBufferBindingSize: 512 * MIB,
              maxUniformBufferBindingSize: 65_536,
              maxComputeWorkgroupStorageSize: 32_768,
              maxComputeInvocationsPerWorkgroup: 256,
              maxTextureDimension2D: 16_384,
              maxTextureDimension3D: 2_048,
              maxStorageBuffersPerShaderStage: 8,
            },
            features: new Set(["timestamp-query", "shader-f16"]),
          }),
        },
        hardwareConcurrency: 16,
        deviceMemory: 16,
        storage: { getDirectory: async () => ({}) },
        ink: { requestPresenter: async () => ({}) },
      },
      WebAssembly: {
        Memory: class FakeMemory64 {
          constructor(desc: { readonly index?: string }) {
            if (desc.index !== "i64") throw new Error("expected i64");
          }
        },
      },
      OffscreenCanvas: class FakeOffscreen {},
      showDirectoryPicker: async () => ({ name: "ep49_psd_watch" }),
      FileSystemObserver: class FakeFsObserver {
        constructor(cb: (records: readonly FileSystemChangeRecordLike[]) => void) {
          observerState.callback = cb;
        }
        observe = async () => {};
        disconnect = disconnectSpy;
      },
    };

    render(<StudioFieldCompatibilityAndScriptPanel probeGlobals={chromiumPcGlobals} />);

    await waitFor(() => {
      const badge = screen.getByTestId("device-guard-active-tier-badge");
      expect(badge.getAttribute("data-device-tier")).toBe("high-performance-pc");
      expect(badge.textContent).toContain("6/6 API");
    });

    const pcPolicyCard = screen.getByTestId("device-tier-policy-high-performance-pc");
    expect(pcPolicyCard.getAttribute("data-active")).toBe("true");
    expect(within(pcPolicyCard).getByText("현재 기기 적용")).toBeTruthy();

    // 원클릭 로컬 .psd 폴더 감시 시작
    const startBtn = screen.getByTestId("start-psd-folder-watch-btn") as HTMLButtonElement;
    expect(startBtn.disabled).toBe(false);
    fireEvent.click(startBtn);

    const stopBtn = await screen.findByTestId("stop-psd-folder-watch-btn");
    expect(stopBtn.textContent).toContain("ep49_psd_watch");

    // 어시스턴트가 외부 툴에서 CUT_009.psd 를 저장한 이벤트 시뮬레이션
    const psdBytes = makePsdHeaderBytes(1600, 19200);
    const fakeChangedFile = {
      name: "CUT_009_final.psd",
      size: 38 * MIB,
      slice: () => ({ arrayBuffer: async () => psdBytes.buffer }),
    } as unknown as File;

    observerState.callback?.([
      {
        type: "modified",
        relativePathComponents: ["CUT_009", "CUT_009_final.psd"],
        changedHandle: { name: "CUT_009_final.psd", getFile: async () => fakeChangedFile },
      },
    ]);

    const eventsList = await screen.findByTestId("psd-folder-watch-events");
    expect(eventsList.textContent).toContain("CUT_009/CUT_009_final.psd");
    expect(eventsList.textContent).toContain("1600×19200px");
    expect((screen.getByTestId("psd-layer-list-textarea") as HTMLTextAreaElement).value).toContain(
      "CUT_009/06_선화_LINE/CUT_009_final.psd",
    );

    // 감시 중지 시 observer.disconnect() 호출 확인
    fireEvent.click(stopBtn);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });
});
