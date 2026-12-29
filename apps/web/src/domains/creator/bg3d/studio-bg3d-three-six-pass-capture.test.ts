import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { rememberArcadeLights } from "./studio-arcade-lights";
import { assertStudioBg3dThreeSixPassScene, captureStudioBg3dThreeSixPassPlanes,
  linearizeStudioBg3dSixPassDepth } from "./studio-bg3d-three-six-pass-capture";

function sixPassRenderer() {
  return { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1, outputColorSpace: THREE.SRGBColorSpace,
    shadowMap: { autoUpdate: false, needsUpdate: false } } as THREE.WebGLRenderer;
}

describe("6패스 LT 분리 캡처", () => {
  it("원근 깊이의 near/far와 실제 거리, 평행 깊이를 별도로 보존한다", () => {
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 101);
    const deviceDepthAt11m = 101 / 100 - 101 / (100 * 11);
    const result = linearizeStudioBg3dSixPassDepth(Float32Array.from([0, deviceDepthAt11m, 1]), camera);
    expect(result.linearDepthNearMeters).toBe(1);
    expect(result.linearDepthFarMeters).toBe(101);
    expect(result.linearDepth[0]).toBe(0);
    expect(result.linearDepth[1]).toBeCloseTo(.1, 6);
    expect(result.linearDepth[2]).toBe(1);
    const ortho = linearizeStudioBg3dSixPassDepth(Float32Array.from([0, .25, 1]),
      new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 100));
    expect(Array.from(ortho.linearDepth)).toEqual([0, .25, 1]);
  });

  it("표준 알파 컷은 허용하고 분리할 수 없는 셰이더·가산 혼합은 실패로 알린다", () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial());
    scene.add(mesh);
    expect(() => assertStudioBg3dThreeSixPassScene(scene)).toThrow(/표준 색상/);
    mesh.material.dispose();
    scene.remove(mesh);
    const alpha = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ alphaTest: .5 }));
    scene.add(alpha);
    expect(() => assertStudioBg3dThreeSixPassScene(scene)).not.toThrow();
    alpha.material.transparent = true; alpha.material.blending = THREE.AdditiveBlending;
    expect(() => assertStudioBg3dThreeSixPassScene(scene)).toThrow(/혼합/);
    alpha.geometry.dispose(); alpha.material.dispose(); mesh.geometry.dispose();
  });

  it("오락기 화면과 간판의 기본색과 발광에 같은 등록 텍스처를 쓸 때만 밑색에 빛을 더한다", async () => {
    const scene = new THREE.Scene();
    const atlas = new THREE.DataTexture();
    atlas.colorSpace = THREE.SRGBColorSpace;
    rememberArcadeLights(atlas);
    const copy = atlas.clone();
    const screen = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setScalar(0.045), map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.82,
    });
    const sign = screen.clone();
    sign.emissive.setRGB(0.5, 0.25, 0);
    sign.emissiveIntensity = 0.4;
    const other = screen.clone(), edited = screen.clone();
    other.map = other.emissiveMap = copy;
    edited.emissiveMap = copy;
    const originals = [screen, sign, other, edited];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), originals);
    scene.add(mesh);
    const disposeAtlas = vi.spyOn(atlas, "dispose");
    let pass = 0;
    await captureStudioBg3dThreeSixPassPlanes({ scene, renderer: sixPassRenderer(), camera: new THREE.PerspectiveCamera(),
      request: { width: 1, height: 1, includeDepth: true, includeSixPass: true, measureFrozenCast: true, background: { color: "#000000", alpha: 0 } },
      captureColor: async () => {
        if (++pass === 1) {
          const [display, marquee, unregistered, replaced] = mesh.material;
          expect(display).toBeInstanceOf(THREE.MeshBasicMaterial);
          expect(display.map).toBe(atlas);
          expect(display.color.r).toBeCloseTo(0.865, 6);
          expect(marquee.color.r).toBeCloseTo(0.245, 6);
          expect(marquee.color.g).toBeCloseTo(0.145, 6);
          expect(marquee.color.b).toBeCloseTo(0.045, 6);
          expect(unregistered.color).toEqual(screen.color);
          expect(replaced.color).toEqual(screen.color);
        } else if (pass === 2) {
          for (const material of mesh.material) expect(material).toBeInstanceOf(THREE.ShadowMaterial);
        } else {
          for (const material of mesh.material) expect(material).toMatchObject({ map: null, color: new THREE.Color(0) });
        }
        return new Uint8ClampedArray(4);
      },
    });
    expect(pass).toBe(3);
    expect(mesh.material).toBe(originals);
    expect(screen.color).toEqual(new THREE.Color().setScalar(0.045));
    expect(screen.emissive).toEqual(new THREE.Color(0xffffff));
    expect(screen.emissiveIntensity).toBe(0.82);
    expect(disposeAtlas).not.toHaveBeenCalled();
    mesh.geometry.dispose(); originals.forEach(material => material.dispose()); atlas.dispose(); copy.dispose();
  });

  it("GPU 대기 중에도 원본 재질·fog·tone mapping을 복원하고 실패한 복사도 배수한다", async () => {
    const scene = new THREE.Scene();
    const material = new THREE.MeshStandardMaterial({ color: "#806020" });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
    const fog = new THREE.Fog("white", 1, 10); scene.fog = fog;
    const renderer = { toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.7,
      shadowMap: { autoUpdate: false, needsUpdate: false } } as THREE.WebGLRenderer;
    let finishFirst: (pixels: Uint8ClampedArray) => void = () => {};
    const first = new Promise<Uint8ClampedArray>((resolve) => { finishFirst = resolve; });
    const captureColor = vi.fn().mockImplementationOnce(() => {
      expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(scene.fog).toBeNull();
      return first;
    }).mockImplementationOnce(() => {
      expect(mesh.material).toBeInstanceOf(THREE.ShadowMaterial);
      return Promise.reject(new Error("GPU copy failed"));
    });
    const pending = captureStudioBg3dThreeSixPassPlanes({ scene, renderer, camera: new THREE.PerspectiveCamera(),
      request: { width: 1, height: 1, includeDepth: true, includeSixPass: true, background: { color: "#ffffff", alpha: 0 } },
      captureColor });
    expect(captureColor).toHaveBeenCalledTimes(1);
    expect(mesh.material).toBe(material);
    expect(scene.fog).toBe(fog);
    expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.7);
    expect(renderer.shadowMap).toEqual({ autoUpdate: false, needsUpdate: false });
    const expectedFailure = expect(pending).rejects.toThrow("GPU copy failed");
    finishFirst(new Uint8ClampedArray(4));
    await expectedFailure;
    expect(mesh.material).toBe(material);
    mesh.geometry.dispose(); material.dispose();
  });
});

