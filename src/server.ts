/** Debe ser el primer import: carga `backend/.env` antes que el resto del árbol lea `process.env`. */
import "./loadEnv.js";
import { createServer } from "node:http";
import { app } from "./app.js";
import { attachGeminiLiveWebSocketProxy } from "./lib/geminiLiveWebSocketProxy.js";
import { ensureUploadRoot } from "./lib/uploadStorage.js";
import { startWalletCron } from "./lib/walletScheduler.js";

ensureUploadRoot();

const port = Number(process.env.PORT ?? 4000);

const httpServer = createServer(app);
attachGeminiLiveWebSocketProxy(httpServer);

httpServer.listen(port, () => {
  console.log(`Backend running on http://localhost:${port}`);
  startWalletCron();
});
