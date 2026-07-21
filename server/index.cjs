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
const quotaStoreKind = process.env.MUTSUMI_QUOTA_STORE || "sqlite";
const jsonDataFile = process.env.MUTSUMI_QUOTA_DATA || path.join(__dirname, "data", "quotas.json");
const sqliteDataFile = process.env.MUTSUMI_QUOTA_DB || path.join(__dirname, "data", "quotas.sqlite3");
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

function createJsonQuotaStore(filePath) {
  return {
    kind: "json",
    quotaFor(id) {
      const quotas = readJson(filePath, {});
      const month = monthKey();
      const used = Number(quotas[id]?.month === month ? quotas[id].used : 0);
      return { month, used, limit: monthlyLimit, remaining: Math.max(0, monthlyLimit - used) };
    },
    consumeQuota(id) {
      const quotas = readJson(filePath, {});
      const quota = this.quotaFor(id);
      quotas[id] = { month: quota.month, used: quota.used + 1, updatedAt: new Date().toISOString() };
      writeJson(filePath, quotas);
      return { ...quota, used: quota.used + 1, remaining: Math.max(0, quota.remaining - 1) };
    }
  };
}

function createSqliteQuotaStore(filePath) {
  let sqlite;
  try {
    sqlite = require("node:sqlite");
  } catch {
    return null;
  }

  const DatabaseSync = sqlite.DatabaseSync;
  if (!DatabaseSync) return null;

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const database = new DatabaseSync(filePath);
  database.exec(`
    CREATE TABLE IF NOT EXISTS quotas (
      device_id TEXT PRIMARY KEY,
      month TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `);

  const selectQuota = database.prepare("SELECT month, used FROM quotas WHERE device_id = ?");
  const upsertQuota = database.prepare(`
    INSERT INTO quotas (device_id, month, used, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(device_id) DO UPDATE SET
      month = excluded.month,
      used = excluded.used,
      updated_at = excluded.updated_at
  `);

  const legacyQuotas = readJson(jsonDataFile, null);
  if (legacyQuotas && typeof legacyQuotas === "object") {
    for (const [deviceId, quota] of Object.entries(legacyQuotas)) {
      if (!quota || typeof quota !== "object") continue;
      const savedMonth = typeof quota.month === "string" ? quota.month : monthKey();
      const used = Math.max(0, Number(quota.used || 0));
      const updatedAt = typeof quota.updatedAt === "string" ? quota.updatedAt : new Date().toISOString();
      if (!selectQuota.get(deviceId)) upsertQuota.run(deviceId, savedMonth, used, updatedAt);
    }
  }

  return {
    kind: "sqlite",
    quotaFor(id) {
      const month = monthKey();
      const row = selectQuota.get(id);
      const used = Number(row?.month === month ? row.used : 0);
      return { month, used, limit: monthlyLimit, remaining: Math.max(0, monthlyLimit - used) };
    },
    consumeQuota(id) {
      const quota = this.quotaFor(id);
      const used = quota.used + 1;
      upsertQuota.run(id, quota.month, used, new Date().toISOString());
      return { ...quota, used, remaining: Math.max(0, monthlyLimit - used) };
    }
  };
}

const quotaStore = quotaStoreKind === "json"
  ? createJsonQuotaStore(jsonDataFile)
  : createSqliteQuotaStore(sqliteDataFile) || createJsonQuotaStore(jsonDataFile);

function deviceId(request) {
  const value = request.headers["x-mutsumi-device-id"];
  return typeof value === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(value) ? value : "";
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
    json(response, 200, { ok: true, quotaStore: quotaStore.kind });
    return;
  }

  const id = deviceId(request);
  if (!id) {
    json(response, 401, { error: "DEVICE_ID_REQUIRED" });
    return;
  }

  if (request.method === "GET" && request.url === "/v1/quota") {
    json(response, 200, quotaStore.quotaFor(id));
    return;
  }

  if (request.method === "POST" && request.url === "/v1/assistant") {
    const quota = quotaStore.quotaFor(id);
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
      json(response, 200, { value, quota: quotaStore.consumeQuota(id) });
    } catch (error) {
      json(response, 503, { error: error instanceof Error ? error.message : "FREE_SERVICE_FAILED" });
    }
    return;
  }

  json(response, 404, { error: "NOT_FOUND" });
});

server.listen(port, "127.0.0.1", () => {
  const mode = process.env.MUTSUMI_FREE_MOCK === "1" ? "mock" : provider;
  console.log(`[Mutsumi service] http://127.0.0.1:${port}, model ${mode}, monthly limit ${monthlyLimit}, quota store ${quotaStore.kind}`);
});
