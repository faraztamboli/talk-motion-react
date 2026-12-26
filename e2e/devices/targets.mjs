/* eslint-env node */
// The devices the portable journeys run on: each configuration once, by name, so a run can be
// repeated. What a run was really made on is read from the browser when it runs (`detect`), and
// only that goes into the record: a name in this file proves nothing.
//
// kind, in the record:
//   desktop-browser    a browser on this computer, as a desktop
//   emulated-viewport  the same browser with a phone's size and touch. It is not a simulator and
//                      says nothing about a phone's browser, keyboard, voice or screen reader
//   os-emulator        Android's own emulator, with its own Chrome
//   os-simulator       Apple's simulator (needs a Mac; no driver here yet)
//   physical-device    a real device, at the end of a cable or a network
import { createRequire } from "node:module";
import { findChrome } from "../journeys/lib.mjs";

const require = createRequire(import.meta.url);
const playwright = require("playwright-core");

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const SMALL_PHONE = { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

/** name -> { engine, launch, context, theme, textSize (the app's own setting) }. `usual`: run when no name is given. */
export const TARGETS = {
  "chrome-desktop": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: DESKTOP, usual: true },
  "edge-desktop": { engine: "chromium", launch: () => ({ channel: "msedge" }), context: DESKTOP, usual: true },
  "chrome-phone-size": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: PHONE, usual: true },
  "chrome-small-phone-size-dark": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: SMALL_PHONE, theme: "dark", usual: true },
  "chrome-desktop-large-text": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: { ...DESKTOP, reducedMotion: "reduce" }, textSize: "xl" },
  // Playwright's own builds of the other two engines (npx playwright-core install webkit firefox).
  // Its WebKit is not Safari: it shares the engine, not the phone.
  "webkit-desktop": { engine: "webkit", launch: () => ({}), context: DESKTOP },
  "webkit-phone-size": { engine: "webkit", launch: () => ({}), context: PHONE },
  "firefox-desktop": { engine: "firefox", launch: () => ({}), context: DESKTOP },
  // Chrome on the Android emulator or phone that adb lists (one of them, or ANDROID_SERIAL).
  "android-chrome": { engine: "android", launch: () => ({}), context: {} },
};

/** Something this computer does not have: the run is recorded as "not-run", never left out. */
export class NotHere extends Error {}

const desktopBrand = (brands) => (brands || []).map((b) => b.brand).find((b) => /Edge|Google Chrome|Opera/.test(b));

/** What the page itself can say about the browser it is in, the same on every device. */
const readPage = (page) => page.evaluate(async () => {
  const data = navigator.userAgentData;
  const more = data?.getHighEntropyValues ? await data.getHighEntropyValues(["platformVersion", "model"]).catch(() => ({})) : {};
  return {
    agent: navigator.userAgent,
    brands: data?.brands || [],
    platform: data?.platform || navigator.platform,
    platformVersion: more.platformVersion || null,
    language: navigator.language,
    viewport: { width: innerWidth, height: innerHeight },
    scale: devicePixelRatio,
    reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
    forced: matchMedia("(forced-colors: active)").matches,
    secure: isSecureContext,
    touch: navigator.maxTouchPoints > 0,
    theme: document.documentElement.dataset.theme || null,
    // the size of the page's basic text, against the 16 px a browser starts with
    textScale: Math.round((100 * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 16) / 100,
  };
});

/** Opens a target. Gives { context, reach, detect, close }. */
export async function openTarget(name) {
  const t = TARGETS[name];
  if (!t) throw new Error(`unknown target ${name}; one of ${Object.keys(TARGETS).join(", ")}`);
  if (t.engine === "android") return openAndroid();

  let browser;
  try {
    browser = await playwright[t.engine].launch({ headless: true, ...t.launch() });
  } catch (ex) {
    if (/Executable doesn't exist|is not found|not found at|Google Chrome not found/i.test(ex.message)) throw new NotHere(`${name}: this browser is not installed here`);
    throw ex;
  }
  // Firefox knows no "mobile" setting; the size and touch are what is left of it.
  const { isMobile, ...plain } = t.context;
  return {
    newContext: () => browser.newContext({ locale: "en-US", ...(t.engine === "firefox" ? plain : t.context) }),
    reach: async () => {},
    detect: async (page) => {
      const seen = await readPage(page);
      return {
        target: {
          kind: seen.touch ? "emulated-viewport" : "desktop-browser",
          provider: "local",
          device: null,
          os: process.platform,
          os_version: require("node:os").release(),
          browser: desktopBrand(seen.brands) || `Playwright ${browser.browserType().name()}`,
          browser_version: browser.version(),
        },
        seen,
      };
    },
    close: () => browser.close(),
  };
}

async function openAndroid() {
  const devices = await playwright._android.devices().catch(() => []);
  const wanted = process.env.ANDROID_SERIAL;
  const device = wanted ? devices.find((d) => d.serial() === wanted) : devices[0];
  if (!device) throw new NotHere("android-chrome: adb lists no Android device or emulator");
  const say = async (command) => (await device.shell(command)).toString("utf8").trim();
  await device.shell("am force-stop com.android.chrome");
  const context = await device.launchBrowser();
  const ports = [];
  return {
    // One browser, one context: the device's own Chrome. A second person needs a second device.
    newContext: async () => context,
    // On the device, localhost:<port> becomes this computer's <port>. localhost is what lets
    // the page use the microphone, the clipboard and the offline worker without a certificate.
    reach: async (port) => {
      await adb(device.serial(), ["reverse", `tcp:${port}`, `tcp:${port}`]);
      ports.push(port);
    },
    detect: async (page) => {
      const seen = await readPage(page);
      const emulator = (await say("getprop ro.boot.qemu")) === "1" || (await say("getprop ro.kernel.qemu")) === "1";
      const version = await say("dumpsys package com.android.chrome | grep -m1 versionName");
      return {
        target: {
          kind: emulator ? "os-emulator" : "physical-device",
          provider: "local",
          device: await say("getprop ro.product.model"),
          os: "android",
          os_version: await say("getprop ro.build.version.release"),
          browser: "Chrome for Android",
          browser_version: version.split("=")[1]?.trim() || null,
          // What the device itself answered over adb, for a real one. Not its serial number:
          // that names one person's phone.
          ...(emulator ? {} : { driver_session: { driver: "playwright android (adb)", manufacturer: await say("getprop ro.product.manufacturer"), model: await say("getprop ro.product.model"), build: await say("getprop ro.build.fingerprint") } }),
        },
        seen,
      };
    },
    close: async () => {
      await context.close().catch(() => {});
      for (const port of ports) await adb(device.serial(), ["reverse", "--remove", `tcp:${port}`]).catch(() => {});
      await device.close();
    },
  };
}

function adb(serial, args) {
  const { execFile } = require("node:child_process");
  return new Promise((resolve, reject) => {
    execFile(process.env.ADB_PATH || "adb", ["-s", serial, ...args], (error, out) => (error ? reject(error) : resolve(out)));
  });
}
