const CONTEXT_LINES = 3;
const MAX_DIFF_LINES = 4_000;

type Operation = { type: "equal" | "remove" | "insert"; line: string };

function splitLines(value: string): string[] {
  const normalized = value.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  // A trailing newline produces a final empty element that is not a real line.
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Classic Longest Common Subsequence table. README-sized inputs only; larger inputs are refused. */
function diffOperations(before: string[], after: string[]): Operation[] {
  const rows = before.length;
  const columns = after.length;
  const table: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(columns + 1).fill(0));

  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      table[row][column] =
        before[row] === after[column] ? table[row + 1][column + 1] + 1 : Math.max(table[row + 1][column], table[row][column + 1]);
    }
  }

  const operations: Operation[] = [];
  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    if (before[row] === after[column]) {
      operations.push({ type: "equal", line: before[row] });
      row += 1;
      column += 1;
    } else if (table[row + 1][column] >= table[row][column + 1]) {
      operations.push({ type: "remove", line: before[row] });
      row += 1;
    } else {
      operations.push({ type: "insert", line: after[column] });
      column += 1;
    }
  }
  while (row < rows) {
    operations.push({ type: "remove", line: before[row] });
    row += 1;
  }
  while (column < columns) {
    operations.push({ type: "insert", line: after[column] });
    column += 1;
  }
  return operations;
}

/**
 * Produces a git-applicable unified diff. Returns null when the inputs are identical or too large
 * to diff cheaply, so callers can omit the patch section rather than emit something unusable.
 */
export function createUnifiedDiff(filePath: string, before: string, after: string): string | null {
  if (before === after) return null;
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  if (beforeLines.length > MAX_DIFF_LINES || afterLines.length > MAX_DIFF_LINES) return null;

  const operations = diffOperations(beforeLines, afterLines);
  if (!operations.some((operation) => operation.type !== "equal")) return null;

  type Hunk = { beforeStart: number; afterStart: number; beforeCount: number; afterCount: number; lines: string[] };
  type Entry = { line: string; beforeLine: number; afterLine: number };

  const hunks: Hunk[] = [];
  let current: Hunk | null = null;
  let beforeLine = 0;
  let afterLine = 0;
  /** Unchanged lines seen since the last change, awaiting use as trailing or leading context. */
  let buffer: Entry[] = [];

  const pushContext = (hunk: Hunk, entries: Entry[]) => {
    for (const entry of entries) {
      hunk.lines.push(` ${entry.line}`);
      hunk.beforeCount += 1;
      hunk.afterCount += 1;
    }
  };

  const closeHunk = () => {
    if (!current) return;
    pushContext(current, buffer.slice(0, CONTEXT_LINES));
    hunks.push(current);
    current = null;
  };

  for (const operation of operations) {
    if (operation.type === "equal") {
      buffer.push({ line: operation.line, beforeLine, afterLine });
      beforeLine += 1;
      afterLine += 1;
      // Close only after enough unchanged lines exist for this hunk's trailing context and the
      // next hunk's leading context; otherwise the two hunks would overlap and fail to apply.
      if (current && buffer.length > CONTEXT_LINES * 2) closeHunk();
      if (!current && buffer.length > CONTEXT_LINES) buffer.shift();
      continue;
    }

    if (current) {
      pushContext(current, buffer);
    } else {
      const leading = buffer.slice(-CONTEXT_LINES);
      const first = leading[0];
      current = {
        beforeStart: (first ? first.beforeLine : beforeLine) + 1,
        afterStart: (first ? first.afterLine : afterLine) + 1,
        beforeCount: 0,
        afterCount: 0,
        lines: [],
      };
      pushContext(current, leading);
    }
    buffer = [];

    if (operation.type === "remove") {
      current.lines.push(`-${operation.line}`);
      current.beforeCount += 1;
      beforeLine += 1;
    } else {
      current.lines.push(`+${operation.line}`);
      current.afterCount += 1;
      afterLine += 1;
    }
  }
  closeHunk();
  if (hunks.length === 0) return null;

  const header = [`diff --git a/${filePath} b/${filePath}`, `--- a/${filePath}`, `+++ b/${filePath}`];
  const body = hunks.flatMap((hunk) => [
    `@@ -${hunk.beforeCount === 0 ? hunk.beforeStart - 1 : hunk.beforeStart},${hunk.beforeCount} +${hunk.afterCount === 0 ? hunk.afterStart - 1 : hunk.afterStart},${hunk.afterCount} @@`,
    ...hunk.lines,
  ]);
  return `${[...header, ...body].join("\n")}\n`;
}
