import { resolveJosa } from "@/shared/lib/resolve-josa";
import { handDetail } from "./script-word-cues";
import type { StoryDirection } from "./story-continuation";
import { availableSubplots, fillIntervals, matchSubplot, placeStoryThread, type SceneTurn, type StoryThread } from "./story-subplots";

const korean: Record<StoryDirection, StoryThread> = {
  clue: [
    ["잉크가 마르기 전", "발밑에 놓인 지도를 펴자 손가락에 붉은 잉크가 묻는다.", "“누가 방금 여기 있었어.”", "길 하나가 그 자리에서 조금씩 길어진다."],
    ["길을 지우는 손", "지도에서 방금 지나온 길을 손으로 문지른다. 뒤쪽의 가로등이 차례로 꺼진다.", "“지워지는 건 길뿐일까?”", "전화기에서 집 주소가 사라진다."],
    ["내 발보다 한 걸음", "왼쪽으로 갈 듯 발을 뻗다가 멈춘다. 지도 위의 점은 혼자서 왼쪽으로 돈다.", "“따라오는 게 아니야. 날 앞질러 가고 있어.”", "붉은 점이 멈춘 곳에 두 번째 점이 나타난다."],
    ["겹치는 두 점", "두 점 사이에 손가락을 대자 종이 너머에서 다른 손끝이 닿는다.", "“거기 누구 있어?”", "접힌 종이 안쪽에서 나와 똑같은 목소리가 대답한다."],
    ["종이 반대편", "붉은 선을 따라 지도를 반으로 접는다. 종이 두께만 한 틈이 사람 하나 지나갈 만큼 벌어진다.", "“이번엔 내가 길을 그릴게.”", "종이 너머에서 잉크 묻은 손이 내 손을 잡는다."],
  ],
  relationship: [
    ["보내지 못한 말", "오래된 대화창에 ‘잘 지내?’를 썼다가 한 글자씩 지운다.", "“이제 와서 무슨 말을 해.”", "빈 입력창 위에 ‘상대방이 입력 중입니다’가 뜬다."],
    ["삼 분", "입력 중이라는 표시가 사라졌다 돌아오기를 세 번 반복한다. 시계가 딱 삼 분을 건너간다.", "“우리, 또 이러고 있네.”", "두 사람이 매일 만나던 장소의 사진이 도착한다."],
    ["먼저 온 대답", "한참 만에 도착한 문장은 지웠던 인사에 대한 답이다. ‘아니, 별로.’", "“너도 기다렸어?”", "이번에는 망설임 없이 ‘응’이 돌아온다."],
    ["읽음", "‘미안해’를 보낸 직후 상대가 보낸 똑같은 세 글자가 그 아래 붙는다.", "“그날은 내가 먼저 말했어야 했어.”", "화면 너머에서 통화 요청이 들어온다."],
    ["같은 곳에서", "전화기를 귀에 대자 바로 뒤에서도 똑같은 숨소리가 들린다.", "“이제는 얼굴 보고 얘기할래.”", "두 사람이 동시에 전화를 끊는다. 이번엔 아무도 돌아서지 않는다."],
  ],
  reversal: [
    ["늦게 움직인 그림자", "한 걸음 옮긴 뒤 발을 멈춘다. 그림자는 한 박자 더 걸어간다.", "“잠깐. 난 아직 여기 있는데.”", "그림자가 먼저 손을 들어 입을 가린다."],
    ["꺼지지 않는 빛", "불을 끄자 다른 그림자는 전부 사라진다. 한 사람의 윤곽만 선명해진다.", "“빛이 어디서 오는 거지?”", "바닥에서 눈부신 빛이 위로 쏟아진다."],
    ["발밑의 신호", "그림자가 손끝으로 바닥을 두드린다. 어릴 때 둘만 알던 구조 신호다.", "“날 따라 하는 게 아니었구나.”", "구조 신호가 끝나자 이번에는 내 손이 저절로 움직인다."],
    ["한 박자 차이", "손을 주머니에 넣으려 하지만 그림자가 손목을 놓지 않는다.", "“그럼 지금까지 누가 누굴 움직인 거야?”", "그림자가 똑바로 선 채 천천히 고개를 든다."],
    ["빛이 닿는 쪽", "바닥에 손을 짚고 그림자와 손바닥을 맞댄다. 위아래가 뒤집힌다.", "“구해 달라고 한 건 나였어.”", "빛 속을 걸어가는 사람의 발밑에 내가 납작하게 붙어 있다."],
  ],
};
const english: Record<StoryDirection, StoryThread> = {
  clue: [
    ["Wet ink", "A map lies underfoot. Red ink comes off on a fingertip.", "“Someone was just here.”", "A line on the map grows longer."],
    ["Erased roads", "A thumb rubs out a road. Streetlights go dark in its wake.", "“What else will disappear?”", "The home address vanishes from the phone."],
    ["One step ahead", "A foot feints left and stops. The dot on the map turns left on its own.", "“It’s ahead of me.”", "A second dot appears beside the first."],
    ["Between the dots", "A finger presses between the dots. A fingertip presses back.", "“Who’s there?”", "An identical voice answers from the fold."],
    ["The other side", "The map folds along the red line. The fold opens into a passage.", "“My turn to draw the route.”", "An ink-stained hand reaches through and takes mine."],
  ],
  relationship: [
    ["Unsent", "A message in an old chat reads ‘How are you?’ It disappears letter by letter.", "“It’s been too long.”", "A typing indicator appears."],
    ["Three minutes", "The dots vanish and return three times. Three minutes pass.", "“Here we go again.”", "A photo of the old meeting spot arrives."],
    ["An early reply", "A reply to the deleted greeting arrives. ‘Not great.’", "“Were you waiting too?”", "The answer is immediate. ‘Yes.’"],
    ["Read", "Two identical apologies appear a second apart.", "“I should have said it first.”", "The phone rings."],
    ["In the same place", "A breath comes through the phone and from just behind.", "“Let’s talk face to face.”", "Both hang up. This time neither turns away."],
  ],
  reversal: [
    ["A late shadow", "A foot stops. Its shadow takes one more step.", "“I’m still here.”", "The shadow raises a hand to its lips first."],
    ["Lights out", "The lights go out. All but one shadow disappears.", "“Where’s that light coming from?”", "A beam of light shoots up from the ground."],
    ["A signal below", "The shadow taps out a childhood distress signal.", "“You weren’t copying me.”", "As the signal ends, my hand moves on its own."],
    ["A beat apart", "A hand reaches for a pocket. The shadow holds on to the wrist.", "“Which one of us is in charge?”", "The shadow stands upright and looks up."],
    ["Into the light", "Two palms meet on the floor. The world turns upside down.", "“I’m the one who called for help.”", "I am flat on the ground, at the feet of someone walking away."],
  ],
};

