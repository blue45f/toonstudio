# 3D 팩 후보 검증

`build-mcp-3d-catalog-pack.mjs --verify-pack <dir> --out-manifest <file>`은
로컬 파일을 읽어 후보 매니페스트를 만든다. 외부 API, Blender, glbforge CLI를
실행하지 않으며 크레딧을 사용하지 않는다. `--plan`의 비용과 후처리 표준은
배치 계획이다. 실제 실행 결과나 현재 계정 잔액이 아니다.

## 형상 검사 범위

GLB 내부 POSITION과 인덱스를 직접 읽고 모든 선언 attribute의 형식·정점 수·byte
범위, material→texture→image/sampler 참조를 검사한다. 기본 scene의 부모/자식 TRS 및
column-major matrix를 적용한다. 실제로 참조되는 정점으로 월드 경계를 구하며,
같은 메시를 여러 node에서 사용하는 경우 인스턴스별 드로우콜과 삼각형을 센다.
실제 정점 값은 accessor별로 한 번만 읽으며 semantic마다 별도의 타입 검사를 한다.
primitive당 attribute는 64개, 누적 정점 디코딩 메모리는 64MiB로 제한한다.

빈 메시, 잘못된 accessor/인덱스, NaN/Infinity, 거짓 min/max, 0면적 삼각형,
순환 scene, 월드 Y 접지 오차가 0.05m보다 큰 모델은 격리한다. LOD에도 동일하게
적용한다. 텍스처 크기는 내장 이미지 헤더를 확인하며 이미지 전체 디코딩이나
미술 품질 검사를 수행했다는 뜻은 아니다.

정적 비압축 GLB와 KHR_mesh_quantization 정점을 지원한다. 압축 bufferView,
sparse accessor, skin, morph target, animation, GPU instancing은 현재 검증기에서 실제
디코딩/변형하지 않으므로 격리한다. 이 경우 검증 가능한 정적 GLB를 별도로
내보내거나 해당 디코더·변형 검증을 구현해야 한다. 원본은 보존한다.

`glbforge[profile].pass`는 이 파일의 오프라인 예산 평가 결과다.
`cliExecuted: false`가 함께 기록되며 실제 glbforge 실행이나 점수를 대신하지 않는다.

## 생성·권리·후처리 증빙

각 `pack-index.json` 에셋은 `provider`, `providerModel`, `providerTaskId`,
`licenseClass: "paid-api-commercial"`, `no3dAiTrainingClause: true`를 명시하고
다음 세 개의 증빙 참조를 제공해야 한다. 참조 형식은
`{ "file": "evidence/record.json", "sha256": "sha256:<64자리 hex>" }`다.
파일은 팩 안의 일반 파일이어야 하며 symlink와 경로 탈출은 허용하지 않는다.

| 에셋 필드 | 증빙 schema | 필수 내용 |
| --- | --- | --- |
| `generationEvidence` | `toonstudio.3d-generation-evidence/1` | 에셋·제공자·모델·task·입력 아트워크 SHA, `origin: "provider-response"`, `status: "succeeded"`, 실제 `completedAt`, `sourceGlb` 파일/SHA 참조 |
| `rightsEvidence` | `toonstudio.3d-rights-evidence/1` | 동일 식별자와 입력 SHA, `status: "approved"`, 검토자/시각, 생성 시점 유료 플랜, 공식 정책 URL, 상업 이용·재배포·입력 권리·학습 금지 승인, 원본과 최종 GLB SHA |
| `blenderPostprocessEvidence` | `toonstudio.3d-postprocess-evidence/1` | 에셋 ID, Blender 버전/실행 시각/종료 코드, 원본 SHA, 각 출력·LOD의 SHA와 실제 검사/렌더 기록 |

권리 증빙에는 `reviewedBy`, `reviewedAt`, `basis: "paid-provider-plan"`,
`paidPlanAtGeneration: true`, `accountPlan`, `policyUrl`, `licenseClass`,
`commercialUse`, `redistributionAllowed`, `inputRightsConfirmed`,
`no3dAiTrainingClause`, `generatedGlbSha256`, `glbSha256`가 필요하다.
승인이 필요한 네 가지 권리 값은 모두 `true`여야 한다. API 키, 계정 비밀 값,
서명 다운로드 URL은 증빙에 넣지 않는다.

Blender 증빙은 `tool: "blender"`, `toolVersion`, `executed: true`, `exitCode: 0`,
`completedAt`, `inputGlbSha256`와 `outputs`, `renders` 배열을 갖는다.
각 출력은 `glbSha256`, `groundingZ0: true`, `metricScaleMeters: 1`,
`delightAlbedo: true`, `partPivotHierarchy: true`와 실행된 `manifoldGate`를 기록한다.
`manifoldGate`에는 `executed: true`와 0인 `nonManifoldEdges`, `looseVertices`,
`zeroAreaFaces`가 필요하다. Blender의 Z 접지 보고서와 별개로 GLB의 Y 접지는
검증기가 직접 측정한다.

원본 GLB는 매직 바이트만 확인하지 않고 GLB v2 청크 구조와 JSON을 파싱한다.
각 출력·LOD에는 하나 이상의 렌더 참조가 필요하다. 참조에는 이미지의
`file`, `sha256`, 대상 `glbSha256`, `view`, `executed: true`, `passed: true`를
명시한다. PNG의 청크/CRC/IEND, zlib 스트림의 완전성·행 길이·필터 또는 JPEG의
SOF/SOS/EOI를 검사한다. 기존 `canvaskit-wasm`(PNG), `pdfjs-dist`(JPEG) 의존성으로
전체 픽셀과 실제 치수를 디코딩하며 JPEG 디코더의 잘린 scan 복구 경고도 실패로
처리한다. 이 검증은 별도
Node 프로세스에서 20초 제한으로 실행되며 SHA별로 캐시한다. 최대 치수는 8192px,
최대 총 픽셀은 16,777,216이다. 렌더 검토 기록은 실제 실행과 검토 뒤 작성해야 한다.
JPEG는 디코더 시작 전에 8-bit SOF의 정확한 길이, 1/3/4개 고유 component,
sampling과 scan 참조, 예상 디코딩 메모리 256MiB 상한을 확인한다.

이 기록은 **보존 파일의 해시·식별자·명시적 승인 일관성 검사**다. 서명 없는
로컬 보고서만으로 원격 제공자나 실행 출처를 독립적으로 인증할 수 없다.
따라서 결과에 `providerContacted: false`, `executedByVerifier: false`를 기록하며,
검사 성공 상태도 `reviewable`이다. 최종 공개 전에 실제 실행 로그와 미술 검토를
확인해야 한다. 테스트의 합성 증빙을 실제 모델의 증빙으로 사용하지 않는다.

누락되거나 불일치하는 증빙과 형상은 `quarantinedAssets`에 기록한다.
하나라도 실패하면 매니페스트를 쓰지 않으며 CLI는 종료 코드 1을 반환한다.
통과하지 못한 원본 파일을 수정하거나 삭제하지 않는다.

## 회귀 검사

실제 Three GLTFLoader와 CanvasKit/PDF.js 디코딩 테스트는 저장소에 선언된 의존성을
정상 설치한 작업 환경이 필요하다. 새 패키지나 외부 이미지 서비스를 사용하지 않는다.

```sh
node --test scripts/3d-factory/*.test.mjs
```

실제 Blender/glbforge 실행과 전체 저장소 검증은 별도의 실행 결과로 보존한다.
