import { useEffect, useRef, useState } from "react";

import { checkPhotoFile, PHOTO_LIMITS } from "./photoRules.js";

// Choosing up to two photos for a report, with a preview of each. The files stay in memory until the report is
// sent; nothing is stored in the browser.
export default function PhotoPicker({ files, onChange, disabled = false }) {
  const chooser = useRef(null);
  const [message, setMessage] = useState("");
  const [previews, setPreviews] = useState([]);

  useEffect(() => {
    const canPreview = typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
    const urls = files.map((file) => (canPreview ? URL.createObjectURL(file) : ""));
    setPreviews(urls);
    return () => {
      if (canPreview) urls.forEach((url) => url && URL.revokeObjectURL(url));
    };
  }, [files]);

  function choose(event) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = ""; // so the same picture can be chosen again after removing it
    const room = PHOTO_LIMITS.maxPhotos - files.length;
    const accepted = [];
    let problem = "";
    for (const file of picked) {
      const bad = checkPhotoFile(file);
      if (bad) {
        problem = problem || bad;
      } else if (accepted.length >= room) {
        problem = problem || `You can add up to ${PHOTO_LIMITS.maxPhotos} photos.`;
      } else {
        accepted.push(file);
      }
    }
    setMessage(problem);
    if (accepted.length > 0) onChange([...files, ...accepted]);
  }

  function remove(index) {
    setMessage("");
    onChange(files.filter((_, position) => position !== index));
  }

  return (
    <fieldset className="photo-group">
      <legend>Photos (optional)</legend>
      <p className="hint">
        {`Up to ${PHOTO_LIMITS.maxPhotos} photos, JPEG, PNG or WebP, 10 MB each. After you send the report you can still add or remove photos for ${PHOTO_LIMITS.windowMinutes} minutes.`}
      </p>
      {files.length > 0 && (
        <ul className="photo-previews">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.size}-${index}`}>
              {previews[index] ? <img src={previews[index]} alt={`Preview of photo ${index + 1}`} /> : null}
              <button type="button" className="secondary" onClick={() => remove(index)} disabled={disabled}>
                {`Remove photo ${index + 1}`}
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length < PHOTO_LIMITS.maxPhotos && (
        <>
          <button type="button" className="secondary" onClick={() => chooser.current?.click()} disabled={disabled}>
            {files.length === 0 ? "Add a photo" : "Add another photo"}
          </button>
          <input
            ref={chooser}
            type="file"
            hidden
            multiple
            accept={PHOTO_LIMITS.accept}
            aria-label="Choose photos"
            onChange={choose}
          />
        </>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </fieldset>
  );
}