const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(require('node:path').join(__dirname, '../drive/index.html'), 'utf8');
const pending = new Map(), events = {}, problem = {hidden: true};
let serial = 0, rebuilds = 0, fail = false;
const context = vm.createContext({
  document: {hidden: false, querySelector: () => problem, addEventListener: (name, fn) => events[name] = fn},
  window: {addEventListener() {}},
  canvas3: {dataset: {}, getContext: () => ({}), addEventListener: (name, fn) => events[name] = fn},
  staticModel: {}, lastTick: 900, clearKeys() {}, frame() {},
  createPainter: () => ({kind: 'WebGL'}),
  lakePainter: () => {rebuilds++; if (fail) throw Error('GPU unavailable'); return {kind: 'WebGL'};},
  requestAnimationFrame: fn => {pending.set(++serial, fn); return serial;},
  cancelAnimationFrame: id => pending.delete(id)
});
vm.runInContext(source.slice(source.indexOf('let renderer,rafId='), source.indexOf('function frame(ts)')), context);
vm.runInContext(source.match(/window\.addEventListener\("blur",clearKeys\);document\.addEventListener\("visibilitychange"[^\n]+/)[0], context);
vm.runInContext(source.slice(source.indexOf('canvas3.addEventListener("webglcontextlost"'), source.lastIndexOf('</script>')), context);
assert.equal(pending.size, 1);
vm.runInContext('startLoop();startLoop();', context);
assert.equal(pending.size, 1);
context.document.hidden = true; events.visibilitychange();
assert.equal(pending.size, 0);
context.document.hidden = false; events.visibilitychange();
assert.equal(pending.size, 1); assert.equal(context.lastTick, 0);
let prevented = false;
events.webglcontextlost({preventDefault() {prevented = true;}});
assert.ok(prevented); assert.equal(pending.size, 0); assert.equal(problem.hidden, false);
context.document.hidden = true; events.webglcontextrestored();
assert.equal(rebuilds, 1); assert.equal(pending.size, 0); assert.equal(problem.hidden, true);
context.document.hidden = false; events.visibilitychange();
assert.equal(pending.size, 1);
events.webglcontextlost({preventDefault() {}}); fail = true; events.webglcontextrestored();
assert.equal(pending.size, 0); assert.equal(problem.hidden, false); assert.ok(problem.innerHTML.includes('href="./"'));
events.visibilitychange(); assert.equal(pending.size, 0);
console.log('PASS: unique RAF, hidden cancellation, visible resume, loss prevention, hidden restore, rebuild failure/reload link.');
