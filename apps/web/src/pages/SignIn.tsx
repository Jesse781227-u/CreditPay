import { useState, type FormEvent } from "react";
import { emailSchema } from "@creditpay/shared";
import { ApiError, waitlist } from "../api";
import { onLink } from "../router";
import { Field, Shell, Spinner } from "../ui";

export default function SignIn() {
  const expired = new URLSearchParams(location.search).has("expired");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");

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
