import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  LAUNCH_AREA_NAME,
  OUTSIDE_LAUNCH_AREA_ERROR,
  REFERRAL_CODE_PATTERN,
  SALARY_RANGES,
  emailSchema,
  fullNameSchema,
  homeAddressSchema,
  inLaunchArea,
  phoneSchema,
} from "@creditpay/shared";
import hero from "../assets/hero.jpg";
import { ApiError, referral, waitlist, type AddressSuggestion } from "../api";
import { Logo } from "../brand/Logo";
import { COMPANY } from "../content";
import { navigate, onLink } from "../router";
import { AddressField } from "./AddressField";
import { Field, Screen, SelectField } from "./ui";
import "./app.css";

type View = "splash" | "intro" | "details";
type Details = { fullName: string; phone: string; email: string; address: string; referralCode: string };
type Problems = Record<keyof Details | "salaryRange" | "accepted", string | null>;

/** Common email domains, for a gentle "Did you mean…?" on typos like gmial.com. */
const EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "ymail.com"];

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

export function suggestEmail(email: string): string | null {
  const [user, domain] = email.trim().toLowerCase().split("@");
  if (!user || !domain || EMAIL_DOMAINS.includes(domain)) return null;
  const close = EMAIL_DOMAINS.find((known) => distance(domain, known) <= 2);
  return close ? `${user}@${close}` : null;
}

