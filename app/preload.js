const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("controlCenter", {
  getDashboard: () => ipcRenderer.invoke("dashboard:get"),
  saveBots: (bots) => ipcRenderer.invoke("bots:save", bots),
  startBot: (botId) => ipcRenderer.invoke("bots:start", botId),
  stopBot: (botId) => ipcRenderer.invoke("bots:stop", botId),
  startAll: () => ipcRenderer.invoke("bots:startAll"),
  stopAll: () => ipcRenderer.invoke("bots:stopAll"),
  showError: (title, message) => ipcRenderer.invoke("app:showError", { title, message }),
});
