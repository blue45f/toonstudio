/**
 * 그림 노드가 올라가 있는 무대의 이름. 편집 캔버스는 이름이 없다.
 *
 * 같은 요소가 편집 캔버스와 화면 밖의 무대에 함께 올라갈 수 있다. 떠내는 쪽은 자기 무대의 그림만 기다려야 한다.
 * 다른 무대의 그림은 자기 무대를 다시 그려도 나오지 않아, 기다리면 저장과 내보내기, 미리보기가 시간 초과로 끝난다.
 */
import { createContext, useContext } from "react";

export const StudioRasterSurfaceContext = createContext<string | undefined>(undefined);

export function useStudioRasterSurface(): string | undefined {
  return useContext(StudioRasterSurfaceContext);
}
