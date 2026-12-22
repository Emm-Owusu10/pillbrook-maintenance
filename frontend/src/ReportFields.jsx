import { LIMITS, PRIORITIES } from "./requestLabels.js";

export const FIELD_ORDER = ["title", "description", "location", "priority"];

// [{ field, message }, ...] from the server becomes { field: [message, ...] }.
export function groupProblems(problems) {
  const byField = {};
  for (const problem of problems) (byField[problem.field] ??= []).push(problem.message);
  return byField;
}

// The four fields of a fault report, shared by the form that sends one and the form that changes one.
// `refs` holds one ref per field so the page can put the cursor on the first problem.
export default function ReportFields({ idPrefix = "fault", values, onChange, problems, refs }) {
  const errorsFor = (field) =>
    (problems[field] ?? []).map((message) => (
      <p key={message} className="error" role="alert">
        {message}
      </p>
    ));

  return (
    <>
      <div className="field">
        <label htmlFor={`${idPrefix}-title`}>Title</label>
        <p id={`${idPrefix}-title-hint`} className="hint">A few words, for example "Aerator stopped in pond 3".</p>
        <input
          id={`${idPrefix}-title`}
          name="title"
          ref={refs.title}
          type="text"
          maxLength={LIMITS.title}
          autoComplete="off"
          aria-describedby={`${idPrefix}-title-hint`}
          value={values.title}
          onChange={onChange("title")}
        />
        {errorsFor("title")}
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-description`}>What is wrong?</label>
        <textarea
          id={`${idPrefix}-description`}
          name="description"
          ref={refs.description}
          maxLength={LIMITS.description}
          rows={6}
          aria-describedby={`${idPrefix}-description-count`}
          value={values.description}
          onChange={onChange("description")}
        />
        <p id={`${idPrefix}-description-count`} className="counter">
          {`${values.description.length} of ${LIMITS.description}`}
        </p>
        {errorsFor("description")}
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-location`}>Where is it?</label>
        <p id={`${idPrefix}-location-hint`} className="hint">For example "Pond 3, north side" or "Feed store".</p>
        <input
          id={`${idPrefix}-location`}
          name="location"
          ref={refs.location}
          type="text"
          maxLength={LIMITS.location}
          autoComplete="off"
          aria-describedby={`${idPrefix}-location-hint`}
          value={values.location}
          onChange={onChange("location")}
        />
        {errorsFor("location")}
      </div>
      <fieldset className="priority-group">
        <legend>How urgent is it?</legend>
        <div className="priority-options">
          {PRIORITIES.map((priority, index) => (
            <div key={priority.value} className="priority-option">
              <input
                id={`${idPrefix}-priority-${priority.value}`}
                type="radio"
                name={`${idPrefix}-priority`}
                value={priority.value}
                ref={index === 0 ? refs.priority : undefined}
                checked={values.priority === priority.value}
                onChange={onChange("priority")}
              />
              <label htmlFor={`${idPrefix}-priority-${priority.value}`}>
                <strong>{priority.label}</strong>
                <span>{priority.meaning}</span>
              </label>
            </div>
          ))}
        </div>
        {errorsFor("priority")}
      </fieldset>
    </>
  );
}