/** The designer's sign-up flow, for joining the waitlist: splash, intro, details. */
export default function Onboarding() {
  const [view, setView] = useState<View>("splash");

  useEffect(() => {
    // Long enough for the logo to draw itself on (about 1.7s).
    const timer = setTimeout(() => setView("intro"), 2300);
    return () => clearTimeout(timer);
  }, []);

  // The browser's back button returns from the form to the welcome screen.
  useEffect(() => {
    const onBack = () => setView((current) => (current === "details" ? "intro" : current));
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  const openForm = useCallback(() => {
    history.pushState({ step: "details" }, "");
    setView("details");
  }, []);
  const back = useCallback(() => history.back(), []);

  const finish = () => navigate("/app?welcome=1", { replace: true });

  return (
    <div className="a">
      {view === "splash" ? (
        <main className="a-splash" aria-label="CreditPay">
          <Logo height={56} motion="draw" />
        </main>
      ) : view === "intro" ? (
        <Intro onNext={openForm} />
      ) : (
        <DetailsScreen onBack={back} onDone={finish} />
      )}
    </div>
  );
}

function useReferrer() {
  const [referrer, setReferrer] = useState<string | null>(null);
  useEffect(() => {
    const code = referral.get();
    if (code) void waitlist.referrer(code).then((result) => setReferrer(result.firstName)).catch(() => undefined);
  }, []);
  return referrer;
}

function Intro({ onNext }: { onNext: () => void }) {
  const referrer = useReferrer();
  return (
    <main className="a-screen a-intro">
      <div className="a-intro-logo">
        <Logo height={28} />
      </div>
      <h1>Your everyday purchases, covered beyond payday.</h1>
      <p className="a-intro-lede">
        {referrer
          ? `${referrer} invited you. CreditPay is starting in ${LAUNCH_AREA_NAME}. Join the waitlist so we bring partner stores to your area first.`
          : `CreditPay is starting in ${LAUNCH_AREA_NAME}. Join the waitlist: we open first in the areas where the most people join.`}
      </p>
      <img className="a-intro-art" src={hero} alt="" width={328} height={328} />
      <div className="a-foot">
        <button className="a-primary" type="button" onClick={onNext}>
          Join the waitlist
        </button>
        <p className="a-intro-time">Takes about a minute. No BVN needed.</p>
        <p>
          Already joined?{" "}
          <a href="/app/signin" onClick={onLink}>
            Open my page
          </a>
        </p>
      </div>
    </main>
  );
}

function PolicyLink({ href, children }: { href: string; children: ReactNode }) {
  return href ? (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : (
    <>{children}</>
  );
}

function DetailsScreen({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const referrer = useReferrer();
  const [form, setForm] = useState<Details>({
    fullName: "",
    phone: "",
    email: "",
    address: "",
    // Arrived through a friend's link: their code is already filled in.
    referralCode: referral.get() ?? "",
  });
  const [touched, setTouched] = useState<Partial<Record<keyof Details, boolean>>>({});
  const [showAll, setShowAll] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<keyof Details, string>>>({});
  const [salaryRange, setSalaryRange] = useState("");
  // The suggestion picked from the address list, if any. Only its area, city and state are sent.
  const [picked, setPicked] = useState<AddressSuggestion | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);

  // A code kept from an old link may belong to an account that no longer exists. Drop it quietly
  // rather than stopping the sign-up; a code the person types themselves is still checked.
  useEffect(() => {
    const code = referral.get();
    if (!code) return;
    void waitlist
      .referrer(code)
      .then((found) => {
        if (found.firstName) return;
        referral.clear();
        setForm((current) => (current.referralCode === code ? { ...current, referralCode: "" } : current));
      })
      .catch(() => undefined);
  }, []);

  const problems: Problems = {
    fullName: fullNameSchema.safeParse(form.fullName).success ? null : "Enter your first name and surname.",
    phone: phoneSchema.safeParse(form.phone).success
      ? null
      : "Check your WhatsApp number. Nigerian numbers have 11 digits starting with 0, e.g. 0803 123 4567.",
    email: emailSchema.safeParse(form.email).success ? null : "Enter your email, e.g. you@example.com.",
    // A picked suggestion, or a typed "Area, City, State" when the list hasn't got their address.
    // Oyo State only for now: an address elsewhere is turned away here, before the form is sent.
    address: addressProblem(form.address, picked),
    referralCode:
      form.referralCode.trim() === "" || REFERRAL_CODE_PATTERN.test(form.referralCode.trim().toUpperCase())
        ? null
        : "Referral codes are 7 letters and numbers.",
    salaryRange: salaryRange ? null : "Choose your usual monthly income.",
    accepted: accepted ? null : "Please tick this box to join.",
  };
  const shown = (key: keyof Problems) =>
    (key in serverErrors ? serverErrors[key as keyof Details] : undefined) ??
    (showAll || (touched[key as keyof Details] && form[key as keyof Details]) ? problems[key] : null);

  const bind = (key: keyof Details) => ({
    value: form[key],
    error: shown(key),
    onChange: (event: { target: { value: string } }) => {
      setForm({ ...form, [key]: event.target.value });
      if (serverErrors[key]) setServerErrors({ ...serverErrors, [key]: undefined });
    },
    onBlur: () => setTouched({ ...touched, [key]: true }),
  });

  const emailSuggestion = suggestEmail(form.email);

  /** Shows every problem at once and moves to the first, so the button never just sits there. */
  function revealProblems() {
    setShowAll(true);
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>(".a-is-error input, .a-is-error select, .a-consent.a-is-error input");
      first?.scrollIntoView({ block: "center", behavior: "smooth" });
      first?.focus({ preventScroll: true });
    });
  }

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      await waitlist.join({
        ...form,
        // The street never leaves the phone: only area, city and state are sent.
        address: picked ? `${picked.area}, ${picked.city}, ${picked.state}` : form.address,
        salaryRange,
        marketingOptIn: marketing,
        referralCode: form.referralCode.trim().toUpperCase() || undefined,
      });
      onDone();
    } catch (caught) {
      const apiError = caught as ApiError;
      if (apiError.reason === "device_taken") {
        setError(
          <>
            This phone already has a CreditPay waitlist account. Each phone can hold one.{" "}
            <a href="/app/signin" onClick={onLink}>
              Sign in
            </a>{" "}
            to see it.
          </>,
        );
      } else if (apiError.status === 409) {
        const fields = apiError.fields.filter((field): field is "email" | "phone" => field === "email" || field === "phone");
        setServerErrors(Object.fromEntries(fields.map((field) => [field, `This ${field === "email" ? "email" : "number"} is already on the list.`])));
        setError(
          <>
            You're already on the list.{" "}
            <a href="/app/signin" onClick={onLink}>
              Sign in
            </a>{" "}
            to see your page.
          </>,
        );
      } else if (apiError.fields.includes("referralCode")) {
        setServerErrors({ referralCode: apiError.message });
      } else if (apiError.fields.includes("email") || /email/i.test(apiError.message)) {
        setServerErrors({ email: apiError.message });
      } else {
        setError(apiError.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title="Let’s get your personal details"
      progressLabel="One step · about a minute"
      onBack={onBack}
      action="Join the waitlist"
      ready={Object.values(problems).every((problem) => problem === null)}
      busy={busy}
      error={error}
      onSubmit={() => void submit()}
      onInvalid={revealProblems}
    >
      <Field label="Full Name" autoComplete="name" maxLength={120} {...bind("fullName")} />
      <Field label="WhatsApp No." prefix="+234" type="tel" inputMode="tel" autoComplete="tel-national" maxLength={20} {...bind("phone")} />
      <div>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          placeholder="you@example.com"
          maxLength={254}
          {...bind("email")}
        />
        {emailSuggestion && !shown("email") && (
          <button type="button" className="a-suggest" onClick={() => setForm({ ...form, email: emailSuggestion })}>
            Did you mean <strong>{emailSuggestion}</strong>?
          </button>
        )}
      </div>
      <AddressField
        value={form.address}
        picked={picked}
        error={shown("address")}
        onType={(value) => {
          setPicked(null);
          setForm({ ...form, address: value });
          if (serverErrors.address) setServerErrors({ ...serverErrors, address: undefined });
        }}
        onPick={(suggestion) => {
          setPicked(suggestion);
          setForm({ ...form, address: suggestion.label });
        }}
        onBlur={() => setTouched({ ...touched, address: true })}
      />
      <SelectField
        label="Monthly Income"
        placeholder="Choose your usual monthly income"
        options={SALARY_RANGES}
        value={salaryRange}
        onChange={setSalaryRange}
        error={showAll ? problems.salaryRange : null}
      />
      <div>
        {referrer && form.referralCode && (
          <p className="a-invited">
            Invited by <strong>{referrer}</strong>
          </p>
        )}
        <Field
          label="Referral Code (optional)"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="e.g. 7Q4M2XK"
          hint="Got a code from a friend? Enter it so you count for them."
          maxLength={7}
          {...bind("referralCode")}
          onChange={(event) => bind("referralCode").onChange({ target: { value: event.target.value.toUpperCase() } })}
        />
      </div>
      <div className="a-consents">
        <label className={`a-consent${showAll && problems.accepted ? " a-is-error" : ""}`}>
          <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
          <span>
            I agree to the <PolicyLink href={COMPANY.termsUrl}>Terms</PolicyLink> and{" "}
            <PolicyLink href={COMPANY.privacyUrl}>Privacy Policy</PolicyLink>, and to CreditPay using my details to run the
            waitlist and tell me when it launches.
          </span>
        </label>
        {showAll && problems.accepted && (
          <p className="a-error" role="alert">
            {problems.accepted}
          </p>
        )}
        <label className="a-consent">
          <input type="checkbox" checked={marketing} onChange={(event) => setMarketing(event.target.checked)} />
          <span>Send me other CreditPay news and offers too (optional).</span>
        </label>
      </div>
    </Screen>
  );
}

function addressProblem(typed: string, picked: AddressSuggestion | null): string | null {
  if (picked) return inLaunchArea(picked.state) ? null : OUTSIDE_LAUNCH_AREA_ERROR;
  const parsed = homeAddressSchema.safeParse(typed);
  if (parsed.success) return inLaunchArea(parsed.data.state) ? null : OUTSIDE_LAUNCH_AREA_ERROR;
  return typed.trim()
    ? "Pick your address from the list, or write it as Area, City, State (e.g. Bodija, Ibadan, Oyo State)."
    : "Enter your home address.";
}
