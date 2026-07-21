/**
 * Environment variables that every Node.js process understands. They are configuration, not an
 * external requirement a newcomer has to obtain, so they must never be reported as prerequisites.
 */
const CONVENTIONAL_VARIABLES = new Set([
  "NODE_ENV",
  "NODE_OPTIONS",
  "PORT",
  "HOST",
  "HOSTNAME",
  "CI",
  "DEBUG",
  "TZ",
  "LOG_LEVEL",
  "npm_lifecycle_event",
]);

/** Names that indicate a value a developer must be given rather than one they can invent. */
const CREDENTIAL_HINT = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|_URL|_URI|_DSN|CLIENT_ID|ACCOUNT|LICENSE)/i;

export function credentialVariables(names: string[]): string[] {
  return names.filter((name) => !CONVENTIONAL_VARIABLES.has(name) && CREDENTIAL_HINT.test(name));
}

export function isConventionalVariable(name: string): boolean {
  return CONVENTIONAL_VARIABLES.has(name);
}

export function listNames(names: string[]): string {
  if (names.length === 0) return "none";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
