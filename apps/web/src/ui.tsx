import { Logo } from "./brand/Logo";
import type { InputHTMLAttributes, ReactNode } from "react";
import { onLink } from "./router";

export function Field({
  id,
  label,
  error,
  hint,
  prefix,
  children,
  ...input
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  prefix?: string;
  children?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`box${error ? " is-error" : ""}`}>
        {prefix && <span className="prefix">{prefix}</span>}
        {children ?? <input id={id} aria-invalid={Boolean(error)} aria-describedby={describedBy} {...input} />}
      </div>
      {error ? (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Shell({ children, back = "/" }: { children: ReactNode; back?: string | null }) {
  return (
    <div className="shell">
      <header className="shell-bar">
        {back ? (
          <a className="back" href={back} onClick={onLink} aria-label="Back">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </a>
        ) : (
          <span />
        )}
        <a href="/" onClick={onLink} aria-label="CreditPay home">
          <Logo height={24} />
        </a>
        <span className="back-spacer" />
      </header>
      {children}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
