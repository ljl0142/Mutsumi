const providerPresets = {
  gpt: {
    label: "GPT",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    envKeys: ["OPENAI_API_KEY", "VITE_OPENAI_API_KEY"]
  },
  gemini: {
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    envKeys: ["GEMINI_API_KEY", "VITE_GEMINI_API_KEY"]
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    envKeys: ["DEEPSEEK_API_KEY", "VITE_DEEPSEEK_API_KEY"]
  },
  qwen: {
    label: "Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    envKeys: ["DASHSCOPE_API_KEY", "QWEN_API_KEY", "VITE_DASHSCOPE_API_KEY", "VITE_QWEN_API_KEY"]
  }
};

function providerApiKey(provider, settings) {
  const preset = providerPresets[provider];
  if (!preset) return "";

  const savedValue = settings?.apiKeys?.[provider]?.trim();
  if (savedValue) return savedValue;

  for (const key of preset.envKeys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return "";
}

function completionText(payload) {
  const choices = payload?.choices;
  const content = choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
}

async function runCloudAssistant(request, settings = {}) {
  const preset = providerPresets[request.provider];
  if (!preset) throw new Error("ASSISTANT_UNKNOWN_PROVIDER");

  const apiKey = providerApiKey(request.provider, settings);
  if (!apiKey) throw new Error(`ASSISTANT_API_KEY_MISSING:${preset.label}`);

  const system =
    request.mode === "translate"
      ? `You translate academic writing into clear ${request.targetLanguage === "zh" ? "Simplified Chinese" : request.targetLanguage}. Keep technical terms accurate and preserve equations, citations, and variable names.`
      : "You help read academic papers. Answer based only on the selected passage. If the passage is insufficient, say what is missing.";
  const user =
    request.mode === "translate"
      ? request.text
      : `Selected passage from page ${request.page}:\n${request.text}\n\nQuestion:\n${request.question?.trim() ?? ""}`;

  const response = await fetch(`${preset.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: preset.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      temperature: 0.2
    })
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `ASSISTANT_REQUEST_FAILED:${response.status}`);
  }

  const text = completionText(await response.json());
  if (!text) throw new Error("ASSISTANT_EMPTY_RESPONSE");
  return text;
}

module.exports = {
  runCloudAssistant
};
