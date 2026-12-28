// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import {
  loadCrossLabsMeasuredTelemetry,
  resetCrossLabsMeasuredTelemetry,
} from "../character-platform/sculpt-workspace/character-lab-cross-labs-telemetry";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import {
  buildFreshIdeasToPaceStoryboardSync,
  publishStoryboardToPaceBoard,
  resetFreshIdeasBridgeEnvelope,
} from "../editorial-remix/pacing/spark-pace-motion-bridge";
import {
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
} from "../editorial-remix/storyboard/cut-seed-packet";
import {
  loadInboundStoryboardPacketForPoser,
  mapStoryboardCutToPoserStaging,
  publishStoryboardPacketForPoser,
  resetPoserStoryboardPacketBridge,
} from "./studio-poser-5lens-staging-bridge";
import { StudioPoserPage } from "./StudioPoserPage";

const { applyBody, restorePose, captureUndo, receivedCameraRequests, receivedSolverRequests } = vi.hoisted(() => {
  const restorePose = vi.fn(async () => true);
  return {
    restorePose,
    captureUndo: vi.fn<() => (() => Promise<boolean>) | null>(() => restorePose),
    applyBody: vi.fn(async () => true),
    receivedCameraRequests: [] as { readonly fovDeg: number; readonly nonce: number }[],
    receivedSolverRequests: [] as { readonly solverId: string; readonly nonce: number }[],
  };
});

vi.mock("./StudioMannequinPoserPanel", () => ({
  StudioMannequinPoserPanel: ({
    applyBodyRef, quickActionRef,
    externalCameraRequest, onCameraChange,
    externalSolverRequest,
    pageChrome,
  }: {
    applyBodyRef: { current: typeof applyBody };
    quickActionRef: { current: { captureStoryboardUndo: typeof captureUndo } };
    externalCameraRequest?: { readonly fovDeg: number; readonly nonce: number };
    onCameraChange?: (reading: { cameraXDeg: number; cameraYDeg: number; fovDeg: number }) => void;
    externalSolverRequest?: { readonly solverId: string; readonly nonce: number };
    pageChrome?: { readonly tools?: readonly { readonly id: string; readonly content: ReactNode }[] };
  }) => {
    applyBodyRef.current = applyBody;
    quickActionRef.current = { captureStoryboardUndo: captureUndo };
    if (externalCameraRequest && externalCameraRequest.nonce > 0) {
      receivedCameraRequests.push(externalCameraRequest);
    }
    if (externalSolverRequest && externalSolverRequest.nonce > 0) {
      receivedSolverRequests.push(externalSolverRequest);
    }
    return (
      <div
        data-testid="poser-panel"
        data-camera-fov={String(externalCameraRequest?.fovDeg ?? "")}
        data-solver-id={externalSolverRequest?.solverId ?? ""}
      >
        <span data-testid="studio-poser-engine-status" data-engine-state="ready" />
        <button type="button" data-testid="manual-camera" onClick={() => onCameraChange?.({ cameraXDeg: 2, cameraYDeg: 86, fovDeg: 53 })}>화각 조절</button>
        {/* 콘티 컷은 포즈 화면 아래 도구 줄에서 열린다. 여기서는 그 도구를 연 상태로 둔다. */}
        {pageChrome?.tools?.find((tool) => tool.id === "storyboard")?.content}
      </div>
    );
  },
}));

const readyGuest: SessionContextValue = {
  data: null,
  ready: true,
  status: "unauthenticated",
  update: async () => null,
};

function createSamplePacket(
  preferredLensId: "contrarian-take" | "personal-story-hook" | "practical-playbook" = "contrarian-take",
): FreshIdeasThreeCutStoryboardPacket {
  const bundle = ingestFreshIdeasSources([
    {
      id: "sample-src",
      title: "성채 결투 1화 오프닝",
      kind: "article",
      content:
        "기존 액션 콘티는 배경과 인물이 따로 놀아 몰입이 깨진다. 하지만 첫 컷부터 광각과 클로즈업 시선을 엮으면 몰입이 살아난다.",
    },
  ]);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
    preferredLensId,
  });
  const lens = lenses.find((item) => item.id === preferredLensId) ?? lenses[0]!;
  return buildThreeCutStoryboardSeedPacket({
    lens,
    sourceTitle: "성채 결투 1화 오프닝",
    cutCountOption: 3,
  });
}

