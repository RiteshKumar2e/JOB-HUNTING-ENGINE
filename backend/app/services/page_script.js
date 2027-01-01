// Reads every visible form field on the page. Runs inside the page; changes nothing except adding data-jh ids.
() => {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const shown = el => { const r = el.getBoundingClientRect(), c = getComputedStyle(el); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const byIds = ids => clean((ids || '').split(/\s+/).map(i => document.getElementById(i)?.innerText || '').join(' '));
  const question = el => {
    const box = el.closest('fieldset, [role=radiogroup], [role=group], .application-question, [class*=fieldEntry], .field, .form-field');
    return box ? clean(box.querySelector('legend, .application-label, [class*=question-title], label')?.innerText) : '';
  };
  const label = el => {
    let t = clean([...(el.labels || [])].map(l => l.innerText).join(' ')) || byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('aria-label'));
    if (!t) t = question(el);
    for (let p = el.parentElement, i = 0; !t && p && i < 4; p = p.parentElement, i++) t = clean(p.querySelector('label')?.innerText);
    return t || clean(el.placeholder) || el.name || el.id || '';
  };
  const out = [], groups = {};
  let n = 0;
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type = (el.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset', 'search'].includes(type) || el.disabled) continue;
    if (type !== 'file' && type !== 'radio' && type !== 'checkbox' && !shown(el)) continue;
    if (el.closest('[aria-hidden=true]') || /recaptcha|captcha/i.test(el.name + el.id)) continue;
    const id = el.dataset.jh || (el.dataset.jh = 'f' + Date.now().toString(36) + (n++));
    const f = { id, name: el.name || el.id || '', label: label(el), type: 'text', options: [], value: '', required: el.required || el.getAttribute('aria-required') === 'true' };
    if (type === 'radio' || (type === 'checkbox' && el.name && document.querySelectorAll(`input[type=checkbox][name="${CSS.escape(el.name)}"]`).length > 1)) {
      const key = type + ':' + (el.name || question(el));
      const own = clean([...(el.labels || [])].map(l => l.innerText).join(' ')) || clean(el.value);
      if (!groups[key]) { groups[key] = { ...f, label: question(el) || el.name, type: type === 'radio' ? 'radio' : 'multiselect', options: [], ids: [] }; out.push(groups[key]); }
      groups[key].options.push(own); groups[key].ids.push(id);
      if (el.checked) groups[key].value = clean([groups[key].value, own].filter(Boolean).join(', '));
      groups[key].required ||= f.required || /[*✱]\s*$/.test(groups[key].label);
      continue;
    }
    if (type === 'checkbox') { f.type = 'checkbox'; f.value = el.checked ? 'ticked' : ''; }
    else if (type === 'file') { f.type = 'file'; f.value = [...el.files].map(x => x.name).join(', '); }
    else if (el.tagName === 'SELECT') { f.type = 'select'; f.options = [...el.options].filter(o => o.value).map(o => clean(o.text)); f.value = el.value ? clean(el.selectedOptions[0]?.text) : ''; }
    else if (el.getAttribute('role') === 'combobox') {
      f.type = 'combobox';
      const box = el.closest('[class*=control]');
      f.value = clean(box?.querySelector('[class*=single-value], [class*=singleValue], [class*=multi-value]')?.innerText) || el.value;
    }
    else { f.type = el.tagName === 'TEXTAREA' ? 'textarea' : type === 'number' ? 'number' : type === 'date' ? 'date' : type === 'password' ? 'password' : 'text'; f.value = el.value; }
    f.required ||= /[*✱]\s*$/.test(f.label);
    out.push(f);
  }
  const buttons = [...document.querySelectorAll('button, input[type=submit], [role=button]')].filter(b => shown(b) && !b.disabled).map(b => {
    const id = b.dataset.jh || (b.dataset.jh = 'b' + Date.now().toString(36) + (n++));
    return { id, text: clean(b.innerText || b.value), submits: b.type === 'submit' && !!b.form };
  });
  const captcha = [...document.querySelectorAll('iframe')].some(f => shown(f) && f.getBoundingClientRect().height > 50 && !/size=invisible/.test(f.src) && /captcha\/(api2|enterprise)\/(anchor|bframe)|hcaptcha\.com|challenges\.cloudflare\.com/.test(f.src) && getComputedStyle(f.parentElement).visibility !== 'hidden');
  return { url: location.href, title: document.title, text: document.body.innerText.slice(0, 60000), fields: out, buttons, captcha };
}
