const fs = require("fs");
const INV = {0x80:0x20AC,0x82:0x201A,0x83:0x0192,0x84:0x201E,0x85:0x2026,0x86:0x2020,0x87:0x2021,0x88:0x02C6,0x89:0x2030,0x8A:0x160,0x8B:0x2039,0x8C:0x152,0x8E:0x17D,0x91:0x2018,0x92:0x2019,0x93:0x201C,0x94:0x201D,0x95:0x2022,0x96:0x2013,0x97:0x2014,0x98:0x2DC,0x99:0x2122,0x9A:0x161,0x9B:0x203A,0x9C:0x153,0x9E:0x17E,0x9F:0x178};
const REV = {}; for (const [b, ch] of Object.entries(INV)) REV[ch] = Number(b);
function fixMatch(m) {
  const bytes = Uint8Array.from([...m].map(c => { const cp = c.codePointAt(0); return (cp in REV) ? REV[cp] : (cp <= 0xFF ? cp : 0xFF); }
const HIGH = "\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2026\u2030\u2039\u203A\u20AC";
const suspicious = new RegExp("[\\u00C2-\\u00C3\\u00E2][" + HIGH + "]+", "g");
const s = fs.readFileSync("index.html", "utf8");
const hits = s.match(suspicious);
console.log("hits:", hits && hits.length);
const fixed = s.replace(suspicious, fixMatch);
));
  const decoded = Buffer.from(bytes).toString("utf8");
  const valid = !decoded.includes("\uFFFD");
  console.log(JSON.stringify(m), "->", JSON.stringify(decoded), "valid:", valid);
  return valid ? decoded : m;
}
