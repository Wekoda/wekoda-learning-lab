import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Equation } from "../src/content/schemas";
import { checkEquation } from "../src/content/dimensions";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/example-lesson.json", import.meta.url), "utf8"));
const mruv = Equation.parse(fixture.equations[0]);

describe("checkEquation", () => {
  it("MRUV passa na verificação dimensional e numérica", () => {
    expect(checkEquation(mruv)).toEqual({ ok: true, errors: [] });
  });

  it("detecta erro dimensional (s = v0 + a t^2)", () => {
    const bad = { ...mruv, rhs: "v0 + a*t^2" };
    const r = checkEquation(bad);
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toMatch(/dimens/);
  });

  it("detecta lados com dimensões diferentes (s = v0*t^2)", () => {
    const r = checkEquation({ ...mruv, rhs: "v0*t^2", testCases: [{ inputs: { v0: 1, t: 1 }, expected: 1, tolerance: 1e-9 }] });
    expect(r.ok).toBe(false);
  });

  it("detecta resultado numérico errado", () => {
    const r = checkEquation({ ...mruv, testCases: [{ inputs: { s0: 0, v0: 2, a: 1, t: 3 }, expected: 9, tolerance: 1e-9 }] });
    expect(r.ok).toBe(false);
  });

  it("aceita sqrt e funções trigonométricas com argumento adimensional", () => {
    const eq = Equation.parse({
      id: "eq-alcance",
      latex: "R = \\frac{v_0^2 \\sin(2\\theta)}{g}",
      lhs: "R",
      rhs: "v0^2*sin(2*theta)/g",
      variables: [
        { symbol: "R", name: "alcance", unit: "m", dimension: { L: 1 } },
        { symbol: "v0", name: "velocidade inicial", unit: "m/s", dimension: { L: 1, T: -1 } },
        { symbol: "theta", name: "ângulo", unit: "rad", dimension: {} },
        { symbol: "g", name: "gravidade", unit: "m/s²", dimension: { L: 1, T: -2 } },
      ],
      assumptions: ["sem resistência do ar", "solo plano"],
      testCases: [{ inputs: { v0: 10, theta: Math.PI / 4, g: 9.81 }, expected: 100 / 9.81, tolerance: 1e-9 }],
    });
    expect(checkEquation(eq)).toEqual({ ok: true, errors: [] });
  });

  it("rejeita seno de grandeza com dimensão", () => {
    const r = checkEquation({ ...mruv, rhs: "s0*sin(t)" });
    expect(r.ok).toBe(false);
  });
});
