import type { NextRequest } from "next/server";
import { POST as gradePost } from "../agent/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<Response> {
  return gradePost(request);
}
