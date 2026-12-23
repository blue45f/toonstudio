/** 작품 비교·기획 노트 화면의 한국어 원문 → 영어. 화면은 `tx(원문)`으로 찾는다. */
export const CATALOG_RESEARCH_COPY_EN: Readonly<Record<string, string>> = {
  // 값과 이름
  "기록 없음": "No record",
  "미상": "Unknown",
  "상태 미상": "Status unknown",
  "연도 미상": "Year unknown",
  "태그 미상": "No tags recorded",
  "{v0}년 기록": "Recorded {v0}",
  "{v0}편": "{v0}",
  "{v0}개": "{v0}",
  "{v0}편 · {v1}%": "{v0} · {v1}%",
  "{v0} · {v1}": "{v0} · {v1}",
  "{v0} / {v1}": "{v0} / {v1}",
  "{v0} (한국 시간)": "{v0} (Korea time)",
  "{v0} (수록 없음)": "{v0} (not in the index)",
  "웹툰": "Webtoon",
  "웹소설": "Web novel",
  "연재": "Ongoing",
  "완결": "Completed",
  "휴재": "On hiatus",
  "작가": "Creator",
  "형식·상태": "Format · status",
  "장르": "Genre",
  "플랫폼": "Platform",
  "수록": "Titles",
  "비교": "Compare",
  "저장": "Saved in",
  "로컬 노트": "this browser",

  // 찾기
  "작품 검색": "Search titles",
  "작품명·작가·장르·태그 검색": "Search by title, creator, genre, or tag",
  "예: 회귀 학원, 작가명, 작품명": "Title, creator, or tag",
  "작품 검색 조건": "Title filters",
  "모든 장르": "All genres",
  "모든 플랫폼": "All platforms",
  "작품 형식": "Format",
  "전체 형식": "All formats",
  "연재 상태": "Status",
  "전체 상태": "Any status",
  "정렬": "Sort",
  "작품명 순": "Title",
  "기록 연도 내림차순": "Recorded year, newest first",
  "19세 작품 메타데이터 포함": "Include titles rated 19+",
  "태그: {v0} 해제": "Clear tag: {v0}",
  "검색 조건 초기화": "Reset filters",
  "비교할 작품 찾기": "Find titles to compare",
  "{v0}편 · {v1}/{v2}페이지 · 최대 4편 비교": "{v0} titles · page {v1} of {v2} · compare up to 4",
  "조건에 맞는 작품이 없어요": "No titles match",
  "검색어를 줄이거나 장르·태그 조건을 해제해 보세요.": "Try a shorter search, or clear the genre or tag.",
  "검색어·조건 초기화": "Clear search and filters",
  "{v0} 비교 선택": "Select {v0} to compare",
  "비교에서 빼기": "Remove",
  "비교에 담기": "Compare",
  "작품 결과 페이지": "Result pages",
  "이전 결과": "Previous",
  "다음 결과": "Next",

  // 분포
  "집계 기준 보기": "How this is counted",
  "현재 조건 {v0}편이 분모예요. 중복 분류로 합계가 100%를 넘을 수 있어요. 상위 8개 표시.":
    "Shares are out of the {v0} matching titles. A title can have several genres, so totals can pass 100%. Top 8 shown.",
  "이 조건에서 집계할 분류가 없어요.": "Nothing to count for these filters.",
  "검색 결과 요약": "Result summary",
  "현재 조건의 작품": "Matching titles",
  "기록된 장르": "Genres recorded",
  "기록된 플랫폼": "Platforms recorded",
  "장르 정보 미상": "Genre unknown",
  "장르별 수록 분포": "Titles by genre",
  "플랫폼별 수록 분포": "Titles by platform",
  "함께 조사할 소재 태그": "Tags to look into",
  "소재 태그 안내 보기": "About these tags",
  "현재 검색 결과에 기록된 태그예요. 실제 줄거리 분석이나 인기 순위가 아니에요. 상위 16개를 표시해요.":
    "Tags recorded on the current results. This is not a story analysis or a popularity ranking. Top 16 shown.",
  "기록된 태그가 없어요.": "No tags recorded.",

  // 비교 보드
  "내 비교 보드": "My comparison board",
  "내 비교 보드 {v0}/4": "My comparison board {v0}/4",
  "비교 보드 안내": "About the board",
  "공통 장르와 서로 다른 태그를 비교하고, 작품 상세에서 원문을 확인하세요. 선택 작품은 검색 조건이 바뀌어도 유지돼요.":
    "Compare shared genres and differing tags, then check the original on each title page. Your picks stay when filters change.",
  "{v0} 비교에서 제거": "Remove {v0} from the comparison",
  "선택 해제": "Remove",
  "작품 탐색에서 비교에 담기를 누르세요. 작품을 선택하지 않고도 기획 노트를 작성할 수 있어요.":
    "Press Compare on a title to add it. You can also write planning notes without picking any titles.",
  "선택 중 {v0}편은 현재 색인에 없거나 연령 필터로 숨겨져 있어요. 선택 비우기로 정리하거나 검색 화면에서 연령 필터를 확인하세요.":
    "{v0} of your picks are not in the current index or are hidden by the age filter. Clear your picks, or check the age filter on the search page.",
  "검색·비교 링크 복사": "Copy search and comparison link",
  "비교 목록 CSV 내보내기": "Export comparison as CSV",
  "선택 비우기": "Clear picks",
  "비교로 기획 시작": "Start planning",
  "비교에 담긴 작품이 없어요. 작품 탐색에서 비교에 담기를 누르면 하단 고정 바에서 바로 기획으로 이어져요. 작품을 선택하지 않고도 기획 노트를 작성할 수 있어요.":
    "Nothing to compare yet. Press Compare on a title and the bar at the bottom takes you straight to planning. You can also write notes without picking any titles.",

  // 결과 알림
  "색인을 읽지 못했어요.": "Could not read the index.",
  "검색 조건과 비교 작품 링크를 복사했어요. 기획 노트는 포함되지 않아요.":
    "Copied a link with your filters and picks. Planning notes are not included.",
  "링크를 복사하지 못했어요. 주소 표시줄에서 검색 주소를 복사하세요.":
    "Could not copy the link. Copy the address from the address bar.",
  "선택한 작품의 메타데이터를 CSV로 내보냈어요.": "Exported details of your picks as CSV.",
  "파일을 내보내지 못했어요. 일반 브라우저에서 다시 시도하세요.":
    "Could not export the file. Try again in a regular browser.",
  "현재 조건의 장르·플랫폼·태그 분포를 CSV로 내보냈어요.":
    "Exported genre, platform, and tag counts for these filters as CSV.",

  // 색인과 출처
  "작품 리서치 색인을 불러오고 있어요": "Loading the title index",
  "수록 표본 색인을 읽는 중이에요.": "Reading the title index.",
  "색인 다시 불러오기": "Load the index again",
  "배포 색인 다시 확인": "Check the published index again",
  "리서치 데이터 출처": "Where this data comes from",
  "원본 전체 수집 기록": "Full collection recorded",
  "일부 KMAS 정보 보강: {v0}.": "Some KMAS details added: {v0}.",
  "이 화면은 카탈로그 수록 표본이에요. 오늘의 인기, 시장점유율, 매출 또는 흥행 예측이 아니에요. 플랫폼의 현재 정보는 작품 상세에서 원문을 확인하세요.":
    "This page shows the titles in our catalog. It does not show today's popularity, market share, sales, or predictions. For current platform details, check the original on the title page.",
  "색인 {v0} · 수록 {v1}편 · 중복·형식 오류로 제외 {v2}건 · {v3}":
    "Index {v0} · {v1} titles · {v2} left out as duplicates or malformed · {v3}",
  "연결 실패로 이전에 저장한 색인을 표시해요.": "Could not connect, so this is the last saved index.",
  "배포된 정적 색인을 읽었어요.": "Read from the published index.",
  "이 기기에 저장된 색인은 연결 실패 시 다시 활용해요. 사이트 자체를 처음 여는 오프라인 접속까지 보장하지는 않아요.":
    "The index saved on this device is reused when the connection fails. Opening the site for the first time still needs a connection.",
  "이 환경에서는 색인 오프라인 보관을 확인하지 못했어요.":
    "Could not confirm that the index is kept offline here.",

  // 안내
  "수집된 작품 메타데이터에서 장르와 소재를 조사하고, 비교한 관찰을 나만의 첫 화 기획으로 연결하세요. 작품 본문이나 이미지를 복제하지 않아요.":
    "Look into genres and themes in the collected title details, then turn what you notice into a plan for your own first episode. No story text or images are copied.",
  "장르 스펙트럼 카드와 기획 노트가 놓인 작품 리서치 작업대 일러스트":
    "Illustration of a research desk with genre cards and a planning notebook",
  "수록 작품 표본 · 실시간 순위 아님": "Titles in our catalog · not a live ranking",
  "비교에서 첫 화 기획까지": "From comparison to first episode",
  "장르·소재 분포를 한눈에": "Genres and themes at a glance",
  "최대 4편의 메타데이터를 비교하고 나만의 기획 노트로 이어가요.":
    "Compare up to 4 titles and carry on in your own planning notes.",
  "리서치 안내 · 데이터 출처": "Guide · data sources",
  "리서치 표면 안내": "About this page",
  "여기는 작품 리서치 랩": "This is the title research lab",
  " — 수록 작품 메타데이터로 장르·소재 분포를 보고 최대 4편까지 비교하는 곳이에요. 장면에 쓸 자료 자체를 출처와 함께 찾고 저장하는 일은 리서치 데스크에서 해요.":
    " — see how genres and themes are spread across the catalog and compare up to 4 titles. To find and save reference material for a scene with its source, use the research desk.",
  "자료를 찾는 리서치 데스크로 가기": "Go to the research desk",
  "집계 방법·데이터 이용 원칙": "Counting method · data use",
  "단위는 중복 ID를 제거한 수록 작품 1편이에요. 장르·태그·플랫폼은 한 작품 안에서 중복을 제거하고, 현재 검색 결과 전체를 분모로 집계해요. 미상 값은 새로 추정하지 않아요.":
    "One unit is one title, after removing duplicate IDs. Genres, tags, and platforms are counted once per title, out of all current results. Unknown values are not guessed.",
  "기록 연도는 원본 메타데이터의 값이며 실제 첫 연재일로 검증한 값이 아니에요. 서로 다른 플랫폼에 실린 작품이나 판본은 별개 ID일 수 있어요. 현재 서비스 중인지, 이용 조건이 바뀌었는지는 원문에서 확인하세요.":
    "The recorded year comes from the source and is not a verified release date. The same title on another platform, or another edition, can have its own ID. Check the original for current availability and terms.",
  "이 기능은 기존 수집 스냅샷의 메타데이터만 가공해요. 외부 사이트에 새 수집 요청을 보내지 않고, 표지·본문·평점·조회수·추정 트렌드 점수를 이 색인에 포함하지 않아요. 출처 링크는 작품 내용의 복제·학습·상업 이용 허락이 아니에요.":
    "This page only works with details already collected. It sends no new requests to other sites, and the index holds no covers, story text, ratings, view counts, or estimated trend scores. A source link is not permission to copy, train on, or sell a work.",
  "데이터 출처": "Data sources",
  "수집 정책": "Collection policy",
  "공개 API 안내": "Public API",

  // 내려받는 기획 노트
  "작품 리서치 노트": "title research notes",
  "원본 수집": "Collected",
  "색인": "Index",
  "이 자료는 수록 카탈로그 표본이에요. 시장점유율·실시간 인기·성공 확률이 아니며, 작품 내용의 재사용 허락을 의미하지 않아요.":
    "These are titles in our catalog. They do not show market share, live popularity, or odds of success, and they are not permission to reuse any work.",
  "비교 작품": "Titles compared",
  "작가 미상": "Creator unknown",
  "조사 질문": "Research question",
  "원문에서 직접 확인한 관찰": "What I saw in the originals",
  "나의 가설 (사실과 구분)": "My idea (not fact)",
  "나만의 5컷 실험": "My five-panel test",
  "다음 제작 동선": "Next steps",
  "스토리 연구실": "Story Lab",
  "스튜디오": "Studio",

  // 읽거나 저장하지 못한 이유
  "160KB 이하의 ToonStudio 노트 JSON만 가져올 수 있어요.": "Choose a ToonStudio notes JSON file of 160 KB or less.",
  "저장된 노트의 크기가 너무 커요.": "The saved notes are too large.",
  "저장된 노트 형식이 손상되어 덮어쓰지 않았어요.": "The saved notes are damaged, so they were not overwritten.",
  "다른 탭에서 노트가 변경됐어요. 내보내기로 현재 초안을 보관한 뒤 저장된 노트를 다시 불러오세요.":
    "The notes changed in another tab. Export this draft to keep it, then reload the saved notes.",
  "리서치 색인 형식이 올바르지 않아요.": "The title index has the wrong format.",
  "리서치 출처 정보가 올바르지 않아요.": "The source details of the index are not valid.",
  "리서치 색인의 작품 항목이 손상됐어요.": "A title in the index is damaged.",
  "리서치 색인을 불러오지 못했어요.": "Could not load the title index.",
  "색인 크기 제한을 초과했어요.": "The index is over the size limit.",
  "색인 응답이 비어 있어요.": "The index came back empty.",
};
