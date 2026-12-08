export type SequenceStory = "station" | "letter" | "garden";
export type SequenceDetail = "wide" | "face" | "object";
export type SequenceCopy = { ko: string; en: string };
export type SequenceBeat = {
  id: string;
  story: SequenceStory;
  step: number;
  title: SequenceCopy;
  note: SequenceCopy;
  detail?: SequenceDetail;
  customTitle?: string;
};

export const SEQUENCE_STORIES: Record<SequenceStory, {
  name: SequenceCopy;
  beats: readonly SequenceBeat[];
}> = {
  station: {
    name: { ko: "막차의 표", en: "The last ticket" },
    beats: [
      { id: "station-place", story: "station", step: 0, title: { ko: "빈 승강장", en: "An empty platform" }, note: { ko: "넓게 보여 주어 장소와 혼자인 인물을 먼저 알려 줍니다.", en: "A wide frame establishes the place and the solitary traveller." } },
      { id: "station-wind", story: "station", step: 1, title: { ko: "바람에 놓친 표", en: "A ticket in the wind" }, note: { ko: "기울어진 표가 다음 컷으로 시선을 끌어갑니다.", en: "The drifting ticket leads the eye into the next frame." } },
      { id: "station-help", story: "station", step: 2, title: { ko: "누군가의 손", en: "A helping hand" }, note: { ko: "표를 잡은 사람이 등장하면서 상황이 바뀝니다.", en: "A second person catches the ticket and changes the situation." } },
      { id: "station-return", story: "station", step: 3, title: { ko: "함께 기다리는 두 사람", en: "Waiting together" }, note: { ko: "마지막 넓은 컷에서 두 사람의 달라진 관계를 보여 줍니다.", en: "The final wide view reveals that the travellers are no longer alone." } },
    ],
  },
  letter: {
    name: { ko: "책 속의 편지", en: "A letter in a book" },
    beats: [
      { id: "letter-place", story: "letter", step: 0, title: { ko: "늦은 도서관", en: "The late library" }, note: { ko: "책장 사이 작은 인물을 두어 조용한 장소를 만듭니다.", en: "A small figure among the shelves establishes a quiet place." } },
      { id: "letter-find", story: "letter", step: 1, title: { ko: "책 사이 파란 봉투", en: "A blue envelope" }, note: { ko: "봉투를 가까이 보여 주면 독자가 내용을 궁금해합니다.", en: "Moving closer to the envelope creates a question for the reader." }, detail: "object" },
      { id: "letter-read", story: "letter", step: 2, title: { ko: "익숙한 별 그림", en: "A familiar star" }, note: { ko: "여백 뒤에 편지의 내용을 공개해 발견의 순간을 늦춥니다.", en: "Space before the reveal gives the discovery time to register." } },
      { id: "letter-friend", story: "letter", step: 3, title: { ko: "문 앞의 친구", en: "A friend at the door" }, note: { ko: "뒤쪽 인물로 시선을 옮겨 편지를 보낸 사람을 암시합니다.", en: "A figure in the background hints at who wrote the letter." } },
    ],
  },
  garden: {
    name: { ko: "작은 화분", en: "A small garden" },
    beats: [
      { id: "garden-pot", story: "garden", step: 0, title: { ko: "아직 비어 있는 화분", en: "An empty pot" }, note: { ko: "작은 화분을 반복해서 보여 줄 기준점으로 정합니다.", en: "The pot is a fixed point that will connect the following moments." } },
      { id: "garden-water", story: "garden", step: 1, title: { ko: "조금씩 물 주기", en: "A little water" }, note: { ko: "손의 행동을 한 컷으로 보여 주어 돌봄을 전달합니다.", en: "One action shows the care being given to the seed." } },
      { id: "garden-sprout", story: "garden", step: 2, title: { ko: "며칠 뒤의 새싹", en: "A sprout days later" }, note: { ko: "같은 구도 안의 변화만으로 시간이 지났음을 알립니다.", en: "A change inside the same composition suggests elapsed time." } },
      { id: "garden-flower", story: "garden", step: 3, title: { ko: "첫 꽃을 함께 보기", en: "The first flower" }, note: { ko: "마지막에 시야를 넓혀 변화에 반응하는 사람도 보여 줍니다.", en: "Widening the view includes the people reacting to the change." } },
    ],
  },
};

