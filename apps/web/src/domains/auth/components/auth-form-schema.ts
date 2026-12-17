import { z } from "zod";

export const authSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "이메일을 입력해 주세요.")
    .email("이메일 형식을 확인해 주세요."),
  password: z
    .string()
    .min(1, "비밀번호를 입력해 주세요.")
    .max(128, "비밀번호가 너무 길어요. 128자 이하로 입력해 주세요."),
  name: z.string(),
  avatar: z.string(),
  image: z.string().nullable(),
});

export type AuthFormValues = z.infer<typeof authSchema>;