// 특정 사건을 정한 회차에는 다른 이야기의 소품이나 결말을 끼워 넣지 않는다.
const bridges: Record<StoryDirection, StoryThread> = {
  clue: [
    ["첫 단서", "눈에 띄지 않던 자국을 손끝으로 짚어 본다.", "“한 번만 더 확인해 보자.”", "처음엔 보이지 않던 흔적이 눈에 들어온다."],
    ["어긋난 시간", "처음부터 차례로 적어 보던 손이 한곳에서 멈춘다.", "“그런데 시간이 안 맞아.”", "처음 들었던 설명과 지금 본 장면이 겹친다."],
    ["빈자리", "두 번의 이야기를 나란히 놓자 한 사람의 이름만 비어 있다.", "“빠진 게 하나 있어.”", "뒤늦게 떠오른 이름을 조용히 불러 본다."],
    ["마지막 확인", "처음 단서를 발견한 자리에 다시 선다.", "“내가 직접 갈게.”", "대답 대신 다급한 발소리가 가까워진다."],
    ["맞춰진 조각", "한참 떨어져서 바라보자 흩어진 흔적이 이어진다.", "“이제야 알겠어.”", "처음의 흔적과 지금 눈앞의 모습이 하나로 이어진다."],
  ],
  relationship: [
    ["꺼내지 못한 말", "돌아서려던 사람을 불러 세운다.", "“잠깐만, 나 할 말이 있어.”", "한참 기다렸던 대답이 뜻밖의 질문으로 돌아온다."],
    ["머뭇거림", "마주 보지 못하고 나란히 서서 말문을 연다.", "“그날 얘기, 지금 해도 돼?”", "잡으려던 손이 허공에 멈춘다."],
    ["같은 마음", "똑같은 순간을 서로 다른 말로 기억하고 있다.", "“너도 그랬어?”", "서로의 표정을 살피던 두 사람이 동시에 웃음을 터뜨린다."],
    ["남은 거리", "물러서려다 상대의 떨리는 손을 본다.", "“이번에는 피하지 않을게.”", "두 걸음 떨어졌던 거리가 한 걸음으로 좁혀진다."],
    ["마주 보는 순간", "마지막까지 미뤄 둔 말을 천천히 꺼낸다.", "“들어 줘서 고마워.”", "나란히 선 두 사람의 걸음이 서서히 맞아 간다."],
  ],
  reversal: [
    ["첫 균열", "방금 본 장면을 똑같이 재현해 본다.", "“분명히 봤는데.”", "방금 전의 장면을 정반대로 말하는 목소리가 들린다."],
    ["낯선 시선", "누군가 이쪽을 지켜보고 있다는 걸 깨닫는다.", "“어디부터 보고 있었어?”", "대답을 기다리는 사이에 말소리가 끊긴다."],
    ["뒤집힌 순서", "시간을 거슬러 올라가자 사건의 앞뒤가 달라진다.", "“처음부터 거꾸로였어.”", "머릿속에서 두 장면의 순서가 바뀐다."],
    ["선택의 대가", "한쪽을 택하자 기다렸다는 듯 다른 길이 열린다.", "“내가 고른 줄 알았지.”", "이미 정해진 대답이 한발 먼저 들려온다."],
    ["남은 진실", "처음 들었던 말을 이번에는 거꾸로 읽어 본다.", "“이제 숨길 이유가 없네.”", "모두가 돌아본 곳에는 전혀 다른 사람이 서 있다."],
  ],
};
const englishBridges: Record<StoryDirection, StoryThread> = {
  clue: [
    ["First lead", "A finger traces a faint mark.", "“Let’s check again.”", "A detail comes into focus."],
    ["Missing time", "The timeline has a gap.", "“The times don’t match.”", "The account and the evidence overlap."],
    ["Missing name", "One name is absent from both accounts.", "“Something is missing.”", "A name comes back to mind."],
    ["One last check", "The search returns to its starting point.", "“I’ll go myself.”", "Hurried footsteps approach."],
    ["The connection", "The marks line up from a distance.", "“Now I see it.”", "The first clue finally makes sense."],
  ],
  relationship: [
    ["Unsaid", "A familiar face turns back.", "“Let me speak.”", "An unexpected question comes back."],
    ["Hesitation", "Two people stand side by side.", "“Can we talk about that day?”", "A hand stops in midair."],
    ["Same feeling", "They each remember the moment differently.", "“You too?”", "The two break into laughter."],
    ["A step closer", "An outstretched hand trembles.", "“I won’t run away this time.”", "Two steps apart become one."],
    ["Face to face", "The hardest words finally come out.", "“Thanks for listening.”", "Their footsteps fall into sync."],
  ],
  reversal: [
    ["First crack", "The last scene plays out again.", "“I saw it.”", "A voice describes the exact opposite."],
    ["A watcher", "A pair of eyes meets the light.", "“How much did you see?”", "The voice falls silent."],
    ["Backwards", "The order of events changes in hindsight.", "“It was the other way around.”", "Two memories trade places."],
    ["The price", "A choice opens a second path.", "“I thought it was my decision.”", "The answer arrives before the question."],
    ["What remains", "The first words are read in reverse.", "“No point hiding it now.”", "A stranger stands where everyone is looking."],
  ],
};

