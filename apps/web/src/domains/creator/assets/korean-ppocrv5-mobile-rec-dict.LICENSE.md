# 한국어 글줄 인식기 사전 자산 고지

- 파일: `korean-ppocrv5-mobile-rec-dict.json` (71,345 bytes)
- SHA-256: `8c89748b14e07b3332eb3fa569cf39eb78dbfc7ed2fe0f333f19f9574e94c6f3`
- 내용: `korean-ppocrv5-mobile-rec.onnx`(korean_PP-OCRv5_mobile_rec)의 글자 사전. JSON 문자열 배열 하나이고,
  11,945개 항목이 모두 코드포인트 하나이며 중복이 없다. 구성: 한글 음절 11,172, 조합형 자모 238
  (U+1100–11FF), 호환 자모 94, ASCII 94, 그 밖의 문장부호·기호·그리스 문자 등 347, 한자 0.
- 원본(리비전 고정): Hugging Face
  `PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx@5c6f574b8e2230adf4287b33e736d71b9fabd28e`의
  `inference.yml` (96,039 bytes, SHA-256
  `f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998`)에 든 `PostProcess.character_dict`.
  https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/tree/5c6f574b8e2230adf4287b33e736d71b9fabd28e
- 라이선스: **Apache License 2.0** (원본 저장소 카드 머리말 `license: apache-2.0`, LICENSE·NOTICE 파일
  없음). 전문은
  [검출기 고지의 Apache License 2.0 전문](comic-text-bubble-detector-v4s-int8.LICENSE.md#apache-license-20-전문)을
  참조한다.
- **변경 고지(Apache-2.0 제4조 b)**: 이 파일은 위 `inference.yml`을 ToonStudio가 고친 파생본이다
  (2026-11-29). YAML 목록 `PostProcess.character_dict`를 JSON 문자열 배열(한 줄, 끝에 줄바꿈 하나)로
  형식만 바꿨다. 항목의 추가·삭제·순서 변경·정규화(NFC 등)는 없고, yml의 나머지 설정(전처리 값·모델 이름
  등)은 옮기지 않았다. CTC blank(0번)와 공백(마지막) 클래스는 파일에 넣지 않았다: PaddleOCR
  `CTCLabelDecode`(공백 문자 사용)처럼 런타임이 `["", ...사전, " "]`로 더해 모델 출력 차원 11,947과
  맞춘다. 같은 변환을 PyYAML로 해도 바이트가 같다.
- 변환 명령(저장소 루트에서, 루트 devDependency `yaml@2.9.1`):

  ```sh
  node -e 'const Y=require("yaml"),fs=require("fs");const d=Y.parse(fs.readFileSync(process.argv[1],"utf8")).PostProcess.character_dict.map(String);if(d.length!==11945||new Set(d).size!==11945||d.some(c=>[...c].length!==1))throw new Error("dict");fs.writeFileSync(process.argv[2],JSON.stringify(d)+"\n")' inference.yml apps/web/src/domains/creator/assets/korean-ppocrv5-mobile-rec-dict.json
  ```

- 고정 점검값(클래스 번호): '가' 333, '?' 11535, 'A' 11536, 공백 11946. NFC를 적용하면 바뀌는 항목이
  2개(Å U+212B, Ω U+2126) 있지만 사전 자체는 원본 그대로 둔다.
- 검사: ONNX 공급자를 거치지 않으므로 `studio-onnx-runtime-assets.ts`의
  `loadStudioComicOcrDictionaryBytes()`가 받은 바이트의 길이와 SHA-256을 직접 확인한다.
