import { geographyReport } from "../apps/web/test/voyage-geography.ts";

async function main() {
  const report = await geographyReport();
  if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.table(report.summary);
    console.table(report.rows.map(r => ({ id: r.id, direction: r.reverse ? "B–A" : "A–B", status: r.status,
      expected: r.expected, actual: r.actual, shortestNm: r.shortestNm?.toFixed(2), ratio: r.ratio?.toFixed(2),
      previewTurns: r.turns, ms: Math.round(r.ms), issues: r.issues.join(", ") })));
  }
  if (report.rows.some(r => r.status === "failed")) process.exitCode = 1;
}
void main();
