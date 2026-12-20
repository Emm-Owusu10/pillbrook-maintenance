import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "../App.jsx";
import { AuthProvider } from "../auth.jsx";
import { jsonResponse, ME, mockApi, TOKEN } from "../test/mockApi.js";

const ID = "66666666-6666-6666-6666-666666666666";
const CREATED = {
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
};
const PHOTO = { photo_id: "a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1", slot: 1, width: 640, height: 480, size_bytes: 1000, created_at: CREATED.created_at };
const NOT_A_PHOTO = "That file is not a photo we can use. Please choose a JPEG, PNG or WebP picture.";
const SEND = "POST /api/requests";
const PHOTOS = `POST /api/requests/${ID}/photos`;
const OPEN = `GET /api/requests/${ID}`;

const picture = (name = "gate.jpg", type = "image/jpeg") => new File([new Uint8Array(100)], name, { type });

function renderForm() {
  return render(
    <MemoryRouter initialEntries={["/requests/new"]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openForm(routes = {}) {
  const mocked = mockApi({ "GET /api/auth/me": jsonResponse(200, ME), ...routes });
  renderForm();
  await screen.findByRole("heading", { name: "Report a fault" });
  return mocked;
}

function fillAndChoosePriority() {
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: CREATED.title } });
  fireEvent.change(screen.getByLabelText("What is wrong?"), { target: { value: CREATED.description } });
  fireEvent.change(screen.getByLabelText("Where is it?"), { target: { value: CREATED.location } });
  fireEvent.click(screen.getByRole("radio", { name: /^High/ }));
}

const choose = (...files) => fireEvent.change(screen.getByLabelText("Choose photos"), { target: { files } });
const send = () => fireEvent.click(screen.getByRole("button", { name: /^(Send report|Sending|Adding photo)/ }));
const posts = (calls) => calls.filter((c) => c.key.startsWith("POST"));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

