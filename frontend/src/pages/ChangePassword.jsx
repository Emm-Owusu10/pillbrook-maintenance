import { useRef, useState } from "react";
import { useNavigate } from "react-router";

import { ApiError, apiFetch } from "../api.js";
import { useAuth } from "../auth.jsx";
import PasswordRules from "../PasswordRules.jsx";

// The server's own words for a wrong current password, so the message can sit next to that field.
const WRONG_CURRENT = "The current password is not correct.";

// Turns what the server said into text for the right place on the form.
function explain(error) {
  if (!(error instanceof ApiError)) {
    return { general: "The server cannot be reached. Please try again later." };
  }
  const first = error.problems[0]?.message;
  if (error.status === 422) {
    const messages = error.problems.map((problem) => problem.message);
    return messages.length ? { newPassword: messages } : { general: "Check the passwords you entered." };
  }
  if (error.status === 403 && first === WRONG_CURRENT) return { current: [first] };
  if (error.status === 403 || error.status === 429) return { general: first ?? "The password could not be changed." };
  return { general: "Something went wrong. Please try again." };
}

// `forced` is true for someone who signed in with a temporary password: nothing else is open to them.
export default function ChangePassword({ forced = false }) {
  const { markPasswordChanged } = useAuth();
  const navigate = useNavigate();
  const currentRef = useRef(null);
  const newRef = useRef(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [problem, setProblem] = useState({});
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setProblem({});
    if (!current || !next) {
      setProblem({ general: "Enter your current password and the new one." });
      return;
    }
    if (next !== repeat) {
      setProblem({ repeat: ["The two new passwords do not match."] });
      return;
    }
    setSubmitting(true);
    try {
      // Passwords are sent exactly as typed: they are never trimmed or changed.
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: { current_password: current, new_password: next },
      });
    } catch (caught) {
      const explained = explain(caught);
      setProblem(explained);
      if (explained.current) {
        setCurrent("");
        currentRef.current?.focus();
      } else if (explained.newPassword) {
        // Only the box that was refused is emptied.
        setNext("");
        setRepeat("");
        newRef.current?.focus();
      }
      setSubmitting(false);
      return;
    }
    markPasswordChanged();
    navigate("/", { replace: true, state: { notice: "Your password has been changed." } });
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
      <h1>{forced ? "Choose your own password" : "Change password"}</h1>
      {forced && <p>You signed in with a temporary password. Choose your own password to continue.</p>}
      {problem.general && (
        <p className="error" role="alert">
          {problem.general}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="current-password">{forced ? "Temporary password" : "Current password"}</label>
          <input
            id="current-password"
            name="current_password"
            ref={currentRef}
            type={type}
            autoComplete={forced ? "off" : "current-password"}
            autoCapitalize="none"
            spellCheck={false}
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          {errorsFor("current")}
        </div>
        <div className="field">
          <label htmlFor="new-password">New password</label>
          <PasswordRules />
          <input
            id="new-password"
            name="new_password"
            ref={newRef}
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
          {submitting ? "Changing password..." : "Change password"}
        </button>
      </form>
    </section>
  );
}