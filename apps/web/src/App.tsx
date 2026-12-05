import { lazy, Suspense, useEffect } from "react";
import { memberToken } from "./api";
import { navigate, usePath } from "./router";
import Landing from "./pages/Landing";
import { LogoLoader } from "./brand/Logo";
import { InstallGate } from "./InstallGate";
import Me from "./pages/Me";
import SignIn from "./pages/SignIn";

// The app's sign-up screens load only when someone opens /app.
const Onboarding = lazy(() => import("./app/Onboarding"));

// Staff pages are rarely opened, so they are not part of the landing page download.
const Admin = lazy(() => import("./pages/Admin"));
const Leaderboard = lazy(() => import("./pages/Leaderboard"));

export default function App() {
  const path = usePath();
  // Every app page runs only as the installed app; in a browser tab it asks to install instead.
  if (path === "/app" || path.startsWith("/app/")) return <InstallGate>{appPage(path)}</InstallGate>;
  // Older links.
  if (path === "/join" || path === "/me" || path === "/signin") return <Redirect to={path === "/signin" ? "/app/signin" : `/app${location.search}`} />;
  if (path.startsWith("/admin")) {
    return (
      <Suspense fallback={<LogoLoader />}>
        <Admin />
      </Suspense>
    );
  }
  return <Landing />;
}

function appPage(path: string) {
  if (path === "/app") {
    // Signed in, or opening an emailed link: the member's page. Otherwise the sign-up flow.
    if (memberToken.get() || new URLSearchParams(location.search).has("link")) return <Me />;
    return (
      <Suspense fallback={<LogoLoader />}>
        <Onboarding />
      </Suspense>
    );
  }
  if (path === "/app/leaderboard") {
    return (
      <Suspense fallback={<LogoLoader />}>
        <Leaderboard />
      </Suspense>
    );
  }
  if (path === "/app/signin") return <SignIn />;
  return <Redirect to="/app" />;
}

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}
