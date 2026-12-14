import { createWriteStream, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { exportCsv, exportJsonl, parseJsonl, replayLog } from "./export.js";
import { patternRegex } from "./sampler.js";
import { RecorderStore } from "./store.js";
import { parseTime } from "./server.js";

const usage = [
  "npm run recorder -- status [--db file]",
  "npm run recorder -- export --format jsonl|csv [--from t] [--to t] [--paths a,b.*] [--out file] [--db file]",
  "npm run recorder -- replay-log [--from t] [--to t] [--paths a,b.*] [--repeat 1] --out file.log [--db file]",
  "npm run recorder -- import file.jsonl --db target.sqlite",
  "Times are milliseconds or ISO 8601. The default range is the last 24 hours.",
].join("\n");

function args(argv: string[]) {
  const named: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) named[argv[i].slice(2)] = argv[++i] ?? "";
    else positional.push(argv[i]);
  }
  return { named, positional };
}

async function write(lines: Iterable<string>, out: string | undefined): Promise<number> {
  let count = 0;
  if (!out) {
    for (const line of lines) {
      process.stdout.write(line + "\n");
      count++;
    }
    return count;
  }
  const stream = createWriteStream(resolve(out), { flags: "wx" });
  for (const line of lines) {
    if (!stream.write(line + "\n")) await new Promise((done) => stream.once("drain", done));
    count++;
  }
  await new Promise((done) => stream.end(done));
  return count;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { named, positional } = args(rest);
  const db = resolve(named.db ?? "data/history/recorder.sqlite");
  const now = Date.now();
  const to = parseTime(named.to ?? null, now);
  const from = parseTime(named.from ?? null, (to ?? now) - 24 * 3_600_000);
  if (to == null || from == null || !(from < to)) throw new Error("Invalid --from or --to");
  const patterns = (named.paths ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const query = { from, to, include: patternRegex(patterns), patterns };

  if (command === "import") {
    if (!positional[0] || !named.db) throw new Error(usage);
    const { store } = RecorderStore.open(db);
    try {
      console.log(JSON.stringify(store.importRecords(parseJsonl(readFileSync(positional[0], "utf8")))));
    } finally {
      store.close();
    }
    return;
  }
  const store = RecorderStore.openReadOnly(db);
  try {
    if (command === "status") {
      console.table(store.sessions().map((s) => ({ session: s.id, start: new Date(s.startedMs).toISOString(), end: s.endedMs == null ? "open" : new Date(s.endedMs).toISOString(), clean: s.clean, simulated: s.simulated })));
      console.log(store.knownPaths().length + " paths, oldest sample " + (store.oldestSampleMs() == null ? "none" : new Date(store.oldestSampleMs()!).toISOString()) + ", newest " + (store.lastSampleMs() == null ? "none" : new Date(store.lastSampleMs()!).toISOString()));
    } else if (command === "export") {
      const format = named.format ?? "jsonl";
      if (format !== "jsonl" && format !== "csv") throw new Error(usage);
      const count = await write(format === "csv" ? exportCsv(store, query) : exportJsonl(store, query), named.out);
      if (named.out) console.log(count + " lines written to " + resolve(named.out));
    } else if (command === "replay-log") {
      if (!named.out) throw new Error(usage);
      const count = await write(replayLog(store, { ...query, repeatMs: Number(named.repeat ?? 1) * 1000 }), named.out);
      console.log(count + " lines written to " + resolve(named.out) + ". Play it with PLAYBACK_LOG=" + resolve(named.out) + " npm run local");
    } else {
      throw new Error(usage);
    }
  } finally {
    store.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
