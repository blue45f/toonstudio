import type { StoryDirection } from "./story-continuation";
import type { StoryThread } from "./story-subplots";

/** 분석에서 찾은 임의 문장이나 이름 대신 검토한 소재만 초안에 전달한다. */
const TOPICS = ["편지", "약속", "열쇠", "일기", "반지", "예언", "비밀", "봉인", "정체", "표식"] as const;
export type PayoffTopic = typeof TOPICS[number];

export function isPayoffTopic(value: unknown): value is PayoffTopic {
  return typeof value === "string" && TOPICS.some(topic => topic === value);
}

type Bilingual = readonly [ko: string, en: string];
interface TopicIdea {
  readonly en: string;
  readonly clue: Bilingual;
  readonly relationship: Bilingual;
  readonly reversal: Bilingual;
}

// 모든 내용은 작가가 선택해 편집할 수 있는 새 제안이다. 원고에서 추론한 실제 정답이라고 주장하지 않는다.
const IDEAS: Record<PayoffTopic, TopicIdea> = {
  편지: {
    en: "letter",
    clue: ["편지의 접힌 모서리와 보관 기록을 맞춰 보자 누가 처음 편지를 숨겼는지 확인된다.", "The fold in the letter matches the archive record and identifies who first hid it."],
    relationship: ["편지를 쓴 사람이 직접 읽어 주며 전하지 못했던 말을 끝까지 전한다.", "The author reads the letter aloud and finally says what was left unsaid."],
    reversal: ["편지의 숨은 답신을 펼치자 보내는 사람과 받는 사람이 뒤바뀌어 있었다.", "An overlooked reply reveals that the letter's supposed sender and recipient were reversed."],
  },
  약속: {
    en: "promise",
    clue: ["약속의 날짜를 기록과 대조해 오해했던 시간과 장소가 확인된다.", "Comparing the promise with the dated record reveals the misunderstood time and place."],
    relationship: ["약속을 기억한 두 사람이 사정을 털어놓고 이제 지킬 수 있는 약속을 함께 정한다.", "Both people explain why they remember the promise differently and agree on one they can keep."],
    reversal: ["약속의 원래 기록을 확인하자 기다리기로 한 사람은 반대쪽이었다는 사실이 드러난다.", "The original promise reveals that the other person was meant to do the waiting."],
  },
  열쇠: {
    en: "key",
    clue: ["열쇠의 각인과 일치하는 자물쇠를 찾아 열고, 오래 찾던 기록을 확인한다.", "The key's engraving matches a lock; opening it reveals the record they sought."],
    relationship: ["열쇠를 맡긴 사람이 돌아와 맡긴 이유를 설명하고 문을 함께 연다.", "The keeper of the key returns, explains why it was entrusted, and opens the door together with them."],
    reversal: ["열쇠를 돌리자 잠긴 상자가 아니라 그 상자를 숨겨 놓은 벽이 열린다.", "Turning the key opens the wall that concealed the chest, not the chest itself."],
  },
  일기: {
    en: "diary",
    clue: ["일기의 누락된 날짜를 다른 기록과 맞추자 당시 일어난 사건의 순서가 확인된다.", "The diary's missing date matches another record and establishes the sequence of events."],
    relationship: ["일기를 쓴 사람이 오해받았던 대목을 설명하고 솔직한 대화를 시작한다.", "The diary's author explains the misunderstood entry and begins an honest conversation."],
    reversal: ["일기의 마지막 장을 대조하자 두 사람의 것으로 알았던 기록이 한 사람의 기록이었다.", "The last page shows that two supposedly separate diary entries came from the same person."],
  },
  반지: {
    en: "ring",
    clue: ["반지 안쪽의 각인과 기록이 맞아떨어져 원래 주인과 물건의 이동 경로가 확인된다.", "The ring's inscription matches a record and identifies its first owner and journey."],
    relationship: ["반지를 돌려주며 두 사람이 그것을 간직했던 진짜 이유를 이야기한다.", "Returning the ring gives both people a chance to explain why they kept it."],
    reversal: ["반지 안쪽에서 발견한 새 각인으로 두 반지를 같은 물건으로 착각했다는 사실이 드러난다.", "A second inscription reveals that two different rings had been mistaken for one."],
  },
  예언: {
    en: "prophecy",
    clue: ["예언의 문장을 처음 기록한 순서대로 읽자 비유가 가리키던 사건이 확인된다.", "Reading the prophecy in its original order identifies the event described by its metaphor."],
    relationship: ["예언 때문에 멀어졌던 두 사람이 각자의 선택을 말하고 운명 대신 서로를 선택한다.", "The people separated by the prophecy explain their choices and choose each other instead of fate."],
    reversal: ["예언을 남긴 기록의 시점을 확인하자 미래의 일이 아니라 이미 벌어진 일을 묘사했다는 사실이 드러난다.", "The prophecy's date reveals that it described an event that had already happened."],
  },
  비밀: {
    en: "secret",
    clue: ["비밀에 관한 서로 다른 기록을 대조해 마지막으로 빠졌던 사실을 확인한다.", "Comparing the conflicting accounts of the secret reveals the last missing fact."],
    relationship: ["비밀을 지켰던 사람이 직접 사실을 말하고 왜 숨겼는지 설명한다.", "The person keeping the secret explains the truth and why it was withheld."],
    reversal: ["비밀의 원래 증언이 공개되자 숨겼다고 믿었던 사람이 오히려 사실을 지키려 했음이 드러난다.", "The original testimony reveals that the suspected keeper of the secret was trying to preserve the truth."],
  },
  봉인: {
    en: "seal",
    clue: ["봉인의 기록을 확인한 뒤 올바른 순서를 맞춰 안에 남겨진 증거를 찾는다.", "The record of the seal supplies the correct sequence and reveals the evidence within."],
    relationship: ["봉인을 함께 지키던 두 사람이 그때의 선택을 설명하고 책임을 나눈다.", "The two guardians of the seal explain their choices and share responsibility."],
    reversal: ["봉인의 양면을 확인하자 안쪽을 가둔 것이 아니라 바깥의 것을 막기 위한 장치였음이 드러난다.", "Examining both sides reveals the seal kept something outside rather than trapping what was within."],
  },
  정체: {
    en: "identity",
    clue: ["정체를 둘러싼 기록의 시간과 증언이 일치해 실제 이름이 확인된다.", "The matching timeline and testimony establish the identity's real name."],
    relationship: ["정체를 숨겼던 사람이 본래 이름을 직접 밝히고 상대의 판단을 기다린다.", "The person concealing their identity gives their real name and waits for the other's judgment."],
    reversal: ["정체를 증명할 기록을 맞추자 하나의 이름을 서로 다른 두 사람이 사용했다는 사실이 드러난다.", "The identity records reveal that two different people had used the same name."],
  },
  표식: {
    en: "mark",
    clue: ["표식의 방향과 다른 기록의 기호를 대조해 그것이 가리킨 장소가 확인된다.", "The direction of the mark matches another symbol and identifies the location it indicated."],
    relationship: ["표식을 처음 새긴 이유를 두 사람이 이야기하며 그 의미를 함께 되찾는다.", "The two people explain why the mark was first made and recover its meaning together."],
    reversal: ["표식을 반대로 비춰 보자 경고로 믿었던 기호가 실제로는 안내였음이 드러난다.", "Reversing the mark reveals that what looked like a warning was actually a guide."],
  },
};

