import {
  STUDIO_RETOUCH_EDITABLE_COPY_NOTE,
  STUDIO_RETOUCH_EDITABLE_COPY_NOTE_EN,
  STUDIO_RETOUCH_TOOL_HELP,
  STUDIO_RETOUCH_TOOL_HELP_EN,
  STUDIO_RETOUCH_TOOL_IDS,
} from "./retouch-help";

import { localizeStudioRasterToolReason } from "../render/studio-raster-tool-reason-localization";
import { isKoreanUiLocale } from "../studio-rail-tool-localization";

import type { StudioToolHintSpec } from "../studio-tool-hints";

/**
 * 왼쪽 도구줄의 말풍선 이름·설명·도움말의 영어 짝. 도구 정의는 단축키와 미리보기를 한국어 이름으로 찾으므로
 * 정의는 그대로 두고, 보여 주는 자리에서 옮긴다.
 */
const TEXT_EN: Readonly<Record<string, string>> = {
  // 이름
  선택: "Select", 변형: "Transform", 핸드: "Hand", 펜: "Pen", "픽셀 펜": "Pixel pen", 지우개: "Eraser", 채우기: "Paint bucket",
  "올가미 채우기": "Lasso fill", 스포이드: "Eyedropper", "사각 선택": "Rectangle selection", "원형 선택": "Circle selection",
  "자유 올가미 · 다시 누르면 다각형 올가미": "Lasso · press again for polygon lasso", "다각형 올가미 · 다시 누르면 끄기": "Polygon lasso · press again to turn off",
  "올가미 선택": "Lasso selection", 자르기: "Crop", "스마트 도형 끄기": "Turn off smart shapes", "스마트 도형 켜기": "Turn on smart shapes",
  "사각형 도형": "Rectangle", "타원 도형": "Ellipse", "텍스트 추가": "Add text", "말풍선 추가": "Add a balloon",
  "댓글 핀 배치 취소": "Cancel the comment pin", "댓글 핀 배치": "Place a comment pin", 투시도: "Perspective",
  "이미지 선택하기": "Pick an image", "프레임 애니메이션": "Frame animation", "참고 이미지": "Reference image", "이미지 추가": "Add an image",
  "3D 데생 인형": "3D drawing doll", "3D 캐릭터 작업실": "3D Character Studio", "3D 장면": "3D scene", "3D 세트장": "3D set", "외부 3D 편집 연결": "Connect a 3D editor",
  "보기 확대·축소": "Zoom the view", "확대·축소 조절 패널 닫기": "Close the zoom panel", "너비에 맞춤": "Fit to width",
  "보기 회전": "Rotate the view", "회전 조절 패널 닫기": "Close the rotation panel",
  // 설명
  "캔버스 위 요소를 클릭하거나 드래그해 고르고, 옮기거나 크기를 바꿔요. 드래그로 여러 개를 한꺼번에 고를 수도 있어요.": "Click or drag to select things on the canvas, then move or resize them. Drag around several to select them all.",
  "이미지 픽셀을 변형하려면 먼저 사각 선택을 시작해요. 선택한 뒤 다시 누르면 크기 조절, 회전, 뒤집기 패널이 열려요.": "To transform pixels, make a rectangle selection first. Press again after selecting to resize, rotate, or flip.",
  "변형할 선, 도형, 이미지를 캔버스에서 먼저 고르세요. 누르면 선택 도구로 바뀌어요.": "First pick a line, shape, or image on the canvas. Pressing this switches to the Select tool.",
  "선택한 선화 레이어의 모서리 핸들로 크기와 위치를 조절해요. 이미지 픽셀 일부만 변형하려면 사각 선택을 한 뒤 다시 눌러 주세요.": "Resize and move the selected line art with its corner handles. To transform only some pixels, make a rectangle selection and press again.",
  "이미지 레이어 전체를 선택하고 내용 변형 패널(크기 조절, 회전, 뒤집기)을 열어요. 일부만 바꾸려면 먼저 사각 선택이나 올가미로 고르세요.": "Selects the whole image layer and opens the resize, rotate, and flip panel. To change only part of it, select that part first.",
  "선택한 객체를 모서리 핸들이나 회전 핸들로 변형해요. 픽셀 선택이 있으면 내용 변형 패널을 열어요.": "Transform the selected object with its corner and rotation handles. If pixels are selected, the transform panel opens.",
  "픽셀 선택이 있으면 속성의 리터치 탭에서 내용 변형(크기 조절, 회전, 뒤집기)을 적용해요.": "With pixels selected, resize, rotate, or flip them in the Retouch tab of Properties.",
  "캔버스를 드래그해 화면을 옮겨요. Space 키를 누른 채 끄는 것과 같아요.": "Drag the canvas to move the view. Holding Space and dragging does the same.",
  "자유롭게 선을 그려요. 필압, 보정, 브러시 프리셋은 하단 옵션 도크와 현재 브러시 편집에서 조절해요.": "Draw freely. Set pressure, smoothing, and brush presets in the options bar below or in Edit brush.",
  "1px 픽셀 펜으로 번짐 없이 또렷한 선을 그려요.": "Draws crisp 1px lines with no blur.",
  "지금 레이어나 획 위를 지워요. 굵기는 펜과 같은 크기 칩으로 맞출 수 있어요.": "Erases the current layer or strokes. Set its width with the same size chips as the pen.",
  "선 안을 탭해 색을 채워요.": "Tap inside lines to fill them with color.",
  "누르면 채울 수 있는 이미지 레이어 하나를 찾거나, 필요한 조건을 확인할 수 있어요.": "Press to find an image layer you can fill, or to see what's needed.",
  "경계를 어떻게 볼지와 참조 레이어는 속성 패널에서 조정해요.": "Set the edges and the reference layer in Properties.",
  "닫힌 모양을 그리면 그 안을 현재 색으로 채워요.": "Draw a closed shape to fill it with the current color.",
  "캔버스의 색을 찍어 현재 색으로 가져와요. 그리는 중에는 Alt+클릭으로 바로 쓸 수 있어요.": "Picks a color from the canvas. While drawing, just Alt+click.",
  "이미지 픽셀을 사각형으로 선택해요. Shift를 누르면 정사각형, Alt를 누르면 가운데부터 넓혀요.": "Selects image pixels in a rectangle. Hold Shift for a square, or Alt to grow from the center.",
  "이미지 픽셀을 정원 모양으로 선택해요. Alt를 누르면 가운데부터 넓혀요.": "Selects image pixels in a circle. Hold Alt to grow from the center.",
  "다시 누르면 클릭한 꼭짓점을 잇는 다각형 올가미로 바뀌어요.": "Press again to switch to the polygon lasso, which joins the corners you click.",
  "다시 누르면 다각형 올가미와 찍던 꼭짓점을 지우고 선택 도구를 꺼요.": "Press again to clear the corners and turn the lasso off.",
  "다음 클릭부터 드래그해 그린 자유 곡선 안쪽의 이미지 픽셀을 선택해요.": "Selects the image pixels inside the curve you draw.",
  "가장자리와 모서리를 끌어 필요한 영역만 남겨요.": "Drag the edges and corners to keep only what you need.",
  "적용하기 전까지 원본은 바뀌지 않아요.": "The original doesn't change until you apply it.",
  "자동 도형 보정을 끄고 그린 획을 그대로 둬요.": "Turns off shape correction and keeps your strokes as drawn.",
  "켜면 펜 도구로 바뀌어요. 그리다가 잠깐 멈추면 선, 원, 사각형 같은 깔끔한 도형으로 자동으로 다듬어요.": "Switches to the pen. Pause while drawing to turn your stroke into a clean line, circle, or rectangle.",
  "드래그해 사각형을 그려요. Shift를 누르면 정사각형이 돼요.": "Drag to draw a rectangle. Hold Shift for a square.",
  "드래그해 타원을 그려요. Shift를 누르면 정원이 돼요.": "Drag to draw an ellipse. Hold Shift for a circle.",
  "캔버스에 글자 상자를 넣어요. 폰트, 정렬, 효과는 오른쪽 속성에서 바꿔요.": "Adds a text box. Change the font, alignment, and effects in Properties on the right.",
  "만화 말풍선을 넣어요. 꼬리 위치와 스타일 프리셋은 말풍선 패널에서 바꿀 수 있어요.": "Adds a speech balloon. Change its tail and style in the balloon panel.",
  "댓글 핀 놓기를 취소하고 쓰던 편집 도구로 돌아가요.": "Stops placing a pin and goes back to the tool you were using.",
  "캔버스에서 댓글을 남길 위치를 클릭하세요.": "Click where you want to leave a comment.",
  "⇧·C로 핀을 숨길 수 있어요.": "Press ⇧C to hide the pins.",
  "켜면 펜 도구로 바뀌어요. 소실점 가이드로 원근을 맞춰요.": "Switches to the pen, with vanishing point guides to keep your perspective right.",
  "애니메이션으로 편집할 이미지 레이어를 먼저 선택하세요. 선택 모드에서 고른 뒤 이 위치에서 프레임 편집기로 돌아올 수 있어요.": "Select the image layer to animate first. Then press here again to open the frame editor.",
  "선택한 이미지에 여러 프레임을 쌓아 간단한 셀 애니메이션을 만들어요.": "Stack frames on the selected image to make a simple animation.",
  "모델 파일 없이 체형을 조절하고 포즈를 잡아 드로잉 참고 이미지로 캡처해요.": "Shape and pose a doll, then capture it as a drawing reference. No model file needed.",
  "캐릭터를 만들고 얼굴·헤어·체형·의상·포즈를 조절해 원고에 넣습니다.": "Make a character, adjust its face, hair, body, outfit, and pose, and place it on the page.",
  "배경, 포즈, 구도를 3D로 먼저 잡고 선화와 톤 가이드로 작화에 바로 적용해요.": "Set up the background, pose, and framing in 3D, then use it as line art and tone guides.",
  "웹툰 3D 세트장과 컷 구도를 한 화면에서 만들어요.": "Build 3D sets and frame your panels in one place.",
  "캔버스와 따로 참고 이미지를 띄워 구도, 색, 의상을 보면서 작업해요. 완성 원고에는 들어가지 않아요.": "Keep reference images open beside the canvas while you work. They don't appear in your finished pages.",
  "이미지 파일을 지금 원고에 넣어요.": "Adds an image file to this page.",
  "확대·축소 조절 패널을 닫아요. 바꾼 보기 배율은 그대로 남아요.": "Closes the zoom panel. Your zoom level stays.",
  "확대·축소 조절 패널을 열어 배율, 화면 맞춤, 100% 보기를 빠르게 조절해요.": "Opens the zoom panel to set the zoom, fit the page, or view at 100%.",
  "캔버스 폭에 맞춰 배율을 바꿔요.": "Zooms so the canvas fits the width.",
  "회전 조절 패널을 닫아요. 바꾼 보기 회전과 반전은 그대로 남아요.": "Closes the rotation panel. Your rotation and flip stay.",
  "회전 조절 패널을 열어 캔버스를 왼쪽이나 오른쪽으로 90° 돌리거나 좌우로 뒤집어요. 문서와 내보내기는 바뀌지 않아요.": "Opens the rotation panel to turn the canvas 90° or flip it. Your document and exports don't change.",
  // 쓸 수 없는 까닭
  "내보내기·저장이 끝난 뒤 보기를 조절하세요.": "Wait for the export or save to finish.",
  "선택 항목과 편집 권한 조건을 확인하세요.": "Check what's selected and whether you can edit it.",
  "선택 항목과 편집 권한을 확인하세요.": "Check what's selected and whether you can edit it.",
  // 도움말
  "Shift를 누르면 기존 선택에 요소를 더할 수 있어요.": "Hold Shift to add to your selection.",
  "[ 와 ] 키로 그리는 흐름을 끊지 않고 크기를 바꿔보세요.": "Press [ and ] to change the size while you draw.",
  "지우개도 필압과 불투명도를 유지해 부드럽게 다듬을 수 있어요.": "The eraser follows pressure and opacity too, so you can soften edges.",
  "선이 조금 끊겼다면 ‘틈 닫기’를 올리고, 여러 레이어의 선을 보려면 ‘참조’를 바꿔보세요.": "If lines have small gaps, raise Close gaps. To follow lines on several layers, change the reference.",
  "펜 사용 중에는 Alt를 잠깐 눌러 도구 전환 없이 색을 고를 수 있어요.": "While using the pen, hold Alt to pick a color without switching tools.",
  "획 끝에서 잠깐 멈추면 손맛은 그대로 두고 모양만 정리해요.": "Pause at the end of a stroke to tidy the shape.",
  "대사를 먼저 붙여넣고 우측 속성에서 스타일을 한 번에 맞출 수 있어요.": "Paste your dialogue first, then set the style in Properties on the right.",
  "말풍선을 배치한 뒤 캔버스에서 꼬리 끝을 화자 쪽으로 끌어보세요.": "After placing it, drag the end of the tail toward the speaker.",
  "클립보드 이미지는 ⌘V 또는 Ctrl+V로 바로 가져올 수 있어요.": "Paste an image from the clipboard with ⌘V or Ctrl+V.",
  "선택을 더하거나 빼려면 오른쪽 속성의 ‘더하기’와 ‘빼기’를 사용하세요.": "To add to or subtract from the selection, use Add and Subtract in Properties.",
};

