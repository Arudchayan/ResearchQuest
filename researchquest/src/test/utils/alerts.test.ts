// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("reuses the audio context and schedules a finite sound", async () => {
  const start = vi.fn();
  const stop = vi.fn();
  const resume = vi.fn().mockResolvedValue(undefined);
  const setValueAtTime = vi.fn();
  const exponentialRampToValueAtTime = vi.fn();
  const audio = vi.fn(function () {
    return {
      state: "suspended", resume, currentTime: 4,
      createOscillator: () => ({
        connect: vi.fn(), start, stop,
        frequency: { setValueAtTime, exponentialRampToValueAtTime },
      }),
      createGain: () => ({
        connect: vi.fn(), gain: { setValueAtTime, exponentialRampToValueAtTime },
      }),
    };
  });
  vi.stubGlobal("AudioContext", audio);
  const { warmupAudio, playTimerCompleteSound } = await import("../../utils/alerts");
  warmupAudio();
  playTimerCompleteSound();
  expect(audio).toHaveBeenCalledTimes(1);
  expect(resume).toHaveBeenCalledOnce();
  expect(start).toHaveBeenCalledWith(4);
  expect(stop).toHaveBeenCalledWith(5.5);
  expect(exponentialRampToValueAtTime.mock.calls).toEqual([[1046.5, 4.1], [0.001, 5.5]]);
});

it("returns denied when notifications are unavailable", async () => {
  vi.stubGlobal("window", {});
  const { requestNotificationPermission, showTimerCompleteNotification } = await import("../../utils/alerts");
  await expect(requestNotificationPermission()).resolves.toBe("denied");
  expect(() => showTimerCompleteNotification("Fixture")).not.toThrow();
});

it.each(["granted", "denied", "default"])("handles notification permission %s", async permission => {
  const notification = vi.fn(function () {});
  vi.stubGlobal("Notification", Object.assign(notification, {
    permission, requestPermission: vi.fn().mockResolvedValue(permission),
  }));
  const { requestNotificationPermission, showTimerCompleteNotification } = await import("../../utils/alerts");
  await expect(requestNotificationPermission()).resolves.toBe(permission);
  showTimerCompleteNotification("Fixture", { body: "Done" });
  expect(notification.mock.calls).toEqual(permission === "granted"
    ? [["Fixture", { icon: "/favicon.svg", silent: true, body: "Done" }]]
    : []);
});

it("handles a rejected permission request", async () => {
  const error = new Error("fixture rejection");
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("Notification", { requestPermission: vi.fn().mockRejectedValue(error) });
  const { requestNotificationPermission } = await import("../../utils/alerts");
  await expect(requestNotificationPermission()).resolves.toBe("denied");
  expect(output).toHaveBeenCalledWith("[RQ] Failed to request notification permission: fixture rejection");
});

it("logs audio initialization errors without throwing", async () => {
  vi.stubGlobal("AudioContext", class {
    constructor() {
      throw new Error("fixture unavailable");
    }
  });
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  const { warmupAudio, playTimerCompleteSound } = await import("../../utils/alerts");
  warmupAudio();
  playTimerCompleteSound();
  expect(output.mock.calls).toEqual([
    ["[RQ] Failed to warm up audio: fixture unavailable"],
    ["[RQ] Failed to play timer completion sound: fixture unavailable"],
  ]);
});

it("reports synchronous notification failures", async () => {
  const notification = Object.assign(class {
    constructor() {
      throw new Error("fixture unavailable");
    }
  }, { permission: "granted" });
  vi.stubGlobal("Notification", notification);
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  const { showTimerCompleteNotification } = await import("../../utils/alerts");
  showTimerCompleteNotification("Fixture");
  expect(output).toHaveBeenCalledWith("[RQ] Failed to show notification: fixture unavailable");
});

it("does not try to play sound when audio is unsupported", async () => {
  vi.stubGlobal("AudioContext", undefined);
  vi.stubGlobal("webkitAudioContext", undefined);
  vi.stubEnv("DEV", true);
  const output = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { playTimerCompleteSound } = await import("../../utils/alerts");
  playTimerCompleteSound();
  expect(output).toHaveBeenCalledWith("AudioContext not supported");
  vi.unstubAllEnvs();
});

it("reports asynchronous audio resume failures", async () => {
  const resume = vi.fn().mockRejectedValue(new Error("fixture rejected"));
  vi.stubGlobal("AudioContext", vi.fn(function () {
    return { state: "suspended", resume };
  }));
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  const { warmupAudio } = await import("../../utils/alerts");
  warmupAudio();
  await vi.waitFor(() => expect(output).toHaveBeenCalledWith("[RQ] Failed to resume audio context: fixture rejected"));
});
