import { PointLight, RectAreaLight, Scene, SpotLight, Vector3, WebGLRenderTarget } from "three";
import { describe, expect, it, vi } from "vitest";
import { createStudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import { mountStudioBg3dLocalLights } from "./studio-bg3d-local-light-runtime";

describe("지역 조명 실제 Three 객체", () => {
  it("점·스팟·사각 조명을 만들고 장면 월드 좌표와 스팟 target을 적용한다", () => {
    const scene = new Scene(); const source = [createStudioBg3dLocalLight("point", "a", "점"), createStudioBg3dLocalLight("spot", "b", "스팟"), createStudioBg3dLocalLight("rect", "c", "면")];
    const binding = mountStudioBg3dLocalLights(scene, source, { shadows: true, shadowMapSize: 4096 });
    const point = binding.group.children.find((light) => light instanceof PointLight);
    const spot = binding.group.children.find((light) => light instanceof SpotLight);
    const rect = binding.group.children.find((light) => light instanceof RectAreaLight);
    if (!(point instanceof PointLight) || !(spot instanceof SpotLight) || !(rect instanceof RectAreaLight)) throw Error("실제 조명 누락");
    expect(point.position.toArray()).toEqual([2, 3, 2]); expect(point.intensity).toBe(20); expect(point.distance).toBe(20); expect(point.decay).toBe(2);
    expect(spot.target.parent).toBe(binding.group); expect(spot.target.getWorldPosition(new Vector3()).toArray()).toEqual([0, 0, 0]);
    expect(spot.angle).toBeCloseTo(Math.PI * 40 / 180); expect(spot.penumbra).toBe(0.3);
    expect(rect.width).toBe(2); expect(rect.height).toBe(2);
    expect(rect.getWorldDirection(new Vector3()).negate().dot(new Vector3(-2, -3, -2).normalize())).toBeCloseTo(1);
    expect(binding.isApplied()).toBe(true); point.intensity = 21; expect(binding.isApplied()).toBe(false);
    binding.dispose(); expect(scene.children).toHaveLength(0);
  });
  it("그림자 1024px 상한과 품질 끄기, GPU shadow 자원 정리를 적용한다", () => {
    const scene = new Scene(), settings = [{ ...createStudioBg3dLocalLight("point", "a", "점"), castsShadow: true }];
    const binding = mountStudioBg3dLocalLights(scene, settings, { shadows: true, shadowMapSize: 4096 });
    const light = binding.group.children[0]; if (!(light instanceof PointLight)) throw Error("점 조명 누락");
    expect(light.castShadow).toBe(true); expect(light.shadow.mapSize.toArray()).toEqual([1024, 1024]); expect(light.shadow.camera.far).toBe(20);
    light.shadow.map = new WebGLRenderTarget(1, 1); const dispose = vi.spyOn(light.shadow.map, "dispose");
    binding.dispose(); binding.dispose(); expect(dispose).toHaveBeenCalledOnce(); expect(binding.isApplied()).toBe(false);
    const off = mountStudioBg3dLocalLights(scene, settings, { shadows: false, shadowMapSize: 512 });
    const offLight = off.group.children[0]; if (!(offLight instanceof PointLight)) throw Error("점 조명 누락");
    expect(offLight.castShadow).toBe(false); expect(offLight.shadow.mapSize.toArray()).toEqual([512, 512]); off.dispose();
  });
  it("빈 목록도 실제 적용을 증명하며 이전 cleanup이 새 그룹을 삭제하지 않는다", () => {
    const scene = new Scene(), old = mountStudioBg3dLocalLights(scene, [], { shadows: false, shadowMapSize: 256 });
    const next = mountStudioBg3dLocalLights(scene, [], { shadows: false, shadowMapSize: 256 });
    old.dispose(); expect(next.isApplied()).toBe(true); expect(scene.children).toEqual([next.group]); next.dispose();
  });
  it("소유 그룹 이동·target 변조·표시 변경은 준비 영수증을 무효화한다", () => {
    const scene = new Scene(), binding = mountStudioBg3dLocalLights(scene, [createStudioBg3dLocalLight("spot", "a", "스팟")], { shadows: false, shadowMapSize: 512 });
    binding.group.position.x = 1; expect(binding.isApplied()).toBe(false); binding.group.position.x = 0;
    const spot = binding.group.children.find((light) => light instanceof SpotLight); if (!(spot instanceof SpotLight)) throw Error("스팟 누락");
    spot.target.position.y = 2; expect(binding.isApplied()).toBe(false); spot.target.position.y = 0;
    spot.visible = false; expect(binding.isApplied()).toBe(false); binding.dispose();
  });
});
