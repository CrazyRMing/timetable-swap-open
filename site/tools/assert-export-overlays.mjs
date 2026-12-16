import { sortDatedOverlays } from "../public/model.js";

const lesson = { id: "lesson-1", classCode: "403", course: "化學", teacherCode: "259" };
const overlays = sortDatedOverlays([
  { date: "2026-10-08", label: "調課：乙老師", lesson },
  { date: "2026-10-01", label: "調課：乙老師", lesson },
  { date: "2026-10-01", label: "調課：乙老師", lesson },
]);

if (overlays.length !== 2) throw new Error(`expected duplicate removal, got ${overlays.length}`);
if (overlays[0].date !== "2026-10-01" || overlays[1].date !== "2026-10-08") {
  throw new Error(`expected ascending dates, got ${overlays.map((item) => item.date).join(",")}`);
}

console.log("EXPORT_OVERLAYS_OK");
