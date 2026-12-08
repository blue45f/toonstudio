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

## current / target — 말끝 잘림과 생성 출처

### current: 확인된 동작과 한계

[클라우드 음성 합성](../../apps/web/src/domains/creator/promo/promo-cloud-voice.ts)은 생성된 음성이 대사 구간보다 0.08초 넘게 길면 `overrunClipIds`에 기록합니다. 실제 믹싱 길이는 생성 음성 길이, 대사 구간 길이, 영상의 남은 길이 중 최솟값입니다. 따라서 구간을 넘는 발화는 말끝이 잘릴 수 있으며, 경고 존재만으로 전체 대사가 보존된다고 판단하지 않습니다.

현재 API 결과는 provider·model·voice·생성 시각을 반환합니다. 그러나 [프로젝트 voiceover 자료형](../../apps/web/src/domains/creator/promo/promo-model.ts)은 파일 경로·볼륨·시작·길이 중심이고, [화자·클립 자료형](../../apps/web/src/domains/creator/promo/promo-voice-studio-model.ts)에는 클라우드 provider/model의 영구 저장 계약이 없습니다. 기존 정적 팩의 manifest와 프로젝트별 신규 음성 출처 기록을 혼동하지 않습니다.

### target: 아직 구현·검증 완료로 보지 않는 후속 작업

- 길이가 넘치는 대사의 구간 확장, 대사 분할, 사용자가 확인하는 재생성·재배치 선택지를 검토합니다. 자동 시간 축소나 잘림을 정상 완료로 숨기지 않습니다.
- 실제 생성 결과의 provider·model·voice, 원문·연기 지시의 식별값, 생성 시각, 출력 해시와 길이를 프로젝트에 어떻게 보관할지 계약을 설계합니다. 기존 프로젝트를 안전하게 읽는 이관 방식도 검증합니다.
- 비용과 원본 보존을 위한 후속 수용조건은 이미 생성된 원본 음성을 보존하고, 시간만 조정하는 재배치에서는 유료 재호출이 0회이며, 저장 실패 시 재생성 없이 같은 원본을 재저장하는 것입니다. 길이 조정·출처 저장을 구현할 때 이 조건을 별도로 검증하며, 이번 실행 준비성 수정에서 구현된 것으로 보지 않습니다.
- 한국어·영어·일본어의 고유명사, 숫자, 의성어, 짧은 감탄과 긴 문장에 대해 누락·추가·재작성, 말끝, 캐릭터 일관성과 자막·립싱크를 확인합니다.
- OpenAI Realtime을 추가한다면 오디오 조각 수집·완료 상태·파일 인코딩, 보이스 재매핑과 원문 낭독 품질을 검증합니다. 연결 성공만으로 오디오툰 제작 품질을 통과시키지 않습니다.

위 항목은 이번 실행 준비성 수정의 완료 항목이 아닙니다.

## 검증 범위와 성공 기준

| 범위 | 확인 방법·성공 기준 | 이번 문서에서의 구분 |
|---|---|---|
| 현재 모델·실행 관문 | core/controller/admission 소스와 계약 테스트 대조 | current 구현 확인 |
| 정적 팩 | manifest와 Git tree의 32개 파일·크기·음색 대조 | current 목록 확인 |
| UI 요청 경계 | 차단·미확인·ready 상태, 상태 재조회, 생성 호출 유무 회귀 테스트 | 테스트 실행 결과는 해당 변경의 검증 기록에 남김 |
| 실제 유료 음성 | 승인 범위의 시험 대본에서 생성 성공·비용·지연 측정 | 상태 GET이나 mock 테스트로 대체 불가 |
| 문장 완전성 | 원문과 실제 청음 대조, 말끝 잘림·누락·추가 없음 | target 품질 검증 |
| 저장·재열기·내보내기 | 동일 음성 바이트와 타이밍 유지, 다른 기기·브라우저 확인 | 해당 경로별 실측 필요 |
| 프로젝트 생성 출처 | provider/model/voice·출력 해시의 저장·복원 계약 | target 설계·검증 |

## 승인 범위와 실패 복구

책임 주체는 저장소·서비스 소유자이며, 현재 사용자 지시 또는 유효한 상시 승인 범위와 예산 안에서 진행합니다. 이미 유효한 승인에 별도 대기 절차를 추가하지 않습니다. 작업 입력은 대상 공급자·모델, 대본·캐릭터 기준 음성, 예산, 새 파일 경로, 허용 지연과 타이밍 기준입니다.

기존 MP3와 운영 플래그를 보존하고, 신규 결과는 기존 파일을 덮어쓰지 않는 경로에서 먼저 검증합니다. 성공 기준은 원문 완전성, 확인된 음색·발음, 실제 길이에 맞춘 영상 타이밍, 저장·재열기·내보내기 일관성과 허용 예산 준수입니다.

실패하거나 비용이 허용 범위를 벗어나면 [현재 운영 정책](./creator-intelligence-paid-ai.md)의 복구 경로에 따라 해당 생성 경로를 비활성화하고 기존 파일 재생을 유지합니다. 타임아웃 후 결과가 불명확하면 다른 유료 공급자나 새 멱등키로 자동 재생성하지 않습니다. 코드 병합과 운영 배포, 공급자 실사용 검증은 각각 별도로 기록합니다.
