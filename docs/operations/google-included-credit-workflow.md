# 무료·구독 포함 크레딧 운영 지침

검토 기준: 2026-12-21

상태: `current` — 계정별 혜택 확인 기준, 수동 제작 팩·가져오기 경로, `2026-12-20` Flow 영상 크레딧(`8,557 → 0`) 소진·검수 기록, `2026-12-21` Google AI Ultra 8대 지갑 통합 허브·`Nano Banana 3` 0크레딧 111개 WebP + 24종 레퍼런스 팩·78종 투명 주얼 아이콘, 및 **Flow Music(`Lyria 4` · `Split stems` · `Veo` 뮤직비디오) 잔여 크레딧 전량 소진(`30,530 → 30,375 → 0 cr`, `tokens_remaining: 0`, 추가 결제 `$0`)과 5대 다각화 미디어 팩(64파일 `35.95 MiB`) 전 화면 배선**을 반영했다. `target` — 다음 월간 갱신 주기(`2027-01`) 이후 추가 시즌 OST·트레일러 제작 시 동일 무과금 절차를 재사용한다.

이 문서는 실행 정책과 제작 순서다. 문서·프롬프트·CLI 설치·API 키 존재는 계정 검증이나 실제 생성 증거가 아니다. [Google Flow 제작 명세](google-flow-production-brief.md)의 6개 장면은 `2026-12-20` 실제 생성·시각 검수·코드 반영을 완료했으며, 전체 출처와 잔액 변화는 [Google Flow 아틀리에 미디어 원장](../asset-provenance/google-flow-atelier-media.md)에 기록한다.

### 연동 문서·앱 허브 바로가기
- **앱 내 8대 지갑 통합 허브 (`plan-only`):** `/settings/integrations?view=guide#google-ultra-hub` ([GoogleAiUltraEcosystemHub](../../apps/web/src/domains/integrations/GoogleAiUltraEcosystemHub.tsx))
- **장편 세계관 Context Caching·Batch 워크벤치:** `/studio/ai-lab#gemini-cache-batch` ([GeminiCacheBatchWorkbench](../../apps/web/src/domains/creator/ai/GeminiCacheBatchWorkbench.tsx))
- **Gemini 검색 그라운딩·URL Context·Files API(자동 삭제):** `/studio/ai-lab#gemini-grounding-files` ([GeminiGroundedResearchAndFilePanel](../../apps/web/src/domains/creator/ai/GeminiGroundedResearchAndFilePanel.tsx))
- **Chrome 온디바이스 Gemini Nano 로컬 덱 (`₩0`·무키):** `/studio/ai-lab#ai-credit-cascade` ([ChromeGeminiNanoLocalDeck](../../apps/web/src/domains/creator/ai/ChromeGeminiNanoLocalDeck.tsx))
- **Whisk·Flow 3슬롯 재료(Ingredients) 일관성 팩:** `/studio/ai-lab` · 캐릭터 일관성 패널 ([GoogleWhiskIngredientsDrawer](../../apps/web/src/domains/creator/ai/GoogleWhiskIngredientsDrawer.tsx))
- **NotebookLM 입문 소스 팩:** [NotebookLM 온보딩 팩](notebooklm-onboarding-pack.md)
- **Colab GPU 오프로드 노트북 4종:** [tools/colab/README.md](../../tools/colab/README.md)
- **모션 웹툰 Flow Music(`Lyria 4`) 스코어·믹스 패널:** `/studio/motion-webtoon` ([MotionWebtoonFlowMusicPanel](../../apps/web/src/domains/creator/motion-webtoon/MotionWebtoonFlowMusicPanel.tsx))

## 목차

