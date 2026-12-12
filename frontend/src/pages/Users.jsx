import { useCallback, useEffect, useState } from "react";

import { ApiError, apiFetch } from "../api.js";
import { useAuth } from "../auth.jsx";
import ConfirmPanel from "../ConfirmPanel.jsx";
import { roleLabel } from "../roles.js";
import TemporaryPasswordPanel from "../TemporaryPasswordPanel.jsx";

const ROLES = ["user", "manager", "admin"];

function messageFor(error) {
  if (error instanceof ApiError) return error.problems[0]?.message ?? "That did not work. Please try again.";
  return "The server cannot be reached. Please try again later.";
}

function giveFocusBack(element) {
  if (element?.isConnected) element.focus();
}

// For the Administrator: everyone on the system, with search and filters, and the things that can be done
// to an account. Every change asks "Are you sure?" inside the page first, except reactivating.
export default function Users() {
  const { user: me } = useAuth();
  const [filters, setFilters] = useState({ q: "", role: "", status: "all" });
  const [searchText, setSearchText] = useState("");
  const [list, setList] = useState({ phase: "loading", users: [], total: 0 }); // loading, ready or failed
  const [pending, setPending] = useState(null); // the confirmation that is open, if any
  const [revealed, setRevealed] = useState(null); // a temporary password being shown, if any
  const [notice, setNotice] = useState("");
  const [pageError, setPageError] = useState("");

  const load = useCallback(
    async (signal) => {
      setList((current) => ({ ...current, phase: "loading" }));
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.role) params.set("role", filters.role);
      if (filters.status !== "all") params.set("status", filters.status);
      const query = params.toString();
      try {
        const data = await apiFetch(`/api/admin/users${query ? `?${query}` : ""}`, { signal });
        setList({ phase: "ready", users: data.users, total: data.total });
      } catch (caught) {
        if (caught.name === "AbortError") return;
        setList({ phase: "failed", users: [], total: 0 });
      }
    },
    [filters],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function changeFilters(next) {
    setPending(null);
    setRevealed(null);
    setNotice("");
    setPageError("");
    setFilters((current) => ({ ...current, ...next }));
  }

  function handleSearch(event) {
    event.preventDefault();
    changeFilters({ q: searchText.trim() });
  }

  function replaceRow(updated) {
    setList((current) => ({
      ...current,
      users: current.users.map((person) => (person.user_id === updated.user_id ? updated : person)),
    }));
  }

  function open(next) {
    setRevealed(null);
    setNotice("");
    setPageError("");
    setPending(next);
  }

  function cancel() {
    const trigger = pending?.trigger;
    setPending(null);
    giveFocusBack(trigger);
  }

  async function confirm() {
    const { type, user, role, trigger } = pending;
    setPending({ ...pending, working: true, error: "" });
    try {
      if (type === "role") {
        const updated = await apiFetch(`/api/admin/users/${user.user_id}/role`, { method: "PUT", body: { role } });
        replaceRow(updated);
        setNotice(`${updated.name} now has the role ${roleLabel(updated.role)}.`);
      } else if (type === "deactivate") {
        const updated = await apiFetch(`/api/admin/users/${user.user_id}/deactivate`, { method: "POST" });
        replaceRow(updated);
        setNotice(`${updated.name} has been deactivated.`);
      } else {
        const data = await apiFetch("/api/admin/users/reset-password", { method: "POST", body: { email: user.email } });
        setRevealed({ userId: user.user_id, data });
      }
    } catch (caught) {
      setPending({ ...pending, working: false, error: messageFor(caught) });
      return;
    }
    setPending(null);
    giveFocusBack(trigger);
  }

  async function reactivate(user, trigger) {
    setRevealed(null);
    setNotice("");
    setPageError("");
    setPending(null);
    try {
      const updated = await apiFetch(`/api/admin/users/${user.user_id}/reactivate`, { method: "POST" });
      replaceRow(updated);
      setNotice(`${updated.name} has been reactivated.`);
      giveFocusBack(trigger);
    } catch (caught) {
      setPageError(messageFor(caught));
    }
  }

  function renderConfirm(person) {
    if (!pending || pending.user.user_id !== person.user_id) return null;
    const common = { onCancel: cancel, onConfirm: confirm, working: pending.working, error: pending.error };
    if (pending.type === "role") {
      return (
        <ConfirmPanel title={`Change ${person.name}'s role?`} confirmLabel="Yes, change role" {...common}>
          <p>
            {person.name} will change from {roleLabel(person.role)} to {roleLabel(pending.role)}. It applies from
            their next action.
          </p>
        </ConfirmPanel>
      );
    }
    if (pending.type === "deactivate") {
      return (
        <ConfirmPanel title={`Deactivate ${person.name}?`} confirmLabel="Yes, deactivate" danger {...common}>
          <p>
            {person.name} will be signed out everywhere and cannot sign in until you reactivate them. Nothing is
            deleted.
          </p>
        </ConfirmPanel>
      );
    }
    return (
      <ConfirmPanel
        title={`Create a temporary password for ${person.name}?`}
        confirmLabel="Yes, create password"
        {...common}
      >
        <p>Everything {person.name} is signed in to will end, and their current password will stop working.</p>
      </ConfirmPanel>
    );
  }

  const count = list.total === 1 ? "1 person" : `${list.total} people`;

  return (
    <section>
      <h1>Users</h1>
      <form className="filters" onSubmit={handleSearch} role="search">
        <div className="field">
          <label htmlFor="user-search">Search by name or email</label>
          <input
            id="user-search"
            name="q"
            type="text"
            autoComplete="off"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="role-filter">Role</label>
          <select id="role-filter" value={filters.role} onChange={(event) => changeFilters({ role: event.target.value })}>
            <option value="">Everyone</option>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {roleLabel(role)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="status-filter">Status</label>
          <select
            id="status-filter"
            value={filters.status}
            onChange={(event) => changeFilters({ status: event.target.value })}
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Deactivated</option>
          </select>
        </div>
        <button type="submit">Search</button>
      </form>

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {pageError && (
        <p className="error" role="alert">
          {pageError}
        </p>
      )}

      {list.phase === "loading" && <p>Loading people...</p>}

      {list.phase === "failed" && (
        <div>
          <p className="error" role="alert">
            The server cannot be reached. Please try again later.
          </p>
          <button type="button" onClick={() => load()}>
            Try again
          </button>
        </div>
      )}

      {list.phase === "ready" && list.users.length === 0 && <p>No one matches these filters.</p>}

      {list.phase === "ready" && list.users.length > 0 && (
        <>
          <p className="hint">{count}</p>
          <table className="users-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.users.map((person) => {
                const isMe = person.user_id === me.user_id;
                const roleShown = pending?.type === "role" && pending.user.user_id === person.user_id ? pending.role : person.role;
                return (
                  <tr key={person.user_id}>
                    <th scope="row">
                      {person.name}
                      {isMe && <span className="badge you">You</span>}
                    </th>
                    <td data-label="Email">{person.email}</td>
                    <td data-label="Role">
                      {isMe ? (
                        roleLabel(person.role)
                      ) : (
                        <select
                          aria-label={`Role for ${person.name}`}
                          value={roleShown}
                          onChange={(event) => {
                            const role = event.target.value;
                            if (role === person.role) setPending(null);
                            else open({ type: "role", user: person, role, trigger: event.target });
                          }}
                        >
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {roleLabel(role)}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td data-label="Status">
                      <span className={person.is_active ? "badge" : "badge off"}>
                        {person.is_active ? "Active" : "Deactivated"}
                      </span>
                      {!person.email_verified && <span className="badge warn">Email not confirmed</span>}
                      {person.must_change_password && <span className="badge warn">Temporary password pending</span>}
                    </td>
                    <td data-label="Actions">
                      {isMe ? (
                        <span className="hint">This is you</span>
                      ) : (
                        <div className="row-actions">
                          {person.is_active && (
                            <button
                              type="button"
                              className="secondary"
                              onClick={(event) => open({ type: "reset", user: person, trigger: event.currentTarget })}
                            >
                              Reset password
                            </button>
                          )}
                          {person.is_active ? (
                            <button
                              type="button"
                              className="secondary"
                              onClick={(event) => open({ type: "deactivate", user: person, trigger: event.currentTarget })}
                            >
                              Deactivate
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="secondary"
                              onClick={(event) => reactivate(person, event.currentTarget)}
                            >
                              Reactivate
                            </button>
                          )}
                        </div>
                      )}
                      {renderConfirm(person)}
                      {revealed?.userId === person.user_id && (
                        <TemporaryPasswordPanel result={revealed.data} onDone={() => setRevealed(null)} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}