const platformMystery: StoryThread = [
  ["십 분 차이", "마주 보는 두 승강장의 전광시계를 번갈아 본다.", "“저쪽은 벌써 열두 시야?”", "건너편에서 같은 외투를 입은 사람이 손을 흔든다."],
  ["같은 소매", "왼쪽 소매의 뜯어진 실밥을 만지다 말고 고개를 든다.", "“설마 저기까지…”", "건너편 사람도 똑같이 해진 소매를 걷는다."],
  ["타지 마", "들어오는 열차 너머로 그 사람이 유리창에 손바닥을 붙인다.", "“뭐라고?”", "입김 서린 유리에 ‘이번 차는 타지 마’가 찍힌다."],
  ["한 발 뒤로", "문이 열려도 승강장에 남는다.", "“이번 차만 보내자.”", "닫히는 문에 내 손자국이 하나 더 찍힌다."],
  ["열두 시", "이쪽 시계도 열두 시가 된다.", "“아, 그래서 그렇게 손을…”", "건너편에서 십 분 전의 내가 열차에 오르려 한다."],
];
const platformReunion: StoryThread = [
  ["떠난 열차", "열차가 떠난 자리에 가방 두 개가 나란히 남는다.", "“너도 안 탔어?”", "상대가 멋쩍게 웃으며 가방을 내려놓는다."],
  ["남은 사람", "가방 손잡이에 걸린 손을 슬쩍 뗀다.", "“네가 먼저 가는 거 보고 가려고.”", "빈 의자 두 개를 사이에 두고 서로 눈치를 본다."],
  ["두 번째 배웅", "나란히 앉아 다음 차 시간을 본다.", "“나 사실 두 대째 보냈어.”", "고개를 돌리니 옆 사람의 귀까지 빨개져 있다."],
  ["다음 차", "새 표를 끊으려다 발길을 돌린다.", "“한 대만 더 보내도 돼?”", "대답 대신 옆자리의 가방이 슬쩍 치워진다."],
  ["같이 갈래", "열차 문이 열리자 두 사람이 동시에 일어선다.", "“이번엔 같이 탈래?”", "한 사람이 먼저 올라 손을 내민다."],
];
const cafeReunion: StoryThread = [
  ["두 잔", "먼저 와 있던 사람이 컵 하나를 밀어 준다.", "“아직도 시럽 안 넣지?”", "컵 홀더에 둘이 헤어지던 날의 날짜가 적혀 있다."],
  ["그날의 자리", "손끝으로 창가 테이블의 흠집을 짚는다.", "“우리 여기서도 싸웠잖아.”", "맞은편에서 짧은 웃음이 새어 나온다."],
  ["못 한 대답", "컵 홀더를 조심스럽게 빼내 뒤집어 본다.", "“그날 무슨 말 하려고 했어?”", "반대편에 ‘가지 마’라고 적혀 있다."],
  ["그때는", "번진 글씨를 손가락으로 문지른다.", "“난 네가 먼저 가고 싶은 줄 알았어.”", "두 사람이 동시에 고개를 젓는다."],
  ["지금은", "빈 컵 홀더를 뒤집고 펜을 건넨다.", "“오늘은 그냥 말로 해 줘.”", "“내일도 여기서 볼래?”"],
];
const signal: StoryThread = [
  ["두 번 울린 소리", "말소리가 끊긴 자리에서 종이 두 번 울린다.", "“낯익은 소린데.”", "바로 옆에서도 같은 종소리가 한 박자 늦게 들린다."],
  ["한 박자 뒤", "손뼉을 한 번 친다. 잡음 사이로 같은 소리가 돌아온다.", "“지금 내 소리가 들려요?”", "숨을 죽이자 건너편에서 먼저 숨을 들이쉰다."],
  ["먼저 온 대답", "소리가 난 쪽으로 다가가자 잡음이 사라진다.", "“어디 계세요?”", "낯익은 목소리가 다급하게 속삭인다. “돌아보지 마.”"],
  ["뒤쪽의 인기척", "발소리 하나가 바로 뒤에서 멈춘다.", "“나한테 왜 이러는 거야?”", "같은 목소리가 등을 떠민다. “이번엔 뛰어!”"],
  ["늦은 경고", "두 걸음 앞까지 달려 나간 순간 서 있던 자리가 무너진다.", "“돌아보지 마.”", "방금 한 경고가 잡음 너머로 돌아가고, 다시 종이 두 번 울린다."],
];

