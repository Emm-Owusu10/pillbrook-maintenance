import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { ADMIN_ME, jsonResponse, ME, mockApi, TOKEN, USER_PERMISSIONS } from "../test/mockApi.js";

const row = (overrides) => ({
  email_verified: true,
  must_change_password: false,
  is_active: true,
  created_at: "2026-10-31T10:00:00Z",
  ...overrides,
});
const SELF = row({ user_id: ADMIN_ME.user.user_id, name: "Kofi Boateng", email: "kofi@farm-mail.org", role: "admin" });
const AMA = row({ user_id: "33333333-3333-3333-3333-333333333333", name: "Ama Mensah", email: "ama@farm-mail.org", role: "user", email_verified: false });
const YAW = row({ user_id: "44444444-4444-4444-4444-444444444444", name: "Yaw Asare", email: "yaw@farm-mail.org", role: "manager" });
const EFUA = row({ user_id: "55555555-5555-5555-5555-555555555555", name: "Efua Quaye", email: "efua@farm-mail.org", role: "user", is_active: false });
const LIST = { users: [AMA, EFUA, SELF, YAW], total: 4 };
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, user_id: YAW.user_id, name: "Yaw Asare", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_access_code", "view_all_requests"],
};

const USERS = "GET /api/admin/users";
const roleUrl = (person) => `PUT /api/admin/users/${person.user_id}/role`;
const deactivateUrl = (person) => `POST /api/admin/users/${person.user_id}/deactivate`;
const reactivateUrl = (person) => `POST /api/admin/users/${person.user_id}/reactivate`;
const RESET = "POST /api/admin/users/reset-password";
const RESULT = {
  name: "Ama Mensah",
  email: "ama@farm-mail.org",
  temporary_password: "k7qm-4trx-9wbh-2npd",
  expires_at: "2026-12-10T10:51:16Z",
};

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search + location.hash}</p>;
}

function renderAt(entry = "/admin/users") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <App />
      </AuthProvider>
      <Where />
    </MemoryRouter>,
  );
}

async function openPage(routes = {}, me = ADMIN_ME) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, me), [USERS]: jsonResponse(200, LIST), ...routes });
  renderAt();
  await screen.findByRole("table");
  return mocked;
}

const rowOf = (name) => screen.getByRole("row", { name: new RegExp(name) });
const changes = (calls) => calls.filter((c) => !c.key.startsWith("GET"));

