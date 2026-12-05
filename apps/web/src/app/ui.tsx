import { useId, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";

/* The designer's onboarding pieces (from apps/customer), with "a-" class names. */

interface ScreenProps {
  title: string;
  subtitle?: ReactNode;
  /** Shown beside the back button, e.g. "One step · about a minute". */
  progressLabel: string;
  onBack?: () => void;
  action: string;
  ready: boolean;
  busy: boolean;
  error?: ReactNode;
  onSubmit: () => void;
  children: ReactNode;
  after?: ReactNode;
}

/**
 * The button is never silently disabled: tapping it while something is missing calls onInvalid, which
 * shows every problem and moves to the first one.
 */
export function Screen({ title, subtitle, progressLabel, onBack, action, ready, busy, error, onSubmit, onInvalid, children, after }: ScreenProps & { onInvalid?: () => void }) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (ready) onSubmit();
    else onInvalid?.();
  };
  return (
    <form className="a-screen" onSubmit={submit} noValidate>
      <div className="a-top">
        {onBack ? (
          <button type="button" className="a-back press" onClick={onBack} aria-label="Back">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 5-7 7 7 7" />
            </svg>
          </button>
        ) : null}
        <span className="a-progress">{progressLabel}</span>
      </div>
      <h1>{title}</h1>
      {subtitle ? <p className="a-subtitle">{subtitle}</p> : null}
      <div className="a-fields">{children}</div>
      <div className="a-foot">
        {error ? (
          <p className="a-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="a-primary" type="submit" disabled={busy}>
          {busy ? "Please wait…" : action}
        </button>
        {after}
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
    <div className="a-field">
      <label htmlFor={id}>{label}</label>
      <div className={`a-box${error ? " a-is-error" : ""}`}>
        {prefix ? <span className="a-prefix">{prefix}</span> : null}
        <input id={id} aria-invalid={Boolean(error)} aria-describedby={note ? `${id}-note` : undefined} {...input} />
      </div>
      {note ? (
        <p id={`${id}-note`} className={error ? "a-error" : "a-hint"} role={error ? "alert" : undefined}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

interface SelectProps {
  label: string;
  value: string;
  placeholder: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  error?: string | null;
}

/** A native dropdown in the designer's field box, so phones show their own picker. */
export function SelectField({ label, value, placeholder, options, onChange, error }: SelectProps) {
  const id = useId();
  return (
    <div className="a-field">
      <label htmlFor={id}>{label}</label>
      <div className={`a-box a-select${error ? " a-is-error" : ""}`}>
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={value ? "" : "a-is-empty"}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-note` : undefined}
        >
          <option value="" disabled>
            {placeholder}
          </option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {error ? (
        <p id={`${id}-note`} className="a-error" role="alert">
          {error}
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
    <div className={`a-code a-code-${length}${error ? " a-is-error" : ""}`}>
      <div className="a-code-boxes">
        {Array.from({ length }, (_, index) => (
          <span key={index} aria-hidden="true" className={focused && index === value.length ? "a-is-next" : ""}>
            {value[index] ? visible ? value[index] : <b /> : null}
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
      <button type="button" className="a-eye" aria-label={`${visible ? "Hide" : "Show"} ${label}`} onClick={() => setVisible(!visible)}>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
          {visible ? (
            <>
              <path d="M1.5 10S4.5 4.5 10 4.5 18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10Z" />
              <circle cx="10" cy="10" r="2.6" />
            </>
          ) : (
            <path d="M1.5 7.5c1.6 3.2 4.8 5 8.5 5s6.9-1.8 8.5-5M4 10.8l-1.3 1.7M8 12.3l-.5 2.2M12 12.3l.5 2.2M16 10.8l1.3 1.7" />
          )}
        </svg>
      </button>
    </div>
  );
}
