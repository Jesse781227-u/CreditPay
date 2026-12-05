/**
 * Link previews (WhatsApp, Facebook, X, iMessage) only load an image from a full https:// URL.
 * index.html keeps relative paths so it works on any host; this makes them absolute as the page is served.
 */
export function absoluteShareMeta(html: string, publicUrl: string): string {
  const base = publicUrl.replace(/\/+$/, "");
  return html.replace(
    /(<meta\s+(?:property|name)="(?:og:url|og:image|og:image:secure_url|twitter:image)"\s+content=")(\/[^"]*)"/g,
    (_, start: string, path: string) => `${start}${base}${path}"`,
  );
}

const REF = /^[0-9A-Z]{7}$/;

/**
 * The page as served for one request. Opened from an invite link (?ref=CODE), the install manifest
 * already carries the code, so an iPhone Home Screen app (which gets its own storage, apart from
 * Safari) still knows who invited the person. The app sets the same thing once it runs; doing it here
 * covers Safari reading the manifest before that.
 */
export function servePage(html: string, publicUrl: string, requestUrl: URL): string {
  let page = absoluteShareMeta(html, publicUrl);
  const ref = (requestUrl.searchParams.get("ref") ?? "").trim().toUpperCase();
  if (REF.test(ref)) {
    page = page.replace(/<link rel="manifest" href="\/manifest\.webmanifest"/, `<link rel="manifest" href="/api/v1/manifest.webmanifest?ref=${ref}"`);
  }
  return page;
}
