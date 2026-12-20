import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, TOKEN, USER_PERMISSIONS } from "../test/mockApi.js";

const ID = "66666666-6666-6666-6666-666666666666";
const P1 = "a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1";
const P2 = "b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2";
const photo = (id, slot) => ({ photo_id: id, slot, width: 640, height: 480, size_bytes: 1000, created_at: new Date().toISOString() });
const report = (overrides = {}) => ({
  request_id: ID,
  request_number: 7,
  title: "Aerator stopped in pond 3",
  description: "The aerator on the north side of pond 3 stopped at about six this morning.",
  location: "Pond 3, north side",
  priority: "high",
  status: "open",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  reporter: { user_id: ME.user.user_id, name: "Ama Mensah" },
  photos: [],
  ...overrides,
});
const MANAGER_ME = {
  ...ME,
  user: { ...ME.user, user_id: "99999999-9999-9999-9999-999999999999", name: "Kofi Boateng", role: "manager" },
  permissions: [...USER_PERMISSIONS, "view_all_requests", "view_access_code"],
};
const OPEN = `GET /api/requests/${ID}`;
const ADD = `POST /api/requests/${ID}/photos`;
const REMOVE = (id) => `DELETE /api/requests/${ID}/photos/${id}`;
const WINDOW_CLOSED = "Photos can be added or removed only in the 15 minutes after a report is sent.";
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

function renderAt(state) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: `/requests/${ID}`, state }]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openPage(shown, { me = ME, extra = {}, state } = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, me), [OPEN]: jsonResponse(200, shown), ...extra });
  renderAt(state);
  await screen.findByRole("heading", { name: "Request 7" });
  return mocked;
}

const chooseToAdd = (file) => fireEvent.change(screen.getByLabelText("Choose a photo to add"), { target: { files: [file] } });
const picture = (type = "image/jpeg") => new File([new Uint8Array(50)], "new.jpg", { type });

