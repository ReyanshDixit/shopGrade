import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { cn } from "./cn";

export interface FieldProps {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, hint, error, children, className }: FieldProps) {
  return (
    <div className={cn("sg-field", className)}>
      <label className="sg-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="sg-error" id={`${htmlFor}-error`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="sg-hint" id={`${htmlFor}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("sg-input", className)} {...rest} />;
}

export function SelectInput({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn("sg-select", className)} {...rest}>
      {children}
    </select>
  );
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn("sg-textarea", className)} {...rest} />;
}

export interface ToggleProps {
  checked: boolean;
  onChange(next: boolean): void;
  label: string;
  description?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  id?: string;
}

export function Toggle({ checked, onChange, label, description, disabled = false, hideLabel = false, id }: ToggleProps) {
  return (
    <button
      type="button"
      id={id}
      className="sg-toggle"
      role="switch"
      aria-checked={checked}
      aria-label={hideLabel ? label : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="sg-toggle__track" aria-hidden="true">
        <span className="sg-toggle__thumb" />
      </span>
      {hideLabel ? null : (
        <span>
          <span className="sg-consent__row-name" style={{ display: "block" }}>
            {label}
          </span>
          {description ? <span className="sg-consent__row-desc">{description}</span> : null}
        </span>
      )}
    </button>
  );
}
