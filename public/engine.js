// Deterministic scheduler: the AI never decides the timetable, this code does.
const SLOTS = [10, 11, 12];
const label = s => ({10:'10–11', 11:'11–12', 12:'12–1'})[s];
const DATA = {
  teachers: ['Patil','Kulkarni','Joshi','Deshmukh'],
  rooms: ['301','302','303','Lab 1','Lab 2'],
  // free periods, as start hours
  free: {Joshi:[10,11], Deshmukh:[11,12], Kulkarni:[12], '303':[10,11,12], 'Lab 1':[12]},
  timetable: [
    {id:1, slot:10, cls:'SY-A', subject:'DSA', teacher:'Patil', room:'301'},
    {id:2, slot:11, cls:'SY-A', subject:'DBMS Lab', teacher:'Kulkarni', room:'Lab 2'},
    {id:3, slot:11, cls:'SY-B', subject:'DSA', teacher:'Patil', room:'302'},
    {id:4, slot:12, cls:'SY-B', subject:'Maths', teacher:'Joshi', room:'302'}]
};
const isLab = r => r.startsWith('Lab');
const blocked = (blocks, type, name, s) =>
  blocks.some(b => b.type === type && b.name === name && s >= b.from && s < b.to);

// Independent safety check run on every proposed timetable
function verify(tt, blocks) {
  const seen = new Set(), problems = [];
  for (const e of tt.filter(x => !x.unfixed)) {
    for (const k of ['teacher','room','cls']) {
      const key = k + e[k] + e.slot;
      if (seen.has(key)) problems.push(`Clash: ${e[k]} at ${label(e.slot)}`);
      seen.add(key);
    }
    for (const type of ['teacher','room'])
      if (blocked(blocks, type, e[type], e.slot)) problems.push(`${e[type]} is unavailable at ${label(e.slot)}`);
  }
  return problems;
}

function candidates(e, placed, blocks) {
  const out = [];
  for (const slot of SLOTS.filter(s => s >= e.slot)) {   // never move a class earlier
    const same = slot === e.slot;
    if (placed.some(p => p.slot === slot && p.cls === e.cls)) continue;
    const ok = (type, name, own) => !blocked(blocks, type, name, slot) &&
      ((DATA.free[name] || []).includes(slot) || (same && name === own)) &&
      !placed.some(p => !p.unfixed && p.slot === slot && p[type] === name);
    for (const teacher of DATA.teachers.filter(t => ok('teacher', t, e.teacher)))
      for (const room of DATA.rooms.filter(r => isLab(r) === isLab(e.room) && ok('room', r, e.room)))
        out.push({slot, teacher, room,
          cost: (same ? 0 : 10) + (teacher !== e.teacher) + (room !== e.room)});
  }
  return out.sort((a, b) => a.cost - b.cost);
}

// Try every combination: fewest unfixed classes first, then fewest changes
function repair(tt, blocks) {
  const hit = e => !e.unfixed && (blocked(blocks,'teacher',e.teacher,e.slot) || blocked(blocks,'room',e.room,e.slot));
  const affected = tt.filter(hit);
  let best;
  (function search(i, placed, cost, picks) {
    if (best && cost >= best.cost) return;
    if (i === affected.length) { best = {cost, placed, picks}; return; }
    const e = affected[i];
    for (const c of candidates(e, placed, blocks))
      search(i+1, [...placed, {...e, slot:c.slot, teacher:c.teacher, room:c.room, changed:true}], cost + c.cost, [...picks, c]);
    search(i+1, [...placed, {...e, unfixed:true}], cost + 1000, [...picks, null]);
  })(0, tt.filter(e => !hit(e)), 0, []);

  const changes = affected.map((e, i) => {
    const c = best.picks[i], head = `${e.cls} ${e.subject} (${label(e.slot)})`;
    const cause = [['teacher',e.teacher],['room',e.room]].filter(([t,n]) => blocked(blocks,t,n,e.slot)).map(x => x[1]).join(' and ');
    const earlier = e.changed ? 'The earlier fix no longer works. ' : '';
    if (!c) return {id:e.id, ok:false, head,
      why: `${earlier}${cause} unavailable. No free ${isLab(e.room)?'lab':'classroom'} and teacher combination exists in this or any later period.`,
      notice: `${head}: cannot be held as scheduled (${cause} unavailable). Please wait for an update.`};
    const parts = [], why = [`${cause} unavailable.`];
    if (c.slot !== e.slot) {
      parts.push(`moved to ${label(c.slot)}`);
      why.push(`No fix works at ${label(e.slot)}, and ${e.cls} has no lecture at ${label(c.slot)}.`);
    }
    if (c.teacher !== e.teacher) { parts.push(`teacher ${c.teacher}`); why.push(`${c.teacher} is free at ${label(c.slot)}.`); }
    if (c.room !== e.room) { parts.push(`room ${c.room}`); why.push(`${c.room} is free at ${label(c.slot)}${isLab(c.room)?' and is a lab':''}.`); }
    if (c.slot !== e.slot && c.teacher === e.teacher) why.push(`${c.teacher} can take it then.`);
    return {id:e.id, ok:true, head, why: earlier + why.join(' '),
      notice: `${head}: ${parts.join(', ')}. Now ${label(c.slot)}, ${c.teacher}, ${c.room}.`};
  });
  const timetable = best.placed.sort((a, b) => a.id - b.id);
  return {timetable, changes, problems: verify(timetable, blocks)};
}
if (typeof module !== 'undefined') module.exports = {DATA, SLOTS, repair, verify};