/** 리터치 도구의 이름과 설명은 속성 패널과 같은 말을 쓴다. */
const RETOUCH_PAIRS: readonly (readonly [ko: string, en: string])[] = [
  ...STUDIO_RETOUCH_TOOL_IDS.flatMap((id) => {
    const ko = STUDIO_RETOUCH_TOOL_HELP[id];
    const en = STUDIO_RETOUCH_TOOL_HELP_EN[id];
    return [[ko.railName, en.railName], [ko.summary, en.summary]] as const;
  }),
  [STUDIO_RETOUCH_EDITABLE_COPY_NOTE, STUDIO_RETOUCH_EDITABLE_COPY_NOTE_EN],
];

const HANGUL = /[가-힣]/u;
const SHORTCUT = /(?:\s*\([^)]*\))+\s*$/u;
const COMMENT_SHORTCUT = /^(.+?)(?:으로|로) 바로 시작하고, ⇧·C로 핀을 숨길 수 있어요\.$/u;

type Translate = (key: string) => string;

function sentenceInEnglish(sentence: string, t: Translate): string {
  if (!HANGUL.test(sentence)) return sentence;
  const comment = COMMENT_SHORTCUT.exec(sentence);
  if (comment) return `Press ${comment[1]} to start, or ⇧C to hide the pins.`;
  return TEXT_EN[sentence] ?? localizeStudioRasterToolReason(sentence, t);
}

