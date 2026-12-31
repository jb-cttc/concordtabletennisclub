// The desk's question window (Ask.html): each way of answering gives the answer the caller acts on, and no page asks with
// the browser's own popup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(path.join(__dirname, 'Ask.html'), 'utf8');
const open = native => {
  const { window } = new JSDOM('<!doctype html><body><button id="before">Before</button>' + source + '</body>', {
    runScripts: 'dangerously',
    beforeParse(w) {
      w.confirm = text => { w.asked = text; return w.reply; };
      if (!native) return;
      // jsdom has the dialog element but not its window: what the check needs of it.
      w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
      w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
    }
  });
  return window;
};

async function check() {
  const window = open(true);
  const $ = selector => window.document.querySelector(selector);
  const question = { title: 'Publish <b>now</b>?', lines: ['One.', '', 'Two.'], ok: 'Publish now' };
  const answered = async (extra, act) => {
    const answer = window.cttcAsk(Object.assign({}, question, extra));
    assert.equal($('.ask').open, true);
    act();
    const value = await answer;
    assert.equal($('.ask').open, false, 'the window closes with the answer');
    return value;
  };
  assert.equal(await answered({}, () => {
    assert.equal($('.ask h2').textContent, 'Publish <b>now</b>?', 'words are shown as they are, never as HTML');
    assert.deepEqual([...window.document.querySelectorAll('.ask p')].map(p => p.textContent), ['One.', 'Two.']);
    assert.equal($('.ask-ok').textContent, 'Publish now', 'the button says what it does');
    assert.equal($('.ask-other').hidden, true);
    assert.equal(window.document.activeElement, $('.ask-ok'));
    $('.ask-ok').click();
  }), true);
  assert.equal(await answered({}, () => $('.ask-cancel').click()), false);
  assert.equal(await answered({}, () => $('.ask').close()), false, 'Escape');
  assert.equal(await answered({}, () => $('.ask').click()), false, 'a click outside');
  assert.equal(await answered({}, () => window.cttcAsk.close()), false, 'withdrawn by the page');
  assert.equal(await answered({ other: 'Print without saving' }, () => $('.ask-other').click()), 'other');
  assert.equal(await answered({ danger: true }, () => {
    assert.equal(window.document.activeElement, $('.ask-cancel'), 'Enter does not remove anything by accident');
    assert.equal($('.ask').classList.contains('ask-danger'), true);
    $('.ask-ok').click();
  }), true);
  assert.equal(await answered({}, () => {
    assert.equal($('.ask').classList.contains('ask-danger'), false, 'the next question starts plain');
    $('.ask p').click();
    assert.equal($('.ask').open, true, 'a click on the words answers nothing');
    $('.ask-ok').click();
  }), true);
  const first = window.cttcAsk(question);
  assert.equal(await window.cttcAsk({ title: 'Another?', ok: 'Yes' }), false, 'one question at a time');
  assert.equal($('.ask h2').textContent, question.title);
  $('.ask-ok').click();
  assert.equal(await first, true);

  // A browser without the dialog window still asks, with its own popup.
  const old = open(false);
  old.reply = true;
  assert.equal(await old.cttcAsk(question), true);
  assert.equal(old.asked, 'Publish <b>now</b>?\n\nOne.\n\nTwo.');
  old.reply = false;
  assert.equal(await old.cttcAsk(question), false);

  fs.readdirSync(__dirname).filter(name => name.endsWith('.html') && name !== 'Ask.html').forEach(name => {
    const code = fs.readFileSync(path.join(__dirname, name), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /(^|[^\w.'-])(window\.)?(confirm|alert|prompt)\(/m, name + ' asks with cttcAsk (Ask.html), not the browser\'s popup');
  });
  console.log('Question window checks passed');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
