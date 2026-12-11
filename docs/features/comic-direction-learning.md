# 컷 연출 학습과 커뮤니티 참여

- 관찰·작성 기준일: 2026-12-09 (Asia/Seoul).
- 상태: **current** — 아래 기능은 소스에 구현되어 있다. 운영 반영은 해당 커밋의 CI·배포 결과로 별도 확인한다.
- 데이터베이스 상태: **migration** — 공개 접수에는 등록된 마이그레이션과 실제 PostgreSQL이 필요하다. 준비되지 않으면 UI와 API가 접수 불가를 표시한다.
- 구현 위치: `apps/web/src/domains/learn/direction/`, `apps/web/src/domains/community/participation/`, `apps/api/src/modules/community-participation/`.

## 공개 사이트 관찰과 적용 범위

2026-12-09의 [1TOON 홈](https://1toon.net/)과 [연출 강좌 목차](https://1toon.net/lesson/)는 웹툰 커뮤니티 준비 안내, 독자·작가 설문, 소식 신청, 14개 연출 강좌, 요약표와 용어 사전을 제공한다. 공개 HTML, 공개된 클라이언트 동작, 실제 화면의 탭·슬라이더·목차를 확인했다. 원본 서비스에 설문이나 이메일을 제출하지 않았다.

2026-10-16의 [과거 참조 사이트 보고서](../reports/reference-sites-plotr-1toon-benchmark-2026-10-16.md)는 당시의 기억 기반 작품 찾기 목업을 관찰한 역사 자료다. 현재 사이트의 기능 목록과 다르다. 이미 구현된 `/discover`의 기억으로 작품 찾기는 그 독립 기능으로 유지된다.

원본 홈에서 설명하는 작품 제안, 독자의 시즌 응원, 완성된 시즌 공개는 준비 중인 서비스 구상이다. 공개 관찰만으로 실제 후원 결제·정산·작품 업로드·AI 생성 서버를 확인한 것으로 취급하지 않는다. 이번 구현은 확인한 공개 학습·탐색·참여 기능을 툰스튜디오의 기존 흐름에 연결한다.

기능과 상호작용을 독립적으로 구현했다. 원본 문장·만화·이미지·자바스크립트·글꼴을 제품 자산으로 복제하지 않았다. 강좌 본문, 예제 이야기, SVG 도식은 새로 작성했으며 외부 참조 주소는 학습 출처로 제공한다.

## 사용자 진입점

| 주소 | 제공 기능 |
| --- | --- |
| `/learn/direction` | 14개 시각 실습, 분류·검색, 마지막 강좌 이어보기, 완료 진도, 효과별 연출 찾기 |
| `/learn/paths/direction-practice` | 14개 강좌의 순차 학습 경로 |
| `/learn/lessons/direction-{mode}` | 목표·과제·실습·자가 점검·퀴즈·개념·메모 |
| `/learn/glossary` | 기존 141개와 추가 115개를 합친 256개 용어, 검색·분류·가나다·북마크·관련 강좌 |
| `/learn/records` | 기존 학습 기록의 백업·복원 |
| `/community/participate` | 독자 10단계, 작가 9단계, 이메일 소식 신청, 접수 확인과 철회증 |

전체 메뉴의 학습·기획에 있는 컷 연출 실습, 학습 메뉴, 학습 홈의 다음 활동, 커뮤니티 빠른 안내, 경로 제목·탐색 경로에 실제 주소를 등록한다. 기존 강좌 36개에 새 14개가 합쳐져 50강이며, 학습 경로는 기존 12개에 연출 과정이 추가된다. 콘텐츠 수는 `learning-model.test.ts`, `learning-paths.test.ts`가 검증한다.

## 강좌별 기능 대응

| 공개 관찰 출처 | 툰스튜디오 강좌 ID | 독립 구현한 상호작용 |
| --- | --- | --- |
| [1화](https://1toon.net/lesson/ep01.html) | `direction-reading` | 페이지·세로 읽기, 이전·다음 장면, 시선 지점과 전체 표시·초기화, 콘티·완성 도식 비교 경계 |
| [2화](https://1toon.net/lesson/ep02.html) | `direction-shots` | 같은 장면의 원경·전신·허리 위·얼굴·눈 샷, 9개 거리·자르기 용어 |
| [3화](https://1toon.net/lesson/ep03.html) | `direction-angles` | 5개 높이, 다른 위치 비교, 눈높이 슬라이더, 정면·35도 투시 |
| [4화](https://1toon.net/lesson/ep04.html) | `direction-framing` | 머리 위 여백과 삼분할 가이드, 구도가 인물 읽기에 미치는 영향 |
| [5화](https://1toon.net/lesson/ep05.html) | `direction-panels` | 컷 크기·가로·세로·대각·삽입 컷, 화면 방향과 그림 회전의 분리 |
| [6화](https://1toon.net/lesson/ep06.html) | `direction-transitions` | 순간·행동·대상·장면·양상·비연속의 6개 전환과 설명 |
| [7화](https://1toon.net/lesson/ep07.html) | `direction-time` | 0–1700 범위 간격, 0/167/300/500/800/1060/1600 프리셋, 세로 흐름과 템포 비교 |
| [8화](https://1toon.net/lesson/ep08.html) | `direction-space` | 180도 축 드래그·키보드·4개 프리셋, A/B 좌우 관계, 팬·틸트·줌 인·줌 아웃과 3개 장면 |
| [9화](https://1toon.net/lesson/ep09.html) | `direction-scroll` | 3개 이야기의 종이·스크롤 비교, 읽는 순서, 실제 세로 뷰포트의 중심 컷 해설·해설 선택 이동 |
| [10화](https://1toon.net/lesson/ep10.html) | `direction-emotion` | 같은 인물에 불길·어둠·소용돌이·비·붉은 긴장 배경, 강도 조절 |
| [10화 요약](https://1toon.net/lesson/ep10b.html) | `/learn/direction` | 원하는 효과에서 실제 실습으로 이동하는 연출 선택표 |
| [11화](https://1toon.net/lesson/ep11.html) | `direction-lettering` | 큰 소리·속도·충돌·반복·작은 소리·자연의 6개 효과음, 강도와 직접 입력 |
| [12화](https://1toon.net/lesson/ep12.html) | `direction-expression` | 기쁨·슬픔·분노·놀람·담담함, 기준 얼굴과 비교, 표정 강도 |
| [13화](https://1toon.net/lesson/ep13.html) | `direction-color` | 색·명도 비교 경계, 밝은·중간·어두운 조명 |
| [14화](https://1toon.net/lesson/ep14.html) | `direction-story` | 상황·변화·선택의 3장면 글콘티 편집과 미리보기, 기존 실제 과제·체크리스트·퀴즈 연동 |
| [용어 사전](https://1toon.net/lesson/glossary.html) | `/learn/glossary` | 통합 검색, 분야 필터, 한글 초성·영문·숫자 구분, 북마크·관련 강좌 이동 |

간격 값은 비교를 위한 도식상의 값이다. 일정한 픽셀 간격을 특정 초 단위 읽기 시간으로 단정하지 않는다. 샷과 표정도 보편적인 감정 판정 규칙으로 설명하지 않는다.

2026-12-11에 [공개 연출 사전](https://1toon.net/lesson/glossary.html)의 152개 항목을 다시 대조했다. 기존 표제와 같은 뜻인 검색어는 별칭으로 연결했다. 예를 들어 스토리보드와 콘티는 같은 북마크를 사용한다. 새 항목은 독립적으로 쓴 정의·사례·유의점과 실제 수업을 갖는다. 관련 용어에는 수업에 지정한 핵심어를 먼저 노출하고 추가 용어를 중복 없이 연결한다.

## 공통 학습 동작

원본의 목차·이전/다음·강좌 내부 이동은 기존 학습 셸과 단계 탐색을 사용한다. 퀴즈·메모·실습 완료는 기존 소유자별 학습 저장소에 기록되므로 기록 백업·복원에 함께 포함된다. 마지막으로 연 강좌는 검증한 공개 강좌 ID 하나만 별도 저장하며 개인정보나 답변을 포함하지 않는다.

확대 보기는 동일한 실습 인스턴스를 유지한다. 브라우저 최상위 표시 층을 사용해 전역 알림·하단 메뉴의 가림을 피하며, 지원하지 않는 환경에서는 확대 중 배경을 숨겼다가 원래 상태로 복구한다. 닫을 때 조절한 값이 남고, Escape·Tab 순환·초점 복귀·본문 스크롤 복구가 동작한다. 실습이 비활성화되면 확대와 움직임을 멈춘다. 장면 재생은 문서가 숨겨졌거나 동작 줄이기 설정을 사용하면 중단한다.

온라인 기능 제한 안내는 학습 페이지의 본문 흐름에 배치해 슬라이더와 초기화 버튼을 가리지 않는다. 제한된 기능의 설명·다시 확인·상태 자세히·닫기 동작은 같은 안내에서 제공한다.

읽기 위치는 현재 강좌 영역과 뷰포트로 계산하며 학습 완료율과 구분한다. 공개 강좌 공유는 검증한 강좌 주소만 기존 `ShareDialog`로 전달한다. 학습 메모나 설문 내용은 공유 주소에 포함하지 않는다. 기존 앱의 설치 안내·서비스 워커를 사용하며, 이번 변경에서 전체 강좌의 오프라인 가용성을 별도 보장하지 않는다.

강좌 UI는 테마의 `--color-*` 토큰을 사용한다. 예제 그림의 색은 원본 SVG 작품을 위한 별도 의미 팔레트이며 UI 테마와 구분한다. 조작 대상은 최소 44px, 시각적 선택 상태와 텍스트 설명을 함께 제공한다.

## 참여 설문과 전송

독자는 필요성, 이용 의향, 구매 경험, 월 예산, 시즌 예산, 응원 의향, 원하는 작품, 의견, 연령, 선택 연락을 남길 수 있다. 작가는 필요성, 활동·기타, 어려움·기타, 시즌 참여 의향·메모, 독자 규모, 회차 목표, 의견, 연령, 선택 연락을 남길 수 있다. 작가 연락에는 필명·HTTPS 포트폴리오·작품 소개가 포함될 수 있다. 별도 소식 신청은 이메일이 필요하다.

질문은 건너뛰거나 이전으로 돌아갈 수 있다. 화면을 닫거나 역할을 바꾸어도 현재 페이지 메모리에 초안을 유지한다. 단일 선택 후 자동 이동하는 원본과 달리 명시적 다음 버튼을 사용하여 읽기·키보드 조작 중 단계가 바뀌지 않도록 한다. 새로고침·페이지 이탈 시 초안이 사라지는 사실을 화면에 안내한다.

마지막 검토에서 보관 동의와 연락 동의를 분리한다. 만 14세 미만 또는 연령 미공개인 경우 연락 필드를 제공하지 않으며 서버도 거부한다. 원문 답변과 연락처를 브라우저의 영구 저장소에 복제하지 않는다.

| 단계 | 실제 처리 |
| --- | --- |
| 준비 확인 | `GET /api/community/participation/status`가 저장소 준비·동의 버전·보관 기간을 확인한다. 미준비는 503이다. |
| 제출 준비 | 브라우저가 UUID와 32바이트 무작위 철회 키를 만든다. 전송 결과가 불명확해져도 철회할 수 있도록 자격 증표를 먼저 보관한다. |
| 제출 | `POST /api/community/participation`에 검토한 스냅샷을 보낸다. |
| 성공 | 서버의 `accepted: true`와 일치하는 `receiptId`를 확인한 경우에만 접수 완료를 표시한다. |
| 재시도 | 불명확한 네트워크 실패는 같은 ID·키·내용으로 재시도한다. 동일 요청은 한 접수로 처리하고 내용 충돌은 409를 반환한다. |
| 번호 충돌 | 서버가 HTTP 409와 `participation_conflict`를 함께 반환하면 같은 번호의 재전송을 중지한다. 사용자가 답변 유지를 선택하면 기존 철회증과 답변을 보존하고 편집을 연다. 수집·보관에 다시 동의하고 제출한 시점에만 새 번호와 철회 키를 생성한다. |
| 철회 | `POST /api/community/participation/withdraw`가 증표의 키를 확인한 뒤 원문을 지운다. 이미 철회된 ID를 재전송해도 응답이 부활하지 않는다. |
| 운영 조회 | 인증된 관리자·운영자만 `GET /api/admin/community-participation`으로 기간 내 응답을 커서 페이지 단위로 조회한다. |

공유는 공개 참여 주소만 전달한다. 철회증은 현재 탭 저장소와 명시적 JSON 내려받기·복원으로 관리하며, 응답 본문이나 이메일을 담지 않는다. 전송이 확인되지 않은 증표를 접수 성공으로 표시하지 않는다.

현재 탭 저장소를 쓸 수 없으면 다운로드 시작만으로 제출하지 않는다. 사용자가 다운로드 목록에서 실제 철회증 파일 보관을 확인하고 명시적으로 확인한 뒤에만 같은 요청을 전송한다. 확인을 해제하면 전송을 다시 차단한다.

서버는 공개 요청에도 기존 CSRF 규약, 신뢰할 수 있는 클라이언트 IP의 요청 제한, 16KiB 본문 제한, 허용 필드 검증을 적용한다. 로그·오류 응답에 답변, 이메일, 원문 철회 키, SQL 상세를 내보내지 않는다. 원문 철회 키와 IP를 DB에 저장하지 않는다. 요청 동일성은 철회 키를 이용한 HMAC, 철회 자격은 SHA-256 해시로 비교한다.

보관 기간은 180일이다. 기간이 지난 응답은 운영 조회에서 즉시 제외되며, 서버 시작 시와 매시간 실행하는 정리 작업이 원문을 지운다. 철회·만료 후에는 재접수 방지에 필요한 ID·해시·시간 표식만 남긴다.

## 데이터베이스와 운영 반영

새 `0158_community_participation.sql`은 응답 테이블과 인덱스를 추가한다. 재실행은 기존 데이터를 보존한다. PUBLIC 권한은 회수하고 API의 데이터베이스 권한으로 접근한다. 스키마 준비 확인 목록, 프로덕션 마이그레이션 manifest, PostgreSQL 통합 테스트 실행 목록에 등록한다.

최신 main의 0155·0156과 0157 사용자 정의 음성 마이그레이션의 실행 순서를 보존하고, 그 뒤에 0158 커뮤니티 참여 마이그레이션을 한 번만 등록한다. 기존 레이어 작업 저널과 시나리오 프로젝트·전송 마이그레이션의 원문·체크섬을 바꾸지 않는다. 운영 배포에서는 기존 적용 이력과 미적용 목록을 확인한 뒤 추가형 마이그레이션을 순서대로 적용한다.

운영 반영은 저장소의 상시 승인·배포 정책에 따라 정확한 main SHA의 필수 CI가 통과한 뒤 진행한다. 앱 롤백 시 이전 코드로 되돌리되 응답 테이블을 삭제하지 않는다. 저장소 오류는 성공으로 바꾸지 않고 503으로 반환한다. 외부 서비스에 테스트 설문을 보내지 않는다.

## 검증 근거와 재현

| 검증 대상 | 소스와 시험 |
| --- | --- |
| 14개 강좌·고유 ID·용어·학습 연결 | `direction-course.test.ts`, `learning-model.test.ts`, `learning-paths.test.ts` |
| 카메라 수학·드래그·키보드·재생 정지 | `direction-camera-model.test.ts`, `direction-camera-lab.test.tsx` |
| 페이지·세로 읽기·간격·전환·콘티 | `direction-sequence.test.tsx` |
| 허브 검색·재개·표현·확대·읽기 위치 | `direction-learning.test.tsx`, `learning-glossary-index.test.ts` |
| 설문 단계·동의·API 실패·철회 | `apps/web/src/domains/community/participation/*.test.*` |
| 입력 규약·인증·CSRF·본문 제한·실제 HTTP | `packages/contracts/src/community-participation.test.ts`, `apps/api/src/modules/community-participation/*.test.ts` |
| PostgreSQL 실제 저장·동시 재시도·철회·만료·재실행 | `community-participation.repository.integration.test.ts` |
| 실제 경로·14모드·데스크톱/모바일·키보드·접수 장애 | `e2e/learning-direction.spec.ts`, 기존 `e2e/learn.spec.ts`의 새 강좌 분기 |

다음 명령은 저장소 루트에서 잠금 파일에 맞는 의존성을 설치한 뒤 실행한다. PostgreSQL 테스트는 폐기 가능한 로컬 테스트 데이터베이스의 `TEST_DATABASE_URL`만 사용하며, 고유한 테스트 스키마를 생성·삭제한다. 운영 DB를 지정하지 않는다.

```sh
pnpm harness:verify
pnpm exec vitest run apps/web/src/domains/learn/direction apps/web/src/domains/learn/learning-glossary-index.test.ts apps/web/src/domains/community/participation apps/api/src/modules/community-participation packages/contracts/src/community-participation.test.ts
pnpm exec vitest run apps/api/src/modules/community-participation/community-participation.repository.integration.test.ts
PLAYWRIGHT_CHANNEL='' TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS=1 pnpm exec playwright test e2e/learning-direction.spec.ts
```

운영 반영 뒤에는 저장소 루트에서 `node scripts/verify-production-post-deploy-smoke.mjs --community-participation --json`으로 기존 검사와 공개 웹의 참여 상태를 함께 확인한다. 공개 상태 요청은 인증 정보 없이 GET만 사용하며 설문을 접수하거나 철회하지 않는다. 참여 상태는 HTTP 200, 캐시 정책 `no-store`, `available: true`, 정책 버전 `2026-12-09`, 보관 기간 180일이 모두 일치해야 한다. 404가 반환되면 웹과 API 배포 버전 및 경로를, 503이면 서비스 준비 상태와 참여 테이블을 확인한다. 실패 시 [운영 배포 안내](../operations/ai-deployment-quickstart.md)의 복구 절차를 따른다.

로컬 PostgreSQL 전용 시험은 `TEST_DATABASE_URL`이 없으면 건너뛰며, CI에서는 URL 누락을 실패로 처리한다. 필수 database job에서 실제 DB 시험을 실행하고 DB 없는 product shard에서는 분리한다. 브라우저 실행 파일이 없거나 연결이 실패하면 화면 검증 통과로 기록하지 않는다. 성공한 단위 시험을 실제 저장·화면·운영 배포의 증거로 대신하지 않는다.
