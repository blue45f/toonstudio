# 오디오툰 음성 수명주기

상태: current / migration / target 구분

검토일: 2026-12-09

이 문서는 현재 음성 생성 경로, OpenAI TTS 종료가 미치는 범위, 기존 오디오 보존과 후속 검증 기준을 정리합니다. 운영 설정 조회, 코드 검증, 실제 공급자 생성과 운영 배포를 구분하며, 문서·UI 보완을 이유로 유료 실행을 자동 활성화하지 않습니다.

## current — 실제 생성 경로와 실행 관문

[음성 생성 API](../../apps/api/src/modules/creator-intelligence/creator-intelligence-core.ts)의 `voice/synthesize`는 `gemini`와 `deepgram`만 허용합니다.

| 항목 | 현재 구현 |
|---|---|
| Gemini 기본 모델 | `gemini-3.8-flash-lite-tts` |
| Gemini 모델 설정 | `GEMINI_TTS_MODEL`; 현재 allowlist는 기본 모델과 `gemini-3.8-flash-tts` |
| Gemini 요청·결과 | Google Interactions API, 원문과 연기 지시, WAV |
| Deepgram 기본 모델 | `aura-2-thalia-en`; `DEEPGRAM_TTS_MODEL` 설정 가능 |
| Deepgram 언어·결과 | 영어 전용 입력 검사, MP3 |
| 서버 입력·출력 제한 | 대사 1~1,500자, 음성 최대 4MiB, 외부 요청 제한 시간 45초 |

`voice.<provider>.status=ready`는 기능 플래그와 서버 키의 설정 상태입니다. 실제 실행 준비성은 [유료 실행 운영 정책](./creator-intelligence-paid-ai.md)의 `paidExecution.enabled=true`, `reason=ready`를 함께 만족해야 합니다. production에서는 분산 비용 보호 연결도 서버가 검사합니다. 개발 환경의 `distributed=false`만으로 실패를 판정하지 않습니다.

화면에서는 [공통 실행 상태 판정](../../apps/web/src/domains/creator/promo/promo-cloud-voice-availability.ts)을 사용해 공급자 준비와 서버 실행 허용을 함께 판단합니다. 차단·미확인 상태에서 클라우드 생성 요청을 시작하지 않고, 상태 다시 확인과 기존 시스템 음성 경로를 제공합니다. [컴포넌트 회귀 테스트](../../apps/web/src/domains/creator/promo/PromoVoiceDirector.cloud.test.tsx)는 이 요청 경계를 확인하며 실제 유료 음성 품질을 검증하는 시험은 아닙니다.

2026-12-09 분석 시점의 읽기 전용 `/api/creator-intelligence/status` 조회에서는 Gemini·Deepgram 설정이 `ready`였지만 `paidExecution.enabled=false`, `distributed=false`, `reason=disabled`였습니다. 이는 해당 시점의 관측이며 이후 운영 상태를 고정해 설명하지 않습니다. 실행 비활성은 OpenAI 종료와 다른 원인입니다. 공급자 키 유효성·잔액·쿼터·실제 생성 성공은 이 조회만으로 확인되지 않습니다.

## migration — 2027-01-06 OpenAI TTS 종료

