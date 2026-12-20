// @vitest-environment jsdom

/**
 * Hybrid DCC UI domain wiring — drives real panel handlers with real kernels.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioUnitCubeMesh } from "../studio-editable-half-edge-mesh";
import { disposeStudioOcctWorker } from "../workspace/occt-worker-client";

import { StudioHybridDccPanel } from "./StudioHybridDccPanel";
import * as fileIo from "./studio-hybrid-dcc-file-io";
import { createStudioHybridDccIdentityTransform } from "./studio-hybrid-dcc-object-transform";
import {
  createStudioHybridDccWorkspace,
  workspaceAddUnitCube,
  workspaceCommitObjectTransform,
  type StudioHybridDccWorkspace,
} from "./studio-hybrid-dcc-workspace";
import { decodeStudioHybridDccWorkfile, encodeStudioHybridDccWorkfile, STUDIO_HYBRID_DCC_WORKFILE_MIME } from "./studio-hybrid-dcc-workfile";
import { unpackWorkfileWorkspace, type WorkfileRequest, type WorkfileResponse } from "./studio-hybrid-dcc-workfile-transport";

import type {
  StudioOcctWorkerRequest,
  StudioOcctWorkerResponse,
} from "../workspace/occt-worker-protocol";

/**
 * Deterministic browser transport for this UI integration gate. The dedicated
 * worker-client tests own timeout/crash/malformed-payload behavior; this test
 * keeps the real panel → workspace → worker-client → protocol boundary without
 * downloading or executing the 65 MiB OCCT runtime in jsdom.
 */
class FakePanelOcctWorker extends EventTarget {
  static operations: StudioOcctWorkerRequest["operation"][] = [];

  postMessage(request: StudioOcctWorkerRequest): void {
    FakePanelOcctWorker.operations.push(request.operation);
    queueMicrotask(() => {
      const isBox = request.operation.kind === "box";
      const response: StudioOcctWorkerResponse = {
        id: request.id,
        result: {
          ok: true,
          bodyKind: "solid",
          mesh: createStudioUnitCubeMesh(),
          faceCount: 6,
          triangleCount: 12,
          vertexCount: 8,
          volumeApprox: isBox ? 1 : 7,
          topology: {
            source: "tessellated-triangle-mesh",
            boundaryEdgeCount: 0,
            nonManifoldEdgeCount: 0,
            orientationConflictEdgeCount: 0,
            degenerateTriangleCount: 0,
            consistentOrientation: true,
            watertight: true,
            closedSolid: true,
            signedVolume: 1,
          },
          massProperties: {
            source: "occt-brep",
            density: 1,
            densityUnit: "mass/model-unit^3",
            mass: 1,
            volume: 1,
            volumeSource: "occt-brep",
            surfaceArea: 6,
            surfaceAreaSource: "occt-brep",
            centroid: { x: 0, y: 0, z: 0 },
            centroidSource: "occt-brep",
            inertia: { xx: 1, yy: 1, zz: 1, xy: 0, xz: 0, yz: 0 },
            inertiaSource: "occt-brep",
            approximate: false,
          },
          backend: "opencascade-wasm",
          operation: isBox ? "BRepPrimAPI_MakeBox" : "BRepAlgoAPI_Cut",
          loadPath: "browser",
        },
      };
      this.dispatchEvent(new MessageEvent("message", { data: response }));
    });
  }

  terminate(): void {
    // The real client owns lifecycle; no OS resource exists in this test double.
  }
}

/** 추천 도구 카드만 찾는다(같은 동작이 전문가 도구 묶음에도 있어서 범위를 좁힌다). */
function quickTools(modeTitle = "오브젝트 만들기와 형태 편집") {
  return within(screen.getByRole("region", { name: modeTitle }));
}

