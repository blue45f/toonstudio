# 화면·기능 범위와 시각 복잡도 검증

- 상태: **current** — 2026-12-08~09 KST의 실제 실행 기록. 최종 제품 127파일 적용본과 각 관측 시점의 소스를 구분한다.
- 브라우저 전수 기준 소스: `9b5f7b0cd6a1ae3a1f626eea3ebf6a2d7b103884`. 최신 main 통합 커밋의 별도 결과는 9절에 기록한다.
- 목적: 화면 등록, 화면 도달, 실제 조작, 서버 결과를 각각 추적하여 “전체 확인”의 분모와 미확인 항목을 숨기지 않는다.
- 기계 판독 정본: [experience-source-coverage.json](experience-source-coverage.json). 각 라우트의 선언 파일·행, 명령 ID·원천, 설정 상태, 관리자 문서 진입점이 들어 있다.

## 1. 화면 수의 단위

이 목록은 현재 소스의 등록 권위를 합친 결과다. 서로 다른 경로가 같은 본문을 열 수 있고 하나의 경로 안에도 탭·선택·로그인·문서 상태가 여러 개 있다. 경로 수를 독립 기능 수로 바꾸지 않는다.

| 단위 | 수 | 판정 기준 |
| --- | ---: | --- |
| 원천 등록 레코드 | 522 | 라우트 수집기가 읽은 32개 정본 파일의 선언. 정본 간 중복을 포함한다. |
| 고유 등록 패턴 | 464 | 패턴 문자열을 중복 제거한다. |
| 정본 등록 패턴 | 352 | 명시 별칭·리다이렉트, wildcard owner, 개별 학습 콘텐츠 ID를 제외한다. 본문의 의미가 같다는 추정으로 합치지 않는다. |
| 명시 별칭·리다이렉트 패턴 | 60 | alias 정본 또는 `Navigate`·명시 Redirect 요소로 확인한다. |
| 개별 학습 콘텐츠 경로 | 48 | 학습 콘텐츠 ID를 통해 생성한다. |
| wildcard 소유 패턴 | 4 | 하위 라우터 소유권이다. 임의 `*` URL을 정상 화면으로 세지 않는다. |
| 매개변수 포함 패턴 | 75 | 위 패턴 중 `:id` 등 매개변수가 있는 부분집합이다. 다른 행과 더하지 않는다. |
| 실행용 URL | 491 | 선택 그룹을 펼치고 중복 URL을 제거한 현재 수집기 결과다. |
| 합성 ID가 들어간 URL | 94 | `visual-audit` placeholder를 쓴 부분집합이다. 실제 작품·주문·사용자 자료의 성공 증거가 아니다. |

앱 라우트 직접 등록만 보면 363개다. 본문 등록 308개, 명시 리다이렉트 51개, wildcard owner 4개이며 매개변수 등록은 64개다. Studio registry 46개, Studio alias 11개, Studio submanifest 17개는 직접 등록과 겹치므로 단순 합산하지 않는다.

별도 탐색 정본 [route-manifest.ts](../../apps/web/src/app/routes/route-manifest.ts)는 68개 항목이다. `primary` 11, `contextual` 27, `directory` 26, `redirect` 4개다. 이는 모든 라우트를 상단 메뉴에 드러내라는 뜻이 아니다. 현재 목적 아래에서 찾을 수 있는 링크와 상세 진입을 확인할 근거다.

### 기존 수집기에서 빠지는 독립 관리자 앱

[vite-admin-quality-entry.ts](../../apps/web/config/vite-admin-quality-entry.ts)는 빌드할 때 별도 관리자 앱 HTML을 아래 5개 문서 위치에 조립한다. 이 플러그인은 `apply: "build"`여서 일반 Web Vite의 `/admin/*` 방문으로 독립 앱 본문을 검증할 수 없다.

| 독립 문서 위치 | 역할 |
| --- | --- |
| `/admin/platform/quality/` | 품질 및 운영 검증 |
| `/admin/platform/ai-operations/` | AI 운영 |
| `/admin/workspace/` | 작업 공간 |
| `/admin/growth/business-plan/` | 사업 계획 |
| `/admin/production/changes/` | 제작 변경 |

[AdminApp.tsx](../../apps/admin-web/src/app/shell/AdminApp.tsx)에 실제 링크 11개가 있다. 위 문서 기본 상태 5개와 쿼리가 붙은 상태 6개이며, 쿼리 중 하나는 기존 Web `/admin/platform/operations?view=policy`로 나간다. **5개 문서 + 11개 상태를 16개 새 화면으로 더하지 않는다.** Web·독립 앱에 복제된 `ADMIN_ROUTES` 16개도 동일 내용으로 확인했으므로 32개로 세지 않는다.

Web 관리자는 `AdminAuthorizedRouter`의 관리자 gate와 uid가 함께 필요하다. 독립 앱은 `AdminAccess`가 `loadAdminIdentity`로 서버 신원을 확인하며 cloud-work는 별도 관리자 역할도 요구한다. 게스트 상태의 접근 제한 UI만 확인한 실행은 관리자 기능이나 서버 권한을 검증한 것으로 기록하지 않는다.

### URL만으로 표현되지 않는 설정

[SettingsPageSubSections.tsx](../../apps/web/src/domains/account/SettingsPageSubSections.tsx)의 탭은 `display`, `region`, `age`, `data`, `account` 5개다. 별도로 `SETTINGS_HASH_TABS` 12개가 있다.

