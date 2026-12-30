(function () {
  "use strict";

  function freezeNode(node) {
    Object.freeze(node);
    return node;
  }
  function node(type, properties) {
    const result = { type: type };
    Object.keys(properties).forEach(function (key) { result[key] = properties[key]; });
    return freezeNode(result);
  }

  const LIMITS = Object.freeze({ maxExpressionLength: 200, maxTokens: 128, maxAstDepth: 24 });

  function parseExpression(source) {
    if (typeof source !== "string" || !source.trim()) throw new Error("Enter an expression.");
    if (source.length > LIMITS.maxExpressionLength) {
      throw new Error("Expression exceeds the 200-character maximum.");
    }
    let text = source.replace(/\s+/g, "");
    let position = 0;
    let tokenCount = 0;
    let expressionDepth = 0;
    function peek() { return text[position]; }
    function countToken() {
      tokenCount++;
      if (tokenCount > LIMITS.maxTokens) throw new Error("Expression exceeds the 128-token maximum.");
    }
    function consume(value) {
      if (peek() !== value) throw new Error("Expected '" + value + "' at position " + position + ".");
      countToken();
      position++;
    }
    function parsePrimary() {
      const match = text.slice(position).match(/^(\d*\.?\d+(?:e[+-]?\d+)?|x|pi|e|[a-z]+)/i);
      if (!match) throw new Error("Unexpected symbol at position " + position + ".");
      countToken();
      position += match[0].length;
      const token = match[0].toLowerCase();
      if (/^\d/.test(token)) {
        const value = Number(token);
        if (!Number.isFinite(value)) throw new Error("Numeric literal must be finite.");
        return node("number", { value: value });
      }
      if (token === "pi") return node("number", { value: Math.PI });
      if (token === "e") return node("constant", { name: "e" });
      if (token === "x") return node("variable", { name: "x" });
      if (["sin", "cos", "tan", "sqrt", "ln", "exp", "abs"].includes(token)) {
        if (peek() !== "(") throw new Error("Function " + token + " requires parentheses.");
        consume("(");
        const argument = parseExpressionInner();
        consume(")");
        return node("call", { name: token, argument: argument });
      }
      throw new Error("Unknown symbol '" + token + "'.");
    }
    function parseExpressionInner() {
      expressionDepth++;
      if (expressionDepth > LIMITS.maxAstDepth) {
        expressionDepth--;
        throw new Error("Expression exceeds the 24-level nesting maximum.");
      }
      try {
        return parseAdditive();
      } finally {
        expressionDepth--;
      }
    }
    function parseAdditive() {
      let left = parseMultiplicative();
      while (peek() === "+" || peek() === "-") {
        countToken();
        const operator = peek(); position++;
        left = node("binary", { operator: operator, left: left, right: parseMultiplicative() });
      }
      return left;
    }
    function parseMultiplicative() {
      let left = parseUnary();
      while (peek() === "*" || peek() === "/") {
        countToken();
        const operator = peek(); position++;
        left = node("binary", { operator: operator, left: left, right: parseUnary() });
      }
      return left;
    }
    function parseUnary() {
      if (peek() === "+" || peek() === "-") {
        countToken();
        const operator = peek(); position++;
        return node("unary", { operator: operator, argument: parseUnary() });
      }
      return parsePower();
    }
    function parsePower() {
      let left = parsePrimary();
      if (peek() === "^") {
        countToken();
        position++;
        left = node("binary", { operator: "^", left: left, right: parseUnary() });
      }
      return left;
    }

    const originalPrimary = parsePrimary;
    function parsePrimaryPatched() {
      if (peek() === "(") {
        consume("(");
        const inner = parseExpressionInner();
        consume(")");
        return inner;
      }
      return originalPrimary();
    }
    parsePrimary = parsePrimaryPatched;

    const ast = parseExpressionInner();
    if (position !== text.length) throw new Error("Unexpected text at position " + position + ".");
    assertAstDepth(ast);
    return Object.freeze(ast);
  }

  function assertAstDepth(ast) {
    const stack = [[ast, 1]];
    while (stack.length) {
      const entry = stack.pop();
      const current = entry[0];
      const depth = entry[1];
      if (depth > LIMITS.maxAstDepth) throw new Error("Expression exceeds the 24-level AST depth maximum.");
      if (current.type === "binary") {
        stack.push([current.left, depth + 1], [current.right, depth + 1]);
      } else if (current.type === "unary" || current.type === "call") {
        stack.push([current.argument, depth + 1]);
      }
    }
  }

  function evaluate(ast, x, depth) {
    depth = depth || 1;
    if (depth > LIMITS.maxAstDepth) throw new Error("Evaluation exceeds the 24-level AST depth maximum.");
    function finite(value) {
      if (!Number.isFinite(value)) throw new Error("Domain error: result must be finite.");
      return value;
    }
    if (ast.type === "number") return finite(ast.value);
    if (ast.type === "constant") return finite(ast.name === "e" ? Math.E : NaN);
    if (ast.type === "variable") return finite(x);
    if (ast.type === "unary") {
      const value = evaluate(ast.argument, x, depth + 1);
      return finite(ast.operator === "-" ? -value : value);
    }
    if (ast.type === "call") {
      const value = evaluate(ast.argument, x, depth + 1);
      if (ast.name === "sqrt" && value < 0) throw new Error("Domain error: square root of a negative number.");
      if (ast.name === "ln" && value <= 0) throw new Error("Domain error: logarithm requires a positive argument.");
      if (ast.name === "tan" && Math.abs(Math.cos(value)) < 1e-12) throw new Error("Domain error: tangent is undefined here.");
      const functions = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, ln: Math.log, exp: Math.exp, abs: Math.abs };
      return finite(functions[ast.name](value));
    }
    const left = evaluate(ast.left, x, depth + 1);
    const right = evaluate(ast.right, x, depth + 1);
    if (ast.operator === "+") return finite(left + right);
    if (ast.operator === "-") return finite(left - right);
    if (ast.operator === "*") return finite(left * right);
    if (ast.operator === "/") {
      if (right === 0) throw new Error("Domain error: division by zero.");
      return finite(left / right);
    }
    if (ast.operator === "^") {
      const value = Math.pow(left, right);
      return finite(value);
    }
    throw new Error("Unknown AST operator.");
  }

  function differentiate(ast, steps, depth) {
    depth = depth || 1;
    if (depth > LIMITS.maxAstDepth) throw new Error("Differentiation exceeds the 24-level AST depth maximum.");
    if (ast.type === "number" || ast.type === "constant") {
      steps.push("The derivative of a constant is 0.");
      return node("number", { value: 0 });
    }
    if (ast.type === "variable") {
      steps.push("The derivative of x is 1.");
      return node("number", { value: 1 });
    }
    if (ast.type === "unary") {
      const derivative = differentiate(ast.argument, steps, depth + 1);
      return ast.operator === "-" ? node("unary", { operator: "-", argument: derivative }) : derivative;
    }
    if (ast.type === "binary") {
      const left = ast.left, right = ast.right;
      const dl = differentiate(left, steps, depth + 1);
      const dr = differentiate(right, steps, depth + 1);
      if (ast.operator === "+") {
        steps.push("Sum rule: (u + v)' = u' + v'.");
        return node("binary", { operator: "+", left: dl, right: dr });
      }
      if (ast.operator === "-") {
        steps.push("Difference rule: (u - v)' = u' - v'.");
        return node("binary", { operator: "-", left: dl, right: dr });
      }
      if (ast.operator === "*") {
        steps.push("Product rule: (uv)' = u'v + uv'.");
        return node("binary", { operator: "+", left: node("binary", { operator: "*", left: dl, right: right }), right: node("binary", { operator: "*", left: left, right: dr }) });
      }
      if (ast.operator === "/") {
        steps.push("Quotient rule: (u/v)' = (u'v - uv')/v².");
        const numerator = node("binary", { operator: "-", left: node("binary", { operator: "*", left: dl, right: right }), right: node("binary", { operator: "*", left: left, right: dr }) });
        return node("binary", { operator: "/", left: numerator, right: node("binary", { operator: "^", left: right, right: node("number", { value: 2 }) }) });
      }
      if (ast.operator === "^" && right.type === "number") {
        steps.push("Power rule: d/dx[u^n] = n u^(n-1) u'.");
        const power = node("binary", { operator: "^", left: left, right: node("number", { value: right.value - 1 }) });
        return node("binary", { operator: "*", left: node("number", { value: right.value }), right: node("binary", { operator: "*", left: power, right: dl }) });
      }
    }
    if (ast.type === "call") {
      const innerDerivative = differentiate(ast.argument, steps, depth + 1);
      if (ast.name === "sin") { steps.push("Chain rule: d/dx sin(u) = cos(u)u'."); return node("binary", { operator: "*", left: node("call", { name: "cos", argument: ast.argument }), right: innerDerivative }); }
      if (ast.name === "cos") { steps.push("Chain rule: d/dx cos(u) = -sin(u)u'."); return node("binary", { operator: "*", left: node("unary", { operator: "-", argument: node("call", { name: "sin", argument: ast.argument }) }), right: innerDerivative }); }
      if (ast.name === "tan") { steps.push("Chain rule: d/dx tan(u) = u'/cos²(u)."); return node("binary", { operator: "/", left: innerDerivative, right: node("binary", { operator: "^", left: node("call", { name: "cos", argument: ast.argument }), right: node("number", { value: 2 }) }) }); }
      if (ast.name === "sqrt") { steps.push("Chain rule: d/dx sqrt(u) = u'/(2sqrt(u))."); return node("binary", { operator: "/", left: innerDerivative, right: node("binary", { operator: "*", left: node("number", { value: 2 }), right: ast }) }); }
      if (ast.name === "ln") { steps.push("Chain rule: d/dx ln(u) = u'/u."); return node("binary", { operator: "/", left: innerDerivative, right: ast.argument }); }
      if (ast.name === "exp") { steps.push("Chain rule: d/dx exp(u) = exp(u)u'."); return node("binary", { operator: "*", left: ast, right: innerDerivative }); }
      if (ast.name === "abs") { steps.push("For u != 0, d/dx |u| = sign(u)u'."); return node("binary", { operator: "*", left: node("call", { name: "abs", argument: ast.argument }), right: node("number", { value: 0 }) }); }
    }
    throw new Error("This AST form cannot be differentiated.");
  }

  function format(ast) {
    if (ast.type === "number") return String(Number.isInteger(ast.value) ? ast.value : ast.value.toFixed(4));
    if (ast.type === "constant") return ast.name;
    if (ast.type === "variable") return "x";
    if (ast.type === "unary") return ast.operator + format(ast.argument);
    if (ast.type === "call") return ast.name + "(" + format(ast.argument) + ")";
    const precedence = ast.operator === "+" || ast.operator === "-" ? 1 : ast.operator === "*" || ast.operator === "/" ? 2 : 3;
    const left = ast.left.type === "binary" && (ast.left.operator === "+" || ast.left.operator === "-") && precedence > 1 ? "(" + format(ast.left) + ")" : format(ast.left);
    const right = ast.right.type === "binary" ? "(" + format(ast.right) + ")" : format(ast.right);
    return left + ast.operator + right;
  }

  function drawPlot(ast) {
    const svg = document.getElementById("function-plot");
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const ns = "http://www.w3.org/2000/svg";
    const left = 42, right = 500, top = 16, bottom = 238;
    const values = [];
    let valid = true;
    for (let i = 0; i <= 40; i++) {
      const x = -10 + i * 0.5;
      try { values.push({ x: x, y: evaluate(ast, x) }); }
      catch (error) { valid = false; }
    }
    const finite = values.filter(function (point) { return Number.isFinite(point.y); });
    let yMin = finite.length ? Math.min.apply(null, finite.map(function (point) { return point.y; })) : -10;
    let yMax = finite.length ? Math.max.apply(null, finite.map(function (point) { return point.y; })) : 10;
    if (yMin === yMax) { yMin--; yMax++; }
    const sx = function (x) { return left + (x + 10) / 20 * (right - left); };
    const yRange = yMax - yMin;
    const yScale = Math.max(Math.abs(yMin), Math.abs(yMax), 1);
    const sy = function (y) {
      const fraction = Number.isFinite(yRange)
        ? (y - yMin) / yRange
        : (y / yScale - yMin / yScale) / (yMax / yScale - yMin / yScale);
      if (!Number.isFinite(fraction)) throw new Error("Graph coordinates must be finite.");
      return bottom - Math.max(0, Math.min(1, fraction)) * (bottom - top);
    };
    function line(x1, y1, x2, y2, cls) {
      const element = document.createElementNS(ns, "line");
      element.setAttribute("x1", x1); element.setAttribute("y1", y1); element.setAttribute("x2", x2); element.setAttribute("y2", y2); element.setAttribute("class", cls);
      svg.appendChild(element);
    }
    line(left, bottom, right, bottom, "axis"); line(left, top, left, bottom, "axis");
    line(left, sy(0), right, sy(0), "grid"); line(sx(0), top, sx(0), bottom, "grid");
    const visible = finite.filter(function (point) { return point.y >= yMin && point.y <= yMax; });
    const path = document.createElementNS(ns, "polyline");
    path.setAttribute("class", "curve");
    path.setAttribute("points", visible.map(function (point) { return sx(point.x) + "," + sy(point.y); }).join(" "));
    svg.appendChild(path);
  }

  window.AlgebraTools = Object.freeze({
    LIMITS: LIMITS,
    parseExpression: parseExpression,
    evaluate: evaluate,
    differentiate: differentiate,
    format: format
  });

  function analyzeExpression() {
    try {
      const ast = parseExpression(document.getElementById("expression").value);
      const x = Number(document.getElementById("x-value").value);
      if (!Number.isFinite(x)) throw new Error("Enter a finite value for x.");
      const steps = [];
      const derivative = differentiate(ast, steps);
      assertAstDepth(derivative);
      const value = evaluate(ast, x);
      const derivativeValue = evaluate(derivative, x);
      document.getElementById("function-value").textContent = Number.isFinite(value) ? value.toFixed(6) : "undefined";
      document.getElementById("derivative-form").textContent = format(derivative);
      document.getElementById("derivative-value").textContent = Number.isFinite(derivativeValue) ? derivativeValue.toFixed(6) : "undefined";
      document.getElementById("expression-error").textContent = "";
      const stepsElement = document.getElementById("derivation-steps");
      while (stepsElement.firstChild) stepsElement.removeChild(stepsElement.firstChild);
      steps.forEach(function (step) {
        const item = document.createElement("p");
        item.textContent = step;
        stepsElement.appendChild(item);
      });
      drawPlot(ast);
      const table = document.getElementById("value-table");
      while (table.firstChild) table.removeChild(table.firstChild);
      for (let i = 0; i <= 20; i++) {
        const sample = -10 + i;
        let sampleValue;
        try { sampleValue = evaluate(ast, sample).toFixed(4); } catch (error) { sampleValue = "undefined"; }
        const row = document.createElement("tr");
        const cx = document.createElement("td"); cx.textContent = String(sample);
        const cy = document.createElement("td"); cy.textContent = sampleValue;
        row.appendChild(cx); row.appendChild(cy); table.appendChild(row);
      }
    } catch (error) {
      document.getElementById("expression-error").textContent = error.message;
    }
  }

  function solveQuadratic() {
    const a = Number(document.getElementById("a").value);
    const b = Number(document.getElementById("b").value);
    const c = Number(document.getElementById("c").value);
    if (![a, b, c].every(Number.isFinite) || a === 0) {
      document.getElementById("quad-result").textContent = "Enter finite coefficients with a != 0.";
      return;
    }
    const disc = b * b - 4 * a * c;
    if (disc < 0) document.getElementById("quad-result").textContent = "No real roots; discriminant = " + disc.toFixed(4) + ".";
    else if (disc === 0) document.getElementById("quad-result").textContent = "Double root: x = " + (-b / (2 * a)).toFixed(6) + ".";
    else document.getElementById("quad-result").textContent = "Roots: x1 = " + ((-b + Math.sqrt(disc)) / (2 * a)).toFixed(6) + ", x2 = " + ((-b - Math.sqrt(disc)) / (2 * a)).toFixed(6) + ".";
  }

  function solveLinearSystem() {
    const values = ["l-a1", "l-b1", "l-c1", "l-a2", "l-b2", "l-c2"].map(function (id) { return Number(document.getElementById(id).value); });
    if (!values.every(Number.isFinite)) { document.getElementById("linear-result").textContent = "Enter all six coefficients."; return; }
    const [a1, b1, c1, a2, b2, c2] = values;
    const det = a1 * b2 - a2 * b1;
    if (Math.abs(det) < 1e-12) { document.getElementById("linear-result").textContent = "No unique solution (determinant is zero)."; return; }
    document.getElementById("linear-result").textContent = "x = " + ((c1 * b2 - c2 * b1) / det).toFixed(6) + ", y = " + ((a1 * c2 - a2 * c1) / det).toFixed(6) + ".";
  }

  document.getElementById("derive").addEventListener("click", analyzeExpression);
  document.getElementById("solve-quadratic").addEventListener("click", solveQuadratic);
  document.getElementById("solve-linear").addEventListener("click", solveLinearSystem);
  analyzeExpression();
})();
