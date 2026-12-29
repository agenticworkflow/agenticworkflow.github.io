// Workflow model, checks, layout and export. No DOM access.
export const OWNERS = ['agent', 'human', 'script'];
export const MAX_STEPS = 60;
export const MAX_CHARS = 200000;
const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** "a, b" or a list into unique trimmed names. Names match without regard to case. */
export function names(v) {
  const parts = (Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/)).map((s) => clip(s, 60)).filter(Boolean);
  const seen = new Set();
  return parts.filter((s) => { const k = s.toLowerCase(); return !seen.has(k) && seen.add(k); }).slice(0, 30);
}

/** Make any object safe to use as a workflow. Throws with a plain message if it can't be one. */
export function normalize(raw) {
  if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.steps)) throw new Error('This isn\'t a workflow. It needs a "steps" list.');
  if (raw.steps.length > MAX_STEPS) throw new Error(`This has ${raw.steps.length} steps. The limit is ${MAX_STEPS}.`);
  const used = new Set();
  const steps = raw.steps.map((s, i) => {
    if (s === null || typeof s !== 'object') throw new Error(`Step ${i + 1} isn't an object.`);
    let id = /^[a-z0-9]{1,12}$/i.test(s.id) ? String(s.id) : `s${i + 1}`;
    for (let n = i + 1; used.has(id); n++) id = `s${n}`;
    used.add(id);
    return { id, name: clip(s.name, 80), owner: OWNERS.includes(s.owner) ? s.owner : 'agent', inputs: names(s.inputs), outputs: names(s.outputs), after: Array.isArray(s.after) ? s.after.map(String) : [], approval: s.approval === true };
  });
  for (const s of steps) s.after = [...new Set(s.after)].filter((id) => used.has(id));
  return { title: clip(raw.title, 100), given: names(raw.given), steps };
}

/** Links come from matching outputs to inputs, plus any "after" choices. */
export function edges(flow) {
  const map = new Map(), makers = new Map();
  const link = (from, to, label) => {
    const k = `${from}>${to}`;
    if (!map.has(k)) map.set(k, { from, to, labels: [] });
    if (label) map.get(k).labels.push(label);
  };
  for (const s of flow.steps) for (const o of s.outputs) { const k = o.toLowerCase(); makers.set(k, [...(makers.get(k) ?? []), s.id]); }
  for (const s of flow.steps) {
    for (const i of s.inputs) for (const m of makers.get(i.toLowerCase()) ?? []) link(m, s.id, i);
    for (const a of s.after) link(a, s.id);
  }
  return [...map.values()];
}

/** Groups of steps that wait on each other (Tarjan's strongly connected components). */
export function cycles(ids, links) {
  const next = new Map(ids.map((id) => [id, []]));
  for (const e of links) next.get(e.from).push(e.to);
  const index = new Map(), low = new Map(), stack = [], on = new Set(), out = [];
  const visit = (v) => {
    index.set(v, index.size); low.set(v, index.get(v)); stack.push(v); on.add(v);
    for (const w of next.get(v)) {
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) !== index.get(v)) return;
    const group = []; let w;
    do { w = stack.pop(); on.delete(w); group.push(w); } while (w !== v);
    if (group.length > 1 || next.get(v).includes(v)) out.push(ids.filter((id) => group.includes(id)));
  };
  for (const id of ids) if (!index.has(id)) visit(id);
  return out;
}

export const label = (flow, id) => { const i = flow.steps.findIndex((s) => s.id === id); return flow.steps[i]?.name || `Step ${i + 1}`; };

/** Returns [{ level, step, message }]. */
export function check(flow) {
  const out = [], add = (level, step, message) => out.push({ level, step, message });
  const links = edges(flow), made = new Map(), given = new Set(flow.given.map((g) => g.toLowerCase()));
  for (const s of flow.steps) for (const o of s.outputs) { const k = o.toLowerCase(); made.set(k, [...(made.get(k) ?? []), s.id]); }
  for (const g of cycles(flow.steps.map((s) => s.id), links)) {
    add('error', g[0], g.length === 1 ? `"${label(flow, g[0])}" waits for itself.` : `These steps wait for each other, so none can start: ${g.map((id) => label(flow, id)).join(', ')}.`);
  }
  for (const s of flow.steps) {
    if (!s.name) add('warning', s.id, `${label(flow, s.id)} has no name.`);
    for (const i of s.inputs) if (!made.has(i.toLowerCase()) && !given.has(i.toLowerCase())) add('error', s.id, `"${label(flow, s.id)}" needs "${i}", but no step makes it and it isn't a starting input.`);
  }
  const wanted = new Set(flow.steps.flatMap((s) => s.inputs.map((i) => i.toLowerCase())));
  for (const [k, by] of made) {
    const name = flow.steps.flatMap((s) => s.outputs).find((o) => o.toLowerCase() === k);
    if (by.length > 1) add('warning', by[1], `"${name}" is made by ${by.length} steps: ${by.map((id) => label(flow, id)).join(', ')}. Steps that use it wait for all of them.`);
  }
  for (const g of flow.given) if (!wanted.has(g.toLowerCase())) add('warning', null, `Starting input "${g}" isn't used by any step.`);
  return out;
}

export const NODE = { w: 190, h: 74 };
const GAP = { x: 34, y: 66 }, PAD = 26;

