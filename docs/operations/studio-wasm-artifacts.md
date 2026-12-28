# Studio WASM 산출물 배포와 검증

상태: **current**. 승인된 소스 변경을 담당하는 저장소 유지보수자가 빌드·자산
게시·PR 검증을 수행한다. 운영 배포 승인과 성공 기준은 마지막 절의 별도 절차를 따른다.

Studio가 직접 빌드하는 드로잉·빠른 커널·장면 3D 커널·워크플로우 커널·Vello·Hokusai 엔진의 WASM 15개는
Git 태그나 GitHub Releases 대신 Cloudflare R2 콘텐츠 주소 지정 저장소(CAS,
`https://www.toonstudio.cloud/assets/studio/wasm-cas/<sha256>.wasm`)로 배포한다.
Git에는 Rust 소스, 잠금 파일, JS 바인딩·타입, 라이선스 고지,
기존 빌드 영수증과 `config/studio-wasm-artifacts.json`을 보관한다.
컴파일된 WASM 자체를 Git에 다시 추가하지 않는다.

이 구조는 Scorecard의 Binary-Artifacts 검사를 유지하면서 배포 바이트와 실제
소스의 일치를 검사한다. 경고를 숨기거나 오래된 Git 바이너리를 가져오지 않는다.
취약한 Rust 의존성을 수정할 때에는 잠금 파일과 해당 런타임의 재빌드를 함께 검토한다.

## 개발·CI에서 준비

```sh
pnpm prepare:studio-wasm
node scripts/materialize-studio-wasm.mjs --check
```

`predev`와 `prebuild`가 준비 명령을 실행한다. 빌드를 거치지 않고 바이너리를 읽는
CI 테스트도 준비 단계를 먼저 실행한다. Scorecard 작업에는 준비 단계를 넣지 않는다.
개별 런타임·라이선스 테스트를 직접 실행할 때에도 위 명령을 먼저 실행한다.

준비기는 매니페스트(`schemaVersion: 2`)에 고정된 Cloudflare R2 CAS 출처
(`https://www.toonstudio.cloud/assets/studio/wasm-cas/<sha256>.wasm`)에서만
`accept-encoding: identity` 및 리다이렉트 차단 정책으로 다운로드한다. 현재
소스 지문, 정확한 파일 목록과 경로, 크기, SHA-256, WASM 헤더를 검사한다.
검증된 로컬 파일이 있으면 네트워크를 쓰지 않는다. `--check`는 다운로드하지 않는다.
심볼릭 링크·비정규 파일·불일치한 기존 파일·소스 변경은 오류로 처리한다.
잘못된 파일을 조용히 덮어쓰지 않으므로, 새 빌드로 전환할 때에는 기존 산출물을
별도 임시 디렉터리에 옮긴 뒤 다시 준비한다. 사용자 원고와 에셋은 이동 대상이 아니다.

## 소스 변경 후 재빌드

`Cargo.toml`·`Cargo.lock`의 Dependabot 업데이트도 재빌드 대상이다. 의존성만
단독 병합하면 현재 소스와 기존 매니페스트 지문이 달라져 준비기가 실패한다. 해당
업데이트와 실제 재빌드, 출처·고지·매니페스트 갱신, R2 CAS 업로드를 같은 변경
단위로 검증한다. 빌드 입력이 그대로인 다른 엔진은 해당 입력 지문과 기존 파일
해시가 모두 일치하는 것을 확인한 경우에만 검증된 바이트를 그대로 유지한다.

별도 작업본에서 잠금 파일을 유지하고 다음 빌더를 실행한다. Rust·wasm-pack·
wasm-bindgen은 각 빌더와 Hokusai 계약에 명시된 버전을 설치한다. Vello는
Rust 1.97.0, Hokusai는 Rust 1.98.0 계약을 사용한다. 드로잉 memory64 빌드는
기존 빌더가 요구하는 nightly와 `rust-src`, Binaryen의 memory64 지원이 필요하다.
사용한 도구 버전과 명령의 성공 여부를 PR 검증 기록에 남긴다.

