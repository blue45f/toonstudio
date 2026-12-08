# Creator Intelligence 유료 AI 운영 정책

상태: current

작성일: 2026-09-26 / 최종 검토일: 2026-12-09

이 문서는 현재 `CreatorIntelligenceController`가 사용하는 `CreatorIntelligencePaidAdmission`을 기준으로 서버 비용이 발생하는 외부 AI 요청의 실행 조건과 장애 동작을 설명합니다. 코드·문서 보완만으로 현재 운영 스위치를 변경하지 않습니다.

정본은 [controller](../../apps/api/src/modules/creator-intelligence/creator-intelligence.module.ts), [실행 관문·멱등성·예산](../../apps/api/src/modules/creator-intelligence/creator-intelligence-paid-admission.ts), [공급자 구현](../../apps/api/src/modules/creator-intelligence/creator-intelligence-core.ts), [운영 환경 예시](../../config/env/production.env.example)입니다. OpenAI TTS 종료와 기존 MP3 보존은 [오디오툰 음성 수명주기](./audiotoon-voice-lifecycle.md)를 참고합니다.

## 적용 기능

다음 변경 요청은 인증과 유료 실행 관문을 통과한 뒤 공급자를 호출합니다.

| 기능 | API | 공급자 |
|---|---|---|
| 클라우드 음성 | `POST /api/creator-intelligence/voice/synthesize` | Gemini TTS, Deepgram |
| 효과음 생성 | `POST /api/creator-intelligence/sfx/generate` | ElevenLabs |
| 번역 | `POST /api/creator-intelligence/translate` | DeepL, LibreTranslate |
| 이미지→3D 생성 | `POST /api/creator-intelligence/mesh/jobs` | Meshy |
| 외부 민감도 검사 | `POST /api/creator-intelligence/preflight/safe-search` | Google Vision |

`GET /api/creator-intelligence/mesh/jobs/:jobId`는 인증과 사용자 귀속 토큰을 검증하는 별도 조회 경로입니다. 현재 controller는 이 조회에 변경 요청의 `executePaid`를 적용하지 않습니다. Openverse, Pexels, Pixabay, AniList, Freesound 검색과 장면 자료 조회도 위 생성 관문과 별도이며, 공개 참고자료 경로에는 자체 조회 제한이 적용됩니다.

## 운영 활성화 조건

서버 대납 변경 요청은 인증 세션을 통과해 canonical `x-user-id`를 받은 뒤 다음 조건을 검사합니다. 브라우저가 임의의 사용자 ID를 넣어 인증을 대신할 수 있다는 뜻은 아닙니다.

1. `CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED=true`.
2. production에서는 Upstash coordination adapter가 구성되어 있어야 합니다.
3. 유효한 `Idempotency-Key`와 사용자별·전체 작업 예산을 확인합니다.
4. 실행할 공급자의 개별 기능 플래그와 서버 키가 준비되어 있어야 합니다.

현재 controller의 실행 스위치는 `CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED`입니다. 과거 `CREATOR_INTELLIGENCE_PAID_ROUTES_ENABLED` 값을 현재 경로의 활성화 근거로 사용하지 않습니다. production은 미설정 시 비활성이며, 개발 환경에서는 명시적으로 `false`를 지정하지 않으면 로컬 실행 관문을 사용할 수 있습니다.

인증이 없으면 401, 실행 스위치 비활성이면 503, production coordination 미구성이면 503입니다. 실행이 허용된 상태에서 멱등키가 잘못되면 400입니다. 공급자별 플래그·키 누락은 `disabled` 또는 `not_configured` 응답일 수 있으므로 모든 미구성을 503으로 해석하지 않습니다.

아래는 신규 미활성 환경의 예시이며 기존 운영값을 덮어쓰는 명령이 아닙니다. 실제 비밀값은 배포 secret store에 보관합니다.

