# 툰스튜디오 기능 명세와 운영 검증
2026-12-18 KST · 4차 검증 기록

## 검증 범위
- 경로별 근거: [라우트 검증표 CSV](../audits/product-route-verification.csv).
- 소스 기준: main 2e07e0ffcd9f19d27e4634981db2000bb3acb73c. 운영: www.toonstudio.cloud, 공개 HTML에서 확인한 웹 진입 번들 index-DQCZe-3b.js. 운영을 소스 커밋과 같은 버전으로 가정하지 않았다.
- 라우트 코드 선언 367개에서 후보 514개를 추출했다. 후보는 별칭·동적 예시를 포함하므로 기능 수가 아니다. CSV 미검증은 실패가 아니다.
- 공개/게스트 브라우저와 가상 원고만 사용했다. 거래, 공개 게시, 다른 사용자 연락, 계정 및 권한 변경, 유료 AI 호출, 운영 배포는 하지 않았다. 모바일은 Chromium 터치 모의이며 실기기 합격이 아니다.
- HTTP 200만으로는 합격이 아니다. 라우트 본문 확인은 로딩 표시가 걷힌 뒤 내용이 보인 경우이며, 화면별 작업 성공과 따로 기록했다.

## 운영 결과
- 주요 경로 32종: 데스크톱 32회와 모바일 29회, 합계 61회 본문 확인.
- 확대 검사: 본문 검사에 추가 공개 경로 358개를 투입했다. 앞선 재시험과 예시 제작실 결과도 CSV에 반영했다. 공개 제작 예시의 기획·회차·원고·검수·인계 등 14개 화면 본문도 별도 확인했다. 모든 실행을 합친 데스크톱 고유 경로 본문 확인은 403개다(별칭·예시 포함).
- 추가 모바일 운영 검사에서 공개 경로 18개(창작자·탐색·비교·참고 자료·공개 제작 견본 등)의 본문과 가로 넘침 0을 확인했다. 첫 검증과 합쳐 모바일 본문 확인은 47개다. 실제 기능 조작과는 별도 집계한다.
- 운영 390×844 Chromium에서 터치로 두 획을 그려 Skia 표시를 확인했다. 새로고침 후 두 획이 복구됐으며 화면 캔버스 PNG 바이트가 일치했다. 로그인 원고의 서버 저장이나 모든 브러시 성능을 검증한 결과는 아니다.

| 기능 | 경로 | 판정 | 실제 확인 |
|---|---|---|---|
| CREATE-01 | /create | 통과 | 그리기 진입 → /studio/p/:projectId/d/:documentId |
| DISC-01 | /search | 통과 | 웹툰 유형 선택 상태 반영 |
| DISC-02 | /discover/works | 통과 | 웹툰 프리셋 → 카카오 검색 HTTP 200 · 응답 키 fetchedAt, hasMore, items, message, page, provider |
| EDIT-UNDO-01 | /studio/canvas?startTool=draw | 통과 | Mac Chromium 모바일 크기·합성 획, Meta+Z와 Meta+Shift+Z 후 렌더링이 안정된 캔버스 픽셀 일치. 즉시 캡처 때 차이가 있었고 모바일 터치 버튼은 이 시험에서 합격 처리하지 않음. |
| MARKET-01 | /market/browse | 통과 | 목록 보기 선택 상태 반영 |
| PRD-SAMPLE-01 | /production/projects/sample-project/overview | 통과 | 공개 예시에서 승인 대기 필터 1건 반영 → cut-12-002 링크로 이동 → 검수의 동일 컷 표시. 실제 승인/인계는 수행하지 않음. |
| PROD-01 | /production#review-inbox | 실패 | 비로그인 안내는 펼쳐지지만 390px와 1440px 모두 앵커 노드 없음, 스크롤 위치 0. 안내/인박스가 화면 밖에 남음. 로그인 원고는 확인하지 않음. |
| RESOURCES-STATUS | /api/creator-resources/providers | 실패 | DPLA·GBIF·V&A 등을 조회하는 화면에서 상태 조회가 502; 동일 읽기 전용 API를 세 번 재호출한 결과 200→502→200. 보존된 오류 응답은 게이트웨이의 CORE_API_UPSTREAM_FAILED. 배포 전 상태는 실패 유지. |
| TOUR-CSV-01 | /product-tour | 통과 | 챕터 목록 CSV 다운로드. toonstudio-product-tour-chapters.csv 헤더 1줄과 데이터 10줄 확인. |
| EDIT-GUEST-01 | /studio/canvas?startTool=draw | 통과 | 390×844 터치 획 두 개 표시 및 새로고침 후 PNG 일치 |

### 웹툰과 책의 경계
/search는 웹툰과 웹소설을 구분한다. /discover/works는 ‘만화·작법서 탐색’ 리서치 화면이며 카카오 도서 API를 사용한다. 웹툰 프리셋이 도서 검색을 실제 요청해 HTTP 200으로 응답하는 것을 확인했다. /discover 추천 피드에 의도와 무관한 일반 도서가 섞이는지 확인하는 것은 별도 항목이다.

