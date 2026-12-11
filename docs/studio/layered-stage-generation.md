# 레이어 작화 생성의 서버 계약

- 상태: `migration` — 2026-12-08 통합 브랜치 구현. 이 문서는 운영 배포 완료를 뜻하지 않는다.
- 기준: `StudioLayeredStageController`, `StudioLayeredStageLedgerService`, `PostgresLayeredStageJobRepository`, `packages/contracts/src/layered-stage-pipeline.ts`와 해당 테스트.

## 현재 구현

`/api/studio-ai/layered-stage`는 기존 `StudioAiImageService`의 실제 무료 이미지 제공자, PostgreSQL admission과 일일 이미지 사용량 원장을 재사용한다. 임의 메모리 계정이나 호출자가 보낸 완료 flag로 이미지를 생성·정산한 것처럼 처리하지 않는다.

| API | 동작 |
| --- | --- |
| `GET /status` | 서버 회원 플랜·실제 지갑 잔액·이미지/참조 제공자 준비 상태 조회 |
| `POST /region-generate` | 선택된 선화·채색·배경 단계별 실제 이미지 생성 |
| `POST /character-sheet` | 최초 정면·측면·후면의 선화와 채색 또는 선택한 피드백 구도 생성 |
| `GET /jobs/:jobId` | 해당 소유자의 생성 결과와 진행/실패 상태 조회 |

전역 `sessionAuth`가 서명 세션을 확인한 사용자만 사용한다. 요청 본문의 사용자 ID·구독 플랜·사용량 기간·정산 flag는 엄격한 schema가 거절한다. 쿠키 인증 쓰기는 기존 CSRF 경계를 적용한다. `projectId`는 브라우저 로컬 문서를 구분하는 값이며 서버 프로젝트 접근 권한으로 쓰지 않는다.

참고 입력은 최대 4장의 PNG/JPEG base64이며 기존 이미지 서비스가 실제 바이트 형식, 한 장 768KiB 및 각 변 512px 상한을 확인한다. 외부 URL을 서버가 조회하지 않는다. 캐릭터 피드백에는 기존 참고 이미지가 필요하다. 사용자가 제공한 참고 4장은 모두 보존한다. 참고 슬롯이 남아 있으면 최초 PNG/JPEG 생성 결과를 최대 504px로 줄여 후속 구도에 추가한다. 새 캐릭터 작성 폼의 참고 이미지는 기존 캐릭터 피드백에 섞지 않으며, 피드백 지시와 선택 구도도 캐릭터별로 보존한다. 제공자의 참조 생성 기능이 준비되지 않았으면 시트 생성 실패를 표시한다.

제공자 기본 품질을 사용하며 `high`·`xhigh` 등의 요청 값으로 지원하지 않는 해상도나 품질을 보장하지 않는다. 응답은 실제 적용값을 `provider-default`, 선택 가능 여부를 `false`로 명시한다.

## 무료 정산과 상업 권한

현재 연결한 이미지 경로는 무료 pool 전용이다. 서버 응답의 견적·예약·확정 차감·해제 크레딧은 모두 0이며 전달된 실제 이미지 장수만 기록한다. 기존 `MembershipWalletService`에서 계정과 잔액을 조회하지만 무료 성공·실패에 예약, 차감, 환불을 호출하지 않는다. 초안의 고정 30/10크레딧이나 품질별 임의 단가는 이 경로의 결제 정책이 아니다. 미사용 초안의 플랜별 상업 허용 판정, 완료 flag 기반 차감, 임의 비용 환산 helper도 공개 계약에서 제거했다. 유료 외부 fallback을 새로 열지 않는다.

서버가 확인한 회원 플랜을 스냅샷에 남기되, 플랜만으로 제공자 약관이나 원본 참고 이미지의 권리를 확정하지 않는다. 현재 `commercialRights.status`는 `unknown`, `commercialUseAllowed`는 `null`이다. 클라이언트가 이를 상업 이용 가능으로 바꾸면 응답 schema가 거절한다.