const shoreline: StoryThread = [
  ["밀려온 빛", "파도가 빠질 때마다 물속에서 빛이 한 번씩 깜빡인다.", "“방금 봤어?”", "파도가 멎었는데도 불빛이 한 번 더 깜빡인다."],
  ["세 번, 한 번", "빛이 들어오는 간격에 맞춰 난간을 손끝으로 두드린다.", "“세 번 짧게, 한 번 길게.”", "멀리서 같은 박자로 쇠를 두드리는 소리가 난다."],
  ["응답", "손으로 불빛을 두 번 가렸다 놓는다.", "“거기 누구 있어요?”", "물 밑에서도 꼭 두 번, 빛이 꺼졌다 켜진다."],
  ["바닷물이 빠진 자리", "물이 빠지자 검은 바위 사이로 계단이 모습을 드러낸다.", "“저 계단, 어제도 있었나?”", "젖은 발자국이 계단 아래에서 바로 발밑까지 이어져 있다."],
  ["등 뒤", "물이 빠져나간 자리에 작은 손전등 하나가 놓여 있다.", "“이걸 누가 켠 거지?”", "뒤에서 누군가 두 번, 손전등을 깜빡인다."],
];

// 앞 사건에 이미 등장했고 다음 사건에도 쓰이는 소품만 잇는다. 뒤의 행동이나 결말은 끌어오지 않는다.
const props = /(?<![가-힣])(수첩|일기장|공책|편지|초대장|쪽지|사진|엽서|영수증|기차표|승차권|티켓|열쇠|목걸이|반지|회중시계|나침반|팔찌|배지)(?:을|를|에|에서|와|과|의|은|는|이|가|도|만|로|으로|엔|에는|까지|한테)?(?![가-힣])/gu;

export function sharedStoryProp(before: string, after: string) {
  if (!before || !after) return "";
  const present = new Set(Array.from(before.matchAll(props), match => match[1]));
  for (const match of after.matchAll(props)) if (match[1] && present.has(match[1])) return match[1];
  return "";
}

export function connectStoryProp(prop: string, direction: StoryDirection, step: number): SceneTurn | undefined {
  const object = resolveJosa`${prop}을(를)`;
  if (direction === "relationship") {
    const turns: SceneTurn[] = [
      ["건네지 못한 말", `${object} 건네려다가 다시 품에 안는다.`, "“얼굴을 보면 무슨 말을 하지?”", "입속으로 몇 번을 연습한 인사가 한숨으로 새어 나온다."],
      ["망설임", `${prop} 위에 얹은 손을 천천히 뗀다.`, "“그때도 이 말 한마디를 못 했어.”", "돌아서려던 발끝이 다시 앞을 향한다."],
    ];
    return turns[step];
  }
  if (direction === "reversal") {
    if (step >= 2) return undefined;
    return step === 0
      ? ["같은 흔적", `${object} 뒤집어 보니 낯익은 흠집이 보인다.`, "“내가 낸 자국이잖아.”", "기억 속의 흠집은 반대쪽에 있다."]
      : ["비친 모습", `거울 앞에 ${object} 들어 올린다.`, "“이쪽이 맞아.”", "먼저 움직이는 건 거울 속의 손이다."];
  }
  if (/^(?:열쇠|목걸이|반지|회중시계|나침반|팔찌|배지)$/u.test(prop)) {
    if (step >= 2) return undefined;
    return step === 0
      ? ["새긴 자국", `빛이 비치는 쪽으로 ${object} 천천히 돌린다.`, "“숫자가 새겨져 있어.”", "손가락으로 문지르자 마지막 숫자가 드러난다."]
      : ["마지막 숫자", `${prop} 끝에 새겨진 숫자를 손바닥에 옮겨 적는다.`, "“연도가 아니라 시간이야.”", "손바닥에 쓴 시각까지 딱 일 분이 남았다."];
  }
  const clues: SceneTurn[] = [
    ["눌린 글씨", `${object} 빛에 비스듬히 비춰 본다.`, "“여기 뭔가 더 적혀 있어.”", "글씨를 꾹꾹 눌러 쓴 자국이 드러난다."],
    ["첫 글자", `${prop} 위에 얇은 종이를 대고 연필을 눕혀 문지른다.`, "“한 글자만 더.”", "검게 칠한 종이에 흰 글씨가 떠오른다."],
    ["거꾸로 읽기", `${object} 거꾸로 돌려 글씨를 다시 읽는다.`, "“이제 보인다.”", "흐릿했던 글자들이 하나의 이름으로 이어진다."],
  ];
  return clues[step];
}

function storyThread(direction: StoryDirection, ko: boolean, guided: boolean, clues: readonly string[]) {
  if (guided) return (ko ? bridges : englishBridges)[direction];
  if (!ko) {
    const matches = { clue: /\bmap\b/iu, relationship: /\b(?:messages?|(?:smart)?phones?|calls?)\b/iu, reversal: /\bshadows?\b/iu };
    return clues.some(text => matches[direction].test(text)) ? english[direction] : englishBridges[direction];
  }
  const reunited = clues.some(text => /헤어졌|헤어진|헤어지|이별|다시 만나/u.test(text));
  for (const text of clues) {
    if (/(?:열차|(?<!전)기차|승강장|개찰구|지하철)/u.test(text)) {
      if (direction === "relationship") return platformReunion;
      if (direction === "clue") return platformMystery;
    }
    if (direction === "relationship" && reunited && /카페|커피|아메리카노|라떼|라테/u.test(text)) return cafeReunion;
    if (direction === "clue" && /무전기|수화기|통화|녹음|전화|송신기/u.test(text)) return signal;
  }
  const matches = { clue: /(?<![가-힣])지도(?:를|에|가|는|의|에서)?(?![가-힣])/u, relationship: /문자|메시지|대화창|휴대폰|전화/u, reversal: /그림자/u };
  if (clues.some(text => matches[direction].test(text))) return korean[direction];
  if (direction === "clue" && clues.some(text => /해변|바닷가|방파제|등대|해안|모래사장|갯바위/u.test(text))) return shoreline;
  return bridges[direction];
}

