/**
 * Cells of land for the map and for routes, cut from the snapshot on this computer when they are first asked for, and
 * kept on disk. Nothing is downloaded. Without the archive, cells that were cut before still work.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { landPath } from "../../src/land-source.js";
import { MAX_LAT, MAX_LON, SNAPSHOT } from "../../src/passage-geography/land.js";
import { localRequest } from "../map/service.js";
import { digestOf, extract } from "./archive.js";
import { nameStore, type NameStore } from "./names.js";

type Cell = readonly [x: number, y: number];
const keyOf = ([x, y]: Cell) => `${x}_${y}`;
const isCell = ([x, y]: Cell) => x >= -MAX_LON && x < MAX_LON && y >= -MAX_LAT && y < MAX_LAT;
/** Cells beside those that are asked for come in the same pass, because moving the map goes there next. */
const AROUND = 2;
const MAX_CELLS = 120;
const MAX_CELL_BYTES = 16 * 1024 * 1024;
const PASS_MS = 80_000;
const BACKOFF_MS = 20_000;

/** Linked checkouts share the data of the main one. */
export function dataRoot(root: string): string {
  try {
    if (lstatSync(join(root, ".git")).isFile()) return dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 2000 }).trim());
  } catch { /* not a checkout */ }
  return root;
}

export function landStore({ archive, folder, snapshot = SNAPSHOT, maxBytes = 300 * 1024 * 1024 }: { archive: string; folder: string; snapshot?: string; maxBytes?: number }) {
  const place = join(folder, snapshot.slice(0, 16));
  const pathOf = (cell: Cell) => join(place, `${keyOf(cell)}.txt`);
  const waiting = new Map<string, { cell: Cell; waiters: Set<() => void> }>();
  /** Since the server started. They stay when room is made. */
  const used = new Set<string>();
  /** Too large to keep, so they are not cut again and again. */
  const refused = new Set<string>();
  /** The archive as it was when its digest was right. Another file in its place is checked again. */
  let verified: { file: string; right: Promise<boolean> } | null = null;
  let running = false;
  let restUntil = 0;
  let passes = 0;

  /** Checked every time, so a damaged file is cut again and never used. */
  async function read(cell: Cell): Promise<Buffer | null> {
    const path = pathOf(cell);
    const bytes = await readFile(path).catch(() => null);
    if (!bytes) return null;
    const end = bytes.indexOf(10);
    const [kind, source, x, y, , digest] = bytes.toString("latin1", 0, Math.max(0, end)).split(" ");
    if (kind !== "sailboat-land-1" || source !== snapshot || `${x}_${y}` !== keyOf(cell) || createHash("sha256").update(bytes.subarray(end + 1)).digest("hex") !== digest) {
      await rm(path, { force: true }).catch(() => {});
      return null;
    }
    used.add(keyOf(cell));
    await utimes(path, new Date(), new Date()).catch(() => {});
    return bytes;
  }
  async function write(cell: Cell, lines: readonly string[]): Promise<void> {
    const body = lines.join("\n");
    if (body.length > MAX_CELL_BYTES) { refused.add(keyOf(cell)); return; }
    const text = `sailboat-land-1 ${snapshot} ${cell[0]} ${cell[1]} ${lines.length} ${createHash("sha256").update(body).digest("hex")}\n${body}`;
    // Whole or not at all, also when the computer stops in the middle.
    const staged = `${pathOf(cell)}.${process.pid}.tmp`;
    await writeFile(staged, text);
    await rename(staged, pathOf(cell));
  }
  /** The oldest go first, and those of this session stay. */
  async function makeRoom(): Promise<void> {
    const files = await Promise.all((await readdir(place)).map(async (name) => ({ name, path: join(place, name), ...await stat(join(place, name)).then(({ size, mtimeMs }) => ({ size, mtimeMs })) })));
    let total = files.reduce((sum, { size }) => sum + size, 0);
    for (const { name, path, size } of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (total <= maxBytes) return;
      if (used.has(name.replace(/\.txt$/, ""))) continue;
      await rm(path, { force: true });
      total -= size;
    }
  }
  async function pass(): Promise<void> {
    const asked = [...waiting.values()].map(({ cell }) => cell).slice(0, MAX_CELLS);
    const batch = new Map(asked.map((cell) => [keyOf(cell), cell]));
    const there = new Set(await readdir(place).catch(() => []));
    for (const [x, y] of asked) for (let dx = -AROUND; dx <= AROUND; dx++) for (let dy = -AROUND; dy <= AROUND; dy++) {
      const near: Cell = [x + dx, y + dy];
      if (batch.size < MAX_CELLS && isCell(near) && !there.has(`${keyOf(near)}.txt`)) batch.set(keyOf(near), near);
    }
    const signal = AbortSignal.timeout(PASS_MS);
    // Nothing is kept of an archive that is not the one that was checked.
    const fileNow = () => stat(archive).then(({ size, mtimeMs, ino }) => `${size} ${mtimeMs} ${ino}`);
    const file = await fileNow();
    if (verified?.file !== file) verified = { file, right: digestOf(archive, signal).then((digest) => digest === snapshot) };
    const [known, found] = await Promise.all([verified.right, extract(archive, [...batch.values()], signal)]);
    if (!known || (await fileNow()) !== file) throw Error("Another land archive");
    passes++;
    await mkdir(place, { recursive: true });
    for (const [key, cell] of batch) await write(cell, found.get(key)!);
    for (const cell of asked) used.add(keyOf(cell));
    await makeRoom();
    for (const cell of asked) settle(keyOf(cell));
  }
  function settle(key: string): void {
    const entry = waiting.get(key);
    waiting.delete(key);
    entry?.waiters.forEach((done) => done());
  }
  /** One pass at a time. What is asked for in the meantime waits for the next one. */
  async function work(): Promise<void> {
    if (running) return;
    running = true;
    // Requests of one view come together.
    await new Promise((resolve) => setTimeout(resolve, 60));
    while (waiting.size) try { await pass(); } catch {
      verified = null;
      restUntil = Date.now() + BACKOFF_MS;
      for (const key of [...waiting.keys()]) settle(key);
    }
    running = false;
  }
  return {
    passes: () => passes,
    async cell(cell: Cell, signal: AbortSignal): Promise<Buffer | null> {
      if (!isCell(cell) || refused.has(keyOf(cell))) return null;
      const kept = await read(cell);
      if (kept || signal.aborted || Date.now() < restUntil) return kept;
      await new Promise<void>((resolve) => {
        const key = keyOf(cell);
        const entry = waiting.get(key) ?? { cell, waiters: new Set<() => void>() };
        waiting.set(key, entry);
        entry.waiters.add(resolve);
        signal.addEventListener("abort", () => {
          entry.waiters.delete(resolve);
          // Nobody wants it any more, so no pass is made for it.
          if (!entry.waiters.size && waiting.get(key) === entry) waiting.delete(key);
          resolve();
        }, { once: true });
        void work();
      });
      return signal.aborted ? null : read(cell);
    },
  };
}
export type LandStore = ReturnType<typeof landStore>;
export const localStore = (root: string): LandStore => {
  const data = join(dataRoot(root), "data");
  return landStore({ archive: join(data, "land-polygons-split-4326-20261214.zip"), folder: join(data, "land-cells") });
};

