/**
 * «기능·설정 찾기» 문구의 영어 짝.
 *
 * 검색 색인과 안내 문구는 한국어로 만들고, 코드가 그 한국어 배지를 비교하기도 한다. 그래서 화면에 그릴 때만
 * 이 표에서 영어 짝을 찾아 `bt`에 넘긴다. 메뉴가 넘긴 «사용할 수 없는 이유»처럼 이미 화면 언어로 옮긴
 * 문구는 표에 없으므로 그대로 보인다.
 */

import { STUDIO_SELECTION_NEED_COPY, STUDIO_SETTINGS_SECTIONS, studioSettingsSectionPlace } from "./studio-settings-sections";

export type StudioSearchBilingual = (ko: string, en: string) => string;

const WINDOW_COPY: Readonly<Record<string, string>> = {
  "기능·설정 찾기": "Find features and settings",
  "닫기 (Esc)": "Close (Esc)",
  "검색 닫기": "Close search",
  "검색 범위": "Search scope",
  "검색어를 입력하세요.": "Enter a search term.",
  "{total}개 중 {shown}개를 보여 줘요.": "Showing {shown} of {total}.",
  "전체에서 {count}건 보기": "See all results: {count}",
  "외 {count}건": "+{count} more",
  "{total}건 중 {shown}건 표시": "{shown} of {total} shown",
  "↑↓ 이동 · Enter {action} · Esc 닫기": "↑↓ move · Enter {action} · Esc close",
  "Esc 닫기": "Esc close",
  "열기": "open",
  "다른 이름": "Also called",
  // 범위 · 구획
  "전체": "All",
  "현재 패널": "Current panel",
  "명령": "Commands",
  "도움말": "Help",
  "바로 할 수 있는 작업": "Actions",
  "설정으로 이동": "Settings",
  "열 수 있는 화면": "Panels",
  "사용법": "How-to guides",
  // 배지와 Enter가 하는 일
  "실행": "Run",
  "명령 실행": "run command",
  "이동": "Go",
  "인스펙터로 이동": "go to settings",
  "펼치기": "Expand",
  "팔레트 펼치기": "expand palette",
  "튜토리얼": "Tutorial",
  "튜토리얼 열기": "open tutorial",
  "도움말 열기": "open help",
  "선택 필요": "Select first",
  "사용 불가": "Unavailable",
  "열 수 없음": "Can't open",
  // 사용 조건 안내
  "이유": "Why",
  "“{name}”: 현 상태에서 바로 열 수 없음": "“{name}”: can't open right now",
  "{name} 사용 조건 및 대안": "{name}: requirements and alternatives",
  "Alt+Enter 로 첫 대안 바로 이동": "Alt+Enter runs the first alternative",
};

