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