// 마지막 장면이 그대로 남아 있을 때만 그 이야기의 뒷부분을 쓴다.
type Sequel = readonly [thread: StoryThread, first: SceneTurn, second: SceneTurn];
const sequels: Record<StoryDirection, readonly Sequel[]> = {
  clue: [
    [platformMystery,
      ["다른 신호", "십 분 전의 나를 향해 두 팔을 흔들고 전광시계를 가리킨다.", "“타지 마! 시간 좀 봐!”", "건너편의 내가 한 발 물러나 손가락 세 개를 펴 보인다."],
      ["셋을 세면", "마주 보고 손가락을 하나씩 접는다.", "“셋에 같이 돌아서는 거야.”", "돌아선 두 사람이 같은 승강장 유리문에 나란히 비친다."]],
    [signal,
      ["두 걸음", "종이 두 번째로 울리자마자 목소리가 들린 쪽에 대고 외친다.", "“앞으로 두 걸음만 뛰어!”", "발을 구르는 소리가 두 번 들리고 무언가 와르르 무너진다."],
      ["한 사람 더", "무너진 바닥 너머로 손전등을 비춘다.", "“나 말고 거기 또 누가 있어?”", "구멍 가장자리로 먼지투성이 손 하나가 불쑥 올라온다."]],
    [shoreline,
      ["빛이 가리킨 곳", "몸을 돌려 손전등 불빛이 훑고 지나가는 바위를 따라간다.", "“잠깐, 거기 다시 비춰 봐요.”", "바위틈의 철문에 등대 그림이 새겨져 있다."],
      ["문 너머", "물가에서 주운 손전등 손잡이로 철문을 두 번 두드린다.", "“아까 신호 보낸 분, 안에 계세요?”", "안에서 두 번 답이 오고, 등대 그림 한가운데로 빛이 새어 나온다."]],
    [korean.clue,
      ["손금 사이의 골목", "종이 너머의 손을 끌어내 나란히 편다. 붉은 잉크가 손금을 따라 번진다.", "“여기서 모퉁이만 돌면 우리 집인데.”", "두 손바닥이 맞닿자 끊겼던 골목이 이어진다."],
      ["돌아온 주소", "두 손바닥을 지도 위에 누르자 골목 끝까지 가로등이 차례로 켜진다.", "“맞아. 이 집이야.”", "현관문 아래로 처음 주웠던 지도가 다시 밀려 나온다."]],
    [bridges.clue,
      ["비워 둔 칸", "맞춰 본 흔적 위에 손을 겹친다. 손가락 하나만큼 빈 곳이 있다.", "“이건 내가 채우라는 거야?”", "손끝에 먼지로 덮인 홈이 걸린다."],
      ["끝에서부터", "홈을 거꾸로 더듬어 먼지를 털어 낸다.", "“이게 여기까지 이어진다고?”", "보일 듯 말 듯한 선 끝에 누군가의 발이 멈춰 있다."]],
  ],
  relationship: [
    [platformReunion,
      ["손잡이", "내민 손을 잡고 올라서자 열차가 덜컹인다.", "“이제 놔도 돼. 나 손잡이 잡았어.”", "둘 다 한 손으로 손잡이를 잡고도 맞잡은 손은 그대로다."],
      ["개찰구", "나란히 걷다 개찰구 앞에서야 손을 놓는다.", "“아까는 넘어질까 봐 잡아 준 거지?”", "개찰구 건너편에서 손바닥 하나가 다시 쑥 내밀어진다."]],
    [cafeReunion,
      ["내일 아침", "컵 홀더의 ‘가지 마’ 밑에 약속 시간을 적는다.", "“나 내일은 아침 일곱 시밖에 안 되는데.”", "이튿날 아침, 두 사람 앞에 ‘매주 수요일 휴무’ 팻말이 걸려 있다."],
      ["한 바퀴만", "머쓱하게 돌아서는 옷소매를 두 손가락으로 붙든다.", "“우리 커피 마시러 나온 거 아니잖아.”", "같은 카페 앞을 세 번째 지나는 두 사람이 이번엔 팔짱을 끼고 있다."]],
    [korean.relationship,
      ["오랜만이야", "마주 보고도 말이 안 나와 양 날개를 활짝 벌린 펭귄 이모티콘을 보낸다.", "“얘 기억나?”", "휴대폰 너머로 두 팔을 벌리고 뒤뚱뒤뚱 다가오는 모습이 보인다."],
      ["그다음은", "웃음을 참으며 옛 대화창에서 그때 보낸 답장을 찾는다.", "“그다음엔 내가 이거였지?”", "화면 속 껴안은 펭귄 두 마리 위로 두 사람의 그림자가 포개진다."]],
    [bridges.relationship,
      ["오른발 먼저", "일부러 발을 바꿔 옆 사람과 박자를 엇갈리게 걷는다.", "“또 내 걸음에 맞춰 주려고?”", "이번에는 둘이 동시에 보폭을 줄인다."],
      ["천천히 가자", "상대의 발뒤꿈치에 붙은 밴드를 보고 쪼그려 앉는다.", "“실은 나도 이 신발 좀 작아.”", "나란히 벗어 든 두 켤레의 신발이 무릎 옆에서 흔들린다."]],
  ],
  reversal: [
    [korean.reversal,
      ["발밑의 답장", "걸음을 옮길 때마다 손끝으로 땅을 두드려 둘만 알던 구조 신호를 보낸다.", "“마지막 한 번은 네 차례잖아.”", "그 사람이 멈춰 서서 구두 굽으로 딱 한 번 답한다."],
      ["둘이서 나온 밤", "가로등 기둥을 타고 올라가자 그 사람이 내 검은 손을 잡아 끌어올린다.", "“이번엔 놓지 마.”", "마주 선 두 사람의 발밑에서 그림자 하나가 여전히 구조 신호를 보낸다."]],
    [bridges.reversal,
      ["나 보여요?", "낯선 사람 앞에서 손을 흔들자 그가 내 손바닥에 자기 손을 포갠다.", "“잠깐, 나 보여요?”", "뒤따르던 사람이 내 몸을 그대로 통과해 걸어간다."],
      ["자리바꿈", "그가 내 손을 꼭 쥔 채 한 걸음 옆으로 비켜선다.", "“왜 다들 갑자기 나를 봐?”", "내게 몰려든 사람들 틈에서 투명해진 그가 손을 흔든다."]],
  ],
};

