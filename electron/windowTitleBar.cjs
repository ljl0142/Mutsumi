const { ipcMain } = require("electron");

const titleBarOptions = process.platform === "win32" ? {
  titleBarStyle: "hidden",
  titleBarOverlay: { color: "#f8f8f8", symbolColor: "#1f1f1f", height: 30 }
} : {};

function bindTitleBarTheme(win) {
  if (!titleBarOptions.titleBarOverlay) return;

  const { webContents } = win;
  const channel = "app:set-title-bar-colors";
  const update = (event, colors) => {
    if (event.sender !== webContents || event.senderFrame !== webContents.mainFrame) return;

    const { color, symbolColor } = colors ?? {};
    const isHexColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    if (isHexColor(color) && isHexColor(symbolColor)) {
      win.setTitleBarOverlay({ color, symbolColor });
    }
  };
  ipcMain.on(channel, update);
  win.once("closed", () => ipcMain.removeListener(channel, update));
}

module.exports = { titleBarOptions, bindTitleBarTheme };
