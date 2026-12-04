import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const STATIC_PRECACHE = [
  "/",
  "/manifest.json",
  "/favicon.png",
  "/sona-logo.png",
  "/notion-sona.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

/**
 * Emits `sw.js` at build time with a content-hashed precache list so every deploy
 * gets a fresh cache and stale caches are removed on activate.
 */
export function sonaPwa(version: string): Plugin {
  const template = readFileSync(new URL("./sw.template.js", import.meta.url), "utf8");

  return {
    name: "sona-pwa",
    apply: "build",
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle)
        .filter((file) => /\.(js|css)$/.test(file))
        .map((file) => `/${file}`)
        .sort();

      const urls = [...STATIC_PRECACHE, ...built];
      const hash = createHash("sha256").update(urls.join("|")).update(version).digest("hex").slice(0, 10);

      const source = template
        .replace("__VERSION__", `${version}-${hash}`)
        .replace("__PRECACHE_URLS__", JSON.stringify(urls, null, 2));

      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
