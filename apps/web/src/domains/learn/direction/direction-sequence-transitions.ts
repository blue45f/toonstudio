import type { SequenceBeat, SequenceCopy } from "./direction-sequence-data";

export type SequenceTransitionId = "moment" | "action" | "subject" | "scene" | "aspect" | "unrelated";

export const SEQUENCE_TRANSITIONS: readonly {
  id: SequenceTransitionId;
  label: SequenceCopy;
  explanation: SequenceCopy;
  pair: readonly [SequenceBeat, SequenceBeat];
}[] = [
  {
    id: "moment", label: { ko: "순간 → 순간", en: "Moment → moment" },
    explanation: { ko: "표가 손을 떠나는 짧은 순간을 잘게 나눕니다. 독자가 작은 변화를 오래 보게 됩니다.", en: "A tiny interval separates the ticket in the hand from its first movement. Small changes slow the reading pace." },
    pair: [
      { id: "moment-held", story: "station", step: 0, title: { ko: "표를 쥔 순간", en: "Holding the ticket" }, note: { ko: "", en: "" } },
      { id: "moment-lost", story: "station", step: 1, title: { ko: "손이 펴지는 순간", en: "The hand opens" }, note: { ko: "", en: "" } },
    ],
  },
  {
    id: "action", label: { ko: "동작 → 동작", en: "Action → action" },
    explanation: { ko: "날아가는 표와 그것을 잡은 손을 이어 동작의 결과를 보여 줍니다. 중간 움직임은 독자가 연결합니다.", en: "The flying ticket and the hand that catches it show an action and its result. The reader supplies the movement between them." },
    pair: [
      { id: "action-fly", story: "station", step: 1, title: { ko: "표가 날아간다", en: "The ticket flies away" }, note: { ko: "", en: "" } },
      { id: "action-catch", story: "station", step: 2, title: { ko: "다른 손이 잡는다", en: "Another hand catches it" }, note: { ko: "", en: "" } },
    ],
  },
  {
    id: "subject", label: { ko: "주체 → 주체", en: "Subject → subject" },
    explanation: { ko: "편지를 읽는 얼굴에서 편지로 시선을 옮깁니다. 시간과 장소를 유지한 채 보는 대상을 바꿉니다.", en: "Move from the reader to the letter. The subject changes while the time and place stay continuous." },
    pair: [
      { id: "subject-reader", story: "letter", step: 2, detail: "face", title: { ko: "누가 보고 있나", en: "Who is looking?" }, note: { ko: "", en: "" } },
      { id: "subject-letter", story: "letter", step: 2, detail: "object", title: { ko: "무엇을 보고 있나", en: "What are they looking at?" }, note: { ko: "", en: "" } },
    ],
  },
  {
    id: "scene", label: { ko: "장면 → 장면", en: "Scene → scene" },
    explanation: { ko: "밤의 승강장 다음에 낮의 정원을 보여 줍니다. 큰 시간·장소 이동에는 단서나 충분한 여백을 더해 보세요.", en: "A night platform gives way to a daytime garden. A larger jump in place or time may need a cue or more breathing space." },
    pair: [
      { id: "scene-night", story: "station", step: 3, title: { ko: "그날 밤", en: "That night" }, note: { ko: "", en: "" } },
      { id: "scene-day", story: "garden", step: 0, title: { ko: "다음 날, 정원", en: "The next day, in the garden" }, note: { ko: "", en: "" } },
    ],
  },
  {
    id: "aspect", label: { ko: "양상 → 양상", en: "Aspect → aspect" },
    explanation: { ko: "같은 순간의 꽃과 정원 전체를 차례로 보여 줍니다. 사건을 진행하기보다 장소의 공기를 느끼게 합니다.", en: "Move from the flower to the whole garden at the same moment. The sequence explores an atmosphere instead of advancing an action." },
    pair: [
      { id: "aspect-flower", story: "garden", step: 3, detail: "object", title: { ko: "첫 꽃", en: "The first flower" }, note: { ko: "", en: "" } },
      { id: "aspect-garden", story: "garden", step: 3, title: { ko: "같은 순간의 정원", en: "The garden at that moment" }, note: { ko: "", en: "" } },
    ],
  },
  {
    id: "unrelated", label: { ko: "불연속", en: "Non-sequitur" },
    explanation: { ko: "편지와 물뿌리개를 설명 없이 붙였습니다. 독자가 둘의 관계를 찾게 되므로 의도에 맞는지 확인하세요.", en: "A letter is followed by a watering can without an explained link. The reader will search for a connection; decide whether that is your intent." },
    pair: [
      { id: "unrelated-envelope", story: "letter", step: 1, detail: "object", title: { ko: "파란 봉투", en: "A blue envelope" }, note: { ko: "", en: "" } },
      { id: "unrelated-water", story: "garden", step: 1, title: { ko: "떨어지는 물방울", en: "Falling water" }, note: { ko: "", en: "" } },
    ],
  },
];
