export interface StageFramingTrack {
  readonly width: number;
  readonly height: number;
  /** 고정 구도 뒤에 있는 화면 맞춤 영역의 비율. 이미 화면 전체를 쓰면 생략한다. */
  readonly automaticAspectRatio?: number;
}

/** 바깥 프레임의 실제 내용 영역은 고정 비율을 풀었을 때의 트랙과 같다.
 * 모바일 시트의 아래쪽 여백은 화면에 따라 변한다. 크기를 못 읽으면 잘린 비율로 촬영하지 않는다. */
export function readStageAutomaticAspect(track: HTMLElement | null): number | null | undefined {
  const frame = track?.parentElement;
  if (!frame?.hasAttribute("data-stage-fixed-frame")) return undefined;
  const css = frame.ownerDocument.defaultView?.getComputedStyle(frame);
  if (!css || !frame.isConnected) return null;
  const rect = frame.getBoundingClientRect();
  const px = (value: string) => Number.parseFloat(value || "0");
  const width = rect.width - px(css.paddingLeft) - px(css.paddingRight) - px(css.borderLeftWidth) - px(css.borderRightWidth);
  const height = rect.height - px(css.paddingTop) - px(css.paddingBottom) - px(css.borderTopWidth) - px(css.borderBottomWidth);
  const aspect = width / height;
  return width > 0 && height > 0 && Number.isFinite(aspect) && aspect > 0 && aspect <= 32 ? aspect : null;
}

export function readStageFramingTrack(track: HTMLElement | null): StageFramingTrack | null {
  if (!track) return null;
  const automaticAspectRatio = readStageAutomaticAspect(track);
  if (automaticAspectRatio === null) return null;
  const { width, height } = track.getBoundingClientRect();
  return { width, height, automaticAspectRatio };
}

/** 도우미의 구도 사진과 ZIP은 촬영 비율로 카메라를 펼치고 세로 화각을 유지한다. */
export function stageFramingViewport(aspect: number | null | undefined, source: { width: number; height: number }) {
  return aspect == null ? source : { width: aspect, height: 1 };
}
