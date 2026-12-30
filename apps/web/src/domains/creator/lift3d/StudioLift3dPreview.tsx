import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getSharedThreeTextureLoader } from "../bg3d/studio-bg3d-cc0-pbr-texture-loader";
import { creatorRestStatusText } from "../creator-rest-status-i18n";
import type { StudioLift3dEncodedGlb } from "./studio-lift3d-glb";
import type { StudioLift3dRenderBuffers } from "./studio-lift3d-render-buffers";

/**
 * 리프트 결과 3D 뷰포트.
 *
 * 내보낼 GLB 와 **같은 버퍼**를 그린다. 미리보기 전용 지오메트리를 따로 만들면 화면에서는
 * 멀쩡하고 파일에서만 뒤집힌 형상이 나오는 부류의 차이를 못 잡는다.
 *
 * 궤도 조작은 three-stdlib 의 OrbitControls 대신 포인터 이벤트로 직접 처리한다. 요·피치·거리
 * 세 값이면 충분한 화면에 컨트롤러 의존성과 그 번들을 얹을 이유가 없다.
 */
export interface StudioLift3dPreviewProps {
  readonly buffers: StudioLift3dRenderBuffers;
  /** 원본 이미지 blob URL. 없으면 무채색으로 형태만 보여준다. */
  readonly textureUrl: string | null;
  /** 재계산 중에도 현재 보이는 메시의 재질을 쓴다. */
  readonly material: StudioLift3dEncodedGlb["material"];
  /** 장면에 바로 놓는 화면에는 GLB 저장 버튼이 없다. */
  readonly canDownloadGlb?: boolean;
}

const MIN_DISTANCE_FACTOR = 0.6;
const MAX_DISTANCE_FACTOR = 6;

