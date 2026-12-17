# 음성 인식 모델(Whisper base, 8비트 양자화) 자산 고지

- 파일 7개(합계 79,664,191 bytes). 모두 아래 원본과 **바이트까지 같다**(SHA-256 대조, 2026-12-03). 이름만 바꿨고
  내용은 고치지 않았으므로 변경 고지 대상이 아니다.

  | 이 저장소 파일 | 원본 경로 | bytes | SHA-256 |
  |---|---|---|---|
  | `whisper-base-encoder-q8.onnx` | `onnx/encoder_model_quantized.onnx` | 23,201,314 | `5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46` |
  | `whisper-base-decoder-merged-q8.onnx` | `onnx/decoder_model_merged_quantized.onnx` | 53,693,315 | `fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b` |
  | `whisper-base-config.json` | `config.json` | 2,243 | `f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b` |
  | `whisper-base-generation-config.json` | `generation_config.json` | 3,832 | `61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0` |
  | `whisper-base-preprocessor-config.json` | `preprocessor_config.json` | 339 | `a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d` |
  | `whisper-base-tokenizer.json` | `tokenizer.json` | 2,480,466 | `27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566` |
  | `whisper-base-tokenizer-config.json` | `tokenizer_config.json` | 282,682 | `2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573` |

- 모델: Whisper base(Alec Radford 외, "Robust Speech Recognition via Large-Scale Weak Supervision",
  arXiv:2212.04356). 매개변수 74M, 6층 인코더·6층 디코더, 폭 512, 80 mel 입력의 다국어 음성 인식 모델이다.
  모션 웹툰 자막 패널의 "오디오에서 자막 만들기"가 녹음 오디오를 글로 옮기는 데(전사만, 번역 안 씀) 쓴다.
- 원본(리비전 고정): Hugging Face `onnx-community/whisper-base@27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c`
  (ONNX 파일 마지막 변경 커밋 `0dc963c325ab2554e6dcedbb458decbffb4dc5b1`, 2024-05-24). 8비트 양자화
  (`_quantized`: 인코더 QUInt8, 디코더 QInt8) 변환본을 그대로 쓴다.
  https://huggingface.co/onnx-community/whisper-base/tree/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c
- 라이선스: **Apache License 2.0** (상용 사용 가능). 근거: 변환본 카드와 원 모델 카드(`openai/whisper-base`)
  머리말(YAML front matter)의 `license: apache-2.0`. 두 Hugging Face 저장소에는 LICENSE·NOTICE 파일이 없다
  (2026-12-03 확인). 전문은
  [검출기 고지의 Apache License 2.0 전문](comic-text-bubble-detector-v4s-int8.LICENSE.md#apache-license-20-전문)을
  참조한다. 원본에 NOTICE 파일이 없어 함께 옮길 NOTICE 문구는 없다.
- 학습 데이터: 논문 기준 인터넷에서 모은 오디오·자막 680,000시간(약한 지도), 그중 한국어 음성 인식 7,993시간.
  원본 목록은 공개되지 않아 학습 출처를 추가 검토한다(배포 검사
  `scripts/check-restricted-model-distribution.mjs`의 `review` 항목, 인코더·디코더 해시 2개).
- 정확도: 논문 표13의 FLEURS 한국어 단어 오류율(WER)은 원본(fp32) 기준 27.8%다. 이 8비트 파일의 값은
  측정하지 않았다(측정하면 이 줄에 적는다). 화면은 "원본 모델 약 28%"라고만 말하고 확인·수정을 요청한다.
- 입출력 계약: 16 kHz 모노 float32 오디오를 30초 창(5초 겹침)으로 나눠 80×3000 log-mel 특징을 만들고, 인코더
  `input_features` → `last_hidden_state`, 병합 디코더(KV 캐시 분기 포함)가 토큰과 구간 타임스탬프(0.02초 단위)를 낸다.
  언어는 자동 감지하지 않고 사용자가 고른 값(ko·en)을 넣는다.
- 배포: 디코더는 Cloudflare 정적 자산 한도(25 MiB)를 넘어 R2에서 같은 경로로 서빙한다(압축 사본 없음).
  나머지 6개 파일은 일반 정적 자산이다.
- 런타임: @huggingface/transformers 4.3.2(Apache-2.0)의 음성 인식 파이프라인과 onnxruntime-web 1.31.1
  (MIT License, Microsoft) WASM 실행 경로. 메인 화면과 떨어진 전용 워커에서 돌고, 오디오는 기기를 떠나지 않는다.
  실행 전에 7개 파일의 바이트 길이와 SHA-256을 확인한다. 실측(속도·메모리): (측정 후 기록).
