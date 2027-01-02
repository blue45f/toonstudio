# ToonStudio .clip 실제 원고 호환성 검증

**상태** `current` · 2026-11-30 · [판독기 계약 변경 #3016](https://github.com/blue45f/toonstudio/pull/3016) · 병합 커밋 `a59332583`

원고 담당자가 CLIP STUDIO PAINT(CSP)에서 기록한 값과 ToonStudio의 Node 판독기가 동일 파일에서 읽은 값을 대조한다. 검증 담당자가 원고별 판정을 기록하고, 결과를 검토하는 사람이 통과한 버전·원고 유형·기능만 호환성 근거로 채택한다. 웹 편집기 연결, 전체 페이지 합성, 편집·재저장은 이번 검증 범위 밖이다.

## 합성 대조 검사 (실제 원고와 별도)

`pnpm exec vitest run apps/web/src/domains/creator/workspace/clip-sqlite-reader-real.test.ts`

저장소에서 직접 만든 CSFCHUNK 합성 바이트를 실제 SQLite WASM 판독기(Node 런타임)와 독립 Node SQLite 판독기에 전달해 레이어 이름·순서·잠금·투명도·RGBA·마스크·원본 바이트 보존을 대조한다. 실제 interchange 변환도 수행하며 브라우저 PNG 인코더만 시험용 대체값으로 둔다. 이 검사는 CSP에서 저장한 원본, 브라우저 실행, PNG 외형 또는 버전별 호환성을 증명하지 않는다. 아래 실제 원고 수가 0이면 실제 원고 호환성은 미검증으로 둔다.

## 1. 원고와 기준값

첫 회차 권장 표본은 실제 작업에 쓰인 작화 원고와 식자 원고 각 1편이다. 한 편에서 여러 항목을 확인할 수 있다. 가능하면 다른 CSP 저장 버전, 긴 세로 원고, 8비트 회색 원고도 포함한다. 원고에 없는 특성은 CSP에서 작은 대조용 파일을 만들어 별도로 기록한다.

| 원고에서 고를 사례 | CSP에서 미리 기록하거나 내보낼 값 | 찾아낼 오류 |
| --- | --- | --- |
| 이동한 8비트 작화, 투명 여백·반투명 채색 | 캔버스 폭·높이(px), 해상도(dpi), 그림이 있는 레이어와 지정점의 캔버스 좌표·RGBA | 저장된 그림의 투명화, 색 채널 교환, 위치 어긋남 |
| 중첩 폴더, 숨긴 러프, 잠근 선화 | 부모·형제 순서·이름·종류·표시·잠금, 불투명도 | 부모 변경, 순서 역전, 속성 유실 |
| 이름이 같은 두 식자 레이어와 서로 다른 한글 대사 | 각 레이어의 부모·순번, 묶음별 본문과 순서. 긴 한글 이름이 있으면 그대로 기록 | 다른 행의 본문이 붙음, 이름·대사 절단 |
| 벡터 선화, 말풍선·컷 틀, 마스크 | 비어 있는 레이어와 객체가 있는 레이어, 역할·확인 가능한 객체 수, 마스크 유무·활성 상태 | 외부 블록 누락, 벡터 연결 오류, 마스크 유실 |

1. [샘플 보관 지침](../../tests/corpus/formats/local-samples/README.md)에 따라 직접 제작했거나 허락받은 원고를 쓴다. 유료 소재·제3자 저작물이 들어간 파일은 제외한다. 원고를 복사해 `tests/corpus/formats/local-samples/` 바로 아래에 `C01.clip`, `C02.clip` 같은 별칭으로 둔다. 원본과 사본의 SHA-256을 대조한다. 구버전 원고는 재저장하기 전 사본을 쓴다.
2. CSP 버전(모르면 ‘미상’), OS, 파일 크기, 색상 모드, 표의 기대값을 기록한다. 레이어 번호는 가상 루트를 제외하고 **0부터** 센다. 맨 위 폴더를 먼저 센 다음 자식을 위에서 아래로 내려간다. 같은 이름의 레이어는 부모·형제 순번으로 구별한다.
3. CSP 작업 사본에서 그림이 있는 래스터 한 장만 보이게 한다. 상위 폴더는 보이게 두고 용지·마스크·클리핑·효과를 끈다. 레이어와 상위 폴더의 불투명도를 100%, 합성을 표준으로 맞춘다. 레이어 위치를 유지하고 캔버스 전체를 1:1 투명 PNG로 내보낸다. 첫 기준본은 색 프로파일 변환 없는 8비트 sRGB로 준비한다. 원래의 속성은 바꾸기 전에 기록한다.
4. 좌상단 (0,0) 기준으로 불투명 색면 안, 반투명 면 안, 이동한 그림 경계의 안팎, 투명 여백 중 해당하는 지점을 고른다. 대사·레이어명·좌표별 원값·PNG는 로컬 비공개 작업 자료로 관리한다.

## 2. 컨테이너와 문서 검사

저장소 루트에서 프로젝트 의존성이 설치된 상태로 실행한다(Node 24.16 이상, pnpm 11.4.0). 아래는 macOS 셸 예시다. `C01 C02`를 준비한 별칭 목록으로 바꾼다. 코퍼스 테스트는 디렉터리의 다른 샘플도 함께 검사한다.

```sh
run_dir=$(mktemp -d "${TMPDIR:-/tmp}/toon-clip-qa.XXXXXX")
export run_dir
echo "$run_dir"
bash -s -- C01 C02 <<'SH'
set -eu
git rev-parse HEAD > "$run_dir/versions.txt"
node --version >> "$run_dir/versions.txt"
pnpm --version >> "$run_dir/versions.txt"
for id in "$@"; do
  sample="tests/corpus/formats/local-samples/$id.clip"
  test -s "$sample" && git check-ignore -q -- "$sample" || {
    echo "샘플 경로 또는 Git 제외 규칙을 확인하세요: $id" >&2
    exit 1
  }
  shasum -a 256 "$sample" >> "$run_dir/inputs.sha256"
  for kind in container document; do
    rc=0
    node --import tsx "scripts/inspect-chunked-$kind.mts" --json -- "$sample" > "$run_dir/$id-$kind.json" 2> "$run_dir/$id-$kind.log" || rc=$?
    echo "$id $kind $rc" >> "$run_dir/status.txt"
  done
  rc=0
  node --import tsx scripts/inspect-chunked-layers.mts "$sample" > "$run_dir/$id-layers.json" 2> "$run_dir/$id-layers.log" || rc=$?
  echo "$id layers $rc" >> "$run_dir/status.txt"
done
rc=0
pnpm exec vitest run tests/format-gateway/local-samples-corpus.test.ts --reporter=verbose > "$run_dir/corpus.log" 2>&1 || rc=$?
echo "corpus $rc" >> "$run_dir/status.txt"
cat "$run_dir/status.txt" "$run_dir/corpus.log"
# 전체 결과를 수집한 뒤 실패한 검사 하나라도 있으면 셸도 실패로 종료한다.
awk '$NF != 0 { failed = 1 } END { exit failed + 0 }' "$run_dir/status.txt"
SH
```

- 로그에서 각 `CSFCHUNK` 원고 별칭의 컨테이너 검사와 문서 가져오기 검사가 실제로 실행됐는지 센다. Git 제외 규칙만 통과했다면 실제 원고 검증은 0건이다. 구형 컨테이너에 문서 검사가 등록되지 않으면 구조 검사 결과만 기록한다.
- 컨테이너·문서 JSON 배열에서 해당 별칭의 `report.sha256`을 입력과 대조한다. 컨테이너 `kind`, `truncated`, `issues`, SQLite 스키마 조회 오류를 확인한다. 문서 `report.ok`와 `report.summary.canvas`의 크기·해상도를 확인하고 미리보기가 있으면 `preview.aspectMatchesCanvas`도 본다.
- 문서 `summary.pixels.withPixels`와 `layersWithStoredBlocks`를 함께 본다. 실제 붓질한 래스터가 있는데 저장 블록을 푼 레이어가 0개면 지정점을 대조해 조용한 투명화 여부를 판정한다. 경고·미지원 코드별 총건수를 기록한다. `clip-offscreen-external-absent`, `clip-vector-external-absent`는 실제 빈 데이터와 맞는지 확인한다.
- 컨테이너·문서 검사기의 종료 코드 1은 입력 읽기 실패, 2는 사용법 오류, 4는 예기치 않은 오류다. 문서·레이어 검사기의 3은 가져오기 실패, 130은 중단이다. 레이어 검사기의 2에는 유효하지 않은 레이어 번호·지정점도 포함된다. 코드 0이어도 진단과 CSP 기준값은 따로 대조한다.

## 3. 레이어별 CSP 대조

레이어 JSON의 `layers[]`를 CSP 기준표에 맞춘다. 각 번호의 부모·종류·표시·잠금·불투명도와 실제 레이어 수를 대조한다. 숨긴 부모 아래의 자식은 자체 표시와 유효 표시를 구분한다. 레이어명은 UTF-8 SHA-256(`nameSha256`)으로 대조한다.

**래스터** — 다음 예시에서 별칭·레이어 번호·좌표를 미리 정한 값으로 바꾼다. CSP PNG를 `$run_dir/C01-layer.png`에 두고 같은 좌표를 읽는다(Python 3과 Pillow 필요). 레이어 도구는 각 좌표의 값을 `probes[].rgba`로 출력한다.

```sh
sample="tests/corpus/formats/local-samples/C01.clip"
node --import tsx scripts/inspect-chunked-layers.mts "$sample" 2 120 80 2 121 80 > "$run_dir/C01-points.json"
python3 - "$run_dir/C01-layer.png" 120 80 121 80 <<'PY'
import sys
from PIL import Image

with Image.open(sys.argv[1]) as src:
    rgba = src.convert("RGBA")
    xy = list(map(int, sys.argv[2:]))
    for x, y in zip(xy[::2], xy[1::2]):
        print(x, y, rgba.getpixel((x, y)))
PY
```

CSP에서 그림이 있는 지점이 디코드 범위(`extent`) 밖이면 위치 오류로 기록한다. 두 알파가 모두 0인 점은 알파를 비교하고, 나머지는 RGBA 네 채널을 대조한다. 반투명 색이 다르면 기준본의 색 변환·불투명도 설정을 맞춰 다시 내보낸다. 차이가 남으면 좌표와 채널 차이를 기록한다. 이 비교가 보증하는 범위는 지정한 레이어의 측정점이다.

**식자** — 대사별 UTF-8 파일을 로컬에서 `shasum -a 256`으로 해시해 레이어별 `textGroups[].sha256`과 순서대로 비교한다. 공백·줄바꿈·보이지 않는 마지막 개행을 확인한다. 동일한 이름의 두 레이어에서 본문 해시가 서로 바뀌거나, `truncated`로 잘린 내용이 있으면 영향받은 묶음을 기록한다.

**벡터·마스크** — `vector.lists[]`의 역할과 객체 유무를 실제 레이어에 맞춘다. 확인 가능한 객체 수를 비교하고, 내부 점 개수는 동일 파일의 회귀 추적용으로 기록한다. 빈 목록을 확인된 정상 선화로 집계하지 않는다. 마스크 유무·활성 상태는 레이어별 `mask`에서 대조한다. 글자 조판, 벡터 획 렌더링, 마스크 적용 외형과 3D 편집 정보는 이 판독기의 지원 범위 밖이다.

## 4. 판정, 재검과 결과표

| 판정 | 기준 |
| --- | --- |
| 통과 | 해당 파일의 자동 검사 통과, 지원 항목의 CSP 대조 일치, 미설명 진단 0건. 확인한 레이어·점의 수를 명시한다. |
| 부분 호환 | 지원 항목이 통과했고 문서에 알려진 한계가 있다. 영향받는 레이어와 보존되지 않는 결과를 기록한다. |
| 실패 | 지원 항목의 유실·오귀속·픽셀 차이·가져오기 실패가 재현되거나, 해당 샘플의 필수 자동 검사가 재실행해도 실패한다. |
| 미검증·판정 보류 | 입력 0개, 기준본 부재, 미등록, 중단, 비교 조건 불일치, 원인이 밝혀지지 않은 진단·검사 오류. 필요한 증거를 적고 통과 집계에서 제외한다. |

실패하거나 보류한 원고는 같은 입력 SHA·CSP 기준본·환경으로 재검한다. #3016 회귀 여부는 별도 체크아웃의 첫 부모 `09edd2a7f`와 병합본 `a59332583`에 같은 입력·같은 도구 버전을 적용해 가른다. 두 체크아웃의 `scripts/inspect-chunked-layers.mts`에 동일 버전의 도구를 각각 복사해 해당 루트에서 실행한다. 도구가 자신의 위치를 기준으로 그 체크아웃의 판독기를 불러오기 때문이다. 두 결과의 입력 SHA와 판독기 SHA를 확인한다. 수정 후에는 실패 원고와 이전에 통과한 원고 전체를 다시 검사한다.

회차 머리말에 실행일·담당/검토자·판독기 SHA·도구 버전·Node/pnpm 버전·실제 원고 수·대조용 파일 수·미검증 유형을 적는다.

| 별칭·SHA-256 | 실제/대조용·CSP 버전·OS·크기 | 검사 기능·레이어/점 수 | CSP 기대값 → 판독값 | 자동 검사 결과·진단 코드×건수 | 판정·재검 SHA/이슈 |
| --- | --- | --- | --- | --- | --- |
| C01 | | | | | |
| C02 | | | | | |

회차가 끝나면 임시 폴더에서 익명 별칭의 요약과 결과표를 권한 있는 비공개 보관 위치로 옮긴다. 이슈에는 별칭, 판독기 SHA, 재현 명령, 기대값과 관측값, 재현 횟수를 적는다. 원고·PNG·대사·작품명·작업 경로는 공유하지 않고, 필요한 차이만 ‘알파 255 → 0’, ‘두 레이어의 대사 교환’처럼 적는다.

[판독기 설계와 한계](../design/chunked-sqlite-document-reader-secondary-spec-2026-10-29.md) · [코퍼스 등록 조건과 판정식](../../tests/format-gateway/local-samples-corpus.test.ts)
