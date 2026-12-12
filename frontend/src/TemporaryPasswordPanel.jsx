// Shows a temporary password once. There is deliberately no Copy button: a copied password stays on the
// clipboard and invites pasting it into a message. It lives only in the page's memory and is gone when the
// Administrator presses Done or leaves the page.
export default function TemporaryPasswordPanel({ result, onDone }) {
  return (
    <div className="reveal" aria-live="polite">
      <h2>Temporary password</h2>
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
      <button type="button" onClick={onDone}>
        Done
      </button>
    </div>
  );
}