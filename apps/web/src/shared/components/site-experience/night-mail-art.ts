/** 〈밤의 우편배달부〉 예고편과 연재 실습에서 같은 회차에 같은 그림을 쓴다. */
export const NIGHT_MAIL_PANELS = [
  {
    episode: 11, src: "/brand/ink-tide/night-mail-11.jpg", width: 946, height: 440,
    alt: ["비가 갠 골목, 우편함에 꽂힌 편지의 초승달 봉인이 빛난다.", "In a rain-washed alley, a crescent seal glows on the letter in the mailbox."],
  },
  {
    episode: 12, src: "/brand/production-covers-20261009/night-mail-carrier-cover.webp", width: 768, height: 1024,
    alt: ["자전거를 탄 우편배달부 해온 곁으로 편지가 날아든다.", "Letters drift back to Haeon as he rides through the moonlit city."],
  },
  {
    episode: 13, src: "/brand/ink-tide/night-mail-13.jpg", width: 946, height: 440,
    alt: ["뜯어 본 편지에 푸른 잉크가 번지며 밤의 서울이 나타난다.", "Blue ink spreads across the open letter, revealing Seoul at night."],
  },
] as const;

/** 12화 원본은 예시 프로젝트에 있는 표지와 검수용 원고를 사용한다. */
export function nightMailScene(episodeId: string) {
  if (episodeId === "episode-11") return NIGHT_MAIL_PANELS[0];
  if (episodeId === "episode-13") return NIGHT_MAIL_PANELS[2];
  return undefined;
}
