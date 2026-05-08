const { fetch, ProxyAgent } = require("undici");

async function createChatReply(input, cfg) {
  if (!cfg.llmApiBaseUrl || !cfg.llmApiKey || !cfg.llmModel) {
    throw new Error("LLM API configuration is incomplete.");
  }

  const payload = {
    model: cfg.llmModel,
    messages: [
      { role: "system", content: cfg.llmSystemPrompt },
      { role: "user", content: input },
    ],
    temperature: cfg.llmTemperature,
    max_tokens: cfg.llmMaxTokens,
  };

  const response = await fetchWithTimeout(
    `${cfg.llmApiBaseUrl.replace(/\/$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.llmApiKey}`,
      },
      body: JSON.stringify(payload),
      ...(cfg.contentProxy ? { dispatcher: new ProxyAgent(cfg.contentProxy) } : {}),
    },
    cfg.llmRequestTimeoutMs
  );

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("LLM returned an empty response.");
  }
  return content;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}${errorText ? `: ${errorText}` : ""}`);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  createChatReply,
};
