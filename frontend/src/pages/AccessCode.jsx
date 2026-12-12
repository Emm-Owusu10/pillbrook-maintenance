import { useState } from "react";

import { ApiError, apiFetch } from "../api.js";
import { useAuth } from "../auth.jsx";
import ConfirmPanel from "../ConfirmPanel.jsx";

function messageFor(error) {
  if (error instanceof ApiError) return error.problems[0]?.message ?? "That did not work. Please try again.";
  return "The server cannot be reached. Please try again later.";
}

// The farm access code. It is hidden until Show is pressed (each look is recorded in the audit log) and is
// gone from the screen again on Hide or when the page is left. Only the Administrator may change it.
export default function AccessCode() {
  const { can } = useAuth();
  const canChange = can("change_access_code");
  const [info, setInfo] = useState(null); // nothing until the code is asked for
  const [mode, setMode] = useState("idle"); // idle, confirm or typing
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [notice, setNotice] = useState("");

  async function show() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setInfo(await apiFetch("/api/farm/access-code"));
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setBusy(false);
    }
  }

  async function change(body, message) {
    setBusy(true);
    setError("");
    setFieldError("");
    try {
      setInfo(await apiFetch("/api/farm/access-code", { method: "PUT", body }));
      setNotice(message);
      setMode("idle");
      setTyped("");
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        setFieldError(caught.problems[0]?.message ?? "That code cannot be used.");
      } else {
        setError(messageFor(caught));
      }
    } finally {
      setBusy(false);
    }
  }

  function handleSave(event) {
    event.preventDefault();
    if (busy) return;
    if (!typed.trim()) {
      setFieldError("Type the new code, or choose Make a new code.");
      return;
    }
    change({ code: typed.trim() }, "The new code has been saved. The old code no longer works.");
  }

  return (
    <section>
      <h1>Farm access code</h1>
      <p>
        People on the farm need this code to create an account. Share it only with people who work on the farm.
      </p>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {info === null && (
        <div>
          <button type="button" onClick={show} disabled={busy}>
            {busy ? "Loading..." : "Show code"}
          </button>
          <p className="hint">Showing the code is recorded in the audit log, so it shows who looked.</p>
        </div>
      )}

      {info?.state === "set" && (
        <div>
          <p className="code-panel" data-testid="access-code">
            {info.access_code}
          </p>
          <p>Last changed {new Date(info.updated_at).toLocaleString()}.</p>
          <button type="button" className="secondary" onClick={() => setInfo(null)}>
            Hide code
          </button>
        </div>
      )}

      {info?.state === "not_set" && (
        <p className="warning">No code has been set yet. Nobody can create an account until one is set.</p>
      )}

      {info?.state === "unreadable" && (
        <p className="warning">
          The stored code can no longer be read, because the server's secret key was changed. Nobody can create
          an account until a new code is made.
        </p>
      )}

      {canChange ? (
        <div>
          <h2>Change the code</h2>
          {mode === "idle" && (
            <div className="row-actions">
              <button type="button" onClick={() => setMode("confirm")}>
                Make a new code
              </button>
              <button type="button" className="secondary" onClick={() => setMode("typing")}>
                Type my own code
              </button>
            </div>
          )}
          {mode === "confirm" && (
            <ConfirmPanel
              title="Make a new code?"
              confirmLabel="Yes, make a new code"
              working={busy}
              onConfirm={() => change({}, "A new code has been made. The old code no longer works.")}
              onCancel={() => setMode("idle")}
            >
              <p>The current code stops working at once. People who already have an account are not affected.</p>
            </ConfirmPanel>
          )}
          {mode === "typing" && (
            <form onSubmit={handleSave} noValidate>
              <div className="field">
                <label htmlFor="new-code">New access code</label>
                <p id="new-code-hint" className="hint">
                  10 to 32 letters or digits. Dashes and spaces are ignored. The current code stops working as soon
                  as you save.
                </p>
                <input
                  id="new-code"
                  name="code"
                  type="text"
                  className="code-input"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-describedby="new-code-hint"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value.toUpperCase())}
                />
                {fieldError && (
                  <p className="error" role="alert">
                    {fieldError}
                  </p>
                )}
              </div>
              <div className="row-actions">
                <button type="submit" disabled={busy}>
                  {busy ? "Saving..." : "Save code"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setMode("idle");
                    setTyped("");
                    setFieldError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <p className="hint">Only the Administrator can change the code.</p>
      )}
    </section>
  );
}