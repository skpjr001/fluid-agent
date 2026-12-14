// Turning captured headers and bodies into readable text.

export function headersText(h?: Record<string, string[]>): string {
  if (!h) return "";
  const keys = Object.keys(h).sort((x, y) => (x.startsWith(":") === y.startsWith(":") ? x.localeCompare(y) : x.startsWith(":") ? -1 : 1));
  return keys.map((k) => `${k}: ${(h[k] ?? []).join(", ")}`).join("\n");
}

/** The body as text: JSON indented, base64 decoded when it is text, else a note. */
export function prettyBody(body?: string, b64?: string): string {
  let text = body ?? "";
  if (!text && b64) {
    try {
      const raw = atob(b64);
      const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return `(${Math.floor((b64.length * 3) / 4)} bytes of binary data)`;
    }
  }
  const t = text.trim();
  if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
    try {
      return JSON.stringify(JSON.parse(t), null, 2);
    } catch {
      // not JSON after all
    }
  }
  return text;
}
