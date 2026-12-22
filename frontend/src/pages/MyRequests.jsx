import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { apiFetch } from "../api.js";
import { priorityLabel, statusLabel } from "../requestLabels.js";

const STATUSES = ["open", "in_progress", "fixed", "completed", "closed"];

// The person's own reports, newest first, with a filter by status (requirement FR16).
export default function MyRequests() {
  const [state, setState] = useState({ phase: "loading", requests: [], total: 0 }); // loading, ready or failed
  const [status, setStatus] = useState("all");

  const load = useCallback(async (signal) => {
    setState((current) => ({ ...current, phase: "loading" }));
    try {
      const data = await apiFetch("/api/requests/mine", { signal });
      setState({ phase: "ready", requests: data.requests, total: data.total });
    } catch (caught) {
      if (caught.name === "AbortError") return;
      setState({ phase: "failed", requests: [], total: 0 });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state.phase === "loading") return <p>Loading your reports...</p>;

  if (state.phase === "failed") {
    return (
      <section>
        <h1>My reports</h1>
        <p className="error" role="alert">
          The server cannot be reached. Please try again later.
        </p>
        <button type="button" onClick={() => load()}>
          Try again
        </button>
      </section>
    );
  }

  const shown = status === "all" ? state.requests : state.requests.filter((item) => item.status === status);

  return (
    <section>
      <h1>My reports</h1>
      {state.total === 0 ? (
        <p>
          You have not reported any faults yet. <Link to="/requests/new">Report a fault</Link>
        </p>
      ) : (
        <>
          <p className="hint">{state.total === 1 ? "1 report" : `${state.total} reports`}</p>
          {state.total > state.requests.length && (
            <p className="hint">{`Showing your latest ${state.requests.length} of ${state.total} reports.`}</p>
          )}
          <div className="field status-filter">
            <label htmlFor="status-filter">Show</label>
            <select id="status-filter" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All reports</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {statusLabel(value)}
                </option>
              ))}
            </select>
          </div>
          {shown.length === 0 ? (
            <p>No reports have this status.</p>
          ) : (
            <ul className="my-requests">
              {shown.map((item) => (
                <li key={item.request_id}>
                  <Link to={`/requests/${item.request_id}`}>
                    {item.first_photo_id ? (
                      <img
                        src={`/api/requests/${item.request_id}/photos/${item.first_photo_id}/thumbnail`}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      <span className="no-photo" aria-hidden="true" />
                    )}
                    <span className="my-request-body">
                      <span className="my-request-title">{item.title}</span>
                      <span className="my-request-meta">
                        <span>{`Request ${item.request_number}`}</span>
                        <span className="badge">{statusLabel(item.status)}</span>
                        <span className={`badge priority-${item.priority}`}>{`${priorityLabel(item.priority)} priority`}</span>
                        {item.edited && <span className="badge">Edited</span>}
                        {item.photo_count > 0 && (
                          <span>{item.photo_count === 1 ? "1 photo" : `${item.photo_count} photos`}</span>
                        )}
                        <span>{`Sent ${new Date(item.created_at).toLocaleDateString()}`}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}