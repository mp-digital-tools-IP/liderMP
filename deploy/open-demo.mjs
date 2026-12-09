import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const dir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.CLUB_DEMO_PORT || 4188);
const url = "http://127.0.0.1:" + port;
async function available() {
  try {
    const response = await fetch(url + "/api/health", {
      signal: AbortSignal.timeout(600),
    });
    const data = await response.json();
    return (
      data.service === "polytech-club" &&
      data.mode === "demo" &&
      data.release === "0.2.0"
    );
  } catch {
    return false;
  }
}
function openBrowser() {
  console.log("Портал доступен по адресу " + url);
  if (process.platform === "win32" && !process.argv.includes("--no-browser"))
    spawn("explorer.exe", [url], {
      detached: true,
      windowsHide: true,
      stdio: "ignore",
    }).unref();
}
if (process.versions.node.split(".")[0] !== "24") {
  console.error("Для демонстрации нужен Node.js 24.x.");
  process.exitCode = 1;
} else if (await available()) {
  openBrowser();
} else {
  const child = spawn(process.execPath, [join(dir, "server", "demo.mjs")], {
    cwd: dir,
    env: process.env,
    stdio: "inherit",
    windowsHide: true,
  });
  const stopped = new Promise((resolve) => child.once("exit", resolve));
  let ready = false;
  for (let i = 0; i < 60 && child.exitCode === null; i++) {
    if (await available()) {
      ready = true;
      break;
    }
    await sleep(150);
  }
  if (!ready) {
    if (child.exitCode === null) child.kill();
    console.error(
      "Портал не запустился. Проверьте Node.js 24 и доступность порта " + port,
    );
    process.exitCode = 1;
  } else {
    openBrowser();
    console.log(
      "Для остановки демонстрации закройте это окно или нажмите Ctrl+C.",
    );
    process.on("SIGINT", () => child.kill());
    process.exitCode = (await stopped) || 0;
  }
}
