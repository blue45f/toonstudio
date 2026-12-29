// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { poserTestHost, type PoserTestPorts } from "./studio-vrm-poser-host.test-fixture";
import { SCENE_PROPS, SCENE_PROP_RENDERABLE_IDS } from "./studio-vrm-procedural-scene-props";
import { STUDIO_VRM_PROP_VISUAL_QUARANTINE } from "./studio-vrm-prop-quality-policy";
import { DEFAULT_VRM_PROP_RIG_METRICS } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";
import { StudioVrmPoserPanelBodyD } from "./StudioVrmPoserPanelBodyD";
import { StudioVrmPropPanel } from "./StudioVrmPropPanel";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

const trackingOptions = { mirrorMode: true, gazeLock: false, fingerTracking: false, sensitivity: 1, smoothing: 0.5 };
const panel = (tab: "face" | "props", ports: PoserTestPorts) => <StudioVrmPoserPanelBodyD h={poserTestHost({
  vrm: {}, hideOnTab: (id: string) => id !== tab, springJointCount: 0, activeProps: [], propAttachments: {}, selectedPropId: null,
  webcamActive: false, videoRef: { current: null }, trackingOptions, ...ports,
})} />;
const renderPanel = (tab: "face" | "props", ports: PoserTestPorts = {}) => render(panel(tab, ports));

/** 이 구역에서 보이는 카드. 손에 쥐는 소품과 겹치는 아이템은 소품 부착 구역에만 있다. */
const shownProps = SCENE_PROPS.filter(({ id, category }) =>
  SCENE_PROP_RENDERABLE_IDS.has(id) && !(category === "item" && propDefById(id)));

describe("주변 장면 오브젝트의 언어", () => {
  it("한국어는 표의 이름을 그대로 쓰고, 영어에서는 카드와 편집 칸에 한글이 남지 않는다", () => {
    const { container } = renderPanel("props", { activeProps: ["heartProp"], selectedPropId: "heartProp" });
    for (const { id, label } of shownProps) {
      expect(screen.getByRole("button", { name: `${label} ${id === "heartProp" ? "편집" : "추가"}`, hidden: true })).toBeTruthy();
    }
    expect(screen.getByText("하트 장착 및 위치 설정")).toBeTruthy();
    expect(screen.getByLabelText("장착 부위 (Bone)").querySelector("option")?.textContent).toBe("없음 (3D 월드 좌표 배치)");
    expect(screen.getByLabelText("앞/뒤: 0°")).toBeTruthy();

    setTestLanguage("en");
    expect(hangulTexts(container)).toEqual([]);
    expect(screen.getByRole("button", { name: "Edit Heart", hidden: true })).toBeTruthy();
    expect(screen.getByText("Heart placement")).toBeTruthy();
  });
});

