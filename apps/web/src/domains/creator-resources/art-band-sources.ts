/**
 * 카드 아트 밴드 가로 일러스트 매핑 정본.
 * 16:9 가로 원고·아틀리에 일러스트를 배정해 세로(4:5)·정사각(1:1) 이미지가
 * 가로 카드 상단에서 4~5× 과도하게 잘리지 않도록 비율을 정합한다.
 */
const LANDSCAPE_ART_MAP: Readonly<Record<string, string>> = {
  storyboard: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
  "character-blue": "/brand/atelier-editorial/pose-studio-character-card.webp",
  "character-pink": "/assets/site-experience/site-art-v1/cards/nb-discover-spotlight-640.webp",
  hero: "/brand/atelier-editorial/hero-sunlit-atelier.webp",
  "canvas-noir": "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
  "project-crimson": "/assets/site-experience/site-art-v1/cards/nb-showcase-premiere-640.webp",
  "project-romance": "/brand/atelier-editorial/story-world-gallery.webp",
  materials: "/assets/site-experience/site-art-v1/cards/nb-market-atelier-640.webp",
  "background-city": "/brand/atelier-editorial/city-of-gray-alley-panel.webp",
  "background-classroom": "/brand/atelier-editorial/studio-live-collab-desk.webp",
  luna: "/assets/site-experience/site-art-v1/cards/nb-play-fortune-640.webp",
  "blank-canvas": "/assets/site-experience/site-art-v1/cards/nb-planning-storylab-640.webp",
};

export function resolveArtBandSrc(art: string): string {
  return LANDSCAPE_ART_MAP[art] ?? "/brand/atelier-editorial/pipeline-three-stage-transform.webp";
}
