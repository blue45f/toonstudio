// @vitest-environment jsdom
import { resetLayeredStagePersistence, restoreLayeredStagePersistenceLocks } from "../../../../../../tests/fixtures/layered-stage-persistence";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { StudioLayeredStageWorkbench } from "../generative/StudioLayeredStageWorkbench";
import type { ScenarioFetchFn } from "../motion-webtoon/scenario-runtime-endpoint-client";
import { StudioScenarioNodeWorkbench } from "../motion-webtoon/StudioScenarioNodeWorkbench";
import { clearStagedContiForLayeredStage } from "./studio-conti-layered-roundtrip-bridge";

vi.mock("../studio-local-database-runtime", async () => ({
  acquireStudioLocalDatabase: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestDatabase,
  retryFailedStudioLocalDatabaseOpen: async () => false,
}));
vi.mock("../studio-asset-library-sqlite-opfs-repository", async () => ({
  acquireProductStudioAssetCasStore: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestAssets,
}));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => null,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

const origGetContext = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  "getContext"
);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearStagedContiForLayeredStage(null);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number
      ) {}
    }
  );
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() })
  );
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: function (this: HTMLCanvasElement) {
      return {
        putImageData: vi.fn(),
        drawImage: vi.fn(),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
        }),
        fillRect: vi.fn(),
        clearRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        scale: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
      };
    },
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (origGetContext) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      "getContext",
      origGetContext
    );
  } else {
    Reflect.deleteProperty(HTMLCanvasElement.prototype, "getContext");
  }
});

describe("04 콘티 → 2D 레이어 작화대 양방향 무저장 라운드트립 통합 검증", () => {
  it("시나리오 04 콘티에서 렌더링한 이미지를 파일 저장 없이 2D 작화대 02 선화 레이어로 역전송해 삽입하고 실행 취소를 활성화한다", async () => {
    const pngBytes = Uint8Array.from(atob(LAYERED_TEST_PNG), (c) =>
      c.charCodeAt(0)
    );
    const fetchMock = vi.fn<ScenarioFetchFn>(async (url) => {
      if (url.endsWith("/prompt"))
        return new Response(JSON.stringify({ prompt_id: "roundtrip-job-1" }), {
          headers: { "Content-Type": "application/json" },
        });
      if (url.includes("/history/roundtrip-job-1"))
        return new Response(
          JSON.stringify({
            "roundtrip-job-1": {
              outputs: {
                "15": {
                  images: [
                    { filename: "conti.png", subfolder: "", type: "output" },
                  ],
                },
              },
            },
          }),
          { headers: { "Content-Type": "application/json" } }
        );
      if (url.includes("/view?"))
        return new Response(pngBytes, {
          headers: { "Content-Type": "image/png" },
        });
      throw new Error(`예상하지 않은 요청: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <div>
        <StudioScenarioNodeWorkbench onOpenDraft={() => undefined} />
        <StudioLayeredStageWorkbench />
      </div>
    );

    await waitFor(
      () =>
        expect(
          screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")
        ).toBe(false),
      { timeout: 5000 },
    );

    fireEvent.change(screen.getByTestId("runtime-comfyui-url-input"), {
      target: { value: "https://comfy.example" },
    });
    fireEvent.click(screen.getByTestId("runtime-exec-comfyui-btn"));

    await waitFor(() =>
      expect(screen.getByTestId("conti-send-to-lineart-1")).toBeTruthy()
    );

    // 04 콘티 카드에서 "2D 02 선화로 역전송" 원클릭
    fireEvent.click(screen.getByTestId("conti-send-to-lineart-1"));

    // 2D 레이어 작화대에 실시간 수신 배너 표시 확인
    await waitFor(() =>
      expect(screen.getByTestId("layered-incoming-conti-banner")).toBeTruthy()
    );
    expect(
      screen.getByTestId("layered-incoming-conti-banner").textContent
    ).toContain("02 선화 (Multiply 합성)");

    // "02 선화 레이어로 삽입" 클릭 -> 비파괴 레이어 삽입 + 02 선화 공정 활성화 + 실행 취소 활성화
    fireEvent.click(screen.getByTestId("layered-apply-incoming-conti-btn"));

    await waitFor(() =>
      expect(screen.queryByTestId("layered-incoming-conti-banner")).toBeNull()
    );
    expect(
      screen.getByRole("tab", { name: /^선화$/u }).getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "실행 취소" }).hasAttribute("disabled")
    ).toBe(false);
  });
});

beforeEach(() => resetLayeredStagePersistence());
afterEach(() => restoreLayeredStagePersistenceLocks());
