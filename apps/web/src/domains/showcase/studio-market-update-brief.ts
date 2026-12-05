/**
 * 공개 릴리스 노트 스냅샷. 페이지를 열 때 외부 사이트를 다시 받지 않는다.
 * 설계 문장은 모두 제안이며, 이 모듈은 그리기 기능을 추가하지 않는다.
 * 확인일: 2026-12-05.
 */

export interface MarketBriefText {
  readonly ko: string;
  readonly en: string;
}

export interface MarketUpdateNote {
  readonly id: string;
  readonly version: string;
  readonly releasedOn: string;
  readonly sourceUrl: string;
  readonly sourceLabel: MarketBriefText;
  readonly highlights: readonly MarketBriefText[];
}

export interface MarketDesignResponse {
  readonly id: string;
  readonly title: MarketBriefText;
  readonly detail: MarketBriefText;
  /** true면 저장소에 연결된 동작이다. 없으면 제안이다. */
  readonly live?: boolean;
}

export interface MarketUpdateProduct {
  readonly id: string;
  readonly name: string;
  readonly notes: readonly MarketUpdateNote[];
  readonly responses: readonly MarketDesignResponse[];
}

export const MARKET_UPDATE_REVIEWED_ON = "2026-12-05";

export const MARKET_UPDATE_PRODUCTS: readonly MarketUpdateProduct[] = [
  {
    id: "clip-studio-paint",
    name: "Clip Studio Paint",
    notes: [
      {
        id: "csp-5-2-1",
        version: "5.2.1",
        releasedOn: "2026-12-04",
        sourceUrl: "https://www.clipstudio.net/en/dl/release_note/latest/",
        sourceLabel: {
          ko: "Clip Studio Paint 릴리스 노트",
          en: "Clip Studio Paint release notes",
        },
        highlights: [
          {
            ko: "Windows, macOS, iPad, iPhone, Android에 같은 날 나왔다. 연간·월간 플랜과 Update Pass 사용자가 받는 패치다.",
            en: "Shipped the same day for Windows, macOS, iPad, iPhone, and Android. It is a patch for annual, monthly, and Update Pass plans.",
          },
          {
            ko: "3D 두상의 크기를 바꾼 뒤 5.1.7 이전에 저장한 캔버스를 다시 열 수 있다.",
            en: "Canvases saved in 5.1.7 or earlier, after a 3D head model was rescaled, now open.",
          },
        ],
      },
      {
        id: "csp-5-1-5",
        version: "5.1.5",
        releasedOn: "2026-10-05",
        sourceUrl: "https://support.clip-studio.com/en-us/faq/articles/20260033",
        sourceLabel: {
          ko: "5.1 확인된 문제 안내",
          en: "Confirmed Ver. 5.1 issues",
        },
        highlights: [
          {
            ko: "2026-12-05에 본 최신 릴리스 노트에는 11월 기능 추가 목록이 없다. 그 앞의 날짜 있는 수정은 2026-10-05의 5.1.5로, 특정 색 프로필이 있을 때 Windows에서 프로젝트와 새 캔버스가 열리지 않던 문제다.",
            en: "The latest release notes checked on 2026-12-05 do not list a November feature drop. The dated fix before that is 5.1.5 on 2026-10-05: Windows could not open a project or create a canvas when certain color profiles were installed.",
          },
        ],
      },
      {
        id: "csp-5-2-0",
        version: "5.2.0",
        releasedOn: "2026-12-01",
        sourceUrl: "https://www.clipstudio.net/en/dl/release_note/latest/",
        sourceLabel: {
          ko: "2026년 12월 패치 노트 (5.2.0)",
          en: "December 2026 patch notes (5.2.0)",
        },
        highlights: [
          {
            ko: "3D 두상에 직접 칠할 수 있고, 얼굴 부위 가이드를 켤 수 있다.",
            en: "You can paint on 3D head models and turn on guides for areas of the face.",
          },
          {
            ko: "3D 손 모델을 여러 개 고르면 형태와 포즈를 같이 바꿀 수 있다. 손 모델을 드로잉 피규어에 놓으면 손이 교체된다.",
            en: "Selected 3D hand models can change shape and pose together. Dropping a hand model onto a drawing figure replaces the hands.",
          },
          {
            ko: "3D 소재의 표면 색과 텍스처를 고치고, 조합을 저장해 전환할 수 있다.",
            en: "Surface color and texture of 3D materials can be edited, saved, and switched.",
          },
          {
            ko: "합성 모드 목록 위에 포인터를 올리면 캔버스에서 결과가 바로 보인다.",
            en: "Hovering a blend mode previews that mode on the canvas.",
          },
          {
            ko: "태블릿·휴대폰 단순 모드에 텍스트, 레이어 복사/붙여넣기, 애니메이션 프레임 속도 변경이 들어갔다. 애니메이션 셀 복제와 트랙 간 레이어 복사도 추가됐다.",
            en: "Simple Mode on tablet and phone gained text, layer copy and paste, and animation frame rate. Cel duplicate and cross-track layer copy were added.",
          },
          {
            ko: "테두리 효과나 키프레임이 없는 레이어 폴더의 표시, 확대, 이동, 단일 레이어 보내기가 빨라졌다. Android는 운영체제 클립보드의 이미지를 캔버스에 붙일 수 있다.",
            en: "Layer folders without a border effect or keyframes render faster for show, hide, zoom, move, and single-layer export. Android can paste an image from the OS clipboard.",
          },
        ],
      },
    ],
    responses: [
      {
        id: "frame-drawing-role",
        live: true,
        title: {
          ko: "셀에 키와 중간 참고를 표시",
          en: "Mark a cel as a key or a breakdown",
        },
        detail: {
          ko: "프레임 애니메이션을 연 셀에서 키와 중간 참고를 켜고 끌 수 있다. 같은 그림을 복제하면 복제본은 일반 셀로 시작한다.",
          en: "A frame-animation cel can be marked as a key or a breakdown. Duplicating that cel starts the copy as a normal cel.",
        },
      },
      {
        id: "legacy-head-scale",
        live: true,
        title: {
          ko: "예전 두상 스케일도 열기",
          en: "Open an older rescaled head",
        },
        detail: {
          ko: "두상 칸에 등신 숫자나 백분율이 남아 있어도 극단 체형으로 무너지지 않고 읽힌다. 얼굴 가이드를 두상 칠과 같이 맞추는 일은 아직 제안이다.",
          en: "A head slot that still holds a head-count or a percent opens without collapsing into an extreme body. Matching face guides to head painting stays a proposal.",
        },
      },
      {
        id: "head-paint-guides",
        live: true,
        title: {
          ko: "3D 두상 칠하기와 얼굴 가이드",
          en: "Paint on a 3D head, with face guides",
        },
        detail: {
          ko: "두상 텍스처에 직접 칠하고, 눈·코·입 가이드를 켜고 끌 수 있다. 가이드는 화면에만 보이고 칠한 텍스처는 바꾸지 않는다.",
          en: "Paint directly on a head texture, and show or hide eye, nose, and mouth guides. The guides stay on screen and do not change the painted texture.",
        },
      },
      {
        id: "blend-hover-preview",
        live: true,
        title: {
          ko: "합성 모드를 고르는 동안 미리보기",
          en: "Preview a blend mode while choosing it",
        },
        detail: {
          ko: "레이어 합성 목록에 포인터가 있는 동안 캔버스 합성만 바뀌고, 떠나면 문서에 저장된 모드는 그대로다.",
          en: "While the pointer is on a blend in the layer list, only the canvas composite changes. Leaving the item keeps the saved mode.",
        },
      },
      {
        id: "os-clipboard-image",
        live: true,
        title: {
          ko: "운영체제 클립보드 이미지를 캔버스에 붙이기",
          en: "Paste an OS clipboard image onto the canvas",
        },
        detail: {
          ko: "붙여넣기에 파일이 없어도 운영체제 클립보드의 PNG·JPEG·WebP·GIF를 읽어 캔버스 레이어로 넣는다. 글자를 입력 중인 칸에서는 붙이지 않는다.",
          en: "When a paste carries no file, a PNG, JPEG, WebP, or GIF on the OS clipboard still becomes a canvas layer. It does not paste while typing in a field.",
        },
      },
      {
        id: "cross-track-copy",
        live: true,
        title: {
          ko: "트랙 사이 레이어 키프레임 복사",
          en: "Copy a layer's keys onto another track",
        },
        detail: {
          ko: "타임라인을 연 뒤 고른 레이어의 키프레임을 다른 레이어 트랙에 복사한다. 원본 트랙은 그대로 두고, 같은 프레임 번호는 복사본이 이긴다.",
          en: "With the timeline open, the focused layer's keyframes copy onto another layer track. The source track stays, and a copied key wins on the same frame.",
        },
      },
      {
        id: "hands-together",
        live: true,
        title: {
          ko: "여러 손 포즈를 한 번에",
          en: "Pose several hands at once",
        },
        detail: {
          ko: "양손을 같이 고르면 같은 손 프리셋이 양쪽에 적용된다. 상대 인형의 손도 선택된 쪽만 한 번에 바뀐다.",
          en: "Choosing both hands applies one hand preset to each side. A partner figure's hands change together only for the sides that are selected.",
        },
      },
      {
        id: "hand-model-drop",
        live: true,
        title: {
          ko: "손 모델을 놓으면 양손이 바뀐다",
          en: "Drop a hand model to replace both hands",
        },
        detail: {
          ko: "마법 포즈 탭에서 손 모델을 고르거나 놓으면 주인공 인형의 왼손과 오른손이 그 모델로 바뀐다.",
          en: "On the magic pose tab, choosing or dropping a hand model replaces the lead figure's left and right hands with that model.",
        },
      },
      {
        id: "surface-look-switch",
        live: true,
        title: {
          ko: "표면 색과 재질을 저장해 전환",
          en: "Save a surface color and texture, then switch",
        },
        detail: {
          ko: "도형이나 모델에서 지금 색과 재질을 이름으로 저장한다. 저장한 조합을 고르면 그 색과 재질로 돌아간다. 목록은 이 편집 화면에 남는다.",
          en: "On a shape or a model, name the current color and material. Choosing that saved look restores both. The list stays on this editing screen.",
        },
      },
    ],
  },
  {
    id: "krita",
    name: "Krita",
    notes: [
      {
        id: "krita-5-3-5",
        version: "5.3.5",
        releasedOn: "2026-11-25",
        sourceUrl: "https://krita.org/en/posts/2026/krita-5.3.5-released/",
        sourceLabel: {
          ko: "Krita 5.3.5 발표",
          en: "Krita 5.3.5 announcement",
        },
        highlights: [
          {
            ko: "버그 수정 릴리스다. 앱이 두 번 떠서 브러시와 메뉴가 빠지던 문제, Qt 6와 Wayland의 창·툴팁 문제를 고쳤다.",
            en: "A bugfix release. It fixes a double launch that dropped brushes and menu items, plus Qt 6 and Wayland window and tooltip issues.",
          },
          {
            ko: "발표문은 5.3.5를 작업용으로 보고, Qt 6로 옮긴 6.0.5는 더 실험적이라고 적는다.",
            en: "The announcement calls 5.3.5 suitable for production work and describes the Qt 6 line, 6.0.5, as more experimental.",
          },
        ],
      },
      {
        id: "krita-5-3-0",
        version: "5.3.0",
        releasedOn: "2026-03-24",
        sourceUrl: "https://krita.org/en/release-notes/krita-5-3-release-notes/",
        sourceLabel: {
          ko: "Krita 5.3 릴리스 노트",
          en: "Krita 5.3 release notes",
        },
        highlights: [
          {
            ko: "글자를 캔버스 위에서 고친다. 영역 안 줄바꿈, 경로를 따라가는 글, 글리프 팔레트가 있다.",
            en: "Text is edited on the canvas, with wrapped text, text on a path, and a glyph palette.",
          },
          {
            ko: "벡터 오브젝트를 나누고 합치는 만화 칸 편집 도구, 채우기 틈 메우기, 획 속도에 따라 보정을 줄이는 설정이 추가됐다.",
            en: "A comic panel tool splits and merges vector objects. Fill-tool gap closing and smoothing that eases off with stroke speed were added.",
          },
        ],
      },
    ],
    responses: [
      {
        id: "text-box-wrap",
        live: true,
        title: {
          ko: "상자 안에서 글자 줄바꿈",
          en: "Wrap text inside its box",
        },
        detail: {
          ko: "가로쓰기 글자는 상자 너비 안에서 나뉜다. 한글과 한자는 글자 단위, 라틴 문자는 낱말 단위다. 경로를 따라가는 글과 세로쓰기는 기존 조판을 유지한다.",
          en: "Horizontal text wraps inside its box. Hangul and Han break by character, and Latin text breaks by word. Text on a path and vertical text keep their existing layout.",
        },
      },
      {
        id: "text-in-circle",
        live: true,
        title: {
          ko: "원 안에 글자 흘리기",
          en: "Flow text inside a circle",
        },
        detail: {
          ko: "조판에서 원 안에 글자 흘리기를 켜면 가로쓰기 글자가 상자 너비와 같은 지름의 원 안에 들어간다. 위아래 줄은 짧고 가운데 줄은 길다. 경로를 따라가는 글과 세로쓰기는 기존 조판을 유지한다.",
          en: "In typesetting, flowing text inside a circle puts horizontal text in a circle whose diameter is the box width. The top and bottom lines are shorter, and the middle line is longer. Text on a path and vertical text keep their existing layout.",
        },
      },
      {
        id: "text-dominant-baseline",
        live: true,
        title: {
          ko: "글자 크기 기준 맞추기",
          en: "Align text to a size baseline",
        },
        detail: {
          ko: "조판의 글자 기준에서 가운데나 매달림을 고르면 글자가 글자 크기에 비례해 올라간다. 알파벳은 기존 위치다.",
          en: "Choosing Center or Hanging in typesetting raises the letters in proportion to the font size. Alphabetic keeps the existing position.",
        },
      },
      {
        id: "text-baseline-shift",
        live: true,
        title: {
          ko: "글자 기준선 이동",
          en: "Shift the text baseline",
        },
        detail: {
          ko: "조판의 기준선 이동이 양수면 글자가 위로 올라가고, 음수면 아래로 내려간다. 글자 상자의 위치는 그대로다.",
          en: "A positive baseline shift in typesetting raises the letters, and a negative shift lowers them. The text box stays where it was.",
        },
      },
      {
        id: "glyph-palette",
        live: true,
        title: {
          ko: "한글·한자 글자 모양 순환",
          en: "Cycle Hangul and Han glyph choices",
        },
        detail: {
          ko: "조판에서 마지막 글자가 소리 효과 한글이나 정한 한자 쌍이면 다음 모양으로 바꾼다. 글꼴 파일이 들고 있는 대체 글리프는 읽지 않는다.",
          en: "In typesetting, the last character cycles when it is a Hangul sound-effect letter or one of the chosen Han pairs. Alternates stored inside a font file are not read.",
        },
      },
      {
        id: "on-canvas-text",
        live: true,
        title: {
          ko: "캔버스 위에서 글자 고치기",
          en: "Edit text directly on the canvas",
        },
        detail: {
          ko: "글자·말풍선·스티커를 고르면 입력 칸이 그 글자 위에 붙는다. 확대해도 캐럿은 글자 위치에 남는다.",
          en: "Choosing text, a bubble, or a sticker puts the editor on those glyphs. The caret stays on the letters when the canvas is zoomed.",
        },
      },
      {
        id: "stroke-knife",
        live: true,
        title: {
          ko: "긋는 선으로 벡터 획 자르기",
          en: "Cut a vector stroke with a drawn line",
        },
        detail: {
          ko: "벡터 수술의 칼로 자르기는 드래그한 선이 획을 지나는 곳마다 나눈다. 두 번 지나면 조각은 셋이다. 선이 획을 지나지 않으면 그대로다.",
          en: "Knife in vector surgery splits a stroke at every crossing of the dragged line. Two crossings make three pieces. A line that misses the stroke leaves it unchanged.",
        },
      },
      {
        id: "panel-split",
        live: true,
        title: {
          ko: "칸 나누기·합치기",
          en: "Split and merge panels",
        },
        detail: {
          ko: "칸 검수에서 한 칸을 가로 또는 세로로 나누고, 둘 이상을 포함하는 사각형 하나로 합친다.",
          en: "In panel review, one panel can be split horizontally or vertically, and two or more panels can merge into their bounding rectangle.",
        },
      },
      {
        id: "curve-arc-snap",
        live: true,
        title: {
          ko: "세 점을 지나는 호에 붙이기",
          en: "Snap a stroke to an arc through three points",
        },
        detail: {
          ko: "곡선 자에서 호를 고르면 안내선과 획이 처음 점, 곡선 가운데, 끝 점을 지나는 호를 따른다. 두 조절점이 그 가운데를 움직인다.",
          en: "Choosing Arc on a curve ruler draws the guide and snaps the stroke to the arc through the start, the middle of the curve, and the end. Both control points move that middle.",
        },
      },
      {
        id: "timelapse-realtime",
        live: true,
        title: {
          ko: "타임랩스에 모든 단계 남기기",
          en: "Keep every step in a timelapse",
        },
        detail: {
          ko: "타임랩스에서 모든 단계 남기기를 켜면 그린 과정을 건너뛰지 않는다. 영상이 너무 커지면 메모리 상한으로만 줄인다.",
          en: "Turning on Keep every step in a timelapse records the drawing without skipping history steps. Only the memory limit can still thin an oversized recording.",
        },
      },
      {
        id: "hex-grid",
        live: true,
        title: {
          ko: "육각 격자",
          en: "Hexagonal grid",
        },
        detail: {
          ko: "아이소메트릭 그리드에서 육각을 켜면 0·60·120도 선으로 육각 칸이 보이고, 직선 도구도 그 축에 붙는다. 그 선택은 페이지에 남고, 끄면 다시 세 방향 아이소메트릭 선이며 키는 빠진다.",
          en: "Turning on Hex in the isometric grid draws lines at 0, 60, and 120 degrees, and the straight-line tool locks to those axes. The page keeps that choice. Turning it off restores the three isometric directions and drops the key.",
        },
      },
      {
        id: "interval-brush-copies",
        live: true,
        title: {
          ko: "일정한 간격으로 붓 복사",
          en: "Copy a brush stroke at a fixed interval",
        },
        detail: {
          ko: "대칭 자에서 간격을 고르면 같은 획이 32px씩 오른쪽으로 나란히 복사된다. 복사 수는 2에서 8까지다.",
          en: "Choosing Interval in the symmetry ruler copies the same stroke to the right in 32 px steps. The copy count runs from 2 to 8.",
        },
      },
      {
        id: "stylus-tilt-handedness",
        live: true,
        title: {
          ko: "펜 기울기 보정과 기본 기울기",
          en: "Pen tilt offset and a fallback tilt",
        },
        detail: {
          ko: "기울기 곡선에서 보정 X·Y를 더하면 펜이 보고한 기울기가 그 각도만큼 움직인다. 펜이 기울기를 보고하지 않으면 기본 기울기를 쓴다. 마우스 입력은 그대로다.",
          en: "Tilt offset X and Y shift the angle a pen reports. When a pen reports no tilt, the fallback tilt is used. Mouse input stays unchanged.",
        },
      },
      {
        id: "soft-texture",
        live: true,
        title: {
          ko: "부드러운 질감",
          en: "Soft texture strength",
        },
        detail: {
          ko: "브러시 그레인에서 부드러운 질감을 켜면 강도가 낮을 때 패턴이 거의 보이지 않고, 강도를 올릴수록 패턴이 드러난다.",
          en: "With soft texture on, a low grain strength keeps the pattern nearly invisible. Raising the strength reveals the pattern.",
        },
      },
      {
        id: "texture-invert-eraser",
        live: true,
        title: {
          ko: "지우개에서 질감 반전",
          en: "Invert texture while erasing",
        },
        detail: {
          ko: "그레인에서 지우개 질감 반전을 켜면 지우는 획만 패턴이 뒤집힌다. 칠하는 획은 같은 패턴을 유지한다.",
          en: "With texture invert on, only an eraser stroke flips the pattern. A paint stroke keeps the same pattern.",
        },
      },
      {
        id: "marker-blend",
        live: true,
        title: {
          ko: "마커는 색만 섞고 불투명도는 쌓지 않음",
          en: "A marker mixes color without stacking opacity",
        },
        detail: {
          ko: "치즐 마커로 같은 자리를 다시 칠하면 색은 섞이지만 불투명도는 더 진한 쪽을 넘지 않는다.",
          en: "Painting again with the chisel marker mixes the color, and the opacity stays at the stronger of the two strokes.",
        },
      },
      {
        id: "propagate-colors",
        live: true,
        title: {
          ko: "투명 칸으로 색 퍼뜨리기",
          en: "Spread color into transparent pixels",
        },
        detail: {
          ko: "필터 갤러리의 색 퍼뜨리기는 불투명한 색을 맞닿은 투명 칸으로 옮긴다. 알파는 그대로 둔다.",
          en: "Spread Color in the filter gallery copies opaque color into touching transparent pixels. Alpha stays as it was.",
        },
      },
      {
        id: "selection-shear",
        live: true,
        title: {
          ko: "고른 레이어를 함께 가로로 기울이기",
          en: "Shear the selected layers sideways together",
        },
        detail: {
          ko: "선택 도구의 가로 기울이기는 고른 레이어를 선택 중심 기준으로 15도씩 함께 기울인다. 놓인 요소는 60도에서 멈춘다.",
          en: "Sideways shear in the selection tools leans the chosen layers together by 15 degrees around the selection center. A placed layer stops at 60 degrees.",
        },
      },
      {
        id: "selection-quarter-turn",
        live: true,
        title: {
          ko: "고른 레이어를 함께 90도 돌리기",
          en: "Turn the selected layers a quarter turn together",
        },
        detail: {
          ko: "선택 도구의 90도 회전은 고른 레이어를 선택 중심 기준으로 함께 시계 방향으로 돌린다. 하나가 잠기거나 숨으면 아무것도 돌리지 않는다.",
          en: "Quarter turn in the selection tools rotates the chosen layers together around the selection center. If one is locked or hidden, none of them turn.",
        },
      },
      {
        id: "transform-frame-angle",
        live: true,
        title: {
          ko: "변형 상자를 기울여 늘리기",
          en: "Scale along a rotated transform box",
        },
        detail: {
          ko: "선택 도구에서 상자 각도를 정하면 그 가로·세로로 선택 경계와 그 안의 그림이 함께 늘어난다.",
          en: "In the selection tools, a box angle scales the selection and the picture inside it along that width and height.",
        },
      },
      {
        id: "reset-transparent",
        live: true,
        title: {
          ko: "투명 칸에 남은 색 지우기",
          en: "Clear color left in transparent pixels",
        },
        detail: {
          ko: "필터 갤러리의 투명 칸 색 지우기는 알파가 0인 칸의 남은 색만 검정으로 만든다. 보이는 픽셀은 그대로다.",
          en: "Clear Transparent Color in the filter gallery sets leftover color to black only where alpha is 0. Visible pixels stay as they are.",
        },
      },
      {
        id: "flat-color-overlay",
        live: true,
        title: {
          ko: "스케치를 한 색으로 덮기",
          en: "Cover a sketch with one color",
        },
        detail: {
          ko: "필터 갤러리의 스케치 단색은 알파가 있는 칸을 고른 색으로 덮는다. 선의 농도는 알파에 남는다.",
          en: "Sketch Color in the filter gallery paints pixels that have alpha with one chosen color. The line's density stays in the alpha.",
        },
      },
      {
        id: "color-history-scope",
        live: true,
        title: {
          ko: "색 기록을 작품마다 나누기",
          en: "Keep color history with one work or every work",
        },
        detail: {
          ko: "컬러 히스토리에서 이 작품을 고르면 그 작품의 색만 남는다. 모든 작품을 고르면 같은 계정의 색 기록이 돌아온다.",
          en: "Choosing This work in Color History keeps only that work's colors. Choosing Every work brings back the account's shared history.",
        },
      },
      {
        id: "eraser-latch-cursor",
        live: true,
        title: {
          ko: "지우개 모드의 도구 커서",
          en: "Tool cursors show eraser mode",
        },
        detail: {
          ko: "지우개 모드가 켜진 채 다른 도구를 고르면 그 커서가 지우개 모양이 된다. 붓 고리와 화면을 끄는 손바닥은 그대로다.",
          en: "Choosing another tool while eraser mode is on turns that cursor into an eraser. The brush ring and the grabbing hand stay as they are.",
        },
      },
      {
        id: "assistant-duplicate",
        live: true,
        title: {
          ko: "자를 복제하기",
          en: "Duplicate a ruler",
        },
        detail: {
          ko: "자 목록에서 복제를 누르면 같은 자가 조금 비켜 하나 더 생기고, 그 복제본이 선택된다. 원래 자는 그대로다.",
          en: "Duplicating a ruler in the list adds the same ruler a short step away and selects the copy. The original stays.",
        },
      },
      {
        id: "text-range-baseline",
        live: true,
        title: {
          ko: "크기가 다른 글자를 같은 기준선에 두기",
          en: "Keep mixed text sizes on one baseline",
        },
        detail: {
          ko: "이 글자 키우기를 누르면 그 글자만 커지고, 알파벳 기준에서는 큰 글자의 아래쪽에 맞춘다. 매달림 기준에서는 위쪽에 맞춘다.",
          en: "Enlarge this letter grows only that letter. An alphabetic baseline lines it up with the bottom of the larger letters. A hanging baseline lines it up with the top.",
        },
      },
      {
        id: "line-arrow-knife",
        live: true,
        title: {
          ko: "칼로 직선과 화살표를 나누기",
          en: "Cut a straight line or an arrow with the knife",
        },
        detail: {
          ko: "칼로 자르기가 직선이나 화살표를 지나면 그 자리에서 나눈다. 화살촉은 끝 조각에만 남고, 앞 조각은 직선이 된다.",
          en: "Knife splits a straight line or an arrow where the cut crosses it. The arrowhead stays on the last piece, and the earlier piece becomes a straight line.",
        },
      },
      {
        id: "shape-knife",
        live: true,
        title: {
          ko: "칼로 도형 테두리를 나누기",
          en: "Cut a shape outline with the knife",
        },
        detail: {
          ko: "칼로 자르기가 사각형, 타원, 삼각형, 다각형, 별 테두리를 두 곳에서 지나면 그 도형은 열린 획 두 개가 된다. 한 곳만 스치면 도형은 그대로다.",
          en: "When the knife crosses a rectangle, ellipse, triangle, polygon, or star outline in two places, the shape becomes two open strokes. A single touch leaves the shape as it is.",
        },
      },
      {
        id: "text-in-ellipse",
        live: true,
        title: {
          ko: "글자를 타원 안에 흘리기",
          en: "Flow text inside an ellipse",
        },
        detail: {
          ko: "원 안에 글자 흘리기를 켠 뒤 타원 높이를 바꾸면 위·아래 줄은 짧고 가운데 줄은 그 타원에 맞춰 길어진다. 높이를 너비와 같게 두면 원이다.",
          en: "With text flowing inside a circle, changing the ellipse height shortens the top and bottom lines and lengthens the middle to that ellipse. Matching the height to the width keeps a circle.",
        },
      },
      {
        id: "shape-number-units",
        live: true,
        title: {
          ko: "선택 숫자의 단위를 고르기",
          en: "Choose the unit of a selection number",
        },
        detail: {
          ko: "위치와 크기 칸을 우클릭하거나 단위를 누르면 픽셀과 페이지 너비 퍼센트를 고른다. 고른 단위는 그 칸들에 함께 적용된다.",
          en: "Right-click a position or size field, or press its unit, to choose pixels or a percent of the page width. The choice applies to those fields together.",
        },
      },
      {
        id: "text-paint-order",
        live: true,
        title: {
          ko: "글자 외곽선을 글자 앞이나 뒤에",
          en: "Put the letter outline behind or in front",
        },
        detail: {
          ko: "외곽선을 글자 뒤에 두면 테두리의 안쪽을 글자 색이 덮는다. 끄면 테두리가 글자 위에 올라앉는다.",
          en: "Keeping the outline behind the letters lets the letter color cover the inside of the border. Turning it off lays the border over the letters.",
        },
      },
      {
        id: "glyph-offset",
        live: true,
        title: {
          ko: "줄바꿈 없는 글자의 자리를 옮기기",
          en: "Move one glyph in an unwrapped line",
        },
        detail: {
          ko: "한 줄 글자에서 고른 글자를 가로·세로로 옮긴다. 줄을 나누거나 원 안에 흘리면 그 자리는 쓰지 않는다. 모두 제자리로 두면 글자는 다시 한 덩어리가 된다.",
          en: "In a single unwrapped line, the chosen glyph moves sideways or up and down. Wrapping or flowing inside a circle ignores those places. Putting every glyph back makes the line one block again.",
        },
      },
      {
        id: "text-style-preset",
        live: true,
        title: {
          ko: "글자 모양을 저장해 새 글에 쓰기",
          en: "Save a text style and start new text from it",
        },
        detail: {
          ko: "조판에서 이 모양 저장을 누르면 글꼴·크기·색·자간·기준이 목록에 남는다. 새 글을 누르면 그 모양이 다음 글 블록의 시작이 된다.",
          en: "Save this style in typesetting keeps the font, size, color, tracking, and baseline in a list. New text makes that style the start of the next text block.",
        },
      },
      {
        id: "radiance-rgbe",
        live: true,
        title: {
          ko: "Radiance 그림을 열고 다시 받기",
          en: "Open a Radiance picture and save one back",
        },
        detail: {
          ko: ".hdr 파일을 캔버스 그림으로 연다. 1을 넘는 빛은 눌러 담고, 고른 그림은 Radiance로 받기로 다시 저장한다. 알파 칸은 불투명으로 본다.",
          en: "An .hdr file opens as a canvas picture. Light above 1 is pressed into the byte range, and Radiance save writes the chosen picture back. Alpha is treated as opaque.",
        },
      },
      {
        id: "brush-mutator",
        live: true,
        title: {
          ko: "붓 크기와 기울기와 색을 한 번 흔들기",
          en: "Shake brush size, tilt, and color once",
        },
        detail: {
          ko: "그리기에서 붓 흔들기를 누르면 지금 크기, 기울기, 색이 각 폭 안에서 한 번씩 바뀐다. 폭을 0으로 두면 그 값은 그대로다.",
          en: "In drawing, Shake brush moves the current size, tilt, and color once inside each range. A range of zero leaves that value as it is.",
        },
      },
      {
        id: "grid-guide-color",
        live: true,
        title: {
          ko: "격자와 안내선의 색을 작품에 남기기",
          en: "Save the grid and guide color with the page",
        },
        detail: {
          ko: "격자 옆의 색을 고르면 사각 격자와 사용자 안내선이 그 색으로 바뀌고, 그 페이지에 남는다. 기본 파랑으로 되돌리면 색 키는 빠진다.",
          en: "The color beside the grid changes the rectangular grid and the user guides, and the page keeps it. Returning to the default blue removes the color key.",
        },
      },
      {
        id: "rect-grid-axis",
        live: true,
        title: {
          ko: "사각 격자의 가로줄 또는 세로줄만 보기",
          en: "Show only the horizontal or vertical lines of a grid",
        },
        detail: {
          ko: "그리드를 켠 뒤 격자 줄 방향에서 가로줄만 또는 세로줄만 고르면 그 방향의 선만 남고, 그 선택은 페이지에 남는다. 가로·세로를 고르면 둘 다 돌아오고 키는 빠진다.",
          en: "With the grid on, choosing only horizontal or only vertical lines leaves that direction, and the page keeps the choice. Choosing both brings the full grid back and drops the key.",
        },
      },
      {
        id: "zoom-center-keyboard",
        live: true,
        title: {
          ko: "키보드는 화면 중앙, 휠은 포인터",
          en: "Keyboard zoom holds the center, the wheel holds the pointer",
        },
        detail: {
          ko: "확대·축소 키는 보기 영역의 중앙을 고정한다. 휠 확대는 포인터 아래의 점을 고정한다.",
          en: "The zoom keys keep the center of the view still. Wheel zoom keeps the point under the pointer still.",
        },
      },
      {
        id: "pressure-curve-corner",
        live: true,
        title: {
          ko: "필압 곡선의 각진 점",
          en: "A sharp corner on the pressure curve",
        },
        detail: {
          ko: "필압 곡선에서 고른 점을 각지게 하면 그 점 좌우 구간이 직선으로 잇는다. 끄면 다시 매끄러운 곡선이 된다.",
          en: "Marking a pressure-curve point as a corner joins the segments on either side with straight lines. Turning it off restores the smooth curve.",
        },
      },
    ],
  },
  {
    id: "ibis-paint",
    name: "ibisPaint",
    notes: [
      {
        id: "ibis-14-1-0",
        version: "14.1.0",
        releasedOn: "2026-09-07",
        sourceUrl: "https://ibispaint.com/information.jsp?newsID=303340270",
        sourceLabel: {
          ko: "ibisPaint 14.1.0 안내",
          en: "ibisPaint 14.1.0 notice",
        },
        highlights: [
          {
            ko: "브러시마다 안정화와 페이드를 따로 둔다. 실시간 안정화는 Constant와 Fast Strokes 두 가지다.",
            en: "Stabilizer and fade can be set per brush. Real-time stabilization has Constant and Fast Strokes modes.",
          },
          {
            ko: "3D 소재를 놓는 3D 레이어, 자유 곡선을 직선·베지어로 고치는 Smart Shapes, 고른 레이어만 보이는 Solo Mode가 추가됐다.",
            en: "A 3D layer places 3D materials. Smart Shapes corrects freehand marks into lines and Bezier curves. Solo Mode shows only the chosen layer.",
          },
          {
            ko: "애니메이션에 소리를 넣을 수 있다. Smart Credits라는 포인트 과금은 이 브리프의 설계 대상이 아니다.",
            en: "Animation can include audio. Their Smart Credits point charge is outside this brief.",
          },
        ],
      },
      {
        id: "ibis-14-1-7",
        version: "14.1.7",
        releasedOn: "2026-11-24",
        sourceUrl: "https://ibispaint.com/historyAndRights.jsp?newsID=318295142",
        sourceLabel: {
          ko: "ibisPaint 14.1.7 이력",
          en: "ibisPaint 14.1.7 history",
        },
        highlights: [
          {
            ko: "iPhone·iPad용 14.1.7은 구매 화면의 약관 링크, 자동 갱신 문구, 추적 권한 요청 시점만 바꿨다. 그리기 기능 추가는 없다.",
            en: "The iPhone and iPad 14.1.7 build only changes purchase-screen legal links, auto-renewal wording, and when tracking permission is requested. It adds no drawing feature.",
          },
        ],
      },
    ],
    responses: [
      {
        id: "per-brush-stabilizer",
        live: true,
        title: {
          ko: "브러시마다 다른 안정화",
          en: "A different stabilizer per brush",
        },
        detail: {
          ko: "브러시 설정에 보정 방식을 따로 둔다. 빠른 획에서 보정을 줄이는 값도 그 브러시에 남고, 전역 안정화는 그대로다.",
          en: "Each brush keeps its own stabilizer mode, including less correction on fast strokes. The global stabilizer stays.",
        },
      },
      {
        id: "solo-layer",
        live: true,
        title: {
          ko: "고른 레이어만 보기",
          en: "Show only the selected layer",
        },
        detail: {
          ko: "한 레이어만 캔버스에 보이게 했다가, 끄면 이전 표시 상태로 돌아간다.",
          en: "Show one layer on the canvas, then restore the previous visibility when the mode is turned off.",
        },
      },
      {
        id: "animation-soundtrack",
        live: true,
        title: {
          ko: "셀 애니메이션에 소리 붙이기",
          en: "Attach sound to a cel animation",
        },
        detail: {
          ko: "프레임 애니메이션을 연 셀에 1.5MB 이하의 짧은 소리를 붙일 수 있다. 소리와 함께 재생하면 셀이 소리 위치에 맞춰 바뀌고, 소리를 끄면 클립은 남아 있다.",
          en: "A frame-animation cel can carry a short sound file up to 1.5 MB. Playing with sound advances the cels to the sound position. Muting keeps the clip and silences it.",
        },
      },
    ],
  },
  {
    id: "photoshop",
    name: "Photoshop",
    notes: [
      {
        id: "photoshop-28",
        version: "28.0",
        releasedOn: "2026-11-10",
        sourceUrl: "https://helpx.adobe.com/photoshop/desktop/whats-new/photoshop-on-desktop-release-notes.html",
        sourceLabel: {
          ko: "Photoshop 데스크톱 릴리스 노트",
          en: "Photoshop desktop release notes",
        },
        highlights: [
          {
            ko: "2026년 11월 데스크톱 28.0이다. 문서의 마지막 수정일은 2026-11-10이다.",
            en: "Desktop version 28.0, November 2026. The notes were last updated on 2026-11-10.",
          },
          {
            ko: "Relight로 사진의 빛을 더하고, Quick Compare로 원본과 편집을 나란히 본다. 생성형 재스타일, 제거, 업스케일, 재구성도 같은 노트에 있다.",
            en: "Relight adds light to a photo. Quick Compare shows the original and the edit together. The same notes also list generative restyle, remove, upscale, and recompose.",
          },
          {
            ko: "글자 스타일을 다른 글 블록에 복사하고, 동적 텍스트를 켜고 꺼도 글자 속성이 남는다.",
            en: "Character styles can be copied onto another text block, and character attributes survive toggling dynamic text.",
          },
        ],
      },
    ],
    responses: [
      {
        id: "quick-compare",
        live: true,
        title: {
          ko: "보정 전과 후를 한 화면에서",
          en: "Before and after on one screen",
        },
        detail: {
          ko: "필터 대화상자에서 원본과 적용 결과를 한 화면에서 가른다. 클라우드 생성형 편집은 이 브리프의 대상이 아니다.",
          en: "The filter dialog splits the original and the filtered result on one screen. Cloud generative editing is outside this brief.",
        },
      },
      {
        id: "text-style-copy",
        live: true,
        title: {
          ko: "글자 모양을 다른 글에 붙이기",
          en: "Copy a character style onto another text block",
        },
        detail: {
          ko: "조판에서 글꼴·크기·색·자간·행간을 복사해 다른 글 블록에 붙인다. 문장과 위치는 따라가지 않는다.",
          en: "Typesetting can copy font, size, color, tracking, and leading onto another text block. The words and position stay put.",
        },
      },
      {
        id: "dynamic-text-style",
        live: true,
        title: {
          ko: "동적 글자를 켜고 꺼도 속성이 남음",
          en: "Character attributes survive the dynamic text switch",
        },
        detail: {
          ko: "동적 글자를 켜거나 꺼도 문장·글꼴·크기·색은 지워지지 않는다.",
          en: "Turning dynamic text on or off keeps the words, font, size, and color.",
        },
      },
    ],
  },
  {
    id: "procreate",
    name: "Procreate",
    notes: [
      {
        id: "procreate-5-4",
        version: "5.4",
        releasedOn: "2025-09-11",
        sourceUrl: "https://help.procreate.com/articles/Ls9oMu-procreate-5-4-update-at-a-glance",
        sourceLabel: {
          ko: "Procreate 5.4 핸드북",
          en: "Procreate 5.4 handbook",
        },
        highlights: [
          {
            ko: "기능 단위의 최신 공개 설명은 5.4 핸드북이다. App Store 버전 이력은 5.4를 2025-09-11로 적는다.",
            en: "The latest public feature write-up is the 5.4 handbook. The App Store version history lists 5.4 on 2025-09-11.",
          },
          {
            ko: "브러시 라이브러리, 검색, 180개 새 브러시, 획 간격·둥글기 흔들림, 브러시별 필압 곡선, 알파 한계값이 추가됐다.",
            en: "Brush libraries, search, 180 new brushes, spacing and roundness jitter, a per-brush pressure graph, and an alpha threshold were added.",
          },
          {
            ko: "2026-12-05에 본 App Store 목록은 빌드 5.4.15를 Nov 9로만 적고 연도는 없다. 그래서 기능 설명은 5.4에 둔다.",
            en: "The App Store listing checked on 2026-12-05 shows build 5.4.15 as Nov 9 with no year. Feature notes stay on 5.4.",
          },
        ],
      },
    ],
    responses: [
      {
        id: "brush-library-search",
        live: true,
        title: {
          ko: "브러시 검색과 획 흔들림",
          en: "Brush search and stroke jitter",
        },
        detail: {
          ko: "내 브러시를 이름으로 찾고, 브러시마다 필압 곡선과 간격 흔들림을 둔다.",
          en: "Search saved brushes by name. Each brush keeps its own pressure curve and spacing jitter.",
        },
      },
    ],
  },
];

export function getMarketUpdateProduct(productId: string): MarketUpdateProduct {
  const found = MARKET_UPDATE_PRODUCTS.find((product) => product.id === productId);
  if (found) return found;
  const fallback = MARKET_UPDATE_PRODUCTS[0];
  if (!fallback) {
    throw new Error("공개 업데이트 브리프에 제품이 없습니다.");
  }
  return fallback;
}
