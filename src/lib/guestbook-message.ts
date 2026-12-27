export function messageFrom(form: FormData): string {
  return String(form.get("message") ?? "").replace(/\r\n?/g, "\n").trim();
}