function useFakeBrowserOcctWorker(): void {
  vi.stubGlobal("Worker", function (_url: URL, options: WorkerOptions) {
    if (options.name?.startsWith("toonstudio-occt")) return new FakePanelOcctWorker();
    if (options.name !== "studio-hybrid-dcc-workfile") throw new Error(`알 수 없는 DCC 워커: ${options.name}`);
    // 작업파일은 OCCT 명령과 다른 프로토콜을 쓰며, 실제 전송 문서와 파일 코덱을 왕복한다.
    return {
      onmessage: null as ((event: MessageEvent<WorkfileResponse>) => void) | null,
      postMessage(request: WorkfileRequest) {
        const copy = structuredClone(request);
        if (copy.kind !== "encode") throw new Error("내보내기의 인코딩 요청이 필요합니다.");
        const bytes = encodeStudioHybridDccWorkfile(unpackWorkfileWorkspace(copy.workspace));
        queueMicrotask(() => this.onmessage?.(new MessageEvent("message", { data: { kind: "encoded", bytes } })));
      },
      terminate() { /* 이 전송기는 별도 스레드를 생성하지 않는다. */ },
    };
  });
}

afterEach(() => {
  cleanup();
  disposeStudioOcctWorker();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakePanelOcctWorker.operations = [];
});

