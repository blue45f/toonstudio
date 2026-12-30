/** 참고 원고의 문장이나 파일 정보는 초안에 전달하지 않는다. */
export interface StoryRhythm {
  readonly kind: "pause" | "vertical" | "exchange" | "silent";
  readonly scene: 1 | 2 | 3;
  readonly variation: number;
}

const directions: Record<StoryRhythm["kind"], readonly (readonly [string, string])[]> = {
  pause: [
    ["시선이 멎은 자리에서 한 박자 더 비우고 다음 표정을 보여 준다.", "Leave a longer gap before the next expression comes into view."],
    ["움직임이 멎는다. 평소보다 긴 여백 뒤에 손끝이 다시 움직인다.", "The movement stops. After a longer gutter, the fingertips stir."],
    ["눈을 감는 순간과 다시 뜨는 순간 사이를 길게 띄운다.", "Leave a long space between the eyes closing and opening again."],
    ["고개가 돌아간다. 여백을 길게 두고 그 시선이 닿은 곳을 보여 준다.", "A head turns. Leave room before revealing what caught the eye."],
    ["숨을 들이켠 채 멈춘다. 다음 컷까지 한 호흡을 비운다.", "A breath catches. Hold the space before the next panel."],
  ],
  vertical: [
    ["바닥에 닿은 발끝부터 얼굴까지 세로 한 컷에 담는다.", "Frame the figure from toes to face in a single tall panel."],
    ["위쪽은 넓게 비워 두고 긴 컷 아래쪽에 인물을 작게 잡는다.", "Leave the top open and place a small figure near the foot of a tall panel."],
    ["눈길이 향하는 곳까지 한 컷 안에서 세로로 길게 따라간다.", "Follow the gaze down a single tall panel to what it lands on."],
    ["화면 위쪽에는 얼굴을, 한참 아래에는 힘이 들어간 손을 둔다.", "Place the face high in the panel and the clenched hand far below it."],
    ["인물의 뒷모습과 그 너머의 공간을 세로로 길게 펼친다.", "Stretch the view past the figure’s back into the space beyond."],
  ],
  exchange: [
    ["대답이 나오기 전에 살짝 움직이는 눈썹을 짧게 잡는다.", "Cut briefly to an eyebrow twitch before the reply."],
    ["입술이 살짝 벌어졌다 닫힌다. 다음 말은 한 박자 늦게 나온다.", "Lips part and close. The next words come a beat late."],
    ["대사 끝에 시선이 잠깐 아래로 떨어진다.", "A glance drops at the end of the line."],
    ["말이 멎는 순간, 상대의 표정만 화면에 남긴다.", "As the words trail off, hold on the listener’s face."],
    ["말이 끝나기도 전에 손이 먼저 올라온다.", "A hand rises before the line is finished."],
  ],
  silent: [
    ["말풍선 없이 두 눈이 천천히 커지는 모습을 잡는다.", "Show the eyes widening slowly, without a speech bubble."],
    ["손에 들어간 힘이 풀린다. 이 순간에는 글자를 넣지 않는다.", "The hand relaxes. Let this moment play without text."],
    ["한 걸음 내딛다 멈춘 발을 대사 없이 보여 준다.", "Show the foot stopping halfway through a step. No dialogue."],
    ["말 대신 고개가 아주 조금 기운다.", "A small tilt of the head takes the place of words."],
    ["입을 꾹 다문 얼굴에서 가늘게 떨리는 턱으로 시선을 옮긴다.", "Move from pressed lips to the faint tremor in the chin."],
  ],
};

export function storyRhythmLine(mark: StoryRhythm, ko: boolean) {
  const choices = directions[mark.kind];
  const pair = choices[mark.variation % choices.length];
  return pair?.[ko ? 0 : 1] ?? "";
}