describe("Photos on the Request page", () => {
  it("shows each photo as a thumbnail that opens full size in a new tab", async () => {
    await openPage(report({ photos: [photo(P1, 1), photo(P2, 2)] }));
    const image = screen.getByAltText("Photo 1 of Request 7");
    expect(image.getAttribute("src")).toBe(`/api/requests/${ID}/photos/${P1}/thumbnail`);
    const link = screen.getByRole("link", { name: "Open photo 1 full size" });
    expect(link.getAttribute("href")).toBe(`/api/requests/${ID}/photos/${P1}`);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByAltText("Photo 2 of Request 7")).toBeTruthy();
  });

  it("says there are no photos, and invites the reporter to add one", async () => {
    await openPage(report());
    expect(screen.getByText("No photos yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add photo" })).toBeTruthy();
  });

  it("shows a Facility Manager the photos and no controls to change them", async () => {
    await openPage(report({ photos: [photo(P1, 1)] }), { me: MANAGER_ME });
    expect(screen.getByAltText("Photo 1 of Request 7")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add photo|Remove photo/ })).toBeNull();
    expect(screen.queryByText(/You can add or remove photos until/)).toBeNull();
  });

  it("tells a Facility Manager plainly when there are no photos", async () => {
    await openPage(report(), { me: MANAGER_ME });
    expect(screen.getByText("No photos.")).toBeTruthy();
  });

  it("lets the person who sent the report add and remove photos for fifteen minutes, and says until when", async () => {
    await openPage(report({ photos: [photo(P1, 1)] }));
    expect(screen.getByRole("button", { name: "Remove photo 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add photo" })).toBeTruthy();
    expect(screen.getByText(/You can add or remove photos until \d/)).toBeTruthy();
  });

  it("offers no changes after the fifteen minutes, though the photos are still shown", async () => {
    await openPage(report({ created_at: minutesAgo(20), photos: [photo(P1, 1)] }));
    expect(screen.getByAltText("Photo 1 of Request 7")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add photo|Remove photo/ })).toBeNull();
    expect(screen.queryByText(/You can add or remove photos until/)).toBeNull();
  });

  it("offers no Add button when there are already two photos", async () => {
    await openPage(report({ photos: [photo(P1, 1), photo(P2, 2)] }));
    expect(screen.queryByRole("button", { name: "Add photo" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove photo 2" })).toBeTruthy();
  });

  it("adds a photo by sending the file itself, and shows its thumbnail", async () => {
    const file = picture();
    const { calls } = await openPage(report({ photos: [photo(P1, 1)] }), { extra: { [ADD]: jsonResponse(201, photo(P2, 2)) } });
    chooseToAdd(file);
    expect(await screen.findByAltText("Photo 2 of Request 7")).toBeTruthy();
    const sent = calls.find((c) => c.key === ADD);
    expect(sent.options.body).toBe(file);
    expect(sent.options.headers["X-CSRF-Token"]).toBe(TOKEN);
    expect(screen.queryByRole("button", { name: "Add photo" })).toBeNull();
  });

  it("refuses a file that is not a picture without sending anything", async () => {
    const { calls } = await openPage(report(), { extra: { [ADD]: jsonResponse(201, photo(P1, 1)) } });
    chooseToAdd(picture("application/pdf"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This kind of file cannot be used. Please choose a JPEG, PNG or WebP picture.",
    );
    expect(calls.filter((c) => c.key === ADD)).toHaveLength(0);
  });

  it("shows the server's reason when adding is refused", async () => {
    await openPage(report(), { extra: { [ADD]: jsonResponse(403, { detail: WINDOW_CLOSED }) } });
    chooseToAdd(picture());
    expect((await screen.findByRole("alert")).textContent).toBe(WINDOW_CLOSED);
    expect(screen.queryByAltText(/Photo 1 of Request 7/)).toBeNull();
  });

  it("asks before removing a photo, then removes it", async () => {
    const { calls } = await openPage(report({ photos: [photo(P1, 1), photo(P2, 2)] }), {
      extra: { [REMOVE(P1)]: jsonResponse(204) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    const panel = await screen.findByRole("group", { name: "Remove photo 1?" });
    expect(calls.filter((c) => c.key === REMOVE(P1))).toHaveLength(0);
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, remove photo" }));
    await screen.findByRole("button", { name: "Add photo" });
    expect(screen.queryByAltText("Photo 1 of Request 7")).toBeNull();
    expect(screen.getByAltText("Photo 2 of Request 7")).toBeTruthy();
    expect(calls.find((c) => c.key === REMOVE(P1)).options.headers["X-CSRF-Token"]).toBe(TOKEN);
  });

  it("sends nothing when removing a photo is cancelled", async () => {
    const { calls } = await openPage(report({ photos: [photo(P1, 1)] }), { extra: { [REMOVE(P1)]: jsonResponse(204) } });
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    fireEvent.click(within(await screen.findByRole("group")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByAltText("Photo 1 of Request 7")).toBeTruthy();
    expect(calls.filter((c) => c.key.startsWith("DELETE"))).toHaveLength(0);
  });

  it("shows why a removal failed, inside the question", async () => {
    await openPage(report({ photos: [photo(P1, 1)] }), { extra: { [REMOVE(P1)]: jsonResponse(403, { detail: WINDOW_CLOSED }) } });
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    const panel = await screen.findByRole("group", { name: "Remove photo 1?" });
    fireEvent.click(within(panel).getByRole("button", { name: "Yes, remove photo" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe(WINDOW_CLOSED);
    expect(screen.getByAltText("Photo 1 of Request 7")).toBeTruthy();
  });

  it("shows the warnings about photos that could not be added when the report was sent", async () => {
    await openPage(report(), {
      state: { notice: "Your report was sent.", problems: ["Photo 2 could not be added: The connection was lost."] },
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Photo 2 could not be added: The connection was lost.");
    expect(alert.textContent).toContain("You can add it again below for 15 minutes");
    expect(screen.getByRole("status").textContent).toBe("Your report was sent.");
  });
});