const englishSequels: Record<StoryDirection, readonly Sequel[]> = {
  clue: [
    [english.clue,
      ["Palm lines", "Red ink follows the lines of both palms.", "“My street is just around the corner.”", "The missing road connects where the two hands meet."],
      ["Back home", "Both hands press the map. Streetlights come on all the way home.", "“That’s the house.”", "The same map slides out under the front door."]],
    [englishBridges.clue,
      ["A finger wide", "A hand covers the mark, leaving a narrow gap.", "“Do I fill it in?”", "One finger catches on a dusty groove."],
      ["From the end", "A fingertip traces the groove backwards.", "“It goes this far?”", "A pair of shoes waits at the other end of the line."]],
  ],
  relationship: [
    [english.relationship,
      ["Hello again", "At a loss for words, one sends a penguin sticker.", "“Remember this one?”", "The other waddles closer with arms spread wide."],
      ["Your turn", "A thumb scrolls back to an old reply.", "“Then I sent this?”", "Two shadows embrace over a pair of hugging penguins."]],
    [englishBridges.relationship,
      ["Right foot first", "One of them changes step on purpose.", "“Still matching my pace?”", "Both shorten their stride at once."],
      ["Take it slow", "A bandage peeks out above a heel.", "“My shoes are too small, too.”", "Two pairs of shoes swing from their hands."]],
  ],
  reversal: [
    [english.reversal,
      ["The reply", "Dark fingers tap out the old distress signal.", "“You owe me one last tap.”", "A heel taps back once."],
      ["After dark", "A black hand climbs the lamp post and meets a waiting palm.", "“Hold on this time.”", "Two people face each other. A single shadow keeps tapping."]],
    [englishBridges.reversal,
      ["Visible", "The stranger puts a palm against mine.", "“Can you see me?”", "Someone walks right through me."],
      ["Trading places", "The stranger takes my hand and steps aside.", "“Why is everyone looking at me?”", "An invisible hand waves from the crowd."]],
  ],
};

// 중심 사건 사이에 넣을 탐색, 망설임, 확인 장면. 본편의 대사나 결말은 재사용하지 않는다.
const intervals: Record<StoryDirection, readonly SceneTurn[]> = {
  clue: [
    ["한쪽 눈", "한쪽 눈을 가리고 고개를 기울여 본다.", "“이쪽에서 보면 달라.”", "반 발짝 옮긴 자리에서 가려졌던 윤곽이 보인다."],
    ["두 번의 소리", "눈을 감고 방금 난 소리가 다시 들리길 기다린다.", "“쉿. 아직 한 번 더 남았어.”", "두 번째 소리는 생각보다 가까운 곳에서 난다."],
    ["같은 높이", "무릎을 굽혀 눈높이를 맞춘다.", "“여기서 뭘 본 거지?”", "누군가 서둘러 지운 자국이 보인다."],
    ["손끝에 남은 것", "엄지와 검지를 비벼 묻어 나온 가루를 살핀다.", "“아직 덜 말랐어.”", "손을 털자 뒤쪽에서 기침 소리가 난다."],
    ["시선 끝", "고개를 돌리는 척하다 곁눈으로 뒤를 살핀다.", "“못 본 척하자.”", "지켜보던 사람이 황급히 시선을 피한다."],
    ["걸음 수", "발뒤꿈치와 발끝을 붙여 거리를 잰다.", "“한 걸음이 모자라.”", "남은 자리에 정확히 한 사람 몫의 발자국이 찍혀 있다."],
    ["반대편", "같은 자리에 거꾸로 서서 지나온 쪽을 본다.", "“오는 길엔 왜 못 봤지?”", "따로 떨어져 보이던 흔적이 한 줄로 겹친다."],
    ["아는 얼굴", "지나치는 사람을 불러 세우려다 입을 다문다.", "“저 사람, 처음 보는데.”", "상대가 먼저 고개를 숙여 인사한다."],
  ],
  relationship: [
    ["먼저 웃는 쪽", "눈이 마주치자 둘 다 입술을 꾹 다문다.", "“먼저 웃으면 지는 거다.”", "한쪽 볼에 보조개가 살짝 팬다."],
    ["그 이름", "잊은 줄 알았던 별명에 어깨가 움찔한다.", "“나 아직도 그렇게 불러?”", "입을 가린 손 사이로 옛 별명이 한 번 더 들린다."],
    ["네 차례", "두 사람이 동시에 입을 열었다가 멈춘다.", "“이번엔 진짜 네가 먼저.”", "상대가 조심스럽게 숨을 고른다."],
    ["한 뼘", "팔 하나만큼 남겨 둔 틈에 손을 올려놓는다.", "“이 정도면 괜찮아?”", "작은 끄덕임에 손가락 하나가 더 가까워진다."],
    ["버릇", "긴장하면 옷깃을 만지던 손을 가만히 내려다본다.", "“그 버릇 여전하네.”", "두 사람이 동시에 옷깃에서 손을 뗀다."],
    ["거기까지", "먼저 돌아서려다 상대의 표정을 보고 멈춘다.", "“마저 듣고 갈게.”", "말을 삼켰던 입술이 다시 열린다."],
    ["연습한 말", "손바닥 가득 빼곡하게 적어 둔 문장을 내려다본다.", "“다 외워 왔는데.”", "번진 잉크 사이로 맨 끝의 두 글자만 남는다."],
    ["작은 대답", "잘 들리지 않는 말에 한 걸음 다가선다.", "“다시 말해 줄래?”", "귓가에 닿을 만큼 가까이서 짧은 대답이 들린다."],
  ],
  reversal: [
    ["뒤늦은 인사", "아무도 없는 쪽으로 손을 들어 본다.", "“누굴 보고 인사하는 거야?”", "등 뒤의 누군가가 같은 손을 든다."],
    ["입 모양", "숨을 멈추고 상대의 입술을 지켜본다.", "“방금 뭐라고 했어?”", "입을 다문 뒤에야 목소리가 들린다."],
    ["눈을 감으면", "눈을 꼭 감고 셋을 센다.", "“셋이면 끝나.”", "눈을 뜨니 모두가 눈을 감고 있다."],
    ["반대 손", "두 손을 뒤로 숨기고 왼손에만 힘을 준다.", "“어느 쪽이게?”", "남의 오른손에 똑같은 손톱자국이 생긴다."],
    ["발자국", "한 걸음 물러나 발밑을 확인한다.", "“나 혼자 왔는데.”", "이쪽을 향하던 발자국들이 모두 반대로 돌아서 있다."],
    ["먼저 부른 이름", "가장 멀리 있는 사람에게 입을 열려 한다.", "“내 이름을 어떻게 알아?”", "상대가 자기 가슴을 가리킨다."],
    ["빈자리의 주인", "사람들이 비켜 둔 한 자리에 들어가 선다.", "“여기 서면 되는 거야?”", "모두가 방금까지 내가 있던 자리를 보고 고개를 숙인다."],
    ["바뀐 순서", "손뼉을 치려던 두 손을 멈춘다.", "“아직 안 쳤어.”", "박수 소리가 잦아들고 나서야 두 손바닥이 맞닿는다."],
  ],
};