## 멱등성과 실패 복구

POST에는 기존 규격의 `Idempotency-Key`가 필요하다. 소유자와 키의 해시, 검증한 입력 해시로 요청을 구분한다. 같은 키에서 입력이 바뀌면 충돌을 반환한다.

- 완료한 단계의 이미지·고유 asset ID·최초 권한 스냅샷은 PostgreSQL 결과 journal에서 그대로 재사용한다. API 프로세스가 다시 시작되어도 완료 이미지를 다시 생성하지 않는다.
- 사용자별 DB claim과 90초 lease가 동시 실행을 막는다. 각 이미지의 외부 전송 전후에 checkpoint한다. 이미지 제공자 구간은 기존 서비스의 60초 timeout을 사용하지만 전후 DB 대기까지 합한 호출은 더 길 수 있으므로, 처리 중 30초마다 실행권의 만료시각만 갱신한다. 갱신은 owner·token·유효 lease를 확인하며 payload를 덮어쓰지 않는다. 이전 갱신이 끝나야 다음 갱신을 예약한다. 갱신 실패는 진행 중 요청을 중단하고 추가 생성과 정상 저장 판정을 막는다. 취소·종료 시 타이머를 없애고 진행 중 갱신을 기다린 후 실행권을 해제하므로 늦은 갱신이 해제된 실행권을 되살리지 않는다.
- 일일 한도·확정된 추론 전 거절은 동일 키로 이어서 시도할 수 있다. 이미 완료된 단계는 건너뛴다.
- 제공자 수락 여부가 모호한 실패, 중단된 프로세스의 실행 중 단계는 자동 재전송하지 않는다. 남은 단계와 완료 에셋을 구분해 반환한다.
- 생성 후 결과 저장이 실패해도 이미 받은 이미지를 버리지 않는다. `partial`과 `LAYERED_STAGE_RESULT_NOT_STORED`로 로컬 저장 필요를 알린다. 저장 성공으로 보고하지 않는다.

journal에는 생성 결과와 상태·권한 정보만 저장한다. 원고, 참고 입력, 프롬프트, 대화 원문은 저장하지 않는다. 조회·갱신 쿼리는 항상 소유자 ID로 범위를 제한하고 `PUBLIC`의 테이블 접근 권한을 제거한다. 스튜디오 관리자라는 이유로 타인의 이미지나 창작 원문을 조회하는 API는 제공하지 않는다.

## Migration과 운영 적용

추가형 migration은 `0155_studio_layered_stage_job.sql`이다. 기존 `user` 테이블이 있는 승인된 대상 DB에 저장소의 정규 migration 절차로 적용한다. 재실행은 기존 작업 행을 보존한다. 요청 처리 중 DDL을 실행하지 않으며, table/지갑을 확인하지 못하면 제공자를 호출하기 전에 503으로 닫는다.

운영 적용은 루트 `AGENTS.md`와 `deploy/STANDING_APPROVAL.json`의 승인 범위, 정상 CI 및 배포 절차를 따른다. 입력은 검증된 main SHA와 승인된 DB 대상이다. 성공 기준은 migration 완료, 인증된 상태 조회, 동일 키 결과 재사용 및 기존 서비스 health이다. 실패 시 API를 직전 정상 SHA로 복귀하고 추가된 테이블과 결과는 보존한다. 복구를 위해 테이블 삭제나 기존 원장 변경을 실행하지 않는다.

## 검증

저장소 루트에서 관련 검증을 실행한다. Postgres 검증의 `TEST_DATABASE_URL`은 별도로 준비한 격리 로컬 DB만 가리켜야 한다.

```sh
pnpm exec vitest run apps/api/src/modules/studio-ai/studio-layered-stage-ledger.service.test.ts apps/api/src/modules/studio-ai/studio-layered-stage.controller.test.ts packages/contracts/src/layered-stage-pipeline.test.ts --maxWorkers=1
pnpm exec vitest run apps/api/src/modules/studio-ai/studio-layered-stage-job.repository.integration.test.ts --maxWorkers=1
pnpm --filter @webtoon-nest/api run typecheck
```

