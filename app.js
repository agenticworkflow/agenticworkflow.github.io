import { normalize, edges, cycles, check, layout, label, toMermaid, toJson, fromJson, toHash, fromHash, OWNERS, NODE, MAX_STEPS } from './core.js';
const $ = (id) => document.getElementById(id);
const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids); return e; };
const svg = (t, a = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
const KEY = 'agenticworkflow-draft', COLOR = { agent: '#2451c7', human: '#b4460f', script: '#4a5a52' }, cap = (s) => s[0].toUpperCase() + s.slice(1);
const EXAMPLE = { title: 'Publish a product update', given: ['release notes'], steps: [
  { id: 'a', name: 'Draft the post', owner: 'agent', inputs: ['release notes'], outputs: ['draft'] },
  { id: 'b', name: 'Check links', owner: 'script', inputs: ['draft'], outputs: ['link report'] },
  { id: 'c', name: 'Edit the post', owner: 'human', inputs: ['draft', 'link report'], outputs: ['final post'] },
  { id: 'd', name: 'Publish', owner: 'script', inputs: ['final post'], approval: true }] };
// "raw" keeps what was typed. "flow" is the tidy version used everywhere else.
let raw = null, flow = null;
const toRaw = (f) => ({ title: f.title, given: f.given.join(', '), steps: f.steps.map((s) => ({ ...s, inputs: s.inputs.join(', '), outputs: s.outputs.join(', '), after: [...s.after] })) });

const clipped = (s, n) => ([...s].length > n ? [...s].slice(0, n - 1).join('') + '…' : s);
function diagram() {
  if (!flow.steps.length) return el('p', { textContent: 'No steps yet. Add one to start the diagram.' });
  const g = layout(flow), looped = new Set(cycles(flow.steps.map((s) => s.id), edges(flow)).map((c) => c.join()).flatMap((c) => c.split(',')));
  const font = 'Verdana, DejaVu Sans, sans-serif';
  const s = svg('svg', { xmlns: 'http://www.w3.org/2000/svg', width: g.width, height: g.height, viewBox: `0 0 ${g.width} ${g.height}`, role: 'img', 'aria-label': `Flow with ${flow.steps.length} steps. ${g.links.map((e) => `${label(flow, e.from)} to ${label(flow, e.to)}`).join('. ')}`, 'font-family': font });
  const arrow = (id, fill) => svg('marker', { id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 11, markerHeight: 11, markerUnits: 'userSpaceOnUse', orient: 'auto' }, svg('path', { d: 'M0 0L8 4L0 8z', fill }));
  s.append(svg('defs', {}, arrow('arr', '#42507c'), arrow('bad', '#c2210f')));
  for (const e of g.links) {
    const bad = looped.has(e.from) && looped.has(e.to) && (e.back || e.from !== e.to) && sameLoop(e);
    const p = svg('path', { d: e.path, fill: 'none', stroke: bad ? '#c2210f' : '#42507c', 'stroke-width': bad ? 2.5 : 1.6, 'marker-end': `url(#${bad ? 'bad' : 'arr'})` });
    if (bad) p.setAttribute('stroke-dasharray', '6 4');
    p.append(svg('title', {}, e.labels.length ? `Passes on: ${e.labels.join(', ')}` : 'Waits for this step')); s.append(p);
  }
  for (const n of g.nodes) {
    const c = COLOR[n.owner], box = svg('g', { transform: `translate(${n.x} ${n.y})` }, svg('title', {}, `${label(flow, n.id)}. Owner: ${n.owner}.${n.approval ? ' Needs approval first.' : ''}`));
    box.append(svg('rect', { width: NODE.w, height: NODE.h, rx: n.owner === 'human' ? 20 : 2, fill: '#fff', stroke: c, 'stroke-width': 2 }));
    if (n.owner === 'script') box.append(svg('path', { d: `M8 0V${NODE.h}M${NODE.w - 8} 0V${NODE.h}`, stroke: c, 'stroke-width': 2 }));
    // Two lines of name at most, then the owner.
    const words = label(flow, n.id).split(' '), rows = ['']; for (const w of words) { const cur = rows.at(-1); if (!cur || [...cur, ...w].length < 20) rows[rows.length - 1] = cur ? `${cur} ${w}` : w; else rows.push(w); }
    const two = rows.length > 1, lines = two ? [clipped(rows[0], 20), clipped(rows.slice(1).join(' '), 20)] : [clipped(rows[0], 20)];
    lines.forEach((t, i) => box.append(svg('text', { x: NODE.w / 2, y: (two ? 25 : 33) + i * 17, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: '#14204a' }, t)));
    box.append(svg('text', { x: NODE.w / 2, y: two ? 62 : 54, 'text-anchor': 'middle', 'font-size': 12, fill: c }, cap(n.owner)));
    if (n.approval) box.append(svg('path', { d: `M${NODE.w / 2} -13l13 13l-13 13l-13 -13z`, fill: '#ffd45e', stroke: '#8a5a00', 'stroke-width': 2 }));
    s.append(box);
  }
  return s;
}
let loops = [];
const sameLoop = (e) => loops.some((c) => c.includes(e.from) && c.includes(e.to));

// A plan opened from a link isn't saved until it is edited, so it can't replace your own draft.
function refresh(edited = true) {
  flow = normalize(raw); loops = cycles(flow.steps.map((s) => s.id), edges(flow));
  if (edited) {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    try { localStorage.setItem(KEY, toJson(flow)); } catch { /* storage is optional */ }
  }
  $('ftitle').textContent = flow.title || 'Untitled workflow'; $('draw').replaceChildren(diagram());
  const list = check(flow), empty = !flow.steps.length;
  if (!list.length) $('issues').replaceChildren(el('p', { textContent: empty ? 'Nothing to check yet.' : 'No loops or missing inputs.' }));
  else $('issues').replaceChildren(el('ul', {}, ...list.map((i) => {
    const t = i.step ? el('button', { type: 'button', textContent: i.message, onclick: () => { const c = $('steps').children[flow.steps.findIndex((s) => s.id === i.step)]; c?.scrollIntoView({ block: 'center' }); c?.querySelector('input').focus(); } }) : i.message;
    return el('li', { className: i.level }, el('b', { textContent: i.level === 'error' ? 'Problem: ' : 'Note: ' }), t);
  })));
  for (const li of $('steps').children) li.sync();
  for (const id of ['share', 'mermaid', 'json', 'svg']) $(id).disabled = empty;
  $('add').disabled = flow.steps.length >= MAX_STEPS;
}
function card(step, i) {
  const li = el('li'), id = (k) => `${k}-${step.id}`;
  const text = (k, lab, max) => { const x = el('input', { type: 'text', id: id(k), value: step[k], maxLength: max }); x.oninput = () => { step[k] = x.value; refresh(); }; return el('div', {}, el('label', { htmlFor: x.id, textContent: lab }), x); };
  const owner = el('select', { id: id('owner') }, ...OWNERS.map((o) => el('option', { value: o, textContent: cap(o) }))); owner.value = step.owner; owner.onchange = () => { step.owner = owner.value; refresh(); };
  const gate = el('input', { type: 'checkbox', checked: step.approval }); gate.onchange = () => { step.approval = gate.checked; refresh(); };
  const move = (to) => { raw.steps.splice(i, 1); raw.steps.splice(to, 0, step); cards(); refresh(); $('steps').children[to].querySelector('input').focus(); };
  const btn = (t, name, fn, off) => { const b = el('button', { type: 'button', textContent: t, onclick: fn, disabled: off }); b.setAttribute('aria-label', name); return b; };
  const det = el('details', {}, el('summary', {})), opts = el('div'); det.append(opts); det.open = step.after.length > 0;
  li.sync = () => {
    li.className = step.owner; det.firstChild.textContent = `Also wait for other steps${step.after.length ? ` (${step.after.length})` : ''}`; det.hidden = raw.steps.length < 2;
    if (opts.contains(document.activeElement)) return;
    opts.replaceChildren(...flow.steps.filter((s) => s.id !== step.id).map((s) => { const c = el('input', { type: 'checkbox', checked: step.after.includes(s.id) }); c.onchange = () => { step.after = c.checked ? [...step.after, s.id] : step.after.filter((x) => x !== s.id); refresh(); }; return el('label', { className: 'ck' }, c, el('span', { textContent: label(flow, s.id) })); }));
  };
  li.append(el('div', { className: 'r' }, text('name', `Step ${i + 1}`, 80), el('div', {}, el('label', { htmlFor: owner.id, textContent: 'Owner' }), owner)),
    el('div', { className: 'r h' }, text('inputs', 'Needs', 2000), text('outputs', 'Makes', 2000)),
    el('div', { className: 'low' }, el('label', { className: 'ck' }, gate, el('span', { textContent: 'Needs approval first' })),
      el('div', { className: 'bar' }, btn('Up', `Move step ${i + 1} up`, () => move(i - 1), i === 0), btn('Down', `Move step ${i + 1} down`, () => move(i + 1), i === raw.steps.length - 1),
        btn('Remove', `Remove step ${i + 1}`, () => { raw.steps.splice(i, 1); for (const s of raw.steps) s.after = s.after.filter((x) => x !== step.id); cards(); refresh(); $('add').focus(); }))), det);
  return li;
}
function cards() { $('steps').replaceChildren(...raw.steps.map(card)); }
function open(f, edited = true) { raw = toRaw(f); $('title').value = raw.title; $('given').value = raw.given; cards(); refresh(edited); }
let timer; const say = (t) => { $('msg').textContent = t; clearTimeout(timer); timer = setTimeout(() => { $('msg').textContent = ''; }, 6000); };
const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); say(ok); } catch { say("Copying didn't work. Your browser may be blocking the clipboard."); } };

