export const STUDIO_LORA_TRAINING_COPY = {
  ko: {
    configure: "fal.ai 키를 등록한 뒤 학습이나 학습 모델 생성을 실행해 주세요.",
    presets: "키가 없으면 기존 그림체 프리셋이나 참조 이미지 도구를 이용해 주세요. 프리셋은 모델 학습을 수행하지 않아요.",
    legacyStatus: "이전 프리셋 기록",
    legacyDescription: "실제 학습 모델이 아닌 이전 로컬 프리셋이에요.",
    legacyImages: "참조 이미지",
  },
  en: {
    configure: "Add your fal.ai key before training or generating with a trained model.",
    presets: "Without a key, use the existing drawing style presets or reference image tools. Presets do not train a model.",
    legacyStatus: "Previous preset record",
    legacyDescription: "This is a previous local preset, not a trained model.",
    legacyImages: "Reference images",
  },
} as const;