/** 도구줄의 이름·설명 한 줄을 화면 언어로. 값이 끼어든 설명은 한 문장씩 옮긴다. */
export function railToolText(text: string, lang: string | undefined, t: Translate): string {
  if (isKoreanUiLocale(lang) || !HANGUL.test(text)) return text;
  const whole = TEXT_EN[text];
  if (whole) return whole;
  const shortcut = SHORTCUT.exec(text);
  const name = shortcut ? TEXT_EN[text.slice(0, shortcut.index)] : undefined;
  if (shortcut && name) return HANGUL.test(shortcut[0]) ? name : `${name}${shortcut[0]}`;
  const known = RETOUCH_PAIRS.reduce((line, [ko, en]) => line.replace(ko, en), text);
  return known.split(/(?<=[.!?])\s+/u).map((sentence) => sentenceInEnglish(sentence, t)).join(" ");
}

/** 도구 말풍선. 단축키와 미리보기는 그대로 두고 보이는 글만 옮긴다. */
export function railToolHint(hint: StudioToolHintSpec, lang: string | undefined, t: Translate): StudioToolHintSpec {
  if (isKoreanUiLocale(lang)) return hint;
  return {
    ...hint,
    title: railToolText(hint.title, lang, t),
    description: railToolText(hint.description, lang, t),
    ...(hint.shortcut ? { shortcut: hint.shortcut.replace("클릭", "click") } : {}),
    ...(hint.tip ? { tip: railToolText(hint.tip, lang, t) } : {}),
  };
}