$('title').oninput = () => { raw.title = $('title').value; refresh(); }; $('given').oninput = () => { raw.given = $('given').value; refresh(); };
$('add').onclick = () => { let n = raw.steps.length + 1; while (raw.steps.some((s) => s.id === `s${n}`)) n++; raw.steps.push({ id: `s${n}`, name: '', owner: 'agent', inputs: '', outputs: '', after: [], approval: false }); cards(); refresh(); $('steps').lastChild.querySelector('input').focus(); };
$('clear').onclick = () => { if (raw.steps.length && !confirm('Remove every step and start empty?')) return; open(normalize({ title: '', steps: [] })); };
$('share').onclick = () => { const h = '#' + toHash(flow); history.replaceState(null, '', h); copy(location.href, h.length > 8000 ? 'Link copied. It is very long, so some apps may cut it off. JSON is safer.' : 'Link copied. Changes you make after this need a new link.'); };
$('mermaid').onclick = () => copy(toMermaid(flow), 'Mermaid text copied.'); $('json').onclick = () => copy(toJson(flow), 'JSON copied.');
$('svg').onclick = () => { const a = el('a', { href: URL.createObjectURL(new Blob([new XMLSerializer().serializeToString($('draw').firstChild)], { type: 'image/svg+xml' })), download: 'workflow.svg' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); say('SVG downloaded.'); };
$('load').onclick = () => { try { const f = fromJson($('paste').value); if (raw.steps.length && !confirm('Replace the current workflow?')) return; open(f); $('ierr').textContent = ''; $('paste').value = ''; $('imp').open = false; say('Workflow opened.'); } catch (e) { $('ierr').textContent = e.message; } };

function start() {
  if (location.hash.length > 1) { try { return open(fromHash(location.hash), false); } catch (e) { say(e.message); } }
  try { const d = localStorage.getItem(KEY); if (d) return open(fromJson(d)); } catch { /* use the example */ }
  open(normalize(EXAMPLE));
}
addEventListener('hashchange', start); start();
