import { useRef, useState } from "react";

import { ApiError, apiFetch } from "./api.js";
import ReportFields, { FIELD_ORDER, groupProblems } from "./ReportFields.jsx";

// Changing a report in its first fifteen minutes (requirement FR15). The same four fields as when it was sent. The
// server checks everything and names every problem; what was typed is kept whatever goes wrong.
export default function EditReportForm({ request, closesAt, onSaved, onCancel }) {
  const titleRef = useRef(null);
  const descriptionRef = useRef(null);
  const locationRef = useRef(null);
  const priorityRef = useRef(null);
  const refs = { title: titleRef, description: descriptionRef, location: locationRef, priority: priorityRef };
  const [values, setValues] = useState({
    title: request.title,
    description: request.description,
    location: request.location,
    priority: request.priority,
  });
  const [problems, setProblems] = useState({});
  const [general, setGeneral] = useState("");
  const [saving, setSaving] = useState(false);

  const change = (field) => (event) => setValues((current) => ({ ...current, [field]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setProblems({});
    setGeneral("");
    if (FIELD_ORDER.every((field) => values[field].trim() === request[field].trim())) {
      setGeneral("You have not changed anything.");
      return;
    }
    setSaving(true);
    try {
      const updated = await apiFetch(`/api/requests/${request.request_id}`, { method: "PUT", body: values });
      onSaved(updated);
    } catch (caught) {
      setSaving(false);
      if (caught instanceof ApiError && caught.status === 422) {
        const byField = groupProblems(caught.problems);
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

  const until = closesAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <section className="edit-form">
      <h2>Change this report</h2>
      <p className="hint">{`You can change it until ${until}, as long as nobody has started work on it.`}</p>
      {general && (
        <p className="error" role="alert">
          {general}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <ReportFields idPrefix="edit" values={values} onChange={change} problems={problems} refs={refs} />
        <div className="row-actions">
          <button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save changes"}
          </button>
          <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}