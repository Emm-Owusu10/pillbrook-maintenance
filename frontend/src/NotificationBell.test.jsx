import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import NotificationBell from "./NotificationBell.jsx";
import { jsonResponse, ME, mockApi } from "./test/mockApi.js";
import { announceNotificationsChanged, POLL_MS } from "./useUnreadCount.js";

const UNREAD = "GET /api/notifications/unread-count";
const unread = (n) => jsonResponse(200, { unread_count: n });
const TEMP_ME = { ...ME, must_change_password: true };

function renderApp(entry = "/") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function renderBell(intervalMs) {
  return render(
    <MemoryRouter>
      <NotificationBell intervalMs={intervalMs} />
    </MemoryRouter>,
  );
}

const pause = (ms) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const asked = (calls) => calls.filter((c) => c.key === UNREAD).length;

describe("Notification bell", () => {
  it("shows no number when nothing is unread", async () => {
    const { calls } = mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [UNREAD]: unread(0) });
    renderApp();
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy();
    await pause(30);
    expect(asked(calls)).toBeGreaterThan(0);
    expect(document.querySelector(".bell-count")).toBeNull();
  });

  it("shows how many are unread, in the badge and in the name of the link", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [UNREAD]: unread(3) });
    renderApp();
    expect(await screen.findByRole("link", { name: "Notifications, 3 unread" })).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("shows 99+ when there are a hundred or more", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [UNREAD]: unread(120) });
    renderApp();
    expect(await screen.findByText("99+")).toBeTruthy();
  });

  it("is set to ask once a minute", () => {
    expect(POLL_MS).toBe(60000);
  });

  it("asks again on its own and shows the new number", async () => {
    let attempts = 0;
    mockApi({ [UNREAD]: () => unread(++attempts) });
    renderBell(40);
    expect(await screen.findByText("1")).toBeTruthy();
    expect(await screen.findByText("2")).toBeTruthy();
  });

  it("asks again when the person goes to another page", async () => {
    let attempts = 0;
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [UNREAD]: () => unread(++attempts) });
    renderApp();
    expect(await screen.findByText("1")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "My account" }));
    expect(await screen.findByText("2")).toBeTruthy();
  });

  it("keeps the last number when the server cannot be reached", async () => {
    let attempts = 0;
    mockApi({ [UNREAD]: () => (++attempts === 1 ? unread(4) : new TypeError("Failed to fetch")) });
    renderBell(40);
    expect(await screen.findByText("4")).toBeTruthy();
    await pause(200);
    expect(screen.getByText("4")).toBeTruthy();
  });

  it("asks again at once when something is read somewhere else", async () => {
    let attempts = 0;
    mockApi({ [UNREAD]: () => unread(++attempts === 1 ? 1 : 5) });
    renderBell(600000);
    expect(await screen.findByText("1")).toBeTruthy();
    await act(async () => {
      announceNotificationsChanged();
    });
    expect(await screen.findByText("5")).toBeTruthy();
  });

  it("stops asking when it is taken off the screen", async () => {
    const { calls } = mockApi({ [UNREAD]: unread(1) });
    const { unmount } = renderBell(40);
    await screen.findByText("1");
    unmount();
    const before = asked(calls);
    await pause(200);
    expect(asked(calls)).toBe(before);
  });

  it("is not shown to a visitor who is not signed in", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(401, { detail: "Not signed in." }) });
    renderApp();
    await screen.findByRole("heading", { name: "Report and track maintenance faults" });
    expect(screen.queryByRole("link", { name: /^Notifications/ })).toBeNull();
  });

  it("is not shown while a new password must be chosen", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, TEMP_ME) });
    renderApp();
    await screen.findByRole("heading", { name: "Choose your own password" });
    expect(screen.queryByRole("link", { name: /^Notifications/ })).toBeNull();
  });

  it("opens the notifications page", async () => {
    mockApi({
      "GET /api/auth/me": jsonResponse(200, ME),
      [UNREAD]: unread(0),
      "GET /api/notifications": jsonResponse(200, { notifications: [], unread_count: 0 }),
    });
    renderApp();
    fireEvent.click(await screen.findByRole("link", { name: "Notifications" }));
    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeTruthy();
  });
});