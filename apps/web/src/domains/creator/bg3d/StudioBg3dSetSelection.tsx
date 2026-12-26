import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Group } from "three";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { StudioBg3dPrimitiveGeometryPool } from "./studio-bg3d-render-optimization";
import { createStudioBg3dSetSelection } from "./studio-bg3d-set-selection";

export function StudioBg3dSetSelection({ primitives, objects, pool, moving }: {
  readonly primitives: readonly BgPrimitive[];
  readonly objects: RefObject<Map<string, Group>>;
  readonly pool: StudioBg3dPrimitiveGeometryPool;
  readonly moving: boolean;
}) {
  const scene = useThree(state => state.scene);
  const selection = useRef<ReturnType<typeof createStudioBg3dSetSelection> | null>(null);
  useLayoutEffect(() => {
    const frame = createStudioBg3dSetSelection(scene);
    selection.current = frame;
    return () => {
      selection.current = null;
      frame.dispose();
    };
  }, [scene]);
  useFrame(() => selection.current?.sync(primitives, objects.current, pool, moving));
  return null;
}
