# 콘티 이미지의 백그라운드 생성과 복구

- 상태: `current` — 구현 브랜치에 연결됨. 운영 GPU 배포·생성 품질 승인은 별도다.
- 기준일: 2026-12-09
- 구현: `services/creator-inference`, `apps/web/src/domains/creator/planning/story-beats/StoryDurableImageControls.tsx`

## 사용자 흐름

원고 작업실의 **백그라운드 이미지 생성 · Creator Runtime**에서 빈 컷을 한 번에 최대 24개 맡긴다. 필요한 인물·배경·소품 소재를 먼저 생성하고, 그 PNG를 뒤따르는 컷의 참조로 전달한다. 이미 완성된 컷은 다음 묶음에서 제외한다. 소재·화풍·참조 컷의 실제 이미지를 사용하며, 참조 제한을 초과하면 일부 이미지를 조용히 버리지 않고 제출 전에 이유를 표시한다.

서버가 켜져 있으면 브라우저 탭을 닫아도 접수한 작업은 이어진다. 재접속은 저장한 요청 키로 서버 기록을 조회한다. 다시 제출하거나 완성 이미지를 원고에 반영하는 동작은 사용자가 누를 때만 실행한다. 조회 자체는 유료 생성이나 새 GPU 작업을 만들지 않는다.

완성 결과는 파일 크기·SHA-256·PNG 형식·실제 치수와 요청의 컷/소재 대응을 모두 확인한 뒤 반영한다. 제출 이후 원고를 수정했다면 자동으로 덮어쓰지 않고 **결과 원본 ZIP**을 제공한다. 원고 저장 실패 뒤 원래 문서를 다시 열었을 때에는 서버 결과를 다시 반영할 수 있다. 완료 표시만으로 원본을 복구할 기회를 차단하지 않는다.

## 연결과 신뢰 경계

이 경로는 사용자가 통합 AI 설정에 등록한 **개인 Creator Runtime**을 직접 사용한다. 주소는 제품의 기존 공개 HTTPS 검증을 통과해야 하며, CORS에는 실제 ToonStudio origin을 정확하게 등록한다. 브라우저에서 등록하는 토큰은 해당 개인 런타임을 호출할 수 있는 자격증명이다. 여러 사용자가 같은 공유 토큰을 갖는 다중 사용자 서비스의 인증 경계로 사용하지 않는다. `X-Creator-Owner`는 유효한 런타임 토큰을 가진 호출자의 구분값이며 별도의 사용자 인증을 대신하지 않는다.

브라우저의 토큰은 기존 통합 설정의 휘발성 비밀값 정책을 따른다. 새로고침이나 재시작 뒤에는 같은 주소·소유자·토큰을 다시 입력해야 이전 요청 기록을 찾을 수 있다. 요청 기록에는 비밀값 대신 계정·주소·소유자·토큰을 묶은 지문을 저장한다. 설정이나 계정이 바뀌면 진행 중인 연결을 중단하고 이전 계정 결과를 새 원고에 반영하지 않는다.

기존 Nest 인증 gateway를 사용하는 다른 추론 경로는 서버 세션에서 소유자를 정하는 별도 경로다. 개인 런타임 토큰을 ToonStudio 공용 서버 토큰으로 배포하지 않는다.

## 모델 설치와 활성화

운영자는 `services/creator-inference/README.md`의 Linux·Python·CUDA·단일 worker 전제를 먼저 갖춘다. 모델·코드는 읽기 전용, 데이터 디렉터리는 영속 로컬 디스크를 사용한다. 최소 2 GiB의 여유 공간이 없으면 참조가 없는 요청도 접수하지 않는다. NFS나 여러 uvicorn worker로 같은 SQLite 데이터 디렉터리를 공유하지 않는다.

이 기능에는 다음 두 모델 묶음이 필요하다.

