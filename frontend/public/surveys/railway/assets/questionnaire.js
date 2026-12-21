/*
 * Moteur commun des questionnaires.
 * Chaque page appelle Questionnaire.render(config) avec :
 *   { id, title, subtitle, sections: [{ title, subtitle, instruction, legend, items: [...] }], compute(answers) }
 * Types d'items :
 *   likert7 : { type: 'likert7', code, text, construct }
 *   likert  : { type: 'likert',  code, text, construct, scale: { labels, anchors, showLabels } }
 *             (échelle libre, p. ex. 5 points — GAAIS)
 *   choice  : { type: 'choice',  code, text, options: [{ value, label }] }
 *   slider  : { type: 'slider',  code, text, low, high }        (0–100, pas de 5 — NASA-TLX)
 *   pair    : { type: 'pair',    code, a: {value,label}, b: {value,label} }
 * Une section peut avoir `shuffle: true` : ses items sont présentés dans un ordre aléatoire.
 *
 * Intégré à InteractiveAI (ouvert dans une iframe par surveychainer.html), le
 * questionnaire ne télécharge rien : à la validation, il transmet ses réponses
 * à la page qui l'a ouvert (postMessage, `success: true`), qui passe au suivant.
 */
(function () {
  'use strict';

  // Ouvert dans l'enchaînement de questionnaires d'InteractiveAI
  const EMBEDDED = window.parent !== window;

  // Textes du moteur, dans la langue de la page (<html lang="…">) : fr par défaut
  const TEXTS = {
    fr: {
      likert: [
        "Pas du tout d'accord",
        "Pas d'accord",
        "Plutôt pas d'accord",
        "Ni d'accord ni pas d'accord",
        "Plutôt d'accord",
        "D'accord",
        "Tout à fait d'accord",
      ],
      anchors: ["Pas du tout d'accord", 'Neutre', "Tout à fait d'accord"],
      value: 'Valeur : ',
      instruction: 'Consigne : ',
      submit: 'Valider et enregistrer',
      reset: 'Réinitialiser',
      confirmReset: 'Effacer toutes les réponses de ce questionnaire ?',
      back: '← Tous les questionnaires',
      missing: n => `${n} question(s) sans réponse (encadrées en rouge).`,
      sent: 'Réponses enregistrées. Merci !',
      saved: 'Réponses enregistrées (fichier CSV téléchargé). Merci !',
      summary: 'Récapitulatif',
      score: 'Score',
      scoreValue: 'Valeur',
      json: 'Télécharger aussi en JSON',
    },
    en: {
      likert: [
        'Strongly disagree',
        'Disagree',
        'Somewhat disagree',
        'Neither agree nor disagree',
        'Somewhat agree',
        'Agree',
        'Strongly agree',
      ],
      anchors: ['Strongly disagree', 'Neutral', 'Strongly agree'],
      value: 'Value: ',
      instruction: 'Instructions: ',
      submit: 'Submit and save',
      reset: 'Reset',
      confirmReset: 'Clear all the answers of this questionnaire?',
      back: '← All questionnaires',
      missing: n => `${n} question(s) not answered (outlined in red).`,
      sent: 'Answers saved. Thank you!',
      saved: 'Answers saved (CSV file downloaded). Thank you!',
      summary: 'Summary',
      score: 'Score',
      scoreValue: 'Value',
      json: 'Also download as JSON',
    },
  };
  const T = TEXTS[(document.documentElement.lang || 'fr').slice(0, 2)] || TEXTS.fr;
  const LIKERT_LABELS = T.likert;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children || [])) {
      if (c == null) continue;
      node.append(c instanceof Node ? c : document.createTextNode(c));
    }
    return node;
  }

  function renderLikert(item) {
    const name = item.code;
    const labels = (item.scale && item.scale.labels) || LIKERT_LABELS;
    const anchors = (item.scale && item.scale.anchors) || T.anchors;
    const scale = el('div', {
      class: 'likert', role: 'radiogroup', 'aria-label': item.text,
      style: 'grid-template-columns: repeat(' + labels.length + ', 1fr)',
    });
    labels.forEach((lbl, i) => {
      const v = i + 1;
      scale.append(el('label', { title: lbl }, [
        el('input', { type: 'radio', name, value: String(v), 'aria-label': v + ' – ' + lbl }),
        el('span', { class: 'num', text: String(v) }),
        item.scale && item.scale.showLabels ? el('span', { class: 'lbl', text: lbl }) : null,
      ]));
    });
    return [scale, el('div', { class: 'anchors' }, anchors.map(text => el('span', { text })))];
  }

  /** Mélange de Fisher-Yates, sur une copie */
  function shuffled(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function renderChoice(item) {
    return el('div', { class: 'choices', role: 'radiogroup', 'aria-label': item.text },
      item.options.map(o => el('label', {}, [
        el('input', { type: 'radio', name: item.code, value: o.value }),
        el('span', {}, [el('strong', { text: o.value + '. ' }), o.label]),
      ])));
  }

  function renderSlider(item) {
    const out = el('span', { class: 'tlx-value', text: '–' });
    const input = el('input', {
      type: 'range', min: '0', max: '100', step: '5', value: '50', name: item.code,
      'aria-label': item.title + ' (0 = ' + item.low + ', 100 = ' + item.high + ')',
    });
    const wrap = el('div', { class: 'tlx-scale untouched' }, [
      el('div', { class: 'tlx-ticks', 'aria-hidden': 'true' },
        Array.from({ length: 20 }, () => el('span'))),
      input,
      el('div', { class: 'anchors' }, [el('span', { text: item.low }), el('span', { text: item.high })]),
    ]);
    const mark = () => { wrap.classList.remove('untouched'); wrap.dataset.touched = '1'; out.textContent = input.value; };
    input.addEventListener('input', mark);
    input.addEventListener('change', mark);
    input.addEventListener('pointerdown', mark);
    return [el('p', { class: 'instruction' }, [T.value, out, ' / 100']), wrap];
  }

  function renderPair(item) {
    return el('div', { class: 'pair', 'data-code': item.code, role: 'radiogroup' }, [item.a, item.b].map(o =>
      el('label', {}, [el('input', { type: 'radio', name: item.code, value: o.value }), o.label])));
  }

  function renderItem(item) {
    if (item.type === 'pair') return renderPair(item);
    const head = el('p', { class: 'item-text' }, [
      item.code && item.showCode !== false ? el('span', { class: 'item-code', text: item.code }) : null,
      item.title ? el('strong', { text: item.title + ' — ' }) : null,
      item.text,
    ]);
    let body;
    if (item.type === 'likert7' || item.type === 'likert') body = renderLikert(item);
    else if (item.type === 'choice') body = renderChoice(item);
    else if (item.type === 'slider') body = renderSlider(item);
    return el('div', { class: 'item', 'data-code': item.code }, [head].concat(body));
  }

  function renderSection(section) {
    const children = [
      el('h2', { text: section.title }),
      section.subtitle ? el('p', { class: 'instruction', text: section.subtitle }) : null,
      section.instruction ? el('p', { class: 'instruction' }, [el('strong', { text: T.instruction }), section.instruction]) : null,
    ];
    if (section.legend) {
      children.push(el('table', { class: 'scale-legend' }, [
        el('tbody', {}, LIKERT_LABELS.map((l, i) => el('tr', {}, [el('td', { text: String(i + 1) }), el('td', { text: l })]))),
      ]));
    }
    // Ordre de présentation, enregistré avec les réponses quand il est aléatoire
    const shown = section.shuffle ? shuffled(section.items) : section.items;
    if (section.shuffle) presentationOrder[section.title] = shown.map(item => item.code);
    const items = shown.map(renderItem);
    children.push(section.items[0] && section.items[0].type === 'pair'
      ? el('div', { class: 'pairs', style: 'margin-top:12px' }, items)
      : el('div', {}, items));
    return el('section', { class: 'card' }, children);
  }

  function readAnswers(config, form) {
    const answers = {};
    const missing = [];
    for (const section of config.sections) {
      for (const item of section.items) {
        let value = null;
        if (item.type === 'slider') {
          const wrap = form.querySelector(`[data-code="${item.code}"] .tlx-scale`);
          if (wrap.dataset.touched) value = Number(form.elements[item.code].value);
        } else {
          const checked = form.querySelector(`input[name="${item.code}"]:checked`);
          if (checked) value = item.type === 'likert7' || item.type === 'likert' ? Number(checked.value) : checked.value;
        }
        if (value === null) missing.push(item.code);
        answers[item.code] = value;
      }
    }
    return { answers, missing };
  }

  function csvCell(v) {
    const s = v == null ? '' : String(v);
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const a = el('a', { href: URL.createObjectURL(blob), download: filename });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function buildRows(config, answers, timestamp) {
    const rows = [];
    for (const section of config.sections) {
      for (const item of section.items) {
        rows.push({
          questionnaire: config.id, section: section.title, construct: item.construct || '',
          item: item.code, reponse: answers[item.code], horodatage: timestamp,
        });
      }
    }
    const scores = config.compute ? config.compute(answers) : [];
    for (const s of scores) {
      rows.push({
        questionnaire: config.id, section: 'Score', construct: s.label,
        item: s.code, reponse: s.value, horodatage: timestamp,
      });
    }
    return { rows, scores };
  }

  function render(config) {
    document.title = config.title;
    const root = document.getElementById('app');
    const form = el('form', { novalidate: '' });
    config.sections.forEach(s => form.append(renderSection(s)));

    const status = el('p', { class: 'status', role: 'status' });
    const results = el('section', { class: 'card results', hidden: '' });
    form.append(el('section', { class: 'card actions' }, [
      el('button', { type: 'submit', text: T.submit }),
      el('button', { type: 'button', class: 'secondary', id: 'reset', text: T.reset }),
      status,
    ]));

    root.append(
      // Pas de liste des questionnaires dans l'enchaînement d'InteractiveAI
      EMBEDDED ? null : el('p', { class: 'no-print' }, [el('a', { href: 'index.html', text: T.back })]),
      el('h1', { text: config.title }),
      config.subtitle ? el('p', { class: 'subtitle', text: config.subtitle }) : null,
      form,
      results,
    );

    form.addEventListener('change', e => {
      const item = e.target.closest('[data-code]');
      if (item) item.classList.remove('invalid');
    });

    form.querySelector('#reset').addEventListener('click', () => {
      if (!confirm(T.confirmReset)) return;
      location.reload();
    });

    form.addEventListener('submit', e => {
      e.preventDefault();
      form.querySelectorAll('.invalid').forEach(n => n.classList.remove('invalid'));
      const { answers, missing } = readAnswers(config, form);

      if (missing.length) {
        missing.forEach(code => {
          const n = form.querySelector(`[data-code="${code}"]`);
          if (n) n.classList.add('invalid');
        });
        const first = form.querySelector('.invalid');
        if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        status.className = 'status error';
        status.textContent = T.missing(missing.length);
        return;
      }

      const ts = new Date().toISOString();
      const { rows, scores } = buildRows(config, answers, ts);

      if (EMBEDDED) {
        // Transmis à l'enchaînement, qui passe au questionnaire suivant ; une seule fois
        form.querySelectorAll('button').forEach(button => { button.disabled = true; });
        status.className = 'status ok';
        status.textContent = T.sent;
        window.parent.postMessage({
          success: true,
          questionnaire: config.id,
          horodatage: ts,
          reponses: answers,
          scores,
          ...(Object.keys(presentationOrder).length && { ordre_presentation: presentationOrder }),
        }, window.location.origin);
        return;
      }

      const cols = Object.keys(rows[0]);
      const csv = '﻿' + [cols.join(';')].concat(rows.map(r => cols.map(c => csvCell(r[c])).join(';'))).join('\r\n');
      const base = `${config.id}_${ts.slice(0, 19).replace(/[:T]/g, '-')}`;
      download(base + '.csv', csv, 'text/csv;charset=utf-8');

      lastPayload = { questionnaire: config.id, horodatage: ts, reponses: answers, scores };
      lastBase = base;

      status.className = 'status ok';
      status.textContent = T.saved;

      results.hidden = false;
      results.replaceChildren(
        el('h2', { text: T.summary }),
        scores.length ? el('table', {}, [
          el('thead', {}, el('tr', {}, [el('th', { text: T.score }), el('th', { text: T.scoreValue })])),
          el('tbody', {}, scores.map(s => el('tr', {}, [el('td', { text: s.label }), el('td', { text: String(s.value) })]))),
        ]) : null,
        el('div', { class: 'actions', style: 'margin-top:12px' }, [
          el('button', { type: 'button', class: 'secondary', id: 'dl-json', text: T.json }),
        ]),
      );
      results.querySelector('#dl-json').addEventListener('click', () =>
        download(lastBase + '.json', JSON.stringify(lastPayload, null, 2), 'application/json'));
    });
  }

  let lastPayload = null;
  let lastBase = '';
  // Sections mélangées : codes des items dans l'ordre où ils ont été présentés
  const presentationOrder = {};

  function mean(values) {
    const v = values.filter(x => typeof x === 'number');
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
  }

  window.Questionnaire = { render, mean, LIKERT_LABELS };
})();