export function payoffThread(topic: PayoffTopic, direction: StoryDirection, ko: boolean): StoryThread | undefined {
  if (!isPayoffTopic(topic)) return;
  const idea = IDEAS[topic];
  const answer = idea[direction];
  if (!answer) return;
  const name = ko ? `‘${topic}’` : `the ${idea.en}`;
  if (ko) {
    if (direction === "relationship") return [
      ["남겨 둔 말", `${name} 이야기를 꺼내고 상대가 기억하는 순간을 먼저 묻는다.`, "“그때 어떤 마음이었어?”", "상대는 잠시 숨을 고른 뒤 이야기를 시작한다."],
      ["다른 기억", "두 사람이 떠올리는 사건의 순서를 각자 설명한다.", "“우리가 기억한 게 달랐구나.”", "한 사람이 말하지 못했던 대목을 털어놓는다."],
      ["듣는 시간", "오해한 대목을 바로 따지지 않고 상대의 말을 듣는다.", "“끝까지 듣고 싶어.”", "둘 사이에 길게 놓였던 침묵이 짧아진다."],
      ["다시 확인", `${name}에 대해 서로 같은 사실을 알고 있는지 확인한다.`, "“이제는 직접 말해 줘.”", "상대는 고개를 끄덕이고 답할 준비를 한다."],
      ["전하지 못한 답", answer[0], "“이제 그때를 다르게 기억할 수 있겠어.”", "두 사람은 다음에 할 일을 함께 정한다."],
    ];
    if (direction === "reversal") return [
      ["당연한 답", `${name}에 대해 모두가 믿고 있던 설명을 먼저 정리한다.`, "“이 설명만 맞으면 끝이야.”", "한 가지 작은 사실만 설명되지 않는다."],
      ["어긋난 조각", "서로 맞아야 할 두 근거가 어긋난 부분을 발견한다.", "“왜 이 부분만 다르지?”", "기존 설명에 금이 가기 시작한다."],
      ["다른 시선", "처음부터 다르게 해석했을 가능성을 놓고 기록을 다시 살핀다.", "“반대로 생각해 보자.”", "전에 지나친 근거 하나가 새 의미를 얻는다."],
      ["마지막 대조", `${name}의 기존 설명과 새 가설을 나란히 검토한다.`, "“어느 쪽이 실제 근거와 맞는지 보자.”", "마지막 확인만 남는다."],
      ["바뀐 답", answer[0], "“처음부터 다른 뜻이었구나.”", "주인공은 바뀐 사실에 맞춰 다음 선택을 한다."],
    ];
    return [
      ["남은 단서", `${name}에 관해 앞서 확인한 근거와 아직 모르는 점을 구분한다.`, "“확실한 것부터 다시 보자.”", "확인할 기록 하나가 남는다."],
      ["기록 대조", "단서가 나온 순서와 서로 모순되는 부분을 살핀다.", "“여기서부터 확인하면 돼.”", "두 기록에서 같은 작은 표시를 찾는다."],
      ["한 가지 확인", "확인할 수 있는 근거를 직접 대조하고 추측 하나를 지운다.", "“이건 답이 아니었어.”", "남은 가설의 확인 순서가 정해진다."],
      ["마지막 근거", `${name}의 답을 밝혀 줄 마지막 근거를 확인한다.`, "“이번에는 근거로 확인할 수 있어.”", "숨겨진 답의 윤곽이 드러난다."],
      ["확인된 답", answer[0], "“이제 앞의 단서들이 이어져.”", "주인공은 확인한 답을 기록하고 다음 행동을 정한다."],
    ];
  }
  if (direction === "relationship") return [
    ["Unsaid words", `The lead brings up ${name} and asks what the other person remembers.`, "“What did you feel then?”", "The other person takes a breath before answering."],
    ["Different memories", "Each person describes the sequence of events as they remember it.", "“We remembered it differently.”", "One admits the part they could not say before."],
    ["Time to listen", "They listen without immediately challenging the other account.", "“I want to hear the rest.”", "The silence between them grows shorter."],
    ["Check together", `They check what they both know about ${name}.`, "“Tell me directly this time.”", "The other person prepares to answer."],
    ["Words finally spoken", answer[1], "“I can remember that day differently now.”", "They decide together what to do next."],
  ];
  if (direction === "reversal") return [
    ["The obvious answer", `The lead reviews the explanation everyone accepted about ${name}.`, "“If this is right, we're done.”", "One small fact still does not fit."],
    ["A mismatch", "Two pieces of evidence fail to agree where they should.", "“Why is only this part different?”", "The accepted explanation begins to crack."],
    ["Another angle", "They examine the record again under a different interpretation.", "“Let's think of it the other way.”", "An overlooked fact takes on a new meaning."],
    ["Final comparison", `They compare the accepted explanation of ${name} with the new possibility.`, "“Which one matches the evidence?”", "Only the final verification remains."],
    ["The answer changes", answer[1], "“It meant something different all along.”", "The lead makes the next choice using the changed facts."],
  ];
  return [
    ["The remaining clue", `The lead separates the known evidence about ${name} from the open questions.`, "“Let's start with what we know.”", "One record remains to be checked."],
    ["Compare records", "They check the order and contradictions in the earlier evidence.", "“We can start here.”", "The same small sign appears in both records."],
    ["One confirmation", "They compare verifiable evidence directly and discard one guess.", "“That wasn't the answer.”", "They establish how to check the remaining possibility."],
    ["The last piece", `They verify the final piece of evidence about ${name}.`, "“This time we can confirm it.”", "The hidden answer begins to take shape."],
    ["The confirmed answer", answer[1], "“Now the earlier clues fit.”", "The lead records the answer and decides what to do next."],
  ];
}