describe("Users page", () => {
  it("lists everyone with their role, status and flags, and marks the Administrator's own row", async () => {
    await openPage();
    expect(screen.getByText("4 people")).toBeTruthy();
    const ama = rowOf("Ama Mensah");
    expect(within(ama).getByText("Active")).toBeTruthy();
    expect(within(ama).getByText("Email not confirmed")).toBeTruthy();
    expect(within(ama).getByLabelText("Role for Ama Mensah").value).toBe("user");
    expect(within(rowOf("Efua Quaye")).getByText("Deactivated")).toBeTruthy();
    const self = rowOf("Kofi Boateng");
    expect(within(self).getByText("You")).toBeTruthy();
    expect(within(self).getByText("Administrator")).toBeTruthy();
    expect(within(self).queryByRole("button")).toBeNull();
    expect(within(self).queryByRole("combobox")).toBeNull();
  });

  it("offers Reset password and Deactivate for active people, and Reactivate for a deactivated person", async () => {
    await openPage();
    const ama = within(rowOf("Ama Mensah"));
    expect(ama.getByRole("button", { name: "Reset password" })).toBeTruthy();
    expect(ama.getByRole("button", { name: "Deactivate" })).toBeTruthy();
    const efua = within(rowOf("Efua Quaye"));
    expect(efua.getByRole("button", { name: "Reactivate" })).toBeTruthy();
    expect(efua.queryByRole("button", { name: "Reset password" })).toBeNull();
  });

  it("uses the wide page layout", async () => {
    await openPage();
    expect(screen.getByRole("main").className).toContain("wide");
  });

  it("searches and filters by asking the server", async () => {
    const { calls } = await openPage({
      [`${USERS}?role=manager`]: jsonResponse(200, { users: [YAW], total: 1 }),
      [`${USERS}?status=inactive`]: jsonResponse(200, { users: [EFUA], total: 1 }),
      [`${USERS}?q=ama`]: jsonResponse(200, { users: [AMA], total: 1 }),
    });
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "manager" } });
    await waitFor(() => expect(screen.queryByText("Ama Mensah")).toBeNull());
    expect(await screen.findByText("Yaw Asare")).toBeTruthy();
    expect(screen.getByText("1 person")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "inactive" } });
    expect(await screen.findByText("Efua Quaye")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Yaw Asare")).toBeNull());

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "all" } });
    await screen.findByText("Yaw Asare");
    fireEvent.change(screen.getByLabelText("Search by name or email"), { target: { value: "  ama " } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.queryByText("Yaw Asare")).toBeNull());
    expect(screen.getByText("Ama Mensah")).toBeTruthy();

    const asked = calls.filter((c) => c.key.startsWith("GET /api/admin/users")).map((c) => c.key);
    expect(asked).toEqual(
      expect.arrayContaining([`${USERS}?role=manager`, `${USERS}?status=inactive`, `${USERS}?q=ama`]),
    );
  });

  it("says so when nobody matches", async () => {
    await openPage({ [`${USERS}?q=zzz`]: jsonResponse(200, { users: [], total: 0 }) });
    fireEvent.change(screen.getByLabelText("Search by name or email"), { target: { value: "zzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("No one matches these filters.")).toBeTruthy();
  });

  it("offers a retry when the server cannot be reached, then shows the list", async () => {
    let attempts = 0;
    mockApi({
      "GET /api/auth/me": jsonResponse(200, ADMIN_ME),
      [USERS]: () => {
        attempts += 1;
        return attempts === 1 ? new TypeError("Failed to fetch") : jsonResponse(200, LIST);
      },
    });
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toBe("The server cannot be reached. Please try again later.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table")).toBeTruthy();
  });

  it("asks before changing a role, then changes it and says so", async () => {
    const { calls } = await openPage({ [roleUrl(AMA)]: jsonResponse(200, { ...AMA, role: "manager" }) });
    fireEvent.change(screen.getByLabelText("Role for Ama Mensah"), { target: { value: "manager" } });
    const panel = await screen.findByRole("group", { name: "Change Ama Mensah's role?" });
    expect(panel.textContent).toContain("from Staff to Facility Manager");
    expect(changes(calls)).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, change role" }));
    expect((await screen.findByRole("status")).textContent).toBe("Ama Mensah now has the role Facility Manager.");
    expect(screen.getByLabelText("Role for Ama Mensah").value).toBe("manager");
    expect(screen.queryByRole("group")).toBeNull();
    const sent = changes(calls)[0];
    expect(JSON.parse(sent.options.body)).toEqual({ role: "manager" });
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("puts the role back and sends nothing when the change is cancelled", async () => {
    const { calls } = await openPage();
    const select = screen.getByLabelText("Role for Ama Mensah");
    fireEvent.change(select, { target: { value: "admin" } });
    const panel = await screen.findByRole("group", { name: "Change Ama Mensah's role?" });
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByLabelText("Role for Ama Mensah").value).toBe("user");
    expect(changes(calls)).toHaveLength(0);
  });

  it("shows the server's refusal inside the confirmation and leaves it open", async () => {
    await openPage({
      [roleUrl(YAW)]: jsonResponse(409, { detail: "There must always be at least one active Administrator." }),
    });
    fireEvent.change(screen.getByLabelText("Role for Yaw Asare"), { target: { value: "user" } });
    const panel = await screen.findByRole("group", { name: "Change Yaw Asare's role?" });
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, change role" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe(
      "There must always be at least one active Administrator.",
    );
    expect(screen.getByRole("group", { name: "Change Yaw Asare's role?" })).toBeTruthy();
  });

  it("asks before deactivating, then deactivates and offers Reactivate", async () => {
    const { calls } = await openPage({ [deactivateUrl(AMA)]: jsonResponse(200, { ...AMA, is_active: false }) });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Deactivate" }));
    const panel = await screen.findByRole("group", { name: "Deactivate Ama Mensah?" });
    expect(panel.textContent).toContain("Nothing is deleted");
    expect(changes(calls)).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, deactivate" }));
    expect((await screen.findByRole("status")).textContent).toBe("Ama Mensah has been deactivated.");
    const ama = within(rowOf("Ama Mensah"));
    expect(ama.getByText("Deactivated")).toBeTruthy();
    expect(ama.getByRole("button", { name: "Reactivate" })).toBeTruthy();
    expect(ama.queryByRole("button", { name: "Reset password" })).toBeNull();
    expect(changes(calls)).toHaveLength(1);
  });

  it("sends nothing when deactivating is cancelled", async () => {
    const { calls } = await openPage();
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Deactivate" }));
    fireEvent.click(within(await screen.findByRole("group")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(changes(calls)).toHaveLength(0);
  });

  it("reactivates straight away and says so", async () => {
    await openPage({ [reactivateUrl(EFUA)]: jsonResponse(200, { ...EFUA, is_active: true }) });
    fireEvent.click(within(rowOf("Efua Quaye")).getByRole("button", { name: "Reactivate" }));
    expect((await screen.findByRole("status")).textContent).toBe("Efua Quaye has been reactivated.");
    expect(within(rowOf("Efua Quaye")).getByText("Active")).toBeTruthy();
  });

  it("shows why a reactivation was refused", async () => {
    await openPage({ [reactivateUrl(EFUA)]: jsonResponse(409, { detail: "That account is already active." }) });
    fireEvent.click(within(rowOf("Efua Quaye")).getByRole("button", { name: "Reactivate" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That account is already active.");
  });

  it("creates a temporary password once, with who it is for, a warning and no copy button", async () => {
    const { calls } = await openPage({ [RESET]: jsonResponse(200, RESULT) });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Reset password" }));
    const panel = await screen.findByRole("group", { name: "Create a temporary password for Ama Mensah?" });
    expect(changes(calls)).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, create password" }));
    expect((await screen.findByTestId("temporary-password")).textContent).toBe("k7qm-4trx-9wbh-2npd");
    expect(screen.getByText(/Valid until/)).toBeTruthy();
    expect(screen.getByText(/shown only once/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /copy/i })).toBeNull();
    expect(JSON.parse(changes(calls)[0].options.body)).toEqual({ email: "ama@farm-mail.org" });
    expect(changes(calls)[0].options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("removes the temporary password when Done is pressed", async () => {
    await openPage({ [RESET]: jsonResponse(200, RESULT) });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Reset password" }));
    fireEvent.click(within(await screen.findByRole("group")).getByRole("button", { name: "Yes, create password" }));
    await screen.findByTestId("temporary-password");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("k7qm-4trx-9wbh-2npd")).toBeNull();
  });

  it("shows why a temporary password could not be created, inside the confirmation", async () => {
    await openPage({ [RESET]: jsonResponse(409, { detail: "That account is deactivated." }) });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Reset password" }));
    const panel = await screen.findByRole("group");
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, create password" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe("That account is deactivated.");
  });

  it("clears the temporary password when the Administrator leaves the page", async () => {
    await openPage({ [RESET]: jsonResponse(200, RESULT) });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Reset password" }));
    fireEvent.click(within(await screen.findByRole("group")).getByRole("button", { name: "Yes, create password" }));
    await screen.findByTestId("temporary-password");
    fireEvent.click(screen.getByRole("link", { name: "My account" }));
    await screen.findByRole("heading", { name: "My account" });
    fireEvent.click(screen.getByRole("link", { name: "Users" }));
    await screen.findByRole("table");
    expect(screen.queryByText("k7qm-4trx-9wbh-2npd")).toBeNull();
  });

  it("never puts the password in browser storage or the address", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openPage({ [RESET]: jsonResponse(200, RESULT) });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Reset password" }));
    fireEvent.click(within(await screen.findByRole("group")).getByRole("button", { name: "Yes, create password" }));
    await screen.findByTestId("temporary-password");
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(screen.getByTestId("where").textContent).toBe("/admin/users");
  });

  it("keeps only one confirmation open at a time", async () => {
    await openPage();
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Deactivate" }));
    await screen.findByRole("group", { name: "Deactivate Ama Mensah?" });
    fireEvent.click(within(rowOf("Yaw Asare")).getByRole("button", { name: "Deactivate" }));
    expect(await screen.findByRole("group", { name: "Deactivate Yaw Asare?" })).toBeTruthy();
    expect(screen.getAllByRole("group")).toHaveLength(1);
  });

  it("disables the buttons while working and sends only one request", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(200, { ...AMA, is_active: false }));
    });
    const { calls } = await openPage({ [deactivateUrl(AMA)]: () => pending });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Deactivate" }));
    fireEvent.click(within(await screen.findByRole("group")).getByRole("button", { name: "Yes, deactivate" }));
    const busy = await screen.findByRole("button", { name: "Working..." });
    expect(busy.disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel" }).disabled).toBe(true);
    fireEvent.click(busy);
    expect(changes(calls)).toHaveLength(1);
    await act(async () => {
      release();
    });
    expect((await screen.findByRole("status")).textContent).toBe("Ama Mensah has been deactivated.");
  });

  it("says when the server cannot be reached during a change", async () => {
    await openPage({ [deactivateUrl(AMA)]: new TypeError("Failed to fetch") });
    fireEvent.click(within(rowOf("Ama Mensah")).getByRole("button", { name: "Deactivate" }));
    const panel = await screen.findByRole("group");
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, deactivate" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe(
      "The server cannot be reached. Please try again later.",
    );
  });

  it("tells a Facility Manager and Staff who open the address that they do not have permission", async () => {
    for (const person of [MANAGER_ME, ME]) {
      mockApi({ "GET /api/auth/me": jsonResponse(200, person) });
      const { unmount } = renderAt();
      expect(await screen.findByRole("heading", { name: "You don't have permission" })).toBeTruthy();
      expect(screen.queryByRole("table")).toBeNull();
      unmount();
    }
  });

  it("shows the Users and Access code links only to those who may use them, and no Reset a password link", async () => {
    const cases = [
      [ADMIN_ME, true, true],
      [MANAGER_ME, false, true],
      [ME, false, false],
    ];
    for (const [person, users, code] of cases) {
      mockApi({ "GET /api/auth/me": jsonResponse(200, person) });
      const { unmount } = renderAt("/");
      await screen.findByRole("heading", { name: /Welcome,/ });
      expect(Boolean(screen.queryByRole("link", { name: "Users" }))).toBe(users);
      expect(Boolean(screen.queryByRole("link", { name: "Access code" }))).toBe(code);
      expect(screen.queryByRole("link", { name: "Reset a password" })).toBeNull();
      unmount();
    }
  });
});