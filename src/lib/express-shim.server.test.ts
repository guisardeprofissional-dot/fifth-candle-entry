import { describe, expect, it, vi } from "vitest";
import { createShimApp } from "./express-shim.server";

describe("createShimApp", () => {
  it("returns 404 for an unknown route", async () => {
    const app = createShimApp();
    const response = await app.handle("GET", "/missing", new Request("https://local.test/missing"));
    expect(response.status).toBe(404);
  });

  it("passes parsed JSON objects to POST handlers", async () => {
    const app = createShimApp();
    const handler = vi.fn(
      (_req: { body: unknown }, res: { json(data: unknown): unknown }) =>
        res.json({ ok: true }),
    );
    app.post("/echo", handler);

    const response = await app.handle(
      "POST",
      "/echo",
      new Request("https://local.test/echo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: 42 }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(handler).toHaveBeenCalledWith({ body: { value: 42 } }, expect.any(Object));
  });

  it("rejects malformed JSON instead of silently replacing it with an empty object", async () => {
    const app = createShimApp();
    const handler = vi.fn(
      (_req: { body: unknown }, res: { json(data: unknown): unknown }) =>
        res.json({ ok: true }),
    );
    app.post("/echo", handler);

    const response = await app.handle(
      "POST",
      "/echo",
      new Request("https://local.test/echo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{invalid",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Corpo da requisição deve conter JSON válido.",
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects non-object JSON bodies", async () => {
    const app = createShimApp();
    const handler = vi.fn(
      (_req: { body: unknown }, res: { json(data: unknown): unknown }) =>
        res.json({ ok: true }),
    );
    app.post("/echo", handler);

    const response = await app.handle(
      "POST",
      "/echo",
      new Request("https://local.test/echo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "null",
      }),
    );

    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });
});
