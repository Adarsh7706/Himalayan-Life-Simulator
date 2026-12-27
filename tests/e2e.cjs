const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.argv[2] || "playwright");

const root = path.resolve(__dirname, "..");
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".txt": "text/plain; charset=utf-8",
};

async function main() {
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
    const file = path.resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
    if (!file.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        response.writeHead(404).end(String(error));
        return;
      }
      response.writeHead(200, {
        "content-type": mimeTypes[path.extname(file)] || "application/octet-stream",
      });
      response.end(data);
    });
  });
  await new Promise((resolve) => server.listen(4179, "127.0.0.1", resolve));

  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=swiftshader", "--enable-webgl", "--enable-precise-memory-info"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  const characterLogs = [];
  const missingAssets = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    const messageText = message.text();
    if (messageText.includes("[Character load]")) characterLogs.push(messageText);
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      missingAssets.push(`${response.status()} ${response.url()}`);
  });
  const resultsDirectory = path.join(root, "test-results");
  fs.mkdirSync(resultsDirectory, { recursive: true });

  try {
    await page.goto("http://127.0.0.1:4179/tests/gltf-probe.html", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await page.waitForFunction(
      () => window.__nathanProbe?.some((event) => event.stage === "player-ready-state-reached"),
      null,
      { timeout: 90000 },
    );
    const probeReport = await page.evaluate(() => window.__nathanProbe);
    console.log(
      "Nathan GLTFLoader probe",
      JSON.stringify(
        probeReport.map(({ stage, elapsedMs, bytes, loadedBytes, jointCount, count, renderer }) => ({
          stage,
          elapsedMs,
          bytes,
          loadedBytes,
          jointCount,
          count,
          renderer,
        })),
      ),
    );
    if (process.env.GAME_CAPTURE_CHARACTER_SCREENSHOT !== "0")
      await page.locator("#character-preview").screenshot({
        path: path.join(resultsDirectory, "nathan-loaded-character.png"),
        timeout: 30000,
      });
    if (process.env.GAME_PROBE_ONLY === "1") {
      console.log("Independent Nathan loader probe completed.");
      return;
    }

    await page.goto("http://127.0.0.1:4179/?e2e=1", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    try {
      await page.waitForFunction(
        () => window.__gameDebug?.getState().playerModelLoaded,
        null,
        { timeout: 60000 },
      );
    } catch (error) {
      const playerState = await page.evaluate(
        () => window.__gameDebug?.getState() || null,
      );
      console.error(
        JSON.stringify(
          { playerState, characterLogs, startupErrors: errors, missingAssets },
          null,
          2,
        ),
      );
      throw error;
    }
    await page.waitForTimeout(1200);
    const menuState = await page.evaluate(() => window.__gameDebug.getState());
    const menuUiState = await page.evaluate(() => ({
      loadingClass: document.querySelector("#loading").className,
      loadingVisibility: getComputedStyle(document.querySelector("#loading")).visibility,
      menuClass: document.querySelector("#main-menu").className,
      menuVisibility: getComputedStyle(document.querySelector("#main-menu")).visibility,
      garageButton: document.querySelector("#garage-menu").getBoundingClientRect().toJSON(),
      hitTarget: (() => {
        const rect = document.querySelector("#garage-menu").getBoundingClientRect();
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.id;
      })(),
    }));
    console.log("Game loaded", JSON.stringify({ menuState, menuUiState }));
    const captureScreenshots = process.env.GAME_CAPTURE_SCREENSHOTS === "1";
    const takeScreenshot = (name) =>
      captureScreenshots && page.screenshot({
        path: path.join(resultsDirectory, name),
        timeout: 90000,
        animations: "disabled",
      });
    if (captureScreenshots) await takeScreenshot("after-main-menu.png");

    if (process.env.GAME_PERF_ONLY === "1") {
      await page.waitForTimeout(5000);
      const performanceState = await page.evaluate(
        () => window.__gameDebug.getState(),
      );
      const performanceReport = {
        mode: "software-rendered Chromium low preset",
        state: performanceState,
        errors,
        missingAssets,
      };
      fs.writeFileSync(
        path.join(resultsDirectory, "low-end-performance.json"),
        JSON.stringify(performanceReport, null, 2),
      );
      console.log("Low-end performance report", JSON.stringify(performanceReport));
      return;
    }

    const startState = await page.evaluate(() => {
      window.__gameDebug.chooseVehicle("bike");
      window.__gameDebug.startGame();
      return window.__gameDebug.getState();
    });
    if (!startState.playing)
      throw new Error("Game did not enter the playing state: " + JSON.stringify(startState));
    await page.waitForTimeout(1000);
    const initialNpcCount = await page.evaluate(
      () => window.__gameDebug.getState().npcModelsLoaded,
    );

    const walkBefore = await page.evaluate(
      () => window.__gameDebug.getState().playerPosition,
    );
    await page.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true })),
    );
    await page.waitForTimeout(450);
    await page.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "w", bubbles: true })),
    );
    const walkAfter = await page.evaluate(
      () => window.__gameDebug.getState().playerPosition,
    );
    const movementWorked = walkAfter[2] > walkBefore[2] + 0.3;

    await page.evaluate(() => {
      const [x, , z] = window.__gameDebug.getState().bikePosition;
      window.__gameDebug.setPlayerPosition(x, z);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true }));
    });
    await page.waitForTimeout(1400);
    const seatedState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );
    if (captureScreenshots) await takeScreenshot("after-driver-seated.png");

    await page.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true })),
    );
    await page.waitForTimeout(650);
    await page.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "w", bubbles: true })),
    );
    const drivingState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );
    await page.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true })),
    );
    await page.waitForTimeout(1200);
    const exitState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );
    if (captureScreenshots) await takeScreenshot("after-vehicle-exit.png");

    const walkingCharacterScale = exitState.playerModelScale;
    await page.evaluate(() => {
      window.__gameDebug.chooseVehicle("car");
      window.__gameDebug.interact();
    });
    await page.waitForTimeout(1400);
    const carSeatedState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );
    await page.evaluate(() => window.__gameDebug.interact());
    await page.waitForTimeout(1000);
    const carExitState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );

    await page.evaluate(() => {
      window.__gameDebug.setPlayerPosition(-8, -31);
      window.__gameDebug.interact();
    });
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.__gameDebug.setPlayerPosition(17, 42);
      window.__gameDebug.interact();
    });
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.__gameDebug.setPlayerPosition(0, -145);
      window.__gameDebug.interact();
    });
    await page.waitForTimeout(100);
    const finalState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );
    const presetCycle = await page.evaluate(() => {
      const states = [];
      for (const preset of [1, 2, 0]) {
        window.__gameDebug.applyGraphicsPreset(preset);
        states.push(window.__gameDebug.getState());
      }
      return states;
    });
    await page.evaluate(() => window.__gameDebug.cycleWeather());
    const rainLabel = await page.locator("#weather-btn").textContent();
    await page.waitForTimeout(3000);
    const graphicsState = await page.evaluate(
      () => window.__gameDebug.getState(),
    );
    if (captureScreenshots) await takeScreenshot("after-world-upgrade.png");

    const report = {
      probeReport,
      menuState,
      startState,
      initialNpcCount,
      movementWorked,
      walkBefore,
      walkAfter,
      seatedState,
      drivingPosition: drivingState.playerPosition,
      exitState,
      carSeatedState,
      carExitState,
      finalState,
      rainLabel,
      graphicsState,
      presetCycle,
      errors,
      characterLogs,
      missingAssets,
    };
    console.log(JSON.stringify(report, null, 2));
    if (
      !movementWorked ||
      initialNpcCount === 0 ||
      !seatedState.playerSeated ||
      !seatedState.playerVisible ||
      !exitState.playerVisible ||
      exitState.playerSeated ||
      !carSeatedState.playerSeated ||
      carSeatedState.vehicleType !== "car" ||
      !carSeatedState.playerVisible ||
      carSeatedState.playerModelScale >= walkingCharacterScale ||
      Math.hypot(
        carSeatedState.playerPosition[0] - carSeatedState.carPosition[0],
        carSeatedState.playerPosition[2] - carSeatedState.carPosition[2],
      ) > 0.75 ||
      carExitState.playerSeated ||
      !carExitState.playerVisible ||
      Math.abs(carExitState.playerModelScale - walkingCharacterScale) > 1e-8 ||
      finalState.missionStage !== 3 ||
      graphicsState.graphicsPreset !== "LOW" ||
      graphicsState.pixelRatio !== 1 ||
      graphicsState.renderWidth > 1280 ||
      graphicsState.renderHeight > 720 ||
      graphicsState.shadowsEnabled ||
      graphicsState.webglContextLost ||
      graphicsState.webglError !== 0 ||
      presetCycle.map((state) => state.graphicsPreset).join(",") !==
        "MEDIUM,HIGH,LOW" ||
      errors.length ||
      missingAssets.length
    )
      process.exitCode = 1;
    fs.writeFileSync(
      path.join(resultsDirectory, "playwright-report.json"),
      JSON.stringify(report, null, 2),
    );
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