```sh
RUSTUP_TOOLCHAIN=1.97.0 node scripts/build-vello-artifacts.mjs
RUSTUP_TOOLCHAIN=1.97.0 node scripts/generate-third-party-notices.mjs --refresh-vello-notices
cargo +1.98.0 fetch --locked --manifest-path packages/studio-hokusai-wasm/Cargo.toml --target wasm32-unknown-unknown
RUSTUP_TOOLCHAIN=1.98.0 node scripts/verify-studio-hokusai-wasm.mjs --build
node scripts/build-wasm64-drawing-core.mjs
node scripts/build-wasm64-extended-suite.mjs
node scripts/build-wasm64-memory64.mjs
node scripts/build-wasm64-fast-kernels.mjs
node scripts/build-wasm64-scene3d-kernels.mjs
node scripts/build-wasm64-workflow-kernels.mjs
```

Vello CPU/GPU 빌드는 기존의 깨끗한 target 디렉터리, `--locked`, 기능 목록,
소스 지문·도구 버전·출력 해시 검증을 유지한다. 생성된 빌드 영수증과 고지 파일을
WASM과 함께 갱신한다. Hokusai의 `INTEGRITY.sha256`과 라이선스 계약도 함께
갱신한다. 드로잉 엔진의 파일 크기 예산, 정확한 export 목록, 32/64비트 주소 폭,
메모리 플래그와 연산 결과 검증을 완화하지 않는다.

## 매니페스트 갱신 및 R2 CAS 게시

모든 빌드 입력을 확정하고 위 빌더 검증이 성공한 다음 저장소 루트에서 실행한다.

```sh
node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  collectStudioWasmSource, STUDIO_WASM_ARTIFACTS, validateStudioWasmManifest,
} from './scripts/materialize-studio-wasm.mjs';

const source = collectStudioWasmSource();
const manifest = {
  schemaVersion: 2,
  storage: {
    kind: 'cloudflare-r2-cas',
    origin: 'https://www.toonstudio.cloud',
    pathPrefix: '/assets/studio/wasm-cas',
  },
  source,
  artifacts: STUDIO_WASM_ARTIFACTS.map(({ path, assetName }) => {
    const bytes = readFileSync(path);
    return { path, assetName,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      byteLength: bytes.length };
  }),
};
validateStudioWasmManifest(manifest);
writeFileSync('config/studio-wasm-artifacts.json', `${JSON.stringify(manifest, null, 2)}\n`);
NODE
node scripts/materialize-studio-wasm.mjs --check
env -u CLOUDFLARE_API_TOKEN node scripts/publish-studio-wasm-cas.mjs --wrangler-oauth
```

`publish-studio-wasm-cas.mjs`는 15개 `.wasm` 원본과 Brotli Q11(`.wasm.br`)
사이드카를 R2 버킷(`toonspectrum-public-assets`)의 `assets/studio/wasm-cas/<sha256>.wasm{,.br}`
경로에 멱등 업로드하며, 기존 동일 해시 객체는 건드리지 않는다. Git 태그는
만들지 않는다.

## 검증과 복구

- 새 체크아웃에서 `pnpm prepare:studio-wasm`과 `--check`를 실행해 R2 CAS 다운로드를 검증한다.
- `node --test scripts/materialize-studio-wasm.test.mjs scripts/publish-studio-wasm-cas.test.mjs`로 실패·크기·해시·경로·동시 생성 계약을 검증한다.
- 기존 Vello/Hokusai 출처·라이선스 검사, 드로잉 빌더의 `--check`, 실제 WASM 런타임 테스트를 실행한다.
- PR의 필수 CI를 확인한 뒤 병합하고 OpenSSF Scorecard를 main에서 재실행한다. Code scanning 상태를 다시 조회해야 경고 해소를 확정할 수 있다.
- 복구는 이전 소스·잠금 파일·JS·영수증·매니페스트를 하나의 검증된 커밋으로 되돌려 수행한다. R2 CAS 객체는 SHA-256 내용 주소 기반 불변 객체로 보존되므로 이전 해시도 그대로 내려받을 수 있으며, 바이너리만 바꾸거나 해시 검사를 끄지 않는다.

R2 CAS 자산 게시와 PR 병합은 운영 배포와 별개다. 운영 반영은 저장소의 배포
상시 승인, 정확한 커밋의 필수 CI 및 배포 후 스모크 절차를 따른다.
