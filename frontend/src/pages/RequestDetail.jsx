import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";

import { ApiError, apiFetch } from "../api.js";
import { useAuth } from "../auth.jsx";
import ConfirmPanel from "../ConfirmPanel.jsx";
import EditReportForm from "../EditReportForm.jsx";
import { checkPhotoFile, PHOTO_LIMITS } from "../photoRules.js";
import { priorityLabel, statusLabel } from "../requestLabels.js";

const WINDOW_MS = PHOTO_LIMITS.windowMinutes * 60 * 1000;
const FIELD_LABELS = { title: "Title", description: "Description", location: "Where", priority: "Priority" };

const shownValue = (field, value) => (field === "priority" ? priorityLabel(value) : value);
const clock = (date) => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function messageFor(error) {
  if (error instanceof ApiError) return error.problems[0]?.message ?? "That did not work. Please try again.";
  return "The server cannot be reached. Please try again later.";
}

// One report. Someone else's report and one that does not exist look the same to the server, and to this page.
export default function RequestDetail() {
  const { requestId } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const notice = location.state?.notice; // for example "Your report was sent."
  const photoProblems = location.state?.problems ?? []; // photos that could not be added when the report was sent
  const [state, setState] = useState({ phase: "loading", request: null }); // loading, ready, missing or failed
  const [editing, setEditing] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [removing, setRemoving] = useState(null); // { photo, working, error } while a removal is being confirmed
  const chooser = useRef(null);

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

  function changePhotos(update) {
    setState((current) => ({
      ...current,
      request: { ...current.request, photos: update(current.request.photos ?? []) },
    }));
  }

  function saved(updated) {
    setState({ phase: "ready", request: updated });
    setEditing(false);
    setSavedNotice("Your changes were saved.");
  }

  async function addPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const problem = checkPhotoFile(file);
    if (problem) {
      setPhotoError(problem);
      return;
    }
    setBusy(true);
    setPhotoError("");
    try {
      const created = await apiFetch(`/api/requests/${requestId}/photos`, { method: "POST", body: file });
      changePhotos((list) => [...list, created].sort((a, b) => a.slot - b.slot));
    } catch (caught) {
      setPhotoError(messageFor(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemoval() {
    const { photo } = removing;
    setRemoving({ photo, working: true, error: "" });
    try {
      await apiFetch(`/api/requests/${requestId}/photos/${photo.photo_id}`, { method: "DELETE" });
      changePhotos((list) => list.filter((item) => item.photo_id !== photo.photo_id));
      setRemoving(null);
    } catch (caught) {
      setRemoving({ photo, working: false, error: messageFor(caught) });
    }
  }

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
  const photos = request.photos ?? [];
  const edits = request.edits ?? [];
  const closesAt = new Date(new Date(request.created_at).getTime() + WINDOW_MS);
  // The person who sent the report may change it (and its photos) for fifteen minutes, until work on it starts.
  const canChange =
    user?.user_id === request.reporter.user_id && Date.now() <= closesAt.getTime() && request.status === "open";
  const photoAddress = (photo, thumbnail) =>
    `/api/requests/${request.request_id}/photos/${photo.photo_id}${thumbnail ? "/thumbnail" : ""}`;
  const shownNotice = savedNotice || notice;

  return (
    <section>
      {shownNotice && (
        <p className="notice" role="status">
          {shownNotice}
        </p>
      )}
      {photoProblems.map((problem) => (
        <p key={problem} className="warning" role="alert">
          {`${problem} You can add it again below for ${PHOTO_LIMITS.windowMinutes} minutes after sending the report.`}
        </p>
      ))}
      <h1>Request {request.request_number}</h1>
      <p>
        <span className="badge">{statusLabel(request.status)}</span>
        <span className={`badge priority-${request.priority}`}>{priorityLabel(request.priority)} priority</span>
        {request.edited_at && <span className="badge">Edited</span>}
      </p>

      {editing ? (
        <EditReportForm request={request} closesAt={closesAt} onSaved={saved} onCancel={() => setEditing(false)} />
      ) : (
        <>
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
          {request.edited_at && (
            <p className="hint">{`Last changed ${new Date(request.edited_at).toLocaleString()}.`}</p>
          )}
          {canChange && (
            <p>
              <button type="button" className="secondary" onClick={() => setEditing(true)}>
                Edit this report
              </button>
              <span className="hint">{` You can change this report until ${clock(closesAt)}.`}</span>
            </p>
          )}
        </>
      )}

      <section aria-labelledby="photos-heading" className="photos">
        <h2 id="photos-heading">Photos</h2>
        {photos.length === 0 && <p>{canChange ? "No photos yet." : "No photos."}</p>}
        {photos.length > 0 && (
          <ul className="photo-grid">
            {photos.map((photo) => (
              <li key={photo.photo_id}>
                <a
                  href={photoAddress(photo, false)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open photo ${photo.slot} full size`}
                >
                  <img
                    src={photoAddress(photo, true)}
                    alt={`Photo ${photo.slot} of Request ${request.request_number}`}
                    loading="lazy"
                    style={{ aspectRatio: `${photo.width} / ${photo.height}` }}
                  />
                </a>
                {canChange && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setRemoving({ photo, working: false, error: "" })}
                    disabled={busy}
                  >
                    {`Remove photo ${photo.slot}`}
                  </button>
                )}
                {removing?.photo.photo_id === photo.photo_id && (
                  <ConfirmPanel
                    title={`Remove photo ${photo.slot}?`}
                    confirmLabel="Yes, remove photo"
                    danger
                    working={removing.working}
                    error={removing.error}
                    onConfirm={confirmRemoval}
                    onCancel={() => setRemoving(null)}
                  >
                    <p>The photo will be deleted and cannot be brought back.</p>
                  </ConfirmPanel>
                )}
              </li>
            ))}
          </ul>
        )}
        {photoError && (
          <p className="error" role="alert">
            {photoError}
          </p>
        )}
        {canChange && photos.length < PHOTO_LIMITS.maxPhotos && (
          <>
            <button type="button" className="secondary" onClick={() => chooser.current?.click()} disabled={busy}>
              {busy ? "Adding photo..." : "Add photo"}
            </button>
            <input
              ref={chooser}
              type="file"
              hidden
              accept={PHOTO_LIMITS.accept}
              aria-label="Choose a photo to add"
              onChange={addPhoto}
            />
          </>
        )}
        {canChange && <p className="hint">{`You can add or remove photos until ${clock(closesAt)}.`}</p>}
      </section>

      {edits.length > 0 && (
        <section aria-labelledby="history-heading" className="history">
          <h2 id="history-heading">Changes</h2>
          <ul>
            {edits.map((edit, index) => (
              <li key={`${edit.edited_at}-${index}`}>
                <p>{`${edit.editor} changed this report on ${new Date(edit.edited_at).toLocaleString()}.`}</p>
                <ul className="change-list">
                  {edit.changes.map((change) => (
                    <li key={change.field}>
                      <strong>{FIELD_LABELS[change.field] ?? change.field}</strong>
                      <span className="change-text">{`Was: ${shownValue(change.field, change.old)}`}</span>
                      <span className="change-text">{`Now: ${shownValue(change.field, change.new)}`}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}