const englishIntervals: Record<StoryDirection, readonly SceneTurn[]> = {
  clue: [
    ["One eye", "A hand covers one eye.", "“It looks different from here.”", "Half a step reveals a hidden outline."],
    ["The second sound", "Everyone listens for the noise to repeat.", "“One more. Wait.”", "The second sound is much closer."],
    ["Eye level", "A crouch brings everything into focus.", "“What could they see?”", "A hurried erasure comes into view."],
    ["Dust", "Two fingertips rub together.", "“Still wet.”", "Someone coughs as dust falls."],
    ["A glance", "A look over one shoulder catches a watcher.", "“Act natural.”", "The watcher looks away."],
    ["Counting steps", "Heel follows toe across the ground.", "“One step short.”", "A footprint fills the gap."],
    ["Looking back", "A slow turn reveals the way back.", "“How did I miss it?”", "Scattered marks fall into line."],
    ["A familiar face", "A hand reaches out to stop a passerby.", "“I’ve never seen them before.”", "The stranger nods in recognition."],
  ],
  relationship: [
    ["First to laugh", "They press their lips together.", "“First to laugh loses.”", "A dimple gives one away."],
    ["An old name", "A nickname brings a surprised look.", "“You still call me that?”", "The name slips out again."],
    ["You first", "They start to speak at once.", "“You go first. Really.”", "The other takes a deep breath."],
    ["A handspan", "A hand fills the space between them.", "“Is this okay?”", "A small nod brings two fingers closer."],
    ["Old habits", "A nervous hand tugs at a collar.", "“You still do that.”", "They both let go of their collars."],
    ["Stay", "One turns to leave and stops.", "“I’ll hear you out.”", "A hesitant mouth opens again."],
    ["Rehearsal", "A palm is covered in tiny words.", "“I had this memorized.”", "Only the last two words are legible."],
    ["A quiet answer", "One leans closer to hear.", "“Say that again?”", "A whisper brushes an ear."],
  ],
  reversal: [
    ["A late wave", "A hand waves into empty space.", "“Who’s that for?”", "Someone behind raises the same hand."],
    ["Lip reading", "Every eye follows a pair of lips.", "“What did you say?”", "The voice starts after the lips close."],
    ["Eyes shut", "Eyes squeeze shut for three counts.", "“It ends on three.”", "Everyone else has their eyes closed now."],
    ["The other hand", "A left fist closes behind a back.", "“Which hand?”", "Nail marks appear on someone else’s right palm."],
    ["Tracks", "One step back exposes a trail.", "“I came alone.”", "Every footprint has turned around."],
    ["Names", "Someone in the distance calls out.", "“How do you know my name?”", "The stranger points to their own chest."],
    ["The vacancy", "A foot fills the space left open in the crowd.", "“Do I stand here?”", "Everyone bows to the newly empty spot."],
    ["Applause", "Two hands pause an inch apart.", "“I haven’t clapped yet.”", "The palms meet only after the sound fades."],
  ],
};