[OpenAI 종료 일정](https://developers.openai.com/api/docs/deprecations)에 따르면 다음 모델의 종료 예정일은 2027-01-06입니다.

- `tts-1`
- `tts-1-hd`
- `gpt-4o-mini-tts`
- `gpt-4o-mini-tts-2025-03-20`
- `gpt-4o-mini-tts-2025-12-15`

공식 권장 모델 `gpt-realtime-2.1-mini`는 Realtime API를 사용합니다. [Text to speech 안내](https://developers.openai.com/api/docs/guides/text-to-speech)는 이 모델이 `/v1/audio/speech`의 지원 모델이 아님을 명시하므로, 기존 요청의 모델명만 치환하는 방식은 사용할 수 없습니다.

현재 ToonStudio의 위 생성 API에는 OpenAI TTS provider가 없습니다. 이번 종료에 대해 확인된 의존은 아래 정적 팩의 생성 출처입니다. 다른 제작 스크립트·개인 작업 환경이나 이후 추가된 경로까지 미사용으로 단정하지 않고, 확장·재생성 작업 때 해당 호출 경로를 다시 확인합니다.

## current — 기존 MP3 32개 보존

2026-12-09에 검토한 `b5f126eb5c332387d78ebbc87032a3fa665c95ab`의 manifest와 Git tree를 대조했습니다.

| 자료 | 기록된 생성 모델 | MP3 수 | 파일 바이트 합계 |
|---|---|---:|---:|
| 기본 오디오툰 팩 | `gpt-4o-mini-tts-2025-12-15` | 20 | 2,767,872 |
| pro-v3 다국어·감정 팩 | `gpt-4o-mini-tts` | 12 | 1,963,008 |
| 합계 | 기존 OpenAI TTS 출력 | 32 | 4,730,880 |

근거는 [기본 팩 manifest](../../apps/web/public/assets/ai-starter-pack/audiotoon/manifest.json), [기본 MP3 경로](../../apps/web/public/assets/ai-starter-pack/audiotoon), [pro-v3 manifest](../../apps/web/public/assets/ai-starter-pack/pro-v3/audiotoon/manifest.json), [pro-v3 MP3 경로](../../apps/web/public/assets/ai-starter-pack/pro-v3/audiotoon)입니다.

이미 저장된 MP3를 재생하는 데 원래 생성 모델을 다시 호출할 필요는 없습니다. 모델 종료를 이유로 파일을 삭제하거나 자동 재생성하지 않습니다. 기존 파일 경로, 모델·보이스 출처, 존재하는 해시와 공개 고지를 보존하며, 새 모델로 생성하지 않은 파일의 manifest 모델명만 바꾸지 않습니다.

정적 파일 존재와 크기 확인은 모든 클립의 청음·원문 일치·CDN 전달·영상 내보내기 검증과 다릅니다. manifest의 권리 표기도 생성 당시 기록이며 독립적인 권리 검토 완료를 의미하지 않습니다.

## migration — 동일 캐릭터의 신규 대사와 음색

[Realtime 현재 음성 목록](https://developers.openai.com/api/docs/guides/realtime-conversations#voice-options)에는 `onyx`, `nova`가 없습니다. 기존 팩의 해당 사용량은 다음과 같습니다.

| 원래 음색 | 기본 팩 | pro-v3 | 합계 |
|---|---:|---:|---:|
| `onyx` | 3개 클립 | 2개 클립 | 5개 클립 |
| `nova` | 3개 클립 | 1개 클립 | 4개 클립 |
| 합계 | 6개 클립 | 3개 클립 | 9개 클립 |

따라서 32개 중 9개 클립은 원래 보이스 지정을 Realtime에 그대로 옮길 수 없습니다. 기존 MP3의 재생에는 영향이 없으며, 같은 캐릭터의 추가 대사·수정 대사를 생성할 때 음색 재선정과 청음 검수가 필요합니다. 이름이 같은 보이스가 있더라도 모델 간 발음·연기·재생 길이의 동일성을 가정하지 않습니다.

현재 Gemini·Deepgram 경로의 품질을 먼저 확인할 수 있습니다. OpenAI Realtime 지원 추가는 별도 구현 범위이며, 이번 상태 판정 보완으로 해당 전환까지 완료했다고 보고하지 않습니다.

## current — 원본 보관, 타이밍 확인과 생성 출처

### 생성한 음성을 자르지 않고 재배치

[클라우드 음성 합성](../../apps/web/src/domains/creator/promo/promo-cloud-voice.ts)은 API에서 성공 응답을 받으면 오디오를 디코딩하기 전에 [원본 보관 목록](../../apps/web/src/domains/creator/promo/promo-cloud-voice-cache.ts)에 넣습니다. 원본의 식별값은 공급자·원문·연기 지시·보이스·언어로 구성하고, 대사 시작 시간과 배정 길이는 포함하지 않습니다. 시간만 바꾼 요청은 같은 음성 바이트를 재사용합니다.

실제 오디오 길이가 대사 구간이나 영상의 남은 길이를 넘으면 `needs_timing`으로 반환합니다. 비교에는 출력 오디오 한 샘플의 반올림 오차만 허용합니다. 이 상태에서는 잘린 WAV를 만들거나 기존 내레이션을 교체하지 않습니다. 전체 원본이 들어가는 구간을 마련한 뒤 다시 적용해야 합니다.

[편집 화면](../../apps/web/src/domains/creator/promo/StudioPromoPage.tsx)의 보관 음성 적용은 `cacheOnly` 경로를 사용합니다. 입력 내용이나 생성 설정이 달라져 일치하는 원본이 없으면 새 API 요청 없이 중단합니다. 새 유료 생성은 사용자가 생성 동작을 선택하고 서버 실행 관문을 통과할 때만 가능합니다. 원본이 있는 대사는 이때도 재사용하며, 누락된 대사만 요청합니다.

음성 가져오기·혼합 실패, 중간 대사의 API 실패 또는 취소가 발생해도 이미 받은 성공 응답을 자동 삭제하지 않습니다. 기존 내레이션은 새 결과를 가져와 적용하기 전까지 유지됩니다. 보관 공간이 부족하면 다음 유료 요청을 시작하기 전에 중단하며, 오래된 원본을 자동으로 밀어내지 않습니다. 응답을 받지 못한 타임아웃은 원본이 확보된 것으로 간주하지 않으며, 공통 유료 요청의 멱등키·재시도 정책을 변경하지 않습니다.

혼합에서는 원본 버퍼 전체를 배치하고 발화의 시작·끝에 별도 페이드를 넣지 않습니다. 생성 출처가 있는 내레이션은 [미리보기·Remotion 음량 함수](../../apps/web/src/domains/creator/promo/promo-model.ts)와 [브라우저 영상 저장의 오디오 예약](../../apps/web/src/domains/creator/promo/promo-recording-audio.ts)에서도 구간 전체의 음량을 유지합니다. 사용자가 업로드하거나 로컬에서 녹음한 기존 내레이션의 페이드 동작은 유지됩니다.

### 저장되는 자료와 보관 범위

[생성 출처 계약](../../apps/web/src/domains/creator/promo/promo-voice-generation.ts)은 `voiceover.generation`의 선택 필드로 추가됩니다. 대사별로 실제 응답의 공급자·모델·보이스·생성 시각, 디코딩한 오디오 길이와 적용 시작 시간을 기록합니다. SHA-256을 지원하는 환경에서는 입력 식별값과 원본 오디오 바이트의 해시도 기록합니다. 출력 해시는 개별 원본의 해시이며 혼합 WAV의 해시와는 다릅니다. 응답에 없는 모델·보이스·시각을 현재 기본 설정으로 채우지 않습니다.

출처를 저장하지 않은 기존 프로젝트도 그대로 읽습니다. 공급자 이름은 실행용 열거형과 분리한 길이 제한 문자열이므로, 과거 공급자가 퇴역해도 저장된 모델명·보이스·시각을 바꾸지 않습니다. 출처 버전·대사 개수·ID 중복·문자열 길이·숫자 범위·시각·해시 형식을 검사합니다.

최종 내레이션 WAV와 생성 출처는 프로젝트 JSON, 로컬 초안 재열기와 Remotion ZIP에 유지됩니다. [Remotion 내보내기](../../apps/web/src/domains/creator/promo/promo-remotion.ts)는 출처 parser 모듈도 함께 넣어 독립 렌더 킷의 의존성을 보존합니다.

**미적용 원본 보관 목록은 현재 탭의 메모리에 있습니다.** 같은 탭 안에서 화면을 다시 열거나 프로젝트를 바꾸어도 유지되지만, 새로고침하거나 탭을 닫으면 사라지므로 그 전에 필요한 원본을 다운로드해야 합니다. 개별 원본을 프로젝트 JSON이나 로컬 초안에 영구 저장하는 계약과는 다릅니다. 프로젝트를 다시 열었을 때 최종 혼합 음성과 출처가 복원되는 것과, 개별 대사를 비용 없이 다시 혼합할 수 있는 원본 목록이 복원되는 것을 구분합니다.

### target — 추가 품질 검증과 영구 보관

- 개별 생성 원본의 영구 저장·복구를 추가한다면 용량 제한, 저장 충돌, 다른 기기·브라우저에서의 복원과 재배치까지 별도로 검증합니다.
- 한국어·영어·일본어의 고유명사, 숫자, 의성어, 짧은 감탄과 긴 문장에 대해 누락·추가·재작성, 말끝, 캐릭터 일관성과 자막·립싱크를 확인합니다. mock 오디오 테스트는 공급자의 실제 낭독 품질을 판정하지 않습니다.
- OpenAI Realtime을 추가한다면 오디오 조각 수집·완료 상태·파일 인코딩, 보이스 재매핑과 원문 낭독 품질을 검증합니다. 연결 성공만으로 오디오툰 제작 품질을 통과시키지 않습니다.

## 검증 범위와 성공 기준

| 범위 | 확인 방법·성공 기준 | 이번 문서에서의 구분 |
|---|---|---|
| 현재 모델·실행 관문 | core/controller/admission 소스와 계약 테스트 대조 | current 구현 확인 |
| 정적 팩 | manifest와 Git tree의 32개 파일·크기·음색 대조 | current 목록 확인 |
| UI 요청 경계 | 차단·미확인·ready 상태, 상태 재조회, 생성 호출 유무 회귀 테스트 | 테스트 실행 결과는 해당 변경의 검증 기록에 남김 |
| 실제 유료 음성 | 승인 범위의 시험 대본에서 생성 성공·비용·지연 측정 | 상태 GET이나 mock 테스트로 대체 불가 |
| 타이밍·원본 재사용 | 넘치는 원본은 적용 중단, 시간만 변경하거나 가져오기를 재시도할 때 추가 유료 요청 0회 | renderer·편집 화면 회귀 테스트, 실행 결과는 해당 변경의 검증 기록에 남김 |
| 문장 완전성 | 원문과 실제 청음 대조, 누락·추가·재작성 없음 | target 실제 공급자 품질 검증 |
| 저장·재열기·내보내기 | 최종 음성 바이트와 생성 출처의 JSON·초안·Remotion ZIP 보존 | 프로젝트·IndexedDB·렌더 킷 회귀 테스트, 다른 기기·브라우저 실측은 별도 |
| 프로젝트 생성 출처 | 실제 provider/model/voice·생성 시각·길이·배치·선택 해시의 저장·복원, 구 프로젝트 호환 | current 선택 계약과 parser·왕복 테스트 |
| 미적용 개별 원본 | 현재 탭에서 보관·다운로드·재배치 | current 탭 메모리 보관; 새로고침 이후 영구 복구는 target |

## 승인 범위와 실패 복구

책임 주체는 저장소·서비스 소유자이며, 현재 사용자 지시 또는 유효한 상시 승인 범위와 예산 안에서 진행합니다. 이미 유효한 승인에 별도 대기 절차를 추가하지 않습니다. 작업 입력은 대상 공급자·모델, 대본·캐릭터 기준 음성, 예산, 새 파일 경로, 허용 지연과 타이밍 기준입니다.

기존 MP3와 운영 플래그를 보존하고, 신규 결과는 기존 파일을 덮어쓰지 않는 경로에서 먼저 검증합니다. 성공 기준은 원문 완전성, 확인된 음색·발음, 실제 길이에 맞춘 영상 타이밍, 저장·재열기·내보내기 일관성과 허용 예산 준수입니다.

실패하거나 비용이 허용 범위를 벗어나면 [현재 운영 정책](./creator-intelligence-paid-ai.md)의 복구 경로에 따라 해당 생성 경로를 비활성화하고 기존 파일 재생을 유지합니다. 타임아웃 후 결과가 불명확하면 다른 유료 공급자나 새 멱등키로 자동 재생성하지 않습니다. 코드 병합과 운영 배포, 공급자 실사용 검증은 각각 별도로 기록합니다.