```dotenv
# 서버 대납 실행 스위치. 현재 승인된 운영 상태는 별도로 확인합니다.
CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED=false

# production 실행에 필요한 분산 중복 방지·예산 제한
UPSTASH_COORDINATION_ENABLED=true
UPSTASH_COORDINATION_REST_URL=
UPSTASH_COORDINATION_REST_TOKEN=
UPSTASH_COORDINATION_KEY_HASH_SECRET=
UPSTASH_COORDINATION_NAMESPACE=toonstudio-production

# 기능별 스위치와 서버 전용 키
CREATOR_INTELLIGENCE_VOICE_ENABLED=false
GEMINI_TTS_API_KEY=
# GEMINI_TTS_MODEL=gemini-3.8-flash-lite-tts
DEEPGRAM_API_KEY=
# DEEPGRAM_TTS_MODEL=aura-2-thalia-en

CREATOR_INTELLIGENCE_ELEVENLABS_SFX_ENABLED=false
ELEVENLABS_API_KEY=
DEEPL_API_KEY=
LIBRETRANSLATE_BASE_URL=
LIBRETRANSLATE_API_KEY=
CREATOR_INTELLIGENCE_MESHY_ENABLED=false
MESHY_API_KEY=
CREATOR_INTELLIGENCE_SAFESEARCH_ENABLED=false
GOOGLE_CLOUD_VISION_API_KEY=
```

`VITE_` 접두사 변수, 프런트 번들, 브라우저 저장소, 클라이언트 로그에는 서버 키를 넣지 않습니다. Meshy 생성은 별도로 결과 보관 준비성을 확인하며, 사용자 귀속 토큰은 아래의 기존 인증 서명키 계약을 따릅니다.

## Admission 정책

다음 값은 `creator-intelligence-paid-admission.ts`의 `POLICIES` 기준입니다. 사용자 제한은 24시간 창이며, 전체 예산은 작업별 일간 한도입니다.

| 작업 | 사용자 24시간 상한 | 전체 일간 상한 | 요청당 내부 비용 단위 | 멱등키 |
|---|---:|---:|---:|---|
| 음성합성 | 120회 | 20,000회 | 1 | 필수 |
| 효과음 생성 | 24회 | 2,000회 | 8 | 필수 |
| 번역 | 200회 | 50,000회 | 1 | 필수 |
| Meshy 생성 | 8회 | 1,000회 | 25 | 필수 |
| Safe Search | 100회 | 25,000회 | 1 | 필수 |

내부 비용 단위는 보호용 가중치이며 공급자의 원화·달러 청구액이 아닙니다. 전체 비용 단위 상한은 전체 요청 상한에 요청당 단위를 곱한 값입니다. 현재 구현에 없는 단기 제한을 이 표에 추가하지 않습니다.

production은 Upstash의 멱등 영수증, 사용자별 카운터와 공급자 예산 예약을 공유합니다. 원문·사용자 ID·멱등키를 그대로 coordination 식별자로 보내지 않고 SHA-256 fingerprint를 사용합니다. 개발 환경에서는 coordination이 없을 때 프로세스 로컬 카운터를 사용할 수 있지만 production은 로컬 카운터로 자동 강등하지 않습니다.

## 중복 요청과 재시도

클라이언트는 사용자가 새로 시작한 유료 변경 요청에 `Idempotency-Key`를 붙이며, 실패했다고 다른 외부 공급자를 자동 호출하지 않습니다.

| 상황 | HTTP·오류 코드 |
|---|---|
| 실행 스위치 비활성 | 503 `creator_intelligence_paid_execution_disabled` |
| production coordination adapter 미구성 | 503 `creator_intelligence_coordination_unavailable` |
| 유효하지 않은 멱등키 | 400 `creator_intelligence_idempotency_key_required` |
| 같은 키에 다른 입력 | 409 `creator_intelligence_idempotency_conflict` |
| 같은 요청의 중복 실행 | 409 `creator_intelligence_duplicate_request` |
| 사용자 일간 상한 도달 | 429 `creator_intelligence_rate_limited` |
| 전체 작업 예산 소진 | 503 `creator_intelligence_global_budget_exhausted` |
| 인증 세션 없음 | 401; controller의 인증 검사에서 종료 |

멱등 영수증의 현재 TTL은 15분입니다. 이는 중복 외부 호출 방지 기간이며 음성 파일 영구 저장이나 과거 결과 자동 재생을 보장하지 않습니다. adapter 통신 실패 등 일반 예외는 controller의 502 경로로 전달될 수 있으므로 모든 coordination 장애가 동일한 503 코드라고 가정하지 않습니다.