export function StudioLift3dPreview({ buffers, textureUrl, material, canDownloadGlb }: StudioLift3dPreviewProps) {
  const bt = useBilingual("StudioLift3dPreview");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [textureFailed, setTextureFailed] = useState(false);
  const mapUrl = material.pbrMetallicRoughness.baseColorTexture ? textureUrl : null;

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    mesh: THREE.Mesh;
    geometry: THREE.BufferGeometry;
    material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
    applyCamera: () => void;
    scheduleRender: () => void;
    setRadius: (nextRadius: number) => void;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        canvas,
      });
    } catch {
      setUnsupported(true);
      return;
    }
    setUnsupported(false);
    // Cap interactive pixel ratio to 1.5x so Retina viewports avoid unnecessary 4x fragment fill work.
    renderer.setPixelRatio(Math.min(1.5, globalThis.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const geometry = new THREE.BufferGeometry();
    const initialMaterial = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(geometry, initialMaterial);
    const pivot = new THREE.Group();
    pivot.add(mesh);

    const scene = new THREE.Scene();
    scene.add(pivot);
    scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.8);
    fill.position.set(-3, 1, -2);
    scene.add(fill);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    let radius = 1;
    let distance = 2.6;
    let yaw = 0;
    let pitch = 0.12;
    let frame = 0;
    let disposed = false;
    let contextLost = false;

    const applyCamera = () => {
      camera.position.set(
        Math.sin(yaw) * Math.cos(pitch) * distance,
        Math.sin(pitch) * distance,
        Math.cos(yaw) * Math.cos(pitch) * distance,
      );
      camera.lookAt(0, 0, 0);
    };

    const renderFrame = () => {
      frame = 0;
      if (disposed || contextLost) return;
      applyCamera();
      renderer.render(scene, camera);
    };

    // True on-demand RAF scheduling: zero idle animation frames until geometry, texture, resize, or input dirties the frame.
    const scheduleRender = () => {
      if (disposed || contextLost || frame !== 0) return;
      frame = globalThis.requestAnimationFrame(renderFrame);
    };

    const setRadius = (nextRadius: number) => {
      radius = Math.max(0.001, nextRadius);
      distance = Math.max(radius * MIN_DISTANCE_FACTOR, Math.min(radius * MAX_DISTANCE_FACTOR, radius * 2.6));
      camera.near = radius / 100;
      camera.far = radius * 100;
      camera.updateProjectionMatrix();
      scheduleRender();
    };

    sceneRefs.current = {
      renderer,
      scene,
      camera,
      mesh,
      geometry,
      material: initialMaterial,
      applyCamera,
      scheduleRender,
      setRadius,
    };

    const resize = () => {
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      renderer.setPixelRatio(Math.min(1.5, globalThis.devicePixelRatio || 1));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      scheduleRender();
    };

    const observer = typeof ResizeObserver === "function"
      ? new ResizeObserver(resize)
      : null;
    observer?.observe(canvas);
    resize();

    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      if (frame !== 0) {
        globalThis.cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const onContextRestored = () => {
      contextLost = false;
      renderer.resetState?.();
      scheduleRender();
    };

    let dragPointer: number | null = null;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (event: PointerEvent) => {
      if (dragPointer !== null) return;
      dragPointer = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (dragPointer !== event.pointerId) return;
      yaw -= (event.clientX - lastX) * 0.01;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + (event.clientY - lastY) * 0.01));
      lastX = event.clientX;
      lastY = event.clientY;
      scheduleRender();
    };
    const endDrag = (event: PointerEvent) => {
      if (dragPointer !== event.pointerId) return;
      dragPointer = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      distance = Math.max(
        radius * MIN_DISTANCE_FACTOR,
        Math.min(radius * MAX_DISTANCE_FACTOR, distance * (event.deltaY > 0 ? 1.12 : 0.9)),
      );
      scheduleRender();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const step = event.shiftKey ? 0.3 : 0.12;
      if (event.key === "ArrowLeft") yaw -= step;
      else if (event.key === "ArrowRight") yaw += step;
      else if (event.key === "ArrowUp") pitch = Math.min(1.4, pitch + step);
      else if (event.key === "ArrowDown") pitch = Math.max(-1.4, pitch - step);
      else return;
      event.preventDefault();
      scheduleRender();
    };

    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("keydown", onKeyDown);

    return () => {
      disposed = true;
      if (frame !== 0) globalThis.cancelAnimationFrame(frame);
      observer?.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endDrag);
      canvas.removeEventListener("pointercancel", endDrag);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKeyDown);
      const active = sceneRefs.current;
      sceneRefs.current = null;
      active?.geometry.dispose();
      active?.material.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const active = sceneRefs.current;
    if (!active) return;
    const { geometry, mesh, setRadius } = active;
    // 이전 속성을 덮기 전에 해당 정점·인덱스용 GPU 버퍼를 해제한다.
    if (geometry.getAttribute("position")) geometry.dispose();
    geometry.setAttribute("position", new THREE.BufferAttribute(buffers.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(buffers.normals, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(buffers.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geometry.computeBoundingSphere();

    const sphere = geometry.boundingSphere ?? new THREE.Sphere(new THREE.Vector3(), 1);
    mesh.position.set(-sphere.center.x, -sphere.center.y, -sphere.center.z);
    setRadius(sphere.radius);
  }, [buffers]);

  useEffect(() => {
    const active = sceneRefs.current;
    if (!active) return;

    const pbr = material.pbrMetallicRoughness;
    const [red, green, blue, opacity] = pbr.baseColorFactor;
    const surface = {
      map: active.material.map,
      color: new THREE.Color(red, green, blue),
      opacity,
      side: material.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      alphaTest: material.alphaMode === "MASK" ? (material.alphaCutoff ?? 0.5) : 0,
    } as const;
    const nextMaterial = material.extensions?.KHR_materials_unlit
      ? new THREE.MeshBasicMaterial({ ...surface, toneMapped: false })
      : new THREE.MeshStandardMaterial({
          ...surface,
          metalness: pbr.metallicFactor,
          roughness: pbr.roughnessFactor,
        });

    const previousMaterial = active.material;
    active.mesh.material = nextMaterial;
    active.material = nextMaterial;
    previousMaterial.dispose();
    active.scheduleRender();
  }, [material]);

  useEffect(() => {
    const active = sceneRefs.current;
    if (!active) return;
    setTextureFailed(false);
    if (mapUrl === null) return;

    // 재질만 바꿀 때에는 이미지를 다시 읽지 않는다. 로딩 중에는 단색으로 형태를 먼저 보여준다.
    let cancelled = false;
    let texture: THREE.Texture;
    const onError = () => {
      if (!cancelled) setTextureFailed(true);
    };
    try {
      texture = getSharedThreeTextureLoader().load(mapUrl, (loaded) => {
        if (cancelled) return;
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.flipY = false;
        loaded.wrapS = THREE.ClampToEdgeWrapping;
        loaded.wrapT = THREE.ClampToEdgeWrapping;
        loaded.magFilter = THREE.LinearFilter;
        loaded.minFilter = THREE.LinearMipmapLinearFilter;
        active.material.map = loaded;
        active.material.needsUpdate = true;
        active.scheduleRender();
      }, undefined, onError);
    } catch {
      onError();
      return;
    }

    return () => {
      cancelled = true;
      if (sceneRefs.current === active && active.material.map === texture) {
        active.material.map = null;
        active.material.needsUpdate = true;
        active.scheduleRender();
      }
      texture.dispose();
    };
  }, [mapUrl]);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        tabIndex={unsupported ? -1 : 0}
        aria-hidden={unsupported}
        aria-label={bt(
          "3D 모델 미리보기. 드래그하거나 방향키로 회전하고 휠로 확대·축소할 수 있어요.",
          "3D model preview. Drag or use the arrow keys to rotate. Scroll to zoom in or out.",
        )}
        role="img"
        className="h-full w-full cursor-grab touch-none rounded-lg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:cursor-grabbing"
      />
      {unsupported ? (
        <p role="status" className="absolute inset-0 grid place-items-center px-4 text-center text-sm leading-relaxed text-fg [word-break:keep-all]">
          {canDownloadGlb
            ? creatorRestStatusText("creatorRest.status.lift3d.unsupported", "이 브라우저에서는 3D 미리보기를 열 수 없어요. GLB 파일 저장은 그대로 사용할 수 있어요.")
            : bt("이 브라우저에서는 3D 미리보기를 열 수 없어요.", "This browser cannot open the 3D preview.")}
        </p>
      ) : textureFailed ? (
        <p role="status" className="pointer-events-none absolute inset-x-2 bottom-2 rounded-lg bg-canvas p-2 text-center text-sm text-fg [word-break:keep-all]">
          {bt("이미지를 불러오지 못해 모양만 보여드려요.", "The image could not load. Only the 3D shape is shown.")}
        </p>
      ) : null}
    </div>
  );
}