`#settings-display`, `#settings-effects`, `#settings-scale`, `#settings-voice`, `#settings-wasm64`, `#settings-ambient`, `#settings-nextgen`, `#settings-region`, `#settings-filters`, `#settings-age`, `#settings-data`, `#account-security`.

해시 검증은 URL 확인으로 끝나지 않는다. 대응 탭 선택, 해당 항목의 가시성, `voice`·`wasm64` 및 `ambient`·`nextgen` 보조 영역의 자동 펼침을 확인한다. 계정 삭제는 보호된 진입과 취소까지만 확인하고 실계정 삭제를 실행하지 않는다.

## 2. 명령·표면·도달성의 분모

실행 권위는 실제 메뉴의 `onSelect`이며, [studio-command-catalog.ts](../../apps/web/src/domains/creator/studio-command-catalog.ts)는 검색·도움말·별칭을 위한 공개 목록이다. 역사적 base 파일만 읽지 않고 호환 이관을 적용한 공개 목록을 수집한다.

| 명령 범주 | ID 수 | 명령 범주 | ID 수 |
| --- | ---: | --- | ---: |
| file | 15 | edit | 16 |
| select | 4 | layer | 15 |
| view | 31 | window | 16 |
| tool | 24 | brush | 24 |
| color | 3 | transform | 3 |
| insert | 12 | text | 4 |
| filter | 62 | ai | 3 |
| help | 10 | canvas | 8 |
| vector | 1 | comic | 9 |
| animation | 3 | collaboration | 5 |
| **합계** | **268** | 고유 ID | **268** |

원천 관계는 368개다. menu 215, quick-access 19, edit-menu 20, keymap 43, radial 16, help 43, drawing-options 12개다. 메뉴의 중복 제거 native row는 214개, help row는 37개다. 최종 활성 keymap은 42개이며, 구현되지 않은 `⌘⇧N` 설정 행을 제거한 뒤에도 그 역사적 origin은 `legacy`로 보존한다. 관계 수, 실제 행 수, 명령 ID 수는 서로 다른 단위다.

표면 목록은 68개로 toolbar 34, panel 11, menubar 17, launcher 6개다. 이 목록은 “패널이라는 이름의 파일” 개수와 다르다. 선언된 충돌 메타 13개, 카탈로그의 의도적 uncovered row 0개도 실제 실행 성공 수가 아니다.

각 명령에는 다음 증거를 별도로 남긴다.

| 증거 단계 | 기록 내용 | 증명하지 못하는 것 |
| --- | --- | --- |
| 소스 등록 | ID, 한·영 이름, 원천 native ID, 파일 권위, 별칭 | UI에 보임, 활성 상태, 실행 결과 |
| 사용자 진입 | 메뉴·검색·도구·단축키 위치와 접근 순서 | 올바른 처리 결과 |
| 현재 활성 조건 | 실제 문서·선택 상태, enabled/disabled와 사유 | 다른 문서·계정에서도 가능함 |
| 실행 | 사용자 조작, URL·선택·레이어·다운로드 등 결과 | 서버가 보장해야 하는 영속성·권한 |
| 복구·유지 | undo/redo, 재진입·새로고침, 실패·취소, 비활성 조건 | 운영 제공자 성공이나 실기기 성능 |

`getStudioCommandExecutionBindings()`는 편집기가 설치한 현재 검색 실행 바인딩을 읽는 데 쓴다. 읽기만으로 268개를 실행했다고 하지 않는다. 검색에서 보수적으로 안내만 제공하는 저장·변형·위험 명령은 원래 메뉴에서의 도달과 활성 상태를 확인한다. 검색에 직접 실행 바인딩이 없다는 사실만으로 고아 기능이라고 판정하지 않는다.

카탈로그의 `dead`, `advertised-only`, `documented-only`, `legacy`는 역사적 충돌 자료를 보존한 메타다. 현재 소스와 실제 동작을 확인하지 않고 결함으로 집계하면 이미 수정된 저장·undo 등을 다시 오진할 수 있다.

### 소스 도달성의 실제 범위

[studio-feature-graph.ts](../../apps/web/src/shared/architecture/studio-feature-graph.ts)의 선언 그래프는 14개 노드·54개 간선·진입 root 1개다. 정본 무결성 검사에서 고아·누락 참조·중복 ID·cycle은 없다. 별도 `verify-toonstudio-feature-reachability.mjs`는 최종 127파일 적용본에서 지정한 53개 필수 모듈이 11,825개 도달 가능 소스 모듈에 포함됨을 다시 확인했다. 기준선은 11,812개였다. 두 결과 모두 import·선언의 도달성이며 실제 UI 행동의 완주를 뜻하지 않는다.

실제 연결 공백은 별도로 남긴다. [MaterialSentencePanel.tsx](../../apps/web/src/domains/creator-resources/material-hub/MaterialSentencePanel.tsx)는 “Studio 전달함”에 저장한 자료를 Studio에서 불러오는 소비 화면이 아직 연결되지 않았음을 명시하며 [회귀 테스트](../../apps/web/src/domains/creator-resources/material-hub/MaterialSentencePanel.test.tsx)도 그 안내를 검증한다. 자료를 전달함에 담은 결과와 Studio에 불러온 결과를 같은 성공으로 세지 않는다.

## 3. 브라우저 기준선과 개선 후 비교 계약

현재 Web 기준선은 491 URL × desktop `1440×900`·mobile `375×812` = **982개 관측 칸**이다. 양쪽 모두 light·한국어·reduced motion이며 단일 Chrome에 최대 두 페이지를 사용한다. 제품 소스를 수정하기 전 Mac 개발 서버를 사용하고, 이전 SHA의 `dist`를 기준선으로 사용하지 않는다.

