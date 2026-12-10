// @vitest-environment jsdom
import "./__tests__/layered-stage-storage-fixture";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStagedStudioComfyLineartGuide,
  readStagedStudioComfyLineartGuide,
} from "../ai/studio-comfy-lineart-guide-bridge";
import { StudioRulersPanel } from "../drawing/StudioRulersPanel";
import { clearPendingScenarioGraphSeed } from "../fresh-ideas/fresh-ideas-scenario-node-bridge";
import { resetFreshIdeasBridgeEnvelope } from "../fresh-ideas/fresh-ideas-spark-pace-bridge";
import { clearScenarioRuntimeYieldEvents } from "../motion-webtoon/scenario-runtime-yield-telemetry";
import { StudioScenarioNodeWorkbench } from "../motion-webtoon/StudioScenarioNodeWorkbench";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { LayeredStageCollabAndGuideControls } from "./LayeredStageCollabAndGuideControls";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => "ui-wave-tester",
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>()),
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  clearPendingScenarioGraphSeed();
  clearStagedStudioComfyLineartGuide("ui-wave-tester");
  clearStagedStudioComfyLineartGuide(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스튜디오 5대 고도화 실배선 UI 통합 테스트", () => {
  it("02 · StudioRulersPanel에서 원근 가이드를 켜면 원클릭 ComfyUI 구도 가이드 합성 스테이징이 동작한다", () => {
    const onStageSpy = vi.fn();
    render(
      <StudioRulersPanel
        initialPerspectiveGuideEnabled
        initialPerspectiveAuxiliaryKind="curvilinear"
        onStagePerspectiveGuideToAi={onStageSpy}
      />,
    );

    const stageBtn = screen.getByTestId("studio-rulers-stage-comfy-guide-btn");
    fireEvent.click(stageBtn);

    expect(onStageSpy).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("studio-rulers-staged-comfy-status").textContent,
    ).toContain("ComfyUI 선화 슬롯에 올렸어요");
    const staged = readStagedStudioComfyLineartGuide(null);
    expect(staged?.labelKo).toContain("2D 2점 투시 · 원호 보조선");
    expect(staged?.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("02·05 · LayeredStageCollabAndGuideControls에서 2D 투시 합성·.css 단일 클래스 팔레트·서명된 협업 번들 저장·위변조 차단·복원이 동작한다", async () => {
    const downloads: Array<{ readonly name: string; readonly blob: Blob }> = [];
    const notices: string[] = [];
    const errors: string[] = [];
    const onRestoreRecipes = vi.fn();
    const onSelectColorHex = vi.fn();

    render(
      <LayeredStageCollabAndGuideControls
        actorId="ui-wave-tester"
        doc={createInitialWorkbenchState(512, 512)}
        moodId="sunlit-station"
        selectedColorHex="#232128"
        balloonSafeZoneLayout="top-right-lead"
        layerRecipes={{}}
        locked={false}
        hydrating={false}
        buttonClass="btn"
        onDownloadBlob={(blob, name) => downloads.push({ name, blob })}
        onRestoreRecipes={onRestoreRecipes}
        onSelectColorHex={onSelectColorHex}
        onNotice={(msg) => notices.push(msg)}
        onError={(msg) => errors.push(msg)}
      />,
    );

    fireEvent.change(screen.getByTestId("layered-perspective-preset-select"), {
      target: { value: "two-point-fisheye" },
    });
    fireEvent.click(
      screen.getByTestId("layered-stage-perspective-comfy-guide-btn"),
    );
    expect(readStagedStudioComfyLineartGuide("ui-wave-tester")?.labelKo).toContain(
      "어안 곡선",
    );

    fireEvent.click(
      screen.getByTestId("layered-export-css-class-palette-btn"),
    );
    const readBlobAsText = (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("read failed"));
        reader.readAsText(blob);
      });

    expect(downloads[0]?.name).toMatch(/-palette\.css$/u);
    const cssText = await readBlobAsText(downloads[0]!.blob);
    expect(cssText).toContain(".활성_펜_잉크");
    expect(cssText).toContain("color: #232128;");

    fireEvent.click(screen.getByTestId("layered-export-collab-bundle-btn"));
    expect(downloads[1]?.name).toMatch(/\.collab-palette-recipe\.json$/u);
    const bundleJson = await readBlobAsText(downloads[1]!.blob);

    const tamperedFile = new File(
      [bundleJson.replace("#232128", "#ff00aa")],
      "tampered.json",
      { type: "application/json" },
    );
    Object.defineProperty(tamperedFile, "text", {
      value: async () => bundleJson.replace("#232128", "#ff00aa"),
    });
    fireEvent.change(
      screen.getByTestId("layered-import-collab-bundle-input"),
      { target: { files: [tamperedFile] } },
    );
    await waitFor(() =>
      expect(errors.some((msg) => msg.includes("FNV-1a 무결성 다이제스트"))).toBe(
        true,
      ),
    );

    const validFile = new File([bundleJson], "valid.json", {
      type: "application/json",
    });
    Object.defineProperty(validFile, "text", { value: async () => bundleJson });
    fireEvent.change(
      screen.getByTestId("layered-import-collab-bundle-input"),
      { target: { files: [validFile] } },
    );
    await waitFor(() =>
      expect(notices.some((msg) => msg.includes("협업 번들 검증 복원 완료"))).toBe(
        true,
      ),
    );
    expect(onRestoreRecipes).toHaveBeenCalled();
    expect(onSelectColorHex).toHaveBeenCalledWith("#232128");
  });

  it("펜 색이 올바르지 않으면 CSS 팔레트와 협업 번들의 내보내기를 막는다", () => {
    const download = vi.fn();
    const onError = vi.fn();
    render(<LayeredStageCollabAndGuideControls
      actorId={null}
      doc={createInitialWorkbenchState(512, 512)}
      moodId="sunlit-station"
      selectedColorHex="broken"
      balloonSafeZoneLayout="none"
      layerRecipes={{}}
      locked={false}
      hydrating={false}
      buttonClass="btn"
      onDownloadBlob={download}
      onRestoreRecipes={vi.fn()}
      onSelectColorHex={vi.fn()}
      onNotice={vi.fn()}
      onError={onError}
    />);

    fireEvent.click(screen.getByTestId("layered-export-css-class-palette-btn"));
    fireEvent.click(screen.getByTestId("layered-export-collab-bundle-btn"));
    expect(download).not.toHaveBeenCalled();
    expect(onError.mock.calls).toEqual([
      ["펜 색과 조명 팔레트를 확인한 뒤 다시 저장해 주세요."],
      ["펜 색과 조명 팔레트를 확인한 뒤 다시 저장해 주세요."],
    ]);
  });

  it("03·04 · StudioScenarioNodeWorkbench에서 교정 3컷 콘티 시드 즉시 역처방·노드 그래프 임포트·모션 더빙 .srt 내보내기가 폐루프로 동작한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-srt");
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);

    await clearScenarioRuntimeYieldEvents("ui-wave-tester", "deeptoon-demo-ep1");
    render(<StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} defaultExpanded />);

    await waitFor(() => expect(screen.getByTestId("runtime-yield-stage-corrective-seed-btn").matches(":disabled")).toBe(false));
    fireEvent.click(
      screen.getByTestId("runtime-yield-stage-corrective-seed-btn"),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("scenario-incoming-fresh-ideas-banner").textContent,
      ).toContain("교정 콘티"),
    );

    fireEvent.click(
      screen.getByTestId("scenario-import-fresh-ideas-seed-btn"),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("scenario-workbench-status").textContent,
      ).toContain("5단계 시나리오 노드 그래프로 불러왔어요"),
    );

    fireEvent.click(screen.getByTestId("scenario-export-motion-srt-btn"));
    expect(createObjectUrlSpy).toHaveBeenCalled();
    expect(
      screen.getByTestId("scenario-workbench-status").textContent,
    ).toContain("모션 더빙 SubRip(.srt) 자막");
    revokeSpy.mockRestore();
  });
});
