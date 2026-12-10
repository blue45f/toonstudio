# 시각 창작·대화·그룹 공유 통합

- 상태: migration
- 기준일: 2026-12-10
- 최초 코드 대조 기준: `870b574896c296ad09012ff099d083c00e500c72`
- 교실 대화·캐릭터 이미지·그룹 첨부 통합 확인: `24e9c52747ff507f8eac2e60d589830a9384f46c`
- 후속 화면 검증 및 보드 원고 도구의 기준 main: `755d90fb91749cf79ebdd43f6960a23109dfc381`
- 구현 경로: 쉬운 웹툰 제작실, 캐릭터 대화, 내 소재, 회원 카페
- 이 문서는 구현·검증 범위를 구분하며 운영 배포 완료를 뜻하지 않는다.

## 확인 근거

공식 [2026 공모전](https://c-contest.tooning.io/)은 캐릭터 AI·매직·에디터·보드 네 도구와 결과물 전달 흐름을 설명한다.
공식 [캐릭터 AI 소개](https://toonsquare.imweb.me/158)는 다중 캐릭터 대화, 요약, 낭독, 사용자 캐릭터 설정, 학교용 모니터링을 안내한다.
공모전에 연결된 [기본 교안](https://docs.google.com/presentation/d/1CRubnIhdKGVrc-X-4UWLLm8hjKeJdrES4R5FZ2n6Iws/htmlpresent)을 기능 조사에 참고했다.

현재 세션에서 REA 전용 MCP는 노출되지 않아 공식 `rea-agents@7.0.0` CLI로 공개 JavaScript를 정적 분석했다. 비로그인 첫 HTML과 직접 연결된 같은 출처 JavaScript 세 개(합계 140,255바이트)를 정상 HTTP로 수집했다. 세 파일 전체 분석은 파일당 20초 제한에 걸려 `provider_timeout`, exit 1로 끝났고, `main.caa3edf3bf5b37ac.js` 한 파일을 선택한 두 번째 실행은 exit 0으로 완료됐다.

성공한 범위는 24,052바이트·AST 노드 5,317개·파싱 실패 0개이며, coverage는 `partial`이다. 이 제한된 결과에서 기능별 라우트나 제품 API 계약을 새로 검증하지 못했다. 원문 번들과 전체 분석 JSON은 저장소에 포함하지 않는다. 기능 대조는 공식 공개 문서와 ToonStudio의 실제 source/tests를 근거로 한다.

최초 조사 때 Mac 연결은 Desktop Commander 월간 한도로, 브라우저 확인은 renderer 오류와 실행기 Chromium 본체 누락으로 막혔다. Playwright의 공식 다운로드도 HTTP 403으로 실패했다. 후속 작업에서 Mac 연결이 복구되어 설치된 Chrome과 로컬 PostgreSQL 17을 사용했다. REA CLI로 투닝 플러스 공개 홈의 스토리즈·3D 스튜디오·에디터 진입 안내를 확인했다. 스토리즈 진입 시도는 시간 제한으로 끝났고 인증된 내부 화면을 확인하지 못했다. 공개 안내와 자체 구현의 검증을 구분한다.

REA 명령은 `rea-agents analyze-javascript-application <수집한 로컬 디렉터리> --artifact-format directory --source-path main.caa3edf3bf5b37ac.js --semantic-analysis structure-only --max-heap-mb 128 --analysis-timeout-ms 30000 --detail summary --evidence_output <존재하지 않는 새 출력 경로> --no-retain --json`이다. 대상 코드는 실행하지 않았다.

| 수집한 공개 URL | 바이트 | SHA-256 |
| --- | ---: | --- |
| https://tooning.io/ | 119,488 | `32b6983b3ead1ee618826c50e5e56f43b49e65f8e0f88a062a250b324a2b47fe` |
| https://tooning.io/polyfills.0487bea582797fee.js | 78,475 | `24647dc8a4a8d71481b3e67fe2f8c334e89c8443e234e8d5de7eaf5b9492f7e8` |
| https://tooning.io/scripts.90536e9eea4ba13a.js | 37,728 | `945fc540f2d3624a2db5036466f99688e9b7698187b1000283b01b435d787d02` |
| https://tooning.io/main.caa3edf3bf5b37ac.js | 24,052 | `352746c251bd64849a60d517765a603f06709d8e15d7cbebb96124b79ea5e9aa` |

## 구현 범위

| 영역 | 기존 동작 | 이번 변경 |
| --- | --- | --- |
| 쉬운 만화 | 표정·포즈·캐릭터 외형·컷·배경·말풍선·효과·PNG/JSON | 계정별 작품 보관함, 자동저장·복원, 제목·폴더, 복제, 검증 JSON 가져오기, undo/redo, 컷별 PDF 출력 |
| 원고 보존 | 작은 포맷 전환 시 초과 컷 제거 가능 | 컷이 초과하면 전환 거절, 원문 보존, 저장 실패·SPA 이동 후 계정별 복구 초안 |
| 캐릭터 대화 | 단일 캐릭터, 기기 대화 저장, BYOK, 낭독 | 최대 네 명의 순차 응답, 화자·수신자 보존, 중단·부분 실패 재시도, 선택 요약·Markdown, 생성 중 장면 초안 대기 및 수락 후 소비 |
| AI 이미지 | 내 소재 생성·저장·캔버스 삽입 | 내 소재 카드에서 그룹 보드 초안 준비 |
| 그룹 공유 | 회원 카페의 실제 게시물·댓글·좋아요·권한·초대 API | 작품·선택 대화·이미지 → 공유 준비 → 그룹 선택 → 명시 가져오기 → 기존 게시 API |
| 계정 경계 | 네이티브 인증 세대 및 기존 저장 authority | 비동기 계정 변경·화면 이탈 fence, 공유 초안 계정 격리, 기존 보드 원고 덮어쓰기 차단 |

새 화면은 `/community/share`이며 기존 제작·대화·소재 카드 버튼에서 실제 연결한다.
공유 준비 단계는 로컬 초안만 만들며 다른 사용자에게 자동 게시하지 않는다.
작성 중인 글이나 복원 대기 원고가 있으면 창작 초안 가져오기를 막고 기존 원고를 남긴다. 공유 준비에서 고친 제목·본문·이미지 선택은 그룹을 바꿔도 유지한다. 실제로 가져온 공유 초안을 게시한 경우에만 해당 원본 초안을 정리한다. 제출 대기 중 새로 작성한 내용은 그대로 남긴다.

## 저장·공유 계약

- 쉬운 만화는 기존 Studio 로컬 데이터베이스 authority를 사용한다. 서버 다중 기기 동기화라고 표시하지 않는다.
- 편집 중 복구 초안은 계정별 sessionStorage에 검증 후 보존한다. SQLite 저장이 확인되면 해당 저장 세대의 초안만 정리한다. sessionStorage가 차단되면 같은 탭의 메모리와 페이지 종료 경고를 사용하며, 브라우저 강제 종료에도 내구 저장이 완료된 것으로 표시하지 않는다.
- PDF는 기존 라이터를 동적으로 불러 한 컷을 한 페이지로 출력한다. 계정 변경·화면 이탈·렌더 실패를 검사하며 일부 컷만 담은 결과를 성공 처리하지 않는다.
- 그룹 대화의 낭독은 메시지별 인물 음성 설정을 사용한다. 자동 낭독은 그룹의 마지막 응답에 적용하며 모든 인물의 연속 자동 낭독을 구현했다고 표시하지 않는다.
- 기존 `toonstudio.easy-comic` JSON을 검증해 새 작품 ID로 가져온다. 알 수 없는 필드·부적절한 참조·잘못된 enum은 거절한다.
- 공유 초안은 같은 탭의 sessionStorage에 계정별로 보관한다. URL에는 무작위 ID만 넣으며 본문·이미지는 넣지 않는다.
- 공유 초안 상한은 제목 100자·본문 10,000자다. 게시 API의 실제 한도는 제목 2–80자·본문 2–1,200자다.
- 초과 원문은 자동으로 자르지 않는다. 공유 준비에서 사용자가 게시 범위를 고른다.
- 이미지는 기존 계약을 재사용한다. 최대 세 장, 장당 2MiB, PNG/JPEG/WebP data URL만 게시한다.
- 이미지 카드와 만화 결과는 첨부용 축소본으로 공유하며 원본 자산을 수정하지 않는다.
- 일반 게시글의 공개 링크 정책과 비공개 그룹 권한은 기존 서버 정책을 유지한다.
- AI 요약은 사용자가 선택한 메시지와 구성한 AI 연결을 사용한다. 학생의 비공개 대화를 교사에게 자동 전송하는 경로는 추가하지 않는다.

## 후속 통합 — current와 migration

[PR #3476](https://github.com/blue45f/toonstudio/pull/3476)과 [PR #3478](https://github.com/blue45f/toonstudio/pull/3478)은 별도 통합 작업으로 main에 들어갔다. 병합 커밋은 각각 `603233d8c0f93fb6b2bc959835a972b547dd636b`, `498d1f78a3d018112fd5f56d80c3ba25a8b6df00`이다. 아래 표에서 current는 소스와 실행을 확인한 범위이며, 운영 활성화는 별도다.

| 동선 | 구현과 제한 | 확인 지점 |
| --- | --- | --- |
| 캐릭터 대화 → 메시지 선택 → 교실로 제출 | 학생이 반·제목·사본을 확인하고 동의해야 전송한다. 최대 50개, 전체 24,000 UTF-16 단위다. 초과 원문은 자르지 않는다. | `CharacterConversationTools`, `EducationConversationShareDialog`, `@toonstudio/contracts/classroom-conversation` |
| 교실 → 선택한 대화 검토·철회 | 현재 담당 교사·기관 관리자가 승인 또는 사유와 함께 반려한다. 제출자는 사본을 철회할 수 있다. 서버 사본의 본문·제목·검토값을 제거하되 철회 사실은 보존한다. 반 재가입·역할 변경 시 예전 동의는 다시 활성화되지 않는다. | `EducationConversationSection`, `EducationConversationService`, `education-conversation.store.ts` |
| 일반 이미지 레이어 → 표정·포즈·의상 → 미리보기 → 적용 | 연결한 이미지 편집 서비스와 기존 편집 엔진을 쓴다. 다른 비율의 결과는 잘라내지 않고 원본 픽셀 크기에 투명 여백으로 맞춘다. 적용 시 원본은 잠긴 숨김 레이어로 둔다. 문서·선택·계정·AI 설정이 바뀌면 이전 결과의 적용을 차단한다. VRM 의상 변경과는 구분한다. | `StudioCuttoonEditorCanvasColumn`, `StudioCharacterQuickControls`, `character-image-edit-plan.ts` |
| 회원 카페 → 글 작성 → 영상·문서 첨부 | 합계 3개까지. MP4/WebM 16 MiB, PDF 4 MiB, UTF-8 TXT/MD 1 MiB가 각 파일 상한이다. 서버 저장소 설정이 더 작을 수 있다. 미게시 첨부는 24시간 뒤 만료되며, 재시도 또는 첨부 제거 중에도 원고를 보존한다. | `CommunityAttachmentComposer`, `useCommunityUploads`, `CommunityAttachmentController` |
| 게시물 → 영상·문서 열기 | 게시글과 결합된 파일만 읽는다. 비공개 그룹 접근 권한을 저장소 읽기 전후에 다시 확인한다. 무음 영상 미리보기와 원본 다운로드를 제공하며 원본 오디오는 다운로드 후 재생한다. | `CommunityPostAttachments`, `CommunityAttachmentService`, `community-post-create.ts` |
| 공유할 내용 고르기 → 작품 소개 양식 추가 → 본문 TXT 저장 | 주제·장르·줄거리·창작 동기·AI 활용 과정을 선택적으로 덧붙인다. 빈 양식은 원문 그대로 되돌린다. 입력한 양식은 자동으로 지우지 않는다. UTF-8 파일에는 현재 본문만 들어간다. 1,200자를 넘는 본문은 먼저 저장하고, 짧은 소개를 작성기에 가져와 필요할 때 TXT를 직접 첨부한다. | `FanCafeIncomingDraft`, `BoardManuscriptTools` |
| 게시 성공 → 보드 글 링크 복사 | 게시물 주소만 제공한다. 초대 코드, 공유 초안 ID, 제목, 파일 URL을 포함하지 않는다. 복사가 차단되면 직접 선택할 수 있는 읽기 전용 주소를 표시한다. 링크는 열람 권한을 부여하지 않는다. | `CreationSharePage`, `BoardPostLink`, `CafeDetailPage` |

교사는 제목이 같은 제출물을 목록과 상세의 학생 식별자로 구분한다. 다음 페이지 조회 중 교사 권한을 잃으면 기존 사본·사유·커서를 지우고 변경된 권한으로 첫 페이지부터 읽는다. 검토를 마치면 목록에 메시지 본문을 남기지 않는다. 회원 카페 상세에서도 쿠키 인증의 계정이나 그룹 경로가 바뀌면 이전 회원 상태와 글을 지우고 다시 요청한다.

### 운영 전환 조건

- `0163_classroom_conversations.sql`과 `0164_community_post_attachments.sql`은 추가형 테이블·인덱스와 RLS를 등록한다. 기존 migration runner의 보호 테이블 계약에서 API 역할만 읽기·삽입과 허용 열 수정 권한을 받는다. 객체별 인가는 API와 저장소 쿼리에서 시행한다. 두 테이블 모두 API 준비 상태 검사에 포함되므로 DB와 권한을 먼저 검증한다.
- `COMMUNITY_ATTACHMENTS_ENABLED=true`, purpose-routed 비공개 저장소와 Cloudflare R2 export 버킷이 필요하다. 전용 경로는 `community-attachments/<UUID>/<SHA256>`이다. 실제 운영 버킷 설정·쓰기·읽기·만료 청소는 이 문서의 로컬 결과로 입증하지 않는다. 설정이 준비되지 않으면 새 파일 첨부 기능을 사용할 수 없다.
- 운영 반영은 저장소 상시 승인과 정확한 main SHA의 필수 CI, 기존 정상 배포 식별자 및 복구 가능성을 확인한 뒤 진행한다. 실패 시 API·웹을 직전 정상 이미지·정적 빌드로 되돌리고 신규 테이블·첨부 원본은 보존한다. 이 검증에서는 운영 데이터 변경과 배포를 실행하지 않았다.

### 실제 실행을 확인한 범위

- `pnpm exec vitest run … --maxWorkers=1`으로 31파일 509건, 이후 보드 7파일 35건 통과. 겹치는 한 파일은 마지막 실행으로 교체해 합계 37파일 **539건**이다. 아래 DB 검사는 별도다.
- Mac Chrome에서 교실 30, 이미지 편집 42, 보드 30개 화면 상태(각 6조건, 총 **102개**)가 통과했다. 각 영역에서 측정한 가로 넘침 0px, axe 위반 0건이다. 이미지의 axe 대비 미판정 3개 화면은 실제 렌더 픽셀로 확인했다(최저 16.02:1). 영상 자막 미판정 6개는 오디오 트랙이 없는 합성 WebM에 한해 원본 해시·재생 중 음소거·다운로드 안내로 별도 판정했다. 오디오가 있는 사용자 영상에는 이 판정을 적용할 수 없다.
- 보드에서 첫 업로드를 의도적으로 503으로 실패시킨 뒤 원고 보존과 재시도를 확인했다. PDF 등 모든 형식을 실제로 올린 것은 아니다. 검증한 첨부는 Markdown과 무음 WebM이며, 모두 다운로드한 바이트와 원본의 SHA-256이 일치했다. 소개를 추가하고 TXT로 저장한 뒤 UTF-8로 다시 읽은 본문이 일치했다. 클립보드는 대역으로 게시물 주소 문자열만 검사했다.
- 이미지 편집은 가로 결과(270×180)를 세로 원본(180×270)에 맞춘 투명 여백, 원본 백업 한 장, 설정과 프로젝트 직렬화 복원, 중복 클릭·중단·계정 전환을 확인했다. 교실은 선택 동의, 승인, 사유를 포함한 반려, 철회, 인증 변경을 확인했다. 개별 화면 상태는 서로 다른 기능 수가 아니다.

- 임시 PostgreSQL 17에 빈 DB bootstrap과 새 migration을 적용했다. 첫 DB 통합 검사 17개가 통과했다. 권한 변화·단독 restrictive 정책·최소 열 잠금 권한 사례를 추가한 뒤 재실행에서 **교실 17개 + 첨부 5개 = 22개**가 통과했다. 두 실행의 건수는 합산하지 않는다. R2는 메모리 대역을 사용했다.
- API 전체 `pnpm --filter @webtoon-nest/api run typecheck`를 통과했다. 웹 전체 타입 검사는 Mac의 스왑 사용량이 24 GiB를 넘은 시점에 중단했다. API 통과를 웹 전체 통과로 간주하지 않는다.
- 세 브라우저 검사는 저장소 루트에서 의존성 설치 후 `node scripts/classroom-conversation-browser.mjs`, `node scripts/character-image-edit-browser.mjs`, `node scripts/community-attachments-browser.mjs`로 각각 실행한다. 로컬 Chrome 사용 시 `CHROME_EXECUTABLE_PATH`에 실행 파일을 지정한다. CI는 `.github/workflows/story-authoring.yml`에서 세 검사를 직렬 실행한다. 각 기본 실행은 1440×900·375×812와 밝은·어두운·고대비 테마 6조건이다. HTTP는 검증용 응답이고 외부 AI 요청은 고정 PNG로 대체한다. 전체 Studio 저장·Undo, 실제 AI 생성 품질, 운영 API나 R2의 결과로 해석하지 않는다.

## 남아 있는 범위 — target

아래 항목은 이번 변경으로 완료했다고 볼 수 없다.

- 운영 비공개 버킷 연동, 실제 음성 포함 동영상의 자막과 대체 설명, 보드 레이아웃·활동 기록·내보내기 범위 대조
- 학생 계정 일괄 발급·비밀번호 관리, 크레딧 배분, 수업 환경과 AI 이용 사전 승인·필터 정책. 선택한 사본에 대한 검토 기능을 학생의 전체 비공개 대화 수집으로 확장하지 않는다.
- 공개 문서만으로 확인되지 않은 최신 베타 글쓰기·타자·리딩·퀴즈의 실제 기능
- 일반 Studio 실제 문서의 Undo·기기 저장·재실행 후 원본 및 편집 결과 확인
- 실제 공급자를 통한 이미지·대화 품질 및 제품 간 동일 결과 검증
- 최신 로그인 화면, 요금제별 제한, 모든 출력 형식의 실사용 확인

기존 쉬운 만화의 SVG 캐릭터 편집은 실제 렌더링을 바꾸지만 일반 이미지 퀵바와 동일한 구현이 아니다.

## 이전 단계 검증 및 인계 — 2026-12-10 최초 구현 기록

최초 구현 [PR #3429](https://github.com/blue45f/toonstudio/pull/3429)은 별도 통합 작업에서 main에 병합됐다. 병합 커밋은 `6781577a12c9df7495e684c877ea765c810207d3`이다. 병합 사실 자체를 CI 통과나 운영 배포 완료의 근거로 사용하지 않는다.

후속 보완 [PR #3438](https://github.com/blue45f/toonstudio/pull/3438)도 별도 통합 작업에서 main에 병합됐다. 구현 커밋은 `beb9db019ab88edad66255786952387f5b6ea516`, 병합 커밋은 `12364011d1ab963ca11c7c81e67e3c8fe9981404`, 구현 기준 main은 `f474293fcc0313ec67c10c953d9df12cec08920c`이다. 기존 main의 필수 테스트 목록을 유지하며 회귀 검사 19개 파일을 추가했다. 두 PR 모두 병합 후의 필수 CI·실제 화면·운영 배포를 별도로 확인해야 한다.

### 실제 실행한 검사

Vitest는 매 실행 `--maxWorkers 1`로 제한했다. 아래 실행에는 겹치는 테스트가 있으므로 전체 고유 테스트 건수로 합산하지 않는다.

| 실행 범위 | 결과 |
| --- | --- |
| 간편 만화 library/controller/Page/retry/PDF helper/PDF button/recovery, 7파일 | 42개 통과 |
| 캐릭터 engine/prompt/quota/owner scope/group store/conversation/generation, 7파일 | 42개 통과 |
| 캐릭터 기존 음성 낭독·장면 선택·새 장면 대기·선택 공유 도구, 4파일 | 38개 통과 |
| 최종 recovery 9건 포함 controller/retry/기존 chat store/IDB 이관/캐릭터 대화 페이지, 6파일 | 42개 통과 |
| 공유 페이지·incoming draft·게시 중 원고 보존, 3파일 | 22개 통과 |
| 소재 카드 공유 | 15개 통과 |
| 공유 초안 입력·보관 계약 | 7개 통과 |
| 변경 TypeScript 53파일 ESLint | import 순서·Hook 의존성 수정 후 오류·경고 0개 |
| 변경 소스·문서 Secretlint | 통과 |
| 하네스 무결성·lockfile importer 무결성 | 통과, importer 21개 확인 |
| `node --test scripts/run-core-vitest.test.mjs` | 6개 통과 |
| source-file-size·naming-hygiene·studio-eager-graph | 통과, 새 정적 금지 도메인 진입 없음 |
| `git diff --check` | 통과 |

검사 과정에서 공유 입력의 접근성 이름 충돌, 공유 버튼과 채팅 전송 버튼 이름 충돌을 수정했다. 기존 테스트의 AI 엔진 mock은 실제 `useMemo` 엔진 수명과 같게 고정했으며 assertion이나 테스트를 삭제하지 않았다. 독립 코드 검토에서 원고 복제·복구·게시·장면 전송 경계를 대조했다.

### 완료하지 못한 필수 검사

- `harness:verify` 전체: 실행기 자동 의존성 설치 및 lint 프로세스의 메모리 종료로 완료하지 못했다. 개별 lint·테스트 통과를 전체 하네스 통과로 바꾸지 않는다.
- 53개 파일과 전이 의존성의 타입 검사: 저장소의 `typecheck-shards.mjs --changed-only`를 1,024MiB 및 1,536MiB 단일 워커로 실행했지만 두 경우 모두 프로그램·사전 검사에서 JavaScript heap 부족으로 종료했다. 의미 타입 검사 통과를 확인하지 못했다.
- production build와 실제 `check:studio-bundle`: 미완료. 정적 eager graph 통과와 별개의 항목이다.
- 데스크톱 1440×900 및 모바일 375×812: Chromium 실행 파일이 없고 공식 Playwright 다운로드가 HTTP 403으로 실패했다. 실제 화면 오버플로·대비·깨진 이미지·PDF 픽셀·실제 OPFS 재실행 검증은 미완료다.
- 필수 원격 `core`·`verify`: 2026-12-10 확인 시 구현 head `beb9db0`의 [CI 실행](https://github.com/blue45f/toonstudio/actions/runs/48396368105)은 lint·회귀·접근성·타입·build 작업 모두 대기 중이었다. 녹색 결과를 확인하지 못했으며 배포할 정확한 main SHA 기준으로 재확인해야 한다.
- 운영 배포와 배포 후 스모크: 이번 작업에서 수행하지 않았다.

재개 시 먼저 main의 최신 SHA와 두 구현 PR의 반영 상태를 확인하고, 메모리와 브라우저가 갖춰진 환경에서 타입·build·bundle·실제 화면을 검증한다. 기준 정책의 필수 CI와 실제 화면 검증 전에는 운영 배포 완료로 보고하지 않는다.
