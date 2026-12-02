import { useId, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";

interface ScreenProps {
  title: string;
  subtitle?: string;
  /** 0 to 3: how much of the three-part bar is filled. */
  progress: number;
  action: string;
  ready: boolean;
  busy: boolean;
  error?: string | null;
  onSubmit: () => void;
  children: ReactNode;
}

export function Screen({ title, subtitle, progress, action, ready, busy, error, onSubmit, children }: ScreenProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready && !busy) onSubmit();
  };
  return (
    <form className="screen" onSubmit={submit} noValidate>
      <div
        className="steps"
        role="progressbar"
        aria-label="Sign-up progress"
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={progress}
      >
        {[0, 1, 2].map((index) => {
          const fill = Math.max(0, Math.min(1, progress - index));
          return <span key={index}>{fill > 0 ? <i style={{ width: fill * 67 }} /> : null}</span>;
        })}
      </div>
      <h1>{title}</h1>
      {subtitle ? <p className="subtitle">{subtitle}</p> : null}
      <div className="fields">{children}</div>
      <div className="foot">
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="primary" type="submit" disabled={!ready || busy}>
          {busy ? "Please wait…" : action}
        </button>
      </div>
    </form>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | null;
  hint?: string;
  prefix?: string;
}

export function Field({ label, error, hint, prefix, ...input }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`box${error ? " is-error" : ""}`}>
        {prefix ? <span className="prefix">{prefix}</span> : null}
        <input id={id} aria-invalid={Boolean(error)} aria-describedby={note ? `${id}-note` : undefined} {...input} />
      </div>
      {note ? (
        <p id={`${id}-note`} className={error ? "error" : "hint"} role={error ? "alert" : undefined}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

interface CodeProps {
  label: string;
  length: number;
  value: string;
  onChange: (value: string) => void;
  error?: boolean;
  autoComplete: string;
  autoFocus?: boolean;
}

/** One real input under drawn boxes, so paste, autofill and screen readers just work. */
export function CodeInput({ label, length, value, onChange, error, autoComplete, autoFocus }: CodeProps) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <div className={`code code-${length}${error ? " is-error" : ""}`}>
      <div className="code-boxes">
        {Array.from({ length }, (_, index) => (
          <span key={index} aria-hidden="true" className={focused && index === value.length ? "is-next" : ""}>
            {value[index] ? (visible ? value[index] : <b />) : null}
          </span>
        ))}
        <input
          aria-label={label}
          aria-invalid={Boolean(error)}
          type={visible ? "text" : "password"}
          inputMode="numeric"
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          maxLength={length}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, length))}
        />
      </div>
      <button type="button" className="eye" aria-label={`${visible ? "Hide" : "Show"} ${label}`} onClick={() => setVisible(!visible)}>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
          {visible ? (
            <>
              <path d="M1.5 10S4.5 4.5 10 4.5 18.500 10 18.500 10 15.500 15.500 10 15.500 1.500 10 1.500 10Z" />
              <circle cx="10" cy="10" r="2.600" />
            </>
          ) : (
            <path d="M1.500 7.500c1.600 3.200 4.800 5 8.500 5s6.900-1.800 8.500-5M4 10.800l-1.300 1.700M8 12.300l-.5 2.200M12 12.300l.5 2.200M16 10.800l1.300 1.700" />
          )}
        </svg>
      </button>
    </div>
  );
}

export function Rule({ state, label }: { state: "idle" | "ok" | "bad"; label: string }) {
  return (
    <li className={`rule is-${state}`}>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="10" cy="10" r="8" />
        <path d={state === "bad" ? "M7.500 7.500l5 5M12.500 7.500l-5 5" : "M6.500 10l2.500 2.500 5-5"} />
      </svg>
      {label}
      <span className="sr-only">{state === "ok" ? " (met)" : state === "bad" ? " (not met)" : ""}</span>
    </li>
  );
}
