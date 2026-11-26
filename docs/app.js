// Demo UI for the bundled formatter (docs/formatter.js). Offline; no network.
;(function () {
  'use strict'
  const F = globalThis.BluebookFormatter
  const $ = (id) => document.getElementById(id)

  // Fictional examples. Volume 999 does not exist in any of these reporters,
  // so none of these can be mistaken for a real citation.
  const EXAMPLES = [
    {
      label: 'Supreme Court',
      caseName: 'Doe v. Roe',
      caseNameShort: 'Doe',
      cites: ['999 S. Ct. 202', '999 L. Ed. 2d 303', '999 U.S. 101'],
      court: 'scotus',
      year: 2025,
      pin: '105',
    },
    {
      label: 'S. Ct. only',
      caseName: 'Roe v. Doe',
      cites: ['999 S. Ct. 5'],
      court: 'scotus',
      year: 2026,
      pin: '9',
    },
    {
      label: 'Circuit + Table 6',
      caseName: 'Acme Widget Corporation v. National Insurance Company',
      cites: ['999 F.4th 10'],
      court: 'ca4',
      year: 2025,
      pin: '14-15',
      placement: 'clause',
    },
    {
      label: 'District',
      caseName: 'Smith Manufacturing Company v. Jones',
      cites: ['999 F. Supp. 3d 345'],
      court: 'vaed',
      year: 2024,
      pin: '350',
      placement: 'textual',
    },
    {
      label: 'Court not in table',
      caseName: 'Doe v. Roe',
      cites: ['999 F. Supp. 3d 2'],
      court: '__other',
      otherCourt: 'D. Guam',
      year: 2020,
    },
  ]

  function fillCourts() {
    const sel = $('court')
    const groups = { supreme: 'Supreme Court', circuit: 'Courts of appeals', district: 'District courts' }
    const blank = new Option('(none)', '')
    sel.add(blank)
    for (const [level, title] of Object.entries(groups)) {
      const og = document.createElement('optgroup')
      og.label = title
      for (const [id, rule] of Object.entries(F.RULES.courts)) {
        if (rule.level !== level) continue
        og.appendChild(new Option(rule.bluebook ? `${rule.bluebook} (${id})` : `U.S. Supreme Court (${id})`, id))
      }
      sel.appendChild(og)
    }
    sel.add(new Option('Other court…', '__other'))
  }

  function radio(name) {
    const el = document.querySelector(`input[name="${name}"]:checked`)
    return el ? el.value : 'unknown'
  }

  function setRadio(name, value) {
    const el = document.querySelector(`input[name="${name}"][value="${value || 'unknown'}"]`)
    if (el) el.checked = true
  }

  function components() {
    const courtSel = $('court').value
    const other = courtSel === '__other'
    const citations = $('cites')
      .value.split('\n')
      .map((s) => F.parseCitationString(s))
      .filter(Boolean)
    const year = parseInt($('year').value, 10)
    return {
      clusterId: 0,
      caseName: $('caseName').value.trim(),
      caseNameShort: $('caseNameShort').value.trim() || undefined,
      citations,
      courtId: other ? undefined : courtSel || undefined,
      courtCitationString: other ? $('otherCourt').value.trim() || undefined : undefined,
      year: Number.isFinite(year) ? year : undefined,
      source: 'typed into the demo',
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])
  }

  // Render the formatter's markdown (only *italic* is used) as HTML.
  function md(s) {
    return esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>')
  }

  function render() {
    $('otherCourtBox').hidden = $('court').value !== '__other'
    const c = components()
    const out = $('out')
    if (!c.caseName || c.citations.length === 0) {
      out.innerHTML = '<p class="when">Enter a case name and at least one reporter citation such as <code>999 U.S. 101</code>.</p>'
      return
    }
    const r = F.formatCase(c, { pinpointPages: $('pin').value, docType: radio('doc'), placement: radio('placement') })
    const kinds = { full: 'Full citation', short: 'Short form', id: 'Id.' }
    let html = ''
    for (const v of r.variants) {
      html +=
        `<div class="variant"><div class="row"><span class="kind">${kinds[v.kind]}</span>` +
        `<button type="button" class="copy" data-copy="${esc(v.text)}">Copy</button></div>` +
        `<p class="cite">${md(v.markdown)}</p><p class="when">${esc(v.whenToUse)}</p></div>`
    }
    if (r.warnings && r.warnings.length) {
      html += '<div class="notes"><strong>Notes</strong><ul>' + r.warnings.map((w) => `<li>${esc(w)}</li>`).join('') + '</ul></div>'
    }
    const k = r.components || {}
    html += `<p class="meta">reporter used: ${esc(k.chosen || 'none')}${k.unused && k.unused.length ? ` · not used: ${esc(k.unused.join(', '))}` : ''}</p>`
    out.innerHTML = html
  }

  function load(ex) {
    $('caseName').value = ex.caseName
    $('caseNameShort').value = ex.caseNameShort || ''
    $('cites').value = ex.cites.join('\n')
    $('court').value = ex.court
    $('otherCourt').value = ex.otherCourt || ''
    $('year').value = ex.year
    $('pin').value = ex.pin || ''
    setRadio('placement', ex.placement)
    render()
  }

  fillCourts()
  $('ver').textContent = F.rulesVersion
  const exBox = $('examples')
  EXAMPLES.forEach((ex) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = ex.label
    b.addEventListener('click', () => load(ex))
    exBox.appendChild(b)
  })
  $('form').addEventListener('input', render)
  $('form').addEventListener('change', render)
  $('form').addEventListener('submit', (e) => e.preventDefault())
  $('out').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-copy]')
    if (!btn || !navigator.clipboard) return
    navigator.clipboard.writeText(btn.getAttribute('data-copy')).then(
      () => {
        btn.textContent = 'Copied'
        setTimeout(() => (btn.textContent = 'Copy'), 1200)
      },
      () => {},
    )
  })
  load(EXAMPLES[0])
})()
