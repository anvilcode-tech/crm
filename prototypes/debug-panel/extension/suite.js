/**
 * The in-page test runner of the debug panel (the "Tests" tab). Runs tests as plain JavaScript inside the page:
 * no browser automation, no server. It shows a cursor, the path, the click ripple and the typed text on the page while
 * a test runs, and reports to the panel over the same postMessage channel as agent.js.
 *
 * Loaded like agent.js: by the extension (content script, world "MAIN") or, in dev, by a script tag
 * (the ui-suite Vite plugin adds it, followed by the test files of the prototype). Tests: ../tests.md
 *
 *   suite.config({ file: 'login', reset: async () => { ... } })        // reset: clean state before each test (the page reloads after it)
 *   suite.test('a wrong password', { start: '/app/login' }, async (t) => {
 *     await t.fill('testid=login-email', 'a@example.com')
 *     await t.click('role=button[name="Sign in"]')
 *     await t.expect('role=alert').toHaveText('Wrong email or password.')
 *   })
 *   suite.test('survives a reload', [phase1, phase2])                  // JS dies on reload: a reload is a phase boundary
 *
 * Panel -> page: { source: "__lab_panel__", cmd: "suite.run" | "suite.stop" | "suite.fx" | "suite.state" }
 * Page -> panel: { source: "__lab_agent__", type: "suite", kind: "state" | "event", ... }
 */
