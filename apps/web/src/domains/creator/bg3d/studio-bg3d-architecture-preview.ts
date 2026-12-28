import * as THREE from "three";
import { makeGeometry, type BgPrimitive } from "../studio-background-3d-primitives";

/** 장면과 같은 기하·회전을 사용한다. 편집기 카메라나 메인 렌더 루프는 건드리지 않는다. */
export function createArchitecturePreview(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power" });
  if (!context) throw new Error("WebGL2 unavailable");
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setSize(800, 480, false);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 400);
  scene.add(new THREE.HemisphereLight(0xfffbef, 0xc9d8ef, 1.65));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.15);
  sun.position.set(-4, 8, 5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xb5e3ff, 1.15);
  rim.position.set(3, 3, -5);
  scene.add(rim);
  const geometry = new Map<BgPrimitive["kind"], THREE.BufferGeometry>();
  const objects = new THREE.Group();
  scene.add(objects);
  const materials: THREE.Material[] = [];
  const center = new THREE.Vector3();
  let source: readonly BgPrimitive[] | null = null;
  function clear() {
    objects.clear();
    for (const material of materials) material.dispose();
    materials.length = 0;
  }
  function rebuild(parts: readonly BgPrimitive[]) {
    clear();
    for (const part of parts) {
      const shape = geometry.get(part.kind) ?? makeGeometry(part.kind);
      geometry.set(part.kind, shape);
      const opacity = part.materialOverride?.opacityMultiplier ?? 1;
      const material = new THREE.MeshPhongMaterial({
        color: part.color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
        shininess: 6 + 80 * (1 - (part.materialOverride?.roughness ?? 0.65)),
        specular: part.materialOverride?.metalness ? 0x777777 : 0x222222,
        emissive: part.materialOverride?.emissiveColor ?? 0x000000,
        emissiveIntensity: part.materialOverride?.emissiveIntensity ?? 0,
      });
      materials.push(material);
      const mesh = new THREE.Mesh(shape, material);
      mesh.position.set(...part.position);
      mesh.scale.set(...part.scale);
      mesh.rotation.set(...part.rotation);
      objects.add(mesh);
    }
    new THREE.Box3().setFromObject(objects, true).getCenter(center);
    source = parts;
  }
  function draw(parts: readonly BgPrimitive[], degrees: number, top: boolean, visible?: ReadonlySet<BgPrimitive>) {
    if (parts !== source) rebuild(parts);
    const angle = degrees * Math.PI / 180;
    const elevation = top ? Math.PI / 2 : Math.PI / 8;
    const direction = new THREE.Vector3().setFromSphericalCoords(100, Math.PI / 2 - elevation, angle);
    camera.position.copy(center).add(direction);
    camera.up.set(-Math.sin(angle) * Math.sin(elevation), Math.cos(elevation), -Math.cos(angle) * Math.sin(elevation));
    camera.lookAt(center);
    camera.updateMatrixWorld();
    // 각 정점을 카메라 좌표로 투영해 가늘고 긴 부재도 화면을 벗어나지 않게 한다.
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    const transform = new THREE.Matrix4();
    // 방을 돌려 벽이 달라져도 같은 메시와 재질을 유지한다.
    for (const [index, mesh] of objects.children.entries()) {
      const part = parts[index];
      mesh.visible = Boolean(part && (visible ? visible.has(part) : part.visible !== false));
      if (!mesh.visible || !(mesh instanceof THREE.Mesh)) continue;
      transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      const positions = mesh.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        bounds.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(transform));
      }
    }
    if (bounds.isEmpty()) { renderer.clear(); return; }
    const mid = bounds.getCenter(point);
    const aspect = canvas.width / canvas.height;
    const half = Math.max((bounds.max.x - bounds.min.x) / aspect, bounds.max.y - bounds.min.y, 0.01) * 0.57;
    camera.left = mid.x - half * aspect;
    camera.right = mid.x + half * aspect;
    camera.top = mid.y + half;
    camera.bottom = mid.y - half;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  return {
    draw,
    dispose() {
      clear();
      for (const shape of geometry.values()) shape.dispose();
      renderer.dispose();
    },
  };
}
