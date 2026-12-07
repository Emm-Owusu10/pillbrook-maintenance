import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, mockApi } from "../test/mockApi.js";

const TOKEN = "B".repeat(43);
const NEW = "kiwi lemon river stone";
const SIGNED_OUT = jsonResponse(401, { detail: "Not signed in." });
const RESET = "POST /api/auth/reset-password";
const INVALID = jsonResponse(400, { detail: "This link is not valid or has expired." });

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search + location.hash}</p>;
}

function renderAt(entry) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
      <Where />
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const resetCalls = (calls) => calls.filter((c) => c.key === RESET);

function fill({ next = NEW, repeat = next } = {}) {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Repeat the new password"), { target: { value: repeat } });
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

async function openLink(routes = {}) {
  const mocked = mockApi({ "GET /api/auth/me": SIGNED_OUT, ...routes });
  renderAt(`/reset-password#token=${TOKEN}`);
  await screen.findByRole("heading", { name: "Choose a new password" });
  return mocked;
}

describe("Choose a new password page (from an emailed link)", () => {
  it("takes the code out of the address bar at once", async () => {
    await openLink();
    expect(where()).toBe("/reset-password");
  });

  it("sends the code once with the new password and then goes to sign-in with a notice", async () => {
    const { calls } = await openLink({ [RESET]: jsonResponse(204) });
    fill();
    save();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your password has been changed. You can now sign in.");
    expect(resetCalls(calls)).toHaveLength(1);
    expect(JSON.parse(resetCalls(calls)[0].options.body)).toEqual({ token: TOKEN, new_password: NEW });
  });

  it("will not send when the two passwords differ", async () => {
    const { calls } = await openLink({ [RESET]: jsonResponse(204) });
    fill({ repeat: "something else entirely" });
    save();
    expect((await screen.findByRole("alert")).textContent).toBe("The two passwords do not match.");
    expect(resetCalls(calls)).toHaveLength(0);
  });

  it("will not send an empty password", async () => {
    const { calls } = await openLink({ [RESET]: jsonResponse(204) });
    save();
    expect((await screen.findByRole("alert")).textContent).toBe("Enter the new password.");
    expect(resetCalls(calls)).toHaveLength(0);
  });

  it("shows the problems with a weak password, empties the boxes, and lets the person try again with the same link", async () => {
    let attempts = 0;
    const { calls } = await openLink({
      [RESET]: () => {
        attempts += 1;
        return attempts === 1
          ? jsonResponse(422, { detail: [{ field: "new_password", message: "Use at least 15 characters." }] })
          : jsonResponse(204);
      },
    });
    fill({ next: "short" });
    save();
    expect(await screen.findByText("Use at least 15 characters.")).toBeTruthy();
    expect(screen.getByLabelText("New password").value).toBe("");
    fill();
    save();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(resetCalls(calls).map((c) => JSON.parse(c.options.body).token)).toEqual([TOKEN, TOKEN]);
  });

  it("explains an invalid or expired link and offers a new one", async () => {
    await openLink({ [RESET]: INVALID });
    fill();
    save();
    expect(await screen.findByRole("heading", { name: "This link is not valid" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("This link is not valid or has expired.");
    expect(screen.getByRole("link", { name: "Ask for a new link" }).getAttribute("href")).toBe("/forgot-password");
  });

  it("explains how to get a link when the address has no code, without sending anything", async () => {
    const { calls } = mockApi({ "GET /api/auth/me": SIGNED_OUT });
    renderAt("/reset-password");
    expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ask for a new link" })).toBeTruthy();
    expect(resetCalls(calls)).toHaveLength(0);
  });

  it("does not trust a code that cannot be real", async () => {
    const { calls } = mockApi({ "GET /api/auth/me": SIGNED_OUT });
    renderAt("/reset-password#token=abc");
    expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeTruthy();
    expect(resetCalls(calls)).toHaveLength(0);
  });

  it("says when the server cannot be reached and keeps the form", async () => {
    await openLink({ [RESET]: new TypeError("Failed to fetch") });
    fill();
    save();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    expect(screen.getByLabelText("New password").value).toBe(NEW);
  });

  it("disables the button while saving and never writes to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(204));
    });
    const { calls } = await openLink({ [RESET]: () => pending });
    fill();
    save();
    const busy = await screen.findByRole("button", { name: "Saving..." });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(resetCalls(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    await screen.findByRole("heading", { name: "Sign in" });
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});