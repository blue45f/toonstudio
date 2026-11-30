# 한국어 글줄 인식기 모델 자산 고지

- 파일: `korean-ppocrv5-mobile-rec.onnx` (13,418,787 bytes)
- SHA-256: `92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08`
- 모델: korean_PP-OCRv5_mobile_rec — PaddleOCR 팀의 PP-OCRv5 글줄 인식 모델 가운데 한국어 경량판(CTC
  해독). 그림에서 잘라 낸 가로 글줄 하나를 글자로 읽는다. 사전에 ASCII 94자가 모두 있어 영어 글줄도
  읽는다. 기기 안 만화 글자 인식의 둘째 단계(글자 읽기)에 쓴다.
- 원본(리비전 고정): Hugging Face
  `PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx@5c6f574b8e2230adf4287b33e736d71b9fabd28e`의
  `inference.onnx`와 **바이트까지 같다**(위 SHA-256 확인). 고치지 않았으므로 변경 고지 대상이 아니다.
  https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/tree/5c6f574b8e2230adf4287b33e736d71b9fabd28e
- 라이선스: **Apache License 2.0** (상용 사용 가능). 근거는 저장소 카드(`README.md`, 28 bytes)
  머리말(YAML front matter)의 `license: apache-2.0`뿐이고, 저장소에는 LICENSE·NOTICE 파일이 없다
  (2026-11-29 확인). 원 모델 저장소 `PaddlePaddle/korean_PP-OCRv5_mobile_rec` 카드도 같은 머리말을
  쓰고, PaddleOCR(https://github.com/PaddlePaddle/PaddleOCR)도 Apache-2.0이다. 전문은
  [검출기 고지의 Apache License 2.0 전문](comic-text-bubble-detector-v4s-int8.LICENSE.md#apache-license-20-전문)을
  참조한다. 원본에 NOTICE 파일이 없어 함께 옮길 NOTICE 문구는 없다.
- 정확도: `_onnx` 저장소 카드에는 수치가 없다. `PaddlePaddle/korean_PP-OCRv5_mobile_rec` 카드는 한국어
  데이터셋 정확도를 **88.0%**로 적는다. 문장부호를 포함해 한 글자라도 틀리면 그 줄 전체를 틀린 것으로
  센 값이다. https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec
- 한계: 띄어쓰기가 빠질 수 있다(같은 카드의 예시 결과도 '리에 씨가 자기는돈이 많이있는다고 했어요'처럼
  일부 띄어쓰기가 빠져 있다). ♡♥♪★☆, 전각 문장부호(～？！), 「」『』, 한자는 사전에 없어 읽지 못한다.
  세로쓰기는 읽지 않는다. 그래서 인식 결과는 사람이 검수한 뒤에만 캔버스에 넣는다.
- 텐서 계약: 입력 `x` float32 `[1,3,48,640]` (높이 48로 비율을 지켜 줄인 BGR, `(x/255 − 0.5)/0.5`,
  오른쪽을 0으로 채움), 출력 `fetch_name_0` float32 `[1,80,11947]` (단계마다 softmax 확률). 그래프(IR 3,
  opset 7)의 배치·너비 차원은 가변이지만 이 모양으로 고정해 쓴다. 클래스는 `["", ...사전 11,945자, " "]`
  = 11,947개다: 0번은 CTC blank, 마지막(11946번)은 공백이며, 둘 다 PaddleOCR `CTCLabelDecode`처럼
  런타임이 더한다. 사전은 `korean-ppocrv5-mobile-rec-dict.json`(고지:
  `korean-ppocrv5-mobile-rec-dict.LICENSE.md`)이다.
- 런타임: onnxruntime-web (MIT License, Microsoft), WASM 실행 경로. onnxruntime-web 1.31.1 WASM에서
  합성 글줄 5개의 인식 결과가 네이티브와 같았다(2026-11-29 검토). 원본 픽셀은 기기를 떠나지 않는다.