describe("StudioHybridDccPanel industrial wiring", () => {
  it("exposes the durable receipt sequence and matching document hash without relying on a transient saving badge", () => {
    render(
      <StudioHybridDccPanel
        persistenceStatus="saved"
        persistenceReceipt={{
          sequence: 7,
          sourceHash: `sha256:${"a".repeat(64)}`,
          documentStateHash: "state-hash-7",
        }}
      />,
    );

    const status = screen.getByText("자동 저장됨", { selector: '[role="status"]' });
    expect(status.getAttribute("data-studio-hybrid-dcc-persistence")).toBe("saved");
    expect(status.getAttribute("data-studio-hybrid-dcc-persistence-sequence")).toBe("7");
    expect(status.getAttribute("data-studio-hybrid-dcc-persistence-source-hash"))
      .toBe(`sha256:${"a".repeat(64)}`);
    expect(status.getAttribute("data-studio-hybrid-dcc-persistence-document-state-hash"))
      .toBe("state-hash-7");
    expect(document.querySelector('[data-studio-hybrid-dcc-state-hash]')).not.toBeNull();
  });

  it("uses the route-owned workbench mode without duplicating mode authority", () => {
    const onWorkbenchModeChange = vi.fn();
    const view = render(
      <StudioHybridDccPanel
        onWorkbenchModeChange={onWorkbenchModeChange}
        workbenchMode="cad"
      />,
    );

    expect(screen.getByText("치수가 정확한 솔리드 제작")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^컷·선화/u }));
    expect(onWorkbenchModeChange).toHaveBeenCalledWith("shot");
    expect(screen.getByText("치수가 정확한 솔리드 제작")).toBeTruthy();

    view.rerender(
      <StudioHybridDccPanel
        onWorkbenchModeChange={onWorkbenchModeChange}
        workbenchMode="shot"
      />,
    );
    expect(screen.getByText("카메라 컷과 웹툰용 선화 전달")).toBeTruthy();
  });

  it("guides beginners by work mode and commits numeric transforms as document authority", async () => {
    const onWorkspaceChange = vi.fn();
    render(<StudioHybridDccPanel onWorkspaceChange={onWorkspaceChange} />);

    expect(screen.getByText("오브젝트 만들기와 형태 편집")).toBeTruthy();
    expect(screen.getByRole("button", { name: "마지막 3D 편집 되돌리기" }))
      .toHaveProperty("disabled", true);
    expect(quickTools().getByRole("button", { name: /면 밀어내기/u })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: /큐브 추가/u }));
    await waitFor(() => expect(screen.getByLabelText("위치 X")).toBeTruthy());

    const positionX = screen.getByLabelText("위치 X");
    fireEvent.change(positionX, { target: { value: "2.5" } });
    fireEvent.blur(positionX);
    await waitFor(() => {
      const latest = onWorkspaceChange.mock.calls.at(-1)?.[0] as {
        session?: { state?: { objectTransforms?: Record<string, { position: readonly number[] }> } };
      } | undefined;
      expect(latest?.session?.state?.objectTransforms?.["asset-cube"]?.position)
        .toEqual([2.5, 0, 0]);
    });

    fireEvent.click(screen.getByRole("button", { name: "마지막 3D 편집 되돌리기" }));
    await waitFor(() => {
      const latest = onWorkspaceChange.mock.calls.at(-1)?.[0] as {
        session?: { state?: { objectTransforms?: Record<string, { position: readonly number[] }> } };
      } | undefined;
      expect(latest?.session?.state?.objectTransforms?.["asset-cube"]?.position)
        .toEqual([0, 0, 0]);
    });
    fireEvent.click(screen.getByRole("button", { name: "되돌린 3D 편집 다시 실행" }));
    await waitFor(() => {
      const latest = onWorkspaceChange.mock.calls.at(-1)?.[0] as {
        session?: { state?: { objectTransforms?: Record<string, { position: readonly number[] }> } };
      } | undefined;
      expect(latest?.session?.state?.objectTransforms?.["asset-cube"]?.position)
        .toEqual([2.5, 0, 0]);
    });

    fireEvent.click(within(screen.getByRole("navigation", { name: /^작업 모드$/u }))
      .getByRole("button", { name: /^조형/u }));
    expect(screen.getByText("조형 실험실 · voxel-lite")).toBeTruthy();
    expect(screen.getByRole("button", { name: /브러시 조형 · 부풀리기/u })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "부풀리기" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByRole("radio", { name: "스네이크 훅" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /복셀 리메시/u })).toBeTruthy();
  });

  it("입력한 축만 한 번 저장하고 포커스 이동이나 빈 입력으로 원래 정밀도를 잃지 않는다", async () => {
    const initial = workspaceCommitObjectTransform(
      workspaceAddUnitCube(createStudioHybridDccWorkspace(), "cube"),
      "cube",
      { ...createStudioHybridDccIdentityTransform(), position: [1.234567, 0, 0] },
    );
    const notify = vi.fn<(workspace: StudioHybridDccWorkspace) => void>();
    render(<StudioHybridDccPanel initialWorkspace={initial} onWorkspaceChange={notify} />);

    const x = screen.getByLabelText("위치 X");
    const z = screen.getByLabelText("크기 Z");
    expect(x).toHaveProperty("value", "1.2346");
    fireEvent.focus(x);
    fireEvent.blur(x);
    fireEvent.change(x, { target: { value: "" } });
    fireEvent.blur(x);
    expect(x).toHaveProperty("value", "1.2346");
    expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toContain("유효한 숫자");
    expect(notify).not.toHaveBeenCalled();

    z.focus();
    fireEvent.change(z, { target: { value: "1.6" } });
    fireEvent.keyDown(z, { key: "Enter" });
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(document.activeElement).toBe(z);
    const committed = notify.mock.calls[0]?.[0];
    expect(committed?.session.state.objectTransforms.cube).toMatchObject({
      position: [1.234567, 0, 0],
      scale: [1, 1, 1.6],
    });
    expect(committed?.session.undoStack).toHaveLength(initial.session.undoStack.length + 1);
    fireEvent.blur(z);
    expect(notify).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "마지막 3D 편집 되돌리기" }));
    await waitFor(() => expect(z).toHaveProperty("value", "1"));
    expect(screen.getByLabelText("크기 Z")).toBe(z);
  });

  it("requires an explicit face in component mode while keeping object-mode quick start", async () => {
    const onWorkspaceChange = vi.fn();
    render(<StudioHybridDccPanel onWorkspaceChange={onWorkspaceChange} />);

    fireEvent.click(screen.getByRole("button", { name: /큐브 추가/u }));
    await waitFor(() => expect(screen.getByText("오브젝트 편집")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "면 선택 모드 (3)" }));
    expect(screen.getByText("면 0개 선택")).toBeTruthy();
    expect(screen.queryByLabelText("위치 X")).toBeNull();

    fireEvent.click(quickTools().getByRole("button", { name: /면 밀어내기/u }));
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent)
        .toMatch(/선택한 면이 없어요/u);
      const latest = onWorkspaceChange.mock.calls.at(-1)?.[0] as {
        activeAssetId?: string | null;
        session?: { state?: { geometry?: { records?: Record<string, { mesh: { faces: readonly unknown[] } }> } } };
      } | undefined;
      const active = latest?.activeAssetId;
      expect(active).toBe("asset-cube");
      expect(latest?.session?.state?.geometry?.records?.[active!]?.mesh.faces.length)
        .toBe(6);
    });

    fireEvent.click(screen.getByRole("button", { name: "오브젝트 선택 모드 (4)" }));
    fireEvent.click(quickTools().getByRole("button", { name: /면 밀어내기/u }));
    await waitFor(() => {
      const latest = onWorkspaceChange.mock.calls.at(-1)?.[0] as {
        activeAssetId?: string | null;
        session?: { state?: { geometry?: { records?: Record<string, { mesh: { faces: readonly unknown[] } }> } } };
      } | undefined;
      const active = latest?.activeAssetId;
      expect(latest?.session?.state?.geometry?.records?.[active!]?.mesh.faces.length)
        .toBeGreaterThan(6);
    });
    expect(screen.getByRole("button", { name: "마지막 3D 편집 되돌리기" }))
      .toHaveProperty("disabled", false);
  });

  it("Add cube mutates assets and log via real workspace kernel", async () => {
    render(<StudioHybridDccPanel />);
    expect(screen.getByLabelText("정밀 3D 모델링 작업 공간")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Add cube/u }));
    await waitFor(() => {
      const log = document.querySelector("[data-studio-hybrid-dcc-log]");
      expect(log?.textContent).toMatch(/Add cube 완료/u);
      expect(log?.textContent).toMatch(/오브젝트 1개/u);
    });
    const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
    expect(stats?.getAttribute("data-assets")).toBe("1");
  });

  it("OCCT box button invokes WASM CAD and updates stats", async () => {
    useFakeBrowserOcctWorker();
    render(<StudioHybridDccPanel />);
    fireEvent.click(screen.getByRole("button", { name: /^OCCT box/u }));
    await waitFor(
      () => {
        const log = document.querySelector("[data-studio-hybrid-dcc-log]");
        expect(log?.textContent).toMatch(/OCCT box 완료/u);
        const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
        expect(Number(stats?.getAttribute("data-occt-tris") ?? 0)).toBeGreaterThan(0);
        expect(stats?.getAttribute("data-occt-op")).toBe("BRepPrimAPI_MakeBox");
      },
      { timeout: 5_000 },
    );
    expect(FakePanelOcctWorker.operations).toEqual([
      { kind: "box", size: [1, 1, 1] },
    ]);
  });

  it("cube → dynatopo → retopo multi-domain path updates DOM state", async () => {
    render(<StudioHybridDccPanel />);
    fireEvent.click(screen.getByRole("button", { name: /^Add cube/u }));
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /Add cube 완료/u,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /^Dynatopo/u }));
    await waitFor(() => {
      const log = document.querySelector("[data-studio-hybrid-dcc-log]");
      expect(log?.textContent).toMatch(/Dynatopo 완료/u);
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(Number(stats?.getAttribute("data-dynatopo-faces") ?? 0)).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByRole("button", { name: /^Retopo/u }));
    await waitFor(() => {
      const log = document.querySelector("[data-studio-hybrid-dcc-log]");
      expect(log?.textContent).toMatch(/Retopo 완료/u);
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(Number(stats?.getAttribute("data-retopo-faces") ?? 0)).toBeGreaterThan(0);
    });
  });

  it("CAD revolve, sculpt, cloth, shots, artist ink cover remaining domains", async () => {
    render(<StudioHybridDccPanel />);
    fireEvent.click(screen.getByRole("button", { name: /^CAD revolve/u }));
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /CAD revolve 완료/u,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /^Sculpt · voxel-lite/u }));
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /Sculpt 완료/u,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /천 시뮬레이션 1스텝/u }));
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /천 시뮬레이션 완료/u,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /^8 shots/u }));
    await waitFor(() => {
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(stats?.getAttribute("data-shots")).toBe("8");
    });
    fireEvent.click(screen.getByRole("button", { name: /^Artist ink/u }));
    await waitFor(() => {
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(Number(stats?.getAttribute("data-ink") ?? 0)).toBeGreaterThan(0);
    });
  });

  it("build/document domains: room, BOM, collab, UV, boolean, export toon3d", async () => {
    const download = vi.spyOn(fileIo, "downloadStudioHybridDccFile").mockImplementation(() => undefined);
    useFakeBrowserOcctWorker();
    const { container } = render(<StudioHybridDccPanel />);
    const expert = container.querySelector<HTMLDetailsElement>("details[data-studio-hybrid-dcc-expert-tools]");
    const toggle = expert?.querySelector("summary");
    if (!expert || !toggle) throw new Error("전문가용 도구 목록을 찾지 못했습니다.");
    fireEvent.click(toggle);
    expect(expert.open).toBe(true);
    const clickTool = (section: string, name: RegExp) => {
      const group = within(expert).getByRole("region", { name: section });
      const button = within(group).getByRole("button", { name });
      expect(button).toHaveProperty("disabled", false);
      fireEvent.click(button);
    };
    clickTool("만들기·불러오기", /^Room/u);
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /Room 완료/u,
      );
    });
    clickTool("표면·내보내기", /^BOM/u);
    await waitFor(() => {
      const log = document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent ?? "";
      expect(log).toMatch(/BOM 완료/u);
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(Number(stats?.getAttribute("data-bom") ?? 0)).toBeGreaterThanOrEqual(0);
    });
    clickTool("컷, 협업, 기록", /^Collab/u);
    await waitFor(() => {
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(Number(stats?.getAttribute("data-collab") ?? 0)).toBeGreaterThan(0);
    });
    // Need active mesh for UV/boolean
    clickTool("만들기·불러오기", /^Add cube/u);
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /Add cube 완료/u,
      );
    });
    clickTool("표면·내보내기", /^UV unwrap/u);
    await waitFor(() => {
      const log = document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent ?? "";
      expect(log).toMatch(/UV 완료/u);
      const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
      expect(stats?.getAttribute("data-uv")).not.toBe("");
    });
    const uvStateHash = document.querySelector("[data-studio-hybrid-dcc-stats]")?.getAttribute("data-studio-hybrid-dcc-state-hash");
    clickTool("메시 편집", /^Subdiv/u);
    await waitFor(() => {
      expect(document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent).toMatch(
        /Subdiv 실패.*UV/u,
      );
    });
    expect(document.querySelector("[data-studio-hybrid-dcc-stats]")?.getAttribute("data-studio-hybrid-dcc-state-hash")).toBe(uvStateHash);
    clickTool("표면·내보내기", /^Export \.toon3d/u);
    await waitFor(() => {
      expect(download).toHaveBeenCalledTimes(1);
    });
    const [fileBytes, mime, filename] = download.mock.calls[0] ?? [];
    if (!fileBytes || typeof fileBytes === "string") throw new Error("작업파일 다운로드 바이트가 없습니다.");
    expect(mime).toBe(STUDIO_HYBRID_DCC_WORKFILE_MIME);
    expect(filename).toMatch(/\.toon3d$/u);
    const restored = decodeStudioHybridDccWorkfile(Uint8Array.from(fileBytes), { documentId: "industrial-file-roundtrip" });
    expect(Object.keys(restored.session.state.geometry.records).length).toBeGreaterThan(1);
    expect(restored.bom.lines.length).toBeGreaterThan(0);
    expect(restored.session.undoStack.length).toBeGreaterThan(0);
    expect(restored.session.state.stateHash).not.toBe(uvStateHash);
    expect(Object.values(restored.session.state.geometry.records).some((record) => record.mesh.uvLayer?.corners.length === 24)).toBe(true);
    // Industrial OCCT boolean (not Manifold pure path) on dedicated asset
    clickTool("정밀 CAD · OpenCascade", /^OCCT boolean/u);
    await waitFor(
      () => {
        const log = document.querySelector("[data-studio-hybrid-dcc-log]")?.textContent ?? "";
        expect(log).toMatch(/OCCT cut 완료/u);
        const stats = document.querySelector("[data-studio-hybrid-dcc-stats]");
        expect(Number(stats?.getAttribute("data-occt-tris") ?? 0)).toBeGreaterThan(0);
        expect(stats?.getAttribute("data-occt-op")).toBe("BRepAlgoAPI_Cut");
      },
      { timeout: 5_000 },
    );
    expect(FakePanelOcctWorker.operations.at(-1)?.kind).toBe("cut-boxes");
  });
});
