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
  readonly viewControls?: boolean;
}

type View = "front" | "side" | "back" | "fit";

export function StudioLift3dPreview({ buffers, textureUrl, material, canDownloadGlb, viewControls }: StudioLift3dPreviewProps) {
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
    setView: (view: View) => void;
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
    let zoom = 1;
    let yaw = 0;
    let pitch = 0.12;
    let frame = 0;
    let disposed = false;
    let contextLost = false;

    const applyCamera = () => {
      // 가로와 세로 중 더 좁은 화각에 외접구를 맞춰 긴 소품도 돌리는 중에 잘리지 않게 한다.
      const halfAngle = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
      const distance = radius * 1.04 / Math.sin(halfAngle) / zoom;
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
      camera.near = radius / 100;
      camera.far = radius * 100;
      camera.updateProjectionMatrix();
      scheduleRender();
    };

    const setView = (view: View) => {
      if (view !== "fit") {
        yaw = view === "back" ? Math.PI : view === "side" ? Math.PI / 2 : 0;
        pitch = 0;
      }
      zoom = 1;
      scheduleRender();
    };

    sceneRefs.current = {
      setView,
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

    const pointers = new Map<number, { x: number; y: number }>();
    const changeZoom = (factor: number) => {
      zoom = Math.max(0.5, Math.min(2.8, zoom * factor));
      scheduleRender();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (pointers.size >= 2 || event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const from = pointers.get(event.pointerId);
      if (!from) return;
      const { clientX: x, clientY: y } = event;
      if (pointers.size === 2) {
        const [a, b] = pointers.values();
        const other = a === from ? b : a;
        if (!other) return;
        const previous = Math.hypot(other.x - from.x, other.y - from.y);
        const next = Math.hypot(other.x - x, other.y - y);
        if (previous > 4 && next > 4) changeZoom(next / previous);
      } else {
        yaw -= (x - from.x) * 0.01;
        pitch = Math.max(-1.4, Math.min(1.4, pitch + (y - from.y) * 0.01));
        scheduleRender();
      }
      from.x = x;
      from.y = y;
    };
    const endDrag = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      changeZoom(event.deltaY > 0 ? 1 / 1.12 : 1.12);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const step = event.shiftKey ? 0.3 : 0.12;
      if (event.key === "ArrowLeft") yaw -= step;
      else if (event.key === "ArrowRight") yaw += step;
      else if (event.key === "ArrowUp") pitch = Math.min(1.4, pitch + step);
      else if (event.key === "ArrowDown") pitch = Math.max(-1.4, pitch - step);
      else if (event.key === "Home") setView("front");
      else if (event.key === "+" || event.key === "=") changeZoom(1.12);
      else if (event.key === "-") changeZoom(1 / 1.12);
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
    canvas.addEventListener("lostpointercapture", endDrag);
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
      canvas.removeEventListener("lostpointercapture", endDrag);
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
    <div className="relative flex h-full w-full flex-col">
      <canvas
        ref={canvasRef}
        tabIndex={unsupported ? -1 : 0}
        aria-hidden={unsupported}
        aria-label={bt(
          "3D 모델 미리보기. 드래그나 방향키로 회전하고 두 손가락, 휠 또는 +, - 키로 확대·축소해요. Home 키로 정면을 봐요.",
          "3D model preview. Drag or use the arrow keys to rotate. Pinch, scroll or press + or - to zoom. Home returns to the front.",
        )}
        role="img"
        className="min-h-0 w-full flex-1 cursor-grab touch-none rounded-lg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:cursor-grabbing"
      />
      {viewControls && !unsupported && (
        <div role="group" aria-label={bt("미리보기 시점", "Preview angle")} className="mt-1 grid shrink-0 grid-cols-4 gap-1">
          {([
            ["front", bt("정면", "Front")],
            ["side", bt("옆면", "Side")],
            ["back", bt("뒷면", "Back")],
            ["fit", bt("맞춤", "Fit")],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-card text-xs font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              onClick={() => sceneRefs.current?.setView(id)}>{label}</button>
          ))}
        </div>
      )}
      {unsupported ? (
        <p role="status" className="absolute inset-0 grid place-items-center px-4 text-center text-sm leading-relaxed text-fg [word-break:keep-all]">
          {canDownloadGlb
            ? creatorRestStatusText("creatorRest.status.lift3d.unsupported", "이 브라우저에서는 3D 미리보기를 열 수 없어요. GLB 파일 저장은 그대로 사용할 수 있어요.")
            : bt("이 브라우저에서는 3D 미리보기를 열 수 없어요.", "This browser cannot open the 3D preview.")}
        </p>
      ) : textureFailed ? (
        <p role="status" className={"pointer-events-none absolute inset-x-2 rounded-lg bg-canvas p-2 text-center text-sm text-fg [word-break:keep-all] " + (viewControls ? "bottom-14" : "bottom-2")}>
          {bt("이미지를 불러오지 못해 모양만 보여드려요.", "The image could not load. Only the 3D shape is shown.")}
        </p>
      ) : null}
    </div>
  );
}
