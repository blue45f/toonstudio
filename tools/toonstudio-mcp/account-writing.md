# 명시적 계정 MCP: 원고 실행과 계정 저장

기본 MCP는 47개 도구를 제공한다. `--local-ai`는 기기의 로컬 모델 도구 2개를 더한다.
`--account`는 ToonStudio의 기존 계정 API를 사용하는 아래 8개 도구를 더한다.
계정 모드만 켜면 55개, 로컬·계정 모드를 함께 켜면 57개다. 기본 플러그인 매니페스트의 권한은 바꾸지 않는다.

| 도구 | 실제 동작 |
| --- | --- |
| `studio.account.status` | 현재 계정 소유자와 서버의 요청별 크레딧 상한 계약 확인 |
| `studio.account.list_projects` | 계정의 기존 프로젝트 이어가기 목록 조회 |
| `studio.account.list_sessions` | 소유한 코믹 디렉터 세션 목록 조회 |
| `studio.account.get_session` | 세션 원고·장면·자료 문맥과 revision 조회 |
| `studio.account.get_world` | 계정의 장소·규칙 정본과 revision 조회 |
| `studio.account.save_world` | 공용 문서 검증 후 `expectedOwnerId`·`baseRevision` 조건부 저장 |
| `studio.account.save_story` | 새 세션 생성 또는 `expectedRevision` 조건부 원고 수정 |
| `studio.account.generate_text` | 공용 집필 프리셋을 기존 서버 AI로 실행; 서버 크레딧 상한 필수 |

## 실행 환경과 인증 경계

Node 24와 이 저장소의 공용 contracts 패키지가 필요하다. World의 Zod 스키마, 세션 한도,
65개 프리셋·17개 언어·23개 자체 화풍을 원본 모듈에서 읽는다. 도구 디렉터리만 복사한 환경의
기존 목록·점검은 유지하지만, 계정 계약이 없으면 `account_contract_unavailable`로 거절한다.
계약 없는 환경에서 준비·동기화 성공을 반환하지 않는다.

인증은 이미 신뢰된 실행 환경이 가진 **기존 서버 서명 세션**을 다음 환경변수로 주입하는 방식이다.

- `TOONSTUDIO_ACCOUNT_SESSION_TOKEN`: 기존 API의 서명 세션 토큰. 일반 사용자 ID, 비밀번호,
  API 제공자 키 또는 브라우저의 암호화된 세션 쿠키가 아니다.
- `TOONSTUDIO_ACCOUNT_OWNER_ID`: 예상한 사용자 ID. 설정하면 `/api/auth/session`의 소유자와 반드시 같아야 한다.
- `TOONSTUDIO_MCP_STATE_FILE`: 쓰기·생성 영수증의 기준 경로. `--state-file`로도 지정할 수 있다.

이 모듈은 로그인·토큰 발급·OAuth 동의 화면을 만들지 않으며 브라우저 쿠키를 수집하지 않는다.
유효한 서명 세션을 공급할 기존 실행 환경이 없으면 `account_session_required`로 중단한다.
도구 인자나 클라이언트 설정 JSON에 자격 값을 넣지 않는다. 설정 생성 명령은 환경의 실제 값을 출력하지 않는다.

계정 요청 원본은 `https://www.toonstudio.cloud`로 고정되어 있다. 임의 API URL,
URL 안의 자격, 리다이렉트, `--account --api-url` 조합을 허용하지 않는다.
브라우저 쿠키를 보내지 않고 서명 세션 헤더만 사용한다. 매 도구 호출 전에 소유자를 확인하며,
환경 세션이나 예상 소유자 변경을 관찰하면 진행 요청을 취소하고 늦은 응답을 반환하지 않는다.

