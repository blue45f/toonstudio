# SlimSAM-77 마스크 디코더 모델 자산 고지

- 파일: `slimsam-77-mask-decoder-q8.onnx` (4,903,909 bytes)
- SHA-256: `20e753c35172ee2fb8bba11bda3c79bc3b78a6e28694eb60c9d1aea63991d58d`
- 모델: SlimSAM-77 (uniform)의 프롬프트 인코더·마스크 디코더 — Chen, Fang,
  Ma, Wang, "SlimSAM: 0.1% Data Makes Segment Anything Slim"
  (arXiv:2312.05284). Segment Anything(Kirillov et al., arXiv:2304.02643)의
  경량판이다.
- 원본 프로젝트: https://github.com/czg1225/SlimSAM — 코드와 가중치 모두
  **Apache License 2.0** (상용 사용 가능).
- **변경 고지(Apache-2.0 제4조 b)**: 이 파일은 Hugging Face
  `Xenova/slimsam-77-uniform`(Apache-2.0)의
  `onnx/prompt_encoder_mask_decoder_quantized.onnx`(4,903,810 bytes,
  SHA-256 `cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2`)를
  ToonStudio가 고친 파생본이다. 바꾼 것은 하나뿐이다: 그래프 입력
  `input_labels`의 형식을 int64에서 int32로 바꾸고, 그 입력을 int64로 되돌리는
  `Cast` 노드(`toonstudio_input_labels_int32_to_int64`)를 그래프 맨 앞에 더했다.
  가중치와 나머지 노드는 그대로다. 같은 입력에서 원본과 출력이 같음(최대
  절대 차 0)을 onnxruntime으로 확인했다. 이유: 이 저장소의 ONNX 실행 틀은
  int64 텐서를 받지 않는다.
- 텐서 계약: 입력 `input_points` float32 `[1,1,1,2]` (인코더 입력 크기 기준
  좌표), `input_labels` int32 `[1,1,1]` (1 = 물체, 0 = 배경),
  `image_embeddings`·`image_positional_embeddings` float32 `[1,256,64,64]`.
  출력 `iou_scores` float32 `[1,1,3]`, `pred_masks` float32 `[1,1,3,256,256]`
  (로짓, 1024² 패딩 입력 전체를 덮는다).
- 런타임: onnxruntime-web (MIT License, Microsoft). 원본 픽셀은 기기를
  떠나지 않는다.
