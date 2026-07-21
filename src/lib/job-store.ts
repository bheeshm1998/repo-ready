import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { analyzeRepository } from "@/lib/analyzer";
import { sampleRepositoryPath } from "@/lib/sample";
import { JobSchema, parseGitHubRepositoryUrl, type Job, type RepositorySource } from "@/lib/schemas";

const JOB_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RETAINED_JOBS = 100;

/** Overridable so tests never write into the working repository's demo history. */
function dataDirectory(): string {
  return process.env.REPOREADY_DATA_DIR
    ? path.resolve(process.env.REPOREADY_DATA_DIR)
    : path.join(process.cwd(), ".repo-ready", "jobs");
}

function jobPath(id: string): string {
  if (!JOB_ID_PATTERN.test(id)) throw new Error("Invalid job identifier.");
  return path.join(dataDirectory(), `${id}.json`);
}

export async function saveJob(job: Job): Promise<Job> {
  const validated = JobSchema.parse(job);
  const directory = dataDirectory();
  await mkdir(directory, { recursive: true });

  const destination = jobPath(validated.id);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(validated, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return validated;
}

export async function getJob(id: string): Promise<Job | null> {
  try {
    const serialized = await readFile(jobPath(id), "utf8");
    return JobSchema.parse(JSON.parse(serialized));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Keeps local demo history bounded so a long judging session cannot grow without limit. */
async function pruneOldJobs(): Promise<void> {
  const directory = dataDirectory();
  try {
    const entries = (await readdir(directory)).filter((name) => name.endsWith(".json"));
    if (entries.length <= MAX_RETAINED_JOBS) return;
    const detailed = await Promise.all(
      entries.map(async (name) => {
        try {
          return { name, modified: (await stat(path.join(directory, name))).mtimeMs };
        } catch {
          return { name, modified: 0 };
        }
      }),
    );
    detailed.sort((left, right) => right.modified - left.modified);
    await Promise.all(detailed.slice(MAX_RETAINED_JOBS).map((entry) => rm(path.join(directory, entry.name), { force: true })));
  } catch {
    // Pruning is best-effort housekeeping and must never block a run.
  }
}

export async function createJob(source: RepositorySource): Promise<Job> {
  const now = new Date().toISOString();
  const id = randomUUID();
  await pruneOldJobs();

  if (source.kind === "sample") {
    const analysis = await analyzeRepository(sampleRepositoryPath(), {
      executionSupport: "executed",
      fallbackName: "repoready-sample",
    });
    return saveJob({
      id,
      source,
      status: "analyzed",
      createdAt: now,
      updatedAt: now,
      timeline: [],
      evidence: analysis.evidence,
      analysis,
    });
  }

  const parsed = parseGitHubRepositoryUrl(source.url);
  if (!parsed) throw new Error("The repository URL is not a supported public GitHub URL.");

  // The clone and analysis happen inside the review run so the user sees a live, ordered timeline.
  return saveJob({
    id,
    source,
    status: "created",
    createdAt: now,
    updatedAt: now,
    timeline: [],
    evidence: [],
  });
}