```sh
# 자격 값은 신뢰된 런처에서 환경변수로 주입한다. 이 명령은 값을 출력하지 않는다.
node tools/toonstudio-mcp/cli.mjs list --account
node tools/toonstudio-mcp/cli.mjs mcp-config --client codex --account

# 계정 모드를 켠 STDIO 서버. 영수증 경로를 후속 실행에서도 유지한다.
node tools/toonstudio-mcp/cli.mjs mcp --account --state-file .cache/toonstudio-mcp-state.json

# 입력 검증만 수행한다. 계정 접속·유료 추론·영수증 저장을 하지 않는다.
node tools/toonstudio-mcp/cli.mjs call studio.account.generate_text --account --dry-run \
  --json '{"operationId":"account-writing-example-0001","presetId":"story-idea","language":"ko","values":{"genre":"미스터리","seed":"사라진 정거장의 편지"},"maxCredits":0}'
```

## 서버가 집행하는 요청별 비용 상한

계정 집필의 `maxCredits`는 필수인 0 이상의 안전한 정수이며 **사용자 Studio Credit 단위**다.
가격 미리보기나 현금 환산치가 아니다. 기존 `POST /api/studio-ai/chat`의 일반 호출에서는 선택형이므로
기존 클라이언트의 입력 계약은 유지된다.

서버는 최종 단가를 한 번 계산하고 그 금액을 상한 검사와 지갑 예약에 함께 사용한다.
상한 초과면 `studio_credit_limit_exceeded`로 거절하고 추론·크레딧 차감을 하지 않는다.
같은 멱등키의 예약이 이미 있으면 그 예약의 실제 요청액도 다시 검사한다.
capture는 예약액을 넘을 수 없다. 요청의 상한·제공자 순서·학습 동의는 멱등 해시에 포함된다.

`maxCredits: 0`도 유효하다. 사용자 크레딧이 필요한 경로는 거절하며,
기존 무료·후원 경로가 실제로 준비된 경우만 그 정책에 따라 실행한다. 유료 운영 게이트,
무료 풀 동의, 잔액·사용량·예약·정산 정책을 새로 열거나 바꾸지 않는다.
계정 MCP는 학습 허용 제공자에 자동 동의하지 않는다.

계정 호스트는 실행 전에 `/api/studio-ai/status`의 `creditLimit: {version:1,enforced:true}`를 확인한다.
이 계약이 배포되지 않은 서버에서는 프롬프트를 보내지 않는다. 검증용 대역 서버가 통과한 것을
운영 서버의 기능 활성화나 유료 제공자 실행 확인으로 간주하지 않는다.

## 결과·청구·저장 상태 읽기

`execution.status: prepared`와 `aiExecuted: false`는 입력 준비 상태다. 실제 추론이 아니다.
실제 모델 응답을 검증한 경우에만 `completed`, `aiExecuted: true`, provider·model과 결과 원고를 반환한다.

| 필드 | 의미 |
| --- | --- |
| `billing.status: captured` | 서버 지갑에서 확인한 실제 차감액이 예약액·상한 이내임 |
| `billing.status: not_charged` | 사용자 크레딧 예약·차감 없음 |
| `billing.status: released` | 서버가 예약 해제를 확인함 |
| `billing.status: unknown` | 정산 확인이 필요함. 원고를 보존하고 `reconciliation_required` 표시 |
| `persistence.scope: account` | 계정 원고·World 저장 여부. 생성만 한 경우 `not_requested` |
| `receiptStorage.scope: device` | 중복 실행 방지용 기기 영수증 저장 여부 |

생성 후 정산 실패를 새 생성 실패처럼 취급하지 않는다. 정상 원고를 유지하면서 청구 상태만 미확인으로 남긴다.
응답 영수증이 없거나 상한과 맞지 않아도 완료 청구액을 추정하지 않는다.

모든 원격 쓰기·생성에는 16~128자의 ASCII `operationId`가 필요하다. 같은 계정·같은 ID·같은 입력은
기기 영수증을 재사용한다. 같은 ID의 입력이나 상한이 달라지면 `operation_conflict`로 거절한다.
전송 전에 배타적 시작 기록을 저장하므로 두 프로세스가 같은 요청을 보내지 않는다.

