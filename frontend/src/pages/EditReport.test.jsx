import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, TOKEN, USER_PERMISSIONS } from "../test/mockApi.js";

const ID = "66666666-6666-6666-6666-666666666666";
const PHOTO = { photo_id: "a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1", slot: 1, width: 640, height: 480, size_bytes: 1000, created_at: new Date().toISOString() };
const report = (overrides = {}) => ({
  request_id: ID,
  request_number: 7,
  title: "Aerator stopped in pond 3",
  description: "The aerator on the north side of pond 3 stopped at about six this morning.",
  location: "Pond 3, north side",
  priority: "high",
  status: "open",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
  photos: [],
  edited_at: null,
  edits: [],
  ...overrides,
});
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, user_id: "99999999-9999-9999-9999-999999999999", name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};
const OPEN = `GET /api/requests/${ID}`;
const SAVE = `PUT /api/requests/${ID}`;
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

function renderAt() {
  return render(
    <MemoryRouter initialEntries={[`/requests/${ID}`]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openPage(shown, { me = ME, extra = {} } = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, me), [OPEN]: jsonResponse(200, shown), ...extra });
  renderAt();
  await screen.findByRole("heading", { name: "Request 7" });
  return mocked;
}

const startEditing = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Edit this report" }));
  await screen.findByRole("heading", { name: "Change this report" });
};
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saves = (calls) => calls.filter((c) => c.key === SAVE);

describe("Changing a report", () => {
  it("offers Edit this report to the person who sent it, with the time it ends", async () => {
    await openPage(report());
    expect(screen.getByRole("button", { name: "Edit this report" })).toBeTruthy();
    expect(screen.getByText(/You can change this report until \d/)).toBeTruthy();
  });

  it("does not offer it to a Facility Manager", async () => {
    await openPage(report(), { me: MANAGER_ME });
    expect(screen.queryByRole("button", { name: "Edit this report" })).toBeNull();
  });

  it("does not offer it after fifteen minutes", async () => {
    await openPage(report({ created_at: minutesAgo(20) }));
    expect(screen.queryByRole("button", { name: "Edit this report" })).toBeNull();
    expect(screen.queryByText(/You can change this report until/)).toBeNull();
  });

  it("offers no change to the report or its photos once work on it has started", async () => {
    await openPage(report({ status: "in_progress", photos: [PHOTO] }));
    expect(screen.getByAltText("Photo 1 of Request 7")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit this report|Add photo|Remove photo/ })).toBeNull();
    expect(screen.getByText("In progress")).toBeTruthy();
  });

  it("opens the form with the report's own words in it and says until when it can be changed", async () => {
    await openPage(report());
    await startEditing();
    expect(screen.getByLabelText("Title").value).toBe("Aerator stopped in pond 3");
    expect(screen.getByLabelText("What is wrong?").value).toContain("north side of pond 3");
    expect(screen.getByLabelText("Where is it?").value).toBe("Pond 3, north side");
    expect(screen.getByRole("radio", { name: /^High/ }).checked).toBe(true);
    expect(screen.getByText(/You can change it until \d.*as long as nobody has started work on it/)).toBeTruthy();
  });

  it("saves the changes, shows them with an Edited note and says they were saved", async () => {
    const edited = report({ location: "Hatchery door", priority: "low", edited_at: new Date().toISOString() });
    const { calls } = await openPage(report(), { extra: { [SAVE]: jsonResponse(200, edited) } });
    await startEditing();
    type("Where is it?", "Hatchery door");
    fireEvent.click(screen.getByRole("radio", { name: /^Low/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("status")).textContent).toBe("Your changes were saved.");
    expect(screen.getByText("Hatchery door")).toBeTruthy();
    expect(screen.getByText("Low priority")).toBeTruthy();
    expect(screen.getByText("Edited")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Change this report" })).toBeNull();
    const sent = saves(calls)[0];
    expect(JSON.parse(sent.options.body)).toEqual({
      title: "Aerator stopped in pond 3",
      description: "The aerator on the north side of pond 3 stopped at about six this morning.",
      location: "Hatchery door",
      priority: "low",
    });
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("sends nothing and shows the report as it was when changing is cancelled", async () => {
    const { calls } = await openPage(report(), { extra: { [SAVE]: jsonResponse(200, report()) } });
    await startEditing();
    type("Title", "Something else entirely");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "Change this report" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Aerator stopped in pond 3" })).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });

  it("says so and sends nothing when nothing was changed", async () => {
    const { calls } = await openPage(report(), { extra: { [SAVE]: jsonResponse(200, report()) } });
    await startEditing();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("You have not changed anything.");
    expect(saves(calls)).toHaveLength(0);
  });

  it("shows each problem next to its field, puts the cursor on the first and keeps what was typed", async () => {
    await openPage(report(), {
      extra: {
        [SAVE]: jsonResponse(422, {
          detail: [
            { field: "title", message: "Enter a title of 3 to 100 characters." },
            { field: "location", message: "Enter where the fault is (1 to 100 characters)." },
          ],
        }),
      },
    });
    await startEditing();
    type("Title", "ab");
    type("Where is it?", " ");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Enter a title of 3 to 100 characters.")).toBeTruthy();
    expect(screen.getByText("Enter where the fault is (1 to 100 characters).")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Title"));
    expect(screen.getByLabelText("Title").value).toBe("ab");
  });

  it("explains it when the fifteen minutes ended while the person was typing, and keeps their words", async () => {
    const closed = "A report can be changed only in the 15 minutes after it is sent.";
    await openPage(report(), { extra: { [SAVE]: jsonResponse(403, { detail: closed }) } });
    await startEditing();
    type("Title", "A better title");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe(closed);
    expect(screen.getByLabelText("Title").value).toBe("A better title");
  });

  it("explains it when work on the report has started", async () => {
    const handled = "A report can no longer be changed once work on it has started.";
    await openPage(report(), { extra: { [SAVE]: jsonResponse(403, { detail: handled }) } });
    await startEditing();
    type("Title", "Another title");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe(handled);
  });

  it("says when the server cannot be reached and keeps what was typed", async () => {
    await openPage(report(), { extra: { [SAVE]: new TypeError("Failed to fetch") } });
    await startEditing();
    type("Title", "Kept title");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server cannot be reached. Please try again later. What you typed is still here.",
    );
    expect(screen.getByLabelText("Title").value).toBe("Kept title");
  });

  it("disables the buttons while saving and sends only one request", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(200, report({ title: "Saved title", edited_at: new Date().toISOString() })));
    });
    const { calls } = await openPage(report(), { extra: { [SAVE]: () => pending } });
    await startEditing();
    type("Title", "Saved title");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const busy = await screen.findByRole("button", { name: "Saving..." });
    expect(busy.disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel" }).disabled).toBe(true);
    fireEvent.click(busy);
    expect(saves(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect((await screen.findByRole("status")).textContent).toBe("Your changes were saved.");
  });
});