function renderPoserPage() {
  return render(
    <MemoryRouter initialEntries={["/studio/poser"]}>
      <Routes>
        <Route
          path="/studio/poser"
          element={
            <SessionContext value={readyGuest}>
              <StudioPoserPage />
            </SessionContext>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("studio-poser-5lens-staging-bridge & StudioPoserPage integration", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    resetFreshIdeasBridgeEnvelope();
    resetPoserStoryboardPacketBridge();
    resetCrossLabsMeasuredTelemetry();
    applyBody.mockReset();
    restorePose.mockReset();
    captureUndo.mockReset();
    receivedCameraRequests.length = 0;
    receivedSolverRequests.length = 0;
    useI18n.setState({ lang: "ko" });
  });

  it("콘티 적용을 되돌리면 렌즈 기본값 대신 수동으로 조절한 직전 화각을 보낸다", async () => {
    renderPoserPage();
    act(() => { publishStoryboardPacketForPoser(createSamplePacket()); });
    fireEvent.click(screen.getByTestId("manual-camera"));
    fireEvent.click(screen.getByTestId("studio-poser-5lens-cut-2"));
    fireEvent.click(screen.getByTestId("studio-poser-5lens-apply-btn"));
    const undo = screen.getByTestId("studio-poser-5lens-undo-btn");
    await waitFor(() => expect(undo).toHaveProperty("disabled", false));
    expect(screen.getByTestId("poser-panel").dataset.cameraFov).toBe("22");
    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByTestId("poser-panel").dataset.cameraFov).toBe("53"));
  });

  it("포저 준비 전에는 콘티가 몸·카메라·솔버를 바꾸지 않는다", () => {
    captureUndo.mockReturnValueOnce(null);
    renderPoserPage();
    act(() => { publishStoryboardPacketForPoser(createSamplePacket()); });
    fireEvent.click(screen.getByTestId("studio-poser-5lens-apply-btn"));
    expect(screen.getByTestId("studio-poser-5lens-status").textContent).toContain("준비");
    expect(applyBody).not.toHaveBeenCalled();
    expect(receivedCameraRequests).toHaveLength(0);
    expect(receivedSolverRequests).toHaveLength(0);
    expect(screen.getByTestId("studio-poser-5lens-undo-btn")).toHaveProperty("disabled", true);
  });

  it("여러 컷을 살펴본 뒤 복원 저장이 실패해도 첫 편집본을 다시 복원할 수 있다", async () => {
    const another = vi.fn(async () => true);
    captureUndo.mockReturnValueOnce(restorePose).mockReturnValueOnce(another);
    restorePose.mockResolvedValueOnce(false);
    renderPoserPage();
    act(() => { publishStoryboardPacketForPoser(createSamplePacket()); });
    const apply = screen.getByTestId("studio-poser-5lens-apply-btn");
    const undo = screen.getByTestId("studio-poser-5lens-undo-btn");
    for (const id of [2, 3]) {
      fireEvent.click(screen.getByTestId(`studio-poser-5lens-cut-${id}`));
      fireEvent.click(apply);
      await waitFor(() => expect(undo).toHaveProperty("disabled", false));
    }
    const cameraNonce = receivedCameraRequests.at(-1)?.nonce;
    const solverNonce = receivedSolverRequests.at(-1)?.nonce;
    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByTestId("studio-poser-5lens-status").textContent).toContain("다시 시도"));
    expect(undo).toHaveProperty("disabled", false);
    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByTestId("studio-poser-5lens-status").textContent).toContain("복원했어요"));
    expect(restorePose).toHaveBeenCalledTimes(2);
    expect(another).not.toHaveBeenCalled();
    expect(applyBody).toHaveBeenCalledTimes(2);
    expect(receivedCameraRequests.at(-1)?.nonce).toBe(cameraNonce);
    expect(receivedSolverRequests.at(-1)?.nonce).toBe(solverNonce);
    expect(undo).toHaveProperty("disabled", true);
  });

  it("maps WS/CU/LOW/ECU/MCU cuts deterministically to 18/35/85mm lens, solver, pose preset, and head ratio", () => {
    const contrarianPacket = createSamplePacket("contrarian-take");
    // contrarian-take 3-cut blueprints: 1=WS, 2=CU, 3=LOW
    const cut1 = mapStoryboardCutToPoserStaging(contrarianPacket, 0);
    expect(cut1?.cameraLensMm).toBe(18);
    expect(cut1?.cameraFovDeg).toBe(64);
    expect(cut1?.solverId).toBe("com-gravity-balance");
    expect(cut1?.posePresetId).toBe("standing");

    const cut2 = mapStoryboardCutToPoserStaging(contrarianPacket, 1);
    expect(cut2?.cameraLensMm).toBe(85);
    expect(cut2?.cameraFovDeg).toBe(22);
    expect(cut2?.solverId).toBe("clavicle-auto-twist");
    expect(cut2?.posePresetId).toBe("dramatic");
    expect(cut2?.headCountRatio).toBe(7.7);

    const cut3 = mapStoryboardCutToPoserStaging(contrarianPacket, 2);
    expect(cut3?.cameraLensMm).toBe(18);
    expect(cut3?.posePresetId).toBe("action");
    expect(cut3?.headCountRatio).toBe(7.8);

    const personalPacket = createSamplePacket("personal-story-hook");
    // personal-story-hook cut 1 = MCU, cut 2 = ECU
    const mcuCut = mapStoryboardCutToPoserStaging(personalPacket, 0);
    expect(mcuCut?.cameraLensMm).toBe(35);
    expect(mcuCut?.cameraFovDeg).toBe(42);
    const ecuCut = mapStoryboardCutToPoserStaging(personalPacket, 1);
    expect(ecuCut?.cameraLensMm).toBe(85);
    expect(ecuCut?.cameraFovDeg).toBe(22);
  });

  it("reconstructs an inbound storyboard packet from loadFreshIdeasBridgeEnvelope() storyboardToPace sync", () => {
    const packet = createSamplePacket("practical-playbook");
    const bundle = ingestFreshIdeasSources([
      { id: "p", title: packet.sourceTitleKo, kind: "article", content: packet.summaryKo },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const lens = lenses.find((l) => l.id === "practical-playbook") ?? lenses[0]!;
    publishStoryboardToPaceBoard(buildFreshIdeasToPaceStoryboardSync(packet, lens));

    const loaded = loadInboundStoryboardPacketForPoser();
    expect(loaded).not.toBeNull();
    expect(loaded?.cuts).toHaveLength(3);
    expect(loaded?.sourceTitleKo).toBe("성채 결투 1화 오프닝");
  });

  it("subscribes to live inbound packets inside StudioPoserPage, applies selected cut to camera/solver/body, supports 1-click Undo, and records Poser telemetry", async () => {
    renderPoserPage();

    const details = screen.getByTestId("studio-poser-5lens-staging-details");
    expect(screen.getByTestId("studio-poser-5lens-staging-summary").textContent).toContain(
      "5-Lens 콘티 컷 포즈·카메라 연동",
    );
    expect(screen.getByTestId("studio-poser-5lens-empty")).toBeTruthy();

    const packet = createSamplePacket("contrarian-take");
    act(() => {
      publishStoryboardPacketForPoser(packet);
    });

    expect(screen.getByTestId("studio-poser-5lens-packet-title").textContent).toBe(
      "성채 결투 1화 오프닝",
    );

    // Select cut 2 (CU -> 85mm, fov 22, clavicle-auto-twist, dramatic)
    fireEvent.click(screen.getByTestId("studio-poser-5lens-cut-2"));
    expect(screen.getByTestId("studio-poser-5lens-plan-readout").textContent).toContain(
      "85mm 인물 압축",
    );

    fireEvent.click(screen.getByTestId("studio-poser-5lens-apply-btn"));
    await waitFor(() => {
      expect(applyBody).toHaveBeenCalledWith(
        expect.objectContaining({ headCount: 7.7, heightCm: 174 }),
        "dramatic",
      );
    });

    const panel = screen.getByTestId("poser-panel");
    expect(panel.getAttribute("data-camera-fov")).toBe("22");
    expect(panel.getAttribute("data-solver-id")).toBe("clavicle-auto-twist");

    const telemetry = loadCrossLabsMeasuredTelemetry();
    expect(telemetry.characterLab?.source).toBe("poser-studio");
    expect(telemetry.characterLab?.cameraLensMm).toBe(85);
    expect(telemetry.characterLab?.posePresetId).toBe("dramatic");

    // 1-click Undo restores previous 18mm (fov 64) + com-gravity-balance
    const undoBtn = screen.getByTestId("studio-poser-5lens-undo-btn");
    expect(undoBtn).toHaveProperty("disabled", false);
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(panel.getAttribute("data-camera-fov")).toBe("64");
    });
    expect(panel.getAttribute("data-solver-id")).toBe("com-gravity-balance");

    // English locale check: zero Hangul in summary/buttons
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(
      screen.getByTestId("studio-poser-5lens-staging-summary").textContent,
    ).not.toMatch(/[가-힣]/u);
    expect(
      screen.getByTestId("studio-poser-5lens-apply-btn").textContent,
    ).not.toMatch(/[가-힣]/u);
    expect(details).toBeTruthy();
  });
});
