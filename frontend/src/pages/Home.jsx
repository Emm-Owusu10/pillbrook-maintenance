import { Link, useLocation } from "react-router";

import { useAuth } from "../auth.jsx";
import { roleLabel } from "../roles.js";
import SessionGate from "../SessionGate.jsx";
import Landing from "./Landing.jsx";

export default function Home() {
  const { status } = useAuth();
  // The landing page for a signed-out visitor fills the width of the screen. Every other state
  // (checking, server unreachable, signed in) sits in the normal page container.
  const landing = status === "signedOut";
  return (
    <main className={landing ? undefined : "page"}>
      <SessionGate>
        <HomeContent />
      </SessionGate>
    </main>
  );
}

function HomeContent() {
  const { status, user, can } = useAuth();
  const location = useLocation();
  const notice = location.state?.notice; // for example "Your password has been changed."

  if (status === "signedIn") {
    return (
      <section>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <h1>Welcome, {user.name}</h1>
        <p>You are signed in as {roleLabel(user.role)}.</p>
        {can("view_all_requests") && (
          <p>
            <Link className="cta cta-primary" to="/dashboard">
              Open the dashboard
            </Link>
          </p>
        )}
        {can("submit_request") && (
          <p>
            <Link className="cta cta-primary" to="/requests/new">
              Report a fault
            </Link>
          </p>
        )}
        {can("view_own_requests") && (
          <p>
            <Link to="/my-requests">My reports</Link> shows what you have reported and where each report stands.
          </p>
        )}
      </section>
    );
  }

  return <Landing />;
}