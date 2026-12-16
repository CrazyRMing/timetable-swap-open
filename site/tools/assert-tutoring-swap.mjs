// 輔導課（預設第八節）預設只和輔導課直接互換（週六除外）；allowMixedSwap 開啟後才能混調。
import assert from "node:assert/strict";
import { SCHOOL_CONFIG } from "../public/school-config.js";
import { canDirectExchange, isRunningCourse } from "../public/model.js";

// 測規則本身，不測各校設定：先固定成「第八節是輔導課、不開放混調」，結束時還原。
const saved = { tutoringPeriods: SCHOOL_CONFIG.tutoringPeriods, allowMixedSwap: SCHOOL_CONFIG.allowMixedSwap };
SCHOOL_CONFIG.tutoringPeriods = [8];
SCHOOL_CONFIG.allowMixedSwap = false;
const lesson = (period, day = "一") => ({ period, day });
assert.equal(canDirectExchange(lesson(8), lesson(3)), false, "輔導課換一般課：預設不可以");
assert.equal(canDirectExchange(lesson(3), lesson(8)), false, "一般課換輔導課：預設不可以");
assert.equal(canDirectExchange(lesson(8), lesson(8)), true, "輔導課換輔導課可以");
assert.equal(canDirectExchange(lesson(3), lesson(5)), true, "一般課互換不受影響");
assert.equal(canDirectExchange(lesson(3, "六"), lesson(3)), false, "週六課換一般課：預設不可以");
assert.equal(canDirectExchange(lesson(8, "六"), lesson(3, "六")), true, "週六課換週六課可以");
assert.equal(canDirectExchange(lesson(8), lesson(3, "六")), false, "輔導課換週六課：預設不可以（不同類）");

SCHOOL_CONFIG.allowMixedSwap = true;
assert.equal(canDirectExchange(lesson(8), lesson(3)), true, "使用者開放後可以混調");
assert.equal(canDirectExchange(lesson(3, "六"), lesson(3)), true, "開放後週六課也可以和一般課調");
SCHOOL_CONFIG.allowMixedSwap = false;
SCHOOL_CONFIG.tutoringPeriods = [];
assert.equal(canDirectExchange(lesson(8), lesson(3)), true, "沒設輔導課節次＝不區分輔導課");
Object.assign(SCHOOL_CONFIG, saved);

assert.equal(isRunningCourse("音樂", "", ""), true, "沒有班號的合班課算跑班");
assert.equal(isRunningCourse("國文", "", "401"), false, "有班號的一般課不是跑班");
console.log("tutoring swap ok");
