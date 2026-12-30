// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioClipStudioUnifiedUxPanel } from "../StudioIllustrationUnifiedUxPanel";

afterEach(cleanup);

describe("StudioClipStudioUnifiedUxPanel", () => {
  it("renders command bar items, workspace selector, and resolves modifier keys (.tomd/.spws)", () => {
    const onExecuteCommandBarItem = vi.fn();
    render(
      <StudioClipStudioUnifiedUxPanel
        onExecuteCommandBarItem={onExecuteCommandBarItem}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: "그리기 도구",
      }),
    ).toBeTruthy();

    const psdButton = screen.getByRole("button", {
      name: ".psd(Photoshop 문서)로 저장",
    });
    fireEvent.click(psdButton);
    expect(onExecuteCommandBarItem).toHaveBeenCalledWith(
      "3D617F46-7D99-44b2-80C1-2BEF6F9EBE33",
    );

    const spaceCheckbox = screen.getByRole("checkbox", { name: "Space" });
    fireEvent.click(spaceCheckbox);

    const readout = screen.getByTestId("csp-modifier-resolution-readout");
    expect(readout.textContent).toContain("손바닥");
    expect(readout.textContent).toContain("flags=8");
  });

  it("타일에서 색을 골라도 팔레트에 올리기 전에는 붓에 새 물감이 묻지 않는다", () => {
    const onSelectColorHex = vi.fn();
    render(
      <StudioClipStudioUnifiedUxPanel
        initialTab="color_palettes"
        onSelectColorHex={onSelectColorHex}
      />,
    );

    const blend = screen.getByRole("button", { name: /붓에 남은 색 섞기/ });
    expect(blend.hasAttribute("disabled")).toBe(true);
    fireEvent.click(blend);
    expect(onSelectColorHex).not.toHaveBeenCalled();

    const intermediateSwatch = screen.getByRole("button", {
      name: /^중간색 타일 13 /i,
    });
    fireEvent.click(intermediateSwatch);
    expect(onSelectColorHex).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: /^근사색 타일 / })).toHaveLength(25);
    expect(blend.hasAttribute("disabled")).toBe(true);
    expect(blend.textContent).toContain("#8F68A8");
    expect(screen.getByRole("button", { name: /섞은 색 쓰기/ }).textContent).toContain("#8F68A8");
  });

  it("붓에 남은 물감으로 연속 혼합하고 사용을 눌렀을 때만 섞은 색을 넘긴다", () => {
    const onSelectColorHex = vi.fn();
    render(<StudioClipStudioUnifiedUxPanel initialTab="color_palettes" onSelectColorHex={onSelectColorHex} />);
    const add = screen.getByRole("button", { name: /선택한 색 올리기/ });
    const blend = screen.getByRole("button", { name: /붓에 남은 색 섞기/ });
    const pick = screen.getByRole("button", { name: /섞은 색 쓰기/ });

    fireEvent.click(add);
    expect(blend.hasAttribute("disabled")).toBe(false);
    expect(blend.textContent).toContain("#DD4873");
    expect(pick.textContent).toContain("#C95181");
    expect(onSelectColorHex).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^중간색 타일 5 / }));
    expect(add.textContent).toContain("#2EC4B6");
    expect(onSelectColorHex).toHaveBeenCalledTimes(1);
    fireEvent.click(blend);
    expect(blend.textContent).toContain("#D74B77");
    expect(pick.textContent).toContain("#CC507F");
    fireEvent.click(blend);
    expect(pick.textContent).toContain("#CE4F7E");
    expect(onSelectColorHex).toHaveBeenCalledTimes(1);

    fireEvent.click(pick);
    expect(onSelectColorHex).toHaveBeenCalledTimes(2);
    expect(onSelectColorHex).toHaveBeenLastCalledWith("#ce4f7e");
    expect(add.textContent).toContain("#CE4F7E");
    expect(blend.textContent).toContain("#D44C79");
  });

  it("탭을 오가도 혼합 색을 유지하고 선택한 색으로 다시 시작할 때는 브러시를 건드리지 않는다", () => {
    const pick = vi.fn();
    render(<StudioClipStudioUnifiedUxPanel initialTab="color_palettes" onSelectColorHex={pick} />);
    const tab = screen.getByRole("tab", { name: "색 섞기" });
    expect(screen.getAllByRole("tab")).toHaveLength(9);
    fireEvent.click(screen.getByRole("button", { name: /선택한 색 올리기/ }));
    fireEvent.keyDown(tab, { key: "ArrowRight" });
    const brushTab = screen.getByRole("tab", { name: "붓과 손" });
    expect(document.activeElement).toBe(brushTab);
    expect(brushTab.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(brushTab, { key: "Home" });
    expect(document.activeElement).toBe(tab);
    expect(screen.getByRole("button", { name: /섞은 색 쓰기/ }).textContent).toContain("#C95181");
    fireEvent.click(screen.getByRole("button", { name: "선택한 색으로 시작" }));
    expect(screen.getByRole("button", { name: /섞은 색 쓰기/ }).textContent).toContain("#FF3B5C");
    expect(screen.getByRole("button", { name: /붓에 남은 색 섞기/ }).hasAttribute("disabled")).toBe(true);
    expect(pick).not.toHaveBeenCalled();
  });

  it("물감을 연달아 더해도 섞은 색을 쓸 때까지 원래 색은 그대로다", () => {
    const pick = vi.fn();
    render(<StudioClipStudioUnifiedUxPanel initialTab="color_palettes" brushColorHex="#111827" onSelectColorHex={pick} />);
    const apply = screen.getByRole("button", { name: /섞은 색 쓰기/ });
    fireEvent.click(screen.getByRole("button", { name: "청록 물감 더하기" }));
    const teal = apply.textContent;
    expect(teal).not.toContain("#111827");
    fireEvent.click(screen.getByRole("button", { name: "흰색 물감 더하기" }));
    expect(apply.textContent).not.toBe(teal);
    expect(screen.getByRole("button", { name: /선택한 색 올리기/ }).textContent).toContain("#111827");
    expect(pick).not.toHaveBeenCalled();
    fireEvent.click(apply);
    expect(pick).toHaveBeenCalledOnce();
    expect(apply.textContent).toContain(pick.mock.calls[0]![0].toUpperCase());
  });

  it("applies BrushPreset.bfps 14 shapes and interpolates 3D hand setup pose pad", () => {
    const onSelectBrushShapePreset = vi.fn();
    render(
      <StudioClipStudioUnifiedUxPanel
        initialTab="brush_3d_hand"
        onSelectBrushShapePreset={onSelectBrushShapePreset}
      />,
    );

    const dottedBtn = screen.getByRole("button", { name: "점선" });
    fireEvent.click(dottedBtn);
    expect(onSelectBrushShapePreset).toHaveBeenCalledWith("dotted_line");

    const strokeReadout = screen.getByTestId("csp-bfps-stroke-readout");
    expect(strokeReadout.textContent).toContain("점선");
    expect(strokeReadout.textContent).toContain("30.00px");

    const handSideBtn = screen.getByRole("button", { name: /손 방향:/ });
    fireEvent.click(handSideBtn);

    const handReadout = screen.getByTestId("csp-hand-pose-readout");
    expect(handReadout.textContent).toContain("보간 본 수: 15개");
    expect(handReadout.textContent).toContain("right");
  });

  it("displays ICC CMYK soft proof metrics, audio lip-sync cues, and hanuke gap detection", () => {
    render(<StudioClipStudioUnifiedUxPanel initialTab="icc_audio_ailia" />);

    expect(screen.getByTestId("csp-icc-proof-readout").textContent).toContain(
      "최대 ΔE:",
    );
    expect(screen.getByText(/Frame #0/)).toBeTruthy();
    expect(screen.getByTestId("csp-hanuke-readout").textContent).toContain(
      "감지된 미채움 미세 틈새(hanuke) 픽셀:",
    );
  });

  it("renders PW* composite controls, PWGLCalcVividColor 3D toon shader, .fto fonts, and MENUv3 Bento launcher", () => {
    const onLaunchBentoItem = vi.fn();
    render(
      <StudioClipStudioUnifiedUxPanel
        initialTab="pwui_bento_3d_toon"
        onLaunchBentoItem={onLaunchBentoItem}
      />,
    );

    expect(screen.getByTestId("csp-pwgl-vivid-readout").textContent).toContain(
      "양자화 명도: 0.35",
    );
    expect(screen.getByTestId("csp-fto-pwui-readout").textContent).toContain(
      "IwaAntStd-Bd",
    );
    expect(screen.getByTestId("csp-fto-pwui-readout").textContent).toContain(
      "위젯 클래스: 27종",
    );

    const fanzineBentoBtn = screen.getByRole("button", {
      name: /동인지 만들기/,
    });
    fireEvent.click(fanzineBentoBtn);
    expect(onLaunchBentoItem).toHaveBeenCalledWith(
      "fanzine",
      "start_fanzine_index.html",
    );
  });

  it("renders .cs3o 3D head/hand objects, PWGLisfoilstamptex foil-stamp shader, .spws 870/258 shortcuts, WKBridge _TellBoard, and Parapara flipbook", () => {
    render(
      <StudioClipStudioUnifiedUxPanel initialTab="cs3o_foil_shortcuts_wkbridge" />,
    );

    expect(screen.getByTestId("csp-cs3o-rig-readout").textContent).toContain(
      "dessindoll_head_ver1.cs3o",
    );
    expect(screen.getByTestId("csp-cs3o-rig-readout").textContent).toContain(
      "전신 본: 67개",
    );
    expect(screen.getByTestId("csp-foil-shadeds-readout").textContent).toContain(
      "금박 페더 알파:",
    );

    fireEvent.click(screen.getByRole("button", { name: "WKBridge jump (ASSETS)" }));
    fireEvent.click(screen.getByRole("button", { name: /Parapara 페이지 넘김/ }));

    const wkReadout = screen.getByTestId("csp-shortcuts-wkbridge-readout");
    expect(wkReadout.textContent).toContain("https://assets.clip-studio.com/ko-kr");
    expect(wkReadout.textContent).toContain("PWPiece 아틀라스 8종");
  });

  it("renders LipPreview QuickLook (.clip/.lip), TGTosPlugIn (.tos), scan.app binarization, libskshaper vertical manga layout, and all 32 FilterPlugIns", () => {
    render(
      <StudioClipStudioUnifiedUxPanel initialTab="lippreview_scan_skshaper_filters" />,
    );

    expect(screen.getByTestId("csp-lippreview-tos-readout").textContent).toContain(
      "clip_csfchunk",
    );
    expect(screen.getByTestId("csp-lippreview-tos-readout").textContent).toContain(
      "Speckled 1",
    );

    const skReadout = screen.getByTestId("csp-scan-skshaper-readout");
    expect(skReadout.textContent).toContain("TCY 2개");
    expect(skReadout.textContent).toContain("루비 1개");

    const filterReadout = screen.getByTestId("csp-all-32-filters-readout");
    expect(filterReadout.textContent).toContain("TPPFilmCameraStyle");
    expect(filterReadout.textContent).toContain("총 바이너리: 143개 / 필터 32종");
  });

  it("renders TGCxsPlugIn vector intersection cutter/thinning (.cxs), CertMdul ICC PCS steps, Companion Mode (G#1:2022.12), and AI Disturbance filter", () => {
    render(
      <StudioClipStudioUnifiedUxPanel initialTab="tgcxs_certmdul_mobile_companion" />,
    );

    const tgcxsReadout = screen.getByTestId("csp-tgcxs-readout");
    expect(tgcxsReadout.textContent).toContain("CSVec4Cut 결과: 입력 3선 → 출력 4선");
    expect(tgcxsReadout.textContent).toContain("ComicStudio-PGA");

    fireEvent.click(screen.getByTestId("csp-vec4-cut-mode-whole_line"));
    expect(screen.getByTestId("csp-tgcxs-readout").textContent).toContain("출력 2선");

    const certReadout = screen.getByTestId("csp-certmdul-pcs-readout");
    expect(certReadout.textContent).toContain("CIccPcsStepLabToXYZ");
    expect(certReadout.textContent).toContain("MRU HIT");

    fireEvent.click(screen.getByTestId("csp-companion-tab-WebtoonPreview"));
    fireEvent.click(screen.getByTestId("csp-companion-nav-ZoomIn"));
    const companionReadout = screen.getByTestId("csp-companion-ai-readout");
    expect(companionReadout.textContent).toContain("G#1:2022.12");
    expect(companionReadout.textContent).toContain("WebtoonPreview");
    expect(companionReadout.textContent).toContain("배율 125%");
    expect(companionReadout.textContent).toContain("PWTimeLapseAiDisturbanceFilter");
  });

  it("renders URML* Machine Learning, Puppet Warp ARAP, Layer Comp, 2D Cel Animation, .cmc 3D Bookbinding Flatplan, Dual-Brush LMS Mix, and PWRokuLib 61 modules", () => {
    render(
      <StudioClipStudioUnifiedUxPanel initialTab="urml_puppet_story_anim_roku" />,
    );

    expect(screen.getByTestId("csp-urml-hand-readout").textContent).toContain(
      "21관절 키포인트: 21개",
    );
    expect(screen.getByTestId("csp-puppet-layercomp-readout").textContent).toContain(
      "Comp_NightVariant",
    );
    expect(screen.getByTestId("csp-anim-story-readout").textContent).toContain(
      "어니언스킨: 4장",
    );
    expect(screen.getByTestId("csp-dualbrush-roku-readout").textContent).toContain(
      "클라우드 동기화: 4채널",
    );
  });
});
