// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Box3, BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dEnvironmentCameraButton } from "./StudioBg3dEnvironmentCameraButton";
import { getStudioBg3dEnvironmentAsset, STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1, STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { frameStudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-camera";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

afterEach(cleanup);
const coast = getStudioBg3dEnvironmentAsset("ts-bg3d-coastal_signal_station-v1")!;
const camera: StudioBg3dCameraSettings = {
  position: [11, 6, 9], target: [0, 1, 0], up: [0, 1, 0], projection: "perspective",
  fovDegrees: 53, nearClip: .05, zoom: 1.3, lensShift: [.1, 0],
};
const propButton = () => screen.getByRole("button", { name: "선택한 소품 전체 맞춤" });
const button = () => screen.getByRole("button", { name: "선택한 공간의 추천 구도 적용" });
function controls() {
  const model = new Group(), source = new Group();
  return {
    assetHash: coast.sha256, readFramingState: () => ({ view: camera, viewportAspect: 16 / 9 }), readInstance: () => model, readSource: () => source,
    isCaptureActive: () => false, onCommit: vi.fn<(before: StudioBg3dCameraSettings, next: StudioBg3dCameraSettings) => boolean>(() => true), onError: vi.fn(),
  };
}

describe("환경 에셋에 저장된 카메라 구도", () => {
  it("인물 안내에서는 넓은 컷 하나만 보여 주고 구도 변경에 성공한 뒤에만 접는다", () => {
    const props = controls();
    const onRevealCast = vi.fn();
    const controlsForCast = { ...props, onRevealCast };
    const { rerender } = render(<StudioBg3dEnvironmentCameraButton {...controlsForCast} blockedReason="구도 고정" />);
    const reveal = () => screen.getByRole("button", { name: "인물 구도로 보기" });
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(reveal()).toHaveProperty("disabled", true);
    fireEvent.click(reveal());
    rerender(<StudioBg3dEnvironmentCameraButton {...controlsForCast} isCaptureActive={() => true} />);
    fireEvent.click(reveal());
    expect(props.onCommit).not.toHaveBeenCalled();
    rerender(<StudioBg3dEnvironmentCameraButton {...controlsForCast} />);
    props.onCommit.mockReturnValueOnce(false);
    fireEvent.click(reveal());
    expect(onRevealCast).not.toHaveBeenCalled();
    fireEvent.click(reveal());
    expect(props.onCommit).toHaveBeenCalledWith(camera, expect.objectContaining({ position: coast.camera.position }));
    expect(onRevealCast).toHaveBeenCalledOnce();
  });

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
    ["coastal_signal_station-v1", "부두 난간", [3.9, 4.22, 4.38], [0.8, 2.21, 0.46], 40],
    ["hero-v1-rofan_imperial_palace_hall_balcony-desktop-material-restored", "발코니 대화 구도", [-8.75, 2.85, 6.1], [-5.62, 1.35, 1.85], 28],
    ["botanical_illustration_room-v1", "표본 작업대", [0.23, 1.8, 0.83], [-0.61, 1.054, -0.2], 30],
    ["harbor_boat_repair_shed-v1", "선체 이음부", [2.57, 1.93, 2.91], [0.62, 0.9, 0.18], 45],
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

  it("부두 세부 컷에 난간 기둥과 방파제 옆 구조환이 위아래 여백을 두고 함께 들어온다", () => {
    const props = controls();
    render(<StudioBg3dEnvironmentCameraButton {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "세부 구도 적용 · 부두 난간" }));
    const view = props.onCommit.mock.calls[0]?.[1];
    if (!view) throw new Error("부두 난간 세부 구도 누락");
    const lens = new PerspectiveCamera(view.fovDegrees, 16 / 9);
    lens.position.fromArray(view.position);
    lens.lookAt(...view.target);
    lens.updateMatrixWorld();
    // generate_coastal_signal_station.py의 난간 기둥 상단과 구조환 하단을 GLB 좌표로 투영한다.
    const post = new Vector3(-2.07, 2.7, 0.1).project(lens);
    const ring = new Vector3(1.295, 1.15 - 0.374, 0.25).project(lens);
    for (const point of [post, ring]) {
      expect(Math.abs(point.z)).toBeLessThan(1);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(0.9);
    }
    expect(post.y - ring.y).toBeGreaterThan(1);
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

  it("좁은 화면에서도 장소와 대화 버튼을 함께 둘 때 추천·세부 구도 이름을 유지한다", () => {
    const p = controls();
    render(<StudioBg3dEnvironmentCameraButton {...p} compact shortLabels />);
    expect(button().textContent).toBe("전체");
    const detail = screen.getByRole("button", { name: `세부 구도 적용 · ${coast.detailCamera!.subject.ko}` });
    expect(detail.textContent).toBe("세부");
    fireEvent.click(detail);
    expect(p.onCommit).toHaveBeenCalledOnce();
  });

  it("편집 가능한 장소 33곳에 세부 구도를 제공하고 소품 네 점은 전체 맞춤만 표시한다", () => {
    const existing = STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(asset => !asset.detailCamera);
    // 새 원고에 배치 가능한 장소와 소품을 모두 대조한다. 이전 첨부와 자체 제작 대체 모델은 아래에서 따로 검증한다.
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS).toHaveLength(37);
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(asset => asset.detailCamera)
      .map(asset => [asset.fileName, asset.detailCamera?.subject.ko, asset.camera.fovDegrees, asset.detailCamera?.fovDegrees])
      .sort(([left], [right]) => String(left).localeCompare(String(right), "en"))).toEqual([
      ["botanical_glasshouse.glb", "모종 작업대", 39, 37],
      ["botanical_illustration_room.glb", "표본 작업대", 37, 30],
      ["classroom_art_studio.glb", "이젤 사이", 44, 38],
      ["coastal_signal_station.glb", "부두 난간", 39, 40],
      ["fantasy_alchemist_workshop_library.glb", "물약 진열대", 46, 32.7],
      ["fantasy_ruin_courtyard.glb", "룬 분수", 44, 17.6],
      ["fashion_boutique.glb", "옷걸이 앞", 44, 35.9],
      ["hangang_riverside_pavilion.glb", "쉼터 벤치와 물결 처마", 34, 44],
      ["hanok_market_courtyard.glb", "등불 아래 마당", 46, 43],
      ["harbor_boat_repair_shed.glb", "선체 이음부", 40, 45],
      ["hospital_emergency_nurse_station.glb", "응급실 접수대", 46, 42.6],
      ["korean_convenience_store_night.glb", "음료 냉장고 앞", 43, 38.2],
      ["kr_atelier_cafe_interior.glb", "에스프레소 바 주문 35mm", 74, 54],
      ["kr_highschool_classroom_corridor.glb", "교실 정면 칠판 시점", 55, 58],
      ["kr_modern_apartment_living.glb", "소파 대화 35mm", 65, 54],
      ["kr_school_rooftop_hero.glb", "펜스 옆 투샷 35mm", 73, 54],
      ["kr_seoul_alley_street_hero.glb", "가로등 대치 35mm", 73, 54],
      ["police_interview_room.glb", "조사실 책상 옆", 44, 34.9],
      ["rofan_imperial_palace_hall_balcony.glb", "발코니 대화 구도", 65, 28],
      ["scifi_command_corridor.glb", "지휘실 중앙 통로", 44, 44.6],
      ["seoul_subway_platform.glb", "승강장 대기석", 38, 37.5],
      ["stylized_cafe_interior.glb", "카페 카운터", 44, 36.6],
      ["urban_neon_alley.glb", "벽돌 골목", 44, 44.6],
      ["webtoon_alley_food_cart.glb", "포장마차 앞", 56, 37.5],
      ["webtoon_apartment_lobby_module.glb", "현관문 앞", 50, 37.4],
      ["webtoon_convenience_store_fixture_cluster.glb", "매대 사이 통로", 57, 39.7],
      ["webtoon_hanok_courtyard_gate.glb", "처마 아래", 50, 39],
      ["webtoon_neighborhood_bus_stop.glb", "정류장 벤치 앞", 50, 31.4],
      ["webtoon_neighborhood_police_box.glb", "지구대 앞", 47.5, 39.6],
      ["webtoon_one_room_furniture_cluster.glb", "침대 옆 러그", 50, 37.8],
      ["webtoon_rooftop_stairwell_entry.glb", "옥상 출입문 앞", 50, 49],
      ["webtoon_rooftop_utility_platform.glb", "옥상 물탱크 아래", 52, 38.6],
      ["webtoon_street_prop_pack.glb", "거리 벤치 옆", 52, 37.3],
    ]);
    expect(existing).toHaveLength(4);
    expect(existing.every(asset => asset.kind === "prop")).toBe(true);
    const props = controls();
    const { rerender } = render(<StudioBg3dEnvironmentCameraButton {...props} assetHash={existing[0]!.sha256} />);
    for (const asset of existing) {
      rerender(<StudioBg3dEnvironmentCameraButton {...props} assetHash={asset.sha256} />);
      expect(screen.getAllByRole("button")).toEqual([asset.kind === "prop" ? propButton() : button()]);
    }
  });

  it.each([...STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1])(
    "이전 원고나 대체 장소 $id는 실제로 첨부된 GLB의 추천 카메라를 연다", (asset) => {
      const props = controls();
      render(<StudioBg3dEnvironmentCameraButton {...props} assetHash={asset.sha256} />);
      const detail = asset.detailCamera;
      const expected = detail
        ? [button(), screen.getByRole("button", { name: `세부 구도 적용 · ${detail.subject.ko}` })] : [button()];
      expect(screen.getAllByRole("button")).toEqual(expected);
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

function expectPropInsideFrame(view: StudioBg3dCameraSettings, mesh: Mesh, aspect: number, crop = aspect) {
  const half = (view.orthographicHeight ?? 0) / 2;
  const projection = view.projection === "orthographic"
    ? new OrthographicCamera(-half * aspect, half * aspect, half, -half)
    : new PerspectiveCamera(view.fovDegrees, aspect);
  projection.position.fromArray(view.position);
  projection.up.fromArray(view.up ?? [0, 1, 0]);
  projection.zoom = view.zoom ?? 1;
  projection.lookAt(...view.target);
  projection.updateMatrixWorld();
  projection.updateProjectionMatrix();
  const { min, max } = new Box3().setFromObject(mesh, true);
  let extent = 0;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    const p = new Vector3(x, y, z).project(projection);
    expect(Math.abs(p.z)).toBeLessThan(1);
    extent = Math.max(extent, Math.abs(p.x) / Math.min(1, crop / aspect), Math.abs(p.y) / Math.min(1, aspect / crop));
  }
  expect(extent).toBeLessThan(1);
  expect(extent).toBeGreaterThan(0.7);
}

describe("선택한 소품 전체 맞춤", () => {
  it.each([...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE])(
    "$fileName의 실제 치수가 터치 시점의 화면과 내보내기 영역에 모두 들어온다", (asset) => {
      const props = controls(), source = props.readSource(), instance = props.readInstance();
      const mesh = new Mesh(new BoxGeometry(...asset.bounds));
      mesh.position.y = asset.bounds[1] / 2;
      const hidden = new Mesh(new BoxGeometry(100, 100, 100));
      hidden.visible = false;
      source.add(mesh, hidden);
      source.scale.setScalar(2);
      instance.add(source);
      instance.position.set(2, 0.4, -1);
      instance.scale.setScalar(0.5);
      instance.rotation.y = 0.4;
      let aspect = 16 / 9;
      let view = camera;
      const read = () => ({ view, viewportAspect: aspect });
      const model = <StudioBg3dEnvironmentCameraButton {...props} assetHash={asset.sha256} readFramingState={read} />;
      const { rerender } = render(model);
      expect(propButton().textContent).toBe("소품 전체 맞춤");
      expect(props.onCommit).not.toHaveBeenCalled();
      aspect = 375 / 812;
      fireEvent.pointerDown(propButton(), { pointerType: "touch" });
      fireEvent.pointerUp(propButton(), { pointerType: "touch" });
      expect(props.onCommit).not.toHaveBeenCalled();
      fireEvent.click(propButton());
      expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(camera, expect.objectContaining({ fovDegrees: 42 }));
      expectPropInsideFrame(props.onCommit.mock.calls[0]![1], mesh, aspect);

      for (const projection of ["perspective", "orthographic"] as const) {
        view = { ...camera, projection, orthographicHeight: 24 };
        aspect = 16 / 9;
        rerender(<StudioBg3dEnvironmentCameraButton {...props} assetHash={asset.sha256} readFramingState={read} exportAspectRatio={9 / 16} />);
        props.onCommit.mockClear();
        fireEvent.click(propButton());
        expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(view, expect.objectContaining({ projection, fovDegrees: 42 }));
        expectPropInsideFrame(props.onCommit.mock.calls[0]![1], mesh, aspect, 9 / 16);
      }
    },
  );

  it("조작 잠금·캡처·잘못된 크롭·준비 전에는 현재 카메라와 히스토리를 유지한다", () => {
    const props = { ...controls(), assetHash: STUDIO_BG3D_REVIEWED_PROPS[0]!.sha256 };
    const { rerender } = render(<StudioBg3dEnvironmentCameraButton {...props} blockedReason="잠금" />);
    fireEvent.click(propButton());
    rerender(<StudioBg3dEnvironmentCameraButton {...props} isCaptureActive={() => true} />);
    fireEvent.click(propButton());
    expect(props.onError).not.toHaveBeenCalled();
    rerender(<StudioBg3dEnvironmentCameraButton {...props} />);
    fireEvent.click(propButton());
    props.readInstance().add(new Mesh(new BoxGeometry()));
    rerender(<StudioBg3dEnvironmentCameraButton {...props} readFramingState={() => null} />);
    fireEvent.click(propButton());
    rerender(<StudioBg3dEnvironmentCameraButton {...props} exportAspectRatio={0} />);
    fireEvent.click(propButton());
    expect(props.onError).toHaveBeenCalledTimes(3);
    expect(props.onCommit).not.toHaveBeenCalled();
  });
});
