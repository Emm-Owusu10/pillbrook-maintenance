import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, mockApi } from "../test/mockApi.js";

const SIGNED_OUT = jsonResponse(401, { detail: "Not signed in." });
const OPTIONS = "GET /api/auth/options";
const FORGOT = "POST /api/auth/forgot-password";
const MESSAGE = "If that address belongs to an account, an email with a link is on its way.";
const EMAIL_ON = jsonResponse(200, { email_reset_available: true });
const EMAIL_OFF = jsonResponse(200, { email_reset_available: false });

function renderApp(entry = "/forgot-password") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const forgotCalls = (calls) => calls.filter((c) => c.key === FORGOT);

describe("Forgot password page", () => {
  it("tells people to ask the Administrator while email is off, and offers no email box", async () => {
    mockApi({ "GET /api/auth/me": SIGNED_OUT, [OPTIONS]: EMAIL_OFF });
    renderApp();
    expect(await screen.findByRole("heading", { name: "Forgot your password?" })).toBeTruthy();
    expect(screen.getByText(/Ask the Administrator for a temporary password/)).toBeTruthy();
    expect(screen.queryByLabelText("Email address")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/login");
  });

  it("offers an email box when email is on and shows the server's answer", async () => {
    const { calls } = mockApi({
      "GET /api/auth/me": SIGNED_OUT,
      [OPTIONS]: EMAIL_ON,
      [FORGOT]: jsonResponse(202, { message: MESSAGE }),
    });
    renderApp();
    const box = await screen.findByLabelText("Email address");
    fireEvent.change(box, { target: { value: "  ama@farm-mail.org " } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect((await screen.findByRole("status")).textContent).toBe(MESSAGE);
    expect(JSON.parse(forgotCalls(calls)[0].options.body)).toEqual({ email: "ama@farm-mail.org" });
  });

  it("asks for an address instead of sending an empty form", async () => {
    const { calls } = mockApi({ "GET /api/auth/me": SIGNED_OUT, [OPTIONS]: EMAIL_ON, [FORGOT]: jsonResponse(202, { message: MESSAGE }) });
    renderApp();
    await screen.findByLabelText("Email address");
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Enter your email address.");
    expect(forgotCalls(calls)).toHaveLength(0);
  });

  it("offers a retry when the server cannot be reached, then recovers", async () => {
    let attempts = 0;
    mockApi({
      "GET /api/auth/me": SIGNED_OUT,
      [OPTIONS]: () => {
        attempts += 1;
        return attempts === 1 ? new TypeError("Failed to fetch") : EMAIL_OFF;
      },
    });
    renderApp();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Ask the Administrator for a temporary password/)).toBeTruthy();
  });

  it("says so when the request cannot be sent", async () => {
    mockApi({ "GET /api/auth/me": SIGNED_OUT, [OPTIONS]: EMAIL_ON, [FORGOT]: new TypeError("Failed to fetch") });
    renderApp();
    fireEvent.change(await screen.findByLabelText("Email address"), { target: { value: "ama@farm-mail.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The request could not be sent. Please try again later.");
  });

  it("is reachable from the sign-in page", async () => {
    mockApi({ "GET /api/auth/me": SIGNED_OUT, [OPTIONS]: EMAIL_OFF });
    renderApp("/login");
    fireEvent.click(await screen.findByRole("link", { name: "Forgot your password?" }));
    expect(await screen.findByRole("heading", { name: "Forgot your password?" })).toBeTruthy();
  });

  it("disables the button while sending", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(202, { message: MESSAGE }));
    });
    const { calls } = mockApi({ "GET /api/auth/me": SIGNED_OUT, [OPTIONS]: EMAIL_ON, [FORGOT]: () => pending });
    renderApp();
    fireEvent.change(await screen.findByLabelText("Email address"), { target: { value: "ama@farm-mail.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    const busy = await screen.findByRole("button", { name: "Sending..." });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(forgotCalls(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect(await screen.findByRole("status")).toBeTruthy();
  });
});