실행 조건은 명시적 게스트 fixture, `/auth/session` 게스트 200, 나머지 `/api/**` 503, GPU·software rasterizer 비활성이다. API fixture는 화면의 실패·로그인 경계를 관측하기 위한 조건이며 실제 로그인·운영 API의 성공을 대신하지 않는다. 그림 그리기, WebGL, 생성 제공자, WASM, 오디오·웹캠·외부 장치의 실동작은 별도 검증이 필요하다.

각 관측은 source SHA, 요청 URL, 최종 URL, registry 출처·placeholder 여부, 준비 상태·timeout, 오류, viewport PNG와 다음 DOM 사실을 남긴다.

| 측정 | 정의와 해석 한계 |
| --- | --- |
| 본문·전체 문서의 단어 수 | 숨김·접힌 상세·보조 읽기 전용 텍스트를 제외하고 텍스트 노드를 한 번씩 `Intl.Segmenter("ko")`로 센다. 한글 어절 수와 같다고 표현하지 않는다. |
| 첫 viewport 단어 수 | 텍스트 노드의 rect가 viewport와 만나면 그 노드의 전체 단어를 포함한다. 부분 가림·오버레이·내부 clip까지 판독한 OCR 수치가 아니다. 동일 조건의 비교용 DOM 지표다. |
| 조작 수 | 보이는 버튼·링크·입력·탭·토글·summary 수다. 비활성 상태도 선택 부담에 포함하고 개별 상태를 남긴다. |
| 주 행동 | 명시 primary 스타일은 후보로만 수집한다. custom CTA는 빠질 수 있으므로 스크린샷과 목적별 행동 목록으로 사람이 확인한다. 후보 0을 주 행동 부재라고 쓰지 않는다. |
| 이미지 | 로드·실패·대기, alt 유무, 버튼·링크 연결, 겹침을 중복 제거한 viewport 면적을 남긴다. alt만으로 설명용 이미지라고 확정하지 않는다. |
| CSS·SVG·canvas·video | 별도로 영역을 남긴다. 빈 canvas의 할당 면적이나 장식 배경을 실제 생성 결과·기능 설명의 성공으로 합산하지 않는다. |
| 클릭 깊이 | 직접 URL 탐색에서는 `not-measured`다. 실제 시작 위치부터 사용자 동작 순서를 실행한 별도 여정에서만 센다. |

`rendered`, `auth-gate`, `blocked`, `degraded`, `not-ready`, `unobserved`를 분리한다. 화면이 열렸어도 모든 관측의 `functionalVerification`은 `not-performed`다. 준비 실패·게이트·placeholder·API 빈 결과에서 글자가 줄어든 것을 디자인 개선으로 보고하지 않는다.

비교는 동일 URL·해시·뷰포트·언어·테마·fixture·선택 상태·본문 도달 분류끼리 수행한다. 이미지가 큰 공간만 차지하며 실제 다음 행동을 설명하지 못하는 경우는 텍스트 대체 성공으로 인정하지 않는다. 첫 화면 밖의 LayeredStageWorkbench·ScenarioNodeWorkbench 등은 앵커/선택 상태를 고정해 별도 측정한다.

**Atlas 이미지 면적은 성과 수치에서 제외한다.** 기존 메트릭의 `images.mainAreaRatio`는 `img`의 DOM 사각형을 viewport와만 교차시킨다. 3×2 atlas 안의 셀 크롭 조상은 반영하지 않고, 텍스트 측정과 공유한 `aria-hidden` 제외 조건 때문에 눈에 보이는 장식 그림도 빠질 수 있다. 기준선과 같은 함수를 유지하되 이 값을 “보이는 그림 증가율”로 해석하지 않는다. 신규 `collectExperienceArtworkFacts()`의 wrapper·viewport·atlas 크기/셀 오프셋, 실제 PNG와 행동 연결을 별도 근거로 쓴다. 원고의 시각 결과는 `data-project-preview-state=autosave`와 실제 SVG/canvas, 저장된 이미지의 로드 완료로 확인한다. `empty`나 skeleton은 결과 이미지 성공이 아니다.

기존 `audit-sitewide-visual-ux.mjs`의 route readiness·이미지 준비·실패 분류는 재사용한다. 기존 `scripts/ux-audit`의 34개 라우트·6개 여정 대표 표본이나 카탈로그 수집 결과만으로 최신 491개 URL과 268개 명령의 동작 확인을 대체하지 않는다. 이번 도구는 새 점수 임계치나 CI gate를 추가하지 않는다.

## 4. 기능 실행 계획과 완료 판정

아래는 실행 계획이다. 실제 로그·스크린샷·테스트 결과를 연결하기 전에는 완료 상태로 바꾸지 않는다.

