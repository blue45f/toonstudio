const GUIDE_CLIPS = new Set([
  "integrations-mcp", "multi-device-watch", "studio-manual", "benchmarks-verify",
  "bg3d-staging", "story-discover", "market-browse", "ranking-charts",
]);

/** 실제 배포 영상에서 추출한 정지 프레임만 사용하며 임의 주소를 만들지 않는다. */
export function pageMotionStoryboardSource(videoSrc: string): string | null {
  const match = /^\/brand\/page-guides\/([a-z0-9-]+)\.mp4$/u.exec(videoSrc);
  const name = match?.[1];
  return name && GUIDE_CLIPS.has(name) ? "/brand/page-guides/" + name + "-steps.webp" : null;
}
