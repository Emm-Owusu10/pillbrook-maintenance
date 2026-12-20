import { afterEach, describe, expect, it } from "vitest";

import { apiFetch, setCsrfToken } from "./api.js";
import { jsonResponse, mockApi } from "./test/mockApi.js";

const ADDRESS = "/api/requests/abc/photos";

afterEach(() => setCsrfToken(null));

describe("sending a file", () => {
  it("sends a chosen file as it is, with its own type and the handshake word", async () => {
    setCsrfToken("handshake");
    const { calls } = mockApi({ [`POST ${ADDRESS}`]: jsonResponse(201, { slot: 1 }) });
    const photo = new File(["picture"], "gate.jpg", { type: "image/jpeg" });
    const reply = await apiFetch(ADDRESS, { method: "POST", body: photo });
    expect(reply).toEqual({ slot: 1 });
    const { options } = calls[0];
    expect(options.body).toBe(photo);
    expect(options.headers["Content-Type"]).toBe("image/jpeg");
    expect(options.headers["X-CSRF-Token"]).toBe("handshake");
  });

  it("sends a file whose type is unknown as plain binary data", async () => {
    const { calls } = mockApi({ [`POST ${ADDRESS}`]: jsonResponse(201, {}) });
    await apiFetch(ADDRESS, { method: "POST", body: new File(["x"], "p", { type: "" }) });
    expect(calls[0].options.headers["Content-Type"]).toBe("application/octet-stream");
  });

  it("still sends anything else as JSON", async () => {
    const { calls } = mockApi({ [`POST ${ADDRESS}`]: jsonResponse(201, {}) });
    await apiFetch(ADDRESS, { method: "POST", body: { title: "A fault" } });
    expect(calls[0].options.body).toBe('{"title":"A fault"}');
    expect(calls[0].options.headers["Content-Type"]).toBe("application/json");
  });

  it("sends no content type when there is no body", async () => {
    const { calls } = mockApi({ [`DELETE ${ADDRESS}/1`]: jsonResponse(200, {}) });
    await apiFetch(`${ADDRESS}/1`, { method: "DELETE" });
    expect(calls[0].options.body).toBeUndefined();
    expect(calls[0].options.headers["Content-Type"]).toBeUndefined();
  });
});