const fs = require("node:fs");
const path = require("node:path");

const configPath = path.join(__dirname, "..", "electron", "service-config.json");

function checkReleaseConfig(filePath = configPath) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("缺少 electron/service-config.json。请按同目录的示例文件配置中转地址。");
    if (error instanceof SyntaxError) throw new Error("electron/service-config.json 必须是有效的 JSON。");
    throw error;
  }

  let url;
  try {
    if (typeof config?.serviceUrl === "string") url = new URL(config.serviceUrl.trim());
  } catch {
    // Report a consistent error for all unusable URLs.
  }
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      /(^|\.)example\.(com|net|org)$/i.test(url.hostname.replace(/\.$/, ""))) {
    throw new Error("serviceUrl 必须是实际的 HTTPS 中转地址，且不含用户名、密码、查询参数或片段。");
  }
  return url;
}

if (require.main === module) {
  try {
    checkReleaseConfig();
    console.log("中转地址配置检查通过。");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { checkReleaseConfig };
