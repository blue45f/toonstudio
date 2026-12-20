// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Group, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dEnvironmentCameraButton } from "./StudioBg3dEnvironmentCameraButton";
import { getStudioBg3dEnvironmentAsset, STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1, STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { frameStudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-camera";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

afterEach(cleanup);
const coast = getStudioBg3dEnvironmentAsset("ts-bg3d-coastal_signal_station-v1")!;
const camera: StudioBg3dCameraSettings = {
  position: [11, 6, 9], target: [0, 1, 0], up: [0, 1, 0], projection: "perspective",
  fovDegrees: 53, nearClip: .05, zoom: 1.3, lensShift: [.1, 0],
};
const button = () => screen.getByRole("button", { name: "선택한 공간의 추천 구도 적용" });
function controls() {
  const model = new Group(), source = new Group();
  return {
    assetHash: coast.sha256, readView: () => camera, readInstance: () => model, readSource: () => source,
    isCaptureActive: () => false, onCommit: vi.fn(() => true), onError: vi.fn(),
  };
}

describe("환경 에셋에 저장된 카메라 구도", () => {
  it("선택만으로는 카메라를 건드리지 않고 클릭 한 번을 기존 카메라 히스토리에 맡긴다", () => {
    const props = controls();
    const { rerender } = render(<StudioBg3dEnvironmentCameraButton {...props} assetHash="sha256:missing" />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<StudioBg3dEnvironmentCameraButton {...props} />);
    expect(props.onCommit).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(camera, expect.objectContaining({
      position: coast.camera.position, target: coast.camera.target, fovDegrees: 39, zoom: 1, lensShift: [0, 0],
    }));
    expect(camera.fovDegrees).toBe(53);
  });

  it.each([
    ["botanical_glasshouse-v1", "모종 작업대", [-0.7, 2.17, 2.34], [-2.19, 1.47, 0.54], 37],
    ["coastal_signal_station-v1", "부두 난간", [3.28, 2.52, 4.28], [1.11, 1.15, 1.36], 40],
    ["botanical_illustration_room-v1", "표본 작업대", [0.23, 1.8, 0.83], [-0.61, 1.054, -0.2], 30],
    ["harbor_boat_repair_shed-v1", "선체 이음부", [2.57, 1.93, 2.91], [0.62, 0.9, 0.18], 38],
    ["fantasy_ruin_courtyard-v6", "룬 분수", [14.7, 11.2, 16.5], [0.215, 2.237, 0.241], 17.6],
    ["korean_school_rooftop-v6", "옥상 급수탱크", [18, 12, 18.5], [7.234, 2.729, 2.081], 18.4],
  ] as const)("%s 세부 구도를 명시적으로 골라야 Blender의 촬영 지점으로 이동한다", (id, subject, position, target, fovDegrees) => {
    const asset = getStudioBg3dEnvironmentAsset(`ts-bg3d-${id}`)!;
    const props = { ...controls(), assetHash: asset.sha256 };
    render(<StudioBg3dEnvironmentCameraButton {...props} />);
    expect(props.onCommit).not.toHaveBeenCalled();
    const detail = screen.getByRole("button", { name: `세부 구도 적용 · ${subject}` });
    expect(detail.textContent).toContain(subject);
    fireEvent.click(detail);
    expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(camera, expect.objectContaining({ position, target, fovDegrees }));
  });

  it("퇴역한 Tripo 교문(mcp-v1)은 자체 제작 교문으로 바뀌어 다른 메시의 세부 구도를 쓰지 않는다", () => {
    const asset = getStudioBg3dEnvironmentAsset("ts-bg3d-webtoon_school_gate_module-mcp-v1")!;
    expect(asset.id).toBe("ts-bg3d-webtoon_school_gate_module-authored-v1");
    expect(asset.provenance.license).toBe("CC0-1.0");
    expect(asset.detailCamera).toBeUndefined();
    const props = { ...controls(), assetHash: asset.sha256 };
    render(<StudioBg3dEnvironmentCameraButton {...props} />);
    expect(screen.getAllByRole("button")).toEqual([button()]);
  });

  it("별도 세부 구도가 없는 기존 장소는 원래 추천 구도만 제공한다", () => {
    const existing = STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(asset => !asset.detailCamera);
    // 새 원고에 배치 가능한 장소와 소품을 모두 대조한다. 이전 첨부와 자체 제작 대체 모델은 아래에서 따로 검증한다.
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS).toHaveLength(36);
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(asset => asset.detailCamera)
      .map(asset => [asset.fileName, asset.detailCamera?.subject.ko, asset.camera.fovDegrees, asset.detailCamera?.fovDegrees])
      .sort(([left], [right]) => String(left).localeCompare(String(right), "en"))).toEqual([
      ["botanical_glasshouse.glb", "모종 작업대", 39, 37],
      ["botanical_illustration_room.glb", "표본 작업대", 37, 30],
      ["classroom_art_studio.glb", "이젤 사이", 44, 38],
      ["coastal_signal_station.glb", "부두 난간", 39, 40],
      ["fantasy_alchemist_workshop_library.glb", "물약 진열대", 46, 32.7],
      ["fantasy_ruin_courtyard.glb", "룬 분수", 44, 17.6],
      ["hangang_riverside_pavilion.glb", "쉼터 벤치와 물결 처마", 34, 44],
      ["hanok_market_courtyard.glb", "등불 아래 마당", 46, 43],
      ["harbor_boat_repair_shed.glb", "선체 이음부", 40, 38],
      ["hospital_emergency_nurse_station.glb", "응급실 접수대", 46, 42.6],
      ["korean_convenience_store_night.glb", "음료 냉장고 앞", 43, 38.2],
      ["kr_atelier_cafe_interior.glb", "에스프레소 바 주문 35mm", 74, 54],
      ["kr_highschool_classroom_corridor.glb", "교실 정면 칠판 시점", 55, 58],
      ["kr_modern_apartment_living.glb", "소파 대화 35mm", 65, 54],
      ["kr_school_rooftop_hero.glb", "펜스 옆 투샷 35mm", 73, 54],
      ["kr_seoul_alley_street_hero.glb", "가로등 대치 35mm", 73, 54],
      ["rofan_imperial_palace_hall_balcony.glb", "발코니 대화 구도", 65, 60],
      ["scifi_command_corridor.glb", "지휘실 중앙 통로", 44, 44.6],
      ["seoul_subway_platform.glb", "승강장 대기석", 38, 37.5],
      ["stylized_cafe_interior.glb", "카페 카운터", 44, 36.6],
      ["urban_neon_alley.glb", "벽돌 골목", 44, 44.6],
    ]);
    expect(existing).toHaveLength(15);
    const props = controls();
    const { rerender } = render(<StudioBg3dEnvironmentCameraButton {...props} assetHash={existing[0]!.sha256} />);
    for (const asset of existing) {
      rerender(<StudioBg3dEnvironmentCameraButton {...props} assetHash={asset.sha256} />);
      expect(screen.getAllByRole("button")).toEqual([button()]);
    }
  });

  it.each([...STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1])(
    "이전 원고나 대체 장소 $id는 실제로 첨부된 GLB의 추천 카메라를 연다", (asset) => {
      const props = controls();
      render(<StudioBg3dEnvironmentCameraButton {...props} assetHash={asset.sha256} />);
      expect(screen.getAllByRole("button")).toEqual([button()]);
      fireEvent.click(button());
      expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(camera, expect.objectContaining({
        position: asset.camera.position, target: asset.camera.target, fovDegrees: asset.camera.fovDegrees,
      }));
    },
  );

  it("상위 계층 회전·위치, 비균일 모델 크기와 로더의 GLB 정규화를 실제 렌더 좌표와 일치시킨다", () => {
    const parent = new Group(), placed = new Group(), source = new Group();
    parent.position.set(1, 3, -7); parent.rotation.z = .2;
    placed.position.set(4, 2, -3); placed.rotation.y = Math.PI / 3; placed.scale.set(2, .5, 3);
    source.scale.setScalar(.25); source.position.set(0, -.3, 0);
    parent.add(placed);
    const actual = frameStudioBg3dEnvironmentCamera(coast.camera, camera, placed, source)!;
    const renderRoot = source.clone(); placed.add(renderRoot);
    const world = (point: readonly [number, number, number]) => renderRoot.localToWorld(new Vector3(...point)).toArray();
    const target = world(coast.camera.target), position = world(coast.camera.position);
    expect(actual.position).toEqual(position); expect(actual.target).toEqual(target);
    const direction = new Vector3(...target).sub(new Vector3(...position)).normalize();
    expect(new Vector3(...actual.up!).dot(direction)).toBeCloseTo(0, 10);
    const ortho = frameStudioBg3dEnvironmentCamera(coast.camera, { ...camera, projection: "orthographic" }, placed, source)!;
    expect(ortho.projection).toBe("orthographic");
    expect(ortho.orthographicHeight).toBeCloseTo(2 * new Vector3(...position).distanceTo(new Vector3(...target)) * Math.tan(39 * Math.PI / 360));
  });

  it("복원·캡처 중이거나 표시할 모델 좌표가 없으면 원고와 히스토리를 유지한다", () => {
    const props = controls();
    const { rerender } = render(<StudioBg3dEnvironmentCameraButton {...props} blockedReason="복원 중" />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("button", { name: "세부 구도 적용 · 부두 난간" }));
    rerender(<StudioBg3dEnvironmentCameraButton {...props} isCaptureActive={() => true} />);
    fireEvent.click(button());
    rerender(<StudioBg3dEnvironmentCameraButton {...props} readSource={() => undefined} />);
    fireEvent.click(button());
    expect(props.onError).toHaveBeenCalledOnce();
    expect(props.onCommit).not.toHaveBeenCalled();
    const singular = new Group(); singular.scale.y = 0;
    expect(frameStudioBg3dEnvironmentCamera(coast.camera, camera, singular, new Group())).toBeNull();
  });
});
