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
// A new way to drive a browser (Safari through Appium or safaridriver, say) is one more function
// like openAndroid() below. It must give:
//   newContext()   a fresh browser window, as Playwright's BrowserContext
//   reach(port)    makes http://localhost:<port> on the device lead to this computer
//   detect(page)   { target, seen }: what the browser and the device say about themselves
//   close()        ends what it started and nothing else
//   screenKeyboard null, or { how, open(page, box) }: brings up the on-screen keyboard on this text box
//   keyboard       whether the device has a keyboard with a Tab key; tabKey, if Tab alone does
//                  not reach buttons there
// Of the page the journeys use: goto, url, screenshot, viewportSize, evaluate (reading only),
// getByRole, getByText, getByLabel, locator, keyboard.press and type, context().setOffline; of a
// control: click, fill, check, selectOption, inputValue, setInputFiles, count, first, filter, and,
// or, waitFor, boundingBox, evaluate. One it cannot do must throw, so that the check is recorded as
// stopped and never as passed.
export const TARGETS = {
  "chrome-desktop": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: DESKTOP, usual: true },
  "edge-desktop": { engine: "chromium", launch: () => ({ channel: "msedge" }), context: DESKTOP, usual: true },
  "chrome-phone-size": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: PHONE, usual: true },
  "chrome-small-phone-size-dark": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: SMALL_PHONE, theme: "dark", usual: true },
  "chrome-desktop-large-text": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: { ...DESKTOP, reducedMotion: "reduce" }, textSize: "xl" },
  "chrome-phone-size-large-text": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: { ...PHONE, reducedMotion: "reduce" }, textSize: "xl" },
  "chrome-short-phone-size-large-text": { engine: "chromium", launch: () => ({ executablePath: findChrome() }), context: { ...PHONE, viewport: { width: 390, height: 628 }, reducedMotion: "reduce" }, textSize: "xl" },
  // Playwright's own builds of the other two engines (npx playwright-core install webkit firefox).
  // Its WebKit is not Safari: it shares the engine, not the phone.
  "webkit-desktop": { engine: "webkit", launch: () => ({}), context: DESKTOP },
  "webkit-phone-size": { engine: "webkit", launch: () => ({}), context: PHONE },
  "firefox-desktop": { engine: "firefox", launch: () => ({}), context: DESKTOP },
  // Chrome on the Android emulator or phone that adb lists (one of them, or ANDROID_SERIAL).
  "android-chrome": { engine: "android", launch: () => ({}), context: {} },
  // Named here so that a run says they were not run. They need a Mac, and a driver as above.
  "ios-simulator-safari": { engine: "safari", launch: () => ({}), context: {} },
  "iphone-safari": { engine: "safari", launch: () => ({}), context: {} },
};

/** A keyboard with a Tab key: the desktop browsers. A phone, or a phone's size and touch, has none. */
export const hasKeyboard = (name) => !["android", "safari"].includes(TARGETS[name].engine) && !TARGETS[name].context.hasTouch;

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

// A phone's size in a desktop browser has no on-screen keyboard. This stands in for one, reported to
// the page the way browsers report a real one: the page keeps its size, only its lower part is
// covered, and the visible part moves just far enough to show the text box (as Chrome on Android
// and Safari do). A finger, and what a real keyboard does besides, are not part of it.
const KEYBOARD_PART = 0.4; // of the height; 312 of 811 px on Android 15, Chrome 124
const standInKeyboard = {
  how: "a stand-in keyboard over the lower part of the page",
  prepare: () => {
    window.__tmKeyboard = { height: 0, moved: 0 };
    const proto = window.VisualViewport.prototype;
    const height = Object.getOwnPropertyDescriptor(proto, "height");
    const offsetTop = Object.getOwnPropertyDescriptor(proto, "offsetTop");
    Object.defineProperty(proto, "height", { configurable: true, get() { return height.get.call(this) - window.__tmKeyboard.height; } });
    Object.defineProperty(proto, "offsetTop", { configurable: true, get() { return offsetTop.get.call(this) + window.__tmKeyboard.moved; } });
    // It goes when the focus goes to something that is not typed in, as a real one does.
    document.addEventListener("focusin", (e) => {
      if (!window.__tmKeyboard.height || e.target.matches("input, textarea, [contenteditable]")) return;
      window.__tmKeyboard = { height: 0, moved: 0 };
      ["resize", "scroll"].forEach((type) => window.visualViewport.dispatchEvent(new Event(type)));
    });
  },
  open: async (page, box) => {
    await box.click();
    await box.evaluate((el, part) => {
      const covered = Math.round(window.innerHeight * part);
      const below = el.getBoundingClientRect().bottom + 8 - (window.innerHeight - covered);
      window.__tmKeyboard = { height: covered, moved: Math.max(0, Math.min(covered, Math.round(below))) };
      ["resize", "scroll"].forEach((type) => window.visualViewport.dispatchEvent(new Event(type)));
    }, KEYBOARD_PART);
  },
};

