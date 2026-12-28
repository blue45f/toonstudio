import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { StoryDirection } from "./story-continuation";

/** 도입·발견·선택은 짧게 묶어도 이어지도록 구성한다. 작가가 적은 사건은 이 예시보다 우선한다. */
type SceneTurn = readonly [title: string, action: string, dialogue: string, closing: string];
type StoryThread = readonly [SceneTurn, SceneTurn, SceneTurn, SceneTurn, SceneTurn];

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

export function connectStoryProp(prop: string, direction: StoryDirection, step: number): SceneTurn {
  const object = resolveJosa`${prop}을(를)`;
  if (direction === "relationship") {
    const turns: SceneTurn[] = [
      ["건네지 못한 말", `${object} 건네려다가 다시 품에 안는다.`, "“얼굴을 보면 무슨 말을 하지?”", "입속으로 몇 번을 연습한 인사가 한숨으로 새어 나온다."],
      ["망설임", `${prop} 위에 얹은 손을 천천히 뗀다.`, "“그때도 이 말 한마디를 못 했어.”", "돌아서려던 발끝이 다시 앞을 향한다."],
    ];
    return turns[step % turns.length]!;
  }
  if (direction === "reversal") {
    return step % 2 === 0
      ? ["같은 흔적", `${object} 뒤집어 보니 낯익은 흠집이 보인다.`, "“내가 낸 자국이잖아.”", "기억 속의 흠집은 반대쪽에 있다."]
      : ["비친 모습", `거울 앞에 ${object} 들어 올린다.`, "“이쪽이 맞아.”", "먼저 움직이는 건 거울 속의 손이다."];
  }
  if (/^(?:열쇠|목걸이|반지|회중시계|나침반|팔찌|배지)$/u.test(prop)) {
    return step % 2 === 0
      ? ["새긴 자국", `빛이 비치는 쪽으로 ${object} 천천히 돌린다.`, "“숫자가 새겨져 있어.”", "손가락으로 문지르자 마지막 숫자가 드러난다."]
      : ["마지막 숫자", `${prop} 끝에 새겨진 숫자를 손바닥에 옮겨 적는다.`, "“연도가 아니라 시간이야.”", "손바닥에 쓴 시각까지 딱 일 분이 남았다."];
  }
  const clues: SceneTurn[] = [
    ["눌린 글씨", `${object} 빛에 비스듬히 비춰 본다.`, "“여기 뭔가 더 적혀 있어.”", "글씨를 꾹꾹 눌러 쓴 자국이 드러난다."],
    ["첫 글자", `${prop} 위에 얇은 종이를 대고 연필을 눕혀 문지른다.`, "“한 글자만 더.”", "검게 칠한 종이에 흰 글씨가 떠오른다."],
    ["거꾸로 읽기", `${object} 거꾸로 돌려 글씨를 다시 읽는다.`, "“이제 보인다.”", "흐릿했던 글자들이 하나의 이름으로 이어진다."],
  ];
  return clues[step % clues.length]!;
}

export function storyThread(direction: StoryDirection, ko: boolean, guided: boolean, clues: readonly string[]) {
  if (guided) return (ko ? bridges : englishBridges)[direction];
  if (!ko) {
    const matches = { clue: /\bmap\b/iu, relationship: /message|phone|call/iu, reversal: /shadow/iu };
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

const times = [
  ["동이 트기 전", "Before dawn"], ["한낮", "At noon"], ["해 질 무렵", "At dusk"], ["새벽녘", "At daybreak"],
  ["다음 날", "The next day"], ["잠시 후", "A moment later"], ["어느 늦은 밤", "Late at night"],
] as const;

// 긴 묶음의 중간 장면은 앞뒤 핵심 회차에 쓰인 결말과 겹치지 않게 따로 둔다.
const leads: Record<StoryDirection, readonly string[]> = {
  clue: ["누군가 서둘러 지운 자국이 보인다.", "처음 본 사람이 이번에는 아는 척을 한다.", "기다리던 대답이 전혀 다른 곳에서 들린다.", "기억과 다른 단 한 곳을 손가락으로 짚는다.", "뒤를 돌아보자 지켜보던 사람이 고개를 돌린다."],
  relationship: ["조금 전까지 뒤에 있던 발소리가 나란히 들린다.", "작게 흘린 한마디에 상대가 걸음을 멈춘다.", "두 사람이 동시에 입을 열었다가 머쓱하게 웃는다.", "잡힐 듯 말 듯 하던 손이 어느새 가까워진다.", "잊은 줄 알았던 별명이 들린다."],
  reversal: ["눈앞에서 벌어진 일을 아무도 기억하지 못한다.", "도망치던 쪽에서 도리어 손짓을 한다.", "돌아서자 방금 전과 같은 자리에 서 있다.", "묻기도 전에 정답이 돌아온다.", "낯선 사람이 한 번도 알려 준 적 없는 이름을 부른다."],
};
const englishLeads: Record<StoryDirection, readonly string[]> = {
  clue: ["A hurried erasure comes into view.", "A stranger nods in recognition.", "The answer comes from an unexpected direction.", "One small detail contradicts the memory.", "A watcher turns away."],
  relationship: ["Their footsteps fall side by side.", "A quiet remark brings them to a stop.", "They speak at once, then laugh.", "Their hands almost touch.", "A long forgotten nickname rings out."],
  reversal: ["Nobody remembers what just happened.", "The fleeing figure beckons.", "One turn brings them back to the start.", "An answer arrives before the question.", "A stranger knows an unspoken name."],
};

/** 시작과 결말 사이에 중간 발견을 먼저 배치한다. 긴 이야기에서도 작가가 고른 방향을 유지한다. */
export function sequenceTurn(main: StoryThread, direction: StoryDirection, index: number, count: number, ko: boolean): SceneTurn {
  const bridge = (ko ? bridges : englishBridges)[direction];
  const anchors = count <= 5
    ? [[0], [0, 4], [0, 2, 4], [0, 2, 3, 4], [0, 1, 2, 3, 4]][count - 1] ?? []
    : [0, 1, 2, 3, 4];
  const positions = anchors.map((_, i) => count <= 5 ? i : Math.round(i * (count - 1) / 4));
  const anchor = anchors[positions.indexOf(index)];
  if (anchor !== undefined) return main[anchor] ?? main[0];

  const act = positions.filter(at => at < index).length - 1;
  const offset = index - (positions[act] ?? 0) - 1;
  const [title, action, dialogue] = bridge[(act + offset + 2) % bridge.length] ?? bridge[0];
  const endings = (ko ? leads : englishLeads)[direction];
  const hook = endings[(act + offset + Math.floor(offset / 5)) % endings.length]!;
  const time = (times[(act * 2 + offset) % times.length] ?? times[0])[ko ? 0 : 1];
  return [`${time} · ${title}`, `${time}, ${action}`, dialogue, hook];
}
