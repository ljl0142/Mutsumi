const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { runCloudAssistant } = require("../electron/cloudAssistant.cjs");

function loadLocalEnvironment() {
  const environmentPath = path.join(__dirname, "..", ".env.local");
  if (!fs.existsSync(environmentPath)) return;
  for (const rawLine of fs.readFileSync(environmentPath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const name = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(name in process.env)) process.env[name] = value;
  }
}

loadLocalEnvironment();

const port = Number(process.env.MUTSUMI_SERVICE_PORT || 8787);
const monthlyLimit = Math.max(1, Number(process.env.MUTSUMI_FREE_MONTHLY_LIMIT || 20));
const provider = process.env.MUTSUMI_FREE_PROVIDER || "qwen";
const dataFile = process.env.MUTSUMI_QUOTA_DATA || path.join(__dirname, "data", "quotas.json");
const apiKeyEnv = {
  gpt: ["OPENAI_API_KEY", "VITE_OPENAI_API_KEY"],
  gemini: ["GEMINI_API_KEY", "VITE_GEMINI_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEY", "VITE_DEEPSEEK_API_KEY"],
  qwen: ["DASHSCOPE_API_KEY", "QWEN_API_KEY", "VITE_DASHSCOPE_API_KEY", "VITE_QWEN_API_KEY"]
};

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(temporaryPath, filePath);
}

function monthKey(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

function deviceId(request) {
  const value = request.headers["x-mutsumi-device-id"];
  return typeof value === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(value) ? value : "";
}

function quotaFor(id) {
  const quotas = readJson(dataFile, {});
  const month = monthKey();
  const used = Number(quotas[id]?.month === month ? quotas[id].used : 0);
  return { month, used, limit: monthlyLimit, remaining: Math.max(0, monthlyLimit - used) };
}

function consumeQuota(id) {
  const quotas = readJson(dataFile, {});
  const quota = quotaFor(id);
  quotas[id] = { month: quota.month, used: quota.used + 1, updatedAt: new Date().toISOString() };
  writeJson(dataFile, quotas);
  return { ...quota, used: quota.used + 1, remaining: Math.max(0, quota.remaining - 1) };
}

function json(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 128 * 1024) {
        reject(new Error("REQUEST_TOO_LARGE"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    request.on("error", reject);
  });
}

function serverApiKey() {
  for (const name of apiKeyEnv[provider] || []) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return "";
}

async function runFreeAssistant(request) {
  if (process.env.MUTSUMI_FREE_MOCK === "1") {
    return request.mode === "translate" ? `[Mock translation] ${request.text}` : `[Mock answer] ${request.question || request.text}`;
  }
  const apiKey = serverApiKey();
  if (!apiKey) throw new Error("FREE_SERVICE_MODEL_UNAVAILABLE");
  return runCloudAssistant(
    { ...request, provider },
    { apiKeys: { [provider]: apiKey } }
  );
}

const server = http.createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    json(response, 200, { ok: true });
    return;
  }

  const id = deviceId(request);
  if (!id) {
    json(response, 401, { error: "DEVICE_ID_REQUIRED" });
    return;
  }

  if (request.method === "GET" && request.url === "/v1/quota") {
    json(response, 200, quotaFor(id));
    return;
  }

  if (request.method === "POST" && request.url === "/v1/assistant") {
    const quota = quotaFor(id);
    if (quota.remaining <= 0) {
      json(response, 429, { error: "FREE_QUOTA_EXHAUSTED", quota });
      return;
    }
    try {
      const body = await readBody(request);
      if (!body.text || !["translate", "ask"].includes(body.mode)) {
        json(response, 400, { error: "INVALID_ASSISTANT_REQUEST" });
        return;
      }
      const value = await runFreeAssistant(body);
      json(response, 200, { value, quota: consumeQuota(id) });
    } catch (error) {
      json(response, 503, { error: error instanceof Error ? error.message : "FREE_SERVICE_FAILED" });
    }
    return;
  }

  json(response, 404, { error: "NOT_FOUND" });
});

server.listen(port, "127.0.0.1", () => {
  const mode = process.env.MUTSUMI_FREE_MOCK === "1" ? "mock" : provider;
  console.log(`[Mutsumi service] http://127.0.0.1:${port}, model ${mode}, monthly limit ${monthlyLimit}`);
});
