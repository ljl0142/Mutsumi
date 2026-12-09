const titleBarOptions = process.platform === "win32" ? {
  titleBarStyle: "hidden",
  titleBarOverlay: { color: "#f8f8f8", symbolColor: "#1f1f1f", height: 30 }
} : {};

function bindTitleBarTheme(win) {
  if (!titleBarOptions.titleBarOverlay) return;

  win.webContents.ipc.on("app:set-title-bar-colors", (event, colors) => {
    if (event.senderFrame !== win.webContents.mainFrame) return;

    const { color, symbolColor } = colors ?? {};
    const isHexColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    if (isHexColor(color) && isHexColor(symbolColor)) {
      win.setTitleBarOverlay({ color, symbolColor });
    }
  });
}

module.exports = { titleBarOptions, bindTitleBarTheme };
