import { z } from 'zod';

export const CreateCrewSchema = z.object({
  name: z.string().trim().min(1).max(60),
});
export type CreateCrewInput = z.infer<typeof CreateCrewSchema>;

export const JoinCrewSchema = z.object({
  joinCode: z.string().trim().length(6),
  name: z.string().trim().min(1).max(40),
  deviceId: z.uuid(),
});
export type JoinCrewInput = z.infer<typeof JoinCrewSchema>;

export const UpdateCrewSchema = z.object({
  locked: z.boolean(),
});
export type UpdateCrewInput = z.infer<typeof UpdateCrewSchema>;

export const UpdateMemberSchema = z.object({
  name: z.string().trim().min(1).max(40),
});
export type UpdateMemberInput = z.infer<typeof UpdateMemberSchema>;
