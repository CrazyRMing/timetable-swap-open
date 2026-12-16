import assert from "node:assert/strict";
import { createZip } from "../public/model.js";

const blob = createZip([
  { name: "教師A_115-08-31_週課表.png", bytes: new Uint8Array([137, 80, 78, 71]) },
  { name: "教師A_115-09-07_週課表.png", bytes: new Uint8Array([1, 2, 3]) },
]);
const bytes = new Uint8Array(await blob.arrayBuffer());
const read16 = (offset) => bytes[offset] | (bytes[offset + 1] << 8);
const read32 = (offset) => (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
const eocd = bytes.length - 22;
assert.equal(String.fromCharCode(...bytes.slice(eocd, eocd + 4)), "PK\x05\x06");
const count = read16(eocd + 10);
const centralSize = read32(eocd + 12);
const centralStart = read32(eocd + 16);
assert.equal(count, 2);
assert.equal(centralStart + centralSize, eocd);
assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "PK\x03\x04");
let cursor = centralStart;
const names = [];
for (let index = 0; index < count; index += 1) {
  assert.equal(String.fromCharCode(...bytes.slice(cursor, cursor + 4)), "PK\x01\x02");
  const nameLength = read16(cursor + 28);
  const extraLength = read16(cursor + 30);
  const commentLength = read16(cursor + 32);
  names.push(new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + nameLength)));
  cursor += 46 + nameLength + extraLength + commentLength;
}
assert.deepEqual(names, ["教師A_115-08-31_週課表.png", "教師A_115-09-07_週課表.png"]);
assert.equal(cursor, eocd);
console.log("ZIP_EXPORT_OK");
