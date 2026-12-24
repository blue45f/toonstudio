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
const renderPanel = (tab: "face" | "props", ports: PoserTestPorts = {}) => render(<StudioVrmPoserPanelBodyD h={poserTestHost({
  vrm: {}, hideOnTab: (id: string) => id !== tab, springJointCount: 0, activeProps: [], propAttachments: {}, selectedPropId: null,
  webcamActive: false, videoRef: { current: null }, trackingOptions, ...ports,
})} />);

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

  it("카메라가 막히면 두 단계 안내를 고른 언어로 이어 읽을 수 있다", () => {
    vi.stubGlobal("isSecureContext", true);
    const { container } = renderPanel("face", { browserPermissionState: "denied" });
    const steps = () => [...container.querySelectorAll("ol li")].map((step) => step.textContent);
    expect(steps()).toEqual([
      "이 사이트 정확한 주소(https://www.toonstudio.cloud) 에서 브라우저 '자물쇠' → 카메라 '허용' (localhost와 별개)",
      "macOS 시스템: 시스템 설정 → 개인정보 보호 및 보안 → 카메라 → 브라우저 앱 스위치 켜기",
      "설정 바꾼 후 브라우저 완전 종료 → 재시작 → 이 페이지 F5",
    ]);
    setTestLanguage("en");
    expect(steps().slice(0, 2)).toEqual([
      "At this site’s exact address (https://www.toonstudio.cloud), open the browser’s padlock menu → set Camera to “Allow” (separate from localhost)",
      "On macOS: System Settings → Privacy & Security → Camera → switch your browser on",
    ]);
    expect(hangulTexts(container)).toEqual([]);
  });

  it("추적 옵션의 글이 체크박스의 이름이 된다", () => {
    const setTrackingOptions = vi.fn();
    renderPanel("face", { webcamActive: true, setTrackingOptions });
    for (const name of ["거울 모드 (좌우 반전)", "시선 고정 (정면 바라보기)", "손가락 추적 (재시작 시 적용)"]) {
      fireEvent.click(screen.getByLabelText(name));
    }
    expect(setTrackingOptions).toHaveBeenCalledTimes(3);
  });
});

it("품질 개선 대기 소품의 안내와 사유를 고른 언어로 보여 준다", () => {
  const item = createPropInstance("sword", "saved-sword");
  if (!item) throw new Error("테스트 소품을 만들지 못했어요.");
  render(<StudioVrmPropPanel vrmReady rigMetrics={DEFAULT_VRM_PROP_RIG_METRICS} items={[item]} selectedUid={item.uid}
    onSelect={vi.fn()} onAdd={vi.fn()} onUpdate={vi.fn()} onRemove={vi.fn()} onClear={vi.fn()} />);
  expect(screen.getByRole("note", { name: "소품 품질 안내" }).textContent).toBe(
    `품질 개선 대기 소품이에요. 기존 장면의 부착과 편집은 유지되지만 새로 추가할 수 없어요. ${STUDIO_VRM_PROP_VISUAL_QUARANTINE["sword"]}`,
  );
  setTestLanguage("en");
  const note = screen.getByRole("note", { name: "Prop quality" });
  expect(note.textContent).toContain("An early bar-shaped sword");
  expect(hangulTexts(note)).toEqual([]);
});
