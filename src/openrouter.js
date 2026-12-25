import { HttpError } from "./errors.js";

export function createOpenRouter({ apiKey, baseUrl, model, embedModel }) {
  const base = baseUrl.replace(/\/$/, "");

  async function call(path, body, timeoutMs = 30000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(base + path, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "FAQ Search Assistant",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const detail = (await res.text()).slice(0, 300);
        const busy = res.status === 429;
        throw new HttpError(
          busy ? 503 : 502,
          busy ? "busy" : "upstream",
          busy
            ? "The AI service is busy. Try again in a moment."
            : "The AI service could not answer. Try again.",
          { upstreamStatus: res.status, detail },
        );
      }
      return await res.json();
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (err.name === "AbortError") {
        throw new HttpError(
          504,
          "timeout",
          "The AI service took too long. Try again.",
        );
      }
      throw new HttpError(
        502,
        "upstream",
        "Could not reach the AI service. Try again.",
        { detail: err.message },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async chat(messages) {
      const data = await call("/chat/completions", {
        model,
        messages,
        temperature: 0,
        max_tokens: 400,
      });
      return data.choices?.[0]?.message?.content ?? "";
    },
    async embed(inputs) {
      if (!embedModel)
        throw new HttpError(
          503,
          "embeddings_unavailable",
          "No embedding model configured.",
        );
      const data = await call(
        "/embeddings",
        { model: embedModel, input: inputs },
        60000,
      );
      return [...data.data]
        .sort((a, b) => a.index - b.index)
        .map((d) => d.embedding);
    },
  };
}