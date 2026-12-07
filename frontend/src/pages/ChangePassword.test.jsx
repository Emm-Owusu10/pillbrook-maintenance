import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, TOKEN } from "../test/mockApi.js";

const CHANGE = "POST /api/auth/change-password";
const OK = jsonResponse(204);
const OLD = "old password here";
const NEW = "kiwi lemon river stone";

function renderApp(entry = "/change-password") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function fill({ current = OLD, next = NEW, repeat = next } = {}) {
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Repeat the new password"), { target: { value: repeat } });
}

const submit = () => fireEvent.click(screen.getByRole("button", { name: "Change password" }));
const changeCalls = (calls) => calls.filter((c) => c.key === CHANGE);

async function openForm(routes = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, ME), ...routes });
  renderApp();
  await screen.findByLabelText("Current password");
  return mocked;
}

describe("Change password page", () => {
  it("shows the rules before the new password and hides the passwords until asked", async () => {
    await openForm();
    const next = screen.getByLabelText("New password");
    expect(next.getAttribute("aria-describedby")).toBe("password-rules");
    expect(document.getElementById("password-rules").textContent).toContain("At least 15 characters");
    expect(next.getAttribute("autocomplete")).toBe("new-password");
    expect(screen.getByLabelText("Current password").getAttribute("autocomplete")).toBe("current-password");
    const boxes = ["Current password", "New password", "Repeat the new password"].map((label) => screen.getByLabelText(label));
    expect(boxes.every((box) => box.type === "password")).toBe(true);
    fireEvent.click(screen.getByLabelText("Show passwords"));
    expect(boxes.every((box) => box.type === "text")).toBe(true);
  });

  it("changes the password, sends the handshake word and goes to the home page with a notice", async () => {
    const { calls } = await openForm({ [CHANGE]: OK });
    fill();
    submit();
    expect(await screen.findByRole("heading", { name: "Welcome, Ama Mensah" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your password has been changed.");
    const sent = changeCalls(calls)[0];
    expect(JSON.parse(sent.options.body)).toEqual({ current_password: OLD, new_password: NEW });
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("will not send when the two new passwords differ", async () => {
    const { calls } = await openForm({ [CHANGE]: OK });
    fill({ repeat: "something else entirely" });
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("The two new passwords do not match.");
    expect(changeCalls(calls)).toHaveLength(0);
  });

  it("will not send an incomplete form", async () => {
    const { calls } = await openForm({ [CHANGE]: OK });
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Enter your current password and the new one.");
    expect(changeCalls(calls)).toHaveLength(0);
  });

  it("shows a wrong current password next to that box, empties only it and puts the cursor there", async () => {
    await openForm({ [CHANGE]: jsonResponse(403, { detail: "The current password is not correct." }) });
    fill();
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("The current password is not correct.");
    expect(screen.getByLabelText("Current password").value).toBe("");
    expect(screen.getByLabelText("New password").value).toBe(NEW);
    expect(document.activeElement).toBe(screen.getByLabelText("Current password"));
  });

  it("shows every problem with the new password and empties only the new password boxes", async () => {
    await openForm({
      [CHANGE]: jsonResponse(422, {
        detail: [
          { field: "new_password", message: "Use at least 15 characters." },
          { field: "new_password", message: "Do not include your name, your email name, or the farm's name." },
        ],
      }),
    });
    fill();
    submit();
    expect(await screen.findByText("Use at least 15 characters.")).toBeTruthy();
    expect(screen.getByText("Do not include your name, your email name, or the farm's name.")).toBeTruthy();
    expect(screen.getByLabelText("New password").value).toBe("");
    expect(screen.getByLabelText("Repeat the new password").value).toBe("");
    expect(screen.getByLabelText("Current password").value).toBe(OLD);
    expect(document.activeElement).toBe(screen.getByLabelText("New password"));
  });

  it("shows how long the lock lasts after too many wrong guesses", async () => {
    await openForm({
      [CHANGE]: jsonResponse(429, { detail: "Too many failed attempts. Try again in 10 minutes." }),
    });
    fill();
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Too many failed attempts. Try again in 10 minutes.");
    expect(screen.getByLabelText("Current password").value).toBe(OLD);
  });

  it("says when the server cannot be reached and keeps what was typed", async () => {
    await openForm({ [CHANGE]: new TypeError("Failed to fetch") });
    fill();
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    expect(screen.getByLabelText("Current password").value).toBe(OLD);
    expect(screen.getByLabelText("New password").value).toBe(NEW);
  });

  it("disables the button while changing and sends only one request", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(OK);
    });
    const { calls } = await openForm({ [CHANGE]: () => pending });
    fill();
    submit();
    const busy = await screen.findByRole("button", { name: "Changing password..." });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(changeCalls(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect(await screen.findByRole("heading", { name: "Welcome, Ama Mensah" })).toBeTruthy();
  });

  it("never writes a password to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openForm({ [CHANGE]: OK });
    fill();
    submit();
    await screen.findByRole("heading", { name: "Welcome, Ama Mensah" });
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("is reachable from the header once signed in", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderApp("/");
    await screen.findByRole("heading", { name: "Welcome, Ama Mensah" });
    fireEvent.click(screen.getByRole("link", { name: "Change password" }));
    expect(await screen.findByRole("heading", { name: "Change password" })).toBeTruthy();
  });

  it("sends a signed-out visitor to the sign-in page", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(401, { detail: "Not signed in." }) });
    renderApp();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });
});