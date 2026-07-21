import { errorResponse } from "@/lib/api-response";
import { createJob } from "@/lib/job-store";
import { CreateJobRequestSchema } from "@/lib/schemas";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const input = CreateJobRequestSchema.parse(await request.json());
    const job = await createJob(input.source);
    return Response.json({ job }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
