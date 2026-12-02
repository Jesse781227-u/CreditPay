import { useEffect, useState } from "react";
import {
  PASSWORD_RULES,
  addressSchema,
  bvnSchema,
  emailSchema,
  fullNameSchema,
  ninSchema,
  otpSchema,
  phoneSchema,
  pinSchema,
} from "@creditpay/shared";
import { ApiError, api, signupToken, type Details, type OnboardingState } from "./api";
import { CodeInput, Field, Rule, Screen } from "./ui";

/** Replace when the final terms are published; stored with each customer's consent. */
const CONSENT_VERSION = "draft-2026-12";

type View = "splash" | "intro" | "details" | "identity" | "otp" | "login" | "pin" | "done";

const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Please try again.");

/** Runs one request at a time and sends an expired sign-up back to the start. */
function useRequest(onExpired: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>, onError: (error: unknown) => void) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExpired();
      else onError(error);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export default function App() {
  const [view, setView] = useState<View>("splash");
  const [state, setState] = useState<OnboardingState | null>(null);
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const advance = (next: OnboardingState) => {
    setState(next);
    setView(next.step === "credentials" ? "login" : next.step);
  };
  const expired = () => {
    signupToken.clear();
    setNotice("This sign-up has expired. Please start again.");
    setView("details");
  };

  useEffect(() => {
    let cancelled = false;
    const shown = new Promise((resolve) => setTimeout(resolve, 1800));
    // A refresh mid-way picks up where the customer left off.
    const resume = signupToken.get() ? api.resume().catch(() => null) : Promise.resolve(null);
    void Promise.all([resume, shown]).then(([saved]) => {
      if (cancelled) return;
      if (saved) advance(saved);
      else setView("intro");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  switch (view) {
    case "splash":
      return <Splash />;
    case "intro":
      return <Intro onNext={() => setView("details")} />;
    case "details":
      return <DetailsScreen notice={notice} onDone={advance} />;
    case "identity":
      return <Identity onDone={advance} onExpired={expired} />;
    case "otp":
      return <Otp wait={state?.resendInSeconds ?? 0} onDone={advance} onExpired={expired} />;
    case "login":
      return (
        <Login
          userId={state?.userId ?? ""}
          onDone={(value) => {
            setPassword(value);
            setView("pin");
          }}
        />
      );
    case "pin":
      return (
        <Pin
          password={password}
          onExpired={expired}
          onDone={() => {
            signupToken.clear();
            setPassword("");
            setView("done");
          }}
        />
      );
    case "done":
      return <Done userId={state?.userId ?? ""} />;
  }
}

function Splash() {
  return (
    <main className="splash" aria-label="CreditPay">
      <img className="splash-mark" src="/mark.png" alt="" width={70} height={70} />
      <img className="splash-word" src="/wordmark.png" alt="CreditPay" width={246} />
    </main>
  );
}

function Intro({ onNext }: { onNext: () => void }) {
  return (
    <main className="screen intro">
      <h1>Your everyday purchases, covered beyond payday.</h1>
      {/* The designer's image goes here; the frame still has a grey placeholder. */}
      <div className="intro-art" aria-hidden="true" />
      <div className="foot">
        <button className="primary" type="button" onClick={onNext}>
          Get Started
        </button>
      </div>
    </main>
  );
}

function DetailsScreen({ notice, onDone }: { notice: string | null; onDone: (state: OnboardingState) => void }) {
  const [form, setForm] = useState<Details>({ fullName: "", phone: "", email: "", address: "" });
  const [touched, setTouched] = useState<Partial<Record<keyof Details, boolean>>>({});
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(notice);
  const { busy, run } = useRequest(() => setError("Something went wrong. Please try again."));

  const valid = {
    fullName: fullNameSchema.safeParse(form.fullName).success,
    phone: phoneSchema.safeParse(form.phone).success,
    email: emailSchema.safeParse(form.email).success,
    address: addressSchema.safeParse(form.address).success,
  };
  const bind = (key: keyof Details, message: string) => ({
    value: form[key],
    error: touched[key] && form[key] && !valid[key] ? message : null,
    onChange: (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value }),
    onBlur: () => setTouched({ ...touched, [key]: true }),
  });

  return (
    <Screen
      title="Let’s get your personal details"
      progress={0}
      action="Next"
      ready={Object.values(valid).every(Boolean) && accepted}
      busy={busy}
      error={error}
      onSubmit={() => {
        setError(null);
        void run(async () => onDone(await api.start(form, CONSENT_VERSION)), (cause) => setError(messageOf(cause)));
      }}
    >
      <Field label="Full Name" autoComplete="name" maxLength={120} {...bind("fullName", "Enter your first name and surname.")} />
      <Field
        label="Phone No."
        prefix="+234"
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        maxLength={20}
        {...bind("phone", "Invalid number. Please, check it and try again.")}
      />
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        placeholder="johndoe@gmail.com"
        maxLength={254}
        {...bind("email", "Invalid email. Please, check it and try again.")}
      />
      <Field
        label="Home Address"
        autoComplete="street-address"
        placeholder="No. 27 Street, Lekki, Island, Lagos State."
        hint="Street No. and Name, Area/Neighborhood, City, State."
        maxLength={240}
        {...bind(
          "address",
          "Your address is incomplete. Kindly follow this format: Street No. and Name, Area/Neighborhood, City, State.",
        )}
      />
      <label className="consent">
        <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
        I agree to CreditPay’s terms and to my details being used to verify me.
      </label>
    </Screen>
  );
}

interface StepProps {
  onDone: (state: OnboardingState) => void;
  onExpired: () => void;
}

const REJECTED = { bvn: "Invalid BVN. Kindly check it and try again.", nin: "Invalid NIN. Kindly check it and try again." };

function Identity({ onDone, onExpired }: StepProps) {
  const [form, setForm] = useState({ bvn: "", nin: "" });
  const [touched, setTouched] = useState({ bvn: false, nin: false });
  const [rejected, setRejected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useRequest(onExpired);

  const bind = (key: "bvn" | "nin", complete: boolean) => ({
    value: form[key],
    inputMode: "numeric" as const,
    autoComplete: "off",
    maxLength: 11,
    error: rejected.includes(key)
      ? REJECTED[key]
      : touched[key] && form[key] && !complete
        ? `Incomplete ${key.toUpperCase()}. Kindly check it and try again.`
        : null,
    onChange: (event: { target: { value: string } }) => {
      setForm({ ...form, [key]: event.target.value.replace(/\D/g, "").slice(0, 11) });
      setRejected(rejected.filter((item) => item !== key));
    },
    onBlur: () => setTouched({ ...touched, [key]: true }),
  });
  const bvnOk = bvnSchema.safeParse(form.bvn).success;
  const ninOk = ninSchema.safeParse(form.nin).success;

  return (
    <Screen
      title="Verify your identity"
      subtitle="Enter your BVN and NIN to confirm your identity."
      progress={1}
      action="Next"
      ready={bvnOk && ninOk && rejected.length === 0}
      busy={busy}
      error={error}
      onSubmit={() => {
        setError(null);
        void run(
          async () => onDone(await api.identity(form.bvn, form.nin)),
          (cause) => {
            if (cause instanceof ApiError && cause.fields.length > 0) setRejected(cause.fields);
            else setError(messageOf(cause));
          },
        );
      }}
    >
      <Field label="Input your BVN" {...bind("bvn", bvnOk)} />
      <Field label="Input your NIN" {...bind("nin", ninOk)} />
    </Screen>
  );
}

function Otp({ wait, onDone, onExpired }: StepProps & { wait: number }) {
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState(false);
  const [resent, setResent] = useState(false);
  const [left, setLeft] = useState(wait);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useRequest(onExpired);

  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  const resend = () => {
    setError(null);
    void run(
      async () => {
        const next = await api.resend();
        setCode("");
        setWrong(false);
        setResent(true);
        setLeft(next.resendInSeconds);
      },
      (cause) => {
        if (cause instanceof ApiError && cause.resendInSeconds > 0) setLeft(cause.resendInSeconds);
        else setError(messageOf(cause));
      },
    );
  };
  const link = (text: string) =>
    left > 0 ? (
      <span>
        {text} ({left}s)
      </span>
    ) : (
      <button type="button" className="link" onClick={resend} disabled={busy}>
        {text}
      </button>
    );

  return (
    <Screen
      title="Now, let’s verify your number"
      subtitle="Enter the 6-digit OTP sent to your number."
      progress={1.55}
      action="Confirm"
      ready={otpSchema.safeParse(code).success && !wrong}
      busy={busy}
      error={error}
      onSubmit={() => {
        setError(null);
        void run(
          async () => onDone(await api.verify(code)),
          (cause) => {
            if (cause instanceof ApiError && cause.fields.includes("code")) setWrong(true);
            else setError(messageOf(cause));
          },
        );
      }}
    >
      <CodeInput
        label="code"
        length={6}
        value={code}
        autoComplete="one-time-code"
        autoFocus
        onChange={(value) => {
          setCode(value);
          setWrong(false);
        }}
      />
      <p className="code-note" role="status">
        {wrong ? (
          <>
            <span className="error">Incorrect OTP. Kindly check it and try again.</span> Or {link("resend code")}
          </>
        ) : resent && left > 0 ? (
          `OTP has been resent (${left}s)`
        ) : (
          <>Didn’t receive anything? {link("Resend code.")}</>
        )}
      </p>
    </Screen>
  );
}

function Login({ userId, onDone }: { userId: string; onDone: (password: string) => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const met = PASSWORD_RULES.every((rule) => rule.test(password));
  const mismatch = touched && confirm !== "" && confirm !== password;

  return (
    <Screen
      title="Set up your account login details"
      subtitle="Your CreditPay User ID is ready. Create a password to keep your account secure."
      progress={2}
      action="Next"
      ready={met && confirm === password}
      busy={false}
      onSubmit={() => onDone(password)}
    >
      <Field label="User ID" value={userId} readOnly autoComplete="username" />
      <div>
        <Field
          label="Create a password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <ul className="rules">
          {PASSWORD_RULES.map((rule) => (
            <Rule key={rule.label} label={rule.label} state={password === "" ? "idle" : rule.test(password) ? "ok" : "bad"} />
          ))}
        </ul>
      </div>
      {met ? (
        <Field
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          value={confirm}
          error={mismatch ? "Password mismatched. Kindly check it and try again." : null}
          onChange={(event) => setConfirm(event.target.value)}
          onBlur={() => setTouched(true)}
        />
      ) : null}
    </Screen>
  );
}

function Pin({ password, onDone, onExpired }: { password: string; onDone: () => void; onExpired: () => void }) {
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useRequest(onExpired);
  const mismatch = confirm.length === 4 && confirm !== pin;

  return (
    <Screen
      title="Set up your payment security PIN"
      subtitle="Create a 4-digit PIN to authorize your payments and transfer."
      progress={2.6}
      action="Submit"
      ready={pinSchema.safeParse(pin).success && confirm === pin}
      busy={busy}
      error={error}
      onSubmit={() => {
        setError(null);
        void run(
          async () => {
            await api.complete(password, pin);
            onDone();
          },
          (cause) => setError(messageOf(cause)),
        );
      }}
    >
      <div className="pin">
        <p className="pin-label">Create your PIN</p>
        <CodeInput label="PIN" length={4} value={pin} onChange={setPin} autoComplete="off" autoFocus />
      </div>
      <div className="pin">
        <p className="pin-label">Confirm PIN</p>
        <CodeInput label="confirmed PIN" length={4} value={confirm} onChange={setConfirm} error={mismatch} autoComplete="off" />
        {mismatch ? (
          <p className="error pin-error" role="alert">
            PIN mismatch. Please check it and try again.
          </p>
        ) : null}
      </div>
    </Screen>
  );
}

/** Not in the designs yet: a plain ending so the customer knows their User ID. */
function Done({ userId }: { userId: string }) {
  return (
    <main className="screen done">
      <img src="/wordmark.png" alt="CreditPay" width={160} />
      <h1>Your account is ready</h1>
      <p>
        Your User ID is <strong>{userId}</strong>. You’ll use it to sign in.
      </p>
    </main>
  );
}