| 영역 | 실제 조작·결과 | 실패·권한 경계 |
| --- | --- | --- |
| 공통 탐색·검색 | 목적 이동, IME 검색, 탭 키보드 이동, 결과 선택, 지우기·최근 삭제·재시도, 닫기 후 초점 복귀 | 실패 검색에서 검색어·경로 유지, 비활성 명령 사유 |
| 새 작업·라이브러리 | 그림·템플릿·최근 작업에서 편집기로 진입, 제목 변경, 로컬 저장·새로고침, 정렬·필터·폴더·이름 변경 | 빈 목록, 로컬 저장 실패, 계정 변경·서버 동기화는 별도 |
| 2D 편집 | 도구·색·브러시 변경, 레이어 선택·가시성·순서, undo/redo, 내보내기 UI와 로컬 파일 산출 | 선택 없는 상태, 잘못된 입력, GPU/WASM 미지원, 삭제는 격리 문서만 |
| 레이어·캐릭터 작업대 | 선택 항목 상세, 이미지 입력·부분 결과 전달, 생성 취소·재시도, 문서 전환, PSD 가져오기·undo | 실제 제공자 결과와 테스트 fixture 결과를 분리 |
| 시나리오·모션 | 모듈 탭·장면 편집·상태 유지, Word 대본→씬→ComfyUI JSON→MotionEpisode 전달 | 잘못된 파일·취소·빈 대본·새로고침, 생성 서버 성공은 별도 |
| 3D·제작·게시 | 단계·컷·패스·출력 진입, 사전 검사, 대상 선택 | GPU·장치·실서버 게시·권한은 차단/미검증 상태를 그대로 기록 |
| 탐색·마켓·리뷰 | discover 5목적지, 검색/IME, 마켓 종류·이용 조건, 접기·재열기·딥링크, 리뷰 정렬·spoiler | 구매·결제·리뷰 게시를 읽기 UI로 대체하지 않음 |
| 학습·자료·기술 소개 | 다음 강좌, 목표 변경·진행, 저장 보드·검색·출처, 프레젠테이션·투어·보조 도구 | Studio 전달함 소비 미연결과 외부 출처 API 제한을 구분 |
| 설정 | 5탭·12해시, 고급 영역 자동 펼침, 변경·재진입·초점·local persistence | 실계정 삭제·메일·인증 변경은 실행하지 않음 |
| 독립 관리자 | 11개 링크 상태, 현재 목적지·기본 펼침·그룹 이동, 게스트 거절 | 진짜 관리자 신원·역할·서버 데이터·쓰기 검증 없이 기능 성공으로 세지 않음 |

로그인 기능은 사용자 입력, 인증 제공자 이동, 오류·취소, 세션 복원, 로그아웃을 각각 분리한다. 유효한 테스트 계정·서버가 없으면 게스트 UI 또는 명시 fixture 수준의 증거만 남긴다. 단순히 localStorage에 인증 값을 넣어 권한 성공으로 만들지 않는다. 운영 결제·발행·삭제·메일 전송·관리자 쓰기는 이 감사의 읽기/격리 범위에 포함하지 않는다.

## 5. 재현 명령과 산출물

저장소의 정확한 lockfile로 의존성을 설치한 Node 24 환경에서 실행한다. 소스 수집은 브라우저·API를 띄우지 않는다.

```bash
node --import tsx scripts/collect-experience-coverage.mjs --output docs/design/experience-source-coverage.json
node --test scripts/lib/experience-clarity-metrics.test.mjs
```

브라우저 관측 전 실제 저장소 루트에서 Web Vite를 시작한다. 첫 홈 화면의 CSS probe와 스크린샷을 확인한 뒤 전체 관측을 진행한다. 운영 URL은 허용하지 않는다. 실행은 로컬 브라우저 데이터와 지정한 출력 디렉터리에만 기록하며 기존 제품 소스·운영 API를 변경하지 않는다.

```bash
node node_modules/vite/bin/vite.js --config apps/web/vite.config.ts --host 127.0.0.1 --port 5291 --strictPort

AUDIT_BASE_URL=http://127.0.0.1:5291 \
AUDIT_OUTPUT=/private/tmp/toon-visual-clarity-baseline \
AUDIT_CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
node scripts/audit-experience-clarity.mjs
```

실제 감사 파일에는 `plan.json`, profile별 `preflight-*.json/png`, URL·profile별 `observations/*.json`, `screenshots/*.png`, `progress.json`, 최종 `summary.json`이 있다. 재시작은 같은 SHA·측정 함수·fixture·프로필인지 먼저 확인하고, 조건이 달라지면 새 디렉터리에 실행한다. 실패 관측은 삭제하거나 성공값으로 덮지 않고 재검증 결과를 별도 보존한다. 종료 시 이번 실행이 소유한 브라우저·Vite 프로세스만 정리한다.

적용 전후가 아직 같은 HEAD인 작업 트리에서는 `AUDIT_SOURCE_MANIFEST`를 필수로 전달한다. 시작 시 manifest의 모든 제품 파일 바이트를 검증하고 base SHA, `workingTreeApplied`, manifest SHA256, 검증 파일 수를 보고서에 함께 남긴다. 경로 관측의 재개는 저장한 plan과 소스·적용본·driver·측정 함수·조건·경로·프로필이 모두 같을 때만 허용한다. 기존 CI 점수나 임계치는 변경하지 않는다.

## 6. 실제 실행 결과

영구 실행 스냅샷은 [experience-verification-results.json](experience-verification-results.json)이다. 최종 전 경로의 경로·뷰포트·분류·오류·GPU 복구·원본 SHA256, 기준선과의 DOM 비교, 실제 여정·차단 사유, 재검증 이력이 들어 있다. `rawDirectory`와 각 `raw.filename`을 합치면 원본 파일 위치가 된다. 거대한 DOM과 PNG 자체는 넣지 않고 원본 경로·해시로 연결했다.

모든 관측의 기준 HEAD는 `9b5f7b0cd6a1ae3a1f626eea3ebf6a2d7b103884`다. 커밋 전 변경이므로 HEAD만으로 소스를 판단하지 않는다. JSON의 `productSourceManifests`에는 최종127·전수124·중단123의 제품 파일 경로와 SHA256 목록을 보존하며 각 결과의 `workingTreeApplied`, 적용 manifest SHA, 검증 파일 수를 유지한다.

