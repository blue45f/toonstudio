import { Group, MathUtils, PointLight, RectAreaLight, Scene, SpotLight, Vector3 } from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { parseStudioBg3dLocalLights, STUDIO_BG3D_LOCAL_SHADOW_MAP_LIMIT, type StudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";

type LocalLight = PointLight | SpotLight | RectAreaLight;
let areaUniformsReady = false;

/** 엔진 객체는 이 producer만 소유하며 GLTF extras나 userData를 설정의 근거로 삼지 않는다. */
export function mountStudioBg3dLocalLights(scene: Scene, input: readonly StudioBg3dLocalLight[], options: {
  readonly shadows: boolean; readonly shadowMapSize: number;
}): { readonly group: Group; readonly isApplied: () => boolean; readonly dispose: () => void } {
  const settings = parseStudioBg3dLocalLights(input);
  if (!Number.isFinite(options.shadowMapSize) || options.shadowMapSize < 0 || (options.shadows && options.shadowMapSize < 1)) throw new TypeError("지역 조명 그림자 해상도를 확인하지 못했어요.");
  const mapSize = Math.min(STUDIO_BG3D_LOCAL_SHADOW_MAP_LIMIT, 2 ** Math.floor(Math.log2(options.shadowMapSize || 256)));
  if (settings.some((light) => light.enabled && light.kind === "rect") && !areaUniformsReady) {
    RectAreaLightUniformsLib.init(); areaUniformsReady = true;
  }
  const group = new Group(); group.name = "studio-local-lights";
  const entries = settings.map((config) => {
    const light: LocalLight = config.kind === "point" ? new PointLight(config.color, config.intensity, config.range, 2)
      : config.kind === "spot" ? new SpotLight(config.color, config.intensity, config.range, MathUtils.degToRad(config.angleDegrees), config.penumbra, 2)
      : new RectAreaLight(config.color, config.intensity, config.width, config.height);
    light.name = config.id; light.visible = config.enabled; light.position.fromArray(config.position);
    if (light instanceof SpotLight && config.kind === "spot") {
      light.target.position.fromArray(config.target); group.add(light.target);
    }
    if (light instanceof RectAreaLight && config.kind === "rect") {
      light.lookAt(new Vector3().fromArray(config.target)); light.rotateZ(MathUtils.degToRad(config.rollDegrees));
    }
    if ((light instanceof PointLight || light instanceof SpotLight) && config.kind !== "rect") {
      light.castShadow = config.enabled && config.castsShadow && options.shadows;
      light.shadow.mapSize.set(mapSize, mapSize);
      light.shadow.camera.near = Math.min(0.05, config.range / 100);
      light.shadow.camera.far = config.range;
      light.shadow.bias = -0.0001; light.shadow.normalBias = 0.02;
    }
    group.add(light);
    // 캡처 도중 다른 코드가 소유 객체를 바꾸면 이전 영수증을 사용할 수 없다.
    const signature = () => JSON.stringify([light.visible, light.color.toArray(), light.intensity, light.position.toArray(), light.quaternion.toArray(), light.scale.toArray(), light.castShadow,
      light instanceof RectAreaLight ? [light.width, light.height] : [light.distance, light.decay, light.shadow.mapSize.toArray(), light.shadow.camera.near, light.shadow.camera.far],
      light instanceof SpotLight ? [light.target.position.toArray(), light.angle, light.penumbra] : null]);
    return { light, signature, initial: signature() };
  });
  scene.add(group); group.updateMatrixWorld(true);
  const children = [...group.children]; let disposed = false;
  const unitScale = new Vector3(1, 1, 1);
  return { group, isApplied: () => !disposed && group.parent === scene && group.visible && group.position.lengthSq() === 0
    && group.quaternion.x === 0 && group.quaternion.y === 0 && group.quaternion.z === 0 && group.quaternion.w === 1 && group.scale.equals(unitScale)
    && group.children.length === children.length && children.every((child, index) => group.children[index] === child)
    && entries.every(({ signature, initial }) => signature() === initial),
    dispose() {
      if (disposed) return; disposed = true; scene.remove(group);
      for (const { light } of entries) if (light instanceof PointLight || light instanceof SpotLight) light.shadow.dispose();
      group.clear();
    } };
}
