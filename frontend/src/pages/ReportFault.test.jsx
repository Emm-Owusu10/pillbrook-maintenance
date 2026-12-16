import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, TOKEN } from "../test/mockApi.js";

const CREATED = {
  request_id: "66666666-6666-6666-6666-666666666666",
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
const SEND = "POST /api/requests";
const OPEN = `GET /api/requests/${CREATED.request_id}`;
const TYPED = {
  title: CREATED.title,
  description: CREATED.description,
  location: CREATED.location,
  priority: "high",
};

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search + location.hash}</p>;
}

function renderAt(entry = "/requests/new") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
      <Where />
    </MemoryRouter>,
  );
}

async function openForm(routes = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, ME), ...routes });
  renderAt();
  await screen.findByRole("heading", { name: "Report a fault" });
  return mocked;
}

function fill({ title = TYPED.title, description = TYPED.description, location = TYPED.location, priority = "high" } = {}) {
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: title } });
  fireEvent.change(screen.getByLabelText("What is wrong?"), { target: { value: description } });
  fireEvent.change(screen.getByLabelText("Where is it?"), { target: { value: location } });
  if (priority) fireEvent.click(screen.getByRole("radio", { name: new RegExp(`^${priority}`, "i") }));
}

const send = () => fireEvent.click(screen.getByRole("button", { name: "Send report" }));
const sendCalls = (calls) => calls.filter((c) => c.key === SEND);

describe("Report a fault page", () => {
  it("shows the form with three priority choices and their meanings, none chosen yet", async () => {
    await openForm();
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios.some((radio) => radio.checked)).toBe(false);
    expect(screen.getByRole("radio", { name: /^Low/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^Medium/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^High/ })).toBeTruthy();
    expect(screen.getByText("Can wait")).toBeTruthy();
    expect(screen.getByText("Needs fixing this week")).toBeTruthy();
    expect(screen.getByText("Affects fish, safety or production now")).toBeTruthy();
    expect(screen.getByText("0 of 2000")).toBeTruthy();
    expect(screen.getByLabelText("Title").getAttribute("maxlength")).toBe("100");
    expect(screen.getByLabelText("Where is it?").getAttribute("maxlength")).toBe("100");
    expect(screen.getByLabelText("What is wrong?").getAttribute("maxlength")).toBe("2000");
  });

  it("lets only one priority be chosen at a time", async () => {
    await openForm();
    fireEvent.click(screen.getByRole("radio", { name: /^Low/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^High/ }));
    expect(screen.getByRole("radio", { name: /^Low/ }).checked).toBe(false);
    expect(screen.getByRole("radio", { name: /^High/ }).checked).toBe(true);
  });

  it("counts the characters of the description as they are typed", async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText("What is wrong?"), { target: { value: "Hello there!" } });
    expect(screen.getByText("12 of 2000")).toBeTruthy();
  });

  it("sends the report as typed with the handshake word, then opens the request with a notice", async () => {
    const { calls } = await openForm({ [SEND]: jsonResponse(201, CREATED), [OPEN]: jsonResponse(200, CREATED) });
    fill();
    send();
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your report was sent.");
    const sent = sendCalls(calls)[0];
    expect(JSON.parse(sent.options.body)).toEqual(TYPED);
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("shows each problem next to its field, puts the cursor on the first, and keeps everything typed", async () => {
    await openForm({
      [SEND]: jsonResponse(422, {
        detail: [
          { field: "title", message: "Enter a title of 3 to 100 characters." },
          { field: "description", message: "Describe the fault in 10 to 2,000 characters." },
          { field: "location", message: "Enter where the fault is (1 to 100 characters)." },
          { field: "priority", message: "Choose a priority: Low, Medium or High." },
        ],
      }),
    });
    fill({ title: "ab", description: "short", location: "x", priority: null });
    send();
    expect(await screen.findByText("Enter a title of 3 to 100 characters.")).toBeTruthy();
    expect(screen.getByText("Describe the fault in 10 to 2,000 characters.")).toBeTruthy();
    expect(screen.getByText("Enter where the fault is (1 to 100 characters).")).toBeTruthy();
    expect(screen.getByText("Choose a priority: Low, Medium or High.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Title"));
    expect(screen.getByLabelText("Title").value).toBe("ab");
    expect(screen.getByLabelText("What is wrong?").value).toBe("short");
    expect(screen.getByLabelText("Where is it?").value).toBe("x");
  });

  it("puts the cursor on the priority choices when only the priority is missing", async () => {
    await openForm({
      [SEND]: jsonResponse(422, { detail: [{ field: "priority", message: "Choose a priority: Low, Medium or High." }] }),
    });
    fill({ priority: null });
    send();
    expect(await screen.findByText("Choose a priority: Low, Medium or High.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: /^Low/ }));
    expect(screen.getByLabelText("Title").value).toBe(TYPED.title);
  });

  it("explains a double send and keeps what was typed", async () => {
    await openForm({
      [SEND]: jsonResponse(409, { detail: "You already sent this report a moment ago. It is Request 1." }),
    });
    fill();
    send();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "You already sent this report a moment ago. It is Request 1.",
    );
    expect(screen.getByLabelText("Title").value).toBe(TYPED.title);
    expect(screen.getByRole("radio", { name: /^High/ }).checked).toBe(true);
  });

  it("shows how long to wait after too many reports", async () => {
    await openForm({
      [SEND]: jsonResponse(429, { detail: "You have sent 20 reports in the last hour. Please try again in about 12 minutes." }),
    });
    fill();
    send();
    expect((await screen.findByRole("alert")).textContent).toContain("20 reports in the last hour");
    expect(screen.getByLabelText("What is wrong?").value).toBe(TYPED.description);
  });

  it("shows the server's words for any other refusal", async () => {
    await openForm({
      [SEND]: jsonResponse(403, { detail: "The request could not be verified. Reload the page and try again." }),
    });
    fill();
    send();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The request could not be verified. Reload the page and try again.",
    );
  });

  it("says when the server cannot be reached and keeps what was typed", async () => {
    await openForm({ [SEND]: new TypeError("Failed to fetch") });
    fill();
    send();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server cannot be reached. Please try again later. What you typed is still here.",
    );
    expect(screen.getByLabelText("Where is it?").value).toBe(TYPED.location);
    expect(screen.getByRole("radio", { name: /^High/ }).checked).toBe(true);
  });

  it("disables the button while sending and sends only one request", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(201, CREATED));
    });
    const { calls } = await openForm({ [SEND]: () => pending, [OPEN]: jsonResponse(200, CREATED) });
    fill();
    send();
    const busy = await screen.findByRole("button", { name: "Sending..." });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(sendCalls(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
  });

  it("never writes to browser storage and keeps the text out of the address", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openForm({ [SEND]: jsonResponse(201, CREATED), [OPEN]: jsonResponse(200, CREATED) });
    fill();
    expect(screen.getByTestId("where").textContent).toBe("/requests/new");
    send();
    await screen.findByRole("heading", { name: "Request 7" });
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(screen.getByTestId("where").textContent).toBe(`/requests/${CREATED.request_id}`);
  });

  it("sends a signed-out visitor to the sign-in page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(401, { detail: "Not signed in." }) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("is reachable from the header and from a button on the home page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt("/");
    await screen.findByRole("heading", { name: "Welcome, Ama Mensah" });
    expect(within(screen.getByRole("navigation")).getByRole("link", { name: "Report a fault" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("main")).getByRole("link", { name: "Report a fault" }));
    expect(await screen.findByRole("heading", { name: "Report a fault" })).toBeTruthy();
  });
});