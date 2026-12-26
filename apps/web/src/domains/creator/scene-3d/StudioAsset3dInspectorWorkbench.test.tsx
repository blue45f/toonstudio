// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAsset3dInspectorWorkbench } from "./StudioAsset3dInspectorWorkbench";

afterEach(cleanup);

describe("StudioAsset3dInspectorWorkbench", () => {
  it("renders Normal mode by default and applies blended Webtoon Universe Shaper body sliders", () => {
    const onApplyMannequinBodySliders = vi.fn();
    render(
      <StudioAsset3dInspectorWorkbench
        onApplyMannequinBodySliders={onApplyMannequinBodySliders}
      />,
    );

    expect(screen.getByTestId("varco3d-workbench-panel-normal")).toBeTruthy();

    fireEvent.change(screen.getByTestId("varco3d-universe-blend-slider"), {
      target: { value: "50" },
    });
    fireEvent.click(screen.getByTestId("varco3d-apply-shaper-to-mannequin"));

    expect(onApplyMannequinBodySliders).toHaveBeenCalledTimes(1);
    const applied = onApplyMannequinBodySliders.mock.calls[0]?.[0];
    expect(applied.heightCm).toBeGreaterThan(150);
    expect(applied.headCount).toBeGreaterThan(6);
  });

  it("switches to TextureEdit mode and updates PBR channels, [ / ] ±1px brush size, bump sculpting, and MapAdjust green-Y flip", () => {
    render(<StudioAsset3dInspectorWorkbench />);

    fireEvent.click(screen.getByTestId("varco3d-studio-mode-TextureEdit"));
    expect(screen.getByTestId("varco3d-workbench-panel-texture-edit")).toBeTruthy();

    // Test [ and ] keyboard shortcuts in TextureEdit mode (±1px from default 12px)
    expect(screen.getByTestId("varco3d-pbr-brush-size-readout").textContent).toContain("12px");
    fireEvent.keyDown(window, { key: "]" });
    expect(screen.getByTestId("varco3d-pbr-brush-size-readout").textContent).toContain("13px");
    fireEvent.keyDown(window, { key: "[" });
    expect(screen.getByTestId("varco3d-pbr-brush-size-readout").textContent).toContain("12px");

    // Bump sculpting raise / carve toggle
    expect(screen.getByTestId("varco3d-bump-hex-readout").textContent).toContain("#bfbfbf");
    fireEvent.click(screen.getByTestId("varco3d-bump-dir-carve"));
    expect(screen.getByTestId("varco3d-bump-hex-readout").textContent).toContain("#404040");

    // MapAdjust normal Green-Y flip
    fireEvent.click(screen.getByTestId("varco3d-pbr-channel-normal"));
    const beforeRgb = screen.getByTestId("varco3d-map-adjust-rgb").textContent;
    fireEvent.click(screen.getByTestId("varco3d-map-adjust-invert-checkbox"));
    const afterRgb = screen.getByTestId("varco3d-map-adjust-rgb").textContent;
    expect(afterRgb).not.toBe(beforeRgb);

    fireEvent.click(screen.getByTestId("varco3d-pbr-channel-restore"));
    expect(screen.getByTestId("varco3d-active-pbr-channel").textContent).toBe("restore");

    fireEvent.change(screen.getByTestId("varco3d-brush-strength-slider"), {
      target: { value: "85" },
    });
    expect(screen.getByTestId("varco3d-workbench-panel-texture-edit").textContent).toContain(
      "85%",
    );
  });

  it("리깅 작업대와 웨이트 브러시 견본을 열고 단축키로 크기를 바꾼다", () => {
    render(<StudioAsset3dInspectorWorkbench />);

    fireEvent.click(screen.getByTestId("varco3d-studio-mode-Rigging"));
    expect(screen.getByTestId("varco3d-workbench-panel-rigging")).toBeTruthy();

    // Test [ and ] keyboard shortcuts for weight brush size (default 20px)
    expect(screen.getByTestId("varco3d-weight-brush-size-readout").textContent).toBe("20px");
    fireEvent.keyDown(window, { key: "]" });
    expect(screen.getByTestId("varco3d-weight-brush-size-readout").textContent).toBe("22px");
    fireEvent.keyDown(window, { key: "[" });
    expect(screen.getByTestId("varco3d-weight-brush-size-readout").textContent).toBe("20px");

  });

  it("switches across Part, Animation, and Comparer modes and updates Remesh/AI Unwrap, DCC Bridge, and DAG pipeline accordions", () => {
    render(<StudioAsset3dInspectorWorkbench />);

    // Part mode
    fireEvent.click(screen.getByTestId("varco3d-studio-mode-Part"));
    expect(screen.getByTestId("varco3d-part-vertex-count").textContent).toBe("3개");
    fireEvent.click(screen.getByTestId("varco3d-part-toggle-faces"));
    expect(screen.getByTestId("varco3d-part-vertex-count").textContent).toBe("4개");

    // Animation mode (with findBestTrackingBone readout)
    fireEvent.click(screen.getByTestId("varco3d-studio-mode-Animation"));
    expect(screen.getByTestId("varco3d-workbench-panel-animation")).toBeTruthy();
    expect(screen.getByTestId("varco3d-best-tracking-bone").textContent).toBe("mixamorig:Hips");
    fireEvent.change(screen.getByTestId("varco3d-ik-target-y-slider"), {
      target: { value: "145" },
    });
    expect(screen.getByTestId("varco3d-ik-mid-pos").textContent).toContain("(");

    // Comparer mode
    fireEvent.click(screen.getByTestId("varco3d-studio-mode-Comparer"));
    expect(screen.getByTestId("varco3d-workbench-panel-comparer")).toBeTruthy();
    expect(screen.getByTestId("varco3d-multiview-slot-front")).toBeTruthy();
    expect(screen.getByTestId("varco3d-multiview-slot-left")).toBeTruthy();
    expect(screen.getByTestId("varco3d-multiview-slot-right")).toBeTruthy();
    expect(screen.getByTestId("varco3d-multiview-slot-back")).toBeTruthy();

    // Pipeline accordion: Remesh (5K~100K), AI Unwrap (50K->20K), PivotToBottom, DCC Bridge (5324..5328), Slicers, DAG
    fireEvent.click(screen.getByTestId("varco3d-remesh-preset-10000"));
    expect(screen.getByTestId("varco3d-remesh-readout").textContent).toContain("10,000");
    expect(screen.getByTestId("varco3d-unwrap-plan-readout").textContent).toContain("20,000");
    expect(screen.getByTestId("varco3d-dcc-port-5324")).toBeTruthy();
    expect(screen.getByTestId("varco3d-dcc-port-5328")).toBeTruthy();
    expect(screen.getByTestId("varco3d-slicer-format").textContent).toContain(".3mf");
    fireEvent.click(screen.getByTestId("varco3d-slicer-btn-stl-OrcaSlicer"));
    expect(screen.getByTestId("varco3d-slicer-format").textContent).toContain(".stl");
    expect(screen.queryByTestId("varco3d-slicer-uri-readout")).toBeNull();
    expect(screen.getByTestId("varco3d-dag-first-edge-path").textContent).toContain("M124,40 C");

    // CustomWorkflow V2 connection validation (Rig -> Animate OK, Generate3D -> Animate blocked)
    expect(screen.getByTestId("varco3d-wf-connection-readout").textContent).toContain("연결 가능");
    fireEvent.click(screen.getByTestId("varco3d-wf-src-Generate3D"));
    expect(screen.getByTestId("varco3d-wf-connection-readout").textContent).toContain(
      "Animate requires a rigged 3D",
    );

    // Generate3D alpha preflight & MCP Bridge v2 backoff
    expect(screen.getByTestId("varco3d-preflight-readout").textContent).toContain("통과");
    fireEvent.click(screen.getByTestId("varco3d-preflight-has-transparency"));
    expect(screen.getByTestId("varco3d-preflight-readout").textContent).toContain(
      "error.transparentImageRequired",
    );
    expect(screen.getByTestId("varco3d-mcp-backoff-readout").textContent).toContain(
      "2s → 4s → 8s → 16s → 30s",
    );

    // UV 채널 선택, AR 파일 형식 안내와 모션 분류
    expect(screen.getByTestId("varco3d-uv-active-mode").textContent).toBe("baseColor");
    fireEvent.click(screen.getByTestId("varco3d-uv-step-right"));
    expect(screen.getByTestId("varco3d-uv-active-mode").textContent).toBe("normal");
    expect(screen.getByTestId("varco3d-ar-requirements").textContent).toMatch(/USDZ.*GLB/u);
    expect(screen.queryByTestId("varco3d-ar-usdz-url")).toBeNull();
    expect(screen.queryByTestId("varco3d-ar-android-url")).toBeNull();
    fireEvent.click(screen.getByTestId("varco3d-motion-sample-dog_gallop_left_lead_looping"));
    expect(screen.getByTestId("varco3d-motion-family-readout").textContent).toContain("quadruped");

    // 방향별 확인 사항과 소품 배치 계획
    expect(screen.getByTestId("varco3d-hdri-sphere-swatch-lebombo")).toBeTruthy();
    expect(screen.getByTestId("varco3d-hdri-sphere-swatch-venice_sunset")).toBeTruthy();
    expect(screen.getByTestId("varco3d-hdri-sphere-swatch-studio_small")).toBeTruthy();
    expect(screen.getByTestId("varco3d-hdri-sphere-swatch-daylight")).toBeTruthy();
    expect(screen.getByTestId("varco3d-turnaround-2x2-minigrid")).toBeTruthy();
    expect(screen.getByTestId("varco3d-charlab-loadout-readout").textContent).toContain("100%");
    expect(screen.getByTestId("varco3d-turnaround-advice").textContent).toContain("정면");
    fireEvent.click(screen.getByTestId("varco3d-turnaround-angle-back"));
    expect(screen.getByTestId("varco3d-turnaround-advice").textContent).toContain("뒷면");
    expect(screen.queryByTestId("varco3d-turnaround-view-url")).toBeNull();
    fireEvent.change(screen.getByTestId("varco3d-diorama-select"), {
      target: { value: "diorama_school_hallway" },
    });
    const catalog = screen.getByTestId("varco3d-details-character-lab-diorama");
    expect(catalog.textContent).toContain("학교 복도를 바로 만들 수 있어요");
    expect(catalog.textContent).toContain("3D 모델 및 연결 파일 가져오기");
    expect(catalog.textContent).not.toContain("/myAssets/");
    expect(document.querySelector('a[download][href*="/models/varco3d/"]')).toBeNull();
    const plan = screen.getByTestId("varco3d-diorama-plan-readout");
    const original = plan.textContent;
    fireEvent.click(screen.getByTestId("varco3d-prop-toggle-prop_school_desk_chair"));
    expect(plan.textContent).not.toEqual(original);

    // 조합과 시점 선택은 모델 생성이나 검수 결과를 전제하지 않는다.
    expect(screen.getByTestId("varco3d-canonical-part-readout").textContent).toContain("skinned-transplant");
    expect(screen.queryByTestId("varco3d-canonical-part-sha256")).toBeNull();
    expect(screen.getByTestId("varco3d-part-evidence").textContent).toContain("참고용");
    fireEvent.click(screen.getByTestId("varco3d-12view-family-mvOrm"));
    fireEvent.click(screen.getByTestId("varco3d-12view-angle-back2"));
    expect(screen.getByTestId("varco3d-12view-stage-readout").textContent).toMatch(/#9.*back2.*질감·금속감/u);
    expect(screen.queryByTestId("varco3d-12view-url-readout")).toBeNull();
    fireEvent.change(screen.getByTestId("varco3d-point-policy-select"), {
      target: { value: "task:GENERATE_TEXTURED_MESH" },
    });
    expect(screen.getByTestId("varco3d-operation-readout").textContent).toBe("task:GENERATE_TEXTURED_MESH");
    fireEvent.change(screen.getByTestId("varco3d-preparation-select"), {
      target: { value: "diorama_school_hallway:REMESH:quad" },
    });
    expect(screen.getByTestId("varco3d-preparation-readout").textContent).toMatch(/REMESH.*quad/u);
    fireEvent.change(screen.getByTestId("varco3d-preparation-select"), {
      target: { value: "diorama_school_hallway:PBR" },
    });
    expect(screen.getByTestId("varco3d-preparation-readout").textContent).toContain("PBR");
    for (const panel of [catalog, screen.getByTestId("varco3d-details-vibe-pipeline-canonical")]) {
      expect(panel.innerHTML).not.toMatch(/\/api\/objects|https?:|sha256|\.glb|CC[-_]BY|\d+pt|리깅 완료|무료|작업 완료|[a-f0-9]{8}-[a-f0-9-]{27}/iu);
    }
    fireEvent.click(screen.getByTestId("varco3d-prop-toggle-prop_cafe_table_set"));
    expect(screen.getByTestId("varco3d-diorama-plan-readout").textContent).toContain("㎡");

    // Full Platform 25-module REA Deck: ExpMap decal, 4-limb IK, magnetic snap, Universal Agent, DCC plugins, tRPC
    expect(screen.getByTestId("varco3d-details-full-platform-rea-deck")).toBeTruthy();
    expect(screen.getByTestId("varco3d-weight-ramp-gradient-bar")).toBeTruthy();
    expect(screen.getByTestId("varco3d-decal-ik-readout").textContent).toContain("left-arm");
    expect(screen.getByTestId("varco3d-snap-tidy-agent-readout").textContent).toContain("100px");
    fireEvent.click(screen.getByTestId("varco3d-universal-agent-multiview-toggle"));
    expect(screen.getByTestId("varco3d-snap-tidy-agent-readout").textContent).toContain(
      "single-image 3D generation only",
    );
    fireEvent.change(screen.getByTestId("varco3d-official-dcc-plugin-select"), {
      target: { value: "unreal" },
    });
    expect(screen.getByTestId("varco3d-dcc-plugin-download-readout").textContent).toContain(
      "VARCO3DPlugin-1.1.1-Win64-UE5.8.zip",
    );
    expect(screen.getByTestId("varco3d-external-api-trpc-readout").textContent).toContain("141");
  });

  it("부품 선택으로 원고를 바꾸지 않고 적용 버튼에서만 인형의 체형과 포즈를 넘긴다", () => {
    const apply = vi.fn();
    render(<StudioAsset3dInspectorWorkbench onApplyMannequinBodySliders={apply} />);
    const catalog = screen.getByTestId("varco3d-details-character-lab-diorama");
    expect(catalog.textContent).toContain("사용 권한은 확인되지 않았어요");
    fireEvent.click(screen.getByTestId("varco3d-charlab-wig-charlab_wig_male_wolfcut"));
    fireEvent.click(screen.getByTestId("varco3d-charlab-weapon-murim"));
    fireEvent.change(screen.getByTestId("varco3d-retargeted-motion-select"), {
      target: { value: "char_student_council_president:sprint" },
    });
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("varco3d-apply-archetype-motion-to-mannequin"));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ headCount: 8.5 }), {
      posePresetId: "running", archetypeLabelKo: "로판 악녀 황후 여주인공", motionLabelKo: "전력 질주 스프린트",
    });
    expect(JSON.stringify(apply.mock.calls)).not.toMatch(/taskId|referenceImagePath|sha256|\.glb|commercialUse/iu);
  });
});
