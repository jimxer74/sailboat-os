import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { waveColour } from "../src/ramp.js";
import { waveChevrons, waveTrain } from "../src/wave-mark.js";

const { document } = parseHTML("<html></html>");

test("higher waves have larger chevrons, and a longer period puts fewer of them further apart", () => {
  const low = waveTrain(0.3, 3), high = waveTrain(2.5, 3), long = waveTrain(0.3, 7);
  assert.ok(high.half > low.half && high.thick > low.thick);
  assert.deepEqual([high.gap, high.count], [low.gap, low.count], "the height does not change the distance");
  assert.ok(long.gap > low.gap && long.count < low.count);
  assert.equal(long.half, low.half, "the period does not change the size");
});

test("every row fits in its drawing whichever way it is turned, with a gap between its lines", () => {
  for (const height of [0, 0.1, 1, 3, 12]) for (const period of [0.5, 2.4, 4, 5, 7, 10, 10.1, 20]) {
    const { half, thick, gap, count } = waveTrain(height, period);
    assert.ok(Math.hypot(half, ((count - 1) * gap + half / 2) / 2) + (thick + 1.3) / 2 <= 20, `${height} m ${period} s fits`);
    assert.ok(count >= 2);
    // Across the line, two of them are nearer than along the row.
    if (height <= 1 || period >= 4) assert.ok((gap * 2) / Math.sqrt(5) > thick + 1.3, `${height} m ${period} s apart`);
  }
});

test("it points the way the waves go, and what is missing is not drawn as a value", () => {
  const paths = (...of: [number | null, number | null, number]) => [...waveChevrons(document as never, ...of).querySelectorAll("path")];
  const [edge, crest] = paths(1, 5, 270);
  assert.equal(crest!.getAttribute("transform"), "rotate(270)");
  assert.equal(crest!.getAttribute("stroke"), waveColour(1));
  assert.equal(edge!.getAttribute("d"), crest!.getAttribute("d"));
  assert.match(paths(1, null, 0)[1]!.getAttribute("d")!, /^M[^M]*$/, "one chevron without a period");
  assert.equal(paths(null, 5, 0)[1]!.getAttribute("stroke"), null, "no colour without a height");
});
