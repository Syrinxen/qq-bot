const path = require("path");
const { app, BrowserWindow, ipcMain, nativeTheme, dialog } = require("electron");
const { BotManager } = require("./core/bot-manager");

nativeTheme.themeSource = "light";

const manager = new BotManager();

async function createWindow() {
  await manager.init();

  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: "#eef1e6",
    title: "QQ Bot Control Center",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false,
    },
  });

  await window.loadFile(path.join(__dirname, "ui", "index.html"));
}

ipcMain.handle("dashboard:get", async () => manager.getDashboardState());
ipcMain.handle("bots:save", async (_event, bots) => manager.saveBots(bots));
ipcMain.handle("bots:start", async (_event, botId) => manager.startBotInstance(botId));
ipcMain.handle("bots:stop", async (_event, botId) => manager.stopBotInstance(botId));
ipcMain.handle("bots:startAll", async () => manager.startAll());
ipcMain.handle("bots:stopAll", async () => manager.stopAll());
ipcMain.handle("app:showError", async (_event, payload) => {
  await dialog.showMessageBox({
    type: "error",
    title: payload?.title || "Operation Failed",
    message: payload?.message || "Unknown error",
  });
});

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
