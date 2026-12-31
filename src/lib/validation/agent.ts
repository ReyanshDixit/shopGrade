import { assistantRequestSchema } from "@/lib/validation/assistant";

export const agentRequestSchema = assistantRequestSchema;
export type AgentRequestInput = import("zod").infer<typeof agentRequestSchema>;
