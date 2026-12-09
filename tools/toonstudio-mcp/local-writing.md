# MCP 로컬 집필 실행

상태: current · 기준일: 2026-12-09

독립 Node CLI/STDIO 호스트의 선택 기능이다. 기존 ToonStudio GPU 브리지와 연결해 설치된 Ollama 모델에서 텍스트를 생성한다. 기본 플러그인의 네트워크·인증·비밀값 접근 권한은 확장하지 않는다.

## 연결 준비

기존 GPU 브리지를 127.0.0.1에서 실행하고 로컬 모델을 설치한다. 호스트 프로세스의 환경에 다음 설정을 제공한다. 페어링 값은 채팅·도구 입력·설정 출력에 붙여 넣지 않는다.

브리지는 local-chat 경로를 지원하는 버전이어야 한다. 생성 전에 Ollama의 모델 정보에서 로컬 가중치 정보를 확인하고 cloud 모델·원격 별칭·확인할 수 없는 모델을 거절한다. 구버전 브리지의 일반 chat 경로로 자동 전환하지 않는다. [Ollama의 로컬 API도 클라우드 모델을 실행할 수 있으므로](https://docs.ollama.com/cloud), 루프백 주소만으로 로컬 추론을 판정하지 않는다. 데몬 수준의 추가 제한은 [공식 cloud 비활성화 설정](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)을 따른다.

| 환경변수 | 의미 |
| --- | --- |
| TOONSTUDIO_LOCAL_AI_PAIR_TOKEN | 사용자가 연결한 GPU 브리지의 페어링 자격 증명 |
| TOONSTUDIO_LOCAL_AI_MODEL | 이미 설치한 Ollama 모델 이름 |
| TOONSTUDIO_LOCAL_AI_BRIDGE_URL | 선택 사항. 기본값 http://127.0.0.1:48124, 루프백 HTTP만 허용 |

실행 기록을 저장할 파일 경로와 로컬 AI 옵션을 명시한다.

~~~sh
node tools/toonstudio-mcp/cli.mjs mcp-config --client claude --local-ai \
  --state-file .cache/writing-session.json

node tools/toonstudio-mcp/cli.mjs call studio.ai.generate_text --local-ai \
  --state-file .cache/writing-session.json \
  --json '{"operationId":"episode-opening-001","system":"한국어로 다음 장면을 작성하세요.","user":"등대에서 발견한 편지의 좌표를 따라가는 장면을 써 주세요."}'
~~~

도구는 호스트가 받은 system과 user 프롬프트를 실행한다. 민감한 연락처·주소·비밀값은 공용 마스킹 계약으로 제거한다. 카탈로그 프리셋 선택과 계정 작품 저장은 이 도구의 기능에 포함되지 않는다.

## 미리보기와 결과 판정

도구 인자에 dryRun:true 또는 CLI에 --dry-run을 주면 네트워크 호출과 실행 기록 저장 없이 입력만 검증한다.

| 결과 | 의미 |
| --- | --- |
| execution.status=prepared, aiExecuted=false | 전송하지 않은 미리보기 |
| execution.status=completed, kind=local_model, aiExecuted=true | 브리지에서 정상 완료된 모델 응답을 받음 |
| execution.status=failed, aiExecuted=false | 전송 전 차단 또는 확정적인 요청 거절 |
| execution.status=unknown, aiExecuted=null | 전송 결과를 확인하지 못함. 완료 여부를 추정하지 않음 |
| persistence.status=saved, scope=device | 로컬 실행 기록을 저장함. 계정 동기화가 아님 |
| persistence.status=failed, retry=save_only | 생성 결과는 응답에 유지됨. 같은 프로세스에서 저장만 다시 시도 가능 |

기존 studio.ai.run_creative_assist는 로컬 규칙 기반 점검을 local_coach/aiExecuted:false로 반환한다. 제공자 계층과 모델 정보가 없는 원격 결과도 실행 미확인으로 구분한다.

## 중복 실행과 복구

operationId는 동일 요청을 다시 조회할 때 유지한다. 모델·프롬프트가 바뀌면 새 ID가 필요하며, 같은 ID로 다른 입력을 보내면 operation_conflict가 반환된다.

실행 시작 기록을 모델 호출보다 먼저 배타적으로 생성한다. 같은 호스트의 동시 호출은 결과를 함께 기다리며, 다른 프로세스와 재시작은 기기 기록을 확인한다. 기록은 지정한 state-file 경로에 .local-ai를 붙인 디렉터리에 저장한다.

응답을 받은 뒤 기록 저장만 실패했다면 프로세스를 종료하지 말고 같은 입력·ID로 재시도한다. 모델을 다시 부르지 않고 메모리의 결과를 저장한다. 연결 단절이나 프로세스 종료로 실행 결과가 불명확하면 같은 ID를 다시 실행하지 않는다. 이때 결과를 받지 못했다는 이유로 자동으로 새 ID를 발급하거나 기록을 지우면 안 된다.

확정적인 요청 거절은 new_operation_after_fix를 안내한다. 모델 설치·페어링 등의 원인을 해결한 뒤 새 ID로 요청한다. 로컬 모델의 계산 성능과 내용 품질은 사용자가 설치한 모델에 따라 달라진다.

## 확인한 범위

단위 검증은 미리보기 무전송, 잘못된 호스트 차단, 동시·재시작 중복 방지, 입력 충돌, 저장만 재시도, 미확인 결과 보존, 민감값 마스킹을 포함한다. 실제 기존 GPU 브리지의 HTTP 경로와 CLI/STDIO를 연결하는 테스트는 통제된 모델 응답으로 수행한다. 실제 모델의 창작 품질을 검증한 것으로 해석하지 않는다.
