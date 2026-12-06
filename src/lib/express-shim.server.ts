// Minimal Express-compatible shim so the original server handlers run unchanged.
type Handler = (req: { body: unknown }, res: ShimRes) => unknown;

export class ShimRes {
  statusCode = 200;
  headers = new Headers();
  body: BodyInit | null = null;

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  setHeader(key: string, value: string) {
    this.headers.set(key, value);
    return this;
  }

  json(data: unknown) {
    this.headers.set("Content-Type", "application/json");
    this.body = JSON.stringify(data);
    return this;
  }

  send(data: Uint8Array | string) {
    this.body = data as BodyInit;
    return this;
  }

  toResponse() {
    return new Response(this.body, {
      status: this.statusCode,
      headers: this.headers,
    });
  }
}

export function createShimApp() {
  const routes = new Map<string, Handler>();

  return {
    get: (path: string, handler: Handler) => void routes.set(`GET ${path}`, handler),
    post: (path: string, handler: Handler) => void routes.set(`POST ${path}`, handler),

    async handle(method: string, path: string, request: Request) {
      const handler = routes.get(`${method.toUpperCase()} ${path}`);
      if (!handler) return new Response("Not found", { status: 404 });

      let body: unknown = undefined;
      if (method.toUpperCase() === "POST") {
        try {
          body = await request.json();
        } catch {
          return Response.json(
            { error: "Corpo da requisição deve conter JSON válido." },
            { status: 400 },
          );
        }

        if (body === null || typeof body !== "object" || Array.isArray(body)) {
          return Response.json(
            { error: "O corpo da requisição deve ser um objeto JSON." },
            { status: 400 },
          );
        }
      }

      const response = new ShimRes();
      await handler({ body }, response);
      return response.toResponse();
    },
  };
}