const PLACE_COPY: Readonly<Record<string, string>> = {
  "단축키": "Keyboard shortcut",
  "그리기 옵션": "Drawing options",
  "빠른 액세스 팔레트": "Quick access palette",
  "도움말 › 배우기": "Help › Learn",
  "그리기 팔레트 › 서브 도구": "Drawing palettes › Sub tool",
  "그리기 팔레트 › 도구 속성": "Drawing palettes › Tool properties",
  "그리기 팔레트 › 도구 속성 › 선 보정": "Drawing palettes › Tool properties › Line correction",
  "그리기 팔레트 › 도구 속성 › 현재 브러시 편집": "Drawing palettes › Tool properties › Edit current brush",
  "메뉴 › 모든 도구": "Menu › All tools",
  "메뉴 › 파일": "Menu › File",
  "메뉴 › 편집": "Menu › Edit",
  "메뉴 › 편집 › 선택": "Menu › Edit › Select",
  "메뉴 › 편집 › 변형": "Menu › Edit › Transform",
  "메뉴 › 캔버스/레이어 › 캔버스": "Menu › Canvas & Layer › Canvas",
  "메뉴 › 캔버스/레이어 › 레이어": "Menu › Canvas & Layer › Layer",
  "메뉴 › 캔버스/레이어 › 그리기": "Menu › Canvas & Layer › Draw",
  "메뉴 › 캔버스/레이어 › 필터": "Menu › Canvas & Layer › Filter",
  "메뉴 › 웹툰/식자 › 만화": "Menu › Webtoon & Text › Comic",
  "메뉴 › 웹툰/식자 › 텍스트": "Menu › Webtoon & Text › Text",
  "메뉴 › 웹툰/식자 › 벡터": "Menu › Webtoon & Text › Vector",
  "메뉴 › 3D/모션 › 3D": "Menu › 3D & Motion › 3D",
  "메뉴 › 3D/모션 › 애니메이션": "Menu › 3D & Motion › Animation",
  "메뉴 › 협업/AI › 협업": "Menu › Collab & AI › Collaboration",
  "메뉴 › 협업/AI › AI": "Menu › Collab & AI › AI",
  "메뉴 › 보기/도움말 › 보기": "Menu › View & Help › View",
  "메뉴 › 보기/도움말 › 창": "Menu › View & Help › Window",
  "메뉴 › 보기/도움말 › 도움말": "Menu › View & Help › Help",
  "설정": "Settings",
  "설정 › 레이어": "Settings › Layers",
  "설정 › 레이어 › 레이어 효과 · 톤": "Settings › Layers › Layer effects and tone",
  "설정 › 게시 준비 › 작품 정보": "Settings › Publishing prep › Work details",
  "설정 › 선택 항목": "Settings › Selection",
  "설정 › 선택 항목 › 선택 요소": "Settings › Selection › Selected element",
  "설정 › 선택 항목 › 정렬·순서": "Settings › Selection › Alignment and order",
  "설정 › 선택 항목 › 컷 분할·테두리": "Settings › Selection › Cut split and border",
  "설정 › 선택 항목 › 그리기 도구": "Settings › Selection › Drawing tool",
  "설정 › 선택 항목 › 그리기 도구 › 브러시 엔진": "Settings › Selection › Drawing tool › Brush engine",
  "설정 › 선택 항목 › 글자 › 글꼴": "Settings › Selection › Text › Font",
  "설정 › 선택 항목 › 글자 › 문단": "Settings › Selection › Text › Paragraph",
  "설정 › 선택 항목 › 글자 › 채우기": "Settings › Selection › Text › Fill",
  "설정 › 선택 항목 › 이미지 › 빠른 수정": "Settings › Selection › Image › Quick fixes",
  "설정 › 선택 항목 › 이미지 › 채우기·선화": "Settings › Selection › Image › Fill · line art",
  "설정 › 선택 항목 › 이미지 › 크기·회전": "Settings › Selection › Image › Size · rotate",
  "설정 › 선택 항목 › 이미지 › 선택·보정": "Settings › Selection › Image › Select · adjust",
  "설정 › 선택 항목 › 이미지 › 가리기": "Settings › Selection › Image › Mask",
  "설정 › 페이지": "Settings › Pages",
  "설정 › 페이지 › 크기·여백": "Settings › Pages › Size and margins",
  "설정 › 페이지 › 페이지 자르기·늘리기": "Settings › Pages › Crop or extend the page",
  "설정 › 페이지 › 세로 스크롤 여백 벌리기·좁히기": "Settings › Pages › Open or close vertical space",
  "설정 › 페이지 › 가이드선": "Settings › Pages › Guide lines",
  "설정 › 페이지 › 배경·종이 질감": "Settings › Pages › Background and paper texture",
  "설정 › 페이지 › 만화/웹툰 연출 스타일": "Settings › Pages › Comic/Webtoon style",
  "설정 › 페이지 › 색상 보정": "Settings › Pages › Color grading",
  "설정 › 페이지 › 긴 원고 미니맵": "Settings › Pages › Long-page minimap",
};

