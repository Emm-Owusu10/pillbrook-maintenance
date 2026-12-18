import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, TOKEN, USER_PERMISSIONS } from "../test/mockApi.js";

const R1 = "66666666-6666-6666-6666-666666666666";
const R2 = "77777777-7777-7777-7777-777777777777";
const N1 = {
  notification_id: "a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1",
  event_type: "new_request",
  message: "Ama Mensah reported a High priority fault: Aerator stopped in pond 3",
  created_at: "2026-12-16T08:15:00Z",
  read: false,
  request: { request_id: R1, request_number: 7, title: "Aerator stopped in pond 3", priority: "high", status: "open" },
};
const N2 = {
  notification_id: "b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2",
  event_type: "new_request",
  message: "Yaw Asare reported a Low priority fault: A leaking tap",
  created_at: "2026-12-15T16:40:00Z",
  read: true,
  request: { request_id: R2, request_number: 6, title: "A leaking tap", priority: "low", status: "open" },
};
const LIST = { notifications: [N1, N2], unread_count: 1 };
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};
const REPORT = (id, number, title, priority) => ({
  request_id: id,
  request_number: number,
  title,
  description: "A description that is long enough to be a fault report.",
  location: "Pond 3",
  priority,
  status: "open",
  created_at: "2026-12-16T08:15:00Z",
  updated_at: "2026-12-16T08:15:00Z",
  reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
});

const LIST_URL = "GET /api/notifications";
const UNREAD = "GET /api/notifications/unread-count";
const READ_ONE = (item) => `POST /api/notifications/${item.notification_id}/read`;
const READ_ALL = "POST /api/notifications/read-all";

function renderAt(entry = "/notifications") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openPage(routes = {}, me = MANAGER_ME) {
  const mocked = mockApi({
    "GET /api/auth/me": jsonResponse(200, me),
    [LIST_URL]: jsonResponse(200, LIST),
    [UNREAD]: jsonResponse(200, { unread_count: 1 }),
    ...routes,
  });
  renderAt();
  await screen.findByRole("heading", { name: "Notifications" });
  return mocked;
}

const changes = (calls) => calls.filter((c) => c.key.startsWith("POST"));

describe("Notifications page", () => {
  it("lists them newest first with the wording, the request number, a New marker on the unread and the count", async () => {
    await openPage();
    const [first, second] = await screen.findAllByRole("listitem");
    expect(within(first).getByText(N1.message)).toBeTruthy();
    expect(within(first).getByText("Request 7")).toBeTruthy();
    expect(within(first).getByText("New")).toBeTruthy();
    expect(within(second).getByText(N2.message)).toBeTruthy();
    expect(within(second).queryByText("New")).toBeNull();
    expect(screen.getByText("1 unread")).toBeTruthy();
  });

  it("shows how urgent each one is in plain words", async () => {
    await openPage();
    await screen.findAllByRole("listitem");
    expect(screen.getByText("High priority")).toBeTruthy();
    expect(screen.getByText("Low priority")).toBeTruthy();
  });

  it("says so when there is nothing yet, and offers no Mark all button", async () => {
    await openPage({ [LIST_URL]: jsonResponse(200, { notifications: [], unread_count: 0 }) });
    expect(await screen.findByText("No notifications yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
  });

  it("offers a retry when the server cannot be reached, then shows the list", async () => {
    let attempts = 0;
    mockApi({
      "GET /api/auth/me": jsonResponse(200, MANAGER_ME),
      [UNREAD]: jsonResponse(200, { unread_count: 1 }),
      [LIST_URL]: () => (++attempts === 1 ? new TypeError("Failed to fetch") : jsonResponse(200, LIST)),
    });
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(N1.message)).toBeTruthy();
  });

  it("opens the report and marks an unread notification read, with the handshake word", async () => {
    const { calls } = await openPage({
      [READ_ONE(N1)]: jsonResponse(204),
      [`GET /api/requests/${R1}`]: jsonResponse(200, REPORT(R1, 7, "Aerator stopped in pond 3", "high")),
    });
    fireEvent.click(await screen.findByRole("link", { name: /Ama Mensah reported a High priority fault/ }));
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
    const sent = changes(calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].key).toBe(READ_ONE(N1));
    expect(sent[0].options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("sends nothing when an already-read notification is opened", async () => {
    const { calls } = await openPage({
      [`GET /api/requests/${R2}`]: jsonResponse(200, REPORT(R2, 6, "A leaking tap", "low")),
    });
    fireEvent.click(await screen.findByRole("link", { name: /Yaw Asare reported a Low priority fault/ }));
    expect(await screen.findByRole("heading", { name: "Request 6" })).toBeTruthy();
    expect(changes(calls)).toHaveLength(0);
  });

  it("still opens the report when marking it read fails", async () => {
    await openPage({
      [READ_ONE(N1)]: new TypeError("Failed to fetch"),
      [`GET /api/requests/${R1}`]: jsonResponse(200, REPORT(R1, 7, "Aerator stopped in pond 3", "high")),
    });
    fireEvent.click(await screen.findByRole("link", { name: /Ama Mensah reported a High priority fault/ }));
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
  });

  it("marks everything read in one go", async () => {
    const { calls } = await openPage({ [READ_ALL]: jsonResponse(204) });
    fireEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("0 unread")).toBeTruthy();
    expect(screen.queryByText("New")).toBeNull();
    expect(screen.getByRole("button", { name: "Mark all as read" }).disabled).toBe(true);
    expect(changes(calls)[0].options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("disables Mark all as read when nothing is unread", async () => {
    await openPage({ [LIST_URL]: jsonResponse(200, { notifications: [N2], unread_count: 0 }) });
    expect((await screen.findByRole("button", { name: "Mark all as read" })).disabled).toBe(true);
  });

  it("says so when marking them all read fails, and leaves them as they were", async () => {
    await openPage({ [READ_ALL]: new TypeError("Failed to fetch") });
    fireEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not mark them as read. Please try again.");
    expect(screen.getByText("1 unread")).toBeTruthy();
  });

  it("tells people when only the latest fifty are shown", async () => {
    const many = Array.from({ length: 50 }, (_, n) => ({ ...N2, notification_id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}` }));
    await openPage({ [LIST_URL]: jsonResponse(200, { notifications: many, unread_count: 0 }) });
    expect(await screen.findByText("Showing your latest 50 notifications.")).toBeTruthy();
  });

  it("brings the bell's number down once a notification has been read", async () => {
    let readSent = false;
    await openPage({
      [UNREAD]: () => jsonResponse(200, { unread_count: readSent ? 0 : 1 }),
      [READ_ONE(N1)]: () => {
        readSent = true;
        return jsonResponse(204);
      },
      [`GET /api/requests/${R1}`]: jsonResponse(200, REPORT(R1, 7, "Aerator stopped in pond 3", "high")),
    });
    expect(await screen.findByRole("link", { name: "Notifications, 1 unread" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: /Ama Mensah reported a High priority fault/ }));
    await screen.findByRole("heading", { name: "Request 7" });
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy();
  });

  it("sends a signed-out visitor to the sign-in page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(401, { detail: "Not signed in." }) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });
});