| 실행 소스 | 실제 증거 범위 | 적용 manifest SHA256 |
| --- | --- | --- |
| 100파일 | 설정 24여정, 320px 좁은 화면 9상태 | `04ed587622095bca6b460557191085c57d1a734de42bc5a5a43397eda670f460` |
| 103파일 | 공개 50여정, 시작·라이브러리 14여정, 창작 여정 일부, forced-colors 6상태, 캐릭터 기본 GPU 진입 | `d074e59cc3693d4840c99e76de8d6609c4ac28cb5b7660f11268aeba82c7f23e` |
| 123파일 | 대표 시각 72상태, Generate 입력 유지·게시 등 수정 영향 여정 | `edcf2bbe3a79e18861d2e8ce2d96b956d8d986c997301ec9c34cd722141fbb1d` |
| 124파일 | 전체 Web 982관측, 명령 제공 상태 536관측, 독립 관리자 22상태·6여정, 레이어 실제 생성·undo/redo 및 안전 명령 재검증 | `a34a178f095a997a3e3a10f7b603198437582d4063cacb0dd33159ae50b94861` |
| 127파일 | 최종 소스 목록, 가이드 2여정, 포즈 GPU 실패 3경로×2, 포즈 기본 GPU 1진입, 모바일 도구 4명령 | `02428d6e0ffeab595ab30606b28a3a11f8db707c4b3bacd1feeb951a8ec9df64` |

124의 전수 관측이 끝난 뒤 추가된 127의 변경은 공개 사용법 문구와 native 포즈 진입의 GPU 가드다. 124 전체 결과를 127에서 모두 다시 실행한 것처럼 표시하지 않는다. 같은 ID·뷰포트를 재검증한 경우 최종 유효 결과 한 개를 선택하고 이전 실패·준비 오류는 `priorAttempts`로 보존한다. 123에서 중단한 250개 관측도 별도 이력이며 최종 982에 더하지 않는다.

### 화면 관측과 실제 조작의 결과

| 범위 | 실제 결과 | 성공으로 확장하지 않는 범위 |
| --- | --- | --- |
| 변경 전 전체 Web | 491 URL×2 =982. rendered886, auth-gate82, not-ready13, degraded1 | 경로 방문은 기능 실행이 아니다. |
| 변경 후 전체 Web, 124 | 491 URL×2 =982. 원래 readiness 분류는 rendered888, auth-gate82, not-ready12. PNG982·JSON982 | rendered 중 6개 포즈 화면에는 기존 GPU 생성 오류가 있어 `rendered-with-runtime-errors`로 별도 기록한다. |
| 캐릭터 GPU 복구 | 위 not-ready12 모두 실제 그래픽 조건·재시도·원고 복귀 안내가 보인다. 기존 readiness 값은 바꾸지 않고 `graphics-fallback`을 추가 | 정상 3D 렌더로 세지 않는다. 별도 E20 여정에서 재시도·Tab·복귀를 조작했다. |
| 독립 관리자 | 11상태×2 =22 모두 명시401 게스트 gate. 실제 11href·현재 항목·3그룹 기본 펼침 및 132회 열기·닫기, 페이지 오류0 | 실제 관리자 신원·역할·데이터 권한 성공은 미검증이다. |
| 관리자 여정 | 6개 중 4pass·2partial, 실제54동작. 11목적지 이동·키보드 그룹 이동·실패 재시도 | 401은 11경로, 403/503/invalid identity는 공통 quality 경계에서만 확인했다. 모든 경로×모든 실패 조합을 실행하지 않았다. |
| 창작 여정 | 20시나리오×2 =40 중 34pass·6blocked, 실제270동작 | GPU-disabled의 3D 공정 E14/E15 4건, 기본 화면에 노출되지 않는 legacy 시작 안내 E19 2건은 blocked다. |
| 시작·라이브러리 | 7시나리오×2 =14 모두 pass, 실제86동작 | 로컬 QA 원고만 생성·수정·복구·삭제했다. 실사용자·서버 원고 변경 증거가 아니다. |
| 공개 화면 | 25시나리오×2 =50 중 42pass·8partial, 실제222동작 | Discover 6건은 idle 서버 보강 POST를 차단했고, 기술 소개의 영어 locale 2건은 별도 렌더를 확인하지 않았다. |
| 설정 | 12해시×2 =24 모두 pass, 실제48동작. 5탭·관련 고급 접기·검색·재진입 확인 | 실계정 삭제·메일·제공자 인증 성공은 실행하지 않았다. |
| 최종 공개 가이드 | S08×2 모두 pass, 실제14동작. 공개 도구 메뉴로 찾아가 따라하기를 펼쳐 새 레이어 버튼 안내·`Ctrl+Alt+G`와 구형 표기 제거를 확인 | 한국어 가이드 표시 증거다. 클리핑 처리 실행·영어 화면 렌더와 구분한다. |

전체 Web 관측에는 가로 넘침0·보이는 깨진 이미지0·탐색 실패0·비 API HTTP 실패0이 기록됐다. 보이는 이미지의 로딩 대기 여부는 각 행에 따로 남겼으므로 skeleton이나 대기 중 이미지를 결과 이미지 완료로 세지 않는다. `requestfailed` 1,743건은 모두 `net::ERR_ABORTED`이며 기준선도 1,793건이 같은 사유였다. 오디오 playlist, lazy 모듈, API 읽기 중단 등이 포함되므로 요청 중단과 HTTP 실패·페이지 예외를 한 수치로 합치지 않는다.

### 확인한 실제 결과와 상태 보존

