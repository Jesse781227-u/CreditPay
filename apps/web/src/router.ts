import { useEffect, useState } from "react";

/** Four pages do not need a router library: the path is the state. */
export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (options.replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  // Re-render on every navigation, even to the same path with a new query (/app -> /app?welcome=1).
  const [, setVisit] = useState(0);
  useEffect(() => {
    const update = () => {
      setPath(location.pathname);
      setVisit((count) => count + 1);
    };
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return path;
}

/** Same-site links that stay in the app instead of reloading the page. */
export function onLink(event: React.MouseEvent<HTMLAnchorElement>): void {
  const href = event.currentTarget.getAttribute("href") ?? "";
  if (!href.startsWith("/") || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  navigate(href);
}
