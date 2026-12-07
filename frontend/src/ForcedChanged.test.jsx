import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import { jsonResponse, ME, mockApi } from "./test/mockApi.js";

const TEMP_ME = { ...ME, must_change_password: true };
const CHANGE = "POST /api/auth/change-password";
const TEMPORARY = "k7qm-4trx-9wbh-2npd";
const NEW = "kiwi lemon river stone";

function renderApp(entry = "/") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function fill(current = TEMPORARY) {
  fireEvent.change(screen.getByLabelText("Temporary password"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: NEW } });
  fireEvent.change(screen.getByLabelText("Repeat the new password"), { target: { value: NEW } });
}

describe("A person who signed in with a temporary password", () => {
  it("sees only the page where they choose their own password, with their name and Sign out", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, TEMP_ME) });
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Choose your own password" })).toBeTruthy();
    expect(screen.getByText(/You signed in with a temporary password/)).toBeTruthy();
    expect(screen.getByLabelText("Temporary password").getAttribute("autocomplete")).toBe("off");
    expect(screen.getByText(/Ama Mensah/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("link", { name: "My account" })).toBeNull();
  });

  it("sees the same page whatever address they open", async () => {
    for (const entry of ["/account", "/status", "/register", "/admin/reset-password"]) {
      mockApi({ "GET /api/auth/me": jsonResponse(200, TEMP_ME) });
      const { unmount } = renderApp(entry);
      expect(await screen.findByRole("heading", { name: "Choose your own password" })).toBeTruthy();
      expect(screen.queryByRole("navigation")).toBeNull();
      unmount();
    }
  });

  it("is let in, with the notice, once the password has been changed", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, TEMP_ME), [CHANGE]: jsonResponse(204) });
    renderApp("/account");
    await screen.findByRole("heading", { name: "Choose your own password" });
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByRole("heading", { name: "Welcome, Ama Mensah" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your password has been changed.");
    expect(screen.getByRole("link", { name: "My account" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Choose your own password" })).toBeNull();
  });

  it("stays on that page when the temporary password was typed wrongly", async () => {
    mockApi({
      "GET /api/auth/me": jsonResponse(200, TEMP_ME),
      [CHANGE]: jsonResponse(403, { detail: "The current password is not correct." }),
    });
    renderApp();
    await screen.findByRole("heading", { name: "Choose your own password" });
    fill("abcd-efgh-jkmn-pqrs");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The current password is not correct.");
    expect(screen.getByRole("heading", { name: "Choose your own password" })).toBeTruthy();
  });

  it("can still sign out and goes back to the public page", async () => {
    const { calls } = mockApi({
      "GET /api/auth/me": jsonResponse(200, TEMP_ME),
      "POST /api/auth/logout": jsonResponse(204),
    });
    renderApp();
    await screen.findByRole("heading", { name: "Choose your own password" });
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Report and track maintenance faults" })).toBeTruthy();
    expect(calls.some((c) => c.key === "POST /api/auth/logout")).toBe(true);
  });
});