import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync("dist/" + path, "utf8");
const routes = JSON.parse(read("index.html").match(/<script id="route-meta"[^>]*>(.*?)<\/script>/s)[1]);
const production = process.argv.includes("--production");
const titles = new Set();
const descriptions = new Set();
const excluded = new Set(["/404", "/login", "/account", "/refund", "/editor"]);
let indexed = 0;
for (const [path, meta] of Object.entries(routes)) {
  const html = read(path === "/" ? "index.html" : path.slice(1) + "/index.html");
  const index = production && !excluded.has(path);
  assert.equal(meta.index, index, path);
  assert.ok(html.includes('name="robots" content="' + (index ? "index, follow" : "noindex, nofollow") + '"'), path);
  const canonical = production && (index || path === "/refund") ? "https://skingenerator.site" + path : null;
  assert.equal(html.match(/rel="canonical" href="([^"]+)"/)?.[1] ?? null, canonical, path);
  assert.equal(meta.canonical, canonical, path);
  assert.equal(html.match(/<h1\b/g)?.length, 1, path);
  assert.ok(html.includes("<title>" + meta.title + "</title>"), path);
  const schema = html.match(/<script id="page-schema"[^>]*>(.*?)<\/script>/s);
  assert.equal(Boolean(schema), index, path);
  if (index) {
    indexed++;
    assert.deepEqual(JSON.parse(schema[1]), JSON.parse(read(meta.schema.slice(1))), path);
    assert.ok(meta.title && !titles.has(meta.title), path);
    assert.ok(meta.description && !descriptions.has(meta.description), path);
    titles.add(meta.title);
    descriptions.add(meta.description);
  }
}
console.log(Object.keys(routes).length, "pages checked,", indexed, "indexable");
