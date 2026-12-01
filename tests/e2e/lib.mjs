// Gemeinsame Hilfen für die End-to-End-Tests (App starten, per CDP steuern, Schritte protokollieren).
import { spawn, execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const EXE = process.env.E2E_EXE ?? path.join(ROOT, "src-tauri/target/debug/pole-position.exe");
export const APPDATA = path.join(process.env.APPDATA, "com.pole-position.app");
export const TMP = path.join(ROOT, ".e2e-tmp");
fs.mkdirSync(TMP, { recursive: true });

export function createRunner({ dataDirName, port }) {
  const DATA = path.join(APPDATA, dataDirName);
  const state = { child: null, browser: null, page: null, failures: 0, shot: 0 };

  async function launch() {
    state.child = spawn(EXE, [], {
      env: { ...process.env, POLE_POSITION_DATA_DIR: DATA, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
      stdio: "ignore",
    });
    for (let i = 0; i < 60; i++) {
      try {
        state.browser = await chromium.connectOverCDP(`http://localhost:${port}`);
        const p = state.browser.contexts()[0]?.pages()[0];
        if (p) {
          state.page = p;
          break;
        }
      } catch {
        /* App startet noch */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!state.page) throw new Error("App-Fenster nicht erreichbar");
    const page = state.page;
    page.on("pageerror", (e) => console.log("   [pageerror]", e.message));
    page.setDefaultTimeout(20000);
    await page.waitForSelector("nav");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector("nav");
    return page;
  }

  async function shutdown() {
    try {
      await state.browser?.close();
    } catch {
      /* ignorieren */
    }
    if (state.child) {
      const exited = new Promise((r) => state.child.once("exit", r));
      execFileSync("taskkill", ["/PID", String(state.child.pid), "/T", "/F"], { stdio: "ignore" });
      await exited;
    }
    state.child = state.browser = state.page = null;
    await new Promise((r) => setTimeout(r, 800));
  }

  async function step(name, fn) {
    if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY).test(name)) return;
    const t0 = Date.now();
    try {
      await fn();
      console.log(`✓ ${name} (${Date.now() - t0} ms)`);
    } catch (e) {
      state.failures++;
      console.log(`✗ ${name}\n   ${String(e.message).split("\n").slice(0, 5).join("\n   ")}`);
      try {
        await state.page?.screenshot({ path: path.join(TMP, `fail-${dataDirName}-${++state.shot}.png`) });
      } catch {
        /* ignorieren */
      }
    }
  }

  const pickFile = (file, title) =>
    new Promise((resolve, reject) =>
      execFile(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "tests/e2e/pick-file.ps1"), "-Path", file, ...(title ? ["-Title", title] : [])],
        (err, _o, stderr) => (err ? reject(new Error(String(stderr || err.message))) : resolve()),
      ),
    );

  return { DATA, state, launch, shutdown, step, pickFile, fresh: () => fs.rmSync(DATA, { recursive: true, force: true }) };
}

export const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