/** `studio-command-search-unavailability.ts`가 만드는 이유 · 필요 모드 · 대안. */
const GUIDANCE_COPY: Readonly<Record<string, string>> = {
  "글자 요소를 먼저 선택하세요": "Select a text element first",
  "글자나 말풍선을 먼저 선택하세요": "Select text or a speech balloon first",
  "이미지나 드로잉 레이어를 먼저 선택하세요": "Select an image or drawing layer first",
  "캔버스에서 요소를 먼저 선택하세요": "Select something on the canvas first",
  "펜·브러시 그리기 도구로 먼저 전환하세요": "Switch to a pen or brush first",
  "이 항목은 아직 검색에서 열 수 없어요": "This item can't be opened from search yet",
  "현재 상태에서는 이 명령을 사용할 수 없어요": "This command isn't available right now",
  "현재 상태에서는 이 명령을 사용할 수 없어요.": "This command isn't available right now.",
  "현재 글자가 아닌 다른 요소가 선택되어 글자 채우기 설정을 열 수 없어요.": "The text fill settings can't open because the selected element isn't text.",
  "캔버스에 선택된 글자 요소가 없어 글자 채우기 설정을 열 수 없어요.": "The text fill settings can't open because no text is selected on the canvas.",
  "현재 선택된 요소가 글자·말풍선이 아니라 조판·자간 설정을 열 수 없어요.": "The font and spacing settings can't open because the selected element isn't text or a speech balloon.",
  "캔버스에 선택된 글자·말풍선이 없어 조판·자간 설정을 열 수 없어요.": "The font and spacing settings can't open because no text or speech balloon is selected on the canvas.",
  "현재 선택·비드로잉 모드여서 브러시·필압 세부 설정이 열리지 않아요.": "The brush and pressure settings open only while a drawing tool is active.",
  "현재 이미지·드로잉 레이어가 활성 상태가 아니라 보정·채우기 도구를 열 수 없어요.": "The adjustment and fill tools can't open because no image or drawing layer is active.",
  "현재 캔버스에 선택된 요소가 없어 배치·혼합 속성을 바로 열 수 없어요.": "The placement and blend settings can't open because nothing is selected on the canvas.",
  "현재 화면에는 우측 인스펙터 설정 패널이 연결되어 있지 않아요.": "This screen has no settings panel.",
  "현재 화면에서는 그리기 도구 독 팔레트가 열려 있지 않아요.": "The drawing palettes aren't open on this screen.",
  "현재 창에서는 인라인 튜토리얼 허브가 연결되어 있지 않아요.": "Tutorials can't open in this window.",
  "현재 화면에는 이 명령의 직접 동작이나 도움말 연결이 준비되지 않았어요.": "This command can't run on this screen, and it has no help page here.",
  "원고 편집기를 아직 불러오는 중이라 바로 쓸 수 없어요. 잠시 뒤 다시 검색하세요.": "The manuscript editor is still loading. Search again in a moment.",
  "현재 스토리·기획 문서에서는 캔버스 편집 기능을 바로 적용할 수 없어요.": "Canvas tools can't be used in a story or planning document.",
  "현재 프로젝트 관리 화면에는 원고 캔버스가 열려 있지 않아 바로 사용할 수 없어요.": "This project page has no open manuscript canvas.",
  "현재 화면에는 열린 원고 캔버스가 없어 이 스튜디오 편집 기능을 바로 사용할 수 없어요.": "This page has no open manuscript canvas, so this editing tool can't be used here.",
  // 필요 모드
  "필요 모드: 3D 캐릭터 작업실": "Needs: 3D Character Studio",
  "필요 모드: 이미지·드로잉 레이어 선택": "Needs: a selected image or drawing layer",
  "필요 모드: 대상 요소·선택 영역 지정": "Needs: a selected element or area",
  "필요 모드: 복사된 요소가 있는 원고 편집 상태": "Needs: something copied",
  "필요 모드: 되돌릴 편집 이력이 있는 상태": "Needs: an edit to undo or redo",
  "필요 모드: 글자·말풍선 요소 선택 또는 문자 도구(T)": "Needs: selected text or balloon, or the lettering tool (T)",
  "필요 모드: 글자 요소 선택 또는 문자 도구(T)": "Needs: selected text, or the lettering tool (T)",
  "필요 모드: 글자·말풍선 선택 또는 문자 도구(T)": "Needs: selected text or balloon, or the lettering tool (T)",
  "필요 모드: 편집 가능한 레이어 선택": "Needs: a selected layer you can edit",
  "필요 모드: 3D 배치 가능 레이어·장면": "Needs: a layer or scene that can hold 3D objects",
  "필요 모드: 대상 레이어·선택 조건 충족": "Needs: the right layer or selection",
  "필요 모드: 펜·브러시 그리기 도구 모드 (P / B)": "Needs: a pen or brush (P / B)",
  "필요 모드: 캔버스 요소·레이어 선택 (선택 도구 V)": "Needs: a selected element or layer (Select tool V)",
  "필요 모드: 원고 편집기(캔버스) 인스펙터 활성 화면": "Needs: the manuscript editor with its settings panel",
  "필요 모드: 원고 편집기(2D 캔버스) 그리기 독": "Needs: the manuscript editor's drawing palettes",
  "필요 모드: 스튜디오 도움말·튜토리얼 화면": "Needs: the studio help or tutorial page",
  "필요 모드: 원고 편집기(2D 캔버스) · 글자·말풍선 편집 모드": "Needs: the manuscript editor, editing text or a balloon",
  "필요 모드: 원고 편집기(2D 캔버스) · 펜·브러시 그리기 모드": "Needs: the manuscript editor, with a pen or brush",
  "필요 모드: 스튜디오 3D 캐릭터·배경 작업 모드": "Needs: the 3D character or background workspace",
  "필요 모드: 원고 편집기(2D 캔버스) 편집 모드": "Needs: the manuscript editor",
  // 대안
  "문자·말풍선 도구 켜기": "Use the lettering tool",
  "펜·브러시 도구 켜기": "Use a pen or brush",
  "선택 도구(V) 켜기": "Use the Select tool (V)",
  "레이어 목록에서 선택": "Choose from the layer list",
  "레이어 목록에서 대상 선택": "Choose a target from the layer list",
  "레이어 목록 열기": "Open the layer list",
  "도구 속성 팔레트 펼치기": "Expand the tool properties palette",
  "작업 패널 열기": "Open the work panel",
  "인스펙터 작업 패널 열기": "Open the settings panel",
  "대사·말풍선 사용법 보기": "Read the dialogue and balloon guide",
  "브러시 사용법 보기": "Read the brush guide",
  "보정·마스크 사용법 보기": "Read the adjustment and mask guide",
  "레이어·선택 사용법 보기": "Read the layer and selection guide",
  "관련 사용법 보기": "Read the related guide",
  "도움말·사용 조건 보기": "Read help and requirements",
  "원고 편집기 열기": "Open the manuscript editor",
  "배움터 열기": "Open Learn",
  "스튜디오 매뉴얼 열기": "Open the studio manual",
  "스튜디오 매뉴얼 보기": "Read the studio manual",
  "3D 캐릭터 작업실 열기": "Open 3D Character Studio",
  "이 원고로 돌아가기": "Back to this manuscript",
  "이 작품 원고 편집기 열기": "Open this work's manuscript editor",
  "스튜디오 원고 편집기 열기": "Open the studio manuscript editor",
};

