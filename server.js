const express = require('express');
const {DATA, SLOTS, repair, verify} = require('./public/engine.js');
const {DatabaseSync} = require('node:sqlite');
try { process.loadEnvFile(); } catch {}
const app = express();
app.use(express.json({limit:'10kb'}));
app.use(express.static(__dirname + '/public'));

const prompt = msg => `Extract timetable disruptions from a coordinator's message.
Teachers: ${DATA.teachers}. Rooms: ${DATA.rooms}. College day is 10:00 to 13:00 (24-hour; "1" means 13).
Return JSON only: {"items":[{"type":"teacher"|"room","name":"exact name from list","from":10,"to":13}],"clarification":""}
"after/post/from 11" means from 11. "today" means 10 to 13. A broken lab's PCs make that room unavailable.
If the person/room is unclear or not listed, or the message is not a disruption, return no items and put one short question in clarification. Never guess.
Message: ${JSON.stringify(msg)}`;

app.post('/api/parse', async (req, res) => {
  const msg = String(req.body.message || '').slice(0, 500);
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method:'POST',
      headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
      body: JSON.stringify({contents:[{parts:[{text:prompt(msg)}]}], generationConfig:{responseMimeType:'application/json'}}),
      signal: AbortSignal.timeout(20000)
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error?.message || r.status);
    const out = JSON.parse(data.candidates[0].content.parts[0].text);
    const items = out.items || [];
    if (out.clarification || !valid(items))
      return res.json({clarification: out.clarification || 'Which teacher or room is unavailable, and from what time?'});
    res.json({items});
  } catch (e) {
    console.error(e);
    res.status(502).json({error:'Gemini could not be reached. Check the API key and model, then try again.'});
  }
});
// Each row is a full snapshot: the last row is "now", deleting it is undo
const db = new DatabaseSync(process.env.DB_FILE || __dirname + '/classrescue.db');
db.exec('CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, message TEXT, state TEXT)');
const rows = () => db.prepare('SELECT * FROM log ORDER BY id DESC').all();
const current = () => {
  const r = rows();
  return {...(r[0] ? JSON.parse(r[0].state) : {tt: DATA.timetable, blocks: [], changes: [], notices: {}}),
    version: r[0]?.id || 0, history: r.map(x => ({at: x.at, message: x.message})),
    base: DATA.timetable, teachers: DATA.teachers, rooms: DATA.rooms};
};
const save = (message, {tt, blocks, changes, notices}) => db.prepare('INSERT INTO log (at, message, state) VALUES (?,?,?)')
  .run(new Date().toISOString(), String(message).slice(0, 300), JSON.stringify({tt, blocks, changes, notices}));
function valid(items) {
  return Array.isArray(items) && items.length > 0 && items.every(i => i &&
    (i.type === 'teacher' ? DATA.teachers : i.type === 'room' ? DATA.rooms : []).includes(i.name) &&
    Number.isInteger(i.from) && Number.isInteger(i.to) && i.from < i.to);
}
const fail = (res, code, error) => res.status(code).json({error});

app.get('/api/state', (req, res) => res.json(current()));
// preview computes a proposal; apply recomputes it on the server and saves it
app.post(['/api/preview', '/api/apply'], (req, res) => {
  const {items, version, message = ''} = req.body, s = current();
  if (!valid(items)) return fail(res, 400, 'Invalid disruption.');
  if (version !== s.version) return fail(res, 409, 'The timetable changed. Send your message again.');
  const blocks = [...s.blocks, ...items], result = repair(s.tt, blocks);
  if (result.problems.length) return fail(res, 409, result.problems.join('; '));
  if (req.path === '/api/preview') return res.json(result);
  const notices = {...s.notices};
  result.changes.forEach(c => notices[c.id] = c.notice);
  save(message, {tt: result.timetable, blocks, changes: [...s.changes, ...result.changes], notices});
  res.json(current());
});
app.post('/api/undo', (req, res) => { db.exec('DELETE FROM log WHERE id = (SELECT MAX(id) FROM log)'); res.json(current()); });
app.post('/api/reset', (req, res) => { db.exec('DELETE FROM log'); res.json(current()); });
app.post('/api/class', (req, res) => {
  const s = current(), {remove, slot, cls, subject, teacher, room} = req.body;
  if (s.blocks.length) return fail(res, 409, 'Reset the day before editing the timetable.');
  let tt;
  if (remove) tt = s.tt.filter(e => e.id !== remove);
  else {
    const text = v => typeof v === 'string' && /^[\w .+-]{1,30}$/.test(v.trim());
    if (!SLOTS.includes(slot) || !text(cls) || !text(subject) || !DATA.teachers.includes(teacher) || !DATA.rooms.includes(room))
      return fail(res, 400, 'Fill in every field (letters and numbers only).');
    if (subject.includes('Lab') !== room.startsWith('Lab')) return fail(res, 409, 'Lab subjects need a lab; lectures need a classroom.');
    tt = [...s.tt, {id: Math.max(0, ...s.tt.map(e => e.id)) + 1, slot, cls: cls.trim(), subject: subject.trim(), teacher, room}];
    const problems = verify(tt, []);
    if (problems.length) return fail(res, 409, problems.join('; '));
  }
  save(remove ? 'Removed a class' : `Added ${cls} ${subject}`, {...s, tt});
  res.json(current());
});
if (require.main === module) app.listen(process.env.PORT || 3000, () => console.log('ClassRescue on http://localhost:' + (process.env.PORT || 3000)));
module.exports = app;
