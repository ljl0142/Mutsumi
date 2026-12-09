function encodeTranslatorRequest(request) {
  // Older frozen Python workers can read stdin with the Windows code page.
  // ASCII JSON escapes preserve UTF-16 code units across either encoding.
  return JSON.stringify(request).replace(/[^\x00-\x7f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function connectTranslatorWorker(child, timeoutMs, onClose) {
  const pending = [];
  let buffer = "";
  let stderr = "";
  let closedError;

  function close(error) {
    if (closedError) return;
    closedError = error;
    onClose();
    for (const item of pending.splice(0)) {
      clearTimeout(item.timer);
      item.reject(error);
    }
  }

  function stop(error) {
    if (closedError) return;
    close(error);
    child.kill();
  }

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    if (closedError) return;
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let payload;
      try {
        payload = JSON.parse(line);
      } catch (error) {
        stop(error);
        return;
      }
      const item = pending.shift();
      if (!item) continue;
      clearTimeout(item.timer);
      if (payload?.ok) item.resolve(payload.result ?? "");
      else item.reject(new Error(payload?.error || "本地翻译失败。"));
    }
  });

  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8192); });
  child.stdin.on("error", stop);
  child.on("error", stop);
  child.on("close", (code) => close(new Error(stderr.trim() || `本地翻译进程已退出：${code}`)));

  return {
    stop,
    translate(request) {
      if (closedError) return Promise.reject(closedError);
      return new Promise((resolve, reject) => {
        const input = `${encodeTranslatorRequest(request)}\n`;
        const timer = setTimeout(() => {
          // The bundled executable replies in order without IDs. Retire the
          // entire process when its queue can no longer be matched safely.
          stop(Object.assign(new Error("本地翻译超时。"), { code: "TRANSLATION_TIMEOUT" }));
        }, timeoutMs);
        pending.push({ resolve, reject, timer });
        child.stdin.write(input, "utf8", (error) => { if (error) stop(error); });
      });
    }
  };
}

module.exports = { connectTranslatorWorker, encodeTranslatorRequest };