- [1. 현재 기능과 요청 정책](#1-현재-기능과-요청-정책)
- [2. 서로 다른 지갑과 한도](#2-서로-다른-지갑과-한도)
- [3. 실행 전 확인](#3-실행-전-확인)
- [4. 도구별 실행 경로](#4-도구별-실행-경로)
- [5. 제작과 기존 화면 연결](#5-제작과-기존-화면-연결)
- [6. 중단·복구·완료 보고](#6-중단복구완료-보고)
- [7. 2026-12-20 실행 감사 기록](#7-2026-12-20-실행-감사-기록)

## 1. 현재 기능과 요청 정책

ToonStudio의 제작 팩은 장면·참고 자료·음악 프롬프트와 예상 비용을 만들고, 사용자가 확인한 잔액을 입력받는다. `plan-only`이며 Google 계정의 잔액을 자동 조회하거나 외부 생성 요청·결제 차단을 실행하지 않는다.

다음 값은 무료·구독 포함 자원만 쓰겠다는 요청이다. 외부 공급자가 설정을 적용했다는 응답으로 사용하지 않는다.

```json
{
  "executionMode": "plan-only",
  "billingGuardEnforced": false,
  "accountVerified": false,
  "spendingPolicy": { "requestedMaxOverageUsd": 0 }
}
```

`spendingPolicy.requestedMaxOverageUsd:0`은 과금 상한을 요청하는 메타데이터다. 실제 하드 과금 제한으로 표시하지 않는다. 수동 확인 기록과 앱이 반환한 검증 상태를 구분하며, 확인하지 않은 잔액은 `null`, 확인한 0은 소진으로 처리한다.

## 2. 서로 다른 지갑과 한도

아래 공개 제공량은 계정의 현재 잔액이 아니다. 지역·계정·관리자·가족 공유·기능별 자격은 실제 서비스 화면에서 확인한다.

| 구분 | 공개 정책 참고 | 운영 기록 |
| --- | --- | --- |
| Flow 영상 | Ultra 5x 월 10,000·20x 월 25,000과 일일 50 크레딧. [현재 비용·갱신 안내](https://support.google.com/flow/answer/16526234?hl=en) | 무료·구독 발급분의 실제 남은 영상 크레딧, 갱신 시점, 공유 소비 |
| Flow 이미지 | 생성·업스케일은 현재 0크레딧. Nano Banana 3 Ultra 공개 일일 한도는 네이티브 1K 600회·2K 300회. [이미지 한도](https://support.google.com/flow/answer/16729550?hl=en) | 선택한 모델·해상도의 일일 남은 횟수. 영상 예산에 합산하지 않음 |
| Flow Music | Ultra 혜택은 별도 월 30,000 음악 크레딧. [Google One 안내](https://support.google.com/googleone/answer/16286513?hl=en) | 실제 음악 잔액·만료·트랙 비용. 영상 지갑과 분리 |
| Antigravity·agy | 구독 기본 사용량과 추가 AI 크레딧 사용 설정을 구분. [CLI 크레딧](https://antigravity.google/docs/cli/credits/) | 인증 모드·모델 사용량·`useG1Credits:false` 확인 |
| AI Studio 웹 | 구독 기반 웹 한도와 유료 API 키 모드가 별도. [Google AI plans](https://aistudio.google.com/docs/google-ai-plans) | 현재 선택한 인증·사용 경로와 남은 웹 한도 |
| Google Cloud·Gemini API | 별도 수령하는 월 프로모션: Ultra 5x $40·20x $100, 발급분은 12개월 유효. [수령 조건](https://aistudio.google.com/docs/google-ai-plans) | 발급 완료 여부·대상 결제 계정·프로젝트·실제 USD 잔액·모델 적용 범위 |
| OpenAI API | 대상 ChatGPT 구독의 별도 API 발급 혜택. [공식 조건](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions) | 실제 연결된 API 조직과 무료 발급분. ChatGPT·Codex 사용량과 분리 |
| Claude API | 대상 Max·Ultra·Team의 별도 Console 조직 발급 혜택. [공식 조건](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) | 수령 조직·실제 무료 발급분·대상 모델·만료. Claude 앱·Code 사용량과 분리 |

Flow의 일일·월간 영상 제공분은 이월되지 않는다. 이미지 일일 한도는 모델 또는 공유 모델 풀의 첫 생성 후 24시간 기준이다. 모든 서비스의 갱신을 특정 지역 자정으로 가정하지 않는다.

음악 트랙의 실제 비용이 미확인이면 `UNKNOWN` 또는 `null`로 남긴다. 공개 예시의 곡 수를 고정 단가로 역산하지 않는다. [Flow Music 가격 화면](https://www.flowmusic.app/pricing)에서 계정에 적용되는 조건을 확인한다.

## 3. 실행 전 확인

생성 또는 유료 API 경로로 넘어가기 전에 다음을 확인한다. 인증 없이 가능한 코드·기획 작업은 계속할 수 있다.

1. **계정과 사용 범위:** 승인된 사용자 계정, 구독 단계, 관리자 여부, API 조직·프로젝트가 맞는지 확인한다. 설치된 CLI나 키 존재만으로 Flow 인증을 인정하지 않는다.
2. **무료 출처와 실제 잔액:** 이미 발급된 무료·구독 포함 자원인지 확인한다. 제공 예정량·구매 크레딧·다른 계정의 잔액을 예산에 넣지 않는다.
3. **사용 조건:** 모델·해상도·길이·출력 수·우선순위·리전과 실제 표시 비용을 확인한다. 영상은 표준 우선순위·샷당 출력 1개 기준으로 예상하며, 변경하면 다시 계산한다.
4. **만료와 동시 사용:** 갱신·만료, 다른 기기·가족·조직의 소비, 진행 중 요청과 아직 반영되지 않은 비용을 고려한다. 요청 직전과 완료 후 해당 지갑을 다시 확인한다.
5. **추가 결제 경로:** 구매·자동 충전·후불 전환을 사용하지 않는다. 무료 잔액 부족 시 유료 자원으로 넘어갈 수 있거나 그 여부가 미확인이면 실행을 보류한다.
6. **요청 한도:** 한 배치의 출력 수와 재시도 수를 정하고 확인한 예산 안에서 시작한다. 먼저 결과 1개를 검수한 뒤 유효한 작업을 추가한다.
7. **기록:** 비밀값 없이 확인 시점, 대상 서비스, 자금 출처, 잔액·한도, 선택 설정, 예상 비용, 실제 결과를 남긴다.

Cloud 프로모션의 수령 가능 여부와 추가 결제 없이 실행 가능한지는 별개다. AI Studio의 현재 Prepay 안내에는 새 결제 계정의 최소 $5 충전과 프로모션 적용을 위한 양수 유료 잔액 조건이 있다. 이 작업 범위에서는 그 충전·유료 활성화를 자동으로 수행하지 않는다. 기존 계정도 프로모션 적용과 유료 잔액으로의 전환 가능성을 확인한다. [공식 수령·결제 조건](https://aistudio.google.com/docs/google-ai-plans)

## 4. 도구별 실행 경로

### Flow 웹

승인된 Browser로 [공식 Flow](https://flow.google.com)를 열고 정상 로그인 흐름을 사용한다. 프로필·크레딧 이용 내역·현재 생성 설정에서 확인한다. MFA나 계정 선택이 필요한 경우 해당 브라우저의 정상 인계 절차를 따른다. 쿠키 복제, 세션 추출, 비공개 API, reCAPTCHA 우회, 차단을 피해 새 세션을 반복하는 자동화는 사용하지 않는다.

비공식 CLI/MCP의 설치를 인증이나 무료 사용 가능성으로 해석하지 않는다. 이 지침에는 비공식 도구의 전역 설치·MCP 등록·생성 명령 예제를 두지 않는다.

### Antigravity CLI

기존 공식 `agy`를 먼저 확인하고 [공식 다운로드](https://antigravity.google/download/)·[인증 문서](https://antigravity.google/docs/install/)를 따른다. 구독 기본 사용량으로 기획·개발을 진행하고, 설정의 `useG1Credits:false`를 유지해 기본 한도 소진 시 개인 AI 크레딧을 사용하는 전환을 끈다. [설정의 의미](https://antigravity.google/docs/cli/credits/)

`useG1Credits:false`는 agy의 설정이며 Flow·Cloud·다른 공급자의 결제를 차단하는 전역 장치가 아니다. Gemini API 키나 ADC 모드는 별도 API 경로로 점검한다. [Headless 실행](https://antigravity.google/docs/cli/headless/)도 기존 인증을 이용하므로 인증 모드 확인을 생략하지 않는다. 이번 [제작 명세](google-flow-production-brief.md)의 agy 사용은 기획이며 Flow 이미지·영상 생성이 아니다.

### Cloud API와 샘플 MCP

[GoogleCloudPlatform GenMedia MCP](https://github.com/GoogleCloudPlatform/genmedia-creative-studio/blob/main/experiments/mcp-genmedia/README.md)는 Cloud 공개 API를 호출하는 샘플이며 공식 지원 제품은 아니다. 필요한 기능만 평가하고 대상 프로젝트·인증·리전·실제 적용되는 무료 발급분을 확인한 뒤 사용한다. Flow 웹 구독 크레딧으로 API 비용을 낼 수 있다고 가정하지 않는다.

API 모델 지원과 가격은 Flow 웹의 모델 목록과 따로 확인한다. API 연결이 없거나 무료 범위를 확인할 수 없으면 제작 팩을 준비하고 공식 웹의 수동 작업으로 이어간다.

### OpenAI·Claude의 별도 무료 API 발급분

대상 구독이라는 사실만으로 무료 API 잔액을 채우지 않는다. 공식 화면에서 실제 수령한 조직, 적용 모델·기간·남은 금액을 확인한 경우에만 기획 검토·프롬프트 개선·번역·품질 검수 등 필요한 작업에 배정한다. Google 잔액과 합산하거나 다른 서비스의 한도 소진을 이유로 유료 API를 대신 사용하지 않는다.

## 5. 제작과 기존 화면 연결

1. [6개 장면 제작 명세](google-flow-production-brief.md)에서 공개적인 제품 개념과 성인 오리지널 인물을 고정한다. 비밀값·불필요한 저장소 소스·사용자 원고를 모델에 전달하지 않는다.
2. Nano Banana 3의 해당 설정에 0크레딧과 일일 잔여 횟수가 표시되는지 확인하고 기준 컷 1장을 만든다. 선화·색·인물·손·도구·원근을 먼저 검수한다.
3. 통과한 기준 이미지를 참고 자료로 사용해 Flow에서 필요한 장면을 생성한다. 8초 기획도 서비스의 모델·길이·출력 수·우선순위·실제 총비용을 확인한 뒤 실행한다.
4. 배경 음악이 필요하면 Flow Music의 별도 한도와 비용을 확인해 제작한다. 0크레딧 이미지 생성으로 영상 크레딧을 소진했다고 보고하지 않는다.
5. 결과 파일과 프롬프트·설정·검수 결과를 보존한다. 원본 비율을 유지하고 웹용 사본만 최적화한다. 제작 이미지로 실제 제품 화면이나 구현 검증 결과를 대신하지 않는다.
6. `/showcase/promo`에서 기존 Flow 영상 가져오기를 사용한다. [PromoGoogleFlowBridge](../../apps/web/src/domains/creator/promo/PromoGoogleFlowBridge.tsx)의 현재 연결 범위는 MP4/WebM 최대 120MiB, 로컬 미리보기, SRT/VTT 짝맞추기, 대표 프레임을 콘티 컷으로 추가하기와 실행 취소다.

프롬프트·JSON 복사와 파일 저장은 수동 전달이다. 외부 생성·다운로드·전체 영상 편집 저장·배포가 자동 완료됐다고 표시하지 않는다. [프로젝트 스킬](../../.agents/skills/toonstudio-google-flow-media/SKILL.md)의 아트 디렉션과 실제 화면 검수를 함께 따른다.

## 6. 중단·복구·완료 보고

- **한도 부족·미확인:** 생성 요청을 멈추고 해당 지갑을 확인한다. 계획·예산 정리와 기존 결과의 검수·편집은 계속한다.
- **출력 실패·진행 중:** 결과 상태와 반영된 비용을 먼저 확인한다. 미완료 요청을 무제한 재전송하지 않는다.
- **품질 실패:** 손·도구·시선·원근·한 장면 한 동작 등 실패 원인을 좁힌 뒤 필요한 설정만 수정한다. 새 요청의 비용과 한도를 다시 확인한다.
- **복구:** 원본·선별본·요청 식별자·관찰한 비용을 대조하고 중복 요청을 피한다. 계정 이메일·키·쿠키·인증 코드는 저장소나 보고서에 넣지 않는다.
- **완료 보고:** 계획, 실제 생성, 검수 통과, 파일 가져오기, 코드 반영, 운영 배포를 각각 구분한다. 생성 수·성공/실패 수·각 지갑의 관찰된 변화·미확인 항목을 적는다.

잔여 크레딧 소진은 올바른 계정의 해당 무료·구독 지갑에서 실제 소진을 확인했을 때만 보고한다. 공개 제공량을 다 쓴 것으로 계산하거나 프롬프트 작성·설치·모의 결과를 소비 증거로 사용하지 않는다.

## 7. 2026-12-20 실행 감사 기록

- **대상 지갑(Google Flow 웹 · Google AI Ultra 구독 포함분):** 시작 잔액 `8,557` 영상 크레딧(갱신 예정 `2027-01-03 19:04`, 미이월) → 종료 잔액 **`0`** 크레딧(`2026-12-20T10:38:25Z` 실관측, 순소진 `8,557` 크레딧, 추가 구매·자동 충전 `$0`). 워터마크 끔 상태를 유지했다.
- **Flow 이미지(`Nano Banana 3`, `2K`):** 전량 `0` 크레딧 표시를 확인한 뒤 빈 상태 6종, 제작·마켓 스테이지 3종, 14대 경로 세로 포스터 14종, 아틀리에 팀 6장면, 공방 시그니처 6종을 생성했으며 영상 지갑 차감은 `0`이었다.
- **Flow 영상(`Omni 1.2 Flash 720p` 주력, 초기 보정 `Veo 3.1 - Lite` 10 크레딧):** 14대 경로 데스크톱(`16:9`)·모바일(`9:16`) 배경 영상 28편(`2,592` 크레딧 + 보정 `58` 크레딧), 아틀리에 팀 6장면 8초 영상(`576` 크레딧, `9:16` 안전영역 통과 3편 파생 포함 총 9편 수록), 공방 시그니처 15초 영상 6편(`1,380` 크레딧, 실패 테이크 1건 자동 환불 `60` 크레딧 반영), 잔여분 마스터 아카이브 18팩(`3,951` 크레딧, Flow 클라우드 보관)을 순차 실행해 정확히 `0` 크레딧까지 활용했다.
- **Flow Music 지갑:** `www.flowmusic.app/pricing` 공개 표기(Ultra 월 30,000 음악 크레딧, 영상 지갑과 분리)만 확인했으며 별도 로그인 상태가 아니므로 잔액은 `null (별도 로그인 필요)`로 남기고 자동 로그인·우회를 수행하지 않았다.
- **앱 내 `plan-only` 경계 유지:** ToonStudio 앱의 제작 팩·구독 플레이북(`/settings/integrations`, `/showcase/promo`)은 여전히 `executionMode: "plan-only"`, `accountVerified: false`, `billingGuardEnforced: false`를 유지하며, 실제 생성·검수 자산은 정적 번들 및 [Google Flow 아틀리에 미디어 원장](../asset-provenance/google-flow-atelier-media.md)으로만 관리한다.

## 8. 2026-12-21 Google AI Ultra 생태계 확장 기록

- **Flow 이미지(`Nano Banana 3`, `2K`, `생성 시 0 크레딧` 확인):** `/about` 히어로(`creation-world{,-960}.webp`), `/learn/recipes` 3컷 문 시퀀스(`door-{closed,opening,reunion}.webp`), `/discover`·`/production` 샘플 표지(`night-mail-carrier-cover.webp`), 3D 스튜디오 씬 프리뷰 24종(`assets/studio/scene-template-previews/*.webp`) 등 총 29종을 0크레딧으로 생성·풀블리드 크롭·시각 검수 완료했다(영상 지갑 잔액 `0` 변동 없음, 추가 결제 `$0`).
- **Safari 호환 및 영상 다이어트:** 기존 `brand/page-guides/*.mp4` 8종을 `< 400 KB`(`277–367 KB`)로 경량화하고, 잠금 없는 4대 클립 풀(`brand-clips`, `tool-clips`, `page-clips`, `promo-chapter-loops`)과 `beta-promo`에서 Safari 재생 불가였던 VP9+Opus 61편을 포함한 총 119편을 H.264 `yuv420p` + AAC + `+faststart`로 변환해 `184.99 MiB`(`467.74 → 282.75 MiB`)를 절감했다.
- **NotebookLM·Colab·Whisk·Flow Music 상태 분리:** `2026-12-21` 확인 시 `notebook.google.com`·`colab.research.google.com`·`flow.google.com`은 로그인 상태였고 `labs.google/fx/tools/whisk`는 `flow.google.com/?from=whisk`로 통합 리다이렉트되었다. 반면 `aitestkitchen.withgoogle.com/tools/music-fx`는 `www.flowmusic.app/?utm_source=music-fx`로 이동하며 미로그인 상태(`null`, 별도 로그인 필요)였다. 앱은 자동 로그인이나 결제 우회를 수행하지 않으며, Colab `.ipynb` 4종(`tools/colab/`, 말풍선 OCR·번역 노트북 추가), NotebookLM 입문 소스 팩(`docs/operations/notebooklm-onboarding-pack.md`), Chrome 온디바이스 Gemini Nano 덱, Search Grounding·Files API 자동 삭제 워크벤치, Whisk 3슬롯 재료 팩, Motion Webtoon Flow Music 로컬 오디오 가져오기(세션 메모리 전용·Rights BOM 영수증)로 수동 실행과 안전한 로컬 통합을 제공한다.
- **2026-12-21 2·3차 0크레딧 비주얼 확충 및 일일 무료 할당 소진 원장(`$0` 추가 결제):**
  - **영상 지갑 재확인:** `2026-12-21` 실관측에서도 Flow 영상 지갑은 `0` 크레딧(`AI 크레딧 추가` 배너 표시, 과금 클릭 0건)이었다.
  - **저장소 수록 0크레딧 WebP(누적 111파일):** 1차 29파일 + 2차 에디토리얼 3파일(`ai-ondevice-nano-desk`, `ai-grounded-archive-desk`, `ai-whisk-ingredients-triptych`) + 3차 63개 기본 장면 파생 79파일(80파일 생성 후 IR 덱 SHA-256 잠금 대상 `feature-captures/character-workbench.webp` 1건은 원복 보존) = 총 **111개 WebP**를 전량 `생성 시 0 크레딧` 확인·풀블리드 크롭·시각 검수 통과 상태로 `main`(`#3906`, `5866026811`)에 반영했다.
  - **일일 무료 이미지 할당 소진 마스터 팩(Git 비추적, Flow 클라우드 보관):** 저장소 용량 보호를 위해 정적 번들 밖의 Flow 클라우드 프로젝트 `toonstudio-atelier-refresh`로 `Nano Banana 3` `x4`(`생성 시 0 크레딧` 매 클릭 검증) 연속 소진을 수행해 **`2K` 148장**(금일 `2K` 총 243장, 연속 `GEN_TIMEOUT` 도달 후 자동 전환) 및 **`1K` 580장**(145개 `x4` 배치 완료, 170개 대기열 전량 소진)을 추가 확보했다. `2026-12-21` 하루 0크레딧 생성 총합은 **823장**(유료 과금 `$0`)이다.
  - **5개 병렬 샤드 UI·텍스트 단순화:** `PersonalInferencePage`, `GoogleAiUltraEcosystemHub`, `IntegrationArtistGuide`, `AboutPage`, `StudioCompetitorBenchmarkPage`, `PromoGoogleAiProPackSection`, `WebtoonProcessPage`, `RecipesPage`, `CollaborationBoardPage`, `CreateStartGrandAtelierSection` 등 핵심 화면을 시각 우선 카드와 `<details>` 점진 공개로 재구성해 초기 노출 텍스트를 40~65% 줄이고, 실브라우저 10개 경로 × 데스크톱/모바일 × 3개 테마(44조합)에서 가로 오버플로 `0px`, 404 `0건`, 페이지 오류 `0건`, `test:a11y` 38/38 통과를 확인했다.
  - **Flow Music (`www.flowmusic.app` · `Lyria 4`) 로그인 세션 실측 및 16종 내장 큐 통합 (`$0` 추가 결제):**
    - `2026-12-21` 사용자 로그인 확인 후 실관측 잔액은 **`30,530` 크레딧**에서 시작해 표준 16무드 생성 후 `30,385` cr, 장편 2분 30초 OST 스위트 8편 추가 생성 후 **`30,375` 크레딧**(순소진 `155` cr, 클라우드 라이브러리 표시 77트랙, 추가 결제·업그레이드 클릭 0건)으로 확인했다.
    - 16종 표준 무드(`atelier-focus`..`citypop-night`) 전량을 FFmpeg 2-pass `-14 LUFS`(`TP=-1.0`, `LRA=11`, `48 kHz` 스테레오 `128 kbps` MP3, `8.58 MiB`, 16개 고유 SHA-256)로 마스터링해 `apps/web/public/audio/flow-cues/` + `manifest.json`에 수록했다(`playlist.json` 15곡 무수정 보존).
    - `/studio/motion-webtoon`, `/settings/integrations?view=guide#google-ultra-hub`, `/music`, `/showcase/promo` 4대 음악 표면에 클릭 시에만 `<audio controls preload="none">`를 마운트하는 미리듣기·적용·원클릭 가져오기를 연결했으며, 웹 앱 자체의 `plan-only` 경계(`accountVerified: false`, 쿠키·자격증명 비저장)는 그대로 유지한다.
  - **24종 웹툰 레퍼런스 팩·미참조 7종 배선·78종 투명 주얼 아이콘 (`yuva420p`):**
    - 로컬 0크레딧 `Nano Banana 3` 소진 마스터에서 선별한 24종 배경·조명 스터디(`apps/web/public/brand/atelier-reference-pack/ref-01..24.webp`, `1.88 MiB`)를 `/research/assets` (`AtelierReferenceMoodboardGallery.tsx`)에 4분류 필터·원클릭 다운로드·프롬프트 복사·3D 무대 진입 버튼과 함께 배선했다.
    - 미참조 상태였던 공개 에셋 7종(`beginner-1..4.webp`, `icon-nav-discover-cuts.webp`, `icon-nav-learn-collab.webp`, `scene-hero-living-atelier.webp`)을 실제 UI에 전량 연결해 미참조 생성 에셋 0건을 달성했다.
    - `flow.google.com`의 `Nano Banana 3` 일일 할당 소진 이후, Antigravity 내장 `Nano Banana`(`image-generator`, 추가 과금 `$0`)로 잠금 없는 78종 아이콘 전체를 3D 럭셔리 주얼 미니어처로 재생성·코너 BFS 투명 알파 매팅(`yuva420p`, `512`/`384`/`320px`)하고 6종 스프라이트 시트를 재조립했다(`84`파일 `2.99 MiB`, OKLCH 광학 입체 CSS 보강 포함).
  - **Flow Music 잔여 크레딧 전량 소진 (`30,375` → `0` cr, `2026-12-21T07:25:02Z`, `$0` 추가 결제) 및 5대 미디어 팩 전역 배선:**
    - `www.flowmusic.app` (`MEMBER`, Google AI Ultra) 잔액 `30,375` 크레딧(`tokens_remaining: 364,020`)을 `16:9 720p` `Veo` 뮤직비디오 20편(`12.5 cr/sec`, 편당 `1,125–1,870 cr`), 풀밴드 4스템 분리(`Split stems`) 4팩, 신규 `Lyria 4` 오디오 팩 및 클라우드 OST 아카이브 생성으로 정확히 **`0` 크레딧 (`tokens_remaining: 0`, 누적 `30,530` cr `100.00%` 소진, 유료 결제·충전 클릭 `0건`)**까지 활용했다.
    - 저장소에는 5대 다각화 팩 64개 고유 파일(`35.95 MiB`, SHA-256 중복 `0건`)을 수록하고, `flow-music-suite-catalog.ts`를 통해 `/music`(보컬 OST 12 · 4스템 인터랙티브 믹서 & `-9 dB` 대사 더킹), 웹툰 오디오 큐 디렉터(실음원 컷 전환·더킹 청음), `/showcase/promo`(8편 `Veo` `16:9` 뮤직비디오 시어터), `/settings/integrations?view=guide`(5팩 스위트 스트립), `/research/assets`(24종 배경 레퍼런스 공간음 원클릭 페어링), 버추얼 스튜디오(작업실 포커스 라디오 8곡 · 허들 자동 일시정지), `/studio/motion-webtoon`(멀티 카테고리 스위처)에 전량 연결했다.
  - **2026-12-21 야간 다중 구독 표면 전수 실측 및 잔여 할당 소진 (`$0` 추가 결제):**
    - **Google Flow 일일 영상 지갑 (`50 → 0` cr, `2026-12-21T14:21Z`):** 갱신된 일일 비이월 `50` 크레딧을 `Veo 3.1 - Lite`(`8s x1`, `5 cr`/편) 가로 `16:9` 5편 + 세로 `9:16` 4편(총 9편)으로 정확히 **`0` 크레딧**까지 소진했다.
    - **Google Flow 이미지 (`Nano Banana 3`, `2K`, `생성 시 0 크레딧` 확인):** 리서치 소스 표지 17종(`research-sources-20261008/*.webp` + `SOURCES.json` SHA-256 동기화), 화지·화구 매크로 10종(`atelier/{papers,media}/*.webp`), 오디오 가이드 커버 6종(`notebooklm-guide-covers/cover-01..06.webp`) 등 총 33종을 0크레딧 교체·수록했다.
    - **Flow Music (`0` cr 유지):** 잔액 `0`(`tokens_remaining: 0`) 상태에서 `Social video`(`10 FREE / DAY` 배지) 실행 시 잔액 부족 오류로 차단됨을 실측 확인하고, 기보유 클라우드 `Veo` 뮤직비디오 아카이브 미수록 6곡을 `9:16` 12초 하이라이트로 리프레임해 Flow 네이티브 `9:16` 4편과 함께 10편 팩(`flow-social-hooks/`)으로 통합했다.
    - **Gemini Notebook (`ULTRA`):** 공개 제작 가이드 6개 노트북에서 한국어 `AI 오디오 오버뷰` 6편(`요약` 4편 + `심층 분석` 2편)과 마인드맵 2종을 생성하고, `-16 LUFS` `48 kHz` MP3 + WebVTT 자막으로 `/learn`, `/research/checklist`, `/settings/integrations?view=guide`에 배선했다.
    - **Google Colab (`0` 유료 CU 확인) & Gemini 웹 앱:** Colab 리소스 창에서 유료 컴퓨팅 단위 `0`(`구독 중이 아닙니다`)을 확인해 유료 충전 없이 무료 절차적 베이커로 8종 심리스 `512×512` 스크린톤 WebP(`/research/materials`)를 수록했다. Gemini 웹 앱의 `동영상 만들기`·`음악 만들기`는 실행 시점 백엔드 오류 응답을 확인해 즉시 중단하고, 6대 플랫폼 출고 점검 시각 카드(`/research/checklist`)를 연결했다.
  - **2026-12-22 추가 무료·구독 할당 소진 및 13개 텍스트 밀집 페이지 시각화 개편 (`$0` 추가 결제):**
    - **Google Flow (`0` 영상 크레딧 유지, `Nano Banana 3` `0 cr`):** 계정 팝오버에서 `Google Flow 크레딧 0개` · `0 AI 크레딧`(다음 초기화 `2027-01-03 19:04`)을 재확인한 뒤, `Nano Banana 3` `0 cr`로 13개 텍스트 밀집 페이지 전용 `16:9` 히어로 12종(`apps/web/public/brand/atelier-page-heroes/`, `1.29 MiB`)을 생성·시각 검수·배선했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`, `Ultra`):** `동영상 만들기`·`음악 만들기`는 응답 실패·타임아웃을 확인해 중단했다. 반면 `이미지 생성하기`(`Nano Banana 3`)는 정상 동작해 웹툰 제작 공정 `16:9` 일러스트 5컷(`gemini-ultra-process/`, `484.3 KiB`)과 `2:3` 쇼케이스 표지 3종(`showcase-covers-20261009/`, `612.0 KiB`)을 추가 생성·수록했다.
    - **NotebookLM (`ULTRA`):** 기존 6개 창작자 가이드 노트북에서 짧은 동영상 개요(`1:14–1:36`) 6편 전량, 퀴즈 6종, 플래시카드 6종, 만화 2종을 추가 생성했고, 동영상 6편을 Safari TV-range `yuv420p` H.264 `+faststart`(`notebooklm-video-guides/`, `9.19 MiB`)로 마스터링해 학습·출고 오디오 덱에 연결했다.
    - **기타 표면 실측:** `Google One AI 크레딧 0`, `AI Studio GCP ₩0`(결제 계정 비활성), `Jules` 읽기 전용(`2026-12-31` 종료 예정), `Gemini CLI 0.61.0` 개인 OAuth `IneligibleTierError`를 확인해 유료 과금 경로는 열지 않았다.
  - **2026-12-22 Wave 6 — 추가 16개 페이지 시각화 · NotebookLM 인포그래픽/만화/슬라이드 · 인터랙티브 퀴즈 (`$0` 추가 결제):**
    - **Google Flow (`0` 영상 크레딧 유지, `Nano Banana 3` `0 cr`):** 추가 16개 페이지 히어로를 생성(15종 Flow `0 cr` 재매핑 검수 + 1종 `hero-eng-field-notes` `image-generator` 보강)해 총 28종(`2.96 MiB`)으로 확장했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`):** `동영상 만들기`(Veo)는 1회 재점검에서도 오류를 반환해 중단하고, 정상 동작한 `이미지 생성하기`로 화보 4종(`gemini-ultra-community/`, `413.7 KiB`)을 추가 수록했다.
    - **NotebookLM (`ULTRA`):** 기존 6개 노트북에서 `인포그래픽` 6종 PNG, `만화` PDF 5편, `슬라이드 자료` PDF 2편(`13/13` 다운로드 성공)을 확보해 웹용 WebP(`notebooklm-infographics/` `419.6 KiB`, `notebooklm-comics/` `379.4 KiB`)로 변환·배선했다(`crdt-collab` 만화는 생성 중 상태라 미수록).
    - **인터랙티브 학습 덱:** 6개 제작 가이드 주제 기준 플래시카드 12장·4지선다 퀴즈 12문항(`CreatorInteractiveQuizDeck.tsx`)을 `/learn` 브리핑 덱에 연결했다.
  - **2026-12-22 Wave 7 — 스튜디오 핵심 기능 · 시청각 디렉팅 · 20개 창작 화면 고도화 (`$0` 추가 결제):**
    - **Google Flow (`0` 영상 크레딧 재확인, `Nano Banana 3` `0 cr`):** 프로필 팝오버에서 `Google Flow 크레딧이 소진되었습니다` 상태를 재확인(충전 클릭 `0건`)한 뒤, 스튜디오·창작 허브 전용 히어로 13종(Flow `0 cr` 10종 + `image-generator` 3종)을 추가해 `atelier-page-heroes/`를 누적 `41종`(`4.21 MiB`)으로 확장했다.
    - **Flow Music (`0` cr 유지):** `MEMBER` 로그인 세션을 재확인하고 유료 업그레이드·충전 클릭 없이 기수록 `-14 LUFS` 실음원(`flow-cues`, `flow-vocal-ost`, `flow-stingers`, `flow-radio`, `flow-social-hooks`)을 스튜디오 시청각 오디션 덱에 재활용 배선했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`):** `동영상 만들기` 1회 점검 후 중단하고, 정상 동작한 `이미지 생성하기` 6종 + `image-generator` 2종으로 스튜디오 시청각 연출 레퍼런스 8종(`gemini-ultra-audiovisual/`, `812.4 KiB`)을 완성했다.
    - **NotebookLM (`ULTRA`):** 신규 스튜디오 시청각 노트북 3종의 인포그래픽 3종(`notebooklm-studio-av/`, `219.2 KiB`)과 Wave 6에서 생성 중이던 `crdt-collab` 6번째 학습 만화 표지(`67.6 KiB`)를 다운로드·수록했다(신규 노트북 3종의 한국어 오디오 오버뷰는 수확 시점 `생성 중` 상태로 기록만 남기고 미수록).
  - **2026-12-22 Wave 8 (3D·공간·AI·툴체인·마켓·협업·학습 24개 화면 시각화 및 NotebookLM 심층 오디오 6편 확장, `$0` 추가 과금):**
    - **Google Flow (`Nano Banana 3`, `0 cr`):** 유료 충전 클릭 없이 `0 cr` `Nano Banana 3`로 24개 화면용 전용 히어로 18/18종 전량을 직접 생성·육안 검수해 `atelier-page-heroes/`를 누적 `59종`으로 확장했다(`labs.google/fx/tools/whisk`는 `flow.google.com/?from=whisk` 리다이렉트 확인).
    - **NotebookLM (`ULTRA`):** Wave 7 야간 완료 오디오 3편과 신규 3개 노트북(`studio-3d-poser-lift3d`, `studio-mcp-print-preflight`, `studio-market-fit-collab`)의 심층 오디오 3편을 합쳐 한국어 오디오 브리핑 6편(`-16 LUFS`, 누적 `12편`), 인포그래픽 2종(누적 `11종`), 슬라이드 표지 3종(누적 만화·슬라이드 `11종`)을 전량 수확·수록했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`):** `음악 만들기`(`♪ 음악`)는 180초 대기 및 사이드바 재조회 모두 오디오 출력 미생성 상태로 확인해 중단했고, `동영상 만들기` 1회 점검 역시 타임아웃으로 중단했다. 정상 동작한 `이미지 생성하기` 5종 + `image-generator` 3종으로 스튜디오 공예·디렉팅 원화 8종(`gemini-ultra-studio-craft/`, `788.9 KiB`)을 완성했다.
    - **Flow Music (`0` cr 유지):** `MEMBER` 로그인 세션을 확인하고 추가 충전 없이 기수록 `-14 LUFS` 포커스 라디오(`background-3d-ambient`, `storyboard-rain-piano`, `ink-lineart-lofi`)를 공간 리더·집필·트레이싱 오디션 스트립에 배선했다.
  - **2026-12-22 Wave 9 (일일 충전 영상·음악 크레딧 전량 `0 cr` 소진 및 카탈로그·마켓·커뮤니티·학습 24개 화면 개편, `$0` 추가 과금):**
    - **Google Flow 일일 영상 지갑 (`50 → 0 cr` 전량 소진):** `계정 세부정보` 팝오버에서 `2026-12-22` 일일 충전 `50 cr`을 실관측하고 `Veo 3.1 - Lite`(`5 cr`/편, `x1`, 표준 우선순위) `16:9` 아틀리에 모션 릴 10편을 생성해 정확히 **`0 cr`**까지 소진했다(`brand/flow-atelier-clips/`, 10/10 포스터 육안 검수 통과).
    - **Flow Music 일일 음악 지갑 (`30 cr / 360 tokens → 0 cr / 0 tokens` 전량 소진):** 로그인 세션(`MEMBER`)에서 `30 cr` 충전을 실관측하고 오리지널 작업실 BGM 6곡을 생성·고유 SHA-256 음원 추출·`-14 LUFS` 오디오 전용 마스터링해 **`0 cr` (`tokens_remaining: 0`)**을 달성했다(`audio/flow-atelier-bgm/`).
    - **Google Flow `Nano Banana 3` (`0 cr`):** 12종 페이지 히어로 생성 후 무료 속도 제한(연속 타임아웃) 도달을 확인해 중단하고, 나머지 12종은 구독 포함 `image-generator`로 보완해 24개 라우트 히어로(`atelier-page-heroes/` 누적 `83종`)를 완성했다.
    - **NotebookLM (`ULTRA`):** 기존 3개 노트북에서 한국어 동영상 개요 3편(`.mp4`, `1:11–1:17`)과 누락 인포그래픽 1종을, 신규 3개 도메인 노트북(`catalog-reading`, `market-revenue`, `community-career`)에서 한국어 심층 오디오 3편(`-16 LUFS`, `manifest.json` 누적 `15편`)·인포그래픽 2종·슬라이드 표지 3종을 전량 수확(`12/12`)·마스터링했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`) & 기타 표면:** 모델 선택기가 `Neon` 단독 구성임을 확인하고 `음악 만들기`·`동영상 만들기` 미응답 시 즉시 중단했으며, `이미지 생성하기` 6종 + `image-generator` 2종으로 쇼케이스 8종(`gemini-ultra-atelier-showcase/`)을 수록했다. `Google One AI 크레딧`은 `0`, `MusicFX DJ`→`flowmusic.app`, `ImageFX`·`Whisk`→`flow.google.com` 리다이렉트를 확인했다.
  - **2026-12-22 생태계 24개 정적 라우트 시청각 개편 및 24시간 롤링 `0 cr`·NotebookLM `ULTRA` 할당 소진 (`$0` 추가 과금):**
    - **실시간 지갑 재확인 (`0 cr` 유지):** Google Flow 영상 지갑 `0 cr`, Flow Music `0 credits`(`MEMBER` 지갑), Google One AI 크레딧 `0`, Google AI Studio 무료 관측 전용(유료 호출 `0건`), Google Colab 유료 컴퓨팅 단위 `0`을 확인했다.
    - **Google Flow 24시간 롤링 `Nano Banana 3` (`0 cr`):** 롤링 창구 재개방을 확인해 24개 신규 정적 라우트 히어로 중 23종을 직접 생성(`heroQuotaStop: false`)하고 1종(`my-space-hero.webp`)을 구독 포함 `image-generator`로 보완해 `atelier-page-heroes/`를 누적 `107종`으로 확장했다.
    - **NotebookLM (`ULTRA`):** 기존 5개 노트북에서 한국어 동영상 개요 5편(`.mp4` + WebP 포스터 5종)을, 신규 4개 도메인 노트북에서 한국어 심층 오디오 브리핑 4편(`-16 LUFS`, `manifest.json` 누적 `19편`)·슬라이드 표지 4종·인포그래픽 2종(생성 직후 일일 `ULTRA` 인포그래픽 상한 도달 실측)을 수확·마스터링했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`):** `이미지 생성하기` 7종 + `image-generator` 1종으로 생태계 공예 원화 8종(`gemini-ultra-ecosystem-craft/`)을 완성해 분할 정적 카탈로그(`atelier-ecosystem-page-heroes.ts`, `atelier-ecosystem-media-packs.ts`)와 `CreatorBriefingExtras.tsx`, 24개 정적 라우트에 전량 배선했다.
  - **2026-12-22 오후 롤링 `0 cr`·NotebookLM `ULTRA` 15종 소진 및 추가 24개 정적 라우트 시청각 개편 (`$0` 추가 과금):**
    - **실시간 지갑 재확인 (`0 cr` 유지):** `15:52–16:12 KST` 재실측에서 Google Flow 영상 지갑 `0 cr`, Flow Music `0 credits`, Google One AI 크레딧 `0`, Google AI Studio 무료 관측 전용(유료 호출 `0건`), Google Colab 유료 컴퓨팅 단위 `0`을 확인했다.
    - **Google Flow 오후 롤링 `Nano Banana 3` (`0 cr`):** 24개 신규 정적 라우트 히어로 중 22종을 직접 생성한 뒤 스토리카드 구간에서 연속 속도 제한(`heroQuotaStop: true`) 도달을 실측 확인했고, 2종 히어로(`creator-directory-hero.webp`, `role-workspace-hero.webp`)와 스토리카드 11종(`flow-atelier-storycards/`, 1건은 서버 503 용량 부족으로 제외)을 구독 포함 `image-generator`로 보완해 `atelier-page-heroes/`를 누적 `131종`으로 확장했다.
    - **NotebookLM (`ULTRA`):** 신규 4개 도메인 노트북(`reader-tags-chat`, `branching-open-archive`, `workspace-alerts-apikeys`, `tour-tech-reliability`)에서 한국어 동영상 개요 4편(`.mp4` + 포스터 4종)·한국어 심층 오디오 브리핑 4편(`-16 LUFS`, `manifest.json` 누적 `23편`)·인포그래픽 3종(4번째 노트북에서 오후 일일 상한 도달 확인)·슬라이드 표지 4종 등 총 **15/15**를 수확·마스터링했다.
    - **Gemini Ultra 웹 앱 (`gemini.google.com/app`):** `이미지 생성하기` 2종 + `image-generator` 6종으로 Horizon 공예 원화 8종(`gemini-ultra-horizon-craft/`)을 완성해 분할 정적 카탈로그(`atelier-horizon-page-heroes.ts`, `atelier-horizon-media-packs.ts`), `CreatorBriefingExtras.tsx`, 및 24개 정적 라우트(클릭 마운트 `preload="none"`)에 전량 배선했다.
  - **2026-12-25 일일 충전 크레딧 전량 `0 cr` 소진 및 24개 정적 라우트 시각 중심 단순화 (`$0` 추가 과금):**
    - **실시간 지갑 사전·사후 실측:** 사전 점검에서 Google Flow `50 cr`, Flow Music `30 cr (360 tokens)`, NotebookLM `ULTRA`, Gemini Ultra 웹 앱, Google One AI 크레딧 `0`을 확인했다. 소진 완료 후 사후 재측정에서 Google Flow **`0 cr`**, Flow Music **`0 credits (0 tokens)`**, Google One AI 크레딧 **`0`**을 확인했다(결제·충전·업그레이드 클릭 `0건`).
    - **Google Flow (`50 → 0 cr` + `0 cr` `Nano Banana 3`):** `Veo 3.1 - Lite`(`5 cr`/편 `x1` `16:9`) 10편(`brand/flow-simplicity-clips/`, `h264`/`yuv420p`)으로 영상 지갑 `50 cr`를 전량 소진했고, `0 cr` `Nano Banana 3`로 24개 대상 페이지 히어로 중 23종을 직접 생성(타임아웃 1종 `drawing-engine-compare-hero.webp`는 `$0` `image-generator` 보완)해 `atelier-page-heroes/`를 누적 `155종`으로 확장했다.
    - **Flow Music (`30 → 0 cr`):** 오리지널 집중 BGM 7곡을 생성·다운로드해 `-14 LUFS` `1:30` MP3(`audio/flow-atelier-bgm/clarity-*.mp3`)로 마스터링하고 잔여 크레딧을 `0`까지 소진했다.
    - **NotebookLM (`ULTRA`) & Gemini Ultra 웹 앱:** 신규 4개 노트북(`clarity-account-messages`, `clarity-library-materials`, `clarity-cuts-publish`, `clarity-workflow-engineering`)에서 한국어 동영상 개요 4편 + 포스터 4종, 심층 오디오 브리핑 4편(`-16 LUFS` + `.vtt`, `manifest.json` 누적 `27편`), 인포그래픽 2종, 슬라이드 표지 4종(총 `14종`)을 수확했고, Gemini Ultra 웹 앱에서 무문자 시각 요약 카드 `8/8종`(`brand/gemini-ultra-simplicity-cards/`)을 직접 수집했다.
    - **24개 라우트 시각 중심 개편·검증:** 4트랙 병렬 스웜으로 24개 정적 라우트에 무문자 16:9 히어로와 `PageExtra` 도킹(`ⓘ`·`⋯`)·클릭 마운트(`preload="none"`) 미디어를 연결하고 `CreatorSupportPage.tsx`의 `Sparkles` 아이콘을 제거해 `config/anti-ai-slop-ratchet.json` 상한을 `310 → 305`(`sparklesIconOrEmoji: 128 → 124`, `aiHypeKorean: 150 → 149`)로 낮췄다. Vitest `85/85` 파일(`565/565` 테스트), `check:studio-eager-graph`(`17.45 MiB <= 17.5 MiB`), `check:studio-bundle`(`0 regressed`), 실브라우저 `64/64` 조합(`0px` 오버플로·`0` 오류) 및 도킹 미디어 클릭 마운트 `9/9`를 통과했다.
  - **2026-12-25 오후 일일 재충전 `50 → 0 cr` 전량 소진 · NotebookLM `ULTRA` 5종 `20/20` · 추가 24개 정적 라우트 시청각 개편 (`$0` 추가 과금):**
    - **실시간 12표면 사전·사후 실측:** 사전 점검에서 Google Flow 일일 재충전 `50 cr`, Flow Music `0 cr (0 tokens)`, Google One AI 크레딧 `0`, NotebookLM `ULTRA` 및 Gemini Ultra 웹 앱 활성을 확인했다(`Jules` 읽기 전용 `2026-12-31` 종료 예정, `Firebase Studio` `2027-03` 종료 예정, `Opal` 졸업, `Mixboard` 404). 소진 완료 후 사후 재측정에서 Google Flow **`0 cr`**, Flow Music **`0 credits (0 tokens)`**, Google One AI 크레딧 **`0`**을 재확인했다(유료 결제·충전·업그레이드 클릭 `0건`).
    - **Google Flow (`50 → 0 cr` + `0 cr` `Nano Banana 3`):** `Veo 3.1 - Lite`(`5 cr`/편 `x1` `16:9`) 10편(`brand/flow-atelier-showcase-reels/`, `h264`/`yuv420p`)으로 재충전된 `50 cr`를 전량 소진했고, `0 cr` `Nano Banana 3`로 24개 페이지 히어로 `24/24종` 전량을 직접 생성(`heroQuotaStop: false`, 누적 `179종`)했다.
    - **NotebookLM (`ULTRA` 5종 `20/20`) & Gemini Ultra 웹 앱 (`16/16`):** 신규 4개 노트북(`atlas-market-commerce`, `atlas-brand-business`, `atlas-eng-benchmarks`, `atlas-community-learn`)에서 동영상 개요 `4편` + 포스터 `4종`, 심층 오디오 브리핑 `4편`(`-16 LUFS` + `.vtt`, `manifest.json` 누적 `31편`), 인포그래픽 `4종`, 슬라이드 표지 `4종`, 학습 만화(`만화 New!`) 표지 `4종` 등 5종 전 영역 `20/20`을 수확했고, Gemini Ultra 웹 앱에서 무문자 작업실 비네트 `8종` + 채광·무드 스터디 `8종`(`16/16`, `brand/gemini-ultra-studio-vignettes/`)을 수집해 총 **84개 고유 바이너리(`23.47 MiB`) + `.vtt` 4종**을 마스터링·육안 검수했다.
    - **24개 라우트 병렬 개편·검증:** 공용 클릭 마운트 덱 `AtelierDockedMediaDeck.tsx`와 4트랙 병렬 스웜으로 마켓·브랜드·기술·커뮤니티 24개 정적 라우트를 개편하고 `BusinessPage.tsx`·`EngineeringArchitecturePage.tsx`·`StudioStoryToolsPage.tsx` 3곳의 `Sparkles`를 모두 제거해 `config/anti-ai-slop-ratchet.json` 상한을 `223 → 217`(`sparklesIconOrEmoji: 124 → 118`)로 낮췄다. 독립 검증 워커의 12대 저장소 게이트(`check:studio-eager-graph` `17.46 MiB <= 17.5 MiB`, `check:studio-bundle` `0 regressed`, `check:orphan-surfaces:gate` `0` 신규 고아, `quality:imports` `0` 이슈), 실브라우저 `64/64` 조합(`0px` 오버플로·`0` 오류) 및 도킹 미디어 클릭 마운트 검증을 모두 통과했다.