| 경로 | 내용 |
| --- | --- |
| `/models/sdxl` | `stabilityai/stable-diffusion-xl-base-1.0` |
| `/models/ip-adapter/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors` | IP-Adapter Plus SDXL ViT-H 가중치 |
| `/models/ip-adapter/models/image_encoder` | ViT-H 이미지 인코더의 `config.json`, `model.safetensors` |

아래 명령은 저장소의 `services/creator-inference`에서 실행한다. 운영자가 모델 카드·사용 조건을 검토하고 `SDXL_REVISION`, `IP_ADAPTER_REVISION`에 각 저장소의 정확한 40자리 commit을 지정해야 한다. 모델 다운로드는 명시적으로 실행하며 애플리케이션이 자동 실행하지 않는다.

```sh
python install-models.py sdxl --directory /models --revision "$SDXL_REVISION" --accept-model-license
python install-models.py ip-adapter --directory /models --revision "$IP_ADAPTER_REVISION" --accept-model-license
```

`CREATOR_MODEL_ROOT`, `CREATOR_DATA_DIR`, 비밀 관리자에서 주입한 `CREATOR_INFERENCE_TOKEN`, `CREATOR_BROWSER_ORIGINS`를 설정한다. 준비 후 `CREATOR_INFERENCE_ENABLED=1`, `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`로 단일 worker를 시작한다.

```sh
uvicorn app:application --factory --host 127.0.0.1 --port 8090 --workers 1
```

`GET /capabilities`의 `engines.storyboard-images.configured`는 파일과 의존성 준비 여부다. 실제 CUDA 호환성·VRAM·품질 승인을 의미하지 않는다. 추론 코드는 로컬 safetensors를 읽으며 SDXL과 IP-Adapter의 다중 참조 입력을 사용한다. 참조 없는 소재는 adapter scale을 0으로 설정해 일반 text-to-image 추론을 수행한다. CPU나 모델 누락 상태에서 성공 모양의 대체 그림을 반환하지 않는다.

## GPU 승인 시험

운영자는 자신이 사용할 수 있는 PNG를 준비하고 아래 명령을 직접 실행한다. 실제 GPU 자원과 저장 공간을 소비하므로 CPU CI에서는 실행하지 않는다. 테스트 fixture나 샘플 그림으로 성공을 대체하지 않는다.

```sh
python gpu-smoke.py --storyboard-only --image /input/character.png --output /results/storyboard-smoke --allow-generation
```

이 시험은 원본 업로드 → 소재 1개 생성 → 해당 소재를 참조하는 컷 2개 생성을 실제 API로 실행한다. 모든 파일의 크기·SHA-256과 PNG 치수·요청 대응을 확인하고 `acceptance.json`을 남긴다. 성공 후에도 `visualQualityAccepted`는 `false`다. 운영자가 원본 인물과의 유사성, 컷 간 얼굴·의상·화풍 일관성, 손·구도 오류, 생성 시간, 최대 VRAM과 비용을 검토해야 공개 승인을 할 수 있다.

2026-12-09 구현 검증에서는 CUDA 모델을 설치하거나 이 명령을 실행하지 않았다. CPU 계약 시험과 브라우저 fixture 검증으로 생성 품질을 주장하지 않는다.

## 요청·복구 계약

| 경로 | 의미 |
| --- | --- |
| `POST /jobs` | `mode: storyboard-images`와 안정된 `Idempotency-Key`로 제출 |
| `GET /jobs/by-key/:key` | 같은 소유자의 기존 요청을 읽기 전용으로 조회; 없으면 `job: null` |
| `GET /jobs/:id` | 상태·진행률·검증된 결과 목록 조회 |
| `POST /jobs/:id/cancel` | 실제 서버 취소 상태를 요청·확인 |
| `GET /jobs/:id/artifacts/:name/chunks/:index` | 검증한 파일을 1 MiB씩 내려받기 |

브라우저는 **서버 제출 전에** 요청 본문과 키를 SQLite에 기록하고 읽어 검증한다. 기기 기록 저장이 실패하면 서버 작업을 만들지 않는다. 응답을 잃으면 `접수 결과 미확인` 상태를 유지하며, 같은 키로 먼저 조회한 뒤 사용자가 명시적으로 요청할 때만 동일 본문을 재전송한다.

