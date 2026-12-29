import { handDetail } from "./script-word-cues";
import type { StudioStoryBeat } from "./storyboard-planner";

type Cue = readonly [ko: string, en: string];

// 말풍선과 그림이 들어갈 자리를 남긴다. 원고에 없는 상대나 소품을 새로 등장시키지 않는다.
const speech: readonly Cue[] = [
  ["말이 끝난 순간을 말풍선 없이 가까이 잡는다.", "Move in for a beat without the speech balloon."],
  ["마지막 말이 놓였던 쪽에 여백을 남긴다.", "Leave room where the last words were."],
  ["대사 옆에 작게 보였던 부분을 크게 잡는다.", "Move in on a small detail beside the dialogue."],
  ["말이 끝난 순간을 가로로 짧게 끊는다.", "Frame the end of the line in a shallow strip."],
  ["말풍선 뒤로 가렸던 윤곽을 마저 보여 준다.", "Complete the outline hidden behind the balloon."],
  ["말이 멎은 자리를 당겨 잡고 아래를 길게 비운다.", "Move closer in silence with extra space below."],
];

const reveal: readonly Cue[] = [
  ["방금 드러난 부분만 화면 가득 당겨 잡는다.", "Fill the panel with the newly revealed detail."],
  ["달라진 부분을 앞서 본 각도에서 다시 잡는다.", "Show the change from the earlier angle."],
  ["새로 보인 윤곽을 따라 한쪽 끝까지 내려간다.", "Follow the new outline down to its edge."],
  ["드러난 부분과 그 옆을 한 컷에 나란히 담는다.", "Frame the reveal and its immediate surroundings together."],
];

const sound: readonly Cue[] = [
  ["소리가 난 쪽을 좁게 잘라 보여 준다.", "Frame a narrow slice of the space the sound came from."],
  ["소리가 멎은 뒤에도 같은 자리를 잠시 비춘다.", "Stay on the same spot as the sound fades."],
  ["소리가 번진 방향으로 화면 중심을 옮긴다.", "Shift the focus in the direction of the sound."],
  ["방금 소리가 들린 자리를 효과음 없이 한 번 더 잡는다.", "Frame the source up close without sound lettering."],
];

const light: readonly Cue[] = [
  ["빛이 닿은 곳과 그늘의 경계를 가까이 잡는다.", "Move in on the line between light and shade."],
  ["밝아진 부분이 컷 아래에 걸치도록 자른다.", "Let the patch of light graze the lower edge."],
  ["가장 밝은 곳의 둘레만 가는 선으로 남긴다.", "Trace only the rim of the brightest area."],
  ["빛의 가장자리에서 초점을 천천히 푼다.", "Soften the focus at the edge of the light."],
];

const hands: readonly Cue[] = [
  ["손끝에 시선이 모이도록 주변을 흐린다.", "Soften the surroundings to draw the eye to the fingertips."],
  ["손가락 사이의 좁은 틈을 크게 잡는다.", "Close in on the gap between the fingers."],
  ["손의 윤곽이 컷 아래로 이어지게 잡는다.", "Let the outline of the hand run off the bottom edge."],
  ["손에 잡힌 잔주름을 선명하게 그린다.", "Bring out the small creases in the hand."],
];

const action: readonly Cue[] = [
  ["움직임이 멎는 지점에 초점을 맞춘다.", "Focus on the point where the motion stops."],
  ["동작이 지나간 자리에 여백을 둔다.", "Leave empty space in the wake of the movement."],
  ["움직인 방향을 따라 시선을 옆으로 옮긴다.", "Follow the motion to the side."],
  ["동작 끝의 윤곽을 배경과 분리해 그린다.", "Isolate the outline at the end of the gesture."],
  ["동작을 마친 자세에서 가장 달라진 곳을 잡는다.", "Move in on what changed most after the motion."],
];

const place: readonly Cue[] = [
  ["장소를 알아볼 수 있는 작은 특징 하나를 잡는다.", "Pick out one detail that identifies the setting."],
  ["배경에서 가장 가까운 부분에만 초점을 맞춘다.", "Focus on the nearest detail in the setting."],
  ["공간의 깊이가 보이도록 앞뒤 윤곽을 겹친다.", "Overlap the near and far outlines to show depth."],
  ["앞 컷 구석에 있던 배경을 중앙으로 가져온다.", "Center a detail from the corner of the previous panel."],
];

const leadIn: readonly Cue[] = [
  ["다음 컷의 중심은 감추고 주변의 윤곽만 잡는다.", "Keep the next focal point hidden and trace its surroundings."],
  ["다음 컷에서 이어질 선을 아래 테두리까지 뺀다.", "Carry a line to the bottom edge to meet the next panel."],
  ["시선이 향하는 곳은 화면 밖에 남겨 둔다.", "Keep the point of interest just outside the frame."],
  ["다음 장면의 중심이 될 자리를 비워 둔다.", "Leave the focal point of the next panel empty."],
  ["아래쪽을 넓게 비워 마지막 컷 앞에서 한 번 쉰다.", "Open up the lower margin for a pause before the last panel."],
  ["다음 컷과 맞닿는 윤곽만 선명하게 잡는다.", "Sharpen just the contour that continues into the next panel."],
];