창작 작업대는 실제 포인터 획 후 합성 canvas의 픽셀 digest 변화, 선택 레이어의 RGBA 썸네일, 실행 취소 후 원래 digest 복귀를 확인했다. 레이어 선택·불투명도·표시·순서, PNG 다운로드, 캐릭터 시트 초안, 시나리오 네 모듈과 단일 장면 수정, JSON 다운로드와 새 사본으로 불러오기, MotionEpisode 전달을 각각 기록했다. 외부 제공자의 실제 이미지 생성 성공으로 표현하지 않는다.

`/studio/generate`의 view 전환은 상위 RouteStage 재마운트로 입력이 초기화되던 실제 결함을 수정한 뒤 같은 입력·Home/End·선택 탭·초점 assertion으로 재검증했다. 게시 사전검사는 검색의 도움말 행 대신 실제 파일 메뉴로 진입하여 8개 대상·검사·AI 고지·JSON 다운로드를 확인했다. 제작 역할은 현재 mount의 상태이고 공정은 저장되는 기존 계약이므로, 새로고침 전 `art/line-art`와 이후 게스트 `producer/line-art`를 각각 확인했다.

원고 목록에서는 빈 이름 검증, Enter 이름 저장, 새로고침 유지, 보관·복원, 휴지통·삭제 취소와 QA 메타데이터의 확정 삭제, 검색·첫 결과 초점·검색어 지우기·정렬을 실행했다. 저장소 읽기를 차단한 상태에서는 오류와 재시도 후 안내 유지도 확인했다.

### 268명령의 제공 상태와 실제 실행

268개 정본 이름을 desktop·mobile에서 각각 검색하여 **536개 모두 고유 이름 결과**를 관측했다. 내부 ID로 대신 찾은 경우는0이다. 현재 문서·선택 상태의 바인딩과 비활성 사유를 명령별로 저장했다.

| 화면 | 직접 실행 제공 | 도움말 제공 | 비활성·사용 불가 | 합계 |
| --- | ---: | ---: | ---: | ---: |
| desktop | 141 | 107 | 20 | 268 |
| mobile | 132 | 115 | 21 | 268 |

이 표는 실행 결과 수가 아니다. 별도의 안전 조작에서 **18개 고유 명령 ID**의 실제 상태 변화를 확인했다. 도구 4개, 확대 도구 1개와 배율 명령 3개, 화면 밀도 3개·캔버스만 보기, 색각 모드 4개·원본 복귀, desktop 눈금자다. 지원 조합 10개 그룹 중9개 pass이며 phone 눈금자는 기존 `hidden lg:block` 계약으로 blocked다. 색각 CSS 적용은 실제 출력 픽셀 변환 성공과 구분한다.

데스크톱 다이얼의 선화 그룹 생성과 모바일 공개 `+새 레이어` 버튼은 native action으로 별도 확인했다. 생성한 그룹의 고유 이름·선택 ID, undo 후 그룹 제거, redo 후 같은 ID 복원을 확인했다. 모바일은 다이얼 host가 없어 해당 진입을 blocked로 남기고 공개 버튼의 성공만 기록했다. 이 두 경로를 카탈로그 `layer.new-raster` 실행 성공으로 합치지 않는다. 실제 바인딩이 없는 `⌘⇧N`은 활성 keymap에서 제거했고, 공개 사용법에서도 그 안내를 지웠다.

### GPU 가드의 실패·성공 경로

124 전수에서 `/studio/canvas/poser`, `/studio/remix/visual-audit/poser`, `/studio/work/visual-audit/poser`의 두 뷰포트에 `THREE.WebGLRenderer: Error creating WebGL context.`가 남았다. 기준선에도 있었던 오류이며 원래 readiness가 rendered로 분류해도 정상 3D 성공으로 바꾸지 않았다. 127의 가드 보완 후 동일3경로×2를 따로 방문해 실제 이유·재시도·Tab 이동·기존 문서 canvas 복귀와 페이지 오류0을 확인했다. 전체982 원본 오류를 삭제하지 않고 이 여섯 경로의 후속 결과를 연결했다.

GPU를 강제로 허용하거나 차단하는 플래그가 없는 별도 Chrome에서도 두 진입을 확인했다. 기존 캐릭터 `/studio/character`는 103에서, 변경한 native `/studio/canvas/poser`는 127에서 실행했다. 두 경우 모두 `/vrm/sample.vrm` 200 응답, 실제 크기가 양수인 WebGL2 canvas, 로드된 루미 모델 PNG와 사람이 판독한 기록이 있다. 127 native canvas는 backing460×666, context lost=false, GL error=0이며 포즈 추가 버튼도 활성이다. 실제 포즈 추가·생성·내보내기·전체 저장 문서 복원을 실행한 증거는 아니다.

native 포즈의 첫 positive 실행은 캐릭터 작업대 전용 wrapper를 요구한 감사 selector 때문에 `incomplete-entry`였으나 PNG에는 모델이 보였다. 실제 native dialog와 이름 있는 3D group으로 관측 위치를 고쳐 다시 확인했으며, 첫 실패 보고서와 PNG를 그대로 보존했다. 보존하지 않는 framebuffer에서 `readPixels`가0인 값도 바꾸지 않고 실제 canvas PNG와 함께 해석한다.

## 7. 시각 복잡도·접근성 비교

최종 유효 대표 시각 상태는 **87개**다. 123의 12영역×desktop/mobile×light/dark/contrast =72개, 100의 create/studio/learn×320px×3테마 =9개, 103의 같은3영역×2폭 forced-colors =6개다. 창작 대표18개는72 안에 이미 들어 있으므로 다시 더하지 않는다. 공통 그림의 다른 셀 침범·찌그러짐은 wrapper/viewport/atlas의 실제 좌표와 PNG로 확인했다.

