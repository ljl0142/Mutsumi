const fs = require("node:fs");
const path = require("node:path");

function configuredServiceUrl() {
  const override = process.env.MUTSUMI_SERVICE_URL?.trim();
  if (override) return override;

  const candidates = [
    ...(process.resourcesPath ? [path.join(process.resourcesPath, "service-config.json")] : []),
    path.join(__dirname, "service-config.json"),
    path.join(__dirname, "..", "service-config.json")
  ];

  for (const candidate of candidates) {
    try {
      const { serviceUrl } = JSON.parse(fs.readFileSync(candidate, "utf8").replace(/^\uFEFF/, "")) || {};
      if (typeof serviceUrl === "string" && serviceUrl.trim()) return serviceUrl.trim();
    } catch {
      // Continue to the next config location.
    }
  }
  return "";
}

async function requestFreeService(serviceUrl, deviceId, route, options = {}) {
  if (!serviceUrl) throw new Error("FREE_SERVICE_NOT_CONFIGURED");
  const response = await fetch(`${serviceUrl.replace(/\/$/, "")}${route}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-Mutsumi-Device-Id": deviceId,
      ...(options.headers || {})
    }
  }).catch(() => {
    throw new Error("FREE_SERVICE_FAILED");
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `FREE_SERVICE_FAILED:${response.status}`);
  return payload;
}

async function runFreeAssistant(serviceUrl, deviceId, request) {
  const result = await requestFreeService(serviceUrl, deviceId, "/v1/assistant", {
    method: "POST",
    body: JSON.stringify(request)
  });
  return result.value;
}

async function getFreeQuota(serviceUrl, deviceId) {
  return requestFreeService(serviceUrl, deviceId, "/v1/quota");
}

module.exports = { configuredServiceUrl, getFreeQuota, runFreeAssistant };
