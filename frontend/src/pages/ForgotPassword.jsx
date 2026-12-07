import { useEffect, useState } from "react";
import { Link } from "react-router";

import { apiFetch } from "../api.js";

// Shows only the instruction that works today: a reset link when email is on, otherwise the Administrator.
export default function ForgotPassword() {
  const [options, setOptions] = useState({ state: "loading" }); // loading, ready or failed
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  async function load(signal) {
    setOptions({ state: "loading" });
    try {
      const data = await apiFetch("/api/auth/options", { signal });
      setOptions({ state: "ready", emailReset: Boolean(data?.email_reset_available) });
    } catch (caught) {
      if (caught.name === "AbortError") return;
      setOptions({ state: "failed" });
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (sending) return;
    setMessage("");
    if (!email.trim()) {
      setError("Enter your email address.");
      return;
    }
    setError("");
    setSending(true);
    try {
      // The server always answers the same way, so this page never says whether the address is registered.
      const data = await apiFetch("/api/auth/forgot-password", { method: "POST", body: { email: email.trim() } });
      setMessage(data?.message ?? "If that address belongs to an account, an email with a link is on its way.");
    } catch {
      setError("The request could not be sent. Please try again later.");
    } finally {
      setSending(false);
    }
  }

  if (options.state === "loading") return <p>Checking how password resets work...</p>;

  if (options.state === "failed") {
    return (
      <section>
        <h1>Forgot your password?</h1>
        <p className="error" role="alert">
          The server cannot be reached. Please try again later.
        </p>
        <button type="button" onClick={() => load()}>
          Try again
        </button>
      </section>
    );
  }

  if (!options.emailReset) {
    return (
      <section>
        <h1>Forgot your password?</h1>
        <p>
          Ask the Administrator for a temporary password. When you sign in with it, you will be asked to
          choose your own password.
        </p>
        <p>
          <Link to="/login">Back to sign in</Link>
        </p>
      </section>
    );
  }

  return (
    <section>
      <h1>Forgot your password?</h1>
      <p>
        Enter your email address and we will send you a link to choose a new password. The link works for one
        hour. You can also ask the Administrator for a temporary password.
      </p>
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="forgot-email">Email address</label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <button type="submit" disabled={sending}>
          {sending ? "Sending..." : "Send reset link"}
        </button>
      </form>
      <p>
        <Link to="/login">Back to sign in</Link>
      </p>
    </section>
  );
}