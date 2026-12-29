import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { StoryDirection } from "./story-continuation";
import { sharedStoryProp } from "./story-sequence-scenes";

type Response = readonly [action: string, dialogue: string, actionEn: string, dialogueEn: string];
type Responses = Readonly<Record<StoryDirection, Response>>;

// 사건에서 이미 등장한 소재를 먼저 쓴다. 다음 장면의 결말을 앞당겨 보여 주지 않는다.
const situations: readonly (Responses & { cue: RegExp })[] = [
  {
    cue: /(?<![가-힣])(?:편지|봉투|우편물|엽서|쪽지|초대장)|\b(?:envelopes?|letters?|postcards?|invitations?|handwritten notes?)\b/iu,
    clue: ["종이를 빛에 비스듬히 비춘다.", "여기 이름을 한 번 지웠네.", "tilts the paper toward the light.", "Someone erased a name here."],
    relationship: ["읽다 말고 옆자리를 비운다.", "나머지는 같이 읽을래?", "stops reading and makes room.", "Want to read the rest together?"],
    reversal: ["첫 글자를 손끝으로 따라 쓴다.", "잠깐, 이거 내 글씨잖아.", "traces the first letter with a finger.", "Wait. That’s my handwriting."],
  },
  {
    cue: /승강장|기차표|개찰구|열차|승차권|지하철|(?<!전)기차|\b(?:platforms?|trains?|subways?|tickets?)\b/iu,
    clue: ["노선도에서 방금 지나온 역을 짚는다.", "우리 한 정거장 건너뛴 거 알아?", "points at the last stop on the route map.", "Did you notice we skipped a stop?"],
    relationship: ["발끝을 노란 선 안쪽으로 거둔다.", "한 대만 더 보내자. 아직 할 말이 남았어.", "steps back behind the yellow line.", "Let’s catch the next one. I’m not done yet."],
    reversal: ["다시 들린 안내 방송에 고개를 든다.", "방금 내 이름을 불렀어.", "looks up at the announcement.", "They just called my name."],
  },
  {
    cue: /통화|전화|무전기|녹음|잡음|목소리|수화기|\b(?:voices?|radios?|calls?|recordings?|phones?)\b/iu,
    clue: ["말이 끊길 때마다 나는 소리에 귀를 기울인다.", "뒤에서 누가 숫자를 세고 있어.", "listens closely in the pauses.", "Someone’s counting in the background."],
    relationship: ["목을 가다듬고 애써 웃는다.", "목소리 좀 더 듣고 싶어서 그래.", "clears their throat and tries a smile.", "I just wanted to hear your voice a little longer."],
    reversal: ["입을 다물고 다음 말을 기다린다.", "저건 어제 내가 한 말인데.", "falls silent and waits for the next words.", "That’s what I said yesterday."],
  },
  {
    cue: /등대|불빛|손전등|\b(?:lighthouses?|flashlights?|beacons?)\b/iu,
    clue: ["눈을 가렸다 떼며 빛의 간격을 센다.", "세 번째만 조금 길어.", "counts the flashes between blinks.", "The third one lasts longer."],
    relationship: ["두 손으로 눈가에 그늘을 만들어 준다.", "안 보이면 내 쪽으로 더 와.", "cups both hands to shade the other’s eyes.", "Come closer if you can’t see."],
    reversal: ["눈을 감았다가 한쪽씩 뜬다.", "눈을 감아도 저 빛이 보여.", "shuts both eyes, then opens one at a time.", "I can still see it with my eyes closed."],
  },
  {
    cue: /인화한 사진|사진을 뒤집|폴라로이드|\b(?:printed photos?|polaroids?)\b/iu,
    clue: ["사진 한쪽에 비친 유리창을 들여다본다.", "사람이 한 명 더 있어.", "peers at a reflection in the corner of the photo.", "There’s one more person."],
    relationship: ["사진의 접힌 모서리를 손톱으로 편다.", "이때 네가 웃어 줘서 얼마나 다행이었는지 몰라.", "smooths a bent corner of the photo.", "I was so glad you smiled that day."],
    reversal: ["사진을 뒤집어 날짜를 확인한다.", "내일 날짜야.", "turns the photo over to check the date.", "That’s tomorrow."],
  },
];

