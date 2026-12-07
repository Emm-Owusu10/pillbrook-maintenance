import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { ADMIN_ME, jsonResponse, ME, mockApi, TOKEN } from "../test/mockApi.js";

const RESET = "POST /api/admin/users/reset-password";
const RESULT = {
  name: "Ama Mensah",
  email: "ama@farm-mail.org",
  temporary_password: "k7qm-4trx-9wbh-2npd",
  expires_at: "2026-11-19T05:20:42.791246Z",
};

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search + location.hash}</p>;
}

function renderAt(entry = "/admin/reset-password") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
      <Where />
    </MemoryRouter>,
  );
}

const create = () => fireEvent.click(screen.getByRole("button", { name: "Create temporary password" }));
const resetCalls = (calls) => calls.filter((c) => c.key === RESET);

async function openPage(routes = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, ADMIN_ME), ...routes });
  renderAt();
  await screen.findByLabelText("Person's email address");
  return mocked;
}

function typeEmail(value = "ama@farm-mail.org") {
  fireEvent.change(screen.getByLabelText("Person's email address"), { target: { value } });
}

describe("Administrator: reset a password", () => {
  it("shows the header link to an Administrator but not to a Farm User", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ADMIN_ME) });
    const first = renderAt("/");
    expect(await screen.findByRole("link", { name: "Reset a password" })).toBeTruthy();
    first.unmount();

    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt("/");
    await screen.findByRole("heading", { name: "Welcome, Ama Mensah" });
    expect(screen.queryByRole("link", { name: "Reset a password" })).toBeNull();
  });

  it("tells a Farm User who opens the address that they do not have permission", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "You don't have permission" })).toBeTruthy();
    expect(screen.queryByLabelText("Person's email address")).toBeNull();
  });

  it("shows the temporary password once, with who it is for, when it ends and a warning, and no copy button", async () => {
    const { calls } = await openPage({ [RESET]: jsonResponse(200, RESULT) });
    typeEmail("  ama@farm-mail.org ");
    create();
    expect((await screen.findByTestId("temporary-password")).textContent).toBe("k7qm-4trx-9wbh-2npd");
    expect(screen.getByText("Ama Mensah", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText(/Valid until/)).toBeTruthy();
    expect(screen.getByText(/shown only once/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /copy/i })).toBeNull();
    const sent = resetCalls(calls)[0];
    expect(JSON.parse(sent.options.body)).toEqual({ email: "ama@farm-mail.org" });
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("removes the password from the screen when the Administrator presses Done", async () => {
    await openPage({ [RESET]: jsonResponse(200, RESULT) });
    typeEmail();
    create();
    await screen.findByTestId("temporary-password");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("k7qm-4trx-9wbh-2npd")).toBeNull();
    expect(screen.getByLabelText("Person's email address").value).toBe("");
  });

  it("shows the server's explanation for an unknown address, the Administrator's own account and a deactivated account", async () => {
    const answers = [
      jsonResponse(404, { detail: "No account has that email address." }),
      jsonResponse(400, { detail: "Use Change password for your own account." }),
      jsonResponse(409, { detail: "That account is deactivated." }),
    ];
    let attempt = 0;
    await openPage({ [RESET]: () => answers[attempt++] });
    for (const expected of ["No account has that email address.", "Use Change password for your own account.", "That account is deactivated."]) {
      typeEmail();
      create();
      await screen.findByText(expected);
      expect(screen.getByRole("alert").textContent).toBe(expected);
    }
  });

  it("asks for an address instead of sending an empty form", async () => {
    const { calls } = await openPage({ [RESET]: jsonResponse(200, RESULT) });
    create();
    expect((await screen.findByRole("alert")).textContent).toBe("Enter the person's email address.");
    expect(resetCalls(calls)).toHaveLength(0);
  });

  it("says when the server cannot be reached and keeps the address", async () => {
    await openPage({ [RESET]: new TypeError("Failed to fetch") });
    typeEmail();
    create();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    expect(screen.getByLabelText("Person's email address").value).toBe("ama@farm-mail.org");
  });

  it("disables the button while working and sends only one request", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(200, RESULT));
    });
    const { calls } = await openPage({ [RESET]: () => pending });
    typeEmail();
    create();
    const busy = await screen.findByRole("button", { name: "Creating..." });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(resetCalls(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId("temporary-password")).toBeTruthy();
  });

  it("never puts the password in browser storage or the address bar", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openPage({ [RESET]: jsonResponse(200, RESULT) });
    typeEmail();
    create();
    await screen.findByTestId("temporary-password");
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(screen.getByTestId("where").textContent).toBe("/admin/reset-password");
  });

  it("clears the password when the Administrator leaves the page", async () => {
    await openPage({ [RESET]: jsonResponse(200, RESULT) });
    typeEmail();
    create();
    await screen.findByTestId("temporary-password");
    fireEvent.click(screen.getByRole("link", { name: "My account" }));
    await screen.findByRole("heading", { name: "My account" });
    fireEvent.click(screen.getByRole("link", { name: "Reset a password" }));
    expect(await screen.findByLabelText("Person's email address")).toBeTruthy();
    expect(screen.queryByText("k7qm-4trx-9wbh-2npd")).toBeNull();
  });
});