DB 통합 suite는 정규 `scripts/run-postgres-integration-tests.mjs` 목록에도 등록한다. 테스트는 실제 PostgreSQL의 충돌·동시성·lease 교체·재시작·소유자 범위·migration 재실행과 실제 Nest HTTP의 서명 세션·CSRF·취소 전파를 검사한다. 이미지 제공자는 테스트 대역이므로 유료 생성이나 실제 외부 생성 품질을 검증했다고 주장하지 않는다.

## 브라우저 작업대와 파일 보존

`/studio/generate`와 AI 보조 도크에서 작업대를 연다. 게스트도 직접 그리기, 레이어 편집, PSD·PSB·PNG 파일 작업을 사용할 수 있다. 생성 기능은 인증된 서버 상태와 참고 이미지 제공자 준비 여부로 활성화한다. 지원하지 않는 품질 선택을 숨기고 실제 서버의 무료 풀·0크레딧·권리 미확인 정보를 표시한다.

문서는 로그인 계정 ID와 로컬 문서 ID를 조합한 IndexedDB 키로 저장한다. 계정 변경·로그아웃은 작업대 상태와 진행 중 요청을 함께 분리한다. 저장 완료 이벤트를 받은 뒤에만 자동 저장 성공을 표시하며, 읽기 실패한 원본은 편집하더라도 덮어쓰지 않는다. 저장 공간 오류는 PSD 내보내기와 명시적인 저장 재시도를 안내한다. 같은 계정의 여러 탭은 IDB readwrite transaction에서 저장 revision을 비교한다. 충돌하면 다른 탭의 원고를 덮지 않고 이 탭의 편집을 유지하며 PSD 백업과 새로고침을 안내한다. 불러온 뒤 수정하지 않은 원고는 다시 저장하지 않는다. 초기 초안의 계정 구분 없는 데이터는 자동으로 다른 계정에 옮기지 않는다.

생성 요청은 같은 본문·멱등키로만 복구하며 처리 중 작업은 GET으로 조회한다. 조회 요청 자체가 응답하지 않는 시간까지 포함해 10분이 지나면 요청을 중단하고 같은 키로 다시 확인할 수 있게 한다. 전달된 asset ID를 기준으로 중복 레이어를 방지하고, 캐릭터 피드백은 선택하지 않은 기존 구도를 보존한다. 생성 중단·계정 변경 후 늦은 결과는 적용하지 않는다. 같은 크기라도 PSD 전체 교체, 그 가져오기를 되돌리는 작업, 읽기 실패 후 다른 저장본 복구는 문서 세대를 바꿔 이전 pending 영수증을 해제한다. 일반 레이어 편집과 같은 문서 안의 되돌리기는 세대를 유지한다. 영역 이미지와 캐릭터 시트는 실제 브라우저 디코더가 바이트와 크기를 확인한 뒤에만 원고에 반영한다. 디코딩하거나 원고에 적용하다 실패하면 이미 받은 결과를 재사용해 로컬 적용을 다시 시도하며 제공자를 재호출하지 않는다. 부분 전달 이미지는 원고에 반영하면서 실패를 표시하고, 서버 결과를 저장하지 못했거나 원고에 적용하지 못한 경우에도 전달 이미지 파일을 개별 저장할 수 있다.

PSD·PSB는 8비트 RGB 래스터와 폴더를 지원한다. 화면의 위→아래 순서, 원래 폴더 계층·숨김·불투명도·레이어 위치를 보존한다. 폴더 이동은 자식 전체를 함께 옮긴다. 마스크·클리핑·효과·텍스트·스마트 객체, 아래에서 허용한 프로필 외의 ICC 및 명시적으로 색상 태그를 제거한 입력은 거절한다. 이러한 입력은 원본 앱에서 호환 사본을 준비해야 한다. PNG는 현재 원고를 새 표면에 합성하므로 선택 영역 테두리·브러시 미리보기·전후 비교 UI가 출력 파일에 들어가지 않는다.