완료 영수증 저장이 실패하면 결과와 원격 저장 상태는 유지하고 `receiptStorage.retry: save_only`를 반환한다.
같은 프로세스에서 같은 ID를 다시 호출하면 **기기 저장만 재시도**한다. 모델·원격 쓰기는 다시 호출하지 않는다.
프로세스 종료, 연결 끊김, 불완전 응답 또는 읽을 수 없는 시작 기록은 `unknown`·`do_not_resend`로 남는다.
서버의 30분 영수증 기간이 지났더라도 기기의 미확인 작업을 자동 재전송하지 않는다.
영수증을 삭제하거나 새 ID로 바꾸는 행위는 미확인 실행의 안전한 재시도가 아니다.

## 원고와 World 저장

생성 결과는 자동으로 계정 세션을 덮어쓰지 않는다. 사용자가 결과를 선택한 뒤
`studio.account.save_story`에 원문·언어·화풍·제목을 전달한다. 새 저장은 `expectedRevision:0`과 새 sessionId,
수정은 `get_session`에서 읽은 실제 revision을 사용한다. 수정 전 읽은 기존 장면·Bible·표지 문맥을 유지하며
서버 PATCH의 CAS로 경합을 거절한다. 서버는 기존 승인 스냅샷을 무효화한다.
원고 12,000자·정규화 제목 160자·payload 2 MiB 한도를 넘으면 원문을 자르지 않고 거절한다.
성공하면 실제 `/studio/compose/:sessionId` 링크를 반환한다.

World는 `get_world`로 읽은 정본을 바탕으로 변경한다. `expectedOwnerId`와 `baseRevision`을 함께 보내며
장소 64개·규칙 32개·문서 8 MiB 등의 공용 한도를 그대로 적용한다. `blob:` 참조나 권리 불일치는 거절한다.
권리 상태·외부 전송 동의는 자동 승인하지 않는다. 충돌은 최신 정본을 다시 읽고 사용자가 반영할 변경을 정한 뒤
새 operationId로 요청한다. 충돌을 자동 병합하거나 덮어쓰지 않는다.

`list_projects`는 기존 계정의 이어가기 메타데이터 목록이다. 기기에만 저장된 모든 캔버스 파일의 업로드나
프로젝트 전체 동기화를 이 도구가 새로 구현한 것으로 해석하지 않는다. 이미지 생성·게시·결제·충전·계정 삭제는
이 계정 MCP 범위에 포함하지 않는다.

## 로컬 회귀 검증

```sh
node --test --test-concurrency=1 tools/toonstudio-mcp/account-host.test.mjs tools/toonstudio-mcp/account-tools.test.mjs
pnpm exec vitest run apps/api/src/modules/studio-ai/studio-ai-credit-limit.test.ts \
  apps/api/src/modules/studio-ai/studio-ai-credit-charge.test.ts \
  apps/api/src/modules/membership-wallet/studio-credit-reservation-limit.test.ts --maxWorkers=1
```

검증은 fetch·지갑·DB 트랜잭션 대역으로 실행한다. 실제 계정 자료를 쓰거나 유료 추론을 호출하지 않는다.
운영 배포·실제 세션 공급·실제 제공자·정산 통합 확인은 별도 검증 상태로 남긴다.

## 선택 기능인 캐릭터와 만화 그림 제작

`--account --illustrations`를 함께 켜면 7개 도구가 추가되어 총 62개가 된다.
`--local-ai`도 켜면 64개다. 계정 연결 없이 쓰던 기본 모드와 플러그인의 권한은 그대로다.
서버는 Node.js 24와 설치된 공용 계약을 사용한다. 실제 실행에는 기존 계정 인증과 쓰기 가능한
개인용 상태 파일 경로가 필요하다. 토큰이나 원고를 클라이언트 설정에 적어 두지 않는다.

