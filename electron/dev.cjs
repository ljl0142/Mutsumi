const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const projectRoot = path.join(__dirname, "..");
const viteBin = path.join(projectRoot, "node_modules", "vite", "bin", "vite.js");
const electronBin = require("electron");
const mainProcess = path.join(__dirname, "main.cjs");
const serviceProcess = path.join(projectRoot, "server", "index.cjs");
const devUserDataDir = path.join("D:", "AliceWonderland", "Tools", "pdf_data");

function loadDevelopmentServiceKey() {
  const settingsFile = path.join(process.env.PDF_READING_USER_DATA_DIR || devUserDataDir, "storage", "assistant-settings.json");
  try {
    const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    const key = settings?.apiKeys?.qwen?.trim();
    return key ? { DASHSCOPE_API_KEY: key } : {};
  } catch {
    return {};
  }
}

function spawnProcess(command, args, env = {}) {
  return spawn(command, args, {
    cwd: projectRoot,
    env: { ...process.env, ...env },
    stdio: "inherit",
    shell: false
  });
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = http.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function findAvailablePort(startPort = 5173) {
  for (let port = startPort; port < startPort + 50; port += 1) {
    if (await isPortAvailable(port)) return port;
  }
  throw new Error(`No available dev server port found from ${startPort}.`);
}

function waitForUrl(url, label, timeoutMs = 30000) {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const check = () => {
      const request = http.get(url, (response) => {
        response.resume();
        resolve();
      });

      request.on("error", () => {
        if (Date.now() - startedAt > timeoutMs) {
          reject(new Error(`${label} did not start in time.`));
          return;
        }
        setTimeout(check, 250);
      });
    };

    check();
  });
}

let vite = null;
let service = null;
let electron = null;

function stopProcess(process) {
  if (process && !process.killed) process.kill();
}

function cleanup() {
  stopProcess(electron);
  stopProcess(vite);
  stopProcess(service);
}

(async () => {
  const [rendererPort, servicePort] = await Promise.all([
    findAvailablePort(5173),
    findAvailablePort(8787)
  ]);
  const rendererUrl = `http://127.0.0.1:${rendererPort}`;
  const serviceUrl = `http://127.0.0.1:${servicePort}`;

  service = spawnProcess(process.execPath, [serviceProcess], {
    MUTSUMI_SERVICE_PORT: String(servicePort),
    MUTSUMI_FREE_MOCK: process.env.MUTSUMI_FREE_MOCK ?? "0",
    ...loadDevelopmentServiceKey()
  });
  vite = spawnProcess(process.execPath, [viteBin, "--host", "127.0.0.1", "--port", String(rendererPort), "--strictPort"]);

  await Promise.all([
    waitForUrl(rendererUrl, "Vite dev server"),
    waitForUrl(`${serviceUrl}/health`, "Mutsumi free service")
  ]);
  return { rendererUrl, serviceUrl };
})()
  .then(({ rendererUrl, serviceUrl }) => {
    electron = spawnProcess(electronBin, [mainProcess], {
      ELECTRON_START_URL: rendererUrl,
      MUTSUMI_SERVICE_URL: serviceUrl,
      NODE_ENV: "development",
      PDF_READING_USER_DATA_DIR: process.env.PDF_READING_USER_DATA_DIR || devUserDataDir
    });

    electron.on("exit", (code) => {
      stopProcess(vite);
      stopProcess(service);
      process.exit(code ?? 0);
    });
  })
  .catch((error) => {
    console.error(error);
    cleanup();
    process.exit(1);
  });

process.on("SIGINT", () => {
  cleanup();
  process.exit(0);
});

process.on("SIGTERM", () => {
  cleanup();
  process.exit(0);
});
