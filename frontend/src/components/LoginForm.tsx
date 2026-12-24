import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import {
  loginMutation,
  oidcConfigOptions,
  registerMutation,
} from "../api/@tanstack/react-query.gen";
import { errorDetail } from "../errors";
import FirstAccountNote from "./FirstAccountNote";
import "./LoginForm.css";

/** Mirrors the backend's constraints so the obvious mistakes never leave the browser. */
const MIN_PASSWORD_LENGTH = 8;
const MAX_USERNAME_LENGTH = 32;

const MESSAGES: Record<string, string> = {
  duplicate_username: "That name is taken. Pick another one, or log in.",
  // Wingman has no password reset, and the way round it is the host's: delete the
  // account, register the name again, and the player keeps every score.
  invalid_credentials:
    "Wrong name or password. If you forgot it, ask the host: your scores can be kept.",
};

/** The refusals that are about one of the fields, and which. */
const NAME_REFUSALS = ["duplicate_username", "invalid_credentials"];
const PASSWORD_REFUSALS = ["invalid_credentials"];

interface Props {
  /**
   * A failed SSO round trip, already in words (see `User.tsx`, which owns the
   * `?login=` parameter the provider sends the browser back with).
   */
  ssoError?: string | null;
}

/** Login and registration; the first account ever created becomes the admin. */
export default function LoginForm({ ssoError = null }: Props) {
  const queryClient = useQueryClient();
  // Public on purpose: nobody is logged in yet when the page asks whether to
  // offer the button.
  const oidc = useQuery(oidcConfigOptions()).data;
  const [registering, setRegistering] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The slug behind `error`, for the field it is about.
  const [refusal, setRefusal] = useState("");
  // A password still being typed is not too short yet: the rule speaks up when
  // the field is left holding one, or on the press that needs it, and goes again
  // with the next letter.
  const [saidTooShort, setSaidTooShort] = useState(false);
  const errorId = useId();

  // Everything on the page depends on who the browser is, so nothing keeps its
  // cached answer: the guest's song list is not the user's song list.
  const onSuccess = (): void => {
    setError(null);
    setPassword("");
    void queryClient.invalidateQueries();
  };

  const onError = (cause: unknown): void => {
    const slug = errorDetail(cause) ?? "";
    setRefusal(slug);
    setError(
      MESSAGES[slug] ??
        (registering ? "Could not create the account." : "Could not log in."),
    );
  };

  /** The refusal was about what stood in the fields, so it goes with it. */
  const edited = (): void => {
    setError(null);
    setRefusal("");
  };

  const logIn = useMutation({ ...loginMutation(), onSuccess, onError });
  const signUp = useMutation({ ...registerMutation(), onSuccess, onError });
  const pending = logIn.isPending || signUp.isPending;

  const name = username.trim();
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;
  const localError = saidTooShort
    ? `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`
    : null;
  const shown = localError ?? error;
  const aboutName = localError === null && NAME_REFUSALS.includes(refusal);
  const aboutPassword =
    localError !== null || PASSWORD_REFUSALS.includes(refusal);

  const submit = (): void => {
    if (tooShort) {
      setSaidTooShort(true);
      return;
    }
    const body = { username: name, password };
    if (registering) signUp.mutate({ body });
    else logIn.mutate({ body });
  };

  return (
    <form
      className="login-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {/* Plain toggles, not an ARIA tablist: there is no panel to point tabs
          at, and aria-pressed says everything the pattern needs. */}
      <div className="login-tabs">
        {[false, true].map((mode) => (
          <button
            key={String(mode)}
            type="button"
            className={registering === mode ? "active" : ""}
            aria-pressed={registering === mode}
            onClick={() => {
              setRegistering(mode);
              edited();
            }}
          >
            {mode ? "New account" : "Existing account"}
          </button>
        ))}
      </div>

      {registering ? (
        <FirstAccountNote />
      ) : (
        <p className="login-hint">
          Log in so your scores stay yours next time.
        </p>
      )}

      <input
        className="text-input"
        value={username}
        placeholder="Name"
        aria-label="Name"
        autoComplete="username"
        // A name is typed as it is spelled, whatever a phone's keyboard thinks.
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={MAX_USERNAME_LENGTH}
        aria-invalid={aboutName || undefined}
        aria-describedby={aboutName ? errorId : undefined}
        onChange={(event) => {
          setUsername(event.target.value);
          edited();
        }}
      />
      <input
        className="text-input"
        type="password"
        value={password}
        placeholder="Password"
        aria-label="Password"
        autoComplete={registering ? "new-password" : "current-password"}
        aria-invalid={aboutPassword || undefined}
        aria-describedby={aboutPassword ? errorId : undefined}
        onBlur={() => setSaidTooShort(tooShort)}
        onChange={(event) => {
          setPassword(event.target.value);
          setSaidTooShort(false);
          edited();
        }}
      />

      {shown && (
        <p id={errorId} className="error-notice" role="alert">
          {shown}
        </p>
      )}

      <button
        type="submit"
        className="button button-primary"
        disabled={pending || name === "" || password === ""}
      >
        {registering ? "Create account" : "Log in"}
      </button>

      {registering && (
        <p className="login-hint">
          Registering keeps your scores: an existing player with the same name
          becomes yours.
        </p>
      )}

      {/* Outside the `enabled` gate: an admin who switched SSO off mid-flow
          still owes the browser coming back an explanation. */}
      {ssoError && (
        <p className="error-notice" role="alert">
          {ssoError}
        </p>
      )}

      {oidc?.enabled && (
        <>
          <div className="login-divider">or</div>
          {/* A plain link, not a fetch: the provider answers with a redirect to
              its own login page, which only a full navigation can follow. */}
          <a className="button login-sso" href="/api/v1/auth/oidc/login">
            Sign in with {oidc.display_name}
          </a>
        </>
      )}
    </form>
  );
}
