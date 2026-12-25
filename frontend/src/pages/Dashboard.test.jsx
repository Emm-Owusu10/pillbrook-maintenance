import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, USER_PERMISSIONS } from "../test/mockApi.js";

const LIST = "GET /api/requests";
const P1 = "a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1";
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, user_id: "99999999-9999-9999-9999-999999999999", name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};
const row = (n, overrides = {}) => ({
  request_id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
  request_number: n,
  title: `Fault number ${n}`,
  location: "Pond 3",
  priority: "low",
  status: "open",
  reporter_name: "Ama Mensah",
  created_at: "2026-12-18T09:30:00Z",
  updated_at: "2026-12-18T09:30:00Z",
  photo_count: 0,
  first_photo_id: null,
  edited: false,
  ...overrides,
});
const rowsFrom = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => row(first + i));
const pageOf = (requests, { total = requests.length, page = 1, pages = 1 } = {}) =>
  jsonResponse(200, { requests, total, page, pages, page_size: 25 });

function renderAt(entry = "/dashboard") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openPage(routes = {}, { me = MANAGER_ME, entry = "/dashboard" } = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, me), [LIST]: pageOf([row(3), row(2), row(1)]), ...routes });
  renderAt(entry);
  await screen.findByRole("heading", { name: "Dashboard" });
  return mocked;
}

