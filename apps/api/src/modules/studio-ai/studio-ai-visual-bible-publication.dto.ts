import { StudioAiVisualBiblePublicationSchema } from "@toonstudio/contracts/studio-ai-comic-director-publication";
import { createZodDto } from "nestjs-zod";

export class StudioAiVisualBiblePublicationDto extends createZodDto(StudioAiVisualBiblePublicationSchema) {}
