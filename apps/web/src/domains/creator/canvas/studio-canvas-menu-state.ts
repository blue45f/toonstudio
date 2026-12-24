/** 캔버스에서 오른쪽 단추로 연 메뉴. */
export interface StudioCanvasMenuState {
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
  readonly elId: string | null;
  /** 누른 자리(무대 좌표). 키보드나 빈 곳을 끌다 연 메뉴에는 없다. */
  readonly at?: { readonly x: number; readonly y: number } | null;
}