타임아웃·취소·결과 불명확 상태에서는 이미 외부 호출이 접수됐을 수 있습니다. 결과 상태를 확인한 뒤 사용자가 명시적으로 새 작업을 시작하도록 하며, 새 멱등키를 반복 발급해 자동 재생성하지 않습니다.

## Meshy 작업 소유권

현재 [서명 구현](../../apps/api/src/modules/creator-intelligence/creator-intelligence-mesh-job-token.ts)은 provider job ID, 사용자 ID와 만료 시각을 버전 접두사가 있는 HMAC 서명 토큰으로 감쌉니다. 서명은 변조 방지이며 토큰 내용을 암호화하는 방식은 아닙니다.

서명키는 기존 `AUTH_SESSION_SECRET`을 사용하고, 없으면 `AUTH_STATE_SECRET`을 사용합니다. 현재 signer는 `CREATOR_INTELLIGENCE_JOB_TOKEN_SECRET`을 읽지 않습니다. 문서 교정이나 음성 기능 보완을 이유로 기존 인증키를 교체하지 않습니다.

작업 토큰은 7일, 결과 artifact 토큰은 30일 후 만료됩니다. controller는 만료·위변조·다른 계정의 토큰을 공급자 조회 전에 400으로 거절합니다. production의 서명 비밀이 없으면 서명 작업을 중단합니다. 생성은 결과 보관 준비성도 먼저 검사하며, 조회 결과를 내부 저장소에 보관하는 동작은 `meshArtifacts` 상태로 따로 확인합니다.

## 비밀키 보관

사용자 소유 BYOK 값은 다음 정책을 따릅니다.

- 일반 텍스트·이미지 연결은 기존 암호화 vault 사용
- Hyper3D 키, Creator Runtime token, 레거시 OpenAI 호환 키는 현재 페이지 메모리에만 유지
- sessionStorage에는 base URL, 모델명, owner 같은 비밀이 아닌 연결 메타데이터만 기록
- 과거 sessionStorage 평문 키는 최초 로드 시 메모리로 옮긴 뒤 즉시 저장소에서 제거
- 페이지 새로고침 후에는 사용자가 키를 다시 입력하거나 암호화 vault 연결을 사용

## 3D 입력 전송 제한

현재 Hyper3D 인라인 경로는 JSON body를 사용합니다. 전역 API body 경계가 16MB이므로 Base64 팽창과 제어 필드를 고려해 원본 입력 파일 합계를 10MB로 제한합니다.

- UI는 선택된 이미지와 모델 파일의 합계를 표시
- 10MB 초과 시 인코딩과 네트워크 요청을 시작하지 않음
- 25MB 이미지 또는 200MB 모델 직접 JSON 전송을 지원한다고 표시하지 않음

10MB를 초과하는 파일을 지원하려면 private object storage의 pre-signed upload와 파일 ID 기반 작업 제출을 별도 구현해야 합니다.

## 상태 확인

`GET /api/creator-intelligence/status`는 외부 음성을 생성하지 않는 설정 조회입니다. 공급자 상태와 `paidExecution`을 함께 확인합니다. 아래는 공급자 설정과 실행 허용이 다른 경우를 보여 주는 예시이며, 실제 운영값은 조회 시각과 함께 기록합니다.

```json
{
  "voice": {
    "gemini": { "status": "ready" },
    "deepgram": { "status": "ready" }
  },
  "paidExecution": {
    "enabled": false,
    "distributed": false,
    "requiresAuthentication": true,
    "requiresIdempotencyKey": true,
    "failClosedInProduction": true,
    "reason": "disabled"
  }
}
```

| 필드·값 | 의미 |
|---|---|
| `voice.<provider>.status=ready` | 해당 기능 플래그와 서버 키가 준비됨 |
| `paidExecution.enabled` | 현재 환경에서 서버 실행 관문 통과 가능 여부 |
| `paidExecution.distributed` | Upstash coordination adapter 구성 여부 |
| `reason=disabled` | 서버 대납 실행 스위치 비활성 |
| `reason=coordination-required` | 스위치는 활성이나 production coordination 미구성 |
| `reason=ready` | 현재 환경의 실행 관문 구성 조건 통과 |