/** 펼치는 구역의 위치. 영어 자리 이름은 구역의 영어 이름으로 만든다. */
const SECTION_PLACE_COPY = STUDIO_SETTINGS_SECTIONS.map(({ section, labelEn }): [string, string] => [
  studioSettingsSectionPlace(section),
  `${section.startsWith("tool.") ? "Drawing palettes › Tool properties" : "Settings › Selection"} › ${labelEn}`,
]);

/** 글로 적힌 조작. 글자 키만 있는 단축키는 두 언어가 같아 표에 없다. */
const KEYS_COPY: Readonly<Record<string, string>> = {
  "방향키": "Arrow keys", "⇧방향키": "⇧ Arrow keys", "⌘+휠": "⌘+Wheel", "Space+드래그": "Space+Drag", "⇧+드래그": "⇧+Drag",
};

/** 명령 설명. 검색과 도움말이 카탈로그의 한국어 설명을 화면에 그릴 때 쓴다. */
const DESCRIPTION_COPY: Readonly<Record<string, string>> = {
  "지금 원고를 서버에 초안으로 저장해요.": "Saves your work to the server as a draft.",
  "선택 영역 안의 내용을 지워요.": "Deletes what is inside the selection.",
  "선택한 요소를 삭제해요.": "Deletes the selected elements.",
  "포인터 근처에 6칸짜리 퀵 HUD를 열어요.": "Opens a small six-slot panel near the pointer.",
  "메뉴바 아래에 늘 떠 있는 명령 바를 보이거나 숨겨요. 칸 구성은 명령 바 설정에서 바꿔요.": "Shows or hides the command bar under the menu. Change its slots in the command bar settings.",
  "지금 도구와 선택한 항목의 속성 팔레트를 열어요.": "Opens the settings for the current tool and selection.",
  "기본 화면 구성으로 돌아가요.": "Goes back to the default layout.",
  "레일에 없는 도구까지 한 창에서 골라요.": "Pick any tool in one window, even ones not on the toolbar.",
  "요소를 선택하고 옮겨요.": "Selects and moves elements.",
  "기본 대사 말풍선을 지금 페이지에 추가해요.": "Adds a basic speech balloon to this page.",
  "명령, 속성, 패널, 튜토리얼을 한 번에 찾아요.": "Finds commands, settings, panels, and tutorials in one place.",
  "쓰던 프로그램의 기능 이름이 ToonStudio에서는 무엇인지 찾아봐요.": "Finds what a feature from another app is called in ToonStudio.",
  "지금 쓰고 있는 도구의 단축키, 다른 이름, 관련 기능을 봐요.": "Shows the shortcut, other names, and related features of the current tool.",
  "WebGPU, 저장소, 안전 모드 상태를 실제로 측정해 확인해요.": "Measures WebGPU, storage, and safe mode on this device.",
  "임시저장, 체크포인트, 저장 상태와 지금 할 수 있는 조치를 봐요.": "Shows autosaves, checkpoints, save status, and what you can do now.",
  "빌드할 때 만든 오픈소스 고지와 엔진 라이선스 점검 결과를 봐요.": "Shows open-source notices and the engine license check.",
  "진단 측정값과 이번 세션의 오류를 개인정보 없이 묶어 복사하거나 저장해요.": "Packs diagnostics and this session's errors, without personal information, to copy or save.",
  "템플릿이나 웹툰 마법사로 새 작업을 시작해요.": "Starts new work from a template or the webtoon wizard.",
  "이름 붙인 복구 지점을 만들고, 이전 시점과 비교하거나 되돌려요.": "Makes named restore points to compare with or go back to.",
  "출처, 라이선스, 경고를 한 표로 모아 내보내요.": "Exports sources, licenses, and warnings in one table.",
  "액션 세트를 고치고 적용하거나, 매크로를 기록해요.": "Edits and runs action sets, or records a macro.",
  "이메레스 밑그림을 반투명한 잠금 레이어로 깔아요.": "Places a base sketch as a see-through locked layer.",
  "지금 문서 위에 네이버, 카카오, WEBTOON의 표준 폭과 안전 영역을 표시해요.": "Shows the standard widths and safe areas of Naver, Kakao, and WEBTOON on your document.",
  "지금 원고를 1080 × 8000px 비율로 다시 배치해요.": "Refits your pages to 1080 × 8000 px.",
  "지금 원고를 690 × 8000px 비율로 다시 배치해요.": "Refits your pages to 690 × 8000 px.",
  "지금 원고를 720 × 8000px 비율로 다시 배치해요.": "Refits your pages to 720 × 8000 px.",
  "지금 원고를 800 × 8000px 비율로 다시 배치해요.": "Refits your pages to 800 × 8000 px.",
  "한 표에서 대사를 나누고 합치고 루비를 달아요.": "Splits and joins dialogue and adds ruby in one table.",
  "번역 대사의 말풍선 넘침과 영문 레터링 문체를 검사해 MQM 품질 점수를 내요.": "Checks translated dialogue for overflow and lettering style, and gives a quality score.",
  "회차 전체를 격자로 보고 샷과 카메라 태그를 붙여요.": "Shows the whole episode in a grid for shot and camera tags.",
  "설정과 약속·회수 기록을 한곳에서 관리해요.": "Keeps story settings, setups, and payoffs in one place.",
  "컷 길이와 카메라 이동을 미리 재생해 봐요.": "Plays cut lengths and camera moves as a preview.",
  "플랫폼 규격 검사, 자동 슬라이서, 스크롤 페이싱, 텐션 맵, 효과음 사전, 컬러 조화, 포커스 타이머를 쓸 수 있어요.": "Platform checks, auto slicer, scroll pacing, tension map, sound effect dictionary, color harmony, and focus timer.",
  "툰 필터 화풍 변환, 음영 어시스트, 고화질 프롬프트 증강, 콘티 디렉터, 감정 말풍선을 쓸 수 있어요.": "Art style filters, shading help, better prompts, storyboard director, and emotion balloons.",
  "여러 레이어의 키프레임을 한 타임라인에서 다뤄요.": "Edits keyframes of several layers in one timeline.",
  "선택한 이미지의 프레임을 편집하고 GIF, APNG, WebM으로 내보내요.": "Edits the frames of the selected image and exports GIF, APNG, or WebM.",
  "멤버, 초대, 권한과 라이브 세션을 관리하는 창을 열어요.": "Opens members, invitations, permissions, and live sessions.",
  "누를 때마다 끔, 약함, 표준, 강함 순서로 바뀌어요.": "Each press switches between off, light, standard, and strong.",
  "그린 뒤 잠깐 멈추면 직선, 사각형, 타원으로 정리해요.": "Pause after drawing to tidy the stroke into a line, rectangle, or ellipse.",
  "브러시를 바꿔도 지금 두께를 유지해요.": "Keeps the current width when you change brushes.",
  "종이에 쓰는 소리를 차분함, 생생함, 무음 순서로 바꿔요.": "Switches the paper sound between calm, lively, and silent.",
  "그릴 때 펜촉 반응 효과를 바꿔요.": "Changes the pen nib effect while you draw.",
  "획에 종이·물감 같은 입체 질감을 더해요.": "Adds a raised paper or paint texture to strokes.",
  "누를 때마다 끔, 좌우, 상하, 방사, 만화경, 실크 순서로 바뀌어요.": "Each press switches between off, left-right, top-bottom, radial, kaleidoscope, and silk.",
  "캔버스 위에 자주 쓰는 동작 바퀴를 열어요. 그리는 중에는 Q로도 열려요.": "Opens a wheel of common actions on the canvas. While drawing, Q opens it too.",
  "화면 아래에 두께·불투명도 조절 바를 열거나 닫아요.": "Opens or closes the width and opacity bar at the bottom.",
  "선과 채우기에 쓸 주 색을 골라요.": "Picks the main color for lines and fills.",
  "왼손잡이라면 도구 레일을 오른쪽으로 옮겨요.": "Moves the toolbar to the right for left-handed drawing.",
};

