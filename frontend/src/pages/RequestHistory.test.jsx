import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, USER_PERMISSIONS } from "../test/mockApi.js";

const ID = "66666666-6666-6666-6666-666666666666";
const EDIT1 = {
  edited_at: "2026-12-18T09:40:00Z",
  editor: "Ama Mensah",
  changes: [
    { field: "location", old: "Feed store", new: "Hatchery door" },
    { field: "priority", old: "low", new: "high" },
  ],
};
const EDIT2 = {
  edited_at: "2026-12-18T09:45:00Z",
  editor: "Ama Mensah",
  changes: [{ field: "description", old: "Line one.\nLine two.", new: "A longer description of the fault." }],
};
const report = (overrides = {}) => ({
  request_id: ID,
  request_number: 7,
  title: "Dripping tap",
  description: "The tap drips all day long.",
  location: "Hatchery door",
  priority: "high",
  status: "open",
  created_at: "2026-12-18T09:30:00Z",
  updated_at: "2026-12-18T09:45:00Z",
  reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
  photos: [],
  edited_at: "2026-12-18T09:45:00Z",
  edits: [],
  ...overrides,
});
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, user_id: "99999999-9999-9999-9999-999999999999", name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};

async function openPage(shown, me) {
  mockApi({ "GET /api/auth/me": jsonResponse(200, me), [`GET /api/requests/${ID}`]: jsonResponse(200, shown) });
  render(
    <MemoryRouter initialEntries={[`/requests/${ID}`]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Request 7" });
}

describe("The history of changes on the Request page", () => {
  it("shows a Facility Manager who changed what, with what it was and what it became, in plain words", async () => {
    await openPage(report({ edits: [EDIT1] }), MANAGER_ME);
    expect(screen.getByRole("heading", { name: "Changes" })).toBeTruthy();
    expect(screen.getByText(/Ama Mensah changed this report on/)).toBeTruthy();
    expect(screen.getByText("Where", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("Was: Feed store")).toBeTruthy();
    expect(screen.getByText("Now: Hatchery door")).toBeTruthy();
    expect(screen.getByText("Priority", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("Was: Low")).toBeTruthy();
    expect(screen.getByText("Now: High")).toBeTruthy();
  });

  it("shows a changed description and lists every change in order", async () => {
    await openPage(report({ edits: [EDIT1, EDIT2] }), MANAGER_ME);
    expect(screen.getAllByText(/Ama Mensah changed this report on/)).toHaveLength(2);
    expect(screen.getByText("Description", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("Was: Line one. Line two.")).toBeTruthy();
    expect(screen.getByText("Now: A longer description of the fault.")).toBeTruthy();
  });

  it("shows the Administrator the history too", async () => {
    const admin = { ...MANAGER_ME, user: { ...MANAGER_ME.user, name: "Emmanuel Owusu", role: "admin" } };
    await openPage(report({ edits: [EDIT1] }), admin);
    expect(screen.getByRole("heading", { name: "Changes" })).toBeTruthy();
  });

  it("tells the person who sent the report only that it was edited, and when", async () => {
    await openPage(report({ edits: [] }), ME);
    expect(screen.getByText("Edited")).toBeTruthy();
    expect(screen.getByText(/Last changed/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Changes" })).toBeNull();
  });

  it("shows no Edited note and no history for a report that was never changed", async () => {
    await openPage(report({ edited_at: null, edits: [] }), MANAGER_ME);
    expect(screen.queryByText("Edited")).toBeNull();
    expect(screen.queryByText(/Last changed/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Changes" })).toBeNull();
  });
});