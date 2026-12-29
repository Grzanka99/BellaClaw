import { describe, expect, test } from "bun:test";
import { CloudCamera, CloudProjection, dotScale, hitTest, project } from "./CloudProjection";

const WIDTH = 412;
const HEIGHT = 500;

function projected(points: number[], essential: boolean[], camera = new CloudCamera()) {
  const projection = new CloudProjection(essential.length);
  project(
    Float64Array.from(points),
    Uint8Array.from(essential.map(Number)),
    camera,
    WIDTH,
    HEIGHT,
    projection,
  );

  return projection;
}

describe("CloudProjectionTest", () => {
  test("a fact at the origin lands in the middle, lifted a little", () => {
    const projection = projected([0, 0, 0], [false]);

    expect(projection.x[0]).toBeCloseTo(206, 3);
    expect(projection.y[0]).toBeCloseTo(238, 3);
    expect(projection.depth[0]).toBeCloseTo(0.52, 3);
  });

  test("turning a quarter brings a fact from the right to the front, larger", () => {
    const camera = new CloudCamera();
    const before = projected([1, 0, 0], [false], camera);
    expect(before.x[0] ?? 0).toBeGreaterThan(206);
    // a drag of a quarter turn's width: 0.009 radians per px
    camera.drag(-Math.PI / 2 / 0.009, 0, 0);

    const after = projected([1, 0, 0], [false], camera);

    expect(after.x[0]).toBeCloseTo(206, 2);
    expect(after.depth[0]).toBeCloseTo(0.98, 3);
    expect(after.radius[0] ?? 0).toBeGreaterThan(before.radius[0] ?? 0);
  });

  test("an essential dot is larger than a plain one at the same depth", () => {
    const projection = projected([0, 0, 0, 0, 0, 0], [false, true]);

    expect(projection.radius[0]).toBeCloseTo(5.6, 3);
    expect(projection.radius[1]).toBeCloseTo(5.6 * 1.27, 3);
  });

  test("dots shrink above sixty facts, down to half size", () => {
    expect(dotScale(1)).toBe(1);
    expect(dotScale(60)).toBe(1);
    expect(dotScale(120)).toBeCloseTo(Math.SQRT1_2, 3);
    expect(dotScale(240)).toBeCloseTo(0.5, 3);
    expect(dotScale(1000)).toBe(0.5);
  });

  test("the drawing order runs from the farthest to the nearest", () => {
    const projection = projected([0, 0, 0.8, 0, 0, -0.8, 0, 0, 0], [false, false, false]);

    expect([...projection.order]).toEqual([1, 2, 0]);
  });

  test("a tap picks the nearest dot within reach and nothing far away", () => {
    const projection = projected([-0.5, 0, 0, 0.5, 0, 0], [false, false]);
    const [x0 = 0, x1 = 0] = projection.x;
    const [y0 = 0, y1 = 0] = projection.y;

    expect(hitTest(projection, x0 + 10, y0 - 10)).toBe(0);
    expect(hitTest(projection, x1, y1 + 18)).toBe(1);
    expect(hitTest(projection, x1, y1 + 30)).toBe(-1);
  });

  test("of two dots on one spot a tap picks the front one", () => {
    const projection = projected([0, 0, -0.5, 0, 0, 0.5], [false, false]);
    projection.x.fill(100);
    projection.y.fill(100);

    expect(hitTest(projection, 100, 100)).toBe(1);
  });
});
