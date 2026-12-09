# 복제 음성 등록과 모션 대사

## 현재 연결 범위

이 변경은 `/studio/motion-webtoon`의 대사 음색 선택기에 실제 ElevenLabs IVC 등록·조회·삭제·TTS 경로를 연결한다. Gemini 기본 음색과 등록한 자기 목소리를 화자별로 선택할 수 있다. 기본 웹 음성 미리 듣기와 다운로드용 합성은 서로 다른 경로다. 내보내기는 완성한 대사 PCM을 기존 음악·효과음 bounce에 혼합한 뒤 WAV와 영상 오디오 트랙으로 전달한다.

등록·합성은 사용자가 버튼을 눌렀을 때만 실행한다. `CreatorIntelligencePaidAdmission`의 인증·중복 요청·일일 한도를 사용하며, MembershipWallet 크레딧 차감은 연결하지 않는다. 화면은 이를 **유료 공급자 요청**으로 표시한다. 운영 공급자 계정의 실제 요금은 해당 공급자 계약에 따른다.

운영 설정이나 migration을 실제 적용했다는 의미는 아니다. 단위 테스트와 브라우저 검증은 명시된 공급자 응답 fixture를 사용하며 실제 유료 호출을 하지 않는다.

## 서버 설정과 적용 순서

1. 격리 PostgreSQL에서 추가형 migration `0157_custom_voice.sql`을 검증한 뒤 기존 운영 migration 절차로 적용한다. `scripts/production-database-migrations.manifest`에 정식 등록돼 있고, 일반 runner와 onpod 추가형 runner가 동일 SQL·체크섬을 발견한다. onpod 적용 payload는 이 원문을 직접 포함한다. 서버 요청 중 DDL을 실행하지 않는다.
2. 서버에 `ELEVENLABS_API_KEY`와 32자 이상의 `CREATOR_CUSTOM_VOICE_METADATA_SECRET`을 설정한다. 값은 클라이언트·코드·로그에 두지 않는다.
3. 기존 유료 요청 가드의 운영 설정(`CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED` 및 production Upstash coordination)을 확인한다.
4. 준비가 끝나면 `CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED=true`로 활성화한다. 실제 유료 smoke는 별도 명시적 운영 검증으로 수행한다.

메타데이터 secret은 계정·내부 음성 ID·샘플 해시에 대한 HMAC을 만든다. 응답을 잃은 등록을 공급자 목록에서 찾을 때 이 서명을 대조한다. secret을 교체하면 이전 서명의 미확인 등록을 자동 복구할 수 없으므로, 미확인·삭제 대기 항목을 먼저 정리해야 한다. 키 변경을 이유로 새 등록을 자동 실행하지 않는다.

## HTTP 계약과 권한

| 경로 | 동작 |
| --- | --- |
| `GET /api/creator-intelligence/custom-voices` | 현재 계정의 등록 상태와 기능 설정 여부 조회 |
| `POST /api/creator-intelligence/custom-voices` | 동의와 PCM WAV를 검증한 후 등록 |
| `POST /api/creator-intelligence/custom-voices/:id/refresh` | 미확인 공급자 결과·목소리 검증·삭제 상태 확인 |
| `DELETE /api/creator-intelligence/custom-voices/:id` | 동의를 먼저 철회하고 공급자 삭제 시도 |
| `POST /api/creator-intelligence/custom-voices/:id/synthesize` | 현재 계정이 소유한 유효한 음성으로 대사 합성 |

등록과 합성에는 `Idempotency-Key`가 필요하다. 등록 본문의 `expectedOwnerId`는 등록을 시작한 계정이 바뀌었는지 확인하는 값이며, 인증 권한으로 사용하지 않는다. 서버가 검증한 세션의 사용자 ID가 유일한 소유권 기준이다. 공급자 음성 ID와 메타데이터 서명은 클라이언트에 반환하지 않는다.

등록 입력은 자기 목소리라는 확인, 합성 동의, 공급자 처리·보관 동의를 모두 요구한다. 이것은 사용자 동의 기록이며 생체 본인 인증 결과라는 주장은 아니다. 공급자가 `requires_verification`을 반환하면 확인 전까지 TTS를 차단한다.

## 제한과 데이터 보존

- 녹음은 16비트 PCM WAV, 8~48 kHz, 1~2채널, 실제 데이터 길이 5~60초, 최대 6 MiB다. 확장자나 MIME 주장만 믿지 않고 RIFF 청크·샘플 정렬·길이를 검증한다.
- 이름은 최대 80자, 미삭제 음성은 계정당 10개다. 등록은 계정당 하루 3회·전체 하루 500회로 기존 admission에 연결했다.
- 모션 대사는 회차 60초, 48개 대사, 대사당 1,500자 한도를 사용한다. 배정된 시간보다 긴 합성은 잘림 경고를 표시한다.
- 서버 DB에는 동의 정책·시각, 철회 시각, 입력/샘플 해시, 소유자, 공급자 결과 상태를 보존한다. 녹음 원문은 이 원장에 저장하지 않으며 등록 요청에서 공급자로 전송한다.
- 등록은 공급자 호출 전에 원장에 기록한다. 새로고침이나 네트워크 단절 뒤에는 목록·결과 조회로 이어지고, 같은 미삭제 샘플을 자동으로 다시 등록하지 않는다.

