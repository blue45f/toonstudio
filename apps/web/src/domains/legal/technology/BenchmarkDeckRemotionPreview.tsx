import { Player, type PlayerRef } from "@remotion/player";
import {
  BENCHMARK_DECK_CLIP_FPS,
  BENCHMARK_DECK_CLIP_HEIGHT,
  BENCHMARK_DECK_CLIP_WIDTH,
  BENCHMARK_DECK_TOTAL_FRAMES,
  BenchmarkDeckPresentationClip,
  frameForBenchmarkDeckSlideIndex,
  slideIndexForBenchmarkDeckFrame,
  type BenchmarkDeckPresentationClipProps,
} from "@toonstudio/product-tour-film";
import { useEffect, useMemo, useRef } from "react";
import type { AnyZodObject } from "remotion";

export interface BenchmarkDeckRemotionPreviewProps {
  readonly slideIndex: number;
  readonly reducedMotion: boolean;
  readonly onSlideIndexChange: (nextIndex: number) => void;
}

/**
 * 벤치마크 발표 덱 Remotion 플레이어 미리보기.
 * 라우트 연결은 하지 않는다 — 발표 덱 페이지에서 슬라이드 이동용으로 연결한다.
 */
export function BenchmarkDeckRemotionPreview({
  slideIndex,
  reducedMotion,
  onSlideIndexChange,
}: BenchmarkDeckRemotionPreviewProps) {
  const playerRef = useRef<PlayerRef>(null);
  const initialFrame = useMemo(() => frameForBenchmarkDeckSlideIndex(slideIndex), [slideIndex]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const target = frameForBenchmarkDeckSlideIndex(slideIndex);
    const current = player.getCurrentFrame();
    if (slideIndexForBenchmarkDeckFrame(current) !== slideIndex) {
      player.seekTo(target);
    }
  }, [slideIndex]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handleFrameUpdate = (event: { readonly detail: { readonly frame: number } }) => {
      const nextIdx = slideIndexForBenchmarkDeckFrame(event.detail.frame);
      onSlideIndexChange(nextIdx);
    };
    player.addEventListener("frameupdate", handleFrameUpdate);
    return () => {
      player.removeEventListener("frameupdate", handleFrameUpdate);
    };
  }, [onSlideIndexChange]);

  const inputProps = useMemo<BenchmarkDeckPresentationClipProps>(
    () => ({
      reducedMotion,
      showPresenterFooter: true,
    }),
    [reducedMotion],
  );

  return (
    <div
      data-benchmark-deck-remotion-player="true"
      className="aspect-video w-full overflow-hidden rounded-2xl border border-line"
    >
      <Player<AnyZodObject, BenchmarkDeckPresentationClipProps>
        ref={playerRef}
        initialFrame={initialFrame}
        component={BenchmarkDeckPresentationClip}
        inputProps={inputProps}
        durationInFrames={BENCHMARK_DECK_TOTAL_FRAMES}
        compositionWidth={BENCHMARK_DECK_CLIP_WIDTH}
        compositionHeight={BENCHMARK_DECK_CLIP_HEIGHT}
        fps={BENCHMARK_DECK_CLIP_FPS}
        style={{ width: "100%", height: "100%" }}
        controls
        clickToPlay
        allowFullscreen
        loop={false}
        acknowledgeRemotionLicense
      />
    </div>
  );
}

export default BenchmarkDeckRemotionPreview;
