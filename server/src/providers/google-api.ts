/** Fetch Google provider resources with bounded responses and server-held OAuth credentials. */
import { OperationError } from "../repository.ts";

const MAX_BYTES = 10_000_000;

export async function googleFetch(url: URL, accessToken: string, method = "GET") {
  try {
    const response = await fetch(url, {
      method, redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      ...(method === "POST" ? { body: "{}" } : {})
    });
    if (!response.ok) throw new OperationError(502, `Google retornou HTTP ${response.status}`);
    return response;
  } catch (error) {
    if (error instanceof OperationError) throw error;
    throw new OperationError(502, "Falha ao conectar ao Google");
  }
}

export async function googleBytes(response: Response): Promise<Buffer> {
  if (!response.body) throw new OperationError(502, "Resposta Google vazia");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks);
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) throw new OperationError(413, "Resposta Google excede 10 MB");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function googleJson(url: URL, accessToken: string, method = "GET"): Promise<unknown> {
  const bytes = await googleBytes(await googleFetch(url, accessToken, method));
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new OperationError(502, "Resposta Google inválida");
  }
}
