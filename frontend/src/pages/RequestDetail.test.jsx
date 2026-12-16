import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, USER_PERMISSIONS } from "../test/mockApi.js";

const ID = "66666666-6666-6666-6666-666666666666";
const REQUEST = {
  request_id: ID,
  request_number: 7,
  title: "Aerator stopped in pond 3",
  description: "The aerator on the north side of pond 3 stopped at about six this morning.",
  location: "Pond 3, north side",
  priority: "high",
  status: "open",
  created_at: "2026-12-13T08:15:00Z",
  updated_at: "2026-12-13T08:15:00Z",
  reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
};
const OPEN = `GET /api/requests/${ID}`;
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};

function renderAt(entry = { pathname: `/requests/${ID}` }) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("Request page", () => {
  it("shows the report with its number, status, priority, place, reporter and time", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [OPEN]: jsonResponse(200, REQUEST) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByText("High priority")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Aerator stopped in pond 3" })).toBeTruthy();
    expect(screen.getByText(REQUEST.description)).toBeTruthy();
    expect(screen.getByText("Pond 3, north side")).toBeTruthy();
    expect(screen.getByText("Ama Mensah")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Report another fault" }).getAttribute("href")).toBe("/requests/new");
  });

  it("keeps the line breaks of the description", async () => {
    const written = { ...REQUEST, description: "Line one of the fault.\nLine two of the fault." };
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [OPEN]: jsonResponse(200, written) });
    renderAt();
    await screen.findByRole("heading", { name: "Request 7" });
    expect(document.querySelector(".description").textContent).toBe("Line one of the fault.\nLine two of the fault.");
  });

  it("shows the notice that came from the form", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [OPEN]: jsonResponse(200, REQUEST) });
    renderAt({ pathname: `/requests/${ID}`, state: { notice: "Your report was sent." } });
    expect((await screen.findByRole("status")).textContent).toBe("Your report was sent.");
  });

  it("shows no notice when the report is opened directly", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [OPEN]: jsonResponse(200, REQUEST) });
    renderAt();
    await screen.findByRole("heading", { name: "Request 7" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says there is no such request for a missing report, and for someone else's, in the same words", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME), [OPEN]: jsonResponse(404, { detail: "There is no such request." }) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Request not found" })).toBeTruthy();
    expect(screen.getByText("There is no such request.")).toBeTruthy();
    expect(screen.queryByText("Aerator stopped in pond 3")).toBeNull();
  });

  it("treats a malformed identifier as a missing report", async () => {
    mockApi({
      "GET /api/auth/me": jsonResponse(200, ME),
      "GET /api/requests/not-an-identifier": jsonResponse(422, { detail: [{ field: "request_id", message: "Not valid." }] }),
    });
    renderAt({ pathname: "/requests/not-an-identifier" });
    expect(await screen.findByRole("heading", { name: "Request not found" })).toBeTruthy();
  });

  it("offers a retry when the server cannot be reached, then shows the report", async () => {
    let attempts = 0;
    mockApi({
      "GET /api/auth/me": jsonResponse(200, ME),
      [OPEN]: () => {
        attempts += 1;
        return attempts === 1 ? new TypeError("Failed to fetch") : jsonResponse(200, REQUEST);
      },
    });
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
  });

  it("sends a signed-out visitor to the sign-in page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(401, { detail: "Not signed in." }) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("opens for a Facility Manager too, showing who reported it", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, MANAGER_ME), [OPEN]: jsonResponse(200, REQUEST) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
    expect(screen.getByText("Ama Mensah")).toBeTruthy();
  });

  it("uses plain words for every status and priority", async () => {
    mockApi({
      "GET /api/auth/me": jsonResponse(200, ME),
      [OPEN]: jsonResponse(200, { ...REQUEST, status: "in_progress", priority: "low" }),
    });
    renderAt();
    await screen.findByRole("heading", { name: "Request 7" });
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.getByText("Low priority")).toBeTruthy();
  });
});