| 도구 | 사용 조건과 결과 |
| --- | --- |
| `studio.comic.list_archetypes` | 로컬 정본에서 50개 캐릭터 유형의 말투와 연출을 조회한다. 정본이 없는 설치본은 오류를 반환한다. |
| `studio.account.get_usage` | `refreshBenefits: true`로 멤버십 갱신을 요청하면 이용 상품과 사용 가능·예약·당일 잔여 크레딧을 보여 준다. 멤버십 화면처럼 지급과 만료가 정산될 수 있다. |
| `studio.account.list_characters` | 본인 계정의 캐릭터 정보와 이 기기에 보관된 초상화 목록을 확인한다. |
| `studio.account.create_character` | 이름·외모·화풍으로 참조 초상화 한 장을 만든다. 계정에 있는 기존 캐릭터 설정은 바뀌지 않는다. |
| `studio.account.create_comic` | 제목·언어·화풍과 검토한 대본을 받아 페이지당 한 장씩 순서대로 요청한다. 1~5쪽, 쪽마다 1,200자 이내이며 조합한 프롬프트는 2,000자 이내다. |
| `studio.account.list_my_comics` | 로그인한 사용자가 이 기기에 보관한 최근 만화를 10건까지 확인한다. 다른 기기의 작품이나 웹 편집 세션은 포함하지 않는다. |
| `studio.account.get_comic` | 목록의 64자리 `id`를 `comicId`로 전달하면 검증한 페이지 파일의 상대 경로·형식·크기·해시를 받는다. |

### 원고를 전송하지 않고 확인하는 방법

저장소 최상위에서 다음 명령을 실행한다. 이 예시는 계정 조회나 이미지 생성을 하지 않는다.

```sh
node tools/toonstudio-mcp/cli.mjs call studio.account.create_comic \
  --account --illustrations --dry-run --state-file "$HOME/.toonstudio/studio.json" \
  --json '{"operationId":"manuscript-preview-0001","title":"등대의 편지","pages":["안개 속에서 불이 켜진다.","편지를 든 선장이 배에서 내린다."],"language":"ko","artStyleId":"manga-monochrome","allowImageTransmission":true,"maxCredits":0}'
```

`prepared`와 `aiExecuted: false`는 입력 형식만 확인했다는 뜻이다. 설정을 내보낼 때 두 옵션과
`--dry-run`을 함께 주면 클라이언트에 등록한 서버도 모의 실행으로 유지된다.

### 실제 생성과 복구

1. 필요한 경우 집필 도구로 원고를 작성하고 페이지별로 검토한다. 원고 작성에 쓰는 텍스트 모델의 비용 승인은 별개다.
2. `studio.comic.list_styles`의 화풍과 언어를 선택한다. 실제 전송 전 전송처·권리·개인정보·장수와 무료 한도 사용을 확인한다.
   요청마다 새 `operationId`를 정하고 사용자가 동의한 경우에만 `allowImageTransmission: true`와 `maxCredits: 0`을 사용한다.
   모델 상태와 무학습 조건을 확인하지 못하면 실행을 거절한다. 이 경로에서는 유료 대체 모델을 호출하지 않는다.
3. 모든 페이지가 검증되고 저장되어야 성공이다. 기기의 상태 파일 폴더를 기준으로 `fileName`을 찾는다.
   원본 PNG 또는 JPEG와 메타데이터를 계정별로 분리한다. 한 페이지는 하나의 생성 이미지이며,
   개별 컷과 대사를 수정하려면 웹의 코믹 제작 작업실을 이용한다. 생성 글자와 장면 간 일관성은 직접 검토한다.
4. 일부 요청이 실패하면 확인한 생성 장수를 검사한다. 앞선 페이지가 무료 한도를 사용했을 수 있다.
   미완성 묶음을 완성본으로 표시하지 않는다. 결과가 불명확하면 새 ID로 다시 보내지 말고 보관 목록과 영수증부터 확인한다.
   원고나 인증 값은 로그에 남기지 않는다. 제목과 그림은 개인 파일이므로 상태 파일과 함께 보호한다.