(() => {
  if (window.suite) return;

  // ---------- storage keys and small helpers shared by the engine, the overlay and the messages
  const LOG_KEY = 'lab.suite.log';
  const FX_KEY = 'lab.suite.fx';
  const CURSOR_KEY = 'lab.suite.cursor';
  const html = document.documentElement;
  const store = {
    get: k => {
      try {
        return sessionStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        sessionStorage.setItem(k, v);
      } catch {}
    },
  };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  let fxHost = null;
  const makeHost = () => {
    const host = document.createElement('div');
    // z-index on the HOST (a fixed element is its own stacking context, so a z-index inside its shadow root only counts inside it), and in the
    // top layer (a popover): above every z-index of the page, and above a native <dialog> modal that was opened before
    host.style.cssText = 'position:fixed;top:0;left:0;right:auto;bottom:auto;width:0;height:0;margin:0;padding:0;border:0;background:none;overflow:visible;z-index:2147483647;';
    host.setAttribute('data-suite-ui', ''); // the engine looks through it when it checks what is under a click
    if ('showPopover' in host) host.popover = 'manual';
    html.append(host);
    fxHost = host;
    return host.attachShadow({ mode: 'closed' }); // closed: invisible to page CSS and to test selectors
  };
  // showing a popover again moves it to the end of the top layer: above a dialog that opened after it
  const raiseFx = () => {
    if (!fxHost || !('showPopover' in fxHost)) return;
    try {
      if (fxHost.matches(':popover-open')) fxHost.hidePopover();
      fxHost.showPopover();
    } catch {}
  };
  let fxEnabled = store.get(FX_KEY) !== '0';


  const KEY = 'lab.suite.run';
  const tests = [];
  const config = { reset: null, timeout: 2500, file: 'in-browser', soft: false, home: '/', seed: '', seeds: null };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // After an action the page gets a moment to react (a few animation frames, at most 120 ms) before the next one: two clicks in the same
  // millisecond would otherwise both read the state from before the first one (a person, or a real browser driver, is never that fast).
  const settle = () =>
    new Promise(resolve => {
      let frames = 0;
      const cap = setTimeout(resolve, 120);
      const tick = () => (++frames >= 3 ? (clearTimeout(cap), resolve()) : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
  const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const load = () => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  };
  const save = p => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(p));
    } catch {}
  };
  const clear = () => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {}
  };

  class Aborted extends Error {} // the run was stopped; unwind silently
  let prog = null; // progress of the current run (persisted so it survives page reloads)
  const alive = () => Boolean(prog) && load()?.runId === prog.runId;
  const ensureAlive = () => {
    if (!alive()) throw new Aborted();
  };

  // ---------- finding elements
  const ROLES = {
    button: e => e.matches('button,input[type=button],input[type=submit],[role=button]'),
    checkbox: e => e.matches('input[type=checkbox],[role=checkbox]'),
    textbox: e => e.matches('textarea,input:not([type]),input[type=text],input[type=search],input[type=email],input[type=password],[role=textbox]'),
    link: e => e.matches('a[href],[role=link]'),
    heading: e => e.matches('h1,h2,h3,h4,h5,h6,[role=heading]'),
    listitem: e => e.matches('li,[role=listitem]'),
    region: e => e.matches('[role=region],section[aria-label],section[aria-labelledby]'),
    status: e => e.matches('[role=status],output'),
    combobox: e => e.matches('select,[role=combobox]'),
    radio: e => e.matches('input[type=radio],[role=radio]'),
    tab: e => e.matches('[role=tab]'),
    switch: e => e.matches('[role=switch]'),
    dialog: e => e.matches('dialog,[role=dialog]'),
    alert: e => e.matches('[role=alert]'),
  };
  const labelOf = e => {
    const aria = e.getAttribute('aria-label');
    if (aria) return aria;
    const by = e.getAttribute('aria-labelledby');
    if (by) return norm(by.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '));
    const lab = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || (e.tagName !== 'LABEL' && e.closest('label'));
    return lab ? norm(lab.textContent) : '';
  };
  const nameOf = e =>
    labelOf(e) || (e.matches('input[type=button],input[type=submit]') ? e.value : '') || norm(e.textContent) || e.getAttribute('placeholder') || '';

  // one selector part, searched inside `root`
  function findIn(sel, root) {
    const m = /^(text|placeholder|label|role|testid)=([\s\S]*)$/.exec(sel);
    if (!m) return [...root.querySelectorAll(sel)];
    const [, kind, val] = m;
    const els = [...root.querySelectorAll(root === document ? 'body *' : '*')];
    if (kind === 'placeholder') return els.filter(e => e.getAttribute('placeholder') === val);
    if (kind === 'testid') return els.filter(e => e.getAttribute('data-testid') === val);
    if (kind === 'label') return els.filter(e => (e.matches('input,select,textarea,button') || e.hasAttribute('aria-label')) && labelOf(e) === val);
    const asRegex = v => { const m = /^\/(.*)\/([a-z]*)$/s.exec(v); return m ? new RegExp(m[1], m[2]) : null; }; // "/Add a? goal/i"
    if (kind === 'text') {
      const re = asRegex(val);
      const hits = els.filter(e => (re ? re.test(norm(e.textContent)) : norm(e.textContent) === val));
      return hits.filter(e => !hits.some(o => o !== e && e.contains(o))); // innermost match only
    }
    const rm = /^(\w+)(?:\[name=(?:"([^"]*)"|'([^']*)'|(\/.*\/[a-z]*))\])?$/s.exec(val);
    if (!rm || !ROLES[rm[1]]) throw new Error(`Unsupported selector: ${sel}`);
    const name = rm[2] ?? rm[3];
    const nameRe = rm[4] ? asRegex(rm[4]) : null;
    return els.filter(e => ROLES[rm[1]](e) && (nameRe ? nameRe.test(nameOf(e)) : name === undefined || nameOf(e) === name));
  }

  // `a >> b >> c` narrows step by step: b is searched inside every match of a, and so on. Two filters can stand between the steps:
  // `has-text=Alpha` keeps the matches that contain that text, `nth=1` keeps one of them (0 is the first, -1 the last).
  function all(sel) {
    if (!sel.includes(' >> ')) return findIn(sel, document);
    let current = [document];
    for (const raw of sel.split(' >> ')) {
      const part = raw.trim();
      let m;
      if ((m = /^has-text=([\s\S]*)$/.exec(part))) {
        const re = /^\/(.*)\/([a-z]*)$/s.exec(m[1]); // "has-text=/^Battery$/i" is a regular expression
        const rx = re && new RegExp(re[1], re[2]);
        current = current.filter(e => e !== document && (rx ? rx.test(norm(e.textContent)) : norm(e.textContent).includes(norm(m[1]))));
      }
      else if ((m = /^nth=(-?\d+)$/.exec(part))) {
        const e = current.at(Number(m[1]));
        current = e ? [e] : [];
      } else {
        const next = [];
        for (const root of current) for (const e of findIn(part, root)) if (!next.includes(e)) next.push(e);
        current = next;
      }
    }
    return current.filter(e => e !== document);
  }

  // the element under a point, not counting the UI of the runner itself (the cursor layer, the launcher button): it must never be what blocks a click
  const topAt = (x, y) => document.elementsFromPoint(x, y).find(e => !e.hasAttribute('data-suite-ui')) ?? null;
  const isVisible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';

  async function poll(check, timeout = config.timeout) {
    const end = Date.now() + timeout;
    for (;;) {
      ensureAlive();
      const r = check();
      if (r.ok) return r.value;
      if (Date.now() > end) throw new Error(r.msg);
      await sleep(40);
    }
  }
  const waitForEl = (sel, { visible = false, enabled = false } = {}) =>
    poll(() => {
      const e = all(sel)[0];
      if (!e) return { ok: false, msg: `No element matches ${sel}` };
      if (visible && !isVisible(e)) return { ok: false, msg: `${sel} is not visible` };
      if (enabled && e.disabled) return { ok: false, msg: `${sel} is disabled` };
      return { ok: true, value: e };
    });

  // ---------- files for upload()
  const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const toFile = spec => {
    if (spec instanceof File) return spec;
    const { name, type = 'application/octet-stream', text, base64, size = 16 } = spec;
    const bytes = base64 !== undefined ? Uint8Array.from(atob(base64), c => c.charCodeAt(0)) : text !== undefined ? new TextEncoder().encode(text) : new Uint8Array(size);
    return new File([bytes], name, { type });
  };

  // ---------- acting on elements (synthetic events; the panel's overlay reacts to them)
  const POINTER_OF = { mousedown: 'pointerdown', mouseup: 'pointerup', mousemove: 'pointermove', mouseover: 'pointerover' };
  const mouse = (el, type, x, y, buttons) => {
    const pressed = buttons ?? (type === 'mousedown' ? 1 : 0);
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: pressed };
    // like a real mouse: the pointer event first, then the mouse event
    if (POINTER_OF[type] && typeof PointerEvent === 'function') el.dispatchEvent(new PointerEvent(POINTER_OF[type], { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    return el.dispatchEvent(new MouseEvent(type, init));
  };
  const setValue = (el, v) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); // works with React-style controlled inputs
  };
  const fireInput = (el, data) => el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data, inputType: 'insertText' }));

  function makeCtx(testId) {
    const slowMo = prog.slowMo;
    const glide = slowMo ? 380 : 0; // let the cursor visibly travel before the click lands

    async function step(title, detail, fn, category = 'action', pace = true) {
      ensureAlive();
      if (pace && slowMo) await sleep(slowMo);
      ensureAlive();
      const sid = ++prog.sid;
      save(prog);
      const t0 = Date.now();
      emit({ type: 'stepBegin', id: testId, sid, title, detail, category });
      try {
        const r = await fn();
        if (pace) await settle(); // actions only: an expectation just reads
        ensureAlive();
        emit({ type: 'stepEnd', sid, ok: true, duration: Date.now() - t0 });
        return r;
      } catch (e) {
        if (!(e instanceof Aborted)) emit({ type: 'stepEnd', sid, ok: false, duration: Date.now() - t0 });
        throw e;
      }
    }

    // `at` is where in the element: [fx, fy] as fractions of its size (default the middle), or { x, y } in pixels from its top left corner
    async function moveTo(el, block = 'center', at = [0.5, 0.5]) {
      el.scrollIntoView({ block, inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const x = Array.isArray(at) ? r.left + r.width * at[0] : r.left + at.x;
      const y = Array.isArray(at) ? r.top + r.height * at[1] : r.top + at.y;
      mouse(el, 'mousemove', x, y);
      if (glide) await sleep(glide);
      ensureAlive();
      return [x, y];
    }
    // Like a real click: if the target is under something (a menu that is closing, a chip that is being removed) or still off-screen,
    // wait for it to become reachable until the timeout, then fail with what was in the way.
    async function clickEl(el, sel, at) {
      const end = Date.now() + config.timeout;
      const ALIGN = ['center', 'start', 'end', 'nearest']; // a fixed element can cover the target in one scroll position and not in another
      for (let attempt = 0; ; attempt++) {
        ensureAlive();
        const [x, y] = await moveTo(el, ALIGN[attempt % ALIGN.length], at);
        const top = topAt(x, y);
        const reachable = top && (top === el || el.contains(top) || top.contains(el));
        if (reachable) {
          // the events go to what is under the pointer (a child of the element, say its title or an icon) and bubble up, like a real click: the handler of the
          // app may sit on that child, not on the element that was found
          const target = el.contains(top) ? (top instanceof HTMLElement ? top : top.closest?.('button,a,[role=button],[tabindex]') ?? el) : el; // an svg icon has no click()
          el.focus?.({ preventScroll: true });
          mouse(target, 'mousedown', x, y);
          mouse(target, 'mouseup', x, y);
          target.click();
          return;
        }
        if (Date.now() > end)
          throw new Error(top ? `Click on ${sel} blocked: <${top.tagName.toLowerCase()}> is in the way` : `${sel}: click point (${Math.round(x)}, ${Math.round(y)}) is outside the viewport`);
        await sleep(100);
      }
    }

    // ---- expectations: expect(sel).toHaveText(...) retries until true or the timeout; expect(sel).not.toHaveText(...) waits for the opposite
    const show = v => (v instanceof RegExp ? String(v) : JSON.stringify(v));
    const same = (got, exp) => (exp instanceof RegExp ? exp.test(got) : got === norm(exp));
    const contains = (got, exp) => (exp instanceof RegExp ? exp.test(got) : got.includes(norm(exp)));
    const matcher = (name, sel, detail, check, inv) =>
      step(`Expect "${inv ? 'not.' : ''}${name}"`, `${sel}${detail ? ' ' + detail : ''}`, () =>
        poll(() => {
          const r = check();
          return inv ? { ok: !r.ok, msg: `${sel}: expected the opposite of ${name}${detail ? ' ' + detail : ''}` } : r;
        }), 'expect', false);
    const first = sel => all(sel)[0];
    const texts = (sel, name, exp, cmp, inv) =>
      matcher(name, sel, `= ${show(exp)}`, () => {
        if (Array.isArray(exp)) {
          const got = all(sel).map(e => norm(e.textContent));
          return { ok: got.length === exp.length && exp.every((x, i) => cmp(got[i], x)), msg: `${sel}: expected texts ${show(exp)}, received ${JSON.stringify(got)}` };
        }
        const e = first(sel);
        if (!e) return { ok: false, msg: `No element matches ${sel}` };
        const got = norm(e.textContent);
        return { ok: cmp(got, exp), msg: `${sel}: expected ${name === 'toHaveText' ? '' : 'to contain '}${show(exp)}, received ${JSON.stringify(got)}` };
      }, inv);
    const makeExpect = (sel, inv) => ({
      get not() {
        return makeExpect(sel, !inv);
      },
      toBeVisible: () => matcher('toBeVisible', sel, '', () => { const e = first(sel); return { ok: !!e && isVisible(e), msg: e ? `${sel} is not visible` : `No element matches ${sel}` }; }, inv),
      toBeHidden: () => matcher('toBeHidden', sel, '', () => { const e = first(sel); return { ok: !e || !isVisible(e), msg: `${sel} is still visible` }; }, inv),
      toHaveCount: n => matcher('toHaveCount', sel, `= ${n}`, () => { const c = all(sel).length; return { ok: c === n, msg: `${sel}: expected ${n} elements, found ${c}` }; }, inv),
      toHaveText: s => texts(sel, 'toHaveText', s, same, inv),
      toContainText: s => texts(sel, 'toContainText', s, contains, inv),
      toBeEmpty: () => matcher('toBeEmpty', sel, '', () => { const e = first(sel); return { ok: !!e && norm(e.textContent) === '', msg: `${sel}: expected no text, received ${JSON.stringify(e && norm(e.textContent))}` }; }, inv),
      toBeFocused: () => matcher('toBeFocused', sel, '', () => { const e = first(sel); return { ok: !!e && document.activeElement === e, msg: `${sel}: is not the focused element` }; }, inv),
      toBeDisabled: (on = true) => matcher('toBeDisabled', sel, `= ${on}`, () => { const e = first(sel); return { ok: !!e && Boolean(e.disabled) === on, msg: `${sel}: expected disabled=${on}, received ${e?.disabled}` }; }, inv),
      toBeEnabled: (on = true) => matcher('toBeEnabled', sel, `= ${on}`, () => { const e = first(sel); return { ok: !!e && !e.disabled === on, msg: `${sel}: expected enabled=${on}, received ${e && !e.disabled}` }; }, inv),
      toBeChecked: (on = true) => matcher('toBeChecked', sel, `= ${on}`, () => { const e = first(sel); return { ok: !!e && e.checked === on, msg: `${sel}: expected checked=${on}, received ${e?.checked}` }; }, inv),
      toHaveValue: v => matcher('toHaveValue', sel, `= ${show(v)}`, () => { const e = first(sel); return { ok: !!e && (v instanceof RegExp ? v.test(e.value) : e.value === v), msg: `${sel}: expected value ${show(v)}, received ${JSON.stringify(e?.value)}` }; }, inv),
      toHaveAttribute: (name, v) =>
        matcher('toHaveAttribute', sel, `[${name}] = ${show(v)}`, () => {
          const e = first(sel);
          const got = e?.getAttribute(name);
          return { ok: !!e && (v instanceof RegExp ? v.test(got ?? '') : got === v), msg: `${sel}: expected ${name}=${show(v)}, received ${JSON.stringify(got)}` };
        }, inv),
      toHaveClass: c =>
        matcher('toHaveClass', sel, `${show(c)}`, () => {
          const e = first(sel);
          return { ok: !!e && (c instanceof RegExp ? c.test(e.className) : e.classList.contains(c)), msg: `${sel}: expected class ${show(c)}, received "${e?.className}"` };
        }, inv),
    });

    return {
      // click(sel, { at: [0.9, 0.5] }) clicks that point of the element (fractions of its width and height; the default is the center [0.5, 0.5]),
      // for a target whose middle is covered by something that belongs to it (a chip with its own x button)
      // click(sel, { at: [0.9, 0.5] }) / click(sel, { position: { x: 40, y: 130 } }): that point of the element (fractions / pixels from its top left corner)
      click: (sel, opts = {}) => step('Click', sel, async () => clickEl(await waitForEl(sel, { visible: true, enabled: true }), sel, opts.position ?? opts.at)),
      check: (sel, on = true) =>
        step(on ? 'Check' : 'Uncheck', sel, async () => {
          const el = await waitForEl(sel, { visible: true, enabled: true });
          if (el.checked !== on) await clickEl(el, sel);
        }),
      // fill sets the value, then checks that it stuck: a form library that re-renders right after
      // the input (react-hook-form does) can put its old value back, so it is set again until it holds
      // fill(sel, value, { verify: false }) does not insist that the field keeps exactly this value (a field that trims or changes what is typed)
      fill: (sel, value, opts = {}) =>
        step(`Fill ${JSON.stringify(value)}`, sel, async () => {
          let el = await waitForEl(sel, { visible: true, enabled: true });
          await moveTo(el);
          const end = Date.now() + config.timeout;
          for (;;) {
            ensureAlive();
            el = all(sel)[0] ?? el; // the element may have been re-created by a render
            el.focus?.({ preventScroll: true });
            setValue(el, value);
            fireInput(el, value);
            el.dispatchEvent(new Event('change', { bubbles: true }));
            await sleep(30);
            if (opts.verify === false || all(sel)[0]?.value === value) return;
            if (Date.now() > end) throw new Error(`${sel}: the field does not keep the value ${JSON.stringify(value)}`);
          }
        }),
      type: (sel, value, { delay } = {}) =>
        step(`Type ${JSON.stringify(value)}`, sel, async () => {
          const el = await waitForEl(sel, { visible: true, enabled: true });
          await moveTo(el);
          el.focus?.({ preventScroll: true });
          for (const ch of value) {
            ensureAlive();
            setValue(el, el.value + ch);
            fireInput(el, ch);
            const d = delay ?? (slowMo ? 70 : 0);
            if (d) await sleep(d);
          }
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }),
      // press('Escape') acts on the focused element; press(sel, 'Enter') focuses sel first
      press: (selOrKey, maybeKey) => {
        const sel = maybeKey === undefined ? null : selOrKey;
        const combo = maybeKey === undefined ? selOrKey : maybeKey;
        // 'Shift+Enter', 'Control+a': the last part is the key, the others are modifiers (a key event cannot type: Shift+Enter does not insert a new line here)
        const parts = combo.length > 1 ? combo.split('+') : [combo];
        const key = parts.pop() || '+';
        const mods = new Set(parts.map(p => p.toLowerCase()));
        return step(`Press ${combo}`, sel ?? '', async () => {
          const el = sel ? await waitForEl(sel, { visible: true }) : document.activeElement || document.body;
          el.focus?.({ preventScroll: true });
          const init = { key, bubbles: true, cancelable: true, shiftKey: mods.has('shift'), ctrlKey: mods.has('control') || mods.has('ctrl'), altKey: mods.has('alt'), metaKey: mods.has('meta') || mods.has('cmd') };
          const kev = type => el.dispatchEvent(new KeyboardEvent(type, init));
          const notPrevented = kev('keydown');
          if (key === 'Enter' && notPrevented && !init.shiftKey && el.form) el.form.requestSubmit();
          kev('keyup');
        });
      },
      select: (sel, option) =>
        step(`Select ${JSON.stringify(option)}`, sel, async () => {
          const el = await waitForEl(sel, { visible: true, enabled: true });
          const opt = [...el.options].find(o => o.value === option || norm(o.textContent) === option);
          if (!opt) throw new Error(`${sel}: no option ${JSON.stringify(option)}`);
          await moveTo(el);
          el.focus?.({ preventScroll: true });
          el.value = opt.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }),
      hover: sel =>
        step('Hover', sel, async () => {
          const el = await waitForEl(sel, { visible: true });
          const [x, y] = await moveTo(el);
          const top = topAt(x, y);
          const target = top && el.contains(top) ? top : el; // the element under the pointer, like a real hover
          mouse(target, 'mouseover', x, y);
          mouse(target, 'mousemove', x, y);
          if (typeof PointerEvent === 'function') el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, view: window, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
          el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, view: window, clientX: x, clientY: y }));
        }),
      // Puts files into an <input type=file> or drops them on any
      // element. The native file dialog is never opened; the page sees the same 'change'/'drop' events.
      // files: suite.sample.png('a.png'), suite.sample.file('x.txt','text/plain',100), {name,type,text|base64|size}, or an array.
      upload: (sel, files) => {
        const list = [].concat(files).map(toFile);
        return step('Upload', `${sel} \u2190 ${list.map(f => f.name).join(', ')}`, async () => {
          const el = await waitForEl(sel, { enabled: true });
          if (isVisible(el)) await moveTo(el); // file inputs are often hidden; only glide to visible targets
          const dt = new DataTransfer();
          for (const f of list) dt.items.add(f);
          if (el instanceof HTMLInputElement && el.type === 'file') {
            if (list.length > 1 && !el.multiple) throw new Error(`${sel}: input does not accept multiple files`);
            el.files = dt.files;
            fireInput(el, null);
            el.dispatchEvent(new Event('change', { bubbles: true }));
          } else {
            const r = el.getBoundingClientRect();
            for (const type of ['dragenter', 'dragover', 'drop'])
              el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, dataTransfer: dt }));
          }
        });
      },
      // Drags `sel` by (dx, dy) pixels with the mouse (pointer + mouse events): press on it (the middle, or { position } / { at } like click), move in steps, release.
      dragBy: (sel, dx, dy, opts = {}) =>
        step('Drag', `${sel} by (${dx}, ${dy})`, async () => {
          const el = await waitForEl(sel, { visible: true });
          const [x1, y1] = await moveTo(el, 'center', opts.position ?? opts.at);
          const under = (x, y) => topAt(x, y) ?? document.body;
          const start = under(x1, y1);
          if (start !== el && !el.contains(start) && !start.contains(el))
            throw new Error(`${sel}: the point to press (${Math.round(x1)}, ${Math.round(y1)}) is covered by <${start.tagName.toLowerCase()}>`);
          mouse(start, 'mousedown', x1, y1);
          const steps = opts.steps ?? 8;
          const pause = slowMo ? 25 : 0;
          for (let i = 1; i <= steps; i++) {
            ensureAlive();
            const x = x1 + (dx * i) / steps;
            const y = y1 + (dy * i) / steps;
            mouse(under(x, y), 'mousemove', x, y, 1);
            if (pause) await sleep(pause);
          }
          mouse(under(x1 + dx, y1 + dy), 'mouseup', x1 + dx, y1 + dy);
        }),
      // Drags src onto dst. HTML5 draggable elements get dragstart/dragover/drop events;
      // everything gets a stepped mousedown -> mousemove -> mouseup sequence (for mouse-driven drags).
      dragTo: (src, dst) =>
        step('Drag', `${src} \u2192 ${dst}`, async () => {
          const a = await waitForEl(src, { visible: true });
          const b = await waitForEl(dst, { visible: true });
          const [x1, y1] = await moveTo(a);
          b.scrollIntoView({ block: 'center', inline: 'nearest' });
          const rb = b.getBoundingClientRect();
          const x2 = rb.left + rb.width / 2;
          const y2 = rb.top + rb.height / 2;
          const hit = topAt(x2, y2);
          if (!hit || !(hit === b || b.contains(hit)))
            throw new Error(`${dst}: drop point (${Math.round(x2)}, ${Math.round(y2)}) is ${hit ? `covered by <${hit.tagName.toLowerCase()}>` : 'outside the viewport'}`);
          const draggable = a.closest('[draggable=true]');
          const dt = new DataTransfer();
          const drag = (el, type, x, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt }));
          const under = (x, y) => topAt(x, y) ?? document.body;
          mouse(a, 'mousedown', x1, y1);
          if (draggable) drag(draggable, 'dragstart', x1, y1);
          const steps = 14;
          const pause = slowMo ? 28 : 0;
          let prev = null;
          for (let i = 1; i <= steps; i++) {
            ensureAlive();
            const x = x1 + ((x2 - x1) * i) / steps;
            const y = y1 + ((y2 - y1) * i) / steps;
            const el = under(x, y);
            mouse(el, 'mousemove', x, y, 1);
            if (draggable) {
              if (el !== prev) drag(el, 'dragenter', x, y);
              drag(el, 'dragover', x, y);
              prev = el;
            }
            if (pause) await sleep(pause);
          }
          const target = under(x2, y2);
          if (draggable) {
            drag(target, 'drop', x2, y2);
            drag(draggable, 'dragend', x2, y2);
          }
          mouse(target, 'mouseup', x2, y2);
        }),
      expect: sel => makeExpect(sel, false),
      assert: (fn, message) =>
        // fn may be async: a promise is awaited, not taken for "true"
        step('Assert', message, async () => {
          const end = Date.now() + config.timeout;
          for (;;) {
            ensureAlive();
            let ok = false;
            try {
              ok = Boolean(await fn());
            } catch {}
            if (ok) return;
            if (Date.now() > end) throw new Error(`Assertion failed: ${message}`);
            await sleep(40);
          }
        }, 'expect', false),
      do: (title, fn, detail = '') => step(title, detail, fn),
      // waits until fn() (sync or async) returns something truthy, and returns it; timeout in ms
      waitFor: (fn, message = 'condition', timeout) =>
        step('Wait for', message, async () => {
          const end = Date.now() + (timeout ?? config.timeout);
          for (;;) {
            ensureAlive();
            let v = null;
            try {
              v = await fn();
            } catch {}
            if (v) return v;
            if (Date.now() > end) throw new Error(`Timed out waiting for ${message}`);
            await sleep(50);
          }
        }, 'expect', false),
      expectUrl: pattern =>
        step('Expect "url"', String(pattern), () => poll(() => {
          const u = location.pathname + location.search + location.hash;
          return { ok: pattern instanceof RegExp ? pattern.test(u) : u === pattern, msg: `URL: expected ${pattern}, received ${u}` };
        }), 'expect', false),
      // data that survives the page reloads between phases (JSON values only)
      data: prog.data,
      // soft mode: go to this URL now, inside the page (no reload). Otherwise the next phase starts on this URL instead of the
      // current one (it takes effect when this phase ends, and the page loads again).
      goto: path => {
        if (config.soft) return step(`Go to ${path}`, '', () => navigateSoft(path));
        prog.goto = path;
        save(prog);
      },
      sleep: ms => step('Wait', `${ms}ms`, () => sleep(ms), 'action', false),
      // read helpers (no waiting): the matching elements, or their texts
      all: sel => all(sel),
      texts: sel => all(sel).map(e => norm(e.textContent)),
      url: () => location.pathname + location.search,
    };
  }

  // ---------- running (resumable: a page reload just continues where it left off)
  // Soft mode (single-page apps): go to another URL without loading the page again. The router listens to popstate.
  async function navigateSoft(path) {
    const go = to => {
      history.pushState(null, '', to);
      window.dispatchEvent(new PopStateEvent('popstate'));
    };
    // the URL that is already open is opened again fresh, like a reload would: through the home page, so the page mounts anew and asks for its data
    if (path === location.pathname + location.search && path !== config.home) {
      go(config.home);
      await settle();
    }
    go(path);
    await settle();
    await sleep(60);
  }
  // what the reset should leave in the app: the test's own choice (suite.test(name, { seed: 'demo' }, ...)), else the run's (the panel), else suite.config({ seed })
  // `seeds` (suite.config({ seeds: ['demo'] })) lists the choices an app supports; any other choice falls back to the first one
  const seedOf = test => {
    const pick = test.opts.seed ?? prog.seed ?? config.seed ?? '';
    return config.seeds && !config.seeds.includes(pick) ? config.seeds[0] : pick;
  };
  const resetApp = (ctx, test) => ctx.do('Reset app state', () => config.reset({ seed: seedOf(test), test: test.opts }), `data: ${seedOf(test) || 'default'}`);
  const reloadPage = () => {
    location.reload();
    return new Promise(() => {}); // this JavaScript context is about to die
  };
  const errText = e => String(e?.message ?? e).split('\n').slice(0, 8).join('\n');

  function finish(status, code) {
    emit({ type: 'end', status, t: Date.now() });
    emit({ type: 'exit', code, t: Date.now() });
    clear();
    prog = null;
    syncFx();
  }

  // the tests of a run: those with these ids (a click on a test or a file in the panel), or those whose title contains `only`, or all
  const pick = (only, ids) => (ids && ids.length ? tests.filter(t => ids.includes(t.id)) : only ? tests.filter(t => t.title.includes(only)) : tests);
  const selected = () => pick(prog.only, prog.ids);

  async function continueRun() {
    try {
      while (prog.idx < selected().length) {
        const test = selected()[prog.idx];
        if (!prog.begun) {
          Object.assign(prog, { begun: true, stage: 'setup', testStart: Date.now(), data: {}, goto: null });
          save(prog);
          emit({ type: 'testBegin', id: test.id, t: Date.now() });
        }
        if (prog.stage === 'setup') {
          const resets = test.fresh && config.reset;
          const wrongPage = test.start && test.start !== location.pathname + location.search;
          if (config.soft) {
            // no reload: reset the app in place, then open the start page (through the home page first, so a page that is already open starts clean)
            const c0 = makeCtx(test.id);
            if (resets) await resetApp(c0, test);
            if (test.start) {
              if (!wrongPage) await c0.goto(config.home);
              await c0.goto(test.start);
            }
          } else if (resets || wrongPage) {
            if (resets) await resetApp(makeCtx(test.id), test);
            if (test.start) history.replaceState(null, '', test.start); // the reload below opens it
            prog.stage = 0;
            save(prog);
            await reloadPage();
          }
          prog.stage = 0;
          save(prog);
        }

        const ctx = makeCtx(test.id);
        let failure = null;
        try {
          await test.phases[prog.stage](ctx);
        } catch (e) {
          if (e instanceof Aborted) throw e;
          failure = e;
        }
        if (!failure && prog.stage < test.phases.length - 1) {
          const target = prog.goto;
          await ctx.do(target ? `Go to ${target}` : 'Reload page', () => {});
          if (target) history.replaceState(null, '', target);
          prog.goto = null;
          prog.stage++;
          save(prog);
          await reloadPage();
        }

        ensureAlive();
        if (failure) prog.failures++;
        emit({ type: 'testEnd', id: test.id, status: failure ? 'failed' : 'passed', duration: Date.now() - prog.testStart, error: failure ? errText(failure) : '' });
        if (prog.testPause) await sleep(prog.testPause);
        ensureAlive();
        Object.assign(prog, { idx: prog.idx + 1, begun: false, stage: 'setup' });
        save(prog);
      }
      finish(prog.failures ? 'failed' : 'passed', prog.failures ? 1 : 0);
    } catch (e) {
      if (e instanceof Aborted) return; // stopped
      emit({ type: 'log', text: `runner error: ${errText(e)}` });
      finish('failed', 1);
    }
  }

  function run({ slowMo, only, ids, seed } = {}) {
    if (load()) return; // already running
    if (!pick(only, ids).length) {
      emit({ type: 'log', text: 'No in-browser tests registered. Call suite.test(...) in a script loaded after suite.js.' });
      return;
    }
    const sm = Math.min(Math.max(Math.round(Number(slowMo) || 0), 0), 10000); // any pause from 0 to 10 s
    prog = { runId: 'local-' + Date.now().toString(36), idx: 0, stage: 'setup', begun: false, sid: 0, failures: 0, slowMo: sm, testPause: sm ? 800 : 0, testStart: 0, only: only ?? '', ids: ids ?? null, seed: seed ?? null, data: {}, goto: null };
    save(prog);
    trimLog();
    syncFx();
    emit({ type: 'begin', t: Date.now(), tests: selected().map(t => ({ id: t.id, title: t.title, file: t.file })) });
    return continueRun();
  }

  function stop() {
    if (!load()) return;
    clear();
    prog = null;
    emit({ type: 'exit', code: null, t: Date.now() });
    syncFx();
  }

  window.suite = {
    config: c => Object.assign(config, c),
    test(title, opts, body) {
      if (typeof opts === 'function' || Array.isArray(opts)) [opts, body] = [{}, opts];
      tests.push({ id: `t${tests.length}`, title, phases: Array.isArray(body) ? body : [body], fresh: opts.fresh ?? true, start: opts.start ?? null, file: config.file, opts });
    },
    run,
    stop,
    // ready-made files for t.upload()
    sample: {
      png: (name = 'avatar.png') => ({ name, type: 'image/png', base64: PNG_1X1 }),
      text: (name, text = 'hello') => ({ name, type: 'text/plain', text }),
      file: (name, type = 'application/octet-stream', size = 16) => ({ name, type, size }), // zero-filled, any size
    },
  };

  // =====================================================================================
  // ON-PAGE ACTION OVERLAY: cursor, trail, click ripple, highlight, typed-text bubble.
  // Driven by the input events the in-page runner dispatches, so tests need no extra code.
  // =====================================================================================
  const fx = makeHost();
  fx.innerHTML = `
<style>
  .layer{position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646;overflow:hidden}
  .cur{position:absolute;left:0;top:0;transform:translate(-200px,-200px);transition:transform .35s cubic-bezier(.22,.8,.3,1);will-change:transform}
  .cur svg{display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.55));transition:transform .08s}
  .cur.down svg{transform:scale(.82)}
  .tag{position:absolute;left:20px;top:22px;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis;
    background:#0f172a;color:#fde68a;font:11px ui-monospace,Menlo,monospace;padding:3px 7px;border-radius:5px;
    opacity:0;transition:opacity .2s}
  .tag.on{opacity:1}
  svg.trail{position:absolute;left:0;top:0;width:100%;height:100%}
  .trail line{stroke:#f59e0b;stroke-width:2.5;stroke-linecap:round;stroke-dasharray:7 6;animation:fade 1.4s ease-out forwards}
  .ripple{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:2.5px solid #f59e0b;
    animation:rip .65s ease-out forwards}
  @keyframes rip{from{transform:scale(.4);opacity:1}to{transform:scale(4.2);opacity:0}}
  .box{position:absolute;border:2px solid #f59e0b;background:rgba(245,158,11,.14);border-radius:4px;opacity:0}
  .box.on{animation:fade 1.2s ease-out forwards}
  .typed{position:absolute;background:#f59e0b;color:#111827;font:12px/1.3 ui-monospace,Menlo,monospace;padding:3px 8px;
    border-radius:5px;max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0}
  .typed.on{animation:fade 2s ease-out forwards}
  @keyframes fade{0%{opacity:1}65%{opacity:1}100%{opacity:0}}
</style>
<div class="layer" id="layer">
  <svg class="trail" id="trail"></svg>
  <div class="box" id="box"></div>
  <div class="typed" id="typed"></div>
  <div class="cur" id="cur">
    <svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="#fff" stroke="#111827" stroke-width="1.6" stroke-linejoin="round"/></svg>
    <div class="tag" id="tag"></div>
  </div>
</div>`;
  const fxLayer = fx.getElementById('layer');
  const cur = fx.getElementById('cur');
  const tag = fx.getElementById('tag');
  const trail = fx.getElementById('trail');
  const box = fx.getElementById('box');
  const typed = fx.getElementById('typed');
  const fxOn = () => fxEnabled && Boolean(prog); // only while a run is active in this page
  function syncFx() {
    const on = fxEnabled && (Boolean(prog) || bnLinger); // the layer also stays a moment after a run, for the banner's result
    fxLayer.style.display = on ? '' : 'none';
    if (fxHost && 'showPopover' in fxHost) {
      try {
        if (on) fxHost.matches(':popover-open') || fxHost.showPopover();
        else if (fxHost.matches(':popover-open')) fxHost.hidePopover();
      } catch {}
    }
  }

  const restart = (node, cls) => {
    node.classList.remove(cls);
    void node.getBoundingClientRect(); // restart the CSS animation
    node.classList.add(cls);
  };
  let last = null;
  try {
    last = JSON.parse(store.get(CURSOR_KEY) ?? 'null');
  } catch {}
  const place = (x, y) => (cur.style.transform = `translate(${x - 3}px, ${y - 2}px)`);
  if (last) {
    cur.style.transition = 'none'; // resume where the cursor was before the reload, without gliding in
    place(last.x, last.y);
    void cur.getBoundingClientRect();
    cur.style.transition = '';
  }

  let tagTimer = 0;
  function say(text) {
    tag.textContent = text;
    tag.classList.add('on');
    clearTimeout(tagTimer);
    tagTimer = setTimeout(() => tag.classList.remove('on'), 1800);
  }
  function describe(node) {
    if (!(node instanceof Element)) return '';
    const name = node.tagName.toLowerCase();
    const label = (
      node.getAttribute('aria-label') || node.getAttribute('placeholder') || node.textContent.trim().replace(/\s+/g, ' ') || node.id || node.getAttribute('name') || ''
    ).slice(0, 32);
    return `${name}${name === 'input' ? `[${node.type}]` : ''}${label ? ` "${label}"` : ''}`;
  }
  function highlight(node) {
    if (!(node instanceof Element)) return;
    const r = node.getBoundingClientRect();
    Object.assign(box.style, { left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
    restart(box, 'on');
  }
  function move(x, y) {
    if (last && Math.hypot(x - last.x, y - last.y) > 6) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', last.x);
      line.setAttribute('y1', last.y);
      line.setAttribute('x2', x);
      line.setAttribute('y2', y);
      line.addEventListener('animationend', () => line.remove());
      trail.append(line);
    }
    place(x, y);
    last = { x, y };
    store.set(CURSOR_KEY, JSON.stringify(last));
  }

  const opts = { capture: true, passive: true };
  addEventListener('mousemove', e => fxOn() && move(e.clientX, e.clientY), opts);
  addEventListener(
    'mousedown',
    e => {
      if (!fxOn()) return;
      move(e.clientX, e.clientY);
      cur.classList.add('down');
      const rip = el('div', 'ripple');
      Object.assign(rip.style, { left: e.clientX + 'px', top: e.clientY + 'px' });
      rip.addEventListener('animationend', () => rip.remove());
      fxLayer.append(rip);
      highlight(e.target);
      say('click ' + describe(e.target));
    },
    opts,
  );
  addEventListener('mouseup', () => cur.classList.remove('down'), opts);
  addEventListener('dragstart', e => fxOn() && say('drag ' + describe(e.target)), opts);
  addEventListener(
    'drop',
    e => {
      if (!fxOn()) return;
      highlight(e.target instanceof Element ? e.target.closest('.col,[id]') ?? e.target : e.target);
      say('drop on ' + describe(e.target));
    },
    opts,
  );
  addEventListener(
    'input',
    e => {
      const t = e.target;
      if (!fxOn() || !(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) return;
      if (t.type === 'checkbox' || t.type === 'radio') return;
      const value = t.type === 'password' ? '•'.repeat(t.value.length) : t.value;
      const r = t.getBoundingClientRect();
      typed.textContent = t.type === 'file' ? `upload "${[...t.files].map(f => f.name).join(', ')}"` : `type "${value}"`;
      Object.assign(typed.style, { left: Math.max(4, r.left) + 'px', top: Math.max(4, r.top - 28) + 'px' });
      restart(typed, 'on');
      highlight(t);
    },
    opts,
  );
  addEventListener(
    'keydown',
    e => {
      if (fxOn() && (e.key.length > 1 || e.ctrlKey || e.metaKey)) say(`key ${e.ctrlKey ? 'Ctrl+' : ''}${e.metaKey ? 'Cmd+' : ''}${e.key}`);
    },
    opts,
  );


  // =====================================================================================
  // THE BANNER (top middle of the page): which test runs now, and what it does
  // =====================================================================================
  const bnStyle = document.createElement('style');
  bnStyle.textContent = `
    .bn{position:absolute;top:12px;left:50%;transform:translateX(-50%);width:min(680px,92vw);box-sizing:border-box;
      padding:8px 14px;border-radius:12px;background:rgba(15,23,42,.95);color:#e2e8f0;font:13px/1.4 system-ui,-apple-system,sans-serif;
      border:1px solid #334155;box-shadow:0 8px 28px rgba(0,0,0,.35);opacity:0;transition:opacity .2s,border-color .2s;pointer-events:none}
    .bn.on{opacity:1}
    .bn1{display:flex;gap:8px;align-items:center}
    .bn-tag{flex:none;font:700 10px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;color:#fbbf24;background:#422006;border-radius:4px;padding:4px 6px}
    .bn-title{flex:1;min-width:0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .bn2{min-width:0;margin-top:3px;font:12px/1.4 ui-monospace,Menlo,monospace;color:#7dd3fc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .bn.ok{border-color:#15803d}.bn.ok .bn2{color:#4ade80}
    .bn.bad{border-color:#b91c1c}.bn.bad .bn2{color:#fca5a5}
    .bn.done{border-color:#64748b}.bn.done .bn2{color:#e2e8f0}
    .bn-bar{display:flex;gap:2px;margin-top:8px;height:6px}
    .bn-bar i{flex:1;min-width:1px;border-radius:2px;background:#334155;transition:background .2s}
    .bn-bar i.ok{background:#22c55e}.bn-bar i.bad{background:#ef4444}
    .bn-bar i.run{background:#38bdf8;animation:bnpulse 1s ease-in-out infinite}
    @keyframes bnpulse{50%{opacity:.35}}`;
  fx.append(bnStyle);
  const bnEl = el('div', 'bn');
  const bnTag = el('span', 'bn-tag');
  const bnTitle = el('span', 'bn-title');
  const bnAct = el('div', 'bn2');
  const bnBar = el('div', 'bn-bar'); // one segment per test: green = passed, red = failed, pulsing = running now, dim = still to run
  bnEl.append(el('div', 'bn1'), bnAct, bnBar);
  bnEl.firstChild.append(bnTag, bnTitle);
  fxLayer.append(bnEl);

  let bn = null; // { total, index, title, action, status: run | ok | bad, error, passed, failed, finished }
  let bnLinger = false;
  let bnTimer = 0;
  const titleOf = id => (tests.find(t => t.id === id) || {}).title || '';
  // pure: the state after one more event (also used to rebuild the banner from the saved log after a page reload)
  function bnReduce(b, ev) {
    switch (ev.type) {
      case 'begin':
        return { total: ev.tests.length, index: 0, title: '', action: 'starting…', status: 'run', error: '', passed: 0, failed: 0, finished: false, t0: ev.t, t1: 0, stopped: false, marks: new Array(ev.tests.length).fill('') };
      case 'testBegin':
        return b && { ...b, index: b.index + 1, title: titleOf(ev.id), action: '', status: 'run', error: '', marks: b.marks.map((m, i) => (i === b.index ? 'run' : m)) };
      case 'stepBegin':
        return b && { ...b, action: ev.title + (ev.detail ? '  ' + ev.detail : '') };
      case 'stepEnd':
        return b && !ev.ok ? { ...b, status: 'bad' } : b;
      case 'testEnd':
        return b && { ...b, status: ev.status === 'passed' ? 'ok' : 'bad', error: String(ev.error || '').split('\n')[0], passed: b.passed + (ev.status === 'passed' ? 1 : 0), failed: b.failed + (ev.status === 'passed' ? 0 : 1), marks: b.marks.map((m, i) => (i === b.index - 1 ? (ev.status === 'passed' ? 'ok' : 'bad') : m)) };
      case 'exit':
        return b && { ...b, finished: true, t1: ev.t || 0, stopped: ev.code === null, marks: b.marks.map(m => (m === 'run' ? '' : m)) }; // a test cut off by Stop does not pulse any more
      default:
        return b;
    }
  }
  // 842 ms, 42.3 s, 2 min 5 s
  function fmtTime(ms) {
    if (!(ms >= 0)) return '';
    if (ms < 1000) return Math.round(ms) + ' ms';
    const sec = ms / 1000;
    if (sec < 60) return sec.toFixed(1) + ' s';
    const min = Math.floor(sec / 60);
    return min + ' min ' + Math.round(sec - min * 60) + ' s';
  }
  function bannerRender() {
    launcherRender();
    const show = fxEnabled && bn && (Boolean(prog) || bnLinger);
    bnEl.className = 'bn' + (show ? ' on' : '') + (bn ? ' ' + (bn.finished ? 'done' : bn.status === 'run' ? '' : bn.status) : '');
    if (!bn) return;
    bnTag.textContent = bn.finished ? 'DONE' : `TEST ${bn.index}/${bn.total}`;
    bnTitle.textContent = bn.finished ? `${bn.passed} passed, ${bn.failed} failed` : bn.title;
    if (bnBar.children.length !== bn.total) bnBar.replaceChildren(...Array.from({ length: bn.total }, () => document.createElement('i')));
    bn.marks.forEach((m, i) => {
      if (bnBar.children[i].className !== m) bnBar.children[i].className = m;
    });
    bnAct.textContent = bn.finished ? finishedLine() : bn.status === 'ok' ? '✓ passed' : bn.status === 'bad' && bn.error ? '✗ ' + bn.error : bn.action || '…';
  }
  // the end of a run, with how long it took from the start to the end (the time between them includes the page reloads of the tests)
  function finishedLine() {
    const took = bn.t0 && bn.t1 ? fmtTime(bn.t1 - bn.t0) : '';
    if (bn.stopped) return took ? 'Stopped after ' + took : 'Stopped';
    return (bn.failed ? 'Some tests failed' : 'All tests passed') + (took ? ' in ' + took : '');
  }
  function bannerEvent(ev) {
    bn = bnReduce(bn, ev);
    if (ev.type === 'begin') {
      bnLinger = false;
      clearTimeout(bnTimer);
    }
    if (ev.type === 'exit') {
      bnLinger = true; // the result stays on the page for a moment
      clearTimeout(bnTimer);
      bnTimer = setTimeout(() => {
        bnLinger = false;
        bannerRender();
        syncFx();
      }, 3500);
    }
    bannerRender();
  }
  function bannerRebuild() {
    let from = -1;
    log.forEach((e, i) => e.type === 'begin' && (from = i));
    bn = null;
    if (from >= 0) for (const e of log.slice(from)) bn = bnReduce(bn, e);
    if (bn && bn.finished) bn = null; // an old run: nothing to show
    bannerRender();
  }

  // =====================================================================================
  // THE LAUNCHER: a round button next to the dev panel's icon that runs all the tests, without opening the panel
  // =====================================================================================
  let lcBtn = null;
  let lcRing = null;
  function launcherBuild() {
    if (lcBtn || !tests.length) return;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;top:0;left:0;right:auto;bottom:auto;width:0;height:0;margin:0;padding:0;border:0;background:none;overflow:visible;z-index:2147483647;';
    host.setAttribute('data-suite-ui', '');
    if ('showPopover' in host) host.popover = 'manual'; // the top layer, like the cursor: above every z-index of the page
    html.append(host);
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .lc{position:fixed;width:40px;height:40px;border:0;padding:0;border-radius:50%;background:#1e1e1e;color:#4fc1ff;cursor:pointer;
        box-shadow:0 4px 14px rgba(0,0,0,.27);display:grid;place-items:center}
      .lc:hover{background:#2b2b2b}
      .lc:focus-visible{outline:2px solid #4fc1ff;outline-offset:2px}
      .ring{position:absolute;inset:-3px;border-radius:50%;pointer-events:none;background:#334155;
        -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 calc(100% - 3px));mask:radial-gradient(farthest-side,transparent calc(100% - 3px),#000 calc(100% - 3px))}
      .lc svg{width:16px;height:16px;fill:currentColor;pointer-events:none}
      .lc .stop{display:none}
      .lc.run{color:#f87171}.lc.run .play{display:none}.lc.run .stop{display:block}
    </style>
    <button class="lc" type="button"><span class="ring"></span>
      <svg class="play" viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg>
      <svg class="stop" viewBox="0 0 16 16"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/></svg>
    </button>`;
    lcBtn = root.querySelector('.lc');
    lcRing = root.querySelector('.ring');
    lcBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation(); // the page must not react to it (and the dev panel stays closed)
      if (prog) return stop();
      const speed = Number(localStorage.getItem('lab.suite.speed') ?? 300);
      run({ slowMo: Number.isFinite(speed) ? speed : 300, seed: localStorage.getItem('lab.suite.seed') === 'demo' ? 'demo' : 'none' }); // what the panel saved
    });
    try {
      host.showPopover?.();
    } catch {}
    launcherPlace();
    setInterval(launcherPlace, 400);
    addEventListener('resize', launcherPlace);
    launcherRender();
  }
  // next to the dev panel's icon (to its left, on the same row); without one, in the bottom right corner; hidden while the panel is open
  function launcherPlace() {
    if (!lcBtn) return;
    // the panel is open: it has its own Run all / Stop, so the round button is hidden
    lcBtn.style.display = document.querySelector('iframe[src*="/__panel/"]') ? 'none' : '';
    const toggle = document.querySelector('[data-testid="debug-toggle"], .dock-toggle');
    const r = toggle && toggle.getBoundingClientRect();
    const near = r && r.width > 0 && r.height > 0;
    const left = near ? r.left - 40 - 10 : innerWidth - 66 - 40;
    const top = near ? r.top + (r.height - 40) / 2 : innerHeight - 64 - 40;
    lcBtn.style.left = Math.max(4, left) + 'px';
    lcBtn.style.top = Math.max(4, top) + 'px';
  }
  function launcherRender() {
    if (!lcBtn) return;
    const running = Boolean(prog);
    lcBtn.classList.toggle('run', running);
    const label = running ? 'Stop the test run' : 'Run all tests (the dev panel stays closed)';
    lcBtn.title = label;
    lcBtn.setAttribute('aria-label', label);
    let ring = '#334155';
    if (bn && bn.total && (running || bnLinger)) {
      const a = (bn.passed / bn.total) * 100;
      const b = ((bn.passed + bn.failed) / bn.total) * 100;
      ring = `conic-gradient(#22c55e 0 ${a}%, #ef4444 ${a}% ${b}%, #334155 ${b}% 100%)`; // green = passed, red = failed, dim = still to run
    }
    lcRing.style.background = ring;
  }

  // =====================================================================================
  // THE PANEL: events out, commands in
  // =====================================================================================
  const AGENT = '__lab_agent__';
  const PANEL = '__lab_panel__';
  const frames = new Set(); // panels docked in an iframe of this page
  const post = msg => {
    const out = { source: AGENT, type: 'suite', ...msg };
    window.postMessage(out, '*');
    for (const f of frames) {
      try {
        f.postMessage(out, '*');
      } catch {
        frames.delete(f);
      }
    }
  };

  // the events of the last run are kept for the panel (it asks again after a page reload)
  let log = [];
  try {
    log = JSON.parse(store.get(LOG_KEY) ?? '[]');
  } catch {}
  let logTimer = 0;
  const flushLog = () => {
    clearTimeout(logTimer);
    logTimer = 0;
    store.set(LOG_KEY, JSON.stringify(log));
  };
  function persistLog() {
    if (!logTimer) logTimer = setTimeout(flushLog, 150);
  }
  addEventListener('pagehide', flushLog);

  // a new run keeps the earlier ones (the panel shows the last result of every test); only a very long log is cut, at the start of a run
  function trimLog() {
    if (log.length <= 4000) return;
    const cut = log.map((e, i) => (e.type === 'begin' ? i : -1)).filter(i => i >= 0).find(i => log.length - i <= 3000);
    log = cut === undefined ? [] : log.slice(cut);
    persistLog();
  }

  function emit(ev) {
    if (ev.type === 'stepBegin' && fxOn()) raiseFx(); // a dialog that just opened must not hide the cursor
    log.push(ev);
    bannerEvent(ev);
    if (log.length > 6000) log.splice(1, 1000);
    persistLog();
    post({ kind: 'event', ev });
  }
  const unfinished = () => {
    let open = false;
    for (const e of log) {
      if (e.type === 'begin') open = true;
      else if (e.type === 'exit') open = false;
    }
    return open;
  };
  const sendState = () =>
    post({ kind: 'state', tests: tests.map(t => ({ id: t.id, title: t.title, file: t.file })), log, running: Boolean(load()), fx: fxEnabled, seeds: config.seeds || null });

  function setFx(on) {
    fxEnabled = on;
    store.set(FX_KEY, on ? '1' : '0');
    syncFx();
  }

  addEventListener('message', ev => {
    const m = ev.data;
    if (!m || m.source !== PANEL || typeof m.cmd !== 'string') return;
    if (ev.source && ev.source !== window) frames.add(ev.source);
    if (m.cmd === 'hello' || m.cmd === 'suite.state') sendState();
    else if (m.cmd === 'suite.run') run(m.args ?? {});
    else if (m.cmd === 'suite.stop') stop();
    else if (m.cmd === 'suite.fx') {
      setFx(Boolean(m.args && m.args.on));
      sendState();
    }
  });

  // After a page reload in the middle of a run, carry on from the saved position.
  function resume() {
    launcherBuild();
    bannerRebuild();
    const p = load();
    if (p) {
      prog = p;
      syncFx();
      continueRun();
    } else if (unfinished()) {
      // the run was cut off without us knowing (e.g. the tab was navigated away): do not show a stuck "running"
      emit({ type: 'exit', code: null, t: Date.now() });
    }
    syncFx();
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', resume);
  else resume();
})();