const COPY_EN: ReadonlyMap<string, string> = new Map([
  ...[WINDOW_COPY, PLACE_COPY, GUIDANCE_COPY, DESCRIPTION_COPY, KEYS_COPY].flatMap((copy) => Object.entries(copy)),
  ...SECTION_PLACE_COPY,
  ...STUDIO_SELECTION_NEED_COPY,
]);

/** 표에 있는 문구의 영어 짝. 없으면(이미 옮긴 문구) 받은 문구를 그대로 돌려준다. */
export function studioSearchEnglish(text: string): string {
  return COPY_EN.get(text) ?? text;
}

/** 화면 언어로 보여 줄 문구. */
export function studioSearchCopy(bt: StudioSearchBilingual, text: string): string {
  const english = COPY_EN.get(text);
  return english === undefined ? text : bt(text, english);
}

/** 화면 언어로 보여 줄 명령 설명. 카탈로그에 영어 설명이 있으면 그것을 쓴다. */
export function studioCommandDescription(
  bt: StudioSearchBilingual,
  { description, descriptionEn }: { readonly description: string | null; readonly descriptionEn: string | null },
): string | null {
  if (description === null) return null;
  return descriptionEn === null ? studioSearchCopy(bt, description) : bt(description, descriptionEn);
}

/** 화면 언어로 보여 줄 결과 이름. */
export function studioSearchEntryName(
  bt: StudioSearchBilingual,
  { label, labelEn }: { readonly label: string; readonly labelEn?: string },
): string {
  return bt(label, labelEn ?? label);
}

