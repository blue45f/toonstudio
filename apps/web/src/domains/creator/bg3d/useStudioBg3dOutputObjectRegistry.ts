import { useCallback, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Group } from "three";
import { registerStudioBg3dOutputObject } from "./studio-bg3d-output-object-scope";

/** 소유한 렌더 객체와 출력 선택 ID를 같은 ref 갱신에서 등록한다. */
export function useStudioBg3dOutputObjectRegistry(
  objectsRef: RefObject<Map<string, Group>>,
  notify: Dispatch<SetStateAction<number>>,
) {
  return useCallback((id: string, object: Group | null) => {
    if ((objectsRef.current.get(id) ?? null) === object) return;
    if (object) {
      objectsRef.current.set(id, object);
      registerStudioBg3dOutputObject(object, id);
    } else objectsRef.current.delete(id);
    notify((revision) => revision + 1);
  }, [objectsRef, notify]);
}