서버는 DB에 접수하기 전에 확정 거절한 경우에만 `INFERENCE_NOT_ADMITTED`와 동일 요청 키를 돌려준다. 현재 400·404·429·503·507 응답이 이 계약을 사용할 수 있다. 일반 프록시 503이나 네트워크 단절은 접수 거절의 증거로 취급하지 않는다. 기존 키를 다른 본문에 사용하면 409, 이미 삭제한 요청을 재사용하면 410이며 새 작업을 만들지 않는다.

**현재 연결 작업 중지**는 브라우저 전송을 중단하는 동작이다. 서버에 접수한 추론을 취소했다고 표시하지 않는다. **서버 작업 취소**가 서버 상태를 확인해야 취소 완료가 된다. 원고·프로젝트 전환이나 unmount 뒤 늦게 도착한 응답도 이전 원고를 변경하지 않는다.

worker 재시작 시 실행 중이던 작업은 `interrupted`로 남는다. 성공으로 바꾸거나 자동 재생성하지 않는다. 대기 요청과 완료 결과는 같은 데이터 볼륨에서 조회할 수 있다. 기기 기록 삭제는 서버 결과 삭제와 다르며 서버 정리는 기존 명시적 삭제 API와 운영 보존 정책을 따른다.

## 한도

| 항목 | 상한 |
| --- | --- |
| 한 요청 | 소재 24개를 먼저, 이후 컷 24개 |
| 업로드 참조 | 요청당 32개; 브라우저에서 원본당 8 MiB |
| 이미지별 참조 | 최대 8개, 원본 또는 앞서 생성한 소재 |
| 프롬프트 | 이미지당 2,000자; 초과 시 오류 |
| 이미지 치수 | 각 축 256~1,536, 64의 배수, 전체 최대 1,572,864픽셀 |
| 추론 단계 | 10~50 |
| 기기 영수증 | 범위별 20개·총 4 MiB |
| 원고 반영 | 이미지당 12 MiB·결과 총 96 MiB 검증, 저장 원고 JSON 64 MiB |
| 큐 | 소유자당 활성 2개·전체 12개·기본 하루 12회 |

원고 저장 한도를 넘는 결과는 ZIP으로 보존하고 무리하게 기기 문서에 넣지 않는다. 숫자는 제품 계약이며 실제 기기·GPU의 속도 보장이 아니다.

## 검증과 문제 대응

저장소 루트에서 `python -m pytest services/creator-inference/test_story_images.py -q`를 실행한다. 새 Python 환경에서는 먼저 `requirements-test.txt`를 설치해야 한다. 시험 디렉터리에도 실제 2 GiB 여유 공간이 필요하며 운영 공간 검사를 끄지 않는다.

`scripts/story-durable-images-browser.mjs`는 실제 제품 컨트롤과 SQLite gateway를 실행한다. 모델 출력만 명시적인 CPU PNG fixture를 주입한다. 재접속 중 중복 제출 방지, 원본 검증·문서 저장·ZIP·실제 서버 취소를 검사한다. 전체 앱 라우트 또는 GPU 품질 검증과 구분한다.

접수 결과가 불분명하면 먼저 기록을 조회한다. 저장 실패 결과는 원고를 덮어써 해결하지 않고 ZIP 다운로드 또는 저장 재시도를 사용한다. 운영 문제로 기능을 중단할 때에는 생성 활성화를 끄고 기존 큐·결과 볼륨을 보존한다. 배포·복구는 저장소의 상시 승인·필수 CI·불변 main SHA 절차를 따른다.

공식 구현 근거: [Diffusers IP-Adapter](https://huggingface.co/docs/diffusers/using-diffusers/ip_adapter), [IP-Adapter loader](https://huggingface.co/docs/diffusers/api/loaders/ip_adapter), [게시자 모델 저장소](https://huggingface.co/h94/IP-Adapter).