### 운영에서 재현한 결함
- 검수 바로가기: 운영 /production#review-inbox를 비로그인 Chromium 390px·1440px에서 열면 ‘내가 처리할 검수’ 안내는 펼쳐지지만 id=review-inbox는 없고 scrollY는 두 기기 폭 모두 0이다. 현재 소스의 ProductionLandingPage.tsx는 프로젝트 목록 분기에만 앵커를 렌더하고, 프로젝트 0개 분기에서는 패널을 여는 동작만 실행한다. 전용 계정의 프로젝트 목록 표시, 오류 상태, 키보드 초점은 별개로 확인해야 한다.
- 리디렉션 중에 측정이 중단된 별칭은 재시험했다. 전체 18건은 후속 정상 진입으로 판명됐으며 제품 오류로 집계하지 않는다.

### 격리 환경 수정과 검증
- 수정 커밋(로컬): `7bcf7616e3`. 운영에는 아직 미반영이라 위 운영 판정은 그대로 둔다.
- 검수 바로가기: 비로그인·로그인 빈 목록의 예시로 이동하고, 목록이 있는 계정은 ‘내가 맡은 일’, 조회 오류는 재시도 안내에 초점을 둔다. 로딩 중에는 기다리고, 안내를 직접 닫으면 다시 열리지 않는다. 관련 Vitest 38개와 Chromium 및 WebKit 390·1440px 새 진입·초점·닫기 검증 통과.
- 제공처 상태: 502·503·504에만 딱 한 번 재시도하며, 두 요청은 8초를 공유한다. 화면 이탈, 잘못된 응답, 그 외 상태는 반복하지 않는다. 관련 Vitest 20개 통과. 로컬 GBIF 화면에 첫 502와 두 번째 정상 응답을 주입했을 때 정확히 두 요청과 설정 항목 렌더를 확인했다. 이는 일시 장애 복구 검증이며 운영 오리진 안정성을 보장하지 않는다.
- 제작 브라우저 회귀: 샘플 인계 필터·현재 제출본 이동·작업 편집·테마/접근성·제출 이미지 비교·응답 유실 재시도 등 최종 커밋 Chromium에서 새 검수 링크를 포함해 15개 모두 통과했다.
- 실제 HTTP + 격리 PostgreSQL: 테스트 계정 3개로 신규 가입·쿠키 로그인, 역할 제한, 서로 다른 카드 동시 저장, 현재 제출본 승인·인계, 재제출 시 옛 승인 재사용 차단 등 27개 통과. 운영 테스트 계정의 브라우저 왕복은 아직 확인하지 않았다.
- 가상 스튜디오: 로비·공유 커서·화이트보드·화면 공유 요청·로컬/서버 소셜 동기화 관련 Vitest 116개 통과. 실제 브라우저 검증은 별도이며 단위 테스트를 운영 합격으로 집계하지 않는다.
- 오프라인 저장 상태: 640px 미만 화면에서 '연결 복구 후 재시도'가 CSS로 숨겨져 버튼의 접근성 설명에서 누락되는 것을 재현했다. 시각적으로는 계속 숨기되 보조기술에는 전달하도록 수정했다(로컬 `e5cf02a95c`). 수정 후 저장 상태 단위 테스트 31개, Chromium 오프라인 원고 회귀 10개(320~1440px) 모두 통과. 데스크톱 표시, 모바일 접근성 설명, 캔버스·머리글의 위치와 크기를 검증했으며 실제 VoiceOver/TalkBack은 미검증.
- 가상 스튜디오의 예전 3D 진입 검사 두 건은 일반 방문자가 2D로 정규화되는 현재 제품 계약과 불일치한다. 배경·VRM 선택기·카메라·컷어웨이의 독립 테스트 38개 통과. 그 결과는 일반 경로에서의 3D GPU 렌더링을 뜻하지 않는다. 별도 3D 제작 도구와 구버전 링크 호환성은 따로 판정한다.
- 가상 스튜디오 개인 프로필: 데스크톱에서 닉네임 편집 팝업이 포털로 렌더돼 부모 작업 도구가 내부 클릭을 바깥 클릭으로 판정했다. 열린 대화상자를 소유한 버튼과 연결해 저장 클릭을 보호하고, Esc는 팝업만 닫아 프로필 버튼에 초점을 돌려준다(로컬 `bc09b61ecf`). 관련 Vitest 13개 및 브라우저 3개 통과: 닉네임 실제 저장·초점, 예전 `stage=3d`와 `stage=legacy` 링크의 2D 입장과 마감 표시. 다계정 운영 반영을 뜻하지 않는다.
- 지우개 5종: 프리셋 버튼과 보조 버튼을 구별하도록 검사기를 정정했다(로컬 `8402a5a3de`). 390px에서 5종 선택, 일반·떡·정밀·넓은 면·옅게 지우개의 PNG 지움량, 불투명도, 실행 취소 전후 픽셀 일치, 재진입 후 프리셋 복구가 Chromium에서 통과했다. 다른 브러시의 품질 또는 실기기 속도는 이 결과와 별개다.
- 가상 스튜디오 로컬 브라우저: 첫 진입 뒤 도구 펼치기와 캔버스 로딩, 같은 브라우저의 두 탭에서 검수 포스트잇 전달, 별도 브라우저 컨텍스트에서 초대 입장 후 방장 도구 비노출, 390px과 1440px 화면과 터치 타깃·가로 넘침·axe 중대 위반을 확인했다. 외부 네트워크와 로그인 API를 격리한 테스트이며 운영 계정 동기화·음성 장치 권한은 미검증.
- 필터 실제 조작: 로컬 1440px·390px Chromium에서 실제 획 위에 모자이크를 열고 가우시안 블러로 변경, 취소한 뒤 모자이크를 적용해 원본 보존 필터 레이어가 추가되는 것을 확인했다(2/2, `7715caee14`). 390px 모의 화면은 모바일 실기기 검증이 아니다.
- 추가 Chromium 검증: 제출본 고정 버전·오버레이 제한·검수 질문 복구 3개, 1440px/375px의 원본·밑색·투명 선화 PNG 왕복 2개, 선택 이미지와 숨김 레이어 ZIP·픽셀·문서·기록 보존 2개가 통과했다. 표지 수동 저장과 승인된 개요 보존(1440px/375px), 등록 전 확인·위험 필터·되돌릴 수 있는 일정 복구 시나리오 5개도 통과했다. 격리 환경의 합성 데이터이며 실기기 및 운영 쓰기 검증은 아니다.
- 가로 태블릿 1024×768: 기존 검사기가 개편에서 제거된 선택 줄 필터 버튼을 찾느라 실패했다. 현재 메뉴에서 엠보스를 키보드로 활성화하고, 브러시 패널 초점 복원, 필터 처리 지연 중 진행 표시, 적용 후 픽셀 변화, 실행 취소 후 원래 선체 픽셀과 PNG 변화까지 Chromium에서 확인했다. 이 항목은 테스트의 진입 경로 보정이며 제품 코드 수정으로 세지 않는다.
- 운영 3D 배경: WebGPU 어댑터가 없는 테스트 브라우저에서 자동 전환하지 않는 안내와 ‘WebGL2로 계속’ 버튼이 표시됐다. 버튼 선택 후 WebGL2 활성과 정밀 편집 캔버스가 실제로 그려졌고, 로컬 장면에 상자를 추가하자 728×726 캔버스 이미지의 SHA-256이 바뀌었으며 브라우저 오류가 없었다(Chromium 소프트웨어 렌더러, 운영 쓰기 요청 차단). 통합 코드에서도 상자·원기둥을 각각 추가해 이미지가 바뀌는 회귀 테스트가 통과했다(`368847509b`). 실기기 가속, 장시간 안정성, 컷 내보내기까지 통과한 것은 아니다.
- 가상 스튜디오 전체 브라우저 묶음: Chromium 7/7 통과(`368847509b`). 옛 주소 2D 복원, 프로필 저장, 390px·1440px 접근성 검사, 상태 전환·업무 복원, 발소리 음소거, 화이트보드·포스트잇·주석, 채팅에서 컷 등록 후 같은 브라우저 두 탭의 검색·브리핑·수락·공정 넘김·완료 정리를 확인했다. 격리된 API 픽스처이며 운영의 서로 다른 계정은 미검증.
- 지갑과 유료 기능 경계: 로컬 모의 지갑·원장, 멤버십 권한 표시, 기업 청구 화면, 생성 크레딧 우선순위·어댑터 테스트 38개(6개 파일) 통과. 결제 승인·실제 차감·환불·외부 생성은 하지 않았다.
- 통합 후보의 변경 범위 하네스 검증 통과(정적 구조·문서·소스·타입 및 대상 테스트 35개). 전체 저장소 CI, 운영 배포, 운영 재검증이 끝났다는 의미는 아니다.
- Hyper3D Rodin: [공식 모델 종료 공지](https://hyper3d.ai/blog/its-leaving-us-rodin-gen-1-5-farewell/)는 Gen-1.5 지원 종료일을 2026-12-23으로 명시한다. 툰스튜디오 생성 요청 옵션은 이미 Gen-2.5(기본 Medium, 품질 우선 High)를 사용한다. 로컬 수정에서 비교 작업대의 Gen-1.5 선택 버튼을 종료일 안내로 바꾸고, 생성·편집 카드 모두 Gen-2.5 계획을 유지하는지 확인했다. 수정 전 새 회귀 테스트 실패, 수정 후 작업대·계획·요청 클라이언트·공급자 모의 테스트 56개 통과. 운영 UI 배포 및 실제 유료 호출은 하지 않았다. 공급자의 웹 무료 등급 안내를 API 무료 호출의 근거로 보지 않는다.
- 저장·복구 브라우저 검사: Chromium 5/5. 두 탭의 편집 잠금과 인계, 저장 취소 후 원본 보존, 새 원고 가져오기·새로고침 뒤 OPFS 재열기, 저장 메타데이터 용량 오류 시 새 저장본 제거와 기존 원고 보존을 확인했다. 이전 테스트는 더 이상 쓰지 않는 임시 저장 경로를 검사하고 있어 실제 OPFS 권한을 기준으로 갱신했다.
- 드로잉 세부 조작: 390px에서 시작 안내를 닫은 뒤 캔버스 면적·44px 터치 영역·안전 여백을 확인했고, 획을 되돌리면 다시 하기 도구가 나타나 실제로 획을 복원했다. 데스크톱 1440px에서는 축약된 공정 버튼의 이름이 마우스와 키보드 양쪽에서 열리고 Esc로 닫혔다. 844×390 가로 화면에서는 캔버스만 보기로 획을 그린 후 도구를 복원하고, 되돌리기·다시 하기의 캔버스 픽셀이 각각 처음·그린 뒤 상태와 일치했다. 레이아웃 단위 테스트 10/10, 모바일 화면은 브라우저 모의 검증이다.
- 모바일 작업 도구: 195px와 390px 글꼴 200%에서 고정 6열 때문에 ‘더보기’ 또는 레이어 버튼이 잘리던 문제를 재현했다. 좁을 때 44px 이상을 보존하며 줄바꿈하게 수정했고, 195·320·390·844px에서 핵심 도구 6개의 실제 히트 영역과 안전 여백을 확인했다. 복원을 지연시킨 동안에도 검색으로 브러시 관리자를 열고, 닫으면 더보기로 돌아오며, 필터 갤러리 취소·원본 보존 모자이크 적용이 가능했다.
- 도서 검색과 탐색 재검증: 글로벌 도서 화면은 세 제공처의 설정 상태를 한 번에 조회한다. Chromium에서 503을 반복 주입한 뒤 설정 다시 확인을 키보드로 눌러도 기존 검색어·검색 결과·초점이 유지되고, 상태 요청만 한 번 추가되는 것을 확인했다. 최근 본 작품은 기존 기기 이력 최대 24개에서 웹툰을 먼저 골라 10개까지만 표시한다. 비웹툰 열 건 뒤의 웹툰이 API 정상·로컬 대체 경로 양쪽에서 표시되고 방문 기록은 그대로인 것을 확인했다.
- 남은 운영 검증: 변경 반영 뒤 검수 링크와 제공처 장애 복구를 브라우저에서 재확인. 실계정 서버 저장, 다계정 승인·인계 UI, 물리 기기와 유료·외부 기능은 아래 목록에 유지한다.

### 작업 흐름과 작은 기능 점검

| 흐름 | 확인된 마찰과 변경 | 검증 범위 |
|---|---|---|
| 웹툰 탐색 → 최근 본 작품 | 추천은 웹툰만 보여도 방문 목록에는 책과 웹소설이 섞였다. 탐색 화면의 섹션만 웹툰으로 제한하고 방문 기록과 내 서재는 보존했다. | 혼합·웹툰 없음·최근 방문 순서와 기존 로딩/오류 상태, 출고 컨트롤을 포함한 관련 컴포넌트 테스트 59건 통과. 운영 반영 전. |
| PNG 출고 → 이미지 크기 변경 | 접힌 컨트롤에 배율만 나와 변경 가능한 곳인지 알기 어려웠다. 변경 동작과 현재 배율을 같이 표시한다. | 키보드로 열고 1×·2×를 선택한 뒤, 내보낸 PNG에서 중립 보정 결과와 실행 취소 결과가 원본 픽셀과 같은지 각각 확인했다. 운영 반영 전. |
| 필터 적용 → 실행 취소·다시 실행 | 작업 공정과 메뉴가 폭을 고정으로 쓰면서 실행 취소 클릭 영역을 덮었다. 중간 폭에서 공정 버튼을 간결하게 표시하고 실행 취소와 다시 실행의 44px 영역을 유지한다. | Chromium 1,180~2,400px 열 가지 창 폭에서 버튼 겹침이 없었다. 필터 모듈 지연 뒤 취소·재적용, 실제 클릭으로 실행 취소·다시 실행, 출고 PNG 픽셀 일치가 통과했다. 오프라인 상단바 회귀 10건도 통과했다. |
| 브러시 재료 검증 | 필압 입력부터 합성·질감·필터 진입·복원까지 관련 재료 브러시 회귀 묶음을 실행했다. | 테스트 파일 37개, 1,304건 통과. 모바일 실기기의 장시간 프레임/메모리 검증은 별도. |

### 반드시 남겨 둔 실동작 검증
1. 전용 테스트 프로젝트·다계정: 편집→검수→반려→재제출→승인→인계, 권한/초대 및 외부 공유의 철회·만료.
2. 저장·복구와 성능: 로그인 원고 서버 저장, 두 탭·오프라인·재접속, 장시간 브러시 교차·필터·다층 원고. 두 획 복구와 동일하지 않다.
3. 가져오기·내보내기: 지원 포맷의 합성 파일 왕복, 손상/대형 입력, 투명도·색·필압·레이어 보존.
4. 가상 스튜디오·3D: 별도 두 계정의 입장·채팅·커서·화이트보드·검수와 3D 모델·포즈·구도·내보내기. Android/iPhone 실기기와 카메라·마이크·펜 장치.
5. 결제·정산·환불, AI 유료 생성·취소, 외부 인증 및 저장, 게시·신고·메시지, 운영 관리자 쓰기와 개인정보 내보내기·탈퇴: 테스트 환경과 필요한 권한으로만 검증한다.

---

## 기능 명세·검증 카드: 편집기, 제작 협업, 계정

기준: `blue45f/toonstudio` main `2e07e0ffcd9f19d27e4634981db2000bb3acb73c`. 아래는 **소스 근거와 실행할 검증 계약**이다. 이 목록을 운영 합격으로 세지 않는다. 링크·화면 진입·기능 작동·저장·다른 계정 왕복을 따로 기록한다. 실험실/단독 예제/외부 연결도 일반 원고 기능과 별개로 기록한다.

검증 표기: `공개` 비로그인 서비스 검증 가능, `로컬` 운영 사이트의 격리된 브라우저 원고·합성 파일만 사용, `샌드박스` 별도 테스트 프로젝트·테스트 계정 필요, `외부` 장치 또는 공급자 승인 필요. 합격 근거는 URL/빌드/브라우저/역할/실행 단계/스크린샷 또는 브라우저 기록. 무단 실계정 변경·권한 변경·배포·공개 발행·비용 집행 금지.

### 1. 창작·편집기

| ID | 기능과 작업 흐름 | 소스 근거 (apps/web/src 아래) | 실제 통과 조건 |
|---|---|---|---|
| ED-01 | 시작·작업 재개: 스튜디오 홈 → 빈 원고/템플릿/가져오기 → 편집기 → 최근 원고 | `app/routes/groups/creator.routes.tsx`; `domains/creator/studio-router/routes/StudioEditorRoute.tsx` | 로컬: 게스트 신규 진입, 템플릿과 빈 원고 구분, 식별자가 같은 기존 원고 재개; 없는 원고 오류·돌아가기 검증 |
| ED-02 | 파일 가져오기 및 오류 처리: 소재/원고·작업 파일, 용량·형식 경계 | `domains/creator/import-safety/`; `domains/creator/studio-router/studio-lazy-surfaces.ts` | 로컬: UI가 선언한 형식별 소형 합성 픽스처를 열어 페이지·레이어·알파 검증; 초과/손상/취소·다른 원고 덮어쓰기 방지 |
| ED-03 | 화면 조작: 확대·회전·손 도구, 공간과 스크롤/터치; 단축키·포커스 | `domains/creator/canvas/`, `touch-gestures/`, `shortcuts/`, `ergonomics/` | 로컬: 마우스·키보드·두 손가락과 각 브라우저; 이동 후 획 좌표 맞음, 수치 표시와 초점 복귀 |
| ED-04 | 브러시 도구: 펜/연필/유화/수채/마커 등 실제 선택 가능한 프리셋별 세부 항목 | `domains/creator/brush/StudioBrushLibrarySheet.tsx`; `StudioDrawOptionsBar.tsx`; 저장소 `scripts/verify-studio-brush-scenarios.mts` | 로컬: 프리셋마다 선택 표식, 첫/장시간 획·중첩·필압 범위·지우기/되돌리기·저장 후 같은 스냅샷; 95백분위 프레임과 픽셀 품질을 따로 비교 |
| ED-05 | 레이어: 생성·선택·표시·잠금·정렬·복제·삭제·합성 | `domains/creator/layer/`, `canvas/`, `history/` | 로컬: 두 색 레이어와 그룹으로 순서·알파·잠금·되돌리기·레이어별 픽셀 확인; 삭제는 합성 파일만 |
| ED-06 | 선택·변형·채우기·그라디언트·룰러·톤·필터 | `domains/creator/{selection,transform,fill,gradient,ruler,screentone,filter,image-adjustments,liquify}/` | 로컬: 선택 안/밖 픽셀, 회전·크기, 닫힌 영역/틈, 효과 원본 보존과 취소, 활성 잠금 및 문서 재열기 |
| ED-07 | 컷·페이지, 말풍선/텍스트/효과음·벡터·그림 배치 | `domains/creator/{page,comic,text,lettering,vector-layer,reference,asset-workspace}/` | 로컬: 합성 3컷 조립→페이지 순서 이동, 한글·줄바꿈 및 클립, 외부 미전송 소재, 래스터/벡터 재편집 |
| ED-08 | 저장·복구: 로컬 저장/오프라인/보관/휴지통·두 탭·장시간 원고 | `domains/creator/{storage,offline,save-first,history,work-session,session-endurance}/`; `scripts/verify-studio-autosave-opfs-session.mts` | 로컬: 저장 표시와 실제 재열기 양쪽, 30분 복합 획·오프라인 재진입·탭 경합, 실패·중단시 원본/복구본 보존 |
| ED-09 | 내보내기·인쇄/연재 준비: 미리보기·슬라이스·자료 점검·파일 내보내기 | `domains/creator/{export,publishing,pdf-workbench,mobile-reader-preview-sim}/`; `scripts/verify-studio-publish-package-goldens.mts` | 로컬: 실 다운로드의 크기·형식·알파·페이지 순서·서명 검사, 취소와 미충족 조건; 샌드박스: 발행 전 미리보기까지 기본 |
| ED-10 | 캐릭터·3D: 모델·포즈·카메라·조명·재질·합성 및 이미지 전달 | `domains/creator/{bg3d,scene-3d,vrm,character-conversion}/`; `scripts/verify-studio-3d-console.mts` | 로컬: 예제와 소형 GLB, 카메라/관절 조작, 렌더 이미지와 재열기; 성능 장시간 및 가속 불가 복구. 외부: 모션·카메라 실기기 권한 |
| ED-11 | 모션 웹툰·오디오·타임라인·공간형 감상 | `domains/creator/{motion-webtoon,animation,animatic,music,audio,timeline,spatial-reader}/`; `scripts/verify-motion-production-browser.mjs` | 로컬: 순서·길이·오디오 음소거/볼륨·시크·렌더와 재열기; 장치/코덱/권한 미지원 시 오류 표시 |
| ED-12 | 생성 도구 카탈로그·기기 처리·키와 공급자 작업 | `domains/creator/generative/creative-tools/`; `docs/creator/creative-tools-capability-matrix.md` | 로컬: 크기 변경·파노라마·클레이 샘플 실제 출력; 화면 링크 확인. 외부: 14 작업 계약과 결과·취소/중복/실패·정산 각각, 무단 호출 금지 |
| ED-13 | 소재·브러시 제작·외부 연결·학습·아틀라스 | `creator.routes.tsx`; `domains/creator/{feature-catalog,manual,toolchain,asset-workspace}/` | 공개/로컬: 소재 탐색/미리보기/로컬 적용, 프리셋 저장 후 복원; 안내·실험·기능 연동을 구분. 외부 확장 연결은 별도 |
| ED-14 | 프로젝트 작업 셸과 가상 스튜디오: 개요/스토리/제작/자료/검수/출고/설정·개인/공유 공간 | `app/routes/groups/creator.routes.tsx`; `domains/creator/virtual-space/` | 로컬: 공간 탐색·모바일·키보드·재진입, 화이트보드와 핀 검수. 샌드박스: 서로 다른 두 계정 이동/상태/메시지/재접속 |

### 2. 제작·협업

| ID | 기능과 작업 흐름 | 소스 근거 (domains/creator/production-hub 아래) | 실제 통과 조건 |
|---|---|---|---|
| PRD-01 | 제작 홈·프로젝트 목록·개요·승인 인박스 | `ProductionLandingPage.tsx`, `ProductionProjectDirectory.tsx`, `ProductionOverviewSurface.tsx` | 공개: 샘플·비로그인 정책. 샌드박스: 로딩/빈 상태/프로젝트 조회/딥링크 및 키보드 이동 |
| PRD-02 | 프로젝트·회차 기획/스토리 자료·마감과 일정 | `ProductionPlanningSurface.tsx`, `ProductionVisualPlanningWorkspace.tsx`, `ProductionScheduleViews.tsx` | 샌드박스: 생성→계획·회차→마감/타임라인→다른 역할 조회, 새로고침/권한 거절 |
| PRD-03 | 작업 보드·업무 배정·컷 상태 및 리스크 | `ProductionBoardSurface.tsx`, `ProductionTaskEditor.tsx`, `production-workboard-model.ts`, `production-risk-url-state.ts` | 샌드박스: 배정/상태 전환, 담당자 변경, 진행률/리스크 계산; 두 세션 동시 폴링 |
| PRD-04 | 원고함·버전 업로드·비교·핀·코멘트 | `ProductionManuscriptDeliveryHub.tsx`, `ProductionEpisodeFileBoxDrawer.tsx`, `ProcessCompareViewer.tsx`, `CompareReviewViewer.tsx`, `ManuscriptPinFeedback.tsx` | 샌드박스: 합성 2개 버전 순서와 출처, 비교 줌·차이·핀 좌표, 수정 전/후, 로딩 실패/미승인 권한 |
| PRD-05 | 검수: 요청→반려/코멘트→재제출→승인, 의견·체크리스트 | `ProductionReviewSurface.tsx`, `ProductionSubmissionResubmitCard.tsx`, `ProductionEpisodeQcChecklist.tsx`, `review-request-model.ts` | 샌드박스: 편집자/검수자 두 계정, 역할별 권한, 승인본 ID 고정, 구버전 링크·미해결 핀·반려의 출고 차단 |
| PRD-06 | 외부 검수·버전 공유·인계, 출고 및 증빙 | `ProductionExternalReviewPage.tsx`, `VersionSharePage.tsx`, `ProductionHandoffSurface.tsx` | 샌드박스: 링크 유효·만료·철회, 최신/구버전, 게스트 권한, 승인본 패키지 열기, 이런 작업을 실제 공개 발행과 분리 |
| PRD-07 | 사람·초대·권한·팀 사용량·조직 소유권 | `TeamPeoplePage.tsx`, `TeamWorkspaceJoinPage.tsx`, `TeamWorkspaceUsagePage.tsx`, `OrganizationHomePage.tsx` | 샌드박스: 관리/편집/읽기 쓰기 차이, 초대 수락/만료, 역할 전환 후 세션 격리; 실제 가족/팀 계정 변경 금지 |
| PRD-08 | 운영 보드·활동·조달/권리·설정·활동 기록 | `app/routes/groups/production.routes.tsx`; `ProductionWorkspaceGovernanceSuite.tsx` | 샌드박스: 변경 주체·시각 기록, 역할별 목록 필터, 승인/권리 상태의 인계 반영, 팀 간 범위 격리 |

### 3. 계정·개인 공간

| ID | 기능 | 소스 근거 (domains/account 아래) | 실제 통과 조건 |
|---|---|---|---|
| ACC-01 | 로그인/가입·메일 주소 확인·비밀번호 초기화·OAuth 콜백 | `AuthEntryPage.tsx`, `VerifyEmailPage.tsx`, `ResetPasswordPage.tsx`, `AuthCallbackPage.tsx` | 공개: 진입/안내·오류. 샌드박스: 전용 메일박스 시험 계정으로 각각 정상, 만료/중복, 로그아웃/복귀와 전환 |
| ACC-02 | 내 공간/내 자료/작업·보관·개인 보고서 | `MySpaceHubPage.tsx`, `MySpaceRecords.tsx`, `LibraryBackupImport.tsx` | 공개: 인증 경계. 샌드박스: 데이터가 계정에 맞게 분리되고 재열기/백업 복원/CSV 실제 파일 확인 |
| ACC-03 | 프로필: 편집·공개 여부·창작자 디렉터리/역할 | `AccountPage.tsx`, `CreatorDirectoryPage.tsx`, `UserProfilePage.tsx`, `CreatorRoleProfileEditor.tsx` | 공개: 합법적 공개 프로필. 샌드박스: 가명 프로필 저장 후 다른 세션에서 공개 필드만 보이는지 확인 |
| ACC-04 | 설정: 모양·언어/지역·작업실 역할·실험·입력 옵션·알림 | `SettingsPage.tsx`, `RoleWorkspaceSettingsPage.tsx`, `ExperimentalFeatureSettingsSection.tsx`, `StudioInteractionSfxSettingsSection.tsx`, `../engagement/NotificationSettingsPage.tsx` | 로컬 우선 옵션과 서버 옵션 분리; 모바일 UI·모션 감소/새로고침, 샌드박스 계정 다른 세션과 상태 값 대조 |
| ACC-05 | 메시지·메시지 요청·읽기와 알림 | `../messages/MessagesPage.tsx`, `../messages/MessageRequestPage.tsx` | 샌드박스: 두 계정 교차, 접근 제한, 미읽음·차단·재접속. 제3자에게 연락하지 않음 |
| ACC-06 | AI 연결·계량·멤버십·포인트 지갑 | `AiSettingsPage.tsx`, `MembershipUsagePage.tsx`, `asset-points/` | 샌드박스: 설정·마스킹·철회·사용량·내역 일치; 외부: 키 등록/유료 작업/정산의 실 검증은 명시 권한 필요 |
| ACC-07 | 계정 연결·데이터 내려받기/이동·병합/탈퇴 | `ConnectedAccountsSettings.tsx`, `AccountDataPortabilityPanel.tsx`, `AccountMergeSettings.tsx`, `DeleteAccountSection.tsx` | 공개/샌드박스: 안내·확인 단계/오류 및 합성 데이터 내보내기; 사용자의 실제 계정을 병합하거나 삭제하지 않음 |

### 4. 카탈로그 원시 항목

아래는 제품 내 아틀라스에서 기계 추출한 링크 부록이다. 예제와 안내 여부는 소스의 `scope` 그대로이며, 위 실행 표나 운영 통과 건수와 합산하지 않는다.

총 28행: screen-guide 9, standalone-example 19

| ID | 구분 | 축 | 제목 | 진입 |
|---|---|---|---|---|
| feat-physical-foley | standalone-example | drawing-2d-foley | 실물 화구·종이결 물리 마찰음 | /studio/canvas |
| feat-sparse-vector-canvas | standalone-example | drawing-2d-foley | 무한 캔버스 희소 타일 · 선명한 확대 | /studio/canvas |
| feat-stabilizer-kalman | standalone-example | drawing-2d-foley | 손떨림 보정 · 입력 예측 예제 | /studio/canvas |
| feat-close-gap-fill-ruler | screen-guide | drawing-2d-foley | 틈 닫기 색 채우기 · 원근 투시 가이드 | /studio/canvas |
| feat-vrm-hair-transplant | standalone-example | character-3d-bg | 크로스 VRM 실물 헤어 이식 | /studio/character |
| feat-72-pose-natural-rig | standalone-example | character-3d-bg | 72가지 포즈 · 손짓 · 표정 프리셋 | /studio/character |
| feat-character-shaper-3view | screen-guide | character-3d-bg | 3D 캐릭터 작업실 · 3면 설정집 생성 | /studio/character |
| feat-bg3d-vector-projection | screen-guide | character-3d-bg | 3D 배경 무대 · G펜 벡터 선화 투영 | /studio/bg3d |
| feat-cut-eyeflow-direction | screen-guide | cut-layout-colorscript | 컷 호흡 · 시선 흐름 · 샷 크기 검수 | /studio/canvas |
| feat-balloon-voice-sfx | standalone-example | cut-layout-colorscript | 말풍선 · 세로쓰기 · 음성→말풍선 배치 | /studio/canvas |
| feat-episode-colorscript | standalone-example | cut-layout-colorscript | 에피소드 컬러스크립트 · 명암 조화 | /studio/canvas |
| feat-continuity-comment-pins | screen-guide | cut-layout-colorscript | 작품 연속성 설정집 · 컷 위치 댓글 | /studio/canvas |
| feat-webhid-lefthand | standalone-example | peripherals-multidevice | 왼손 컨트롤러 브라우저 직결 (WebHID) | /studio/canvas |
| feat-stylus-pressure-tilt | standalone-example | peripherals-multidevice | 스타일러스 필압 · 기울기 · 배럴 롤 · 뒷면 지우개 | /studio/canvas |
| feat-smartwatch-apple-galaxy | standalone-example | peripherals-multidevice | 스마트워치 · Mac 트랙패드 · iPad 입력 예제 | /studio/canvas |
| feat-tablet-mobile-webxr | standalone-example | peripherals-multidevice | 태블릿 3모드 · 모바일 엄지 도크 · 왼손 미러 · WebXR | /studio/space |
| feat-six-atelier-spaces | standalone-example | virtual-studio-spatial | 6종 가상 작업실 공간 | /studio/space |
| feat-hrtf-binaural-stage | standalone-example | virtual-studio-spatial | 3D HRTF 공간 음향 · 벽체 차음 | /studio/space |
| feat-spatial-lightbox-collab | standalone-example | virtual-studio-spatial | 공중 라이트박스 스토리보드 · 3D 피드백 스티커 | /studio/space |
| feat-opfs-branch-vcs | standalone-example | virtual-studio-spatial | 내 기기 스냅샷 브랜치 · 원클릭 되돌리기 (OPFS) | /studio/canvas |
| feat-kubelka-munk-pigment | standalone-example | ondevice-zero-cost | Kubelka-Munk 8밴드 실제 물감 혼색 | /tech |
| feat-webnn-lineart-director | standalone-example | ondevice-zero-cost | WebNN 내 기기 선화 정리 · 컷 연출 진단 | /tech |
| feat-webgpu-xpbd-lighting | standalone-example | ondevice-zero-cost | WebGPU XPBD 헤어·의상 물리 & 2D/3D 광원 베이크 | /tech |
| feat-local-first-sqlite-opfs | screen-guide | ondevice-zero-cost | 로그인 전 즉시 진입 · 로컬 우선 저장 | /compare/studio |
| feat-rights-bom-receipt | screen-guide | rights-bom-export | 출고 전 권리 감사 BOM · 점검 영수증 | /studio/canvas |
| feat-webcodecs-4k-movingtoon | standalone-example | rights-bom-export | 4K/60fps 무빙툰 쇼츠·릴스 로컬 출고 (WebCodecs) | /tech |
| feat-platform-smart-slice | screen-guide | rights-bom-export | 플랫폼 세로 규격 검증 · 자동 분할 출고 | /studio/canvas |
| feat-timelapse-goods-readiness | screen-guide | rights-bom-export | 작업 타임랩스 · 굿즈/인쇄 재단선 점검 | /compare/studio |
