"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("algebra_app.js", "utf8");
const elements = new Proxy({}, { get: () => ({ addEventListener() {}, firstChild: null, removeChild() {}, appendChild() {}, value: "x^2", textContent: "" }) });
const sandbox = {
  console,
  window: { addEventListener() {} },
  document: { getElementById: (id) => elements[id] || elements._fallback, createElement() { return { setAttribute() {}, appendChild() {}, textContent: "", className: "" }; }, createElementNS() { return { setAttribute() {}, appendChild() {} }; } }
};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const tools = sandbox.window.AlgebraTools;

test("recursive parser respects precedence and parentheses", () => {
  const ast = tools.parseExpression("2+3*4");
  assert.equal(tools.evaluate(ast, 0), 14);
  assert.equal(tools.evaluate(tools.parseExpression("(2+3)*4"), 0), 20);
  assert.equal(tools.evaluate(tools.parseExpression("2^3^2"), 0), 512);
});

test("derivative is computed as an AST and evaluated", () => {
  const ast = tools.parseExpression("x^2+3*x");
  const steps = [];
  const derivative = tools.differentiate(ast, steps);
  assert.equal(tools.evaluate(derivative, 4), 11);
  assert.ok(steps.length >= 3);
  assert.equal(Object.isFrozen(derivative), true);
});

test("domain errors are reported for division, sqrt and log", () => {
  assert.throws(() => tools.evaluate(tools.parseExpression("1/0"), 0), /division by zero/);
  assert.throws(() => tools.evaluate(tools.parseExpression("sqrt(-1)"), 0), /negative/);
  assert.throws(() => tools.evaluate(tools.parseExpression("ln(0)"), 0), /positive/);
});

test("parser enforces character, token and nesting limits without runaway recursion", () => {
  assert.deepEqual(
    { length: tools.LIMITS.maxExpressionLength, tokens: tools.LIMITS.maxTokens, depth: tools.LIMITS.maxAstDepth },
    { length: 200, tokens: 128, depth: 24 }
  );
  assert.throws(() => tools.parseExpression("x".repeat(201)), /200-character/);
  assert.throws(() => tools.parseExpression("x+".repeat(64) + "x"), /128-token/);
  const nested = "(".repeat(25) + "x" + ")".repeat(25);
  assert.throws(() => tools.parseExpression(nested), /24-level/);
  assert.throws(() => tools.parseExpression(new Array(26).fill("x").join("+")), /24-level AST depth/);
});

test("hostile and invalid JavaScript-like syntax is rejected as controlled errors", () => {
  for (const input of ["x;alert(1)", "x`", "$x", "constructor", "__proto__"]) {
    assert.throws(() => tools.parseExpression(input), error => {
      assert.equal(error instanceof RangeError, false);
      assert.match(error.message, /Unexpected|Unknown symbol/);
      return true;
    });
  }
});

test("non-finite inputs, literals and calculation results fail before graphing", () => {
  assert.throws(() => tools.evaluate(tools.parseExpression("x"), Infinity), /finite/);
  assert.throws(() => tools.parseExpression("1e999"), /finite/);
  assert.throws(() => tools.evaluate(tools.parseExpression("1e308^2"), 0), /finite/);
});

test("two polynomial derivatives match central finite differences at multiple points", () => {
  const cases = [
    { expression: "x^2+3*x", points: [-3, 0, 2] },
    { expression: "x^3-2*x^2+x", points: [-1, 2, 4] }
  ];
  for (const item of cases) {
    const ast = tools.parseExpression(item.expression);
    const derivative = tools.differentiate(ast, []);
    item.points.forEach(x => {
      const h = 1e-5;
      const numerical = (tools.evaluate(ast, x + h) - tools.evaluate(ast, x - h)) / (2 * h);
      assert.ok(Math.abs(tools.evaluate(derivative, x) - numerical) < 1e-6, `${item.expression} at x=${x}`);
    });
  }
});
