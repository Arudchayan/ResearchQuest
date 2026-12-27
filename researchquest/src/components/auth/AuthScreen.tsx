import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Mark } from "../ui/Mark";
import { demoEntryPath } from "../../lib/demoEntry";
import { enableDemoModeAndReload, supabase } from "../../lib/supabase";
import { recoveryReturnLabel } from "../../lib/recoveryReturn";
import {
  classifyAuthError,
  toFriendlyAuthError,
  type AuthErrorKind,
} from "../../utils/errors";

type AuthMessage = {
  readonly type: "success" | "error";
  readonly text: string;
} | null;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_REQUIRED_MESSAGE = "Enter your email address.";
const EMAIL_INVALID_MESSAGE = "Enter a valid email address.";
const PASSWORD_REQUIRED_MESSAGE = "Enter your password.";
const SIGN_IN_ERROR_FALLBACK = "Unable to sign in. Please try again.";
/** Seconds the form stays locked after the provider throttles sign-in. */
const THROTTLE_WAIT_SECONDS = 30;

type AuthFieldErrors = {
  emailError: string | null;
  passwordError: string | null;
};

function emailErrorFromValue(email: string, requireValue: boolean): string | null {
  const trimmed = email.trim();
  if (!trimmed) {
    return requireValue ? EMAIL_REQUIRED_MESSAGE : null;
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return EMAIL_INVALID_MESSAGE;
  }
  return null;
}

function getAuthFieldErrors(email: string, password: string): AuthFieldErrors {
  return {
    emailError: emailErrorFromValue(email, true),
    passwordError: password.length === 0 ? PASSWORD_REQUIRED_MESSAGE : null,
  };
}