/** Opens a target. Gives { newContext, reach, detect, close, keyboard, screenKeyboard, tabKey }. */
export async function openTarget(name) {
  const t = TARGETS[name];
  if (!t) throw new Error(`unknown target ${name}; one of ${Object.keys(TARGETS).join(", ")}`);
  if (t.engine === "android") return openAndroid();
  if (t.engine === "safari") throw new NotHere(`${name}: this needs a Mac, and there is no driver for it yet`);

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
    keyboard: hasKeyboard(name),
    // On a Mac, Safari's Tab goes to text boxes only unless it is told otherwise; Option+Tab goes everywhere.
    tabKey: t.engine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab",
    screenKeyboard: t.context.hasTouch ? standInKeyboard : null,
    newContext: async () => {
      const context = await browser.newContext({ locale: "en-US", ...(t.engine === "firefox" ? plain : t.context) });
      if (t.context.hasTouch) await context.addInitScript(standInKeyboard.prepare);
      return context;
    },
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

const ANDROID_START_MS = 90000;

/** Before a press or a tick on this page, `first` runs. Other pages of the same run are not touched. */
const before = new WeakMap();
export function pressesAfter(page, first) {
  before.set(page, first);
  const controls = Object.getPrototypeOf(page.locator("html"));
  if (controls.tmPressesAfter) return;
  controls.tmPressesAfter = true;
  for (const name of ["click", "check"]) {
    const usual = controls[name];
    controls[name] = async function press(...args) {
      await before.get(this.page())?.();
      return usual.apply(this, args);
    };
  }
}

async function openAndroid() {
  const devices = await playwright._android.devices().catch(() => []);
  const wanted = process.env.ANDROID_SERIAL;
  const device = wanted ? devices.find((d) => d.serial() === wanted) : devices[0];
  if (!device) throw new NotHere("android-chrome: adb lists no Android device or emulator");
  const say = async (command) => (await device.shell(command)).toString("utf8").trim();
  await device.shell("am force-stop com.android.chrome");
  // Opened after typing, the keyboard moves the visible part of the page, and Playwright's own
  // press then does not reach the button (seen on Android 15 with Chrome 124). A finger does. So
  // before a press the keyboard is put away, as a person can with Back. What a press with the
  // keyboard open does is therefore NOT part of what this driver shows.
  const keyboardShown = async () => /mInputShown=true/.test(await say("dumpsys input_method"));
  const hideKeyboard = async () => {
    if (!(await keyboardShown())) return; // Back would leave the page
    await say("input keyevent 4");
    for (let i = 0; i < 20; i += 1) {
      if (!(await keyboardShown())) return;
      await new Promise((r) => { setTimeout(r, 150); });
    }
    throw new Error("android-chrome: the keyboard did not close");
  };
  // On a new device Chrome stops at its welcome screens, and launchBrowser() waits for ever.
  const launch = async () => {
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, ANDROID_START_MS); });
    const opened = await Promise.race([device.launchBrowser(), late]);
    clearTimeout(timer);
    if (opened) opened.on("page", (page) => pressesAfter(page, hideKeyboard));
    return opened;
  };
  let context = await launch();
  let used = false;
  if (!context) {
    await device.close().catch(() => {});
    throw new NotHere(`android-chrome: Chrome did not open within ${ANDROID_START_MS / 1000} s. On a new device, open it once by hand (README.md, "A new Android device")`);
  }
  const ports = [];
  return {
    keyboard: false,
    screenKeyboard: {
      how: "the device's own keyboard",
      open: async (page, box) => {
        await box.click();
        for (let i = 0; i < 40; i += 1) {
          // Shown, and the page was told: what can be seen is smaller than the page.
          if ((await keyboardShown()) && (await page.evaluate(() => visualViewport.height < innerHeight * 0.85))) return;
          await new Promise((r) => { setTimeout(r, 150); });
        }
        throw new Error("android-chrome: the keyboard did not open");
      },
    },
    // One browser, one context: the device's own Chrome. A second person needs a second device.
    // A journey closes its context when it is done, and with it the browser: the next one opens it again.
    newContext: async () => {
      if (used) context = await launch();
      if (!context) throw new Error(`android-chrome: Chrome did not open again within ${ANDROID_START_MS / 1000} s`);
      used = true;
      return context;
    },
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
          browser_version: /versionName=(\S+)/.exec(version)?.[1] || null,
          // What the device itself answered over adb, for a real one. Not its serial number:
          // that names one person's phone.
          ...(emulator ? {} : { driver_session: { driver: "playwright android (adb)", manufacturer: await say("getprop ro.product.manufacturer"), model: await say("getprop ro.product.model"), build: await say("getprop ro.build.fingerprint") } }),
        },
        seen,
      };
    },
    close: async () => {
      await context?.close().catch(() => {});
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