it("실제 렌더 그룹만 배우로 계수하고 보이지 않는 배우·위조 표식에 픽셀을 부여하지 않는다", async () => {
  const { registerStudioSixPassActor, assertStudioSixPassActorCoverage } = await import("./studio-bg3d-six-pass-cast");
  const scene = new THREE.Scene();
  const actors = ["a", "b"].map(elementId => ({ elementId, sourceHash: `sha256:${"a".repeat(64)}` as const, placementHash: `sha256:${"b".repeat(64)}` as const }));
  const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const meshes = [mesh(), mesh(), mesh()];
  const [a, b, backdrop] = meshes;
  scene.add(a, b, backdrop);
  registerStudioSixPassActor(a, actors[0]); registerStudioSixPassActor(b, actors[1]);
  backdrop.userData.studioSixPassActor = actors[0];
  const renderer = sixPassRenderer();
  const original = a.material;
  let pass = 0;
  const planes = await captureStudioBg3dThreeSixPassPlanes({ renderer, scene, camera: new THREE.PerspectiveCamera(),
    request: { width: 2, height: 1, includeDepth: true, includeSixPass: true, measureFrozenCast: true, background: { color: "#000000", alpha: 0 } },
    captureColor: async () => {
      if (++pass === 3) {
        expect([a, b, backdrop].map(object => object.material.color.getHex())).toEqual([0xff0000, 0x00ff00, 0]);
        return Uint8ClampedArray.from([255, 0, 0, 255, 0, 0, 0, 255]);
      }
      return new Uint8ClampedArray(8);
    } });
  expect(a.material).toBe(original);
  expect(planes.frozenCastPixels?.map(entry => entry.pixels)).toEqual([1, 0]);
  expect(() => assertStudioSixPassActorCoverage(actors, planes.frozenCastPixels, 2)).toThrow(/화면/);
  meshes.forEach(object => { object.geometry.dispose(); object.material.dispose(); });
});

it("고정 배우가 칠한 투명도 텍스처와 UV를 깊이·노멀·그림자·ID에 보존한다", async () => {
  const { studioSixPassOpacityGeometry, decodeStudioSixPassCoverageShadow } = await import("./studio-bg3d-six-pass-actor-material");
  const { registerStudioSixPassActor } = await import("./studio-bg3d-six-pass-cast");
  const map = new THREE.Texture(), alphaMap = new THREE.Texture();
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({map, alphaMap, transparent: true, depthWrite: false}));
  expect(studioSixPassOpacityGeometry(body, body.material, "depth")).toBeNull();
  registerStudioSixPassActor(body, { elementId: "body", sourceHash: "sha256:a", placementHash: "sha256:b" });
  for (const kind of ["depth", "normal"] as const) {
    const material = studioSixPassOpacityGeometry(body, body.material, kind);
    expect(material).toMatchObject({ map, alphaMap, alphaTest: 1 / 255 });
    material?.dispose();
  }
  const scene = new THREE.Scene(); scene.add(body);
  const renderer = { outputColorSpace: THREE.SRGBColorSpace, shadowMap: { autoUpdate: false, needsUpdate: false } } as THREE.WebGLRenderer;
  let call = 0;
  await captureStudioBg3dThreeSixPassPlanes({ scene, renderer, camera: new THREE.PerspectiveCamera(),
    request: { width: 1, height: 1, background: {color: "#000000", alpha: 0}, includeDepth: true, includeSixPass: true, measureFrozenCast: true },
    captureColor: async () => {
      expect(body.material).toMatchObject({map, alphaMap});
      if (++call === 3) expect(body.material).toMatchObject({alphaTest: 1 / 255, transparent: false, depthWrite: true});
      return new Uint8ClampedArray([255, 0, 0, 255]);
    },
  });
  const shadow = new Uint8ClampedArray([255, 255, 255, 127, 0, 0, 0, 255]);
  decodeStudioSixPassCoverageShadow(shadow, THREE.SRGBColorSpace);
  expect([...shadow]).toEqual([0, 0, 0, 127, 0, 0, 0, 0]);
  body.geometry.dispose(); body.material.dispose(); map.dispose(); alphaMap.dispose();
});
