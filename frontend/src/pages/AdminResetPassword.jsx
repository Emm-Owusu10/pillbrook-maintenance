import { useRef, useState } from "react";

import { ApiError, apiFetch } from "../api.js";

// For the Administrator: gives a person a one-time temporary password. It is shown once, here, and is
// gone from the screen when the Administrator presses Done or leaves the page.
export default function AdminResetPassword() {
  const emailRef = useRef(null);
  const [email, setEmail] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (working) return;
    if (!email.trim()) {
      setError("Enter the person's email address.");
      return;
    }
    setError("");
    setWorking(true);
    try {
      setResult(await apiFetch("/api/admin/users/reset-password", { method: "POST", body: { email: email.trim() } }));
      setEmail("");
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.problems[0]?.message ?? "The password could not be reset.");
      } else {
        setError("The server cannot be reached. Please try again later.");
      }
    } finally {
      setWorking(false);
    }
  }

  function handleDone() {
    setResult(null);
    setError("");
    setTimeout(() => emailRef.current?.focus(), 0);
  }

  if (result) {
    return (
      <section aria-live="polite">
        <h1>Temporary password</h1>
        <p>
          For <strong>{result.name}</strong> ({result.email})
        </p>
        <p className="temp-code" data-testid="temporary-password">
          {result.temporary_password}
        </p>
        <p>Valid until {new Date(result.expires_at).toLocaleString()}.</p>
        <p className="warning">
          This password is shown only once. Read it to {result.name} in person, or write it down for them. Do not
          send it in a message or an email.
        </p>
        <p>
          Everything {result.name} was signed in to has ended. When they sign in with this password, they will be
          asked to choose their own.
        </p>
        <button type="button" onClick={handleDone}>
          Done
        </button>
      </section>
    );
  }

  return (
    <section>
      <h1>Reset a password</h1>
      <p>
        For someone who has forgotten their password. You will be given a temporary password to pass on in
        person.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="reset-email">Person's email address</label>
          <input
            id="reset-email"
            name="email"
            ref={emailRef}
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <button type="submit" disabled={working}>
          {working ? "Creating..." : "Create temporary password"}
        </button>
      </form>
    </section>
  );
}