/** Layered top to bottom layout. Links inside a cycle that point backwards are marked back: true. */
export function layout(flow) {
  const ids = flow.steps.map((s) => s.id), links = edges(flow).map((e) => ({ ...e }));
  if (!ids.length) return { width: 0, height: 0, nodes: [], links: [] };
  const state = new Map(), out = new Map(ids.map((id) => [id, links.filter((e) => e.from === id)])), order = [];
  const walk = (id) => {
    state.set(id, 1);
    for (const e of out.get(id)) { if (state.get(e.to) === 1) e.back = true; else if (!state.has(e.to)) walk(e.to); }
    state.set(id, 2); order.unshift(id);
  };
  for (const id of ids) if (!state.has(id)) walk(id);
  const layer = new Map(ids.map((id) => [id, 0]));
  for (const id of order) for (const e of out.get(id)) if (!e.back) layer.set(e.to, Math.max(layer.get(e.to), layer.get(id) + 1));

  // Links that skip layers get invisible stops, so they run between steps and not behind them.
  const rows = []; const put = (l, item) => { (rows[l] ??= []).push(item); };
  for (const id of ids) put(layer.get(id), { id, w: NODE.w, near: [] });
  const at = new Map(rows.flat().map((n) => [n.id, n]));
  for (const e of links) {
    if (e.back) continue;
    e.stops = [];
    let prev = at.get(e.from);
    for (let l = layer.get(e.from) + 1; l < layer.get(e.to); l++) { const stop = { w: 14, near: [prev] }; put(l, stop); e.stops.push(stop); prev = stop; }
    at.get(e.to).near.push(prev);
  }
  const place = (row) => { let x = 0; for (const n of row) { n.x = x; x += n.w + GAP.x; } return x - GAP.x; };
  const mid = (n) => n.x + n.w / 2;
  let width = 0;
  rows.forEach((row, l) => {
    if (l) { row.forEach((n) => { n.key = n.near.length ? n.near.reduce((a, m) => a + m.pos, 0) / n.near.length : 0.5; }); row.sort((a, b) => a.key - b.key); }
    row.width = place(row); row.forEach((n) => { n.pos = mid(n) - row.width / 2; }); width = Math.max(width, row.width);
  });
  const lane = links.some((e) => e.back && e.from !== e.to) ? 40 : links.some((e) => e.back) ? 28 : 0;
  rows.forEach((row, l) => row.forEach((n) => { n.x += PAD + (width - row.width) / 2; n.y = PAD + l * (NODE.h + GAP.y); }));
  const nodes = flow.steps.map((s) => ({ ...s, x: at.get(s.id).x, y: at.get(s.id).y }));
  for (const e of links) {
    const a = at.get(e.from), b = at.get(e.to);
    if (e.back) {
      const right = PAD + width + lane - 14, y1 = a.y + NODE.h * 0.65, y2 = b.y + NODE.h * 0.35;
      e.path = `M${a.x + NODE.w} ${y1}C${right} ${y1} ${right} ${y2} ${b.x + NODE.w + 2} ${y2}`;
      continue;
    }
    let x = mid(a), y = a.y + NODE.h; e.path = `M${x} ${y}`;
    for (const p of [...e.stops.map((s) => ({ x: mid(s), y: s.y, end: s.y + NODE.h })), { x: mid(b), y: b.y - (flow.steps.find((s) => s.id === e.to).approval ? 14 : 2) }]) {
      const h = (p.y - y) / 2; e.path += `C${x} ${y + h} ${p.x} ${p.y - h} ${p.x} ${p.y}`;
      x = p.x; y = p.y; if (p.end) { e.path += `V${p.end}`; y = p.end; }
    }
    delete e.stops;
  }
  return { width: width + PAD * 2 + lane, height: PAD * 2 + rows.length * NODE.h + (rows.length - 1) * GAP.y, nodes, links };
}

const mm = (s) => s.replace(/[#"<>&`\\[\]{}()|;]/g, (c) => `#${c.charCodeAt(0)};`);

/** Mermaid flowchart. People are rounded, scripts have double sides, approvals are diamonds. */
export function toMermaid(flow) {
  const n = new Map(flow.steps.map((s, i) => [s.id, `n${i + 1}`])), lines = ['flowchart TD'];
  if (flow.title) lines.unshift('---', `title: ${JSON.stringify(flow.title)}`, '---');
  const shape = { agent: ['[', ']'], human: ['([', '])'], script: ['[[', ']]'] };
  for (const s of flow.steps) {
    const k = n.get(s.id), [a, b] = shape[s.owner];
    if (s.approval) lines.push(`  ${k}g{"Approve?"} -->|yes| ${k}`);
    lines.push(`  ${k}${a}"${mm(label(flow, s.id))}<br/>${s.owner}"${b}`);
  }
  for (const e of edges(flow)) {
    const to = n.get(e.to) + (flow.steps.find((s) => s.id === e.to).approval ? 'g' : '');
    lines.push(`  ${n.get(e.from)} -->${e.labels.length ? `|"${mm(e.labels.join(', '))}"|` : ''} ${to}`);
  }
  return lines.join('\n') + '\n';
}

export const toJson = (flow) => JSON.stringify(flow, null, 2) + '\n';
export function fromJson(text) {
  if (!text.trim()) throw new Error('Paste workflow JSON first.');
  if (text.length > MAX_CHARS) throw new Error('This is too large. The limit is 200,000 characters.');
  let raw; try { raw = JSON.parse(text); } catch { throw new Error("This isn't valid JSON. Check for missing or trailing commas."); }
  return normalize(raw);
}

/** URL-safe text for the part after #. Browsers don't send that part to the server. */
export function toHash(flow) {
  const bytes = new TextEncoder().encode(JSON.stringify(flow));
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return 'w=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromHash(hash) {
  const m = /^#?w=([\w-]+)$/.exec(hash);
  if (!m || m[1].length > MAX_CHARS * 2) throw new Error("This share link is incomplete or damaged.");
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    return normalize(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))));
  } catch { throw new Error("This share link is incomplete or damaged."); }
}
