# 깊이 추정 모델(Depth Anything V2 Small) 자산 고지

- 파일: `depth-anything-v2-small-q4f16.onnx` (19,126,267 bytes)
- SHA-256: `eca72971aea64216d767c70c534160de53b5435b588d362bac6dbd5a73f9bf1e`
- 모델: Depth Anything V2 Small(Lihe Yang 외, "Depth Anything V2", arXiv:2406.09414). 매개변수 24.8M,
  DINOv2-S 인코더와 DPT 머리로 된 단안 깊이 추정 모델이다. 출력은 상대 역깊이(값이 클수록 가깝다)라
  실제 거리는 아니다. 자동 명암 "AI 입체"가 그림의 앞뒤와 둥근 정도(형태)를 읽는 데 쓴다.
- 원본(리비전 고정): Hugging Face
  `onnx-community/depth-anything-v2-small@4472b7362082ad9968fee890ca0f1e5aca36b93d`의
  `onnx/model_q4f16.onnx`와 **바이트까지 같다**(위 SHA-256과 저장소 LFS oid가 같음을 2026-12-01 확인).
  고치지 않았으므로 변경 고지 대상이 아니다. 같은 계정의 새 저장소(`…-ONNX`)는 외부 데이터 형식(파일 두 개)이라
  바이트 버퍼 하나를 받는 이 앱의 실행 틀에 맞는 옛 저장소의 단일 파일을 쓴다.
  https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d
- 라이선스: **Apache License 2.0** (상용 사용 가능). 근거는 두 가지다.
  - 변환본 카드와 원 모델 카드(`depth-anything/Depth-Anything-V2-Small`) 머리말(YAML front matter)의
    `license: apache-2.0`.
  - 원 저자 GitHub README(https://github.com/DepthAnything/Depth-Anything-V2)의 문장
    "Depth-Anything-V2-Small model is under the Apache-2.0 license. Depth-Anything-V2-Base/Large/Giant models
    are under the CC-BY-NC-4.0 license."
  두 Hugging Face 저장소에는 LICENSE·NOTICE 파일이 없다(2026-12-01 확인). 전문은
  [검출기 고지의 Apache License 2.0 전문](comic-text-bubble-detector-v4s-int8.LICENSE.md#apache-license-20-전문)을
  참조한다. 원본에 NOTICE 파일이 없어 함께 옮길 NOTICE 문구는 없다.
- **주의**: 같은 계열의 Base·Large·Giant는 비상업(CC-BY-NC-4.0) 라이선스라 이 파일 대신 넣지 않는다. 배포 검사
  (`scripts/check-restricted-model-distribution.mjs`)가 Base·Large 변환본 전부(fp32·fp16·q4·q4f16·bnb4·int8·quantized,
  uint8은 quantized와 같은 파일, 서로 다른 해시 14개)를 `block`으로 막는다.
- 학습 데이터: 카드 기준 "595K synthetic labeled images and 62M+ real unlabeled images"(논문에 공개).
- 텐서 계약: 입력 `pixel_values` float32 `[1,3,518,518]`, 출력 `predicted_depth` float32 `[1,518,518]`. 메모리가
  적은 기기에서는 같은 파일을 `[1,3,392,392]` → `[1,392,392]`로 쓴다. 그래프의 배치·높이·너비 차원은 가변이지만
  이 모양으로 고정해 쓴다. 입력은 그림을 흰 바탕에 합성해 정사각형으로 늘린(비율 무시) 뒤 `/255`, ImageNet
  평균·표준편차로 정규화한 NCHW다. 긴 변이 짧은 변의 2배를 넘는 그림은 거절한다. 입출력은 float32이고 내부
  가중치만 4비트·float16으로 양자화돼 있다(`MatMulNBits`).
- 런타임과 실측: onnxruntime-web (MIT License, Microsoft) WASM 실행 경로, 메인 화면과 떨어진 전용 워커에서 돈다.
  2026-12-01 Node 실측(onnxruntime-web 1.31.1 JSEP 바이너리)에서 518²는 단일 스레드 7.7~9.2초, 4스레드 약 5초였고,
  fp32 원본 대비 깊이 피어슨 상관은 0.979~0.998이었다. 실행 중 일시 메모리는 약 0.9~1.1 GB다. 원본 픽셀은 기기를
  떠나지 않는다.
