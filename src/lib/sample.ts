import path from "node:path";

export function sampleRepositoryPath(): string {
  return path.join(process.cwd(), "fixtures", "sample-repository");
}