const reactions = [
  ["잠시 숨을 고르고 고개를 든다.", "takes a breath and looks up."],
  ["눈앞의 광경을 놓치지 않으려 발걸음을 늦춘다.", "slows down to take it all in."],
  ["무심코 뻗었던 손을 거둔다.", "pulls back an outstretched hand."],
  ["짧게 숨을 들이쉬고 주위를 살핀다.", "inhales and glances around."],
  ["한 걸음 앞으로 나선다.", "steps forward."],
  ["하던 말을 멈추고 한쪽 눈썹을 치켜올린다.", "pauses in midsentence and raises an eyebrow."],
  ["한쪽으로 살짝 몸을 기울인다.", "leans to one side."],
  ["손바닥에 밴 땀을 옷자락에 닦는다.", "wipes sweaty palms on the hem of a shirt."],
  ["눈을 가늘게 뜨고 한 번 더 본다.", "squints for a second look."],
  ["어깨에 힘을 빼고 길게 숨을 내쉰다.", "breathes out, shoulders dropping."],
  ["뒷걸음치다 발뒤꿈치에 힘을 준다.", "starts to back away, then digs in both heels."],
  ["손끝으로 턱을 가볍게 두드린다.", "taps a finger against the chin."],
] as const;

const reactionsByCue = [
  {
    pattern: /소리|울린다|들린다|귓가|\b(?:sound|hears?|echoes|rings|voice|whispers?)\b/iu,
    lines: [
      ["고개를 돌려 소리가 난 쪽으로 귀를 기울인다.", "turns an ear toward the sound."],
      ["입을 다물고 잠시 숨까지 죽인다.", "holds still, hardly breathing."],
      ["한쪽 귀를 막았다가 천천히 손을 뗀다.", "covers one ear and slowly lifts the hand away."],
      ["짧게 눈을 감고 들려온 소리를 되짚는다.", "closes both eyes to recall the sound."],
    ],
  },
  {
    pattern: handDetail,
    lines: [
      ["손가락을 살짝 구부린 채 멈춘다.", "freezes with fingers half curled."],
      ["눈길을 손끝으로 내린다.", "glances down at the fingertips."],
      ["다른 손으로 손목을 가볍게 감싼다.", "steadies one wrist with the other hand."],
      ["가만히 손을 들어 눈높이에 맞춘다.", "raises a hand to eye level."],
    ],
  },
  {
    pattern: /반짝|번쩍|빛이|불빛|\b(?:glow|glows|light|glint|flash|flashes)\b/iu,
    lines: [
      ["눈을 몇 번 깜빡이며 초점을 맞춘다.", "blinks until everything comes into focus."],
      ["눈 위에 손을 얹어 그늘을 만든다.", "shades both eyes with one hand."],
      ["턱을 살짝 들어 빛이 오는 쪽을 살핀다.", "tilts up toward the light."],
      ["옆으로 반걸음 비켜서서 다시 본다.", "shifts half a step sideways for a clearer view."],
    ],
  },
] as const;

/** 앞 장면에 나온 소리나 빛, 손동작에 맞춰 반응한다. */
export function sceneReaction(opening: string, position: number, ko: boolean): string {
  const lines = reactionsByCue.find(group => group.pattern.test(opening))?.lines ?? reactions;
  const pair = lines[position % lines.length] ?? lines[0];
  return ko ? pair[0] : pair[1];
}

interface StoryTurnsInput {
  readonly selectedThread?: StoryThread;
  readonly payoffAt?: number;
  readonly direction: StoryDirection;
  readonly ko: boolean;
  readonly guided: boolean;
  readonly clues: readonly string[];
  readonly opening: string;
  readonly count: number;
  readonly prior: readonly string[];
  readonly reserved: ReadonlySet<number>;
}

/** 이미 끝낸 화를 다시 쓰지 않고, 마지막 장면에서 다음 행동으로 이어 간다. */
export function storyTurns(input: StoryTurnsInput): SceneTurn[] {
  const { direction, ko, guided, clues, opening, count, prior } = input;
  const gaps = (ko ? intervals : englishIntervals)[direction];
  const stories = availableSubplots(direction, ko);
  const slots = Array.from<SceneTurn | undefined>({ length: count });
  if (input.selectedThread) {
    const anchors = placeStoryThread(input.selectedThread, count, input.reserved, input.payoffAt);
    if (!anchors.size) return [];
    for (const [index, turn] of anchors) slots[index] = turn;
    return fillIntervals(slots, input, gaps, stories.filter(story => story !== input.selectedThread));
  }
  const lastCue = guided ? undefined : matchSubplot(direction, ko, [opening]);
  if (!guided) {
    const routes = (ko ? sequels : englishSequels)[direction].map(([thread, a, b]) => [...thread, a, b]);
    for (const route of [...routes, ...stories]) {
      const current = route.findIndex(turn => turn[3] === opening);
      if (current < 0) continue;
      const remaining = route.slice(current + 1).filter(turn => !prior.includes(turn[1]) && !prior.includes(turn[3]));
      return fillIntervals(slots.map((_, i) => remaining[i]), input, gaps, stories);
    }
    const fresh = lastCue?.every(turn => !prior.includes(turn[1]) && !prior.includes(turn[3]));
    if ((prior.length && !fresh) || gaps.some(turn => turn[3] === opening)) return fillIntervals(slots, input, gaps, stories);
  }

  const main = storyThread(direction, ko, guided, clues);
  const fallback = (ko ? bridges : englishBridges)[direction];
  // 끝 장면의 소품이 배경이나 줄거리 요약에 있는 단서보다 우선한다.
  const match = lastCue ?? (!guided && main === fallback ? matchSubplot(direction, ko, clues) : undefined);
  // 소재를 따라 쓴 세 화를 다섯 화로 늘리면 중간을 건너뛰지 않고 같은 사건을 마무리한다.
  if (match && count <= match.length) return match.slice(0, count);
  for (const [index, turn] of placeStoryThread(match ?? main, count, new Set())) slots[index] = turn;
  return fillIntervals(slots, input, gaps, stories);
}
