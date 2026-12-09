const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const https = require("node:https");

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
  const response = await requestJson(`${serviceUrl.replace(/\/$/, "")}${route}`, deviceId, options).catch(() => {
    throw new Error("FREE_SERVICE_FAILED");
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(response.payload.error || `FREE_SERVICE_FAILED:${response.status}`);
  }
  return response.payload;
}

function requestJson(address, deviceId, { method = "GET", body }, redirects = 0) {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    const transport = url.protocol === "https:" ? https : http;
    const request = transport.request(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Mutsumi-Device-Id": deviceId,
        ...(body ? { "Content-Length": Buffer.byteLength(body) } : {})
      }
    }, (response) => {
      const status = response.statusCode;
      response.on("error", reject);
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location && redirects < 5) {
        response.resume();
        const nextUrl = new URL(response.headers.location, url);
        if (nextUrl.origin !== url.origin) {
          reject(new Error("Cross-origin service redirect."));
          return;
        }
        const useGet = status === 303 || ((status === 301 || status === 302) && method === "POST");
        resolve(requestJson(nextUrl.href, deviceId, useGet ? {} : { method, body }, redirects + 1));
        return;
      }

      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { text += chunk; });
      response.on("end", () => {
        let payload = {};
        try { payload = JSON.parse(text) ?? {}; } catch { /* Preserve status for non-JSON responses. */ }
        resolve({ status, payload });
      });
    });
    request.on("error", reject);
    request.setTimeout(60000, () => request.destroy(new Error("Free service request timed out.")));
    request.end(body);
  });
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