상한은 파일 128MiB, 한 변 16,384px, 캔버스 16,777,216픽셀, 전체 래스터 33,554,432픽셀, 레이어·폴더 512개, 깊이 32단계다. 압축 채널·자원 블록·중첩 합성 작업량도 검사한다. 편집을 수락하기 전에 압축하지 않은 PSB의 채널·병합 미리보기·메타데이터를 포함한 정확한 파일 크기를 계산하므로, 큰 빈 레이어의 픽셀 버퍼를 만들기 전에도 128MiB 초과를 거절한다. 브라우저에서 PNG/JPEG/WebP를 디코딩하기 전에 기존 엄격한 이미지 검사기를 사용하고, 실제 이미지 크기·MIME·바이트를 확인한다. 되돌리기는 공유 버퍼를 중복 계산하지 않으며 현재 문서와 이력에 보관하는 픽셀 버퍼·이미지 문자열의 메모리 예산을 192MiB로 제한한다.

브라우저 회귀는 실제 화면과 IndexedDB, 실제 PNG 바이트·PSD 코덱을 사용하되 생성 HTTP 경계만 명시적 fixture로 대체한다. 외부 유료 생성은 실행하지 않는다.

```sh
pnpm exec vitest run apps/web/src/domains/creator/generative/StudioLayeredStageWorkbench.test.tsx apps/web/src/domains/creator/generative/layered-stage-document.test.ts apps/web/src/domains/creator/generative/layered-stage-image-assets.test.ts apps/web/src/domains/creator/generative/layered-stage-api.test.ts apps/web/src/domains/creator/generative/use-layered-stage-document.test.tsx apps/web/src/domains/creator/generative/use-layered-stage-generation.test.tsx --maxWorkers=1
pnpm exec playwright test --config config/playwright/playwright.layered-stage.config.ts
```

### 외부 편집기에서 PSD 왕복 검증

GIMP 3.0.4가 저장한 8비트 RGB PSD의 내장 sRGB 프로필을 지원한다. 672바이트 중 생성 시각 12바이트는 유효한 날짜·시간인지 검사하고 나머지는 기준 프로필과 완전히 일치해야 한다. 이 조건을 만족하고 레이어가 있을 때만 전역 마스크 길이 필드가 통째로 생략된 PSD를 허용한다. 필드 일부만 남았거나 실제 마스크가 있으면 거절한다. PSB의 ICC 처리 기준은 그대로다. 가져올 때 sRGB 픽셀 값을 그대로 쓰며, ToonStudio에서 다시 내보낼 때 원본 ICC 메타데이터를 첨부하지 않는다. 원본 파일은 별도로 보관한다.

GIMP 3.0.4의 `gimp-console`과 Python 플러그인이 있는 환경에서 다음 명령을 실행한다. 스크립트는 임시 디렉터리에 합성한 PNG 두 장만 사용하고 검증 후 해당 디렉터리를 지운다.

```sh
node --import tsx scripts/verify-layered-psd-interop.mjs
```

검증 대상은 13×9 픽셀에서 위·아래 순서를 바꾼 두 문서다. GIMP가 읽은 한글·이모지 이름과 RGBA, 재저장 후 ToonStudio에서 읽은 레이어 순서·가시성·불투명도·위치·픽셀이 원본과 일치해야 한다. 최상단 한 픽셀을 바꿔 저장한 사본은 그 픽셀에만 변경을 허용한다. 2026-12-11 검증에서 두 문서 모두 레이어 RGBA는 정확히 일치했다. 편집 전 합성 미리보기는 각각 468개 채널 값 중 RGB 값 하나가 2단계 달랐고 알파는 모두 같았다. 이 표본에서 차이가 커지면 검증이 실패한다. Photoshop 및 다른 프로필·편집기의 호환성은 별도 검증 대상이다.