`creating`, `ambiguous`, `verification-required`, `delete-pending`은 완료 상태가 아니다. 삭제는 먼저 `revoked_at`을 기록해 새 합성을 차단한 뒤 공급자 삭제 응답을 확인해야 `deleted`가 된다. 생성 중 철회된 음성은 늦은 응답이 와도 다시 활성화하지 않는다. 이미 전송된 공급자 요청 자체의 비용 취소를 보장하지 않으며, 철회 뒤 도착한 TTS 결과는 반환하지 않는다.

공급자 기능을 비활성화해도 기존 등록 원장의 조회와 동의 철회는 유지한다. 공급자 연결이 끊긴 동안 삭제는 대기 상태로 남는다. 원장 조회에도 migration이 필요하므로 API 배포 전에 DB 준비를 완료해야 한다.

## 모션 원고와 완성 음성의 기기 저장

모션 원고는 SQLite, 생성 컷 이미지는 기존 CAS에 보관한다. `?deviceEpisode=<id>` 진입은 해당 저장본을 비동기로 불러오며, 불러오기 실패를 빈 원고 성공으로 바꾸지 않는다. 기존 localStorage 회차는 계속 열 수 있다.

완성 대사 WAV는 계정·회차·입력 지문별 SQLite 메타데이터와 CAS 원본으로 보존한다. 동일 입력은 저장본을 먼저 읽어 중복 합성을 피한다. 저장 실패 결과는 회차당 한 건·탭 전체 네 건까지 현재 탭 복구 공간에 남기며, 원본을 조용히 퇴출하지 않는다. 해결되지 않은 결과가 있으면 추가 유료 생성을 차단하고 다운로드·저장 재시도를 제공한다. 탭 종료나 새로고침을 넘는 복원은 기기 저장이 성공했을 때만 가능하다.

복제 동의를 철회해도 이미 만든 WAV와 영상은 자동 삭제하지 않는다. 현재 입력에 대응하는 기존 WAV의 다운로드·내보내기는 유지하고, 삭제된 음성으로 새 TTS를 요청하는 동작을 차단한다.

## 공급자 근거와 검증 범위

- [ElevenLabs IVC 등록](https://elevenlabs.io/docs/api-reference/voices/ivc/create): `POST /v1/voices/add`, multipart `files`, `name`, `labels`, `requires_verification` 응답.
- [ElevenLabs 음성 목록](https://elevenlabs.io/docs/api-reference/voices/search): `GET /v2/voices`; 등록 응답 유실 시 서명한 이름·라벨로 소유 결과를 찾는다.
- [ElevenLabs 음성 삭제](https://elevenlabs.io/docs/api-reference/voices/delete): `DELETE /v1/voices/:voice_id`, 삭제 확인 전까지 삭제 대기를 유지한다.
- [ElevenLabs TTS](https://elevenlabs.io/docs/api-reference/text-to-speech/convert): `eleven_multilingual_v2`와 `pcm_24000`을 사용한다. PCM을 실제 WAV로 포장해 기존 오디오 혼합 경로에 전달한다.

서비스·어댑터 테스트는 동의 누락, 잘못된 WAV, 계정 전환, 소유권 위반, 미확인 등록의 재전송 방지, 공급자 검증 대기, 삭제 실패, 등록·합성 중 철회를 검사한다. 브라우저 하네스 `scripts/motion-dialogue-browser.mjs`는 실제 모션 route에서 명시적 fixture 등록·합성, WAV 다운로드, SQLite/CAS 새로고침 복원, 저장 실패 복구, 영상의 실제 오디오 트랙과 신규 패널 6조건을 검사한다. 완료 여부는 해당 실행 보고서를 기준으로 확인한다.

실제 PostgreSQL 저장 검증은 `TEST_DATABASE_URL`을 격리된 로컬 DB로 지정한 뒤 `node --import tsx scripts/verify-custom-voice-storage.mts`로 실행한다. 무작위 시험 스키마에 migration을 두 번 적용하고, 동시 등록·재시작 복원·소유권·샘플 중복·동의 철회 경합·한도 rollback을 확인한 뒤 자신이 만든 시험 스키마만 정리한다. 로컬 주소 이외에는 실행을 거부한다.

전체 앱 라우트 진입이 환경 자원 제한으로 불가능하면 `MOTION_DIALOGUE_ISOLATED_PAGE=1`로 같은 제품 `MotionWebtoonPage`와 CSS를 격리 마운트할 수 있다. 이 모드는 보고서의 `isolatedPage`와 `scope`에 명시하며, 전체 앱 라우트 검증 통과로 보고하지 않는다.

신규 음성 UI만 확인할 때는 `MOTION_DIALOGUE_PANEL_ONLY=1`을 사용한다. 실제 `MotionCloudDialogueControls`, 내부 `MotionCustomVoiceLibrary`, 음성 hook과 제품 CSS를 마운트하고 기존 편집기 열 너비를 재현한다. 복구 안내와 등록 폼을 펼친 상태에서 375·1440px × light·dark·contrast의 터치 영역·넘침·잘림·대비를 확인한다. 이 모드는 `panelOnly`와 `scope`에 명시하며 영상 출력이나 전체 페이지 통과의 근거로 사용하지 않는다.

반복 계측 중 렌더러가 종료되는 환경에서는 `MOTION_DIALOGUE_LAYOUT_CASE=375-light`처럼 한 조건씩 독립 프로세스로 실행할 수 있다. 보고서의 `expectedLayoutCases`가 해당 한 조건만 표시하므로, 6조건 통과를 보고하려면 `375-light`, `375-dark`, `375-contrast`, `1440-light`, `1440-dark`, `1440-contrast` 각각의 성공 보고서를 확인해야 한다.
