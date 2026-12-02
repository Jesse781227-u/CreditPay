/**
 * Serves as a post-build smoke check: confirms the static host returns the shell and
 * every referenced asset. Run against a running server (pnpm start).
 */
const base = process.env.TRACKER_URL ?? "http://127.0.0.1:4317";

const index = await fetch(`${base}/`);
if (!index.ok) throw new Error(`index returned ${index.status}`);
const html = await index.text();

const assets = [...html.matchAll(/(?:href|src)="([^"]+\.(?:css|js))"/g)].map((match) => match[1]);
if (assets.length === 0) throw new Error("no bundled assets referenced by index.html");

console.log(`index ${index.status} ${index.headers.get("content-type")} ${html.length} bytes`);

for (const asset of assets) {
  const response = await fetch(new URL(asset, base));
  const body = await response.arrayBuffer();
  if (!response.ok || body.byteLength === 0) {
    throw new Error(`asset ${asset} returned ${response.status}`);
  }
  console.log(`asset ${asset} ${response.status} ${body.byteLength} bytes`);
}

if (!html.includes('id="root"')) throw new Error("root element missing");
console.log("smoke ok");
