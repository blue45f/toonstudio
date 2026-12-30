import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { StoryDirection } from "./story-continuation";
import { payoffThread, type PayoffTopic } from "./story-payoff";
import { matchSubplot, type StoryThread } from "./story-subplots";

// 기존 목록의 소재와 작가가 직접 입력한 소품을 구분한다. 임의의 분석 문장을 대본에 넣지 않는다.
export type StoryMotif = string | { readonly prop: string } | { readonly payoff: PayoffTopic; readonly episode: number };

export function propName(raw: string) {
  const word = raw.normalize("NFC").trim().replace(/[ \t]+/gu, " ");
  if (word.length > 24 || !/[가-힣a-zA-Z]/u.test(word) || !/^[가-힣a-zA-Z0-9]+(?:[ -][가-힣a-zA-Z0-9]+)*$/u.test(word)) return "";
  return word;
}

export function selectedStoryThread(motif: StoryMotif, direction: StoryDirection, ko: boolean): StoryThread | undefined {
  if (typeof motif === "string") return matchSubplot(direction, ko, [motif]);
  if (motif && "payoff" in motif) {
    if (!Number.isSafeInteger(motif.episode) || motif.episode < 1) return;
    return payoffThread(motif.payoff, direction, ko);
  }
  if (typeof motif?.prop !== "string") return undefined;
  const prop = propName(motif.prop);
  if (!prop) return undefined;
  if (!ko) return englishThread(prop, direction);

  const object = resolveJosa`${prop}을(를)`;
  const subject = resolveJosa`${prop}이(가)`;
  if (direction === "relationship") return [
    ["전하지 못한 선물", `${object} 포장하다가 리본을 푼다.`, "“이걸 주면, 또 미안하다고 하겠지.”", "포장지 안쪽에 오래전 둘이 그린 집이 있다."],
    ["다른 색연필", "그림 속 집에 작은 창문을 하나 그려 넣는다.", "“저 방은 네가 쓰기로 했잖아.”", "창틀에 그린 선이 종이 반대편까지 배어 나온다."],
    ["빈 의자", `그 집을 그리던 벤치에 ${object} 올려둔다.`, "“딱 해 질 때까지만 기다리자.”", "벤치 밑에서 굴러 나온 색연필 하나가 발끝에 닿는다."],
    ["이름 두 글자", "색연필 끝의 낡은 이름표를 엄지로 편다.", "“아직도 이걸 쓰네.”", "맞은편에서 누군가 똑같은 연필을 손가락 사이로 굴린다."],
    ["다시 그리는 집", `${object} 건네고 둘이 포장지를 펼친다.`, "“이번엔 네가 문을 그려 줘.”", "두 사람이 각자 그린 길이 문 앞에서 만난다."],
  ];
  if (direction === "reversal") return [
    ["반납함", `반납함에 ${object} 넣고 빈손을 턴다.`, "“이걸로 끝이야.”", "등 뒤에서 반납함이 한 번 더 덜컹댄다."],
    ["영수증 두 장", "반납증을 뽑는데 종이 두 장이 겹쳐 나온다.", "“두 개를 넣은 적은 없는데.”", "두 번째 반납증에 내일 날짜가 찍혀 있다."],
    ["되돌아온 물건", `빈 가방 안에서 방금 반납한 ${subject} 나온다.`, "“누가 돌려놓은 거야?”", "가방 안쪽에 반납함과 똑같은 손잡이가 달려 있다."],
    ["안쪽 문", "가방 속 손잡이를 당기자 반납함 앞이 보인다.", "“여기서 저쪽이 보여.”", "반대쪽에서 누군가 빈 가방을 어깨에 멘다."],
    ["받는 쪽", `반납함을 열자 맞은편의 손이 ${object} 내민다.`, "“그 손목의 점, 나도 있는데.”", "반납함 너머에서 하루 전의 내가 이쪽을 본다."],
  ];
  return [
    ["파란 실", `${object} 들어 올리자 바닥까지 파란 실 한 올이 따라온다.`, "“어디까지 이어진 거지?”", "실 끝이 닫힌 문 아래로 빨려 들어간다."],
    ["문틈의 신호", "실을 살짝 당기자 문 너머에서 세 번 당겨 온다.", "“한 번 더.”", "이번에는 문 안쪽에서 빗장이 풀린다."],
    ["세 번째 서랍", `${object} 들고 문 안으로 들어가 파란 실을 따라간다.`, "“여기서 끊겼어.”", "세 번째 서랍 틈에 파란 매듭이 끼어 있다."],
    ["두 가닥", "서랍을 열자 실이 두 가닥으로 갈라진다.", "“팽팽한 쪽을 따라가자.”", "한 가닥이 벽에 걸린 액자 뒤에서 팽팽해진다."],
    ["사진 속 매듭", `방 안의 사진 속에도 ${subject} 보인다. 같은 자리에 파란 실이 묶여 있다.`,
      "“사진을 찍을 때도 저 사람이 있었구나.”", "사진 속 손을 따라 시선을 옮기자 커튼 뒤에서 실타래가 굴러 나온다."],
  ];
}

function englishThread(prop: string, direction: StoryDirection): StoryThread {
  if (direction === "relationship") return [
    ["An undelivered gift", `The ribbon comes off the package around the ${prop}.`, "“Giving this back will only make you apologize again.”", "Inside the wrapping is a house they drew together."],
    ["A new window", "A colored pencil adds one window to the house.", "“You wanted that room.”", "The line shows through on the other side of the paper."],
    ["The empty seat", `The ${prop} rests on the bench where they drew the house.`, "“Until sunset. That's all.”", "A colored pencil rolls out from beneath the bench."],
    ["Two initials", "A thumb smooths the faded label on the pencil.", "“You still use these.”", "Across the path, a matching pencil twirls between familiar fingers."],
    ["The front door", `They unwrap the ${prop} and spread the drawing flat.`, "“You draw the door this time.”", "The two paths they draw meet on the doorstep."],
  ];
  if (direction === "reversal") return [
    ["The return slot", `The ${prop} slides through the return slot.`, "“There. It's over.”", "The slot clatters again."],
    ["Two receipts", "Two return slips come out together.", "“I only put one thing in.”", "The second slip bears tomorrow's date."],
    ["Back again", `The ${prop} is back inside the empty bag.`, "“Who put this here?”", "The bag has a handle inside, just like the one on the return slot."],
    ["Inside out", "A tug at the handle reveals the return slot from inside.", "“I can see the other side.”", "Someone across the opening shoulders an empty bag."],
    ["On the receiving end", `A hand offers the ${prop} from the other side of the slot.`, "“I've got that mark on my wrist too.”", "Yesterday's version of the same face peers through the slot."],
  ];
  return [
    ["Blue thread", `A blue thread trails to the floor as the ${prop} lifts.`, "“How far does this go?”", "The end slips under a closed door."],
    ["A signal", "One tug draws three short tugs in reply.", "“Once more.”", "The bolt slides back on the other side."],
    ["Third drawer", `With the ${prop} in hand, the lead follows the thread inside.`, "“It ends here.”", "A blue knot is caught in the third drawer."],
    ["Two strands", "Inside the drawer the thread splits in two.", "“Follow the tight one.”", "One strand pulls taut behind a picture frame."],
    ["A familiar knot", `In the photograph the same blue thread is tied around the ${prop}.`, "“So they were here when this was taken.”", "A spool rolls out from behind the curtain."],
  ];
}
