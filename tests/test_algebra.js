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