const reactions: readonly Responses[] = [
  {
    clue: ["손을 들어 잠깐 기다리라는 신호를 보낸다.", "처음부터 한 번만 더 해 볼래?", "holds up a hand for a moment.", "Can we try that again from the start?"],
    relationship: ["내밀었던 손을 거두려다 기다린다.", "오늘은 내가 먼저 사과할게.", "almost pulls back a hand, then waits.", "Let me be the first to say sorry this time."],
    reversal: ["가만히 입꼬리를 올린다.", "이제야 눈치챘어?", "allows a small smile.", "You only just figured it out?"],
  },
  {
    clue: ["걸음을 멈추고 방금 있던 곳을 돌아본다.", "아까랑 뭐가 달라졌는지 알겠어.", "stops and looks back.", "I know what changed."],
    relationship: ["한참 망설이다 반걸음 다가선다.", "이번에는 나도 같이 갈래.", "hesitates, then steps closer.", "I’d like to come along this time."],
    reversal: ["두 손을 등 뒤로 감추고 한 발 물러난다.", "그 얘기, 아직 아무한테도 안 했는데.", "takes a step back, hands behind their back.", "I haven’t told anyone about that yet."],
  },
  {
    clue: ["손가락을 하나씩 접다가 넷째에서 멈춘다.", "하나가 비어.", "counts on their fingers and stops at four.", "One’s missing."],
    relationship: ["대답 대신 고개를 끄덕이고 한참 만에 입을 연다.", "사실 나도 무서웠어.", "nods and finally speaks.", "I was scared too."],
    reversal: ["무릎에 묻은 먼지를 털고 일어선다.", "이번엔 내 차례지?", "brushes dust off their knees and stands.", "My turn now, right?"],
  },
];

function propResponse(event: string, direction: StoryDirection): Response | undefined {
  const prop = sharedStoryProp(event, event);
  if (!prop) return undefined;
  const object = resolveJosa`${prop}을(를)`;
  const responses: Responses = {
    clue: [`${object} 빛 쪽으로 돌려 흠집을 살핀다.`, "여기만 닳았어.", "turns it to the light.", "Only this part is worn."],
    relationship: [`${object} 내밀었다가 손바닥을 편 채 기다린다.`, "직접 돌려주고 싶었어.", "holds it out and waits.", "I wanted to give it back in person."],
    reversal: [`${object} 쥔 손을 천천히 편다.`, "똑같은 게 나한테도 있어.", "slowly opens a hand.", "I have one just like this."],
  };
  return responses[direction];
}

export function episodeReplyText(
  event: string, opening: string, speaker: string, number: number, direction: StoryDirection, ko: boolean,
  used: ReadonlySet<string>,
) {
  const match = (text: string) => {
    const context = text.replace(/\bletter\s+by\s+letter\b/giu, "");
    return situations.find(item => item.cue.test(context))?.[direction];
  };
  const specific = match(event) ?? (ko ? propResponse(event, direction) : undefined) ?? match(opening);
  const pronouns = new Map([["나", "내가"], ["너", "네가"], ["저", "제가"]]);
  const subject = ko ? pronouns.get(speaker) ?? resolveJosa`${speaker || "주인공"}이(가)`
    : /^(?:I|you|they|we)$/iu.test(speaker) ? "The speaker" : speaker || "The lead";
  const voice = speaker ? speaker + ": " : "";
  const options = [specific, ...reactions.map((_, i) => reactions[(number + i) % reactions.length]?.[direction])];
  for (const pair of options) {
    if (!pair) continue;
    const action = `${subject} ${ko ? pair[0] : pair[2]}`;
    const line = `${voice}“${ko ? pair[1] : pair[3]}”`;
    if (!used.has(action) && !used.has(line)) return `${action}\n${line}`;
  }
  return null;
}
