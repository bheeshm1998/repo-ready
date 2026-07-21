import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { analyzeRepository } from "@/lib/analyzer";
import { sampleRepositoryPath } from "@/lib/sample";
import { JobSchema, type Job, type RepositorySource } from "@/lib/schemas";

const JOB_ID_PATTERN = /^[0-9a-f-]{36}$/i;

function dataDirectory(): string {
  return path.join(process.cwd(), ".repo-ready", "jobs");
}

function jobPath(id: string): string {
  if (!JOB_ID_PATTERN.test(id)) {
    throw new Error("Invalid job identifier.");
  }
  return path.join(dataDirectory(), `${id}.json`);
}

export async function saveJob(job: Job): Promise<Job> {
  const validated = JobSchema.parse(job);
  const directory = dataDirectory();
  await mkdir(directory, { recursive: true });

  const destination = jobPath(validated.id);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(validated, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });
  await rename(temporary, destination);
  return validated;
}

export async function getJob(id: string): Promise<Job | null> {
  try {
    const serialized = await readFile(jobPath(id), "utf8");
    return JobSchema.parse(JSON.parse(serialized));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function createJob(source: RepositorySource): Promise<Job> {
  const now = new Date().toISOString();
  const id = randomUUID();
  const isSample = source.kind === "sample";
  const repositoryName =
    source.kind === "sample"
      ? "repoready-sample"
      : new URL(source.url).pathname.replace(/\.git$/, "").split("/").filter(Boolean).at(-1) ?? "repository";
  const analysis = isSample
    ? await analyzeRepository(sampleRepositoryPath())
    : {
        repositoryName,
        facts: [],
        evidence: [],
        analyzedFiles: [],
        supportNote: "This MVP accepts public GitHub URLs for validation, but executes only the bundled sample repository.",
      };

  return saveJob({
    id,
    source,
    status: isSample ? "analyzed" : "unsupported",
    createdAt: now,
    updatedAt: now,
    timeline: [],
    evidence: analysis.evidence,
    analysis,
    error: isSample
      ? undefined
      : "Execution unsupported: arbitrary public repositories are outside the controlled MVP runner.",
  });
}