`reason`은 스위치 비활성을 먼저 표시합니다. `disabled`이면서 `distributed=false`이면 스위치만 켜도 production 실행은 여전히 차단됩니다. 개발 환경에서는 로컬 관문을 사용할 수 있으므로 `distributed=false`만으로 모든 환경의 실패를 판정하지 않습니다.

클라우드 음성의 실행 준비성은 공급자 `ready`와 `paidExecution.enabled=true`, `reason=ready`를 함께 만족해야 합니다. 상태가 없거나 확인되지 않으면 실행 가능으로 추정하지 않습니다. 이 조건도 공급자 키 유효성·잔액·쿼터·실제 생성 품질의 실측을 대신하지 않습니다.

## 배포 순서

승인 주체는 저장소·서비스 소유자이며, 현재 사용자 지시 또는 [유효한 상시 승인](../../deploy/STANDING_APPROVAL.json)의 범위와 예산 안에서 진행합니다. 이미 유효한 승인에 새 승인 대기 절차를 추가하지 않습니다. 입력은 대상 환경·공급자·예산, 시험 대본, 결과 보관 위치와 성공 기준입니다.

1. 현재 승인된 운영 플래그와 결과 파일을 보존한 채 관련 코드와 설정 차이를 검토합니다. 신규 미승인 비용 경로는 활성화하지 않습니다.
2. 읽기 전용 status 조회로 공급자 설정, `paidExecution`과 결과 보관 준비성을 확인합니다.
3. 현재 승인 범위에 활성화가 포함되면 필요한 공급자와 실행 관문만 설정합니다. coordination 필수 조건을 우회하지 않습니다.
4. 승인된 예산 안에서 새 멱등키로 제한된 시험을 수행하고 생성·저장·재열기·내보내기 결과를 확인합니다.
5. 성공률·지연·대사 일치·예산 차단과 공급자 비용을 확인한 뒤 사용 범위를 넓힙니다.
6. 실패하거나 비용이 허용 범위를 벗어나면 해당 공급자 또는 실행 스위치를 비활성화하는 기존 복구 경로를 적용하고, 기존 파일 재생을 유지합니다.

비활성화가 이미 접수된 외부 작업의 취소나 환불을 보장하지는 않습니다. 코드 병합, 설정 조회, mock 테스트와 실제 운영 배포·유료 시험 완료를 각각 구분해 기록합니다.

## 검증 항목

다음은 검증 기준이며 이 문서 변경만으로 실행 완료를 주장하지 않습니다.

- 인증 없는 유료 변경 요청은 401.
- 운영 실행 비활성은 503이며 공급자 호출이 없음.
- production coordination 미구성은 503이며 공급자 호출이 없음.
- 실행 관문이 준비된 상태에서 멱등키가 없으면 400.
- 같은 키의 중복 요청과 다른 입력 충돌은 409.
- 사용자 상한은 429, 전체 작업 예산 소진은 503이며 공급자 호출이 없음.
- 공급자는 ready지만 실행 관문이 차단된 경우 클라우드 생성이 시작되지 않음.
- 모델 종료가 기존 MP3의 재생·파일 경로·출처 기록을 바꾸지 않음.
- 다른 사용자·위변조·만료 Meshy 토큰은 400.
- 브라우저 sessionStorage에 API key와 Runtime token이 남지 않음.
- 10MB 초과 3D 입력에서 POST 요청이 발생하지 않음.

관문·멱등성은 [실행 관문 테스트](../../apps/api/src/modules/creator-intelligence/creator-intelligence-paid-admission.test.ts), 인증·controller 연결은 [controller 테스트](../../apps/api/src/modules/creator-intelligence/creator-intelligence.controller.test.ts), 음성 공급자 입력·출력 계약은 [core 테스트](../../apps/api/src/modules/creator-intelligence/creator-intelligence-core.test.ts)를 기준으로 확인합니다. mock 응답 테스트는 실제 발음·음질·원문 완전성·공급자 과금의 증거가 아닙니다.