export const localNameStore = (root: string): NameStore => nameStore(join(dataRoot(root), "data", "charts"));

export function landService(store: () => LandStore, names: () => NameStore) {
  let pending = 0;
  let opened: LandStore | undefined;
  let named: NameStore | undefined;
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url ?? "";
    if (!path.startsWith(landPath.slice(0, -1))) return next();
    const reject = (code: number) => { res.statusCode = code; res.end(); };
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    const asked = new RegExp(`^${landPath}(${SNAPSHOT}|names)/(-?\\d{1,3})_(-?\\d{1,2})$`).exec(path);
    const cell: Cell = [Number(asked?.[2]), Number(asked?.[3])];
    if (!asked || !isCell(cell)) return reject(404);
    if (!localRequest(req)) return reject(403);
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return reject(405); }
    if (pending >= 64) return reject(503);
    pending++;
    const gone = new AbortController();
    res.once("close", () => { pending--; gone.abort(); });
    const isNames = asked[1] === "names";
    const bytes = await (isNames ? (named ??= names())(...cell).then((text) => Buffer.from(text)) : (opened ??= store()).cell(cell, gone.signal)).catch(() => null);
    if (res.destroyed) return;
    if (!bytes) return reject(503);
    res.writeHead(200, { "Content-Type": isNames ? "application/json" : "text/plain; charset=utf-8", "Content-Length": bytes.length });
    res.end(bytes);
  };
}
