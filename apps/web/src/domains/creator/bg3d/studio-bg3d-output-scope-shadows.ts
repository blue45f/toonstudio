import * as THREE from "three";

export interface StudioBg3dShadowUpdateOwner {
  readonly shadowMap?: { enabled?: boolean; autoUpdate?: boolean; needsUpdate?: boolean };
}

/** 선택 출력의 shadow target은 원래 뷰포트 target과 분리해 캐시 내용까지 보존한다. */
export function createStudioBg3dOutputScopeShadows(scene: THREE.Scene, renderer: StudioBg3dShadowUpdateOwner) {
  const shadows: THREE.LightShadow[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Light && "shadow" in object && object.shadow instanceof THREE.LightShadow) shadows.push(object.shadow);
  });
  const entries = shadows.map((shadow) => ({ shadow, map: shadow.map, mapPass: shadow.mapPass,
    autoUpdate: shadow.autoUpdate, needsUpdate: shadow.needsUpdate, scopedMap: null as THREE.LightShadow["map"], scopedMapPass: null as THREE.LightShadow["mapPass"] }));
  const owned = new Set<THREE.RenderTarget>();
  let closed = false;
  return {
    apply(): () => void {
      if (closed) throw new Error("출력 그림자 범위가 종료됐어요.");
      const map = renderer.shadowMap, autoUpdate = map?.autoUpdate, needsUpdate = map?.needsUpdate;
      for (const entry of entries) {
        entry.shadow.map = entry.scopedMap; entry.shadow.mapPass = entry.scopedMapPass;
        entry.shadow.autoUpdate = true; entry.shadow.needsUpdate = true;
      }
      if (map && typeof autoUpdate === "boolean") map.autoUpdate = true;
      if (map && typeof needsUpdate === "boolean") map.needsUpdate = true;
      let restored = false;
      return () => {
        if (restored) return; restored = true;
        for (const entry of entries) {
          entry.scopedMap = entry.shadow.map; entry.scopedMapPass = entry.shadow.mapPass;
          for (const target of [entry.scopedMap, entry.scopedMapPass]) if (target && target !== entry.map && target !== entry.mapPass) owned.add(target);
          entry.shadow.map = entry.map; entry.shadow.mapPass = entry.mapPass;
          entry.shadow.autoUpdate = entry.autoUpdate; entry.shadow.needsUpdate = entry.needsUpdate;
        }
        if (map && typeof autoUpdate === "boolean") map.autoUpdate = autoUpdate;
        if (map && typeof needsUpdate === "boolean") map.needsUpdate = needsUpdate;
      };
    },
    dispose(): void {
      if (closed) return; closed = true;
      let failure: unknown;
      for (const target of owned) { try { target.dispose(); } catch (error) { failure ??= error; } }
      owned.clear();
      if (failure) throw failure;
    },
  };
}
