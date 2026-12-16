import assert from "node:assert/strict";
import { dateRange } from "../public/model.js";

const dates = dateRange("2026-08-31", "2027-01-16");
assert.equal(dates.length, 139, "整學期日期不應被 62 天上限截斷");
assert.equal(dates.at(0), "2026-08-31");
assert.equal(dates.at(-1), "2027-01-16");
assert.equal(dateRange("2026-08-31", "2028-01-16").length, 400, "仍保留防止異常超長範圍的上限");
console.log("TERM_DATE_RANGE_OK");
