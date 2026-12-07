// The password rules, shown above any box where a new password is chosen.
export default function PasswordRules({ id = "password-rules" }) {
  return (
    <ul id={id} className="rules">
      <li>At least 15 characters. A sentence of unrelated words works well.</li>
      <li>Do not use your name, your email name or "pillbrook".</li>
      <li>Do not use a common password.</li>
    </ul>
  );
}