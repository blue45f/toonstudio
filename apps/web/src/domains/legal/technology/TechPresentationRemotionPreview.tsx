import { Player, type PlayerRef } from "@remotion/player";
import {
  TECH_DECK_CLIP_FPS,
  TECH_DECK_CLIP_HEIGHT,
  TECH_DECK_CLIP_WIDTH,
  TECH_DECK_TOTAL_FRAMES,
  TechDeckPresentationClip,
  frameForDeckSlideIndex,
  slideIndexForDeckFrame,
  type TechDeckPresentationClipProps,
} from "@toonstudio/product-tour-film";
import { useEffect, useMemo, useRef } from "react";
import type { AnyZodObject } from "remotion";

export interface TechPresentationRemotionPreviewProps {
  readonly slideIndex: number;
  readonly reducedMotion: boolean;
  readonly onSlideIndexChange: (nextIndex: number) => void;
}

export function TechPresentationRemotionPreview({
  slideIndex,
  reducedMotion,
  onSlideIndexChange,
}: TechPresentationRemotionPreviewProps) {
  const playerRef = useRef<PlayerRef>(null);
  const initialFrame = useMemo(() => frameForDeckSlideIndex(slideIndex), [slideIndex]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const target = frameForDeckSlideIndex(slideIndex);
    const current = player.getCurrentFrame();
    if (slideIndexForDeckFrame(current) !== slideIndex) {
      player.seekTo(target);
    }
  }, [slideIndex]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handleFrameUpdate = (event: { readonly detail: { readonly frame: number } }) => {
      const nextIdx = slideIndexForDeckFrame(event.detail.frame);
      onSlideIndexChange(nextIdx);
    };
    player.addEventListener("frameupdate", handleFrameUpdate);
    return () => {
      player.removeEventListener("frameupdate", handleFrameUpdate);
    };
  }, [onSlideIndexChange]);

  const inputProps = useMemo<TechDeckPresentationClipProps>(
    () => ({
      reducedMotion,
      showPresenterFooter: true,
    }),
    [reducedMotion],
  );

  return (
    <div
      data-tech-ppt-remotion-player="true"
      className="aspect-video w-full overflow-hidden rounded-2xl border border-line"
    >
      <Player<AnyZodObject, TechDeckPresentationClipProps>
        ref={playerRef}
        initialFrame={initialFrame}
        component={TechDeckPresentationClip}
        inputProps={inputProps}
        durationInFrames={TECH_DECK_TOTAL_FRAMES}
        compositionWidth={TECH_DECK_CLIP_WIDTH}
        compositionHeight={TECH_DECK_CLIP_HEIGHT}
        fps={TECH_DECK_CLIP_FPS}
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

export default TechPresentationRemotionPreview;