87개 모두 axe 위반0·가로 넘침0·atlas geometry 문제0이다. 원본 `small44`에는 시나리오 contrast의 desktop1/mobile4, 총5개가 남는다. 이는 네 개의 보조 file input이 border로4×4 CSS box를 가지지만 `clip-path: inset(50%)`와 overflow clip으로 칠해지는 면적이 없는 항목이다. 원본 수치를0으로 덮지 않았으며 실제 터치 버튼과 구분한 computed-style 근거를 JSON에 넣었다. 이 해석을 모든 숨김 요소에 일반화하지 않는다. 모바일 레이어의 실제44×44 생성 버튼·검색칸과 겹침 제거는 124 native 여정에서 별도로 확인했다.

아래 수치는 동일 light·한국어·게스트 fixture의 **기본 진입 첫 viewport 본문**이다. desktop1440×900, mobile375×812이며 앞 값이 기준선, 뒤 값이124다. 조작 수는 버튼·링크·입력·탭 등 보이는 제어의 수이고 클릭 깊이와 다르다.

| 기본 진입 | desktop 단어 | mobile 단어 | desktop 조작 | mobile 조작 |
| --- | ---: | ---: | ---: | ---: |
| `/create` | 112→35 | 40→28 | 13→13 | 5→11 |
| `/studio` | 134→99 | 78→72 | 24→19 | 14→13 |
| `/discover` | 83→60 | 57→46 | 17→19 | 15→15 |
| `/market` | 82→82 | 48→42 | 19→19 | 20→17 |
| `/reviews` | 92→63 | 57→30 | 20→14 | 16→11 |
| `/learn` | 117→53 | 69→50 | 12→8 | 10→8 |
| `/research` | 132→135 | 80→72 | 21→22 | 14→15 |
| `/tech` | 186→144 | 68→55 | 13→10 | 9→6 |
| `/settings` | 94→94 | 46→46 | 13→13 | 8→8 |
| `/studio/generate` | 134→58 | 65→42 | 18→23 | 6→14 |
| `/studio/motion-webtoon` | 76→76 | 47→47 | 13→14 | 12→12 |

모든 화면·모든 제어가 줄었다고 일반화하지 않는다. create의 모바일 목적지 선택과 generate의 목적별 초기 화면처럼 텍스트는 줄고 직접 조작은 더 드러난 경우도 있다. 시나리오 작업대는 첫 화면 아래에 있으므로 이 기본 진입 표의 수치만으로 내부 작업대의 변화를 설명하지 않는다. 클릭 깊이는 S01에서 확인한 **create의 여섯 목적지 각각 한 번 클릭 이동** 범위만 증명한다.

## 8. 검증의 한계와 재현 기록

기준선 Web sweep은 같은 profile의 두 페이지가 로컬 저장소를 공유한다. 일부 문서에서 다른 탭 소유권 안내가 나와 편집기 밀도 비교에는 별도의 새 context·단일 페이지 관측을 사용했다. cold desktop 예제의 preview state=`empty`와 mobile의 `autosave`+실제SVG도 구분했다. 빈 preview나 skeleton을 실제 작품 이미지로 세지 않는다.

감사 도구의 준비 오류도 숨기지 않았다. 초기 F1 호스트·실제 canvas 초점, 모바일 포털 이동, 비동기 도크 준비, 작업 패널이 HUD를 가리는 상태, native 포즈의 서로 다른 wrapper를 실제 사용자 조건에 맞게 기다렸다. 클릭·명령 결과를 재시도하여 실패를 덮거나 assertion을 낮추지 않았다. 특히 모바일 명령에서 실행 전 상태는 canvas 초점 확인과 도크 준비 뒤 수집하며, 실제 모달이 열려 있을 때만 Escape로 닫는다. 원래 mobile fill의 숨은 desktop rail 관측은 성공 증거에서 제외했다.

legacy `StudioWorkflowAccess` 시작 안내는 현재 기본 desktop/immersive mobile에 노출되지 않아 해당 시각 개선을 철회했다. 숨겨진 DOM을 조작해 성공으로 만들지 않았다. Research의 Studio 전달함 소비 미연결, 외부 제공자 AI·결제·게시·메일·실계정 인증·관리자 쓰기·서버 동기화 성공, 실기기 오디오·웹캠 등은 이 격리 감사로 증명하지 않았다.

저장소 통합 검증도 실행 시점별로 보존한다. 123 통합69 test files/796tests와 127 추가9files/91tests가 각각 pass이며, 파일 경로별 최신 결과로 중복 제거하면76files/877cases다. 이는127에서 단 한 번에 전체를 실행한 숫자가 아니다. 감사 helper는 Node `--test`의5파일17tests로 Vitest와 별도다. 124까지 확인한 Web34,682파일·API3프로그램 전체 타입 진단0, production build·postbuild·CSP·bundle 구조 gate pass는 해당 로그/해시로 연결했다. 이후 통합 게이트 기록과 분리한다. 성능 reference telemetry15항목 초과와 현재 CWV 미측정 한계는 남아 있으며, ratchet27within/5improved/0regressed만 확인했다.

최종127 추가 검증과 파일 해시 확인 후 소유 Chrome0, Web Vite5291·독립 Admin5292 리스너0을 확인했다. 제품 소스·배포·CI는 이 감사 runner가 수정하지 않는다.

대표 원본 위치는 다음과 같다. 각 디렉터리의 source manifest·driver SHA는 영구 JSON에 연결되어 있다.

