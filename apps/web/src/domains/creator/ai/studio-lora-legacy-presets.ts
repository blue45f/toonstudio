interface StudioLoraLegacyPresetIdentity {
  readonly providerRequestId: string;
  readonly loraFileUrl?: string | null;
  readonly legacyLocalPreset?: boolean;
}

/** 과거 로컬 프리셋은 공급자 학습·조회 대상과 구분한다. */
export function isLegacyLocalStudioLoraJob(job: StudioLoraLegacyPresetIdentity): boolean {
  return job.legacyLocalPreset === true || job.providerRequestId.startsWith("local-")
    || job.loraFileUrl?.startsWith("lora://builtin-style/") === true;
}
