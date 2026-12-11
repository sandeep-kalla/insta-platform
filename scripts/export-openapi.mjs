import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const BFF_URL = process.env.BFF_URL ?? "http://localhost:3000";
const OUT_FILE = resolve(process.cwd(), "contracts/openapi.json");

const res = await fetch(`${BFF_URL}/openapi.json`, {
  signal: AbortSignal.timeout(5_000),
});

if (!res.ok) {
  console.error(
    `Failed to fetch ${BFF_URL}/openapi.json (${res.status}). Is mobile-bff running?`
  );
  process.exit(1);
}

const spec = await res.json();
const paths = Object.keys(spec.paths ?? {}).sort();

if (paths.length === 0) {
  console.error("OpenAPI spec contains zero paths.");
  process.exit(1);
}

await mkdir(resolve(process.cwd(), "contracts"), { recursive: true });
await writeFile(OUT_FILE, JSON.stringify(spec, null, 2) + "\n", "utf8");

console.log(`Exported ${paths.length} API paths to ${OUT_FILE}`);
for (const p of paths) {
  const methods = Object.keys(spec.paths[p]).map((m) => m.toUpperCase()).join(", ");
  console.log(`  [${methods}] ${p}`);
}