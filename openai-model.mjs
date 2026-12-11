// Which OpenAI model to call. OpenAI retired gpt-5-mini on 2026-12-11 and every finder
// chat failed with "The model `gpt-5-mini` has been deprecated" until the model was changed.
// A setting that still names a retired model (the saved config, OPENAI_MODEL on the server)
// now falls through to the next choice instead of taking the finder down.
export const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";
const RETIRED = /^gpt-5(?:-mini|-nano)?(?:-\d{4}-\d{2}-\d{2})?$/i;

export function isRetiredModel(name) {
  return RETIRED.test(String(name || "").trim());
}

// The first usable name among the candidates, else the default.
export function openaiModel(...candidates) {
  for (const c of candidates) {
    const m = String(c || "").trim();
    if (m && !isRetiredModel(m)) return m;
  }
  return DEFAULT_OPENAI_MODEL;
}
