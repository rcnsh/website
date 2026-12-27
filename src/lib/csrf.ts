export function sameOrigin(request: Request, expected: string): boolean {
  return request.headers.get("origin") === expected;
}

export function forbidden(): Response {
  return new Response("Forbidden", { status: 403 });
}