describe("웹캠 얼굴 추적의 언어", () => {
  it.each<[string, PoserTestPorts]>([
    ["시작 전", {}],
    ["카메라 동의", { showConsent: true }],
    ["카메라 오류", { webcamError: "Camera error", webcamErrorStage: "camera" }],
    ["추적 중", { webcamActive: true, faceDetected: true, calibrated: true, calibrationPersistenceStatus: "sqlite" }],
  ])("%s 화면이 영어에서 한글을 남기지 않는다", (_state, ports) => {
    const { container } = renderPanel("face", ports);
    expect(hangulTexts(container)).not.toEqual([]);
    setTestLanguage("en");
    expect(hangulTexts(container)).toEqual([]);
  });

  it("사이트 권한을 다시 확인하거나 카메라 없이 포즈로 이동할 수 있다", () => {
    vi.stubGlobal("isSecureContext", true);
    const handlePanelTabChange = vi.fn();
    const recheckCameraPermission = vi.fn();
    const { container } = renderPanel("face", { browserPermissionState: "denied", handlePanelTabChange, recheckCameraPermission });
    expect(screen.getByText("카메라 권한 차단됨")).toBeTruthy();
    expect(screen.getByText(/카메라 사용이 차단됐어요/).textContent).toContain("브라우저의 사이트 설정");
    fireEvent.click(screen.getByRole("button", { name: "권한 상태 재확인" }));
    expect(recheckCameraPermission).toHaveBeenCalledTimes(1);
    expect(handlePanelTabChange).not.toHaveBeenCalled();
    setTestLanguage("en");
    expect(screen.getByText("Camera permission blocked")).toBeTruthy();
    expect(screen.getByText(/Camera access is blocked/).textContent).toContain("site settings");
    expect(container.textContent).not.toMatch(/macOS|localhost|F5/);
    expect(hangulTexts(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Use pose presets without a webcam" }));
    expect(handlePanelTabChange).toHaveBeenCalledWith("pose");
  });

  it("연결 자체가 안전하지 않으면 권한을 다시 요청하지 않는다", () => {
    vi.stubGlobal("isSecureContext", false);
    renderPanel("face", { browserPermissionState: "denied" });
    setTestLanguage("en");
    expect(screen.getByText("Secure connection required (camera disabled)")).toBeTruthy();
    expect(screen.getByText(/The camera needs a secure connection/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recheck permission" })).toBeNull();
    expect(screen.getByRole("button", { name: "Use pose presets without a webcam" })).toBeTruthy();
  });

  it("오류에서 권한만 다시 확인하면 영상을 시작하지 않는다", () => {
    const setWebcamActive = vi.fn();
    const setWebcamError = vi.fn();
    const setWebcamErrorStage = vi.fn();
    const recheckCameraPermission = vi.fn();
    renderPanel("face", {
      webcamError: "Camera error", webcamErrorStage: "camera", setWebcamActive,
      recheckCameraPermission, setWebcamError, setWebcamErrorStage,
    });
    fireEvent.click(screen.getByRole("button", { name: "권한 상태 재확인" }));
    expect(recheckCameraPermission).toHaveBeenCalledTimes(1);
    expect(setWebcamError).toHaveBeenCalledWith(null);
    expect(setWebcamErrorStage).toHaveBeenCalledWith(null);
    expect(setWebcamActive).not.toHaveBeenCalled();
  });

  it("추적 옵션의 글이 체크박스의 이름이 된다", () => {
    const setTrackingOptions = vi.fn();
    renderPanel("face", { webcamActive: true, setTrackingOptions });
    for (const name of ["거울 모드 (좌우 반전)", "시선 고정 (정면 바라보기)", "손가락 추적 (재시작 시 적용)"]) {
      fireEvent.click(screen.getByLabelText(name));
    }
    expect(setTrackingOptions).toHaveBeenCalledTimes(3);
  });

  it("고급 편집기에서 카메라 준비를 취소할 수 있다", () => {
    const setWebcamActive = vi.fn();
    renderPanel("face", { webcamActive: true, webcamLoading: true, setWebcamActive });
    const cancel = screen.getByRole("button", { name: "카메라 준비 취소" });
    setTestLanguage("en");
    expect(screen.getByRole("button", { name: "Cancel camera setup" })).toBe(cancel);
    fireEvent.click(cancel);
    expect(setWebcamActive).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each(["모델 제거", "기본 편집으로 복귀"])("고급 탭 변경은 추적을 유지하고 %s 시에는 중지한다", (action) => {
    const ports = { vrm: {}, webcamActive: true, setWebcamActive: vi.fn(), setShowConsent: vi.fn() };
    const { rerender, unmount } = renderPanel("face", ports);
    rerender(panel("props", ports));
    expect(ports.setWebcamActive).not.toHaveBeenCalled();
    if (action === "모델 제거") rerender(panel("props", { ...ports, vrm: null }));
    else unmount();
    expect(ports.setWebcamActive).toHaveBeenCalledExactlyOnceWith(false);
    expect(ports.setShowConsent).toHaveBeenCalledExactlyOnceWith(false);
  });
});

it.each([
  ["sword", "An early bar-shaped sword"],
  ["blender_potted_monstera", "The monstera leaves float"],
  ["blender_ramen_bowl", "The red rim stands upright"],
])("저장한 %s의 품질 안내와 사유를 고른 언어로 보여 준다", (id, reason) => {
  const item = createPropInstance(id, `saved-${id}`);
  if (!item) throw new Error("테스트 소품을 만들지 못했어요.");
  render(<StudioVrmPropPanel vrmReady rigMetrics={DEFAULT_VRM_PROP_RIG_METRICS} items={[item]} selectedUid={item.uid}
    onSelect={vi.fn()} onAdd={vi.fn()} onUpdate={vi.fn()} onRemove={vi.fn()} onClear={vi.fn()} />);
  expect(screen.getByRole("note", { name: "소품 품질 안내" }).textContent).toBe(
    `품질 개선 대기 소품이에요. 기존 장면의 부착과 편집은 유지되지만 새로 추가할 수 없어요. ${STUDIO_VRM_PROP_VISUAL_QUARANTINE[id]}`,
  );
  setTestLanguage("en");
  const note = screen.getByRole("note", { name: "Prop quality" });
  expect(note.textContent).toContain(reason);
  expect(hangulTexts(note)).toEqual([]);
});
