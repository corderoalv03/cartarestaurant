// Ventanas propias (reemplazan alert / confirm / prompt del navegador). Se encolan: nunca se encimen.
(function () {
  const ICON = { danger: '!', info: 'i', question: '?', ok: '✓' };
  const queue = []; let busy = false;

  function dialog(opts) { return new Promise((resolve) => { queue.push({ opts, resolve }); pump(); }); }

  function pump() {
    if (busy || !queue.length) return;
    busy = true;
    const { opts, resolve } = queue.shift();
    const d = document.createElement('dialog');
    d.className = `ui-dlg ui-${opts.tone || 'info'}${opts.wide ? ' ui-wide' : ''}`;
    d.setAttribute('aria-labelledby', 'ui-title');
    d.innerHTML = `<div class="ui-icon" aria-hidden="true">${ICON[opts.icon || opts.tone] || 'i'}</div>
      <div class="ui-main"><h2 id="ui-title"></h2><p class="ui-msg"></p><div class="ui-body"></div><div class="ui-actions"></div></div>`;
    d.querySelector('h2').textContent = opts.title || '';
    const msg = d.querySelector('.ui-msg');
    opts.message ? (msg.textContent = opts.message) : msg.remove();

    let result = opts.cancelValue, done = false;
    const finish = (v) => { if (done) return; done = true; result = v; d.close(); };
    const body = d.querySelector('.ui-body');
    opts.render ? opts.render(body, finish, d) : body.remove();

    const acts = d.querySelector('.ui-actions');
    (opts.actions || []).forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ui-btn ' + (a.kind || ''); b.textContent = a.label;
      if (a.autofocus) b.dataset.af = '1';
      b.onclick = () => { if (a.validate && !a.validate()) return; finish(a.getValue ? a.getValue() : a.value); };
      acts.appendChild(b);
    });
    d.addEventListener('cancel', () => { result = opts.cancelValue; });
    d.addEventListener('close', () => { d.remove(); busy = false; resolve(result); pump(); });
    document.body.appendChild(d);
    d.showModal();
    (d.querySelector('[data-af]') || d.querySelector('.ui-input') || d.querySelector('.ui-btn.primary, .ui-btn.danger'))?.focus();
  }

  function confirm(o) {
    return dialog({
      title: o.title, message: o.message, tone: o.tone || 'question', cancelValue: false,
      actions: [
        { label: o.cancelText || 'Cancelar', value: false },
        { label: o.confirmText || 'Confirmar', kind: o.tone === 'danger' ? 'danger' : 'primary', value: true, autofocus: true }
      ]
    });
  }

  function prompt(o) {
    let input;
    const ok = () => (input.value.trim() ? true : (input.classList.add('bad'), input.focus(), false));
    return dialog({
      title: o.title, message: o.message, tone: o.tone || 'question', cancelValue: null,
      render(body, finish) {
        if (o.options?.length) {
          const chips = document.createElement('div'); chips.className = 'ui-chips';
          o.options.forEach((t) => {
            const c = document.createElement('button'); c.type = 'button'; c.className = 'ui-chip'; c.textContent = t;
            c.onclick = () => { input.value = t; input.classList.remove('bad'); input.focus(); };
            chips.appendChild(c);
          });
          body.appendChild(chips);
        }
        input = document.createElement('input');
        input.className = 'ui-input'; input.value = o.value || ''; input.placeholder = o.placeholder || ''; input.maxLength = 80;
        if (o.label) input.setAttribute('aria-label', o.label);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (ok()) finish(input.value.trim()); } });
        body.appendChild(input);
      },
      actions: [
        { label: 'Cancelar', value: null },
        { label: o.confirmText || 'Aceptar', kind: o.tone === 'danger' ? 'danger' : 'primary', validate: ok, getValue: () => input.value.trim() }
      ]
    });
  }

  function alert(o) {
    if (typeof o === 'string') o = { message: o };
    return dialog({
      title: o.title || 'Algo salió mal', message: o.message, tone: o.tone || 'danger', cancelValue: true,
      actions: [{ label: 'Entendido', kind: 'primary', value: true, autofocus: true }]
    });
  }

  window.UI = { dialog, confirm, prompt, alert };
})();
