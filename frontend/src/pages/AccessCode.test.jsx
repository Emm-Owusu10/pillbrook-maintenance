import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { ADMIN_ME, jsonResponse, ME, mockApi, TOKEN, USER_PERMISSIONS } from "../test/mockApi.js";

const CODE = "/api/farm/access-code";
const VIEW = `GET ${CODE}`;
const CHANGE = `PUT ${CODE}`;
const SET = { state: "set", access_code: "K7QM-4TRX-9WBH", updated_at: "2026-12-09T10:00:00Z" };
const NEW = { state: "set", access_code: "ABCD-EFGH-JKMN", updated_at: "2026-12-10T10:00:00Z" };
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, name: "Yaw Asare", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_access_code", "view_all_requests"],
};

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search + location.hash}</p>;
}

function renderAt(entry = "/farm/access-code") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
      <Where />
    </MemoryRouter>,
  );
}

async function openPage(me = ADMIN_ME, routes = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, me), ...routes });
  renderAt();
  await screen.findByRole("heading", { name: "Farm access code" });
  return mocked;
}

const codeCalls = (calls, method) => calls.filter((c) => c.key === `${method} ${CODE}`);

describe("Farm access code page", () => {
  it("keeps the code hidden until Show code is pressed, and says that looking is recorded", async () => {
    const { calls } = await openPage(ADMIN_ME, { [VIEW]: jsonResponse(200, SET) });
    expect(screen.queryByTestId("access-code")).toBeNull();
    expect(codeCalls(calls, "GET")).toHaveLength(0);
    expect(screen.getByText(/recorded in the audit log/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    expect((await screen.findByTestId("access-code")).textContent).toBe("K7QM-4TRX-9WBH");
    expect(codeCalls(calls, "GET")).toHaveLength(1);
    expect(screen.getByText(/Last changed/)).toBeTruthy();
  });

  it("takes the code off the screen again when Hide code is pressed", async () => {
    await openPage(ADMIN_ME, { [VIEW]: jsonResponse(200, SET) });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    await screen.findByTestId("access-code");
    fireEvent.click(screen.getByRole("button", { name: "Hide code" }));
    expect(screen.queryByTestId("access-code")).toBeNull();
    expect(screen.getByRole("button", { name: "Show code" })).toBeTruthy();
  });

  it("lets a Facility Manager look at the code but not change it", async () => {
    await openPage(MANAGER_ME, { [VIEW]: jsonResponse(200, SET) });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    expect((await screen.findByTestId("access-code")).textContent).toBe("K7QM-4TRX-9WBH");
    expect(screen.getByText("Only the Administrator can change the code.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make a new code" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Type my own code" })).toBeNull();
  });

  it("tells Staff that they do not have permission", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ME) });
    renderAt();
    expect(await screen.findByRole("heading", { name: "You don't have permission" })).toBeTruthy();
  });

  it("explains that no code is set and offers the Administrator a way to make one", async () => {
    await openPage(ADMIN_ME, { [VIEW]: jsonResponse(200, { state: "not_set", access_code: null, updated_at: null }) });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    expect(await screen.findByText(/No code has been set yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make a new code" })).toBeTruthy();
  });

  it("explains that the stored code can no longer be read", async () => {
    await openPage(ADMIN_ME, { [VIEW]: jsonResponse(200, { state: "unreadable", access_code: null, updated_at: "2026-12-09T10:00:00Z" }) });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    expect(await screen.findByText(/can no longer be read/)).toBeTruthy();
  });

  it("asks before making a new code, then makes it and shows it", async () => {
    const { calls } = await openPage(ADMIN_ME, { [CHANGE]: jsonResponse(200, NEW) });
    fireEvent.click(screen.getByRole("button", { name: "Make a new code" }));
    const panel = await screen.findByRole("group", { name: "Make a new code?" });
    expect(panel.textContent).toContain("stops working at once");
    expect(codeCalls(calls, "PUT")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Yes, make a new code" }));
    expect((await screen.findByTestId("access-code")).textContent).toBe("ABCD-EFGH-JKMN");
    expect(screen.getByRole("status").textContent).toBe("A new code has been made. The old code no longer works.");
    const sent = codeCalls(calls, "PUT")[0];
    expect(JSON.parse(sent.options.body)).toEqual({});
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("sends nothing when making a new code is cancelled", async () => {
    const { calls } = await openPage(ADMIN_ME, { [CHANGE]: jsonResponse(200, NEW) });
    fireEvent.click(screen.getByRole("button", { name: "Make a new code" }));
    await screen.findByRole("group", { name: "Make a new code?" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("button", { name: "Make a new code" })).toBeTruthy();
    expect(codeCalls(calls, "PUT")).toHaveLength(0);
  });

  it("saves a code the Administrator types, in capitals, and shows what was saved", async () => {
    const { calls } = await openPage(ADMIN_ME, {
      [CHANGE]: jsonResponse(200, { ...NEW, access_code: "FARM-GATE-2026" }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Type my own code" }));
    fireEvent.change(screen.getByLabelText("New access code"), { target: { value: " farm-gate-2026 " } });
    fireEvent.click(screen.getByRole("button", { name: "Save code" }));
    expect((await screen.findByTestId("access-code")).textContent).toBe("FARM-GATE-2026");
    expect(JSON.parse(codeCalls(calls, "PUT")[0].options.body)).toEqual({ code: "FARM-GATE-2026" });
    expect(screen.queryByLabelText("New access code")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("The new code has been saved. The old code no longer works.");
  });

  it("shows the server's reason next to the box when a typed code is refused", async () => {
    await openPage(ADMIN_ME, {
      [CHANGE]: jsonResponse(422, { detail: [{ field: "code", message: "The code must be 10 to 32 letters or digits." }] }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Type my own code" }));
    fireEvent.change(screen.getByLabelText("New access code"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Save code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The code must be 10 to 32 letters or digits.");
    expect(screen.getByLabelText("New access code").value).toBe("SHORT");
    expect(screen.queryByTestId("access-code")).toBeNull();
  });

  it("asks for a code instead of saving an empty box", async () => {
    const { calls } = await openPage(ADMIN_ME, { [CHANGE]: jsonResponse(200, NEW) });
    fireEvent.click(screen.getByRole("button", { name: "Type my own code" }));
    fireEvent.click(screen.getByRole("button", { name: "Save code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Type the new code, or choose Make a new code.");
    expect(codeCalls(calls, "PUT")).toHaveLength(0);
  });

  it("says when the server cannot be reached", async () => {
    await openPage(ADMIN_ME, { [VIEW]: new TypeError("Failed to fetch") });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    expect(screen.getByRole("button", { name: "Show code" })).toBeTruthy();
  });

  it("disables the button while loading and sends only one request", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(200, SET));
    });
    const { calls } = await openPage(ADMIN_ME, { [VIEW]: () => pending });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    const busy = await screen.findByRole("button", { name: "Loading..." });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(codeCalls(calls, "GET")).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId("access-code")).toBeTruthy();
  });

  it("never puts the code in browser storage or the address, and forgets it when the page is left", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openPage(ADMIN_ME, { [VIEW]: jsonResponse(200, SET) });
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    await screen.findByTestId("access-code");
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(screen.getByTestId("where").textContent).toBe("/farm/access-code");
    fireEvent.click(screen.getByRole("link", { name: "My account" }));
    await screen.findByRole("heading", { name: "My account" });
    fireEvent.click(screen.getByRole("link", { name: "Access code" }));
    expect(await screen.findByRole("button", { name: "Show code" })).toBeTruthy();
    expect(screen.queryByTestId("access-code")).toBeNull();
  });

  it("is reachable from the header for an Administrator", async () => {
    mockApi({ "GET /api/auth/me": jsonResponse(200, ADMIN_ME) });
    renderAt("/");
    fireEvent.click(await screen.findByRole("link", { name: "Access code" }));
    expect(await screen.findByRole("heading", { name: "Farm access code" })).toBeTruthy();
  });
});