describe("Photos on the Report a fault page", () => {
  it("offers up to two photos, states the limits, and shows no preview at first", async () => {
    await openForm();
    expect(screen.getByRole("group", { name: "Photos (optional)" })).toBeTruthy();
    expect(screen.getByText(/Up to 2 photos, JPEG, PNG or WebP, 10 MB each/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a photo" })).toBeTruthy();
    expect(screen.getByLabelText("Choose photos").getAttribute("accept")).toBe("image/jpeg,image/png,image/webp");
    expect(screen.queryByAltText(/Preview of photo/)).toBeNull();
  });

  it("shows a preview and a Remove button for a chosen photo, and offers to add another", async () => {
    await openForm();
    choose(picture());
    expect(await screen.findByAltText("Preview of photo 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove photo 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add another photo" })).toBeTruthy();
  });

  it("stops offering more once two photos are chosen", async () => {
    await openForm();
    choose(picture("one.jpg"), picture("two.png", "image/png"));
    expect(await screen.findByAltText("Preview of photo 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add (a|another) photo/ })).toBeNull();
  });

  it("removes a photo and its preview, and offers to add one again", async () => {
    await openForm();
    choose(picture("one.jpg"), picture("two.jpg"));
    await screen.findByAltText("Preview of photo 2");
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    expect(screen.queryByAltText("Preview of photo 2")).toBeNull();
    expect(screen.getByAltText("Preview of photo 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add another photo" })).toBeTruthy();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it("refuses a third photo with a plain message and keeps the two", async () => {
    await openForm();
    choose(picture("one.jpg"));
    await screen.findByAltText("Preview of photo 1");
    choose(picture("two.jpg"), picture("three.jpg"));
    expect((await screen.findByRole("alert")).textContent).toBe("You can add up to 2 photos.");
    expect(screen.getAllByAltText(/Preview of photo/)).toHaveLength(2);
  });

  it("refuses a file that is too large or is not a picture, and adds nothing", async () => {
    await openForm();
    const huge = picture("huge.jpg");
    Object.defineProperty(huge, "size", { value: 11 * 1024 * 1024 });
    choose(huge);
    expect((await screen.findByRole("alert")).textContent).toBe("That photo is larger than 10 MB.");
    choose(picture("notes.pdf", "application/pdf"));
    expect(
      await screen.findByText("This kind of file cannot be used. Please choose a JPEG, PNG or WebP picture."),
    ).toBeTruthy();
    expect(screen.queryByAltText(/Preview of photo/)).toBeNull();
  });

  it("sends the report first and then each photo as the file itself, then opens the request", async () => {
    const one = picture("one.jpg");
    const two = picture("two.png", "image/png");
    const { calls } = await openForm({
      [SEND]: jsonResponse(201, CREATED),
      [PHOTOS]: jsonResponse(201, PHOTO),
      [OPEN]: jsonResponse(200, { ...CREATED, photos: [PHOTO] }),
    });
    fillAndChoosePriority();
    choose(one, two);
    await screen.findByAltText("Preview of photo 2");
    send();
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
    const sent = posts(calls);
    expect(sent.map((c) => c.key)).toEqual([SEND, PHOTOS, PHOTOS]);
    expect(sent[1].options.body).toBe(one);
    expect(sent[2].options.body).toBe(two);
    expect(sent[1].options.headers["Content-Type"]).toBe("image/jpeg");
    expect(sent[2].options.headers["Content-Type"]).toBe("image/png");
    expect(sent[1].options.headers["X-CSRF-Token"]).toBe(TOKEN);
    expect(screen.getByRole("status").textContent).toBe("Your report was sent.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows which photo is being added while they are sent", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = () => resolve(jsonResponse(201, PHOTO));
    });
    await openForm({
      [SEND]: jsonResponse(201, CREATED),
      [PHOTOS]: () => pending,
      [OPEN]: jsonResponse(200, CREATED),
    });
    fillAndChoosePriority();
    choose(picture());
    await screen.findByAltText("Preview of photo 1");
    send();
    const busy = await screen.findByRole("button", { name: "Adding photo 1 of 1..." });
    expect(busy.disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Remove photo 1" }).disabled).toBe(true);
    await act(async () => {
      release();
    });
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
  });

  it("still opens the report when photos cannot be added, and says which and why", async () => {
    let attempt = 0;
    await openForm({
      [SEND]: jsonResponse(201, CREATED),
      [PHOTOS]: () => (++attempt === 1 ? jsonResponse(422, { detail: [{ field: "photo", message: NOT_A_PHOTO }] }) : new TypeError("Failed to fetch")),
      [OPEN]: jsonResponse(200, CREATED),
    });
    fillAndChoosePriority();
    choose(picture("one.jpg"), picture("two.jpg"));
    await screen.findByAltText("Preview of photo 2");
    send();
    expect(await screen.findByRole("heading", { name: "Request 7" })).toBeTruthy();
    const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent);
    expect(alerts[0]).toContain(`Photo 1 could not be added: ${NOT_A_PHOTO}`);
    expect(alerts[1]).toContain("Photo 2 could not be added: The connection was lost.");
    expect(alerts[0]).toContain("You can add it again below for 15 minutes");
  });

  it("keeps the chosen photos when the report itself is refused, and sends none of them", async () => {
    const { calls } = await openForm({
      [SEND]: jsonResponse(422, { detail: [{ field: "title", message: "Enter a title of 3 to 100 characters." }] }),
    });
    fillAndChoosePriority();
    choose(picture());
    await screen.findByAltText("Preview of photo 1");
    send();
    expect(await screen.findByText("Enter a title of 3 to 100 characters.")).toBeTruthy();
    expect(screen.getByAltText("Preview of photo 1")).toBeTruthy();
    expect(posts(calls).map((c) => c.key)).toEqual([SEND]);
  });

  it("sends no photo request when no photo was chosen", async () => {
    const { calls } = await openForm({ [SEND]: jsonResponse(201, CREATED), [OPEN]: jsonResponse(200, CREATED) });
    fillAndChoosePriority();
    send();
    await screen.findByRole("heading", { name: "Request 7" });
    expect(posts(calls).map((c) => c.key)).toEqual([SEND]);
  });

  it("never writes a photo or its name to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openForm({ [SEND]: jsonResponse(201, CREATED), [PHOTOS]: jsonResponse(201, PHOTO), [OPEN]: jsonResponse(200, CREATED) });
    fillAndChoosePriority();
    choose(picture());
    await screen.findByAltText("Preview of photo 1");
    send();
    await screen.findByRole("heading", { name: "Request 7" });
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});