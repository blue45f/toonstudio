import { MARKET_UPDATE_FEATURED_PRODUCT } from "./studio-market-update-featured-product";

/**
 * 공개 릴리스 노트 스냅샷이에요. 페이지를 열 때 외부 사이트를 다시 받지 않아요.
 * `live: true`는 저장소에 연결된 동작이고, `live: false`(또는 미지정)는 아직 미구현인 설계 제안이에요.
 * 확인일: 2026-12-21.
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
  /** true면 저장소에 연결된 동작이에요. false 또는 미지정이면 설계 제안이에요. */
  readonly live?: boolean;
}

export interface MarketUpdateProduct {
  readonly id: string;
  readonly name: string;
  readonly notes: readonly MarketUpdateNote[];
  readonly responses: readonly MarketDesignResponse[];
}

export const MARKET_UPDATE_REVIEWED_ON = "2026-12-21";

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
            ko: "Windows, macOS, iPad, iPhone, Android에 같은 날 나왔어요. 연간·월간 플랜과 Update Pass 사용자가 받는 패치예요.",
            en: "Shipped the same day for Windows, macOS, iPad, iPhone, and Android. It is a patch for annual, monthly, and Update Pass plans.",
          },
          {
            ko: "3D 두상의 크기를 바꾼 뒤 5.1.7 이전에 저장한 캔버스를 다시 열 수 있어요.",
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
            ko: "2026-12-05에 본 최신 릴리스 노트에는 11월 기능 추가 목록이 없어요. 그 앞의 날짜 있는 수정은 2026-10-05의 5.1.5로, 특정 색 프로필이 있을 때 Windows에서 프로젝트와 새 캔버스가 열리지 않던 문제예요.",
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
            ko: "3D 두상에 직접 칠할 수 있고, 얼굴 부위 가이드를 켤 수 있어요.",
            en: "You can paint on 3D head models and turn on guides for areas of the face.",
          },
          {
            ko: "3D 손 모델을 여러 개 고르면 형태와 포즈를 같이 바꿀 수 있어요. 손 모델을 드로잉 피규어에 놓으면 손이 교체돼요.",
            en: "Selected 3D hand models can change shape and pose together. Dropping a hand model onto a drawing figure replaces the hands.",
          },
          {
            ko: "3D 소재의 표면 색과 텍스처를 고치고, 조합을 저장해 전환할 수 있어요.",
            en: "Surface color and texture of 3D materials can be edited, saved, and switched.",
          },
          {
            ko: "합성 모드 목록 위에 포인터를 올리면 캔버스에서 결과가 바로 보여요.",
            en: "Hovering a blend mode previews that mode on the canvas.",
          },
          {
            ko: "태블릿·휴대폰 단순 모드에 텍스트, 레이어 복사/붙여넣기, 애니메이션 프레임 속도 변경이 들어갔어요. 애니메이션 셀 복제와 트랙 간 레이어 복사도 추가됐어요.",
            en: "Simple Mode on tablet and phone gained text, layer copy and paste, and animation frame rate. Cel duplicate and cross-track layer copy were added.",
          },
          {
            ko: "테두리 효과나 키프레임이 없는 레이어 폴더의 표시, 확대, 이동, 단일 레이어 보내기가 빨라졌어요. Android는 운영체제 클립보드의 이미지를 캔버스에 붙일 수 있어요.",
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
          ko: "프레임 애니메이션을 연 셀에서 키와 중간 참고를 켜고 끌 수 있어요. 같은 그림을 복제하면 복제본은 일반 셀로 시작해요.",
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
          ko: "두상 칸에 등신 숫자나 백분율이 남아 있어도 극단 체형으로 무너지지 않고 안전하게 읽혀요.",
          en: "A head slot that still holds a head-count or a percent opens cleanly without collapsing into an extreme body.",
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
          ko: "두상 텍스처에 직접 칠하고, 눈·코·입 가이드를 켜고 끌 수 있어요. 가이드는 화면에만 보이고 칠한 텍스처는 바꾸지 않아요.",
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
          ko: "레이어 합성 목록에 포인터가 있는 동안 캔버스 합성만 바뀌고, 떠나면 문서에 저장된 모드는 그대로 유지돼요.",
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
          ko: "붙여넣기에 파일이 없어도 운영체제 클립보드의 PNG·JPEG·WebP·GIF를 읽어 캔버스 레이어로 넣어요. 글자를 입력 중인 칸에서는 붙이지 않아요.",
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
          ko: "타임라인을 연 뒤 고른 레이어의 키프레임을 다른 레이어 트랙에 복사해요. 원본 트랙은 그대로 두고, 같은 프레임 번호는 복사본이 우선해요.",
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
          ko: "양손을 같이 고르면 같은 손 프리셋이 양쪽에 적용돼요. 상대 인형의 손도 선택된 쪽만 한 번에 바뀌어요.",
          en: "Choosing both hands applies one hand preset to each side. A partner figure's hands change together only for the sides that are selected.",
        },
      },
      {
        id: "hand-model-drop",
        live: true,
        title: {
          ko: "손 모델을 놓으면 양손이 바뀌어요",
          en: "Drop a hand model to replace both hands",
        },
        detail: {
          ko: "마법 포즈 탭에서 손 모델을 고르거나 놓으면 주인공 인형의 왼손과 오른손이 그 모델로 바뀌어요.",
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
          ko: "도형이나 모델에서 지금 색과 재질을 이름으로 저장해요. 저장한 조합을 고르면 그 색과 재질로 돌아가요. 목록은 이 편집 화면에 남아요.",
          en: "On a shape or a model, name the current color and material. Choosing that saved look restores both. The list stays on this editing screen.",
        },
      },
      {
        id: "folder-fast-cache",
        live: false,
        title: {
          ko: "단순 레이어 폴더 고속 캐시",
          en: "Fast cache for plain layer folders",
        },
        detail: {
          ko: "테두리 효과나 키프레임이 없는 레이어 폴더는 표시·확대·이동·단일 레이어 내보내기 시 합성 결과를 캐시해 재계산을 줄이는 설계 제안이에요.",
          en: "Design proposal to cache composited output for layer folders without border effects or keyframes during visibility toggles, zoom, pan, and single-layer export.",
        },
      },
    ],
  },
  MARKET_UPDATE_FEATURED_PRODUCT,
  {
    id: "ibis-paint",
    name: "ibisPaint",
    notes: [
      {
        id: "ibis-14-1-8",
        version: "14.1.8",
        releasedOn: "2026-12-15",
        sourceUrl: "https://ibispaint.com/historyAndRights.jsp?newsID=321464603",
        sourceLabel: {
          ko: "ibisPaint 14.1.8 이력",
          en: "ibisPaint 14.1.8 history",
        },
        highlights: [
          {
            ko: "Smart Shape가 원·타원·사각형·정다각형으로 보정할 때 그린 시작점과 방향을 따라 도형이 시작돼요.",
            en: "When Smart Shape corrects a stroke into a circle, ellipse, rectangle, or regular polygon, the shape starts where and in the direction you drew.",
          },
          {
            ko: "클라우드 동기화가 켜진 상태에서 미동기화 작품을 영구 삭제할 때 확인 경고를 띄워요.",
            en: "With Cloud Sync on, a confirmation alert warns before permanently deleting artworks not yet synced to cloud storage.",
          },
          {
            ko: "대형 캔버스 저장·재생 복구 오류, 애니메이션 자동 복원 뒤 클립 상태 이상, 3D 레이어 대량 실행 취소와 다중 카메라 재열기 초기화 버그를 고쳤어요.",
            en: "Fixed large-canvas save and playback restoration errors, animation clip state after automatic restore, and 3D Layer undo and multi-camera reset bugs.",
          },
        ],
      },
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
            ko: "브러시마다 안정화와 페이드를 따로 둬요. 실시간 안정화는 Constant와 Fast Strokes 두 가지예요.",
            en: "Stabilizer and fade can be set per brush. Real-time stabilization has Constant and Fast Strokes modes.",
          },
          {
            ko: "3D 소재를 놓는 3D 레이어, 자유 곡선을 직선·베지어로 고치는 Smart Shapes, 고른 레이어만 보이는 Solo Mode가 추가됐어요.",
            en: "A 3D layer places 3D materials. Smart Shapes corrects freehand marks into lines and Bezier curves. Solo Mode shows only the chosen layer.",
          },
          {
            ko: "애니메이션에 소리를 넣을 수 있어요. Smart Credits라는 포인트 과금은 이 브리프의 설계 대상이 아니에요.",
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
            ko: "iPhone·iPad용 14.1.7은 구매 화면의 약관 링크, 자동 갱신 문구, 추적 권한 요청 시점만 바꿨어요. 그리기 기능 추가는 없어요.",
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
          ko: "브러시 설정에 보정 방식을 따로 둬요. 빠른 획에서 보정을 줄이는 값도 그 브러시에 남고, 전역 안정화는 그대로 유지돼요.",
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
          ko: "한 레이어만 캔버스에 보이게 했다가, 끄면 이전 표시 상태로 돌아가요.",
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
          ko: "프레임 애니메이션을 연 셀에 1.5MB 이하의 짧은 소리를 붙일 수 있어요. 소리와 함께 재생하면 셀이 소리 위치에 맞춰 바뀌고, 소리를 끄면 클립은 남아 있어요.",
          en: "A frame-animation cel can carry a short sound file up to 1.5 MB. Playing with sound advances the cels to the sound position. Muting keeps the clip and silences it.",
        },
      },
      {
        id: "unsynced-delete-guard",
        live: false,
        title: {
          ko: "미동기화 로컬 원고 영구 삭제 전 경고",
          en: "Warn before permanently deleting unsynced local works",
        },
        detail: {
          ko: "클라우드 백업이 아직 끝나지 않은 로컬 원고를 영구 삭제하려 할 때 미동기화 상태를 먼저 알려 주는 안전 확인 설계 제안이에요.",
          en: "Design proposal to warn creators when permanently deleting a local work whose cloud backup has not finished syncing.",
        },
      },
    ],
  },
  {
    id: "photoshop",
    name: "Photoshop",
    notes: [
      {
        id: "photoshop-28-1",
        version: "28.1",
        releasedOn: "2026-12",
        sourceUrl: "https://helpx.adobe.com/photoshop/desktop/whats-new/photoshop-on-desktop-release-notes.html",
        sourceLabel: {
          ko: "Photoshop 데스크톱 28.1 릴리스 노트",
          en: "Photoshop desktop 28.1 release notes",
        },
        highlights: [
          {
            ko: "환경설정(Preferences)에서 생성형 AI 기능의 켜고 끄기를 직접 전환할 수 있어요. 보안·안정성 수정도 함께 포함돼요.",
            en: "Preferences now lets users turn generative AI features off or on directly, alongside security and stability fixes.",
          },
        ],
      },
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
            ko: "2026년 11월 데스크톱 28.0이에요. 문서의 마지막 수정일은 2026-11-10이에요.",
            en: "Desktop version 28.0, November 2026. The notes were last updated on 2026-11-10.",
          },
          {
            ko: "Relight로 사진의 빛을 더하고, Quick Compare로 원본과 편집을 나란히 봐요. 생성형 재스타일, 제거, 업스케일, 재구성도 같은 노트에 있어요.",
            en: "Relight adds light to a photo. Quick Compare shows the original and the edit together. The same notes also list generative restyle, remove, upscale, and recompose.",
          },
          {
            ko: "글자 스타일을 다른 글 블록에 복사하고, 동적 텍스트를 켜고 꺼도 글자 속성이 남아요.",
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
          ko: "필터 대화상자에서 원본과 적용 결과를 한 화면에서 갈라 봐요. 클라우드 생성형 편집은 이 브리프의 대상이 아니에요.",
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
          ko: "조판에서 글꼴·크기·색·자간·행간을 복사해 다른 글 블록에 붙여요. 문장과 위치는 따라가지 않아요.",
          en: "Typesetting can copy font, size, color, tracking, and leading onto another text block. The words and position stay put.",
        },
      },
      {
        id: "dynamic-text-style",
        live: true,
        title: {
          ko: "대사의 줄 길이를 고르게 나누기",
          en: "Even line lengths in dialogue",
        },
        detail: {
          ko: "줄 길이 고르게를 켜면 저절로 접히는 줄을 비슷한 길이로 나눠, 마지막 줄에 한 어절만 남지 않아요. 직접 나눈 줄은 그대로예요.",
          en: "Even line lengths splits wrapped lines into similar lengths, so the last line isn't left with a single word. Your own line breaks stay.",
        },
      },
      {
        id: "photo-relight-pass",
        live: false,
        title: {
          ko: "사진·배경 레이어에 비파괴 광원 덧붙이기",
          en: "Add non-destructive light onto a photo or background layer",
        },
        detail: {
          ko: "일반 2D 사진이나 배경 레이어 위에 방향성 광원을 비파괴 보정 레이어로 얹는 기능은 아직 설계 제안이에요. 클라우드 생성형 편집은 다루지 않아요.",
          en: "Adding directional light as a non-destructive adjustment layer over a flat 2D photo or background remains a design proposal. Cloud generative editing stays outside this brief.",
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
            ko: "기능 단위의 최신 공개 설명은 5.4 핸드북이에요. App Store 버전 이력은 5.4를 2025-09-11로 적고 있어요.",
            en: "The latest public feature write-up is the 5.4 handbook. The App Store version history lists 5.4 on 2025-09-11.",
          },
          {
            ko: "브러시 라이브러리, 검색, 180개 새 브러시, 획 간격·둥글기 흔들림, 브러시별 필압 곡선, 알파 한계값이 추가됐어요.",
            en: "Brush libraries, search, 180 new brushes, spacing and roundness jitter, a per-brush pressure graph, and an alpha threshold were added.",
          },
          {
            ko: "2026-12-05에 본 App Store 목록은 빌드 5.4.15를 Nov 9로만 적고 연도는 없어요. 그래서 기능 설명은 5.4에 둬요.",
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
          ko: "내 브러시를 이름으로 찾고, 브러시마다 필압 곡선과 간격 흔들림을 둬요.",
          en: "Search saved brushes by name. Each brush keeps its own pressure curve and spacing jitter.",
        },
      },
      {
        id: "brush-alpha-threshold",
        live: false,
        title: {
          ko: "브러시별 알파 한계값 조절",
          en: "Per-brush alpha threshold control",
        },
        detail: {
          ko: "반투명 가장자리를 원하는 농도에서 깔끔하게 끊어 주는 브러시별 알파 한계값 슬라이더는 아직 설계 제안이에요.",
          en: "A per-brush alpha threshold slider that clips semi-transparent edges at a chosen cutoff remains a design proposal.",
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
    throw new Error("공개 업데이트 브리프에 제품이 없어요.");
  }
  return fallback;
}