const after: readonly Cue[] = [
  ["앞 컷의 중심을 화면 위로 옮겨 아래쪽을 비운다.", "Raise the previous focal point and leave space below."],
  ["앞 컷의 아래쪽에서 이어지는 선을 확대한다.", "Enlarge a line that continues from the previous lower edge."],
  ["방금 지나친 한쪽 모서리를 확대한다.", "Enlarge one corner of the previous panel."],
  ["같은 순간을 조금 낮은 눈높이에서 다시 잡는다.", "Show the same instant from a slightly lower angle."],
  ["앞 컷에서 흐렸던 부분으로 초점을 옮긴다.", "Refocus on a detail that was soft in the last panel."],
  ["앞 컷의 어두운 부분을 당겨 잡아 검은 면을 넓힌다.", "Move in on a dark area to frame more solid black."],
  ["앞 컷의 한쪽 가장자리만 길게 잘라 낸다.", "Crop a long strip from one edge of the previous panel."],
  ["직전 컷의 가장 긴 선을 따라 끝부분까지 보여 준다.", "Follow the longest line in the previous panel to its end."],
];

const framing: readonly Cue[] = [
  ["가장 눈에 띄는 모양 하나만 세로로 길게 담는다.", "Isolate one distinctive shape in a tall panel."],
  ["선이 겹치는 부분을 가로로 짧게 잡는다.", "Crop the crossing lines into a thin horizontal strip."],
  ["윤곽이 한쪽 테두리를 살짝 벗어나게 자른다.", "Crop the outline just past one edge."],
  ["작은 면 하나에만 명암을 또렷하게 넣는다.", "Concentrate the contrast in one small area."],
  ["중심을 살짝 비켜 잡아 한쪽에 빈칸을 만든다.", "Frame the subject off-center with room on one side."],
  ["배경선을 줄이고 가까운 윤곽만 남긴다.", "Drop the background lines and keep the nearest contour."],
  ["작은 부분을 정사각형 컷 안에 가득 담는다.", "Fill a square panel with a small detail."],
  ["위쪽에 여백을 두고 아래에서부터 선을 올린다.", "Draw upward from the lower edge, leaving space above."],
  ["굵은 외곽선과 안쪽의 가는 선을 대비시킨다.", "Contrast a bold contour with the finer lines inside."],
  ["화면을 비스듬히 가르는 선에 시선을 모은다.", "Draw attention to a diagonal across the frame."],
  ["가장 어두운 곳을 컷 모서리에 붙여 잡는다.", "Place the darkest area in a corner."],
  ["화면 중앙에 좁은 틈을 두고 양옆을 잘라 낸다.", "Frame a narrow gap in the center and crop both sides."],
  ["표면의 질감이 보일 만큼 가까이 다가간다.", "Move close enough to see the surface texture."],
  ["큰 윤곽 하나만 남기고 잔선을 덜어 낸다.", "Keep a single bold shape and simplify the linework."],
  ["한쪽 끝에서 다른 쪽 끝까지 시선이 흐르게 잡는다.", "Lead the eye from one edge to the other."],
  ["선명한 부분을 컷 아래에 작게 남긴다.", "Keep a small area sharp near the bottom."],
];

function focus(beat: StudioStoryBeat, before: boolean): readonly Cue[] {
  if (before) {
    if (beat.kind === "reveal") return [
      ["결정적인 부분이 보이기 바로 위에서 컷을 끊는다.", "Crop just above the key detail, keeping it hidden."],
      ["정체가 드러나지 않게 가장자리만 보여 준다.", "Show only the edge to hold back the reveal."],
    ];
    if (beat.dialogue) return [
      ["마지막 대사가 나오기 직전의 모습을 짧게 잡는다.", "Hold for a beat just before the last line."],
      ["다음 컷에 말풍선이 놓일 쪽을 비워 둔다.", "Leave room on the side where the next balloon will appear."],
    ];
    return [];
  }
  if (beat.kind === "reveal") return reveal;
  if (beat.dialogue) return speech;
  if (beat.kind === "reaction" && beat.suggestedReaction === beat.summary) return [];
  const text = beat.summary;
  if (/소리|울린다|들린다|\b(?:sounds?|echoes|rings|whispers?)\b/iu.test(text)) return sound;
  if (/빛이|불빛|반짝|번쩍|\b(?:light|glow|glint|flashes)\b/iu.test(text)) return light;
  if (handDetail.test(text)) return hands;
  if (beat.kind === "action") return action;
  if (beat.kind === "setup" || beat.kind === "transition") return place;
  return [];
}

/** 같은 계획을 미리 보고 저장할 때 같은 순서로 제안한다. 처음 쓰는 문구를 먼저 쓰고, 다 쓰면 가장 오래된 것부터 쓴다. */
export function panelDirectionPicker(beats: readonly StudioStoryBeat[], ko: boolean) {
  const recent = new Map<string, number>();
  let order = 0;
  for (const beat of beats) {
    if (beat.kind === "reaction") recent.set(beat.summary, ++order);
  }
  return (beat: StudioStoryBeat, before: boolean) => {
    // 같은 동작을 연달아 지시하지 않도록 소재, 구도, 앞뒤 연결을 번갈아 제안한다.
    const subject = focus(beat, before);
    const timing = before ? leadIn : after;
    const choices: string[] = [];
    const language = ko ? 0 : 1;
    for (let i = 0; i < Math.max(subject.length, timing.length, framing.length); i++) {
      for (const pair of [subject[i], framing[i], timing[i]]) if (pair) choices.push(pair[language]);
    }
    return (preceding?: string, following?: string) => {
      let choice = "", earliest = Infinity;
      for (const line of choices) {
        if (line === preceding || line === following) continue;
        const seen = recent.get(line) ?? 0;
        if (seen < earliest) { choice = line; earliest = seen; }
        if (!seen) break;
      }
      recent.set(choice, ++order);
      return choice;
    };
  };
}
