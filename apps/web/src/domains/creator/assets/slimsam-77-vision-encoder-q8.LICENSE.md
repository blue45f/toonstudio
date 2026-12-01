# SlimSAM-77 이미지 인코더 모델 자산 고지

- 파일: `slimsam-77-vision-encoder-q8.onnx` (8,882,165 bytes)
- SHA-256: `cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971`
- 모델: SlimSAM-77 (uniform) — Chen, Fang, Ma, Wang, "SlimSAM: 0.1% Data
  Makes Segment Anything Slim" (arXiv:2312.05284). Segment Anything
  (Kirillov et al., arXiv:2304.02643)을 가지치기·증류한 경량판으로,
  그림에서 누른 점이 속한 물체를 마스크로 찾는 데 쓴다.
- 원본 프로젝트: https://github.com/czg1225/SlimSAM — 코드와 가중치 모두
  **Apache License 2.0** (상용 사용 가능). Segment Anything 원본
  (https://github.com/facebookresearch/segment-anything)도 Apache-2.0이다.
- 이 파일은 Hugging Face `Xenova/slimsam-77-uniform`(Apache-2.0, 원본
  `nielsr/slimsam-77-uniform`의 Transformers.js ONNX 변환)의
  `onnx/vision_encoder_quantized.onnx`와 바이트까지 같다(위 SHA-256 확인).
  양자화(int8)는 변환본 배포자가 한 것이며 추가 조건을 부과하지 않는다.
  가중치에 대한 권리 부여는 원본 프로젝트의 Apache-2.0 라이선스를 따른다.
- 텐서 계약: 입력 `pixel_values` float32 `[1,3,1024,1024]` (긴 변을 1024로
  쌍선형 크기 조정 → 0..1 → ImageNet mean/std 정규화 → 오른쪽·아래를 0으로
  채움), 출력 `image_embeddings`·`image_positional_embeddings` float32
  `[1,256,64,64]`.
- 런타임: onnxruntime-web (MIT License, Microsoft). 원본 픽셀은 기기를
  떠나지 않는다.