const asked = (calls) => calls.filter((c) => c.key.startsWith(LIST)).map((c) => c.key);
const select = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Dashboard", () => {
  it("is for Facility Managers and the Administrator: Staff are told they do not have permission", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "You don't have permission" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
  });

  it("is in the menu and on the home page of a Facility Manager", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, MANAGER_ME) });
    renderAt("/");
    await screen.findByRole("heading", { name: /Welcome,/ });
    expect(within(screen.getByRole("navigation")).getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe("/dashboard");
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Open the dashboard" }).getAttribute("href")).toBe("/dashboard");
  });

  it("is not offered on the home page of a member of staff", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt("/");
    await screen.findByRole("heading", { name: /Welcome,/ });
    expect(screen.queryByRole("link", { name: /Dashboard|Open the dashboard/ })).toBeNull();
  });

  it("lists everyone's reports with number, priority, status, reporter, place, date, photos and the edited note", async () => {
    await openPage({
      [LIST]: pageOf([row(7, { title: "Aerator stopped", priority: "high", photo_count: 2, first_photo_id: P1, edited: true, location: "Hatchery", reporter_name: "Yaw Asare" })]),
    });
    const rows = await screen.findAllByRole("row");
    const item = within(rows[1]);
    expect(item.getByRole("link", { name: "Aerator stopped" }).getAttribute("href")).toBe("/requests/00000000-0000-0000-0000-000000000007");
    expect(item.getByText("Request 7")).toBeTruthy();
    expect(item.getByText("High")).toBeTruthy();
    expect(item.getByText("Open")).toBeTruthy();
    expect(item.getByText("Yaw Asare")).toBeTruthy();
    expect(item.getByText("Hatchery")).toBeTruthy();
    expect(item.getByText("2 photos")).toBeTruthy();
    expect(item.getByText("Edited")).toBeTruthy();
    expect(rows[1].querySelector("img").getAttribute("src")).toBe(
      `/api/requests/00000000-0000-0000-0000-000000000007/photos/${P1}/thumbnail`,
    );
  });

  it("shows nothing where there is no photo", async () => {
    await openPage();
    const rows = await screen.findAllByRole("row");
    expect(rows[1].querySelector("img")).toBeNull();
  });

  it("says which reports are shown and pages forward and back", async () => {
    const { calls } = await openPage({
      [LIST]: pageOf(rowsFrom(1, 25), { total: 60, pages: 3 }),
      [`${LIST}?page=2`]: pageOf(rowsFrom(26, 50), { total: 60, page: 2, pages: 3 }),
    });
    expect(await screen.findByText("Showing 1 to 25 of 60 reports")).toBeTruthy();
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 26 to 50 of 60 reports")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous" }).disabled).toBe(false);
    expect(asked(calls)).toContain(`${LIST}?page=2`);
  });

  it("cannot go past the last page", async () => {
    await openPage(
      { [`${LIST}?page=3`]: pageOf(rowsFrom(51, 60), { total: 60, page: 3, pages: 3 }) },
      { entry: "/dashboard?page=3" },
    );
    expect(await screen.findByText("Showing 51 to 60 of 60 reports")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next" }).disabled).toBe(true);
  });

  it("filters by status by asking the server", async () => {
    const { calls } = await openPage({ [`${LIST}?status=open`]: pageOf([row(9, { title: "Only open one" })]) });
    select("Status", "open");
    expect(await screen.findByText("Only open one")).toBeTruthy();
    expect(asked(calls)).toContain(`${LIST}?status=open`);
  });

  it("combines status and priority, always in the same order", async () => {
    const { calls } = await openPage({
      [`${LIST}?priority=high`]: pageOf([row(4)]),
      [`${LIST}?status=open&priority=high`]: pageOf([row(5, { title: "Open and high" })]),
    });
    select("Priority", "high");
    await waitFor(() => expect(asked(calls)).toContain(`${LIST}?priority=high`));
    select("Status", "open");
    expect(await screen.findByText("Open and high")).toBeTruthy();
    expect(asked(calls)).toContain(`${LIST}?status=open&priority=high`);
  });

  it("filters by the dates the reports were sent", async () => {
    const { calls } = await openPage({
      [`${LIST}?sent_from=2026-12-10`]: pageOf([row(4)]),
      [`${LIST}?sent_from=2026-12-10&sent_to=2026-12-11`]: pageOf([row(5, { title: "Inside the dates" })]),
    });
    select("Sent from", "2026-12-10");
    await waitFor(() => expect(asked(calls)).toContain(`${LIST}?sent_from=2026-12-10`));
    select("Sent to", "2026-12-11");
    expect(await screen.findByText("Inside the dates")).toBeTruthy();
  });

  it("searches for words when the person presses Search", async () => {
    const { calls } = await openPage({ [`${LIST}?q=pump+hatchery`]: pageOf([row(6, { title: "Pump in the hatchery" })]) });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "  pump hatchery " } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("Pump in the hatchery")).toBeTruthy();
    expect(asked(calls)).toContain(`${LIST}?q=pump+hatchery`);
  });

  it("sorts oldest first or by priority, and newest first needs nothing in the address", async () => {
    const { calls } = await openPage({
      [`${LIST}?sort=oldest`]: pageOf([row(1, { title: "The oldest" })]),
      [`${LIST}?sort=priority`]: pageOf([row(2, { title: "The most urgent" })]),
    });
    select("Sort", "oldest");
    expect(await screen.findByText("The oldest")).toBeTruthy();
    select("Sort", "priority");
    expect(await screen.findByText("The most urgent")).toBeTruthy();
    select("Sort", "newest");
    await waitFor(() => expect(asked(calls).at(-1)).toBe(LIST));
  });

  it("starts from the address and shows its filters in the controls", async () => {
    const { calls } = await openPage({ [`${LIST}?q=tap&status=fixed&page=2`]: pageOf([row(8, { title: "A fixed tap" })], { total: 30, page: 2, pages: 2 }) }, {
      entry: "/dashboard?page=2&status=fixed&q=tap",
    });
    expect(await screen.findByText("A fixed tap")).toBeTruthy();
    expect(asked(calls)).toContain(`${LIST}?q=tap&status=fixed&page=2`);
    expect(screen.getByLabelText("Search").value).toBe("tap");
    expect(screen.getByLabelText("Status").value).toBe("fixed");
  });

  it("offers Clear filters only while filtering, and clears them all", async () => {
    const { calls } = await openPage({ [`${LIST}?priority=high`]: pageOf([row(4)]) });
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    select("Priority", "high");
    fireEvent.click(await screen.findByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(asked(calls).at(-1)).toBe(LIST));
    expect(screen.getByLabelText("Priority").value).toBe("");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("goes back to the first page when a filter changes", async () => {
    const { calls } = await openPage(
      {
        [`${LIST}?page=2`]: pageOf(rowsFrom(26, 30), { total: 30, page: 2, pages: 2 }),
        [`${LIST}?priority=high`]: pageOf([row(4)]),
      },
      { entry: "/dashboard?page=2" },
    );
    await screen.findByText("Showing 26 to 30 of 30 reports");
    select("Priority", "high");
    await waitFor(() => expect(asked(calls)).toContain(`${LIST}?priority=high`));
  });

  it("says when nothing matches the filters", async () => {
    await openPage({ [`${LIST}?status=closed`]: pageOf([], { total: 0 }) });
    select("Status", "closed");
    expect(await screen.findByText("No reports match these filters.")).toBeTruthy();
  });

  it("says when there are no reports at all", async () => {
    await openPage({ [LIST]: pageOf([], { total: 0 }) });
    expect(await screen.findByText("No reports have been sent yet.")).toBeTruthy();
  });

  it("offers a retry when the server cannot be reached, then shows the list", async () => {
    let attempts = 0;
    mockApi({
      "GET /api/auth/me": jsonResponse(200, MANAGER_ME),
      [LIST]: () => (++attempts === 1 ? new TypeError("Failed to fetch") : pageOf([row(3, { title: "After the retry" })])),
    });
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("After the retry")).toBeTruthy();
  });

  it("shows the server's message when the dates are the wrong way round", async () => {
    await openPage(
      {
        [`${LIST}?sent_from=2026-12-11&sent_to=2026-12-10`]: jsonResponse(422, {
          detail: [{ field: "sent_from", message: "The first date must not be after the last date." }],
        }),
      },
      { entry: "/dashboard?sent_from=2026-12-11&sent_to=2026-12-10" },
    );
    expect((await screen.findByRole("alert")).textContent).toBe("The first date must not be after the last date.");
  });

  it("shows the last page, and puts that in the address, when the page asked for is past the end", async () => {
    const { calls } = await openPage(
      {
        [`${LIST}?page=99`]: pageOf(rowsFrom(51, 60), { total: 60, page: 3, pages: 3 }),
        [`${LIST}?page=3`]: pageOf(rowsFrom(51, 60), { total: 60, page: 3, pages: 3 }),
      },
      { entry: "/dashboard?page=99" },
    );
    expect(await screen.findByText("Showing 51 to 60 of 60 reports")).toBeTruthy();
    await waitFor(() => expect(asked(calls)).toContain(`${LIST}?page=3`));
    expect(asked(calls).length).toBeLessThanOrEqual(3);
  });

  it("opens a report when its title is pressed", async () => {
    const id = "00000000-0000-0000-0000-000000000003";
    await openPage({
      [`GET /api/requests/${id}`]: jsonResponse(200, {
        ...row(3),
        description: "It stopped this morning.",
        reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
        photos: [],
        edited_at: null,
        edits: [],
      }),
    });
    fireEvent.click(await screen.findByRole("link", { name: "Fault number 3" }));
    expect(await screen.findByRole("heading", { name: "Request 3" })).toBeTruthy();
  });
});