/** 설정 패널로 이동하는 결과의 영어 이름. 패널 탭과 같은 낱말을 쓴다. */
export const STUDIO_SEARCH_INSPECTOR_NAMES_EN: Readonly<Record<string, string>> = Object.freeze({
  layers: "Layers",
  canvas: "Canvas settings",
  grade: "Page color grading",
  navigator: "Long-page minimap",
  publish: "Work details",
  "canvas-resize": "Canvas size",
  "page-crop": "Crop or extend the page",
  "vertical-space": "Open or close vertical space",
  "canvas-guides": "Guides and snapping",
  "canvas-surface": "Background and paper texture",
  "canvas-style": "Comic/Webtoon style",
  "image-quick": "Quick image fixes",
  "image-fill": "Fill · line art",
  "image-transform": "Size · rotate",
  "image-retouch": "Select · adjust",
  "image-mask": "Mask",
  "selection-properties": "Selected element properties",
  "selection-order-align": "Order and canvas alignment",
  "text-fill": "Text fill style",
  typography: "Font",
  "text-align": "Paragraph alignment and spacing",
  "drawing-properties": "Drawing tool settings",
  "brush-engines": "Brush engine",
});

/**
 * 튜토리얼의 영어 이름. 화면의 튜토리얼 제목은 나중에 받는 언어 파일과 예비 문구에 있어, 그 파일이 오기 전에도
 * 영어로 찾을 수 있게 같은 제목을 여기 둔다. 두 곳의 제목과 같은지는 시험이 지킨다.
 */
export const STUDIO_SEARCH_TUTORIAL_NAMES_EN: Readonly<Record<string, string>> = Object.freeze({
  pen: "Sketch with Pen",
  "smart-shape": "Smart Shapes",
  brush: "Brush Kit",
  "wet-mix": "Wet-Mix Brush",
  "dual-brush": "Dual Brush",
  "sketch-shape": "Sketch Shape",
  "special-rulers": "Three Special Rulers",
  "dodge-burn": "Dodge/Burn/Sponge",
  "quick-mask": "Quick Mask",
  "color-range": "Color Range Selection",
  bubble: "Speech Bubbles",
  dialogue: "Batch Dialogue Input",
  template: "Cut Templates",
  layers: "Layers & Selection",
  "path-boolean": "Path Boolean",
  character: "3D Character",
  bg3d: "Scene assistant",
  mannequin: "Basic drawing mannequin",
  "room-builder": "Room Builder",
  "ai-assist": "AI Assist",
  export: "Export",
  "gif-export": "GIF/APNG Export",
  eraser: "Erase with a visible cursor",
  fill: "Fill a closed area",
  smudge: "Push and blend color (Smudge)",
  liquify: "Push and reshape (Liquify)",
  filters: "Apply filters to strokes and images",
  "comment-collaboration": "Review together with pinned comments",
  "canvas-view": "Pan, zoom, and lock the canvas scale",
  "select-move-group": "Select, move, multi-select, and group",
  "asset-drop": "Drop an asset exactly where you want it",
  "character-shaper": "3D Character Studio",
  "save-recovery": "Save, recover, and make a safe backup",
});
