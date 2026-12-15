import { expect, it } from "vitest";
import { VERSION } from "../src/version.js";

it("exposes a semver tool version", () => {
  expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
});
