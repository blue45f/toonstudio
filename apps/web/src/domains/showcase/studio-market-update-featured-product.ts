import type { MarketUpdateProduct } from "./studio-market-update-brief";

export const MARKET_UPDATE_FEATURED_PRODUCT: MarketUpdateProduct =
  {
    id: "krita",
    name: "Krita",
    notes: [
      {
        id: "krita-2026-12-report",
        version: "5.3.5.1 · Dec 2026",
        releasedOn: "2026-12-15",
        sourceUrl: "https://krita.org/en/posts/2026/monthly-report-2612/",
        sourceLabel: {
          ko: "Krita 2026년 12월 월간 개발 리포트",
          en: "Krita Monthly Report - December 2026",
        },
        highlights: [
          {
            ko: "Android 전용 5.3.5.1 패치에 태블릿 환경설정 내 스타일러스 커서 숨김 토글이 추가됐어요.",
            en: "Android-only 5.3.5.1 adds a stylus cursor hiding toggle under Preferences -> Tablet settings.",
          },
          {
            ko: "차기 개발(Krita Next)에서는 한 획 안에서 불투명도가 쌓이지 않는 Clamp 페인팅 모드, 중심 대신 피벗 기준 회전·기울이기, Overview 도커 흑백 미리보기 버튼, 도구 상자 비활성 도구 숨김을 소개해요.",
            en: "Krita Next development adds Clamp painting mode to avoid opacity buildup within one stroke, pivot-based rotate and shear in the Transform Tool, a grayscale Overview Docker button, and hiding disabled tools in the Toolbox.",
          },
        ],
      },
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
            ko: "버그 수정 릴리스예요. 앱이 두 번 떠서 브러시와 메뉴가 빠지던 문제, Qt 6와 Wayland의 창·툴팁 문제를 고쳤어요.",
            en: "A bugfix release. It fixes a double launch that dropped brushes and menu items, plus Qt 6 and Wayland window and tooltip issues.",
          },
          {
            ko: "발표문은 5.3.5를 작업용으로 보고, Qt 6로 옮긴 6.0.5는 더 실험적이라고 적고 있어요.",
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
            ko: "글자를 캔버스 위에서 고쳐요. 영역 안 줄바꿈, 경로를 따라가는 글, 글리프 팔레트가 있어요.",
            en: "Text is edited on the canvas, with wrapped text, text on a path, and a glyph palette.",
          },
          {
            ko: "벡터 오브젝트를 나누고 합치는 만화 칸 편집 도구, 채우기 틈 메우기, 획 속도에 따라 보정을 줄이는 설정이 추가됐어요.",
            en: "A comic panel tool splits and merges vector objects. Fill-tool gap closing and smoothing that eases off with stroke speed were added.",
          },
          {
            ko: "팔레트는 견본이 클래스로 적힌 .css 파일을 읽을 수 있어요.",
            en: "The palette can load a .css file whose classes represent the swatches.",
          },
          {
            ko: "한 픽셀 브러시의 Pixel 보정은 선이 직각으로 겹치거나 두 칸으로 굵어지지 않게 해 줘요.",
            en: "Pixel smoothing for a one-pixel brush keeps the line from forming right-angle corners or doubling in width.",
          },
          {
            ko: "곡선 원근 보조선은 타원 대신 원호를 사용해 두 소실점으로 이어지는 곡선을 그리도록 도와줘요.",
            en: "The curvilinear perspective assistant uses circular arcs instead of ellipses to guide curves toward two vanishing points.",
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
          ko: "가로쓰기 글자는 상자 너비 안에서 나뉘어요. 한글과 한자는 글자 단위, 라틴 문자는 낱말 단위예요. 경로를 따라가는 글과 세로쓰기는 기존 조판을 유지해요.",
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
          ko: "조판에서 원 안에 글자 흘리기를 켜면 가로쓰기 글자가 상자 너비와 같은 지름의 원 안에 들어가요. 위아래 줄은 짧고 가운데 줄은 길어요. 경로를 따라가는 글과 세로쓰기는 기존 조판을 유지해요.",
          en: "In typesetting, flowing text inside a circle puts horizontal text in a circle whose diameter is the box width. The top and bottom lines are shorter, and the middle line is longer. Text on a path and vertical text keep their existing layout.",
        },
      },
      {
        id: "text-in-triangle",
        live: true,
        title: {
          ko: "삼각형 안에 글자 흘리기",
          en: "Flow text inside a triangle",
        },
        detail: {
          ko: "조판에서 삼각형 안에 글자 흘리기를 켜면 가로쓰기 글자가 위쪽 꼭짓점 삼각형 안에 들어가요. 위 줄은 짧고 아래 줄은 길어요. 세로쓰기와 루비는 그대로 유지돼요.",
          en: "In typesetting, flowing text inside a triangle puts horizontal text in an upright triangle. Upper lines are shorter and lower lines are longer. Vertical text and ruby stay as they are.",
        },
      },
      {
        id: "text-in-shape",
        live: true,
        title: {
          ko: "도형 안에 글자 흘리기",
          en: "Flow text inside a shape",
        },
        detail: {
          ko: "조판에서 닫힌 도형을 고르면 가로쓰기 글자가 그 안에서 줄마다 폭을 맞춰요. 넘치는 글자는 도형 아래에 이어지고 SVG로 내보내도 같은 배치가 유지돼요. 선과 화살표는 선택할 수 없고, 세로쓰기와 루비는 기존 배치를 유지해요.",
          en: "Choose a closed shape to wrap horizontal text to its outline. Overflow continues below the shape, and SVG export preserves the layout. Lines and arrows cannot be selected; vertical text and ruby keep their existing layout.",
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
          ko: "조판의 글자 기준에서 가운데나 매달림을 고르면 글자가 글자 크기에 비례해 올라가요. 표의는 글꼴이 알려 주는 기준선을 쓰고, 없으면 글자 크기의 5분의 1만큼 내려가요. 알파벳은 기존 위치예요.",
          en: "Choosing Center or Hanging in typesetting raises the letters in proportion to the font size. Ideographic uses the font baseline, and otherwise lowers the letters by one fifth of the font size. Alphabetic keeps the existing position.",
        },
      },
      {
        id: "text-alignment-baseline",
        live: true,
        title: {
          ko: "섞인 글자 크기 기준",
          en: "Align mixed letter sizes on their own baseline",
        },
        detail: {
          ko: "섞인 글자 기준을 고르면 한 줄에서 크기가 다른 글자만 그 기준에 맞춰요. 글자 기준의 줄 전체 높이는 그대로예요. 비워 두면 글자 기준을 따라가요.",
          en: "Choosing a mixed-size baseline aligns only the letters of different sizes on one line. The whole line still follows the text baseline. Leaving it empty follows the text baseline.",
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
          ko: "조판의 기준선 이동이 양수면 글자가 위로 올라가고, 음수면 아래로 내려가요. 글자 상자의 위치는 그대로예요.",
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
          ko: "조판에서 마지막 글자가 소리 효과 한글이나 정한 한자 쌍이면 다음 모양으로 바꿔요. 글꼴 파일이 들고 있는 대체 글리프는 읽지 않아요.",
          en: "In typesetting, the last character cycles when it is a Hangul sound-effect letter or one of the chosen Han pairs. Alternates stored inside a font file are not read.",
        },
      },
      {
        id: "opentype-font-glyphs",
        live: false,
        title: {
          ko: "글꼴 파일의 OpenType 대체 글리프 읽기",
          en: "Read OpenType alternate glyphs from font files",
        },
        detail: {
          ko: "현재 글자 모양 순환은 정해진 한글·한자 쌍만 지원해요. 글꼴 파일 안의 OpenType 대체 글리프 테이블을 직접 읽어 선택하는 기능은 아직 설계 제안이에요.",
          en: "Current glyph cycling only covers built-in Hangul and Han pairs. Reading OpenType alternate glyph tables directly from font files remains a design proposal.",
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
          ko: "글자·말풍선·스티커를 고르면 입력 칸이 그 글자 위에 붙어요. 확대해도 캐럿은 글자 위치에 남아요.",
          en: "Choosing text, a bubble, or a sticker puts the editor on those glyphs. The caret stays on the letters when the canvas is zoomed.",
        },
      },
      {
        id: "stroke-offset",
        live: true,
        title: {
          ko: "획을 평행하게 밀기",
          en: "Offset a stroke by a constant distance",
        },
        detail: {
          ko: "경로 밀기로 획이나 도형 테두리 근처에서 끌면 진행 방향의 왼쪽으로 일정한 거리만 움직여요. 꺾인 꼭짓점도 그 거리를 넘지 않고, 도형은 화면에 보이던 테두리를 밀어요.",
          en: "Offsetting near a stroke or a shape outline moves it by a constant distance to the left of its direction. A bent corner stays within that distance, and a shape moves the outline that was on screen.",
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
          ko: "벡터 수술의 칼로 자르기는 드래그한 선이 획을 지나는 곳마다 나눠요. 두 번 지나면 조각은 셋이에요. 선이 획을 지나지 않으면 그대로예요.",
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
          ko: "칸 검수에서 한 칸을 가로 또는 세로로 나누고, 둘 이상을 포함하는 사각형 하나로 합쳐요.",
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
          ko: "곡선 자에서 호를 고르면 안내선과 획이 처음 점, 곡선 가운데, 끝 점을 지나는 호를 따라가요. 두 조절점이 그 가운데를 움직여요.",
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
          ko: "타임랩스에서 모든 단계 남기기를 켜면 그린 과정을 건너뛰지 않아요. 영상이 너무 커지면 메모리 상한으로만 줄여요.",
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
          ko: "아이소메트릭 그리드에서 육각을 켜면 0·60·120도 선으로 육각 칸이 보이고, 직선 도구도 그 축에 붙어요. 그 선택은 페이지에 남고, 끄면 다시 세 방향 아이소메트릭 선으로 돌아오며 키는 빠져요.",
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
          ko: "대칭 자에서 간격을 고르면 같은 획이 32px씩 오른쪽으로 나란히 복사돼요. 복사 수는 2에서 8까지예요.",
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
          ko: "기울기 곡선에서 보정 X·Y를 더하면 펜이 보고한 기울기가 그 각도만큼 움직여요. 펜이 기울기를 보고하지 않으면 기본 기울기를 써요. 마우스 입력은 그대로예요.",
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
          ko: "브러시 그레인에서 부드러운 질감을 켜면 강도가 낮을 때 패턴이 거의 보이지 않고, 강도를 올릴수록 패턴이 드러나요.",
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
          ko: "그레인에서 지우개 질감 반전을 켜면 지우는 획만 패턴이 뒤집혀요. 칠하는 획은 같은 패턴을 유지해요.",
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
          ko: "치즐 마커로 같은 자리를 다시 칠하면 색은 섞이지만 불투명도는 더 진한 쪽을 넘지 않아요.",
          en: "Painting again with the chisel marker mixes the color, and the opacity stays at the stronger of the two strokes.",
        },
      },
      {
        id: "marker-layer-blend",
        live: true,
        title: {
          ko: "마커 합성은 불투명도를 쌓지 않음",
          en: "Marker blend does not stack opacity",
        },
        detail: {
          ko: "확장 합성의 마커는 색을 보통처럼 섞고, 불투명도는 위아래 중 더 진한 쪽을 넘지 않아요. 같은 색을 반투명으로 다시 덮어도 더 진해지지 않아요.",
          en: "Marker in the extended blends mixes color the usual way, and the opacity stays at the stronger of the two layers. Covering the same color again at partial opacity does not make it stronger.",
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
          ko: "필터 갤러리의 색 퍼뜨리기는 불투명한 색을 맞닿은 투명 칸으로 옮겨요. 알파는 그대로 둬요.",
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
          ko: "선택 도구의 가로 기울이기는 고른 레이어를 선택 중심 기준으로 15도씩 함께 기울여요. 놓인 요소는 60도에서 멈춰요.",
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
          ko: "선택 도구의 90도 회전은 고른 레이어를 선택 중심 기준으로 함께 시계 방향으로 돌려요. 하나가 잠기거나 숨으면 아무것도 돌리지 않아요.",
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
          ko: "선택 도구에서 상자 각도를 정하면 그 가로·세로로 선택 경계와 그 안의 그림이 함께 늘어나요.",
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
          ko: "필터 갤러리의 투명 칸 색 지우기는 알파가 0인 칸의 남은 색만 검정으로 바꿔요. 보이는 픽셀은 그대로예요.",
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
          ko: "필터 갤러리의 스케치 단색은 알파가 있는 칸을 고른 색으로 덮어요. 선의 농도는 알파에 남아요.",
          en: "Sketch Color in the filter gallery paints pixels that have alpha with one chosen color. The line's density stays in the alpha.",
        },
      },
      {
        id: "css-class-palette",
        live: true,
        title: {
          ko: "CSS 클래스 색을 팔레트로 읽기",
          en: "Read CSS class colors as a palette",
        },
        detail: {
          ko: "팔레트 가져오기에서 .css의 단일 클래스 규칙에 있는 color 속성을 견본으로 읽어요. hex, rgb, rgba, hsl, hsla를 받고, 잘린 규칙이나 잘못된 클래스 색상은 거절해요. 클래스 색상이 없으면 기존 CSS 변수를 읽어요.",
          en: "Palette import reads the color property of each single-class .css rule as a swatch. It accepts hex, rgb, rgba, hsl, and hsla, and refuses incomplete rules or invalid class colors. Without class colors, existing CSS variables are read.",
        },
      },
      {
        id: "dash-offset",
        live: true,
        title: {
          ko: "점선이 시작하는 자리",
          en: "Where a dashed stroke starts",
        },
        detail: {
          ko: "파선, 점선, 쇄선에서 점선 시작을 옮기면 패턴이 한 주기 안에서 미끄러져요. 실선은 시작 자리가 없어요.",
          en: "On a dash, dot, or dash-dot stroke, moving the dash start slides the pattern within one cycle. A solid stroke has no start position.",
        },
      },
      {
        id: "pixel-line-corners",
        live: true,
        title: {
          ko: "한 픽셀 선의 직각 모서리 빼기",
          en: "Drop right-angle corners on a one-pixel line",
        },
        detail: {
          ko: "픽셀 펜으로 그리는 동안 직각으로 겹친 칸을 빼고, 저장된 1px 선을 다시 찍을 때도 같은 칸을 빼 선이 두 칸으로 굵어지지 않게 해 줘요. 더 굵은 촉은 그대로예요.",
          en: "While drawing with the pixel pencil, overlapping right-angle cells are removed. Replaying a saved 1px line drops those cells too, so the stroke does not become two cells wide. A wider tip is unchanged.",
        },
      },
      {
        id: "concentric-guide-snap",
        live: true,
        title: {
          ko: "동심원 보조선에 펜 붙이기",
          en: "Snap the pen to concentric guide arcs",
        },
        detail: {
          ko: "원근 가이드의 동심원을 켜면 펜이 가장 가까운 원호에 붙어요. 방사를 켜면 중심을 지나는 스포크에 붙어요. 보조선을 끄면 직선 소실점 스냅이 그대로 유지돼요.",
          en: "With concentric guides on, the pen sticks to the nearest circular arc. Radial guides stick to a spoke through the center. Turning the guides off keeps straight vanishing-point snap.",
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
          ko: "컬러 히스토리에서 이 작품을 고르면 그 작품의 색만 남아요. 모든 작품을 고르면 같은 계정의 색 기록이 돌아와요.",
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
          ko: "지우개 모드가 켜진 채 다른 도구를 고르면 그 커서가 지우개 모양이 돼요. 붓 고리와 화면을 끄는 손바닥은 그대로예요.",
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
          ko: "자 목록에서 복제를 누르면 같은 자가 조금 비켜 하나 더 생기고, 그 복제본이 선택돼요. 원래 자는 그대로예요.",
          en: "Duplicating a ruler in the list adds the same ruler a short step away and selects the copy. The original stays.",
        },
      },
      {
        id: "curvilinear-guide",
        live: true,
        title: {
          ko: "두 소실점을 잇는 원호",
          en: "Arcs through two vanishing points",
        },
        detail: {
          ko: "보조 격자에서 원호를 고르면 두 소실점을 함께 지나는 원들이 보여요. 펜은 획이 시작한 그 원 위에 붙고, 소실점이 하나뿐이면 직선 스냅을 유지해요.",
          en: "Choosing Arcs in the auxiliary grid shows circles that pass through both vanishing points. The pen stays on the circle where the stroke started. A single vanishing point keeps straight snapping.",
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
          ko: "글에서 끌어 고른 글자만 크기를 바꿀 수 있고, 알파벳 기준에서는 큰 글자의 아래쪽에 맞춰요. 매달림 기준에서는 위쪽에 맞춰요.",
          en: "You can change the size of only the letters you select. An alphabetic baseline lines them up with the bottom of the larger letters. A hanging baseline lines them up with the top.",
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
          ko: "칼로 자르기가 직선이나 화살표를 지나면 그 자리에서 나눠요. 화살촉은 끝 조각에만 남고, 앞 조각은 직선이 돼요.",
          en: "Knife splits a straight line or an arrow where the cut crosses it. The arrowhead stays on the last piece, and the earlier piece becomes a straight line.",
        },
      },
      {
        id: "shape-fill-rule",
        live: true,
        title: {
          ko: "겹친 자유선 면을 비우기",
          en: "Leave holes where a freehand stroke overlaps itself",
        },
        detail: {
          ko: "채운 자유선이 자기 자신과 겹치면 겹친 자리를 비울 수 있어요. 끄면 겹친 자리도 채워요.",
          en: "A filled freehand stroke that crosses itself can leave the overlap empty. Turning it off fills the overlap too.",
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
          ko: "칼로 자르기가 사각형, 타원, 삼각형, 다각형, 별 테두리를 두 곳에서 지나면 그 도형은 열린 획 두 개가 돼요. 채움이 있으면 두 조각이 그 색을 유지해요. 사각형은 화면에 그려진 모서리 반경을 따라가고, 반경이 0이면 각진 상자예요. 한 곳만 스치면 도형은 그대로예요.",
          en: "When the knife crosses a rectangle, ellipse, triangle, polygon, or star outline in two places, the shape becomes two open strokes. A fill stays on both pieces. A rectangle follows the corner radius drawn on screen, and a radius of 0 stays a sharp box. A single touch leaves the shape as it is.",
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
          ko: "원 안에 글자 흘리기를 켠 뒤 타원 높이를 바꾸면 위·아래 줄은 짧고 가운데 줄은 그 타원에 맞춰 길어져요. 높이를 너비와 같게 두면 원이에요.",
          en: "With text flowing inside a circle, changing the ellipse height shortens the top and bottom lines and lengthens the middle to that ellipse. Matching the height to the width keeps a circle.",
        },
      },
      {
        id: "text-path-start",
        live: true,
        title: {
          ko: "경로 글자의 시작 위치",
          en: "Choose where text starts on a path",
        },
        detail: {
          ko: "경로를 따라가는 글의 시작 위치를 옮기면 글자가 그 지점부터 이어져요. 0이면 경로 앞머리예요.",
          en: "Moving the start of text on a path makes the letters begin at that point. Zero keeps the beginning of the path.",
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
          ko: "위치와 크기 칸을 우클릭하거나 단위를 누르면 픽셀과 페이지 너비 퍼센트를 골라요. 고른 단위는 그 칸들에 함께 적용돼요.",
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
          ko: "외곽선을 글자 뒤에 두면 테두리의 안쪽을 글자 색이 덮어요. 끄면 테두리가 글자 위에 올라앉아요.",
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
          ko: "한 줄 글자에서 고른 글자를 가로·세로로 옮겨요. 줄을 나누거나 원 안에 흘리면 그 자리는 쓰지 않아요. 모두 제자리로 두면 글자는 다시 한 덩어리가 돼요.",
          en: "In a single unwrapped line, the chosen glyph moves sideways or up and down. Wrapping or flowing inside a circle ignores those places. Putting every glyph back makes the line one block again.",
        },
      },
      {
        id: "multi-text-style",
        live: true,
        title: {
          ko: "여러 글의 색과 크기를 같이 바꾸기",
          en: "Change the color and size of several texts together",
        },
        detail: {
          ko: "글과 말풍선을 둘 이상 고르면 기본 글자 색과 글자 크기가 선택 전체에 같이 적용돼요. 부분 글자 서식은 유지해요. 잠긴 글은 빠지고, 말풍선 바탕색은 바뀌지 않아요.",
          en: "Selecting two or more texts or balloons applies the base text color and size to the whole selection while preserving character range formatting. Locked text is left out, and a balloon's body color stays.",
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
          ko: "조판에서 이 모양 저장을 누르면 글꼴·크기·색·자간·기준이 목록에 남아요. 새 글을 누르면 그 모양이 다음 글 블록의 시작이 돼요.",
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
          ko: ".hdr 파일을 캔버스 그림으로 열어요. 1을 넘는 빛은 눌러 담고, 고른 그림은 Radiance로 받기로 다시 저장해요. 알파 칸은 불투명으로 봐요.",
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
          ko: "그리기에서 붓 흔들기를 누르면 지금 크기, 기울기, 색이 각 폭 안에서 한 번씩 바뀌어요. 폭을 0으로 두면 그 값은 그대로예요.",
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
          ko: "격자 옆의 색을 고르면 사각 격자와 사용자 안내선이 그 색으로 바뀌고, 그 페이지에 남아요. 기본 파랑으로 되돌리면 색 키는 빠져요.",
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
          ko: "그리드를 켠 뒤 격자 줄 방향에서 가로줄만 또는 세로줄만 고르면 그 방향의 선만 남고, 그 선택은 페이지에 남아요. 가로·세로를 고르면 둘 다 돌아오고 키는 빠져요.",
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
          ko: "확대·축소 키는 보기 영역의 중앙을 고정해요. 휠 확대는 포인터 아래의 점을 고정해요.",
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
          ko: "필압 곡선에서 고른 점을 각지게 하면 그 점 좌우 구간이 직선으로 이어져요. 끄면 다시 매끄러운 곡선이 돼요.",
          en: "Marking a pressure-curve point as a corner joins the segments on either side with straight lines. Turning it off restores the smooth curve.",
        },
      },
      {
        id: "stabilizer-speed-samples",
        live: true,
        title: {
          ko: "느릴 때와 빠를 때의 보정 세기",
          en: "Smoothing strength at a slow speed and a fast speed",
        },
        detail: {
          ko: "선 보정에서 느리면 세게를 고르면 천천히 그릴 때 강도 8, 빠르게 그을 때 강도 2를 쓰고 그 사이를 이어 줘요. 정수 슬라이더로 고른 강도는 속도에 따라 줄지 않아요.",
          en: "Choosing Strong when slow in stroke smoothing uses strength 8 while drawing slowly and strength 2 while drawing quickly, and blends the two in between. A strength set on the integer slider does not ease off with speed.",
        },
      },
      {
        id: "overview-grayscale-preview",
        live: false,
        title: {
          ko: "내비게이터 흑백 명도 미리보기 토글",
          en: "Grayscale value preview toggle in the navigator",
        },
        detail: {
          ko: "채색 중 전체 캔버스 명도 대비를 바로 확인하도록 작은 미리보기 도커만 흑백으로 전환하는 설계 제안이에요.",
          en: "Design proposal to toggle the miniature overview panel to grayscale so creators can check tonal contrast while coloring.",
        },
      },
      {
        id: "transform-pivot-rotate-shear",
        live: false,
        title: {
          ko: "사용자 피벗 기준 회전·기울이기",
          en: "Pivot-based rotate and shear in transform",
        },
        detail: {
          ko: "변형 도구의 회전과 기울이기가 항상 선택 중앙이 아니라 사용자가 옮긴 피벗 점을 기준으로 돌도록 확장하는 설계 제안이에요.",
          en: "Design proposal so rotate and shear in the transform tool act around a movable pivot point instead of always the selection center.",
        },
      },
    ],
  };
