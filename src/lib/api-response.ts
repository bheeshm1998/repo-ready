import { ZodError } from "zod";

export function errorResponse(error: unknown): Response {
  if (error instanceof ZodError) {
    return Response.json(
      {
        error: "Invalid request.",
        issues: error.issues.map((issue) => issue.message),
      },
      { status: 400 },
    );
  }

  console.error("RepoReady API error", error);
  return Response.json({ error: "RepoReady could not complete that request." }, { status: 500 });
}
