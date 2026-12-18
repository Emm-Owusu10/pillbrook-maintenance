import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { apiFetch } from "../api.js";
import { priorityLabel } from "../requestLabels.js";
import { announceNotificationsChanged } from "../useUnreadCount.js";

const LIST_LIMIT = 50; // the server shows the latest fifty

// The person's own notifications, newest first. Pressing one opens the report and marks it read.
export default function Notifications() {
  const [state, setState] = useState({ phase: "loading", items: [], unread: 0 }); // loading, ready or failed
  const [error, setError] = useState("");

  const load = useCallback(async (signal) => {
    setState((current) => ({ ...current, phase: "loading" }));
    try {
      const data = await apiFetch("/api/notifications", { signal });
      setState({ phase: "ready", items: data.notifications, unread: data.unread_count });
    } catch (caught) {
      if (caught.name === "AbortError") return;
      setState({ phase: "failed", items: [], unread: 0 });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function markAllRead() {
    setError("");
    try {
      await apiFetch("/api/notifications/read-all", { method: "POST" });
      setState((current) => ({ ...current, items: current.items.map((item) => ({ ...item, read: true })), unread: 0 }));
      announceNotificationsChanged();
    } catch {
      setError("Could not mark them as read. Please try again.");
    }
  }

  // Marking it read must never get in the way of opening the report, so it runs alongside the navigation.
  function opened(item) {
    if (item.read) return;
    apiFetch(`/api/notifications/${item.notification_id}/read`, { method: "POST" })
      .then(announceNotificationsChanged)
      .catch(() => {});
  }

  if (state.phase === "loading") return <p>Loading your notifications...</p>;

  if (state.phase === "failed") {
    return (
      <section>
        <h1>Notifications</h1>
        <p className="error" role="alert">
          The server cannot be reached. Please try again later.
        </p>
        <button type="button" onClick={() => load()}>
          Try again
        </button>
      </section>
    );
  }

  return (
    <section>
      <h1>Notifications</h1>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {state.items.length === 0 ? (
        <p>No notifications yet.</p>
      ) : (
        <>
          <p className="hint">{state.unread === 1 ? "1 unread" : `${state.unread} unread`}</p>
          <button type="button" className="secondary" onClick={markAllRead} disabled={state.unread === 0}>
            Mark all as read
          </button>
          <ul className="notification-list">
            {state.items.map((item) => (
              <li key={item.notification_id} className={item.read ? "notification" : "notification unread"}>
                <Link to={`/requests/${item.request.request_id}`} onClick={() => opened(item)}>
                  <span className="notification-message">{item.message}</span>
                  <span className="notification-meta">
                    {!item.read && <span className="badge new">New</span>}
                    <span className={`badge priority-${item.request.priority}`}>
                      {priorityLabel(item.request.priority)} priority
                    </span>
                    <span>Request {item.request.request_number}</span>
                    <span>{new Date(item.created_at).toLocaleString()}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {state.items.length >= LIST_LIMIT && <p className="hint">Showing your latest {LIST_LIMIT} notifications.</p>}
        </>
      )}
    </section>
  );
}