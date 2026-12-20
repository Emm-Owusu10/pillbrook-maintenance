import { useRef, useState } from "react";
import { useNavigate } from "react-router";

import { ApiError, apiFetch } from "../api.js";
import PhotoPicker from "../PhotoPicker.jsx";
import { LIMITS, PRIORITIES } from "../requestLabels.js";

const FIELD_ORDER = ["title", "description", "location", "priority"];

// Anyone signed in can report a fault. The server checks every field and names every problem; this page shows
// each one next to its field and keeps everything that was typed, whatever goes wrong.
export default function ReportFault() {
  const navigate = useNavigate();
  const titleRef = useRef(null);
  const descriptionRef = useRef(null);
  const locationRef = useRef(null);
  const priorityRef = useRef(null); // the first priority choice
  const refs = { title: titleRef, description: descriptionRef, location: locationRef, priority: priorityRef };
  const [values, setValues] = useState({ title: "", description: "", location: "", priority: "" });
  const [problems, setProblems] = useState({});
  const [general, setGeneral] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [progress, setProgress] = useState(null); // { current, total } while photos are being added

  const change = (field) => (event) => setValues((current) => ({ ...current, [field]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setProblems({});
    setGeneral("");
    setSubmitting(true);
    try {
      // The text is sent as typed; the server tidies it and checks it.
      const created = await apiFetch("/api/requests", { method: "POST", body: values });
      // The report is saved. The photos follow one at a time, so a photo that fails never loses the report.
      const photoProblems = [];
      for (let index = 0; index < photos.length; index += 1) {
        setProgress({ current: index + 1, total: photos.length });
        try {
          await apiFetch(`/api/requests/${created.request_id}/photos`, { method: "POST", body: photos[index] });
        } catch (caught) {
          const reason =
            caught instanceof ApiError
              ? (caught.problems[0]?.message ?? "Something went wrong.")
              : "The connection was lost.";
          photoProblems.push(`Photo ${index + 1} could not be added: ${reason}`);
        }
      }
      navigate(`/requests/${created.request_id}`, {
        replace: true,
        state: { notice: "Your report was sent.", problems: photoProblems },
      });
    } catch (caught) {
      setSubmitting(false);
      setProgress(null);
      if (caught instanceof ApiError && caught.status === 422) {
        const byField = {};
        for (const problem of caught.problems) (byField[problem.field] ??= []).push(problem.message);
        setProblems(byField);
        const first = FIELD_ORDER.find((field) => byField[field]);
        if (first) refs[first].current?.focus();
        else setGeneral("Check what you entered and try again.");
      } else if (caught instanceof ApiError) {
        setGeneral(caught.problems[0]?.message ?? "Something went wrong. Please try again.");
      } else {
        setGeneral("The server cannot be reached. Please try again later. What you typed is still here.");
      }
    }
  }

  const errorsFor = (field) =>
    (problems[field] ?? []).map((message) => (
      <p key={message} className="error" role="alert">
        {message}
      </p>
    ));

  return (
    <section>
      <h1>Report a fault</h1>
      <p>Tell us what is broken or not working, and where. Someone will look at it.</p>
      {general && (
        <p className="error" role="alert">
          {general}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="fault-title">Title</label>
          <p id="fault-title-hint" className="hint">A few words, for example "Aerator stopped in pond 3".</p>
          <input
            id="fault-title"
            name="title"
            ref={titleRef}
            type="text"
            maxLength={LIMITS.title}
            autoComplete="off"
            aria-describedby="fault-title-hint"
            value={values.title}
            onChange={change("title")}
          />
          {errorsFor("title")}
        </div>
        <div className="field">
          <label htmlFor="fault-description">What is wrong?</label>
          <textarea
            id="fault-description"
            name="description"
            ref={descriptionRef}
            maxLength={LIMITS.description}
            rows={6}
            aria-describedby="fault-description-count"
            value={values.description}
            onChange={change("description")}
          />
          <p id="fault-description-count" className="counter">
            {`${values.description.length} of ${LIMITS.description}`}
          </p>
          {errorsFor("description")}
        </div>
        <div className="field">
          <label htmlFor="fault-location">Where is it?</label>
          <p id="fault-location-hint" className="hint">For example "Pond 3, north side" or "Feed store".</p>
          <input
            id="fault-location"
            name="location"
            ref={locationRef}
            type="text"
            maxLength={LIMITS.location}
            autoComplete="off"
            aria-describedby="fault-location-hint"
            value={values.location}
            onChange={change("location")}
          />
          {errorsFor("location")}
        </div>
        <fieldset className="priority-group">
          <legend>How urgent is it?</legend>
          <div className="priority-options">
            {PRIORITIES.map((priority, index) => (
              <div key={priority.value} className="priority-option">
                <input
                  id={`priority-${priority.value}`}
                  type="radio"
                  name="priority"
                  value={priority.value}
                  ref={index === 0 ? priorityRef : undefined}
                  checked={values.priority === priority.value}
                  onChange={change("priority")}
                />
                <label htmlFor={`priority-${priority.value}`}>
                  <strong>{priority.label}</strong>
                  <span>{priority.meaning}</span>
                </label>
              </div>
            ))}
          </div>
          {errorsFor("priority")}
        </fieldset>
        <PhotoPicker files={photos} onChange={setPhotos} disabled={submitting} />
        <button type="submit" disabled={submitting}>
          {progress ? `Adding photo ${progress.current} of ${progress.total}...` : submitting ? "Sending..." : "Send report"}
        </button>
      </form>
    </section>
  );
}