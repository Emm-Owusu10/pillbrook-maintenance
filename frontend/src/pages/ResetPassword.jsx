import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { ApiError, apiFetch } from "../api.js";
import PasswordRules from "../PasswordRules.jsx";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;

function readToken(hash) {
  const value = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return value && TOKEN_PATTERN.test(value) ? value : "";
}

// Opened from the link in a reset email. The one-time code is read from the part after "#",
// taken out of the address bar at once, kept only in memory, and sent once with the new password.
export default function ResetPassword() {
  const location = useLocation();
  const navigate = useNavigate();
  const token = useRef(readToken(location.hash)).current;
  const passwordRef = useRef(null);
  const [state, setState] = useState(token ? "form" : "missing"); // form, missing or invalid
  const [invalidMessage, setInvalidMessage] = useState("This link is not valid or has expired.");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [problem, setProblem] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (token) navigate(location.pathname, { replace: true }); // drops the code from the address bar and the history
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setProblem({});
    if (!next) {
      setProblem({ general: "Enter the new password." });
      return;
    }
    if (next !== repeat) {
      setProblem({ repeat: ["The two passwords do not match."] });
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch("/api/auth/reset-password", { method: "POST", body: { token, new_password: next } });
    } catch (caught) {
      setSubmitting(false);
      if (caught instanceof ApiError && caught.status === 400) {
        setInvalidMessage(caught.problems[0]?.message ?? "This link is not valid or has expired.");
        setState("invalid");
      } else if (caught instanceof ApiError && caught.status === 422) {
        // The link is not used up by a refused password, so the person can try again.
        setProblem({ newPassword: caught.problems.map((item) => item.message) });
        setNext("");
        setRepeat("");
        passwordRef.current?.focus();
      } else {
        setProblem({
          general:
            caught instanceof ApiError
              ? "Something went wrong. Please try again."
              : "The server cannot be reached. Please try again later.",
        });
      }
      return;
    }
    navigate("/login", { replace: true, state: { notice: "Your password has been changed. You can now sign in." } });
  }

  if (state !== "form") {
    return (
      <section>
        <h1>{state === "invalid" ? "This link is not valid" : "Reset your password"}</h1>
        {state === "invalid" ? (
          <p className="error" role="alert">
            {invalidMessage}
          </p>
        ) : (
          <p>Open the link in the email we sent you. If you cannot find it, ask for a new one.</p>
        )}
        <p>
          <Link to="/forgot-password">Ask for a new link</Link>
        </p>
      </section>
    );
  }

  const errorsFor = (key) =>
    (problem[key] ?? []).map((message) => (
      <p key={message} className="error" role="alert">
        {message}
      </p>
    ));
  const type = showPasswords ? "text" : "password";

  return (
    <section>
      <h1>Choose a new password</h1>
      {problem.general && (
        <p className="error" role="alert">
          {problem.general}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="new-password">New password</label>
          <PasswordRules />
          <input
            id="new-password"
            name="new_password"
            ref={passwordRef}
            type={type}
            autoComplete="new-password"
            aria-describedby="password-rules"
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
          {errorsFor("newPassword")}
        </div>
        <div className="field">
          <label htmlFor="repeat-password">Repeat the new password</label>
          <input
            id="repeat-password"
            name="repeat_password"
            type={type}
            autoComplete="new-password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
          />
          {errorsFor("repeat")}
        </div>
        <div className="field checkbox">
          <input
            id="show-passwords"
            type="checkbox"
            checked={showPasswords}
            onChange={(event) => setShowPasswords(event.target.checked)}
          />
          <label htmlFor="show-passwords">Show passwords</label>
        </div>
        <button type="submit" disabled={submitting}>
          {submitting ? "Saving..." : "Save new password"}
        </button>
      </form>
    </section>
  );
}