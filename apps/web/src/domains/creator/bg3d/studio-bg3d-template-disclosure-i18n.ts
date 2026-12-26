/** Only the disclosure copy is eager. Verified scene metadata stays in its lazy module. */
import { registerI18nEnglishSourceEntries, registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.bg3d.verified.title": "검증 모델 장면",
  "studio.bg3d.verified.disclosureHint": "검증된 GLB 장면",
  "studio.bg3d.userTemplateLibrary.title": "내 템플릿",
  "studio.bg3d.userTemplateLibrary.count": "{count}개",
  "studio.bg3d.userTemplateLibrary.countOne": "{count}개",
});

registerI18nEnglishSourceEntries({
  "studio.bg3d.verified.title": "Verified model scenes",
  "studio.bg3d.verified.disclosureHint": "Verified GLB scenes",
  "studio.bg3d.userTemplateLibrary.title": "My templates",
  "studio.bg3d.userTemplateLibrary.count": "{count} templates",
  "studio.bg3d.userTemplateLibrary.countOne": "{count} template",
});