| 원본 | 경로 |
| --- | --- |
| 변경 전982 | `/private/tmp/toon-visual-clarity-baseline` |
| 변경 후124의982 | `/private/tmp/toon-visual-clarity-final-verified` |
| 명령536 | `/private/tmp/toon-visual-clarity-command-current` |
| 독립 관리자22/6 | `/private/tmp/toon-visual-clarity-admin-final`, `/private/tmp/toon-visual-clarity-admin-journeys-final` |
| 실제 native 레이어 | `/private/tmp/toon-visual-clarity-native-layer-desktop-ready-verified`, `/private/tmp/toon-visual-clarity-native-layer-verified` |
| 127가이드/포즈복구 | `/private/tmp/toon-visual-clarity-guide-final`, `/private/tmp/toon-visual-clarity-poser-recovery-final` |
| 기본GPU 실제 모델 | `/private/tmp/toon-visual-clarity-character-graphics-positive`, `/private/tmp/toon-visual-clarity-poser-graphics-verified` |

추가 재현은 필요한 범위만 선택한다. 원본 출력 디렉터리를 재사용하지 않고 별도 경로와 해당 제품 manifest를 지정한다.

```bash
# 독립 관리자 상태: 별도 Admin Vite5292가 필요하다.
AUDIT_STATE_APP=admin AUDIT_INVENTORY=docs/design/experience-source-coverage.json \
AUDIT_SOURCE_MANIFEST=/private/tmp/toon-visual-clarity-applied.json \
node scripts/audit-experience-states.mjs

# 공개 사용법의 실제 표시2건
AUDIT_CASES=S08 node scripts/audit-start-library-journeys.mjs

# native 포즈3경로×두폭의 GPU 실패 복구
AUDIT_CASES=E20 \
AUDIT_GPU_ROUTES=/studio/canvas/poser,/studio/remix/visual-audit/poser,/studio/work/visual-audit/poser \
node scripts/audit-creator-experience-journeys.mjs

# GPU 강제 플래그 없는 실제 native 모델 초기 진입
AUDIT_GRAPHICS_ROUTE=/studio/canvas/poser node scripts/audit-character-graphics-entry.mjs
```


## 9. 최신 main 통합 검증 — 2026-12-09 KST

제품과 감사 자료를 정상 커밋한 뒤 최신 main `be9769d8c37fa4a43be718fac48f5484d5fac7d1`의 6개 PR·24개 파일을 정상 merge했다. 통합 검증 커밋은 `f7c92b8154473244426b3cee126c026a011c9d4d`다. upstream과 제품 127파일의 경로 교집합은 없었고, 제품 127개 파일은 기존 `02428d6e…` manifest와 모두 일치했다.

| 최종 통합 검증 | 실제 결과 |
| --- | --- |
| 정상 `git push`의 pre-push 하네스 | 구조·문서·경계·소스 크기·eager graph·lint·시크릿 검사 통과. 훅을 우회하지 않았다. |
| 전체 Web·API 타입 | Web **34,688/34,688개·진단 0**, API 3개 TypeScript 프로그램 통과 |
| 관리자 타입 | 독립 Admin TypeScript 프로그램 통과 |
| pre-push 변경 단위 테스트 | **10파일·84개 통과** |
| 최신 main 접점 단위 테스트 | **8파일·232개 통과**, 실패·pending 0 |
| production build | `pnpm run build:bundle` 통과, build metadata의 SHA가 통합 커밋과 일치 |
| postbuild·CSP·번들 경계 | 라이선스 고지·정적 CSP·Studio 번들 구조 검사 통과 |
| native 레이어 실제 조작 | desktop 다이얼과 phone 공개 새 레이어 버튼에서 생성·활성 선택·undo 제거·redo의 같은 ID 복원 및 패널 복귀 확인. 유효 두 뷰포트의 pageerror 0 |

첫 desktop 시도는 개발 서버의 cold 변환 상태에서 편집기 준비 30초를 넘겨 native action 전에 멈췄다. 그 시도의 PNG·실패 결과와 같은 실행의 mobile 성공을 그대로 보존했다. 실제 모듈의 읽기 요청으로 Vite 변환을 준비한 뒤 **driver와 assertion을 바꾸지 않고 desktop만 1회 재실행**했다. mobile 다이얼 미지원은 계속 blocked이며 공개 버튼의 성공으로 대체해 기록하지 않았다.

통합 소스의 등록 목록도 다시 수집했다. 라우트·탐색·Admin·설정·명령·기능 그래프의 10개 권위 목록이 이전과 모두 같으며 **491 URL·268명령**을 유지한다. import 도달 모듈은 최신 main helper가 포함되어 **11,827개**, 필수 모듈은 53개다. 원래 전수 982개·시각 87개·단위 877개 집계는 각 실행 소스를 그대로 유지하고, 이 절의 84개·232개를 단순 합산하지 않는다.

최종 번들 구조는 통과했으며 기존 비차단 size/request 관측 15개와 현재 CWV 미측정 한계는 유지된다. 검증 도중 변경된 main 때문에 중단한 이전 127 타입 시도는 완료 증거에 포함하지 않았다. 본 절의 전체 검사는 합쳐진 커밋에서 새로 완료했다.

세부 명령·시간·로그 SHA256, 전체 타입 fingerprint, 빌드 metadata, 재수집 요약, 첫 준비 실패와 후속 native 결과는 `experience-verification-results.json`의 `repositoryGates.finalIntegration`에 보존한다. 운영 배포는 최종 main의 필수 CI와 배포 무결성 조건을 별도로 충족해야 한다.
