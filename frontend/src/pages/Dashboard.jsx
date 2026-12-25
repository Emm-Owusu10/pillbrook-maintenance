import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { ApiError, apiFetch } from "../api.js";
import { priorityLabel, statusLabel } from "../requestLabels.js";

const STATUSES = ["open", "in_progress", "fixed", "completed", "closed"];
const PRIORITIES = ["high", "medium", "low"];
const SORTS = [
  ["newest", "Newest first"],
  ["oldest", "Oldest first"],
  ["priority", "Highest priority first"],
];
// The order here is the order of the request, so the same filters always make the same request.
const KEYS = ["q", "status", "priority", "sent_from", "sent_to", "sort", "page"];
const FILTER_KEYS = ["q", "status", "priority", "sent_from", "sent_to"];

function requestQuery(params) {
  const wanted = new URLSearchParams();
  for (const key of KEYS) {
    const value = params.get(key);
    if (value) wanted.set(key, value);
  }
  return wanted.toString();
}

// Everyone's reports for the Facility Manager and the Administrator (requirements FR17, FR18). The filters, the
// search, the sorting and the page all live in the address, so a view can be bookmarked and Back works.
export default function Dashboard() {
  const [params, setParams] = useSearchParams();
  const query = requestQuery(params);
  const text = params.get("q") ?? "";
  const requestedPage = Number(params.get("page")) || 1;
  const [searchText, setSearchText] = useState(text);
  const [state, setState] = useState({ phase: "loading", data: null, message: "" }); // loading, ready, refused, failed
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setSearchText(text);
  }, [text]);

  function change(updates, { resetPage = true, replace = false } = {}) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      const isDefault = (key === "sort" && value === "newest") || (key === "page" && Number(value) === 1);
      if (value && !isDefault) next.set(key, String(value));
      else next.delete(key);
    }
    if (resetPage && !("page" in updates)) next.delete("page");
    setParams(next, { replace });
  }

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, phase: "loading" }));
    (async () => {
      try {
        const data = await apiFetch(`/api/requests${query ? `?${query}` : ""}`, { signal: controller.signal });
        setState({ phase: "ready", data, message: "" });
        // A page past the end is shown as the last page; the address says so too.
        if (params.has("page") && data.page !== requestedPage) change({ page: data.page }, { resetPage: false, replace: true });
      } catch (caught) {
        if (caught.name === "AbortError") return;
        if (caught instanceof ApiError && caught.status === 422) {
          setState({
            phase: "refused",
            data: null,
            message: caught.problems[0]?.message ?? "Some of the filters were not understood.",
          });
        } else {
          setState({ phase: "failed", data: null, message: "" });
        }
      }
    })();
    return () => controller.abort();
  }, [query, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtering = FILTER_KEYS.some((key) => params.get(key));
  const data = state.data;

  function search(event) {
    event.preventDefault();
    change({ q: searchText.trim() });
  }

  return (
    <section>
      <h1>Dashboard</h1>
      <form className="dashboard-filters" role="search" aria-label="Find reports" onSubmit={search}>
        <div className="field">
          <label htmlFor="dash-search">Search</label>
          <input
            id="dash-search"
            type="text"
            autoComplete="off"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </div>
        <button type="submit">Search</button>
        <div className="field">
          <label htmlFor="dash-status">Status</label>
          <select id="dash-status" value={params.get("status") ?? ""} onChange={(event) => change({ status: event.target.value })}>
            <option value="">All</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dash-priority">Priority</label>
          <select
            id="dash-priority"
            value={params.get("priority") ?? ""}
            onChange={(event) => change({ priority: event.target.value })}
          >
            <option value="">All</option>
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {priorityLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dash-from">Sent from</label>
          <input
            id="dash-from"
            type="date"
            value={params.get("sent_from") ?? ""}
            onChange={(event) => change({ sent_from: event.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="dash-to">Sent to</label>
          <input
            id="dash-to"
            type="date"
            value={params.get("sent_to") ?? ""}
            onChange={(event) => change({ sent_to: event.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="dash-sort">Sort</label>
          <select id="dash-sort" value={params.get("sort") ?? "newest"} onChange={(event) => change({ sort: event.target.value })}>
            {SORTS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {filtering && (
          <button type="button" className="secondary" onClick={() => setParams(new URLSearchParams(params.get("sort") ? { sort: params.get("sort") } : {}))}>
            Clear filters
          </button>
        )}
      </form>

      {state.phase === "refused" && (
        <p className="error" role="alert">
          {state.message}
        </p>
      )}
      {state.phase === "failed" && (
        <div>
          <p className="error" role="alert">
            The server cannot be reached. Please try again later.
          </p>
          <button type="button" onClick={() => setAttempt((count) => count + 1)}>
            Try again
          </button>
        </div>
      )}
      {state.phase === "loading" && !data && <p>Loading the reports...</p>}

      {data && (
        <div aria-busy={state.phase === "loading"}>
          {data.total === 0 ? (
            <p>{filtering ? "No reports match these filters." : "No reports have been sent yet."}</p>
          ) : (
            <>
              <p className="hint" role="status">
                {data.total === 1
                  ? "1 report"
                  : `Showing ${(data.page - 1) * data.page_size + 1} to ${(data.page - 1) * data.page_size + data.requests.length} of ${data.total} reports`}
              </p>
              <table className="dashboard-table">
                <thead>
                  <tr>
                    <th scope="col">Report</th>
                    <th scope="col">Priority</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reported by</th>
                    <th scope="col">Where</th>
                    <th scope="col">Sent</th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.requests.map((item) => (
                    <tr key={item.request_id}>
                      <th scope="row">
                        <span className="report-cell">
                          {item.first_photo_id ? (
                            <img
                              src={`/api/requests/${item.request_id}/photos/${item.first_photo_id}/thumbnail`}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <span className="no-photo" aria-hidden="true" />
                          )}
                          <span>
                            <Link to={`/requests/${item.request_id}`}>{item.title}</Link>
                            <span className="request-number">{`Request ${item.request_number}`}</span>
                          </span>
                        </span>
                      </th>
                      <td data-label="Priority">
                        <span className={`badge priority-${item.priority}`}>{priorityLabel(item.priority)}</span>
                      </td>
                      <td data-label="Status">
                        <span className="badge">{statusLabel(item.status)}</span>
                      </td>
                      <td data-label="Reported by">{item.reporter_name}</td>
                      <td data-label="Where">{item.location}</td>
                      <td data-label="Sent">{new Date(item.created_at).toLocaleDateString()}</td>
                      <td data-label="Details">
                        {item.photo_count > 0 && (
                          <span>{item.photo_count === 1 ? "1 photo" : `${item.photo_count} photos`}</span>
                        )}
                        {item.edited && <span className="badge">Edited</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.pages > 1 && (
                <nav className="pager" aria-label="Pages of reports">
                  <button
                    type="button"
                    className="secondary"
                    disabled={data.page <= 1}
                    onClick={() => change({ page: data.page - 1 }, { resetPage: false })}
                  >
                    Previous
                  </button>
                  <span>{`Page ${data.page} of ${data.pages}`}</span>
                  <button
                    type="button"
                    className="secondary"
                    disabled={data.page >= data.pages}
                    onClick={() => change({ page: data.page + 1 }, { resetPage: false })}
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}