import test from "node:test";
import assert from "node:assert/strict";
import { ATLAS_G } from "../geo/atlas-data.js";
import { seams } from "../src/atlas-seams.js";

test("маски стыков касаются нескольких существующих полигонов суши", () => {
  const count = ATLAS_G.n.W.length + ATLAS_G.n.R.length;
  assert.ok(seams.length > 0);
  for (const row of seams) {
    const split = row.indexOf(-1);
    const ids = row.slice(0,split);
    assert.ok(split >= 2 && new Set(ids).size === split);
    assert.ok(ids.every(id => Number.isInteger(id) && id >= 0 && id < count));
  }
});

test("маски замыкают только малые просветы, с единым направлением обхода", () => {
  for (const row of seams) {
    const points = row.slice(row.indexOf(-1)+1);
    assert.ok(points.length >= 6 && points.length % 2 === 0);
    let twiceArea = 0;
    for (let i=0, j=points.length-2; i<points.length; j=i,i+=2) {
      assert.ok(Math.abs(points[i]) <= 180e5 && Math.abs(points[i+1]) <= 90e5);
      twiceArea += points[j]*points[i+1]-points[i]*points[j+1];
    }
    assert.ok(twiceArea < 0 && -twiceArea <= 2.01e8);
  }
});
