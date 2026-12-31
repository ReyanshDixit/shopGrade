import { z } from "zod";

export const assistantHistoryMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2000),
});

export const assistantRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Type a message to ask the assistant")
    .max(1000, "Message is too long (maximum 1000 characters)"),
  conversationId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._~-]{8,512}$/, "Invalid conversation id")
    .optional(),
  history: z.array(assistantHistoryMessageSchema).max(12).optional().default([]),
});

export type AssistantRequestInput = z.infer<typeof assistantRequestSchema>;
