import test from "node:test";
import assert from "node:assert/strict";
import { APP_THEMES, isValidThemeId, getThemeOption, getNextThemeId } from "../src/lib/themes";

test("APP_THEMES includes all four Liquid Glass options", () => {
  assert.equal(APP_THEMES.length, 4);
  assert.deepEqual(
    APP_THEMES.map((t) => t.id),
    ["light", "dark", "emerald", "sapphire"]
  );
  assert.equal(getThemeOption("emerald").label, "Forest Emerald & Warm Cream");
  assert.equal(getThemeOption("sapphire").label, "Midnight Sapphire & Platinum");
});

test("isValidThemeId validates all four theme IDs cleanly", () => {
  assert.equal(isValidThemeId("light"), true);
  assert.equal(isValidThemeId("dark"), true);
  assert.equal(isValidThemeId("emerald"), true);
  assert.equal(isValidThemeId("sapphire"), true);
  assert.equal(isValidThemeId("neon"), false);
  assert.equal(isValidThemeId(null), false);
});

test("getNextThemeId cycles through all 4 themes in order", () => {
  assert.equal(getNextThemeId("light"), "dark");
  assert.equal(getNextThemeId("dark"), "emerald");
  assert.equal(getNextThemeId("emerald"), "sapphire");
  assert.equal(getNextThemeId("sapphire"), "light");
});
