---
name: toonstudio-google-flow-media
description: Google Flow 공식 웹 화면, Antigravity CLI(agy)의 구독 사용량, 별도 Google Cloud API 혜택을 구분해 ToonStudio 미디어를 기획·검수·수동 통합한다. Flow·Nano Banana 이미지·예고편·배경 음악과 무료 또는 구독 포함 크레딧 활용을 검토할 때 사용한다.
---

# ToonStudio Google Flow 미디어 작업

이 파일은 ToonStudio 저장소의 프로젝트 스킬이다. 전역 개인 스킬 설치나 Google 계정 인증이 완료됐다는 증거로 취급하지 않는다.

## 1. 실행 경계

- 먼저 [무료·구독 포함 크레딧 운영 지침](../../../docs/operations/google-included-credit-workflow.md)을 읽는다. 장면과 프롬프트는 [Google Flow 제작 명세](../../../docs/operations/google-flow-production-brief.md)를 재사용한다.
- 현재 제작 팩은 `plan-only`다. 프롬프트·예산·JSON 작성, CLI 설치, API 키 존재만으로 로그인·잔액 확인·실제 생성 완료를 보고하지 않는다.
- 생성 전 승인된 계정의 **무료·구독 포함 실제 잔액**과 해당 설정의 한도를 확인한다. 월 제공량을 잔액으로 대입하지 않는다. 미확인은 `null`, 확인한 소진은 `0`으로 구분한다.
- 아래 값은 요청 정책이다. 외부 서비스가 결제를 차단했다는 뜻이 아니다. 확인하지 않은 기능에는 `billingGuardEnforced:false`, `accountVerified:false`를 유지한다.

```json
{
  "executionMode": "plan-only",
  "billingGuardEnforced": false,
  "accountVerified": false,
  "spendingPolicy": { "requestedMaxOverageUsd": 0 }
}
```

- Flow 영상 크레딧, Flow 이미지의 별도 일일 횟수, Flow Music, agy 구독 사용량, Cloud API, OpenAI API, Claude API를 각각 기록한다. 구매분·자동 충전·후불 과금을 사용하지 않는다.

## 2. 도구 선택

