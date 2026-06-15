async function requestFreeService(serviceUrl, deviceId, route, options = {}) {
  if (!serviceUrl) throw new Error("FREE_SERVICE_NOT_CONFIGURED");
  const response = await fetch(`${serviceUrl.replace(/\/$/, "")}${route}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-Mutsumi-Device-Id": deviceId,
      ...(options.headers || {})
    }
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

module.exports = { getFreeQuota, runFreeAssistant };
