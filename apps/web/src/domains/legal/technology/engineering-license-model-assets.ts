/**
 * 브라우저에서 실행하는 ONNX 모델 자산의 라이선스 현황.
 * 라이브러리 목록(engineering-license-inventory.ts)과 분리해 파일 크기 래칫을 지키며,
 * 기존 import 경로는 engineering-license-inventory.ts의 재수출로 그대로 유지된다.
 */
import type { LocalizedText } from "./engineering-story-content";

export interface EngineeringModelAssetLicense {
  readonly file: string;
  readonly license: string;
  readonly bytes: number;
  readonly rightsStatus: "declared-permissive" | "restricted" | "unverified";
  readonly role: LocalizedText;
  readonly note?: LocalizedText;
}

/**
 * 브라우저에서 실행하는 ONNX 모델 자산. 각 항목은 자산 옆의 .LICENSE.md 고지를
 * 근거로 하며, 고지가 없는 모델은 이 표에 넣지 않는다. 모델 파일은
 * apps/web/src/domains/creator/assets/에 있고 SHA-256 다이제스트로 검증한다.
 */
export const ENGINEERING_MODEL_ASSET_LICENSES: readonly EngineeringModelAssetLicense[] = [
  {
    file: "u2netp.onnx",
    license: "Apache-2.0",
    rightsStatus: "declared-permissive",
    bytes: 4574861,
    role: { ko: "일반 피사체 분리와 배경 제거", en: "General subject separation and background removal" },
  },
  {
    file: "teed.onnx",
    license: "MIT",
    rightsStatus: "declared-permissive",
    bytes: 248429,
    role: { ko: "사진과 참조 이미지에서 선(엣지) 추출", en: "Extracting edges (line art) from photos and references" },
  },
  {
    file: "realesrgan-anime-6b.onnx",
    license: "BSD-3-Clause",
    rightsStatus: "declared-permissive",
    bytes: 17939941,
    role: { ko: "일러스트·애니메이션 4배 업스케일", en: "4x upscaling for illustrations and animation" },
  },
  {
    file: "animegan2-face-paint-512-v2.onnx",
    license: "MIT (repository checkpoint)",
    rightsStatus: "declared-permissive",
    bytes: 8702673,
    role: { ko: "인물 사진의 애니메이션풍 얼굴 변환", en: "Anime-style face conversion for portraits" },
    note: { ko: "2026-11-05 확인: 별도 학습 모델의 체크포인트가 저자가 관리하는 저장소에서 root MIT와 함께 배포된다는 근거로 분류했습니다. 학습 출처는 일부만 공개돼 추가 검토하며, Paprika의 비상업 조건이 자동으로 적용된다고 단정하지 않습니다.", en: "Reviewed 2026-11-05: this classification follows the separately trained checkpoint being distributed with the root MIT license in the author's maintained repository. Training provenance is partially documented and remains under review; Paprika's non-commercial terms are not automatically applied." },
  },
  {
    file: "slimsam-77-vision-encoder-q8.onnx",
    license: "Apache-2.0",
    rightsStatus: "declared-permissive",
    bytes: 8882165,
    role: { ko: "클릭한 점의 물체를 찾는 기기 안 물체 선택(이미지 인코더)", en: "On-device click-to-select objects (image encoder)" },
  },
  {
    file: "slimsam-77-mask-decoder-q8.onnx",
    license: "Apache-2.0 (modified)",
    rightsStatus: "declared-permissive",
    bytes: 4903909,
    role: { ko: "클릭한 점의 물체 마스크를 만드는 기기 안 물체 선택(마스크 디코더)", en: "On-device click-to-select objects (mask decoder)" },
    note: { ko: "2026-11-29 확인: SlimSAM(Apache-2.0)의 Transformers.js ONNX 변환본에서 점 라벨 입력만 int32로 받도록 Cast 노드 하나를 더한 파생본입니다. 가중치는 그대로이며, 바꾼 사실을 자산 고지에 적었습니다.", en: "Reviewed 2026-11-29: derived from the Transformers.js ONNX conversion of SlimSAM (Apache-2.0) by adding one Cast node so the point-label input takes int32. Weights are unchanged and the modification is stated in the asset notice." },
  },
  {
    file: "comic-text-bubble-detector-v4s-int8.onnx",
    license: "Apache-2.0 (modified)",
    rightsStatus: "declared-permissive",
    bytes: 11121004,
    role: { ko: "만화 그림에서 말풍선과 글자 위치를 찾는 기기 안 말풍선 글자 읽기(검출기)", en: "On-device balloon text reading: finds balloons and text in comic images (detector)" },
    note: { ko: "2026-11-29 확인: 원본 저장소는 카드 머리말에 Apache-2.0만 표기하고 LICENSE·NOTICE 파일이 없어 자산 고지에 Apache License 2.0 전문을 실었습니다. int32 입출력 Cast 노드 두 개만 더한 파생본이며 가중치는 그대로입니다. 카드의 학습 설명은 같은 저장소의 다른 파일인 r50vd 기준입니다. v4-s의 학습 데이터와 기반 체크포인트가 공개되지 않았고, 구조로 추정되는 RT-DETRv4의 DINOv3 교사 증류 조건도 정리되지 않아 학습 출처를 추가 검토합니다. 배포 점검의 출처 검토 항목입니다. 검출 앞뒤의 처리, 곧 조각 나누기와 병합 규칙, 기준값, 전처리, 점수 문턱, 클래스 구분은 comic-translate(https://github.com/ogkalu2/comic-translate, Apache-2.0, 커밋 8977b91a)의 slicer.py, geometry.py, rtdetr_v2_onnx.py를 TypeScript로 옮기면서 고쳤습니다(Apache-2.0 제4조 b). 바꾼 점은 이렇습니다. 마지막 조각을 그림 끝에 맞추고, 남은 부분이 짧으면 조각 수를 줄이는 규칙을 실제로 쓰며, 가로로 긴 그림도 자릅니다. 상자 좌표는 정수로 자르지 않고 조각 안으로 잘라 넣고, 세 클래스를 따로 병합하며, 이음매를 합치는 대신 두 조각에 잘린 상자만 합칩니다.", en: "Reviewed 2026-11-29: the upstream repository only tags Apache-2.0 in its card front matter and has no LICENSE or NOTICE file, so the asset notice carries the full Apache License 2.0 text. This is a derivative that only adds two int32 input/output Cast nodes; the weights are unchanged. The card's training description refers to a different file in the same repository (r50vd); the training data and base checkpoint of v4-s are undisclosed, and the terms of the DINOv3-teacher distillation used by RT-DETRv4, which the graph structure suggests, are unsettled, so training provenance remains under additional review (a provenance-review item in the distribution check). The processing around detection (slicing and merge rules with their thresholds, preprocessing, score threshold and class handling) was ported to TypeScript, with changes, from slicer.py, geometry.py and rtdetr_v2_onnx.py of comic-translate (https://github.com/ogkalu2/comic-translate, Apache-2.0, commit 8977b91a) (Apache-2.0 section 4(b)). Changes: the last slice ends at the image edge, the rule that reduces the slice count for a short remainder is actually applied, wide images are sliced too, box coordinates are clipped into the slice instead of truncated to integers, the three classes merge separately, and instead of the seam merge only boxes cut across two slices are joined." },
  },
  {
    file: "korean-ppocrv5-mobile-rec.onnx",
    license: "Apache-2.0",
    rightsStatus: "declared-permissive",
    bytes: 13418787,
    role: { ko: "잘라 낸 한국어·영어 가로 글줄을 글자로 읽는 기기 안 말풍선 글자 읽기(인식기)", en: "On-device balloon text reading: reads cropped horizontal Korean and English text lines (recognizer)" },
    note: { ko: "2026-11-30 확인: 모델 파일은 원본과 바이트까지 같습니다. 함께 배포하는 글자 사전 korean-ppocrv5-mobile-rec-dict.json(71,345 B)은 같은 리비전 inference.yml의 character_dict를 JSON 배열로 형식만 바꾼 파생본이고(Apache-2.0 제4조 b), 바꾼 사실은 사전 자산 고지에 적었습니다.", en: "Reviewed 2026-11-30: the model file is byte-identical to the upstream file. The bundled character dictionary korean-ppocrv5-mobile-rec-dict.json (71,345 B) is a derivative that only reformats the character_dict of the same revision's inference.yml as a JSON array (Apache-2.0 section 4(b)); the change is stated in the dictionary's asset notice." },
  },
  {
    file: "depth-anything-v2-small-q4f16.onnx",
    license: "Apache-2.0",
    rightsStatus: "declared-permissive",
    bytes: 19126267,
    role: { ko: "그림의 앞뒤·둥근 정도를 읽는 기기 안 깊이 추정(자동 명암 AI 입체)", en: "On-device depth estimation for the form of a drawing (auto shading, AI depth)" },
    note: { ko: "2026-12-01 확인: Depth Anything V2는 Small만 Apache-2.0이고 Base·Large·Giant는 CC-BY-NC-4.0(비상업)이라 쓰지 않습니다. 배포 검사가 Base·Large 변환본의 해시를 막습니다. 모델 파일은 onnx-community 변환본과 바이트까지 같습니다.", en: "Reviewed 2026-12-01: only the Small Depth Anything V2 model is Apache-2.0; Base, Large and Giant are CC-BY-NC-4.0 (non-commercial) and are not used, and the distribution check blocks the hashes of the Base and Large conversions. The model file is byte-identical to the onnx-community conversion." },
  },
  {
    file: "whisper-base-encoder-q8.onnx",
    license: "Apache-2.0",
    rightsStatus: "declared-permissive",
    bytes: 23201314,
    role: { ko: "모션 웹툰 오디오 자막의 기기 안 음성 인식(Whisper base 인코더, 8비트)", en: "On-device speech recognition for motion webtoon audio captions (Whisper base encoder, 8-bit)" },
    note: { ko: "2026-12-03 확인: onnx-community/whisper-base 변환본(리비전 27a07b4b)과 바이트까지 같습니다. 변환본 카드와 원 모델 카드(openai/whisper-base)가 apache-2.0이고 두 저장소에 LICENSE·NOTICE 파일은 없습니다. 토크나이저·설정 JSON 5개(2,769,562 B)를 함께 배포합니다. 학습 출처는 논문에 규모(68만 시간, 한국어 7,993시간)만 공개돼 추가 검토 대상으로 둡니다.", en: "Reviewed 2026-12-03: byte-identical to the onnx-community/whisper-base conversion (revision 27a07b4b). Both the conversion card and the original model card (openai/whisper-base) declare apache-2.0, and neither repository has a LICENSE or NOTICE file. Five tokenizer and config JSON files (2,769,562 B) ship with it. The training sources are disclosed only by scale in the paper (680,000 hours, 7,993 hours of Korean), so they remain under additional review." },
  },
  {
    file: "whisper-base-decoder-merged-q8.onnx",
    license: "Apache-2.0",
    rightsStatus: "declared-permissive",
    bytes: 53693315,
    role: { ko: "모션 웹툰 오디오 자막의 기기 안 음성 인식(Whisper base 병합 디코더, 8비트)", en: "On-device speech recognition for motion webtoon audio captions (Whisper base merged decoder, 8-bit)" },
    note: { ko: "인코더와 같은 원본·라이선스입니다(바이트까지 같음). 25 MiB를 넘어 Cloudflare R2에서 같은 경로로 서빙합니다. 학습 출처는 인코더와 같이 추가 검토 대상입니다.", en: "Same source and license as the encoder (byte-identical). It exceeds 25 MiB, so Cloudflare R2 serves it at the same path. Its training sources are under additional review, as for the encoder." },
  },
];