| 목적 | 사용할 경로 | 확인할 경계 |
| --- | --- | --- |
| Flow 이미지·영상 | 승인된 Browser로 [공식 Flow 웹 화면](https://flow.google.com) 사용 | 계정, 무료·구독 잔액, 모델·해상도·길이·출력 수·우선순위·실제 표시 비용 |
| 기획·개발 보조 | 기존 [공식 Antigravity CLI](https://antigravity.google/download/) `agy` 우선 | 구독 인증과 기본 사용량, `useG1Credits:false`, 실제 실행 결과 |
| API 미디어 작업 | 검증한 Google Cloud 공개 API와 별도 API 크레딧 | 프로젝트·결제 계정·발급분·모델·리전·만료·추가 과금 가능성 |

1. 기존 설치와 공식 배포 출처를 확인한다. 설치가 필요하면 공식 안내의 현재 배포물과 권한을 검토한다. 비공식 Flow CLI/MCP를 전역 자동 설치하거나 등록하는 예제를 사용하지 않는다.
2. 로그인에는 승인된 계정과 공식 인증 흐름을 사용한다. 쿠키 추출·세션 복제·비공개 엔드포인트 호출·reCAPTCHA 우회·차단 후 새 세션 자동 재시도를 사용하지 않는다.
3. agy의 [AI 크레딧 설정](https://antigravity.google/docs/cli/credits/)에서 `useG1Credits:false`를 유지한다. 구독 한도 소진 시 개인 AI 크레딧으로 전환하지 않는다. 이 설정을 다른 서비스의 결제 차단 보장으로 확대 해석하지 않는다.
4. agy가 Gemini API 키나 ADC 모드라면 구독 기본 사용량과 다른 경로로 취급한다. 기존 설정 전체를 덮어쓰지 말고 인증 모드·필요한 필드만 확인한다. 자세한 동작은 [공식 인증 문서](https://antigravity.google/docs/install/)를 따른다.
5. [GoogleCloudPlatform GenMedia MCP](https://github.com/GoogleCloudPlatform/genmedia-creative-studio/blob/main/experiments/mcp-genmedia/README.md)는 공개 Cloud API를 사용하는 샘플이다. README의 공식 지원 제품이 아니라는 범위를 유지한다. Flow 웹 구독 잔액을 쓰는 커넥터로 설명하지 않는다.

## 3. 제작 순서

1. 계정별 무료 발급 출처·실제 잔액·만료·동시 소비·요청 비용을 확인한다. 잔액이나 비용이 불명확하면 생성을 보류하고 기획·코드·검수 기준 정리를 계속한다.
2. 공개 제품 개념과 권리 확인된 오리지널 자료로 장면을 계획한다. 저장소 전체, 비밀값, 불필요한 사용자 원고를 외부 모델에 전달하지 않는다.
3. Flow에서 Nano Banana 3의 **0크레딧 표시와 해당 설정의 일일 잔여 횟수**를 확인한 뒤 기준 이미지 1장을 먼저 만든다. 이미지 0크레딧을 무제한 사용이나 영상 잔액 소진으로 계산하지 않는다.
4. 손·눈·도구·선화·화풍 검수를 통과한 이미지만 영상의 참고 자료로 사용한다. 실제 Flow 설정에서 지원 길이와 비율을 확인하고 **표준 우선순위·샷당 출력 1개**로 시작한다. 설정이나 출력 수를 바꾸면 비용을 다시 계산한다.
5. Flow Music은 별도 지갑과 실제 트랙 비용을 확인한 뒤 필요한 BGM만 만든다. 단가 미확인 상태에서 트랙 수를 예산으로 환산하지 않는다.
6. 생성 결과를 다운로드하고 `/showcase/promo`의 기존 파일 가져오기로 연결한다. Flow 브리지는 MP4/WebM 최대 120MiB, 미리보기, SRT/VTT 짝맞추기, 대표 프레임을 콘티 컷으로 추가하기를 지원한다. 자동 원격 생성·수집으로 보고하지 않는다.
7. 각 배치의 실제 성공·실패, 반영된 비용, 잔액 변화와 검수 결과를 확인한 뒤 다음 배치를 정한다. 미완료 작업의 과금 상태를 확인하기 전 같은 요청을 반복하지 않는다.

## 4. 아트 디렉션과 자산 최적화

- 따뜻한 자연광, 크림 종이, 차분한 소나무 그린·오크 우드, 정교한 잉크 선화를 유지한다. 기준 이미지는 `apps/web/public/brand/atelier-editorial/hero-sunlit-atelier.webp`를 확인한다.
- 지정된 아틀리에 장면에서 고딕 배경, 보라·시안 네온, 장식용 수정구, 가짜 글자·로고·워터마크를 피한다. 인물·의상·도구와 화면의 원근을 장면 사이에 일관되게 유지한다.
- 배너는 16:9 또는 요청한 3:2 구도로 만들고 핵심 피사체의 안전영역을 확인한다. 원본 비율을 무시한 강제 리사이즈나 중요한 부위가 잘리는 크롭을 적용하지 않는다.
- 원본을 보존하고 프로젝트의 이미지 변환 경로로 WebP를 최적화한다. 일반 자산은 1280px급, 150KB 이하를 목표로 삼되 실제 선화·화질을 먼저 검수한다.
- 웹에 연결할 때 실제 `width`·`height`, `object-fit`·초점, 이미지 오류 시 대체 표시를 유지한다. 이미지 편집과 포맷 변환을 구분하고 사용한 도구를 기록한다.

## 5. 검증과 기록

- 원본과 변환 결과를 실제 이미지·영상 뷰어로 확인한다. 프롬프트의 품질 요구를 결과 검수 완료로 바꾸어 보고하지 않는다.
- 소스 변경은 해당 영역 `AGENTS.md`와 관련 테스트를 따른다. 실제 UI는 데스크톱 1440×900·모바일 375×812와 라이트·다크·고대비에서 깨진 이미지, 잘림, 가로 넘침, 대비와 터치 영역을 확인한다.
- 프로젝트 스킬과 운영 문서는 저장소의 검토·원격 체크포인트에 함께 보존한다. 개인 스킬 설치·공개 배포·크레딧 소진은 각각 별도의 완료 증거가 있을 때만 보고한다.
- 보고서에 계획 완료, 실제 생성, 검수 통과, 가져오기 완료, 미확인·중단 상태를 나누고 실제 계정 이메일·키·쿠키·인증 코드를 넣지 않는다.
