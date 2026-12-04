import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = resolve(root, "package.json");
const lockPath = resolve(root, "package-lock.json");

const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const [maj = 0, min = 0, pat = 0] = String(pkg.version || "0.0.0")
  .split(".")
  .map((n) => Number.parseInt(n, 10) || 0);

// Intuitive decimal rollover: 0.0.1 -> ... -> 0.0.9 -> 0.1.0 -> ... -> 0.9.9 -> 1.0.0
const nextTotal = maj * 100 + min * 10 + pat + 1;
const nextMaj = Math.floor(nextTotal / 100);
const nextMin = Math.floor((nextTotal % 100) / 10);
const nextPat = nextTotal % 10;
const nextVersion = `${nextMaj}.${nextMin}.${nextPat}`;

pkg.version = nextVersion;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

try {
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  lock.version = nextVersion;
  if (lock.packages?.[""]) {
    lock.packages[""].version = nextVersion;
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
} catch {
  // Ignore if lockfile is absent
}

console.log(`v${nextVersion}`);
