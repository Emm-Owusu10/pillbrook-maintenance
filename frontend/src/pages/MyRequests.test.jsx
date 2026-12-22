import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, USER_PERMISSIONS } from "../test/mockApi.js";

const MINE = "GET /api/requests/mine";
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const P1 = "a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1";
const P2 = "b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2";
const row = (overrides) => ({
  priority: "low",
  status: "open",
  created_at: "2026-12-18T09:30:00Z",
  updated_at: "2026-12-18T09:30:00Z",
  photo_count: 0,
  first_photo_id: null,
  edited: false,
  ...overrides,
});
const R7 = row({ request_id: A, request_number: 7, title: "Aerator stopped in pond 3", priority: "high", photo_count: 2, first_photo_id: P1, edited: true });
const R6 = row({ request_id: B, request_number: 6, title: "A leaking tap", status: "fixed", photo_count: 1, first_photo_id: P2 });
const R5 = row({ request_id: C, request_number: 5, title: "Squeaking gate", priority: "medium", status: "in_progress" });
const LIST = { requests: [R7, R6, R5], total: 3 };
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};

function renderAt(entry = "/my-requests") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openPage(routes = {}, me = ME) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, me), [MINE]: jsonResponse(200, LIST), ...routes });
  renderAt();
  await screen.findByRole("heading", { name: "My reports" });
  return mocked;
}

describe("My reports page", () => {
  it("lists the reports as the server sends them, with number, status, priority, photos and the edited note", async () => {
    await openPage();
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(3);
    const first = within(items[0]);
    expect(first.getByText("Aerator stopped in pond 3")).toBeTruthy();
    expect(first.getByText("Request 7")).toBeTruthy();
    expect(first.getByText("Open")).toBeTruthy();
    expect(first.getByText("High priority")).toBeTruthy();
    expect(first.getByText("Edited")).toBeTruthy();
    expect(first.getByText("2 photos")).toBeTruthy();
    expect(within(items[1]).getByText("1 photo")).toBeTruthy();
    expect(within(items[1]).getByText("Fixed")).toBeTruthy();
    expect(within(items[1]).queryByText("Edited")).toBeNull();
    expect(within(items[2]).getByText("In progress")).toBeTruthy();
    expect(within(items[2]).queryByText(/photo/)).toBeNull();
  });

  it("shows the first photo as a small picture and nothing where there is no photo", async () => {
    await openPage();
    const items = await screen.findAllByRole("listitem");
    expect(items[0].querySelector("img").getAttribute("src")).toBe(`/api/requests/${A}/photos/${P1}/thumbnail`);
    expect(items[2].querySelector("img")).toBeNull();
  });

  it("opens a report when it is pressed", async () => {
    await openPage({
      [`GET /api/requests/${B}`]: jsonResponse(200, {
        ...R6,
        description: "The tap drips all day long.",
        location: "Feed store",
        reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
        photos: [],
      }),
    });
    const items = await screen.findAllByRole("listitem");
    const link = within(items[1]).getByRole("link");
    expect(link.getAttribute("href")).toBe(`/requests/${B}`);
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { name: "Request 6" })).toBeTruthy();
  });

  it("filters by status and says so when none match", async () => {
    await openPage();
    await screen.findAllByRole("listitem");
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "fixed" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("A leaking tap")).toBeTruthy();
    expect(screen.queryByText("Aerator stopped in pond 3")).toBeNull();
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "closed" } });
    expect(screen.getByText("No reports have this status.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "all" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("invites a person with no reports to send one", async () => {
    await openPage({ [MINE]: jsonResponse(200, { requests: [], total: 0 }) });
    expect(screen.getByText(/You have not reported any faults yet/)).toBeTruthy();
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Report a fault" }).getAttribute("href")).toBe("/requests/new");
    expect(screen.queryByLabelText("Show")).toBeNull();
  });

  it("says how many reports there are", async () => {
    await openPage();
    expect(screen.getByText("3 reports")).toBeTruthy();
    expect(screen.queryByText(/Showing your latest/)).toBeNull();
  });

  it("says when only the latest are shown", async () => {
    await openPage({ [MINE]: jsonResponse(200, { requests: [R7, R6, R5], total: 120 }) });
    expect(screen.getByText("120 reports")).toBeTruthy();
    expect(screen.getByText("Showing your latest 3 of 120 reports.")).toBeTruthy();
  });

  it("says one report in the singular", async () => {
    await openPage({ [MINE]: jsonResponse(200, { requests: [R5], total: 1 }) });
    expect(screen.getByText("1 report")).toBeTruthy();
  });

  it("offers a retry when the server cannot be reached, then shows the list", async () => {
    let attempts = 0;
    mockApi({
      "GET /api/auth/me": jsonResponse(200, ME),
      [MINE]: () => (++attempts === 1 ? new TypeError("Failed to fetch") : jsonResponse(200, LIST)),
    });
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("A leaking tap")).toBeTruthy();
  });

  it("sends a signed-out visitor to the sign-in page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(401, { detail: "Not signed in." }) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("is reachable from the menu for staff and for a Facility Manager", async () => {
    for (const person of [ME, MANAGER_ME]) {
      mockApi({ "GET /api/auth/me": jsonResponse(200, person), [MINE]: jsonResponse(200, LIST) });
      const { unmount } = renderAt("/");
      await screen.findByRole("heading", { name: /Welcome,/ });
      fireEvent.click(within(screen.getByRole("navigation")).getByRole("link", { name: "My reports" }));
      expect(await screen.findByRole("heading", { name: "My reports" })).toBeTruthy();
      unmount();
    }
  });

  it("is linked from the home page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt("/");
    await screen.findByRole("heading", { name: /Welcome,/ });
    expect(within(screen.getByRole("main")).getByRole("link", { name: "My reports" }).getAttribute("href")).toBe("/my-requests");
  });
});