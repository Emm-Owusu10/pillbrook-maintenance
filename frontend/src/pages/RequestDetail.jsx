import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router";

import { ApiError, apiFetch } from "../api.js";
import { priorityLabel, statusLabel } from "../requestLabels.js";

// One report. Someone else's report and one that does not exist look the same to the server, and to this page.
export default function RequestDetail() {
  const { requestId } = useParams();
  const location = useLocation();
  const notice = location.state?.notice; // for example "Your report was sent."
  const [state, setState] = useState({ phase: "loading", request: null }); // loading, ready, missing or failed

  const load = useCallback(
    async (signal) => {
      setState({ phase: "loading", request: null });
      try {
        const request = await apiFetch(`/api/requests/${requestId}`, { signal });
        setState({ phase: "ready", request });
      } catch (caught) {
        if (caught.name === "AbortError") return;
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 422)) {
          setState({ phase: "missing", request: null });
        } else {
          setState({ phase: "failed", request: null });
        }
      }
    },
    [requestId],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state.phase === "loading") return <p>Loading the report...</p>;

  if (state.phase === "failed") {
    return (
      <section>
        <h1>Report</h1>
        <p className="error" role="alert">
          The server cannot be reached. Please try again later.
        </p>
        <button type="button" onClick={() => load()}>
          Try again
        </button>
      </section>
    );
  }

  if (state.phase === "missing") {
    return (
      <section>
        <h1>Request not found</h1>
        <p>There is no such request.</p>
        <p>
          <Link to="/">Go to the home page</Link>
        </p>
      </section>
    );
  }

  const { request } = state;
  return (
    <section>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <h1>Request {request.request_number}</h1>
      <p>
        <span className="badge">{statusLabel(request.status)}</span>
        <span className={`badge priority-${request.priority}`}>{priorityLabel(request.priority)} priority</span>
      </p>
      <h2>{request.title}</h2>
      <p className="description">{request.description}</p>
      <dl className="details">
        <dt>Where</dt>
        <dd>{request.location}</dd>
        <dt>Reported by</dt>
        <dd>{request.reporter.name}</dd>
        <dt>Sent</dt>
        <dd>{new Date(request.created_at).toLocaleString()}</dd>
      </dl>
      <p>
        <Link to="/requests/new">Report another fault</Link>
      </p>
    </section>
  );
}