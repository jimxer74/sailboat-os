// Decides which checks CI runs. Anything not clearly documentation or next-version code gets everything.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Documents that v0.1 tests read, so changing them is not documentation-only. */
const TESTED_DOCS = ["README.md", "docs/service.md"];

const isDocs = (file) => !TESTED_DOCS.includes(file) && (file.startsWith("docs/") || /^[^/]+\.md$/.test(file));
const isNext = (file) => file.startsWith("apps/next/");

/** @param {string[] | null} files Changed paths, or null when they could not be determined. */
export function scopeOf(files) {
  if (!files || files.length === 0) return { full: true, next: true };
  const code = files.filter((file) => !isDocs(file));
  return { full: code.some((file) => !isNext(file)), next: code.length > 0 };
}

function changedFiles() {
  const { GITHUB_EVENT_NAME: event, BEFORE_SHA: before } = process.env;
  // On a pull request, CI checks out the merge commit, whose first parent is the target branch.
  const base = event === "pull_request" ? "HEAD^1" : event === "push" ? before : null;
  if (!base || /^0+$/.test(base)) return null;
  try {
    // Without rename detection a moved file counts at both its old and its new path.
    return execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"], { encoding: "utf8" }).split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = changedFiles();
  const scope = scopeOf(files);
  const lines = `full=${scope.full}\nnext=${scope.next}\n`;
  console.log(`${files ? `${files.length} changed files` : "Changed files unknown or a manual run"}\n${lines}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
}