export function AuthScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState<AuthMessage>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<AuthErrorKind | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const messageId = "auth-message";
  const emailErrorId = "auth-email-error";
  const passwordErrorId = "auth-password-error";

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  useEffect(() => {
    if (waitSeconds <= 0) return;
    const timer = window.setTimeout(() => setWaitSeconds((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [waitSeconds]);

  const validateEmail = useCallback((value: string): boolean => {
    const requireValue = emailError === EMAIL_REQUIRED_MESSAGE;
    const next = emailErrorFromValue(value, requireValue);
    setEmailError(next);
    return next === null;
  }, [emailError]);

  const handleEmailBlur = useCallback(() => {
    validateEmail(email);
  }, [email, validateEmail]);

  const handleEmailChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setEmail(value);
      if (emailError !== null) {
        validateEmail(value);
      }
    },
    [emailError, validateEmail],
  );

  const handlePasswordChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setPassword(value);
      if (passwordError !== null) {
        setPasswordError(
          value.length === 0 ? PASSWORD_REQUIRED_MESSAGE : null,
        );
      }
    },
    [passwordError],
  );

  const handleAuth = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setMessage(null);
      setErrorKind(null);

      const nextErrors = getAuthFieldErrors(email, password);
      setEmailError(nextErrors.emailError);
      setPasswordError(nextErrors.passwordError);

      if (nextErrors.emailError || nextErrors.passwordError) {
        if (nextErrors.emailError) {
          emailRef.current?.focus();
        } else {
          passwordRef.current?.focus();
        }
        return;
      }

      setLoading(true);

      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      } catch (error: unknown) {
        const kind = classifyAuthError(error);
        setErrorKind(kind);
        if (kind === "throttled") setWaitSeconds(THROTTLE_WAIT_SECONDS);
        setMessage({
          type: "error",
          text: toFriendlyAuthError(error, SIGN_IN_ERROR_FALLBACK),
        });
      } finally {
        setLoading(false);
      }
    },
    [email, password],
  );

  const isBusy = loading;
  const isWaiting = waitSeconds > 0;
  const returnLabel = recoveryReturnLabel(window.location.pathname);
  const demoPath = demoEntryPath(new URL(window.location.href));

  return (
    <main className="h-screen-dynamic overflow-y-auto bg-bg-base px-6 pb-8 pt-[12vh]">
      <div className="mx-auto max-w-[22rem]">
        <Mark className="size-10" />
        <h1 className="mt-4 font-serif text-record font-semibold">ResearchQuest</h1>
        <p className="mt-1 text-text-secondary">Test your ideas against what you have read.</p>

        {/*
          Real link + data-rq-demo-entry: first click works even if React
          handlers are late. The capture script in public/demo-entry.js arms
          demo mode, then the browser navigates to the sample topic.
        */}
        <Button asChild className="mt-6 min-h-11 w-full text-body">
          <a
            href={demoPath}
            data-rq-demo-entry
            onClick={(event) => {
              event.preventDefault();
              enableDemoModeAndReload(demoPath);
            }}
            aria-disabled={isBusy || undefined}
          >
            Use demo workspace
          </a>
        </Button>
        <p className="mt-2 text-caption text-text-secondary">
          Sample papers, notes and ideas, kept on this device. No account needed.
        </p>

        <form
          onSubmit={handleAuth}
          aria-labelledby="sign-in-heading"
          className="mt-8 space-y-4 border-t border-border-subtle pt-6"
          noValidate
        >
          <h2 id="sign-in-heading" className="font-semibold">Sign in to your account</h2>
          <div>
            <Label htmlFor="auth-email" className="mb-1 block">Email</Label>
            <Input
              ref={emailRef}
              id="auth-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={handleEmailChange}
              onBlur={handleEmailBlur}
              required
              maxLength={254}
              disabled={isBusy}
              aria-describedby={emailError ? emailErrorId : undefined}
              aria-invalid={emailError ? true : undefined}
            />
            {emailError && (
              <p id={emailErrorId} role="alert" className="mt-1 text-caption text-destructive">
                {emailError}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="auth-password" className="mb-1 block">Password</Label>
            <div className="relative">
              <Input
                ref={passwordRef}
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={handlePasswordChange}
                required
                maxLength={128}
                disabled={isBusy}
                aria-describedby={passwordError ? passwordErrorId : undefined}
                aria-invalid={passwordError ? true : undefined}
                className="pr-11"
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setShowPassword(!showPassword)}
                disabled={isBusy}
                className="absolute right-0 top-1/2 -translate-y-1/2"
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
            </div>
            {passwordError && (
              <p id={passwordErrorId} role="alert" className="mt-1 text-caption text-destructive">
                {passwordError}
              </p>
            )}
          </div>

          {message && (
            <div
              role="alert"
              aria-live="polite"
              id={messageId}
              className={`rounded-control px-3 py-2 text-small ${
                message.type === "error"
                  ? "bg-destructive-bg text-destructive"
                  : "bg-success-bg text-success"
              }`}
            >
              {message.text}
              {errorKind === "offline" && (
                <Button type="submit" variant="link" disabled={isBusy} className="flex text-inherit">
                  Retry connection
                </Button>
              )}
              {isWaiting && (
                <span className="mt-1 block">You can try again in {waitSeconds}s.</span>
              )}
            </div>
          )}

          <Button type="submit" variant="outline" disabled={isBusy || isWaiting} className="w-full">
            {loading ? "Signing in\u2026" : "Sign in"}
          </Button>

          <div className="text-caption text-text-secondary">
            <a
              href="https://lp.arudchayan.com/login/?mode=recover"
              target="_blank"
              rel="noopener noreferrer"
              aria-describedby={
                returnLabel
                  ? "shared-account-recovery recovery-return"
                  : "shared-account-recovery"
              }
              className="inline-block py-1 font-semibold text-primary-500 underline underline-offset-2 hover:text-primary-600"
            >
              Recover access
            </a>
            <p id="shared-account-recovery">
              Reset your password on Learning Atlas, then return here. Your email
              and password work on both sites.
            </p>
            {returnLabel && (
              <p id="recovery-return" className="mt-1">
                Recovery opens in a new tab. Keep this tab open, then sign in
                here to continue to {returnLabel}.
              </p>
            )}
          </div>
        </form>
      </div>
    </main>
  );
}
