import { useEffect, useState, type FormEvent } from "react";
import { emailSchema } from "@creditpay/shared";
import { ApiError, waitlist } from "../api";
import { Icon } from "../icons";
import { cancelled, passkeysAvailable, signInWithPasskey } from "../passkey";
import { navigate, onLink } from "../router";
import { Field, Shell, Spinner } from "../ui";

export default function SignIn() {
  const expired = new URLSearchParams(location.search).has("expired");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  // Without an email service, the only way back in is a link from CreditPay support.
  const [emailEnabled, setEmailEnabled] = useState(true);
  useEffect(() => {
    void waitlist.config().then((config) => setEmailEnabled(config.emailEnabled)).catch(() => undefined);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError("Enter a valid email address");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await waitlist.signIn(parsed.data);
      setSentTo(parsed.data);
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <main className="form-page">
        {sentTo ? (
          <>
            <h1>Check your inbox</h1>
            <p className="form-lede">
              If <strong>{sentTo}</strong> is on the waitlist, a sign-in link is on its way. Open it on the phone you joined with. It
              can take a minute, and sometimes lands in spam.
            </p>
            <button className="link" type="button" onClick={() => setSentTo("")}>
              Use a different email
            </button>
          </>
        ) : (
          <>
            <h1>Open your waitlist page</h1>
            <PasskeySignIn />
            {emailEnabled && (
              <>
            <p className="form-lede">
              {expired
                ? "That link has expired. Enter your email and we'll send a fresh one."
                : "Enter the email you joined with and we'll send you a sign-in link."}
            </p>
            <form className="form" onSubmit={submit} noValidate>
              <Field
                id="email"
                label="Email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError("");
                }}
                error={error}
              />
              <button className="btn btn-block" type="submit" disabled={busy}>
                {busy ? <Spinner /> : "Send my sign-in link"}
              </button>
            </form>
              </>
            )}
            <PasteLink expired={expired && !emailEnabled} />
            <p className="form-foot">
              Not on the list yet?{" "}
              <a href="/app" onClick={onLink}>
                Join the waitlist
              </a>
            </p>
          </>
        )}
      </main>
    </Shell>
  );
}

/** Reinstalled the app? A fingerprint or face check brings the account back to this phone. */
function PasskeySignIn() {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    void passkeysAvailable().then(setAvailable);
  }, []);
  if (!available) return null;
  return (
    <div className="signin-passkey">
      <p className="form-lede">Turned on fingerprint sign-in before? Use it to get straight back to your page.</p>
      <button
        className="btn btn-block"
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await signInWithPasskey();
            navigate("/app", { replace: true });
          } catch (caught) {
            if (!cancelled(caught)) setError((caught as ApiError).message || "That didn't work. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? (
          <Spinner />
        ) : (
          <>
            <Icon name="fingerprint" size={20} /> Sign in with fingerprint
          </>
        )}
      </button>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

/** Opens a sign-in link from CreditPay support, pasted here because iPhone links open in Safari, not the app. */
function PasteLink({ expired }: { expired: boolean }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  return (
    <form
      className="form signin-paste"
      onSubmit={(event) => {
        event.preventDefault();
        const token = /[?&]link=([^&\s]+)/.exec(value.trim())?.[1];
        if (!token) {
          setError("Paste the whole link CreditPay support sent you.");
          return;
        }
        navigate(`/app?link=${token}`);
      }}
    >
      <p className="form-lede">
        {expired
          ? "That link has expired. Ask CreditPay support for a new one."
          : "Changed or lost your phone? Ask CreditPay support for a sign-in link, then paste it here."}
      </p>
      <Field
        id="signin-link"
        label="Sign-in link"
        autoCapitalize="none"
        autoComplete="off"
        placeholder="https://…/app?link=…"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setError("");
        }}
        error={error}
      />
      <button className="btn btn-block btn-outline" type="submit">
        Open my page
      </button>
    </form>
  );
}
