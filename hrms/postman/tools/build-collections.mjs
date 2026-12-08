// Builds the Postman collections for the modules added after the Manager module.
// Run from the repository root:  node postman/tools/build-collections.mjs
// Each collection signs in as ADMIN, HR, MANAGER and EMPLOYEE (fill the *Password collection variables first, the same
// test logins as backend/.env) and then checks reads, writes, validation, 403s, team scope and that saved data reads back.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import everyday from './everyday.mjs';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = { ADMIN: 'adminToken', HR: 'hrToken', MANAGER: 'managerToken', EMPLOYEE: 'employeeToken', NONE: 'noSuchToken' };

/** One request. tests: lines of JavaScript run after the response (pm.* API). */
const RAW = '__raw__'; // put in tests: the answer is a file, not JSON
function R(name, role, method, url, body, tests = [], pre = []) {
  const form = body && body.__form;
  const headers = form ? [] : [{ key: 'Content-Type', value: 'application/json' }];
  if (role) headers.push({ key: 'Authorization', value: `Bearer {{${TOKEN[role]}}}` });
  const [p, qs] = url.split('?');
  const item = {
    name: role ? `[${role}] ${name}` : name,
    event: [{ listen: 'test', script: { type: 'text/javascript', exec: [...(tests.includes(RAW) ? [] : ['pm.test("Answer is JSON", () => pm.expect(pm.response.headers.get("Content-Type") || "").to.include("application/json"));']), ...tests.filter(x => x !== RAW)] } }],
    request: {
      method, header: headers,
      url: { raw: `{{baseUrl}}${url}`, host: ['{{baseUrl}}'], path: p.split('/').filter(Boolean), ...(qs ? { query: qs.split('&').map(kv => { const [key, value = ''] = kv.split('='); return { key, value }; }) } : {}) },
      ...(form ? { body: { mode: 'formdata', formdata: form.map(([key, value, file]) => file ? { key, type: 'file', src: value } : { key, value, type: 'text' }) } }
        : body !== undefined ? { body: { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } } } : {}),
    },
  };
  if (pre.length) item.event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: pre } });
  return item;
}
const st = code => `pm.test("Status is ${code}", () => pm.response.to.have.status(${code}));`;
const set = (k, expr) => `pm.collectionVariables.set("${k}", ${expr});`;
const t = (label, expr) => `pm.test(${JSON.stringify(label)}, () => { const j = pm.response.json(); pm.expect(${expr}).to.be.true; });`;

function signIn() {
  return {
    name: '0. Sign in and find test people',
    item: [
      ...Object.entries(TOKEN).filter(([role]) => role !== 'NONE').map(([role, tok]) => R(`Sign in as ${role}`, null, 'POST', '/api/auth/login', { email: `{{${role.toLowerCase()}Email}}`, password: `{{${role.toLowerCase()}Password}}` }, [st(200), set(tok, 'pm.response.json().token')])),
      R('Who am I (employee)', 'EMPLOYEE', 'GET', '/api/employees/me', undefined, [st(200), 'const e = pm.response.json().employee;', set('empId', 'e.id'), set('empName', 'e.name'), set('empDept', 'e.dep'), set('empOffice', 'e.loc')]),
      R('Who am I (manager)', 'MANAGER', 'GET', '/api/employees/me', undefined, [st(200), set('mgrId', 'pm.response.json().employee.id')]),
      R('My team (manager)', 'MANAGER', 'GET', '/api/manager/team?limit=100', undefined, [st(200),
        'const team = pm.response.json().items.map(x => x.employeeId);', set('teamIds', 'JSON.stringify(team)'),
        set('teamMemberId', 'team.find(x => x !== pm.collectionVariables.get("empId")) || team[0]')]),
      R('Everyone (HR) → someone outside the manager\'s team', 'HR', 'GET', '/api/employees?limit=100', undefined, [st(200),
        'const team = JSON.parse(pm.collectionVariables.get("teamIds")).concat([pm.collectionVariables.get("mgrId")]);',
        'const out = pm.response.json().employees.find(e => !team.includes(e.id) && e.st !== "Exited");',
        'pm.test("Found an employee outside the team", () => pm.expect(out).to.be.ok);', set('outsiderId', 'out.id')], [
        // dates in the server's local time
        'const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");',
        'const now = new Date(); const add = n => { const d = new Date(now); d.setDate(d.getDate() + n); return iso(d); };',
        set('today', 'iso(now)'), set('tomorrow', 'add(1)'), set('in3', 'add(3)'), set('in40', 'add(40)'), set('in70', 'add(70)'), set('past2', 'add(-2)'),
        'let opt = new Date(now); opt.setDate(opt.getDate() + 20); while (opt.getDay() === 0) opt.setDate(opt.getDate() + 1);', set('optDate', 'iso(opt)'),
        'let fx = new Date(now); fx.setDate(fx.getDate() + 25); while (fx.getDay() === 0) fx.setDate(fx.getDate() + 1);', set('fixDate', 'iso(fx)'),
        set('stamp', 'String(Date.now()).slice(-6)'),
      ]),
    ],
  };
}

const vars = extra => [
  { key: 'baseUrl', value: 'http://localhost:5000' },
  ...['admin', 'hr', 'manager', 'employee'].flatMap(r => [{ key: `${r}Email`, value: `${r}@buvvas.com` }, { key: `${r}Password`, value: '' }, { key: `${r}Token`, value: '' }]),
  ...extra.map(key => ({ key, value: '' })),
];

/* ───────────── Shifts and Holidays ───────────── */
function shiftsHolidays() {
  const shifts = {
    name: '1. Shifts',
    item: [
      ...['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'].map(r => R('List shifts', r, 'GET', '/api/shifts', undefined, [st(200), t('Has shifts with timings', 'j.items.length > 0 && j.items.every(s => /^\\d\\d:\\d\\d$/.test(s.start))')])),
      R('Create shift → 403', 'EMPLOYEE', 'POST', '/api/shifts', { name: 'Not allowed', start: '09:00', end: '18:00' }, [st(403)]),
      R('Create shift → 403', 'MANAGER', 'POST', '/api/shifts', { name: 'Not allowed', start: '09:00', end: '18:00' }, [st(403)]),
      R('Create shift with the same start and end → 400', 'HR', 'POST', '/api/shifts', { name: 'QA invalid', start: '09:00', end: '09:00' }, [st(400), t('Field error on end', 'j.errors.some(e => e.field === "end")')]),
      R('Create shift', 'HR', 'POST', '/api/shifts', { name: 'QA Night {{stamp}}', start: '21:00', end: '06:00', days: 'Mon–Fri', grace: 5, color: 'pink' }, [st(201), set('qaShift', 'pm.response.json().item.id'), t('Saved as sent', 'j.item.start === "21:00" && j.item.days === "Mon–Fri"')]),
      R('Create shift with a name in use → 400', 'ADMIN', 'POST', '/api/shifts', { name: 'QA Night {{stamp}}', start: '20:00', end: '05:00' }, [st(400)]),
      R('Edit shift → 403', 'MANAGER', 'PUT', '/api/shifts/{{qaShift}}', { grace: 30 }, [st(403)]),
      R('Edit shift', 'ADMIN', 'PUT', '/api/shifts/{{qaShift}}', { grace: 15 }, [st(200), t('Grace saved', 'j.item.grace === 15')]),
      R('Edit reads back from MongoDB', 'EMPLOYEE', 'GET', '/api/shifts', undefined, [st(200), t('New shift visible with grace 15', 'j.items.some(s => s.id === pm.collectionVariables.get("qaShift") && s.grace === 15)')]),
      R('Roster (week)', 'HR', 'GET', '/api/shifts/roster?from={{today}}&to={{in3}}', undefined, [st(200), t('Several people, 4 days each', 'j.items.length > 1 && j.items.every(e => e.days.length === 4)')]),
      R('Roster: employee sees only themselves', 'EMPLOYEE', 'GET', '/api/shifts/roster', undefined, [st(200), t('Only own row', 'j.items.length === 1 && j.items[0].employeeId === pm.collectionVariables.get("empId")')]),
      R('Roster: manager sees only self and team', 'MANAGER', 'GET', '/api/shifts/roster', undefined, [st(200),
        'const ok = JSON.parse(pm.collectionVariables.get("teamIds")).concat([pm.collectionVariables.get("mgrId")]);',
        t('No one outside the reporting tree', 'j.items.every(e => ok.includes(e.employeeId)) && !j.items.some(e => e.employeeId === pm.collectionVariables.get("outsiderId"))')]),
      R('Roster: search', 'HR', 'GET', '/api/shifts/roster?q={{empName}}', undefined, [st(200), t('Finds the employee', 'j.items.some(e => e.employeeId === pm.collectionVariables.get("empId"))')]),
      R('Roster: pagination', 'HR', 'GET', '/api/shifts/roster?limit=2&page=1', undefined, [st(200), t('Two rows, total above two', 'j.items.length === 2 && j.pagination.total > 2 && j.pagination.pages > 1')]),
      R('Roster longer than 62 days → 400', 'HR', 'GET', '/api/shifts/roster?from={{today}}&to={{in70}}', undefined, [st(400)]),
      R('Assign → 403', 'EMPLOYEE', 'POST', '/api/shifts/assign', { employeeId: '{{empId}}', shiftId: '{{qaShift}}' }, [st(403)]),
      R('Assign → 403', 'MANAGER', 'POST', '/api/shifts/assign', { employeeId: '{{teamMemberId}}', shiftId: '{{qaShift}}' }, [st(403)]),
      R('Employee\'s shift before the test', 'EMPLOYEE', 'GET', '/api/shifts/history/{{empId}}', undefined, [st(200), set('empOrigShift', 'pm.response.json().currentShiftId')]),
      R('Assign the employee to the new shift from today', 'HR', 'POST', '/api/shifts/assign', { employeeId: '{{empId}}', shiftId: '{{qaShift}}', reason: 'Postman test' }, [st(200), t('Changed', 'j.changed === true')]),
      R('Same assignment again changes nothing (repeatable)', 'HR', 'POST', '/api/shifts/assign', { employeeId: '{{empId}}', shiftId: '{{qaShift}}' }, [st(200), t('Not changed again', 'j.changed === false')]),
      R('Roster shows the new shift today (Mon–Fri shift: weekend is off)', 'EMPLOYEE', 'GET', '/api/shifts/roster?from={{today}}&to={{today}}', undefined, [st(200), t('Shift is the new one', 'j.items[0].shiftId === pm.collectionVariables.get("qaShift")')]),
      R('Own shift history', 'EMPLOYEE', 'GET', '/api/shifts/history/{{empId}}', undefined, [st(200), t('History has the change and a baseline', 'j.assignments.some(a => a.shiftId === pm.collectionVariables.get("qaShift")) && j.assignments.some(a => a.source === "Baseline")')]),
      R('History of someone else → 403', 'EMPLOYEE', 'GET', '/api/shifts/history/{{outsiderId}}', undefined, [st(403)]),
      R('History outside the team → 403', 'MANAGER', 'GET', '/api/shifts/history/{{outsiderId}}', undefined, [st(403)]),
      R('History of a team member', 'MANAGER', 'GET', '/api/shifts/history/{{teamMemberId}}', undefined, [st(200)]),
      R('Retiring a shift people work → 409', 'HR', 'PUT', '/api/shifts/{{qaShift}}', { active: false }, [st(409)]),
      R('Team assignment: unknown department → 404', 'HR', 'POST', '/api/shifts/assign-team', { department: 'No Such Team', shiftId: 'S1' }, [st(404)]),
      R('Team assignment → 403', 'EMPLOYEE', 'POST', '/api/shifts/assign-team', { department: 'Sales', shiftId: 'S1' }, [st(403)]),
      R('Team assignment: missing fields → 400', 'HR', 'POST', '/api/shifts/assign-team', {}, [st(400)]),
    ],
  };
  const requests = {
    name: '2. Shift change requests',
    item: [
      R('Put the employee back on the usual shift today', 'HR', 'POST', '/api/shifts/assign', { employeeId: '{{empId}}', shiftId: '{{empOrigShift}}', reason: 'Postman test: restore' }, [st(200)]),
      R('Request a change (employee, for themselves)', 'EMPLOYEE', 'POST', '/api/shifts/change-requests', { shiftId: '{{qaShift}}', from: '{{tomorrow}}', reason: 'Postman test: night desk from tomorrow' }, [st(201), set('req1', 'pm.response.json().id')]),
      R('Same date again → 409', 'EMPLOYEE', 'POST', '/api/shifts/change-requests', { shiftId: '{{qaShift}}', from: '{{tomorrow}}', reason: 'duplicate' }, [st(409)]),
      R('For someone else → 403', 'EMPLOYEE', 'POST', '/api/shifts/change-requests', { employeeId: '{{outsiderId}}', shiftId: 'S1', from: '{{tomorrow}}', reason: 'not mine' }, [st(403)]),
      R('In the past → 400', 'EMPLOYEE', 'POST', '/api/shifts/change-requests', { shiftId: 'S1', from: '{{past2}}', reason: 'past' }, [st(400)]),
      R('Manager for someone outside the team → 403', 'MANAGER', 'POST', '/api/shifts/change-requests', { employeeId: '{{outsiderId}}', shiftId: '{{qaShift}}', from: '{{tomorrow}}', reason: 'not my team' }, [st(403)]),
      R('Manager for a team member', 'MANAGER', 'POST', '/api/shifts/change-requests', { employeeId: '{{teamMemberId}}', shiftId: '{{qaShift}}', from: '{{in3}}', reason: 'Postman test: cover the night desk' }, [st(201), set('req2', 'pm.response.json().id')]),
      R('Employee sees only their own requests', 'EMPLOYEE', 'GET', '/api/shifts/change-requests', undefined, [st(200), t('Own requests only', 'j.items.length > 0 && j.items.every(r => r.employeeId === pm.collectionVariables.get("empId"))')]),
      R('Filter by status', 'HR', 'GET', '/api/shifts/change-requests?status=Pending', undefined, [st(200), t('Only pending', 'j.items.every(r => r.status === "Pending")')]),
      R('Approve → 403', 'EMPLOYEE', 'POST', '/api/shifts/change-requests/{{req1}}/approve', {}, [st(403)]),
      R('Approve → 403', 'MANAGER', 'POST', '/api/shifts/change-requests/{{req1}}/approve', {}, [st(403)]),
      R('Approve', 'HR', 'POST', '/api/shifts/change-requests/{{req1}}/approve', { comment: 'OK' }, [st(200)]),
      R('Approve again → 409', 'ADMIN', 'POST', '/api/shifts/change-requests/{{req1}}/approve', {}, [st(409)]),
      R('Approved change is in the roster tomorrow', 'EMPLOYEE', 'GET', '/api/shifts/roster?from={{tomorrow}}&to={{tomorrow}}', undefined, [st(200), t('On the requested shift', 'j.items[0].days[0].shiftId === pm.collectionVariables.get("qaShift")')]),
      R('Reject without a reason → 400', 'HR', 'POST', '/api/shifts/change-requests/{{req2}}/reject', {}, [st(400)]),
      R('Reject', 'HR', 'POST', '/api/shifts/change-requests/{{req2}}/reject', { reason: 'Postman test: not needed' }, [st(200)]),
      R('Another request to cancel', 'EMPLOYEE', 'POST', '/api/shifts/change-requests', { shiftId: '{{empOrigShift}}', from: '{{in40}}', reason: 'Postman test: to cancel' }, [st(201), set('req3', 'pm.response.json().id')]),
      R('Cancel someone else\'s request → 403', 'MANAGER', 'POST', '/api/shifts/change-requests/{{req3}}/cancel', {}, [st(403)]),
      R('Cancel own request', 'EMPLOYEE', 'POST', '/api/shifts/change-requests/{{req3}}/cancel', {}, [st(200)]),
      R('Status after cancel reads back', 'EMPLOYEE', 'GET', '/api/shifts/change-requests', undefined, [st(200), t('Cancelled', 'j.items.find(r => r.id === pm.collectionVariables.get("req3")).status === "Cancelled"')]),
      R('Put the employee back on the usual shift from tomorrow', 'HR', 'POST', '/api/shifts/assign', { employeeId: '{{empId}}', shiftId: '{{empOrigShift}}', from: '{{tomorrow}}', reason: 'Postman test: restore' }, [st(200)]),
      R('Roster: usual shift again from tomorrow', 'EMPLOYEE', 'GET', '/api/shifts/roster?from={{today}}&to={{tomorrow}}', undefined, [st(200), t('Usual shift both days', 'j.items[0].days.every(d => d.shiftId === pm.collectionVariables.get("empOrigShift"))')]),
      R('Retire the test shift', 'HR', 'PUT', '/api/shifts/{{qaShift}}', { active: false }, [st(200)]),
      R('Retired shift is no longer listed', 'EMPLOYEE', 'GET', '/api/shifts', undefined, [st(200), t('Not listed', '!j.items.some(s => s.id === pm.collectionVariables.get("qaShift"))')]),
    ],
  };
  const holidays = {
    name: '3. Offices and holidays',
    item: [
      R('Offices with their states', 'EMPLOYEE', 'GET', '/api/offices', undefined, [st(200), t('Hyderabad is in Telangana, Visakhapatnam in Andhra Pradesh', 'j.items.some(o => o.name === "Hyderabad" && o.state === "Telangana") && j.items.some(o => o.name === "Visakhapatnam" && o.state === "Andhra Pradesh")')]),
      R('Add office → 403', 'MANAGER', 'POST', '/api/offices', { name: 'QA Office', state: 'Telangana' }, [st(403)]),
      R('Add office with an unknown state → 400', 'HR', 'POST', '/api/offices', { name: 'QA Office {{stamp}}', state: 'Atlantis' }, [st(400)]),
      R('Add office', 'HR', 'POST', '/api/offices', { name: 'QA Office {{stamp}}', state: 'Telangana' }, [st(201)]),
      R('New office is in the employee form lists', 'HR', 'GET', '/api/employees/meta', undefined, [st(200), t('Listed', 'j.masters.offices.includes("QA Office " + pm.collectionVariables.get("stamp"))')]),
      R('Close the test office', 'HR', 'PUT', '/api/offices/QA Office {{stamp}}', { active: false }, [st(200)]),
      R('Closed office left the form lists', 'HR', 'GET', '/api/employees/meta', undefined, [st(200), t('Not listed', '!j.masters.offices.includes("QA Office " + pm.collectionVariables.get("stamp"))')]),
      R('Add holiday → 403', 'EMPLOYEE', 'POST', '/api/holidays', { name: 'X', date: '{{fixDate}}', type: 'Festival', state: 'Telangana' }, [st(403)]),
      R('Add holiday → 403', 'MANAGER', 'POST', '/api/holidays', { name: 'X', date: '{{fixDate}}', type: 'Festival', state: 'Telangana' }, [st(403)]),
      R('Add holiday with missing fields → 400', 'HR', 'POST', '/api/holidays', { name: '' }, [st(400)]),
      R('Add a Telangana festival (with email reminder)', 'HR', 'POST', '/api/holidays', { name: 'QA Festival {{stamp}}', date: '{{fixDate}}', type: 'Festival', state: 'Telangana', description: 'Postman test', notify: true }, [st(201), set('holTg', 'pm.response.json().items[0].id'), t('Says honestly whether anyone was emailed', '/emailed|notified|notify/i.test(j.message)')]),
      R('Same holiday again → 409', 'HR', 'POST', '/api/holidays', { name: 'QA Festival {{stamp}}', date: '{{fixDate}}', type: 'Festival', state: 'Telangana' }, [st(409)]),
      R('National holiday to every state list', 'ADMIN', 'POST', '/api/holidays', { name: 'QA National {{stamp}}', date: '{{fixDate}}', type: 'National', allStates: true }, [st(201), set('holNat', 'JSON.stringify(pm.response.json().items.map(h => h.id))'), t('One per state', 'j.items.length >= 2 && new Set(j.items.map(h => h.state)).size === j.items.length')]),
      R('Andhra Pradesh only holiday', 'HR', 'POST', '/api/holidays', { name: 'QA AP Day {{stamp}}', date: '{{fixDate}}', type: 'State', state: 'Andhra Pradesh' }, [st(201), set('holAp', 'pm.response.json().items[0].id')]),
      R('Telangana holiday for another department only', 'HR', 'POST', '/api/holidays', { name: 'QA Dept Day {{stamp}}', date: '{{fixDate}}', type: 'State', state: 'Telangana', department: 'Management' }, [st(201), set('holDept', 'pm.response.json().items[0].id')]),
      R('Optional holiday in Telangana', 'HR', 'POST', '/api/holidays', { name: 'QA Optional {{stamp}}', date: '{{optDate}}', type: 'Optional', state: 'Telangana' }, [st(201), set('holOpt', 'pm.response.json().items[0].id')]),
      R('HR filter result', 'HR', 'GET', '/api/holidays?state=Andhra Pradesh', undefined, [st(200), t('Only Andhra Pradesh', 'j.items.every(h => h.state === "Andhra Pradesh")')], ['pm.request.url.query.add({ key: "year", value: pm.collectionVariables.get("fixDate").slice(0, 4) });']),
      R('Employee sees their own state\'s list (asking for another state is ignored)', 'EMPLOYEE', 'GET', '/api/holidays?state=Andhra Pradesh', undefined, [st(200),
        t('Own state, Telangana festival in, Andhra Pradesh day out', 'j.items.every(h => h.state === j.myState) && j.items.some(h => h.id === pm.collectionVariables.get("holTg")) === (j.myState === "Telangana") && !j.items.some(h => h.id === pm.collectionVariables.get("holAp"))'),
        t('Holiday for another department hidden', 'pm.collectionVariables.get("empDept") === "Management" || !j.items.some(h => h.id === pm.collectionVariables.get("holDept"))'),
        t('Optional holiday balance shown', 'j.optional && j.optional.total === 2')], ['pm.request.url.query.add({ key: "year", value: pm.collectionVariables.get("fixDate").slice(0, 4) });']),
      R('Edit holiday → 403', 'EMPLOYEE', 'PUT', '/api/holidays/{{holTg}}', { description: 'hack' }, [st(403)]),
      R('Edit holiday', 'HR', 'PUT', '/api/holidays/{{holTg}}', { description: 'Postman test: edited' }, [st(200), t('Saved', 'j.item.description === "Postman test: edited"')]),
      R('Send a reminder', 'HR', 'POST', '/api/holidays/{{holTg}}/notify', {}, [st(200), t('Reports who was and was not emailed', 'typeof j.sent === "number" && typeof j.skipped === "number"')]),
      R('Optional holiday leave on a normal day → 400', 'EMPLOYEE', 'POST', '/api/leaves', { type: 'Optional holiday', from: '{{fixDate}}', to: '{{fixDate}}', reason: 'Postman test' }, [st(400)]),
      R('Apply for the optional holiday', 'EMPLOYEE', 'POST', '/api/leaves', { type: 'Optional holiday', from: '{{optDate}}', to: '{{optDate}}', reason: 'Postman test' }, [st(201), set('optLeave', 'pm.response.json().id')]),
      R('Optional holiday leave in the employee\'s requests', 'EMPLOYEE', 'GET', '/api/leaves/mine', undefined, [st(200), t('Listed as pending', 'j.items.some(l => l.id === pm.collectionVariables.get("optLeave") && l.type === "Optional holiday" && l.status === "Pending")')]),
      R('Cancel the optional holiday leave', 'EMPLOYEE', 'POST', '/api/leaves/{{optLeave}}/cancel', {}, [st(200)]),
      R('Remove holiday → 403', 'MANAGER', 'DELETE', '/api/holidays/{{holTg}}', undefined, [st(403)]),
      ...['holTg', 'holAp', 'holDept', 'holOpt'].map(k => R(`Remove test holiday ${k}`, 'HR', 'DELETE', `/api/holidays/{{${k}}}`, undefined, [st(200)])),
      R('Remove the national test holidays', 'HR', 'DELETE', '/api/holidays/{{nat}}', undefined, [st(200),
        'const left = JSON.parse(pm.collectionVariables.get("holNat")).slice(1); pm.collectionVariables.set("holNat", JSON.stringify(left)); if (left.length) postman.setNextRequest(pm.info.requestName);'],
        ['pm.collectionVariables.set("nat", JSON.parse(pm.collectionVariables.get("holNat"))[0]);']),
      R('Removed holiday is gone', 'HR', 'DELETE', '/api/holidays/{{holTg}}', undefined, [st(404)]),
    ],
  };
  const late = {
    name: '4. Attendance uses the shift (late marking)',
    description: 'A correction with a check-in after shift start + grace is saved as Late when HR applies it. This writes a real attendance row for the test employee two days back.',
    item: [
      R('Raise a correction with a 09:55 check-in', 'EMPLOYEE', 'POST', '/api/attendance/corrections', { date: '{{past2}}', type: 'Wrong time', checkIn: '09:55', checkOut: '18:30', reason: 'Postman test: late marking from the shift' }, [st(201), set('acId', 'pm.response.json().id')]),
      R('Manager approves it', 'MANAGER', 'POST', '/api/manager/attendance/corrections/{{acId}}/approve', { comment: 'OK' }, [st(200)]),
      R('HR applies it', 'HR', 'POST', '/api/attendance/corrections/{{acId}}/apply', { comment: 'OK' }, [st(200)]),
      R('Saved as Late (shift start + grace passed)', 'EMPLOYEE', 'GET', '/api/attendance/mine', undefined, [st(200), t('Late on that day', 'j.items.some(a => a.date === pm.collectionVariables.get("past2") && a.status === "Late" && a.checkIn === "09:55")')], ['pm.request.url.query.add({ key: "month", value: pm.collectionVariables.get("past2").slice(0, 7) });']),
    ],
  };
  return {
    info: { name: 'Buvvas_HRMS_Shifts_Holidays', _postman_id: 'buvvas-hrms-shifts-holidays', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Shifts (definitions, assignment, roster, change requests, history), offices and state holiday lists, optional holiday leave. Fill the four *Password variables, then run the folders in order. Test records are named "QA … " and are removed or retired at the end; shift history rows stay (history is never deleted).' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'qaShift', 'empOrigShift', 'req1', 'req2', 'req3', 'holTg', 'holNat', 'holAp', 'holDept', 'holOpt', 'nat', 'optLeave', 'acId']),
    item: [signIn(), shifts, requests, holidays, late],
  };
}

/* ───────────── Reimbursements ───────────── */
// bills: files in the run's working folder (postman/samples/bills/ has examples; the test runner writes fresh ones each run,
// because the API refuses the same bill twice)
const claimForm = (cat, date, amount, desc, file) => ({ __form: [['category', cat], ['date', date], ['amount', amount], ['description', desc], ...(file ? [['file', file, true]] : [])] });
function claims() {
  const mine = 'j.items.every(c => c.employeeId === pm.collectionVariables.get("empId"))';
  return {
    info: { name: 'Buvvas_HRMS_Reimbursements', _postman_id: 'buvvas-hrms-reimbursements', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Expense claims: submit with a bill, manager step, Finance step (HR/Admin), pay with salary, reject, withdraw, bill download, search, filters, pagination and access checks. Fill the four *Password variables. The bills are files in the working folder (bill-a.pdf, bill-b.pdf, bill-c.png, bill-d.pdf, not-a-bill.pdf); the same bill cannot be claimed twice, so use new files for each run.' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'claimA', 'claimB', 'claimC', 'claimD', 'month', 'lastMonth']),
    item: [signIn(), {
      name: '1. Submit and read',
      item: [
        ...['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'].map(r => R('Categories and limits', r, 'GET', '/api/claims/policy', undefined, [st(200), t('Limits for every category', 'j.limits.Travel === 5000 && j.limits.Medical === 15000')])),
        R('Submit a claim with a bill', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Travel', '{{past2}}', '450', 'Postman test: cab to customer demo', 'bill-a.pdf'), [st(201), set('claimA', 'pm.response.json().id')], [
          'const d = new Date(); const m = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");', set('month', 'm'),
          'const p = new Date(d.getFullYear(), d.getMonth() - 1, 1);', set('lastMonth', 'p.getFullYear() + "-" + String(p.getMonth() + 1).padStart(2, "0")')]),
        R('The same bill again → 409', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Travel', '{{past2}}', '450', 'Postman test: duplicate', 'bill-a.pdf'), [st(409)]),
        R('Above the category limit → 400', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Food', '{{past2}}', '5000', 'Postman test: too much', 'bill-b.pdf'), [st(400), t('Error on amount', 'j.errors.some(e => e.field === "amount")')]),
        R('Expense date in the future → 400', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Travel', '{{tomorrow}}', '100', 'Postman test: future', 'bill-b.pdf'), [st(400), t('Error on date', 'j.errors.some(e => e.field === "date")')]),
        R('No bill → 400', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Travel', '{{past2}}', '100', 'Postman test: no bill'), [st(400), t('Error on file', 'j.errors.some(e => e.field === "file")')]),
        R('A file that is not a PDF/JPG/PNG → 400', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Travel', '{{past2}}', '100', 'Postman test: fake', 'not-a-bill.pdf'), [st(400), t('Error on file', 'j.errors.some(e => e.field === "file")')]),
        R('My claims', 'EMPLOYEE', 'GET', '/api/claims?view=mine', undefined, [st(200), t('Only own claims', mine), t('New claim waits for the manager', 'j.items.some(c => c.id === pm.collectionVariables.get("claimA") && c.status === "Manager approval" && c.canWithdraw && !c.canApprove)')]),
        R('Claim details with history', 'EMPLOYEE', 'GET', '/api/claims/{{claimA}}', undefined, [st(200), t('Saved as sent', 'j.item.amount === 450 && j.item.category === "Travel" && j.item.bill === "bill-a.pdf" && j.item.history.length === 1')]),
        R('Download the bill', 'EMPLOYEE', 'GET', '/api/claims/{{claimA}}/receipt', undefined, [RAW, st(200), 'pm.test("A PDF", () => pm.expect(pm.response.headers.get("Content-Type")).to.include("application/pdf"));']),
        R('Everyone\'s claims → 403', 'EMPLOYEE', 'GET', '/api/claims?view=all', undefined, [st(403)]),
        R('Approve own claim → 403', 'EMPLOYEE', 'POST', '/api/claims/{{claimA}}/approve', {}, [st(403)]),
        R('Manager submits their own claim', 'MANAGER', 'POST', '/api/claims', claimForm('Client meals', '{{past2}}', '1200', 'Postman test: lunch with dealer', 'bill-b.pdf'), [st(201), set('claimB', 'pm.response.json().id')]),
        R('Another employee\'s claim is hidden → 404', 'EMPLOYEE', 'GET', '/api/claims/{{claimB}}', undefined, [st(404)]),
        R('Another employee\'s bill is hidden → 404', 'EMPLOYEE', 'GET', '/api/claims/{{claimB}}/receipt', undefined, [st(404)]),
      ],
    }, {
      name: '2. Approve, pay, reject, withdraw',
      item: [
        R('Waiting for the manager', 'MANAGER', 'GET', '/api/claims?view=approve', undefined, [st(200), t('Team claim listed, own claim not', 'j.items.some(c => c.id === pm.collectionVariables.get("claimA")) && !j.items.some(c => c.id === pm.collectionVariables.get("claimB"))')]),
        R('Approve own claim → 403', 'MANAGER', 'POST', '/api/claims/{{claimB}}/approve', {}, [st(403)]),
        R('Manager approves the team claim', 'MANAGER', 'POST', '/api/claims/{{claimA}}/approve', { comment: 'OK' }, [st(200)]),
        R('Now with Finance', 'EMPLOYEE', 'GET', '/api/claims/{{claimA}}', undefined, [st(200), t('Finance approval', 'j.item.status === "Finance approval" && j.item.history.length === 2')]),
        R('Approve again → 403 (not waiting for the manager)', 'MANAGER', 'POST', '/api/claims/{{claimA}}/approve', {}, [st(403)]),
        R('Withdraw someone else\'s claim → 403', 'MANAGER', 'POST', '/api/claims/{{claimA}}/withdraw', {}, [st(403)]),
        R('Waiting for Finance', 'HR', 'GET', '/api/claims?view=approve', undefined, [st(200), t('Listed', 'j.items.some(c => c.id === pm.collectionVariables.get("claimA") && c.canApprove)')]),
        R('Finance approves', 'HR', 'POST', '/api/claims/{{claimA}}/approve', {}, [st(200)]),
        R('Withdraw an approved claim → 409', 'EMPLOYEE', 'POST', '/api/claims/{{claimA}}/withdraw', {}, [st(409)]),
        R('Pay → 403', 'MANAGER', 'POST', '/api/claims/{{claimA}}/pay', {}, [st(403)]),
        R('Pay → 403', 'EMPLOYEE', 'POST', '/api/claims/{{claimA}}/pay', {}, [st(403)]),
        R('Pay into a past month → 400', 'HR', 'POST', '/api/claims/{{claimA}}/pay', { month: '{{lastMonth}}' }, [st(400)]),
        R('Pay with this month\'s salary', 'HR', 'POST', '/api/claims/{{claimA}}/pay', {}, [st(200)]),
        R('Pay again → 409', 'ADMIN', 'POST', '/api/claims/{{claimA}}/pay', {}, [st(409)]),
        R('Paid, with the month and full history', 'EMPLOYEE', 'GET', '/api/claims/{{claimA}}', undefined, [st(200), t('Paid this month', 'j.item.status === "Paid" && j.item.payrollMonth === pm.collectionVariables.get("month") && j.item.history.length === 4')]),
        R('Reject without a reason → 400', 'HR', 'POST', '/api/claims/{{claimB}}/reject', {}, [st(400)]),
        R('Reject the manager\'s claim', 'HR', 'POST', '/api/claims/{{claimB}}/reject', { reason: 'Postman test: bill is not itemised' }, [st(200)]),
        R('Reason shown to the manager', 'MANAGER', 'GET', '/api/claims?view=mine', undefined, [st(200), t('Rejected with the reason', 'j.items.some(c => c.id === pm.collectionVariables.get("claimB") && c.status === "Rejected" && /itemised/.test(c.rejectReason))')]),
        R('Submit a claim to withdraw', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Fuel', '{{past2}}', '300', 'Postman test: to withdraw', 'bill-c.png'), [st(201), set('claimC', 'pm.response.json().id')]),
        R('Withdraw it', 'EMPLOYEE', 'POST', '/api/claims/{{claimC}}/withdraw', {}, [st(200)]),
        R('Withdraw again → 409', 'EMPLOYEE', 'POST', '/api/claims/{{claimC}}/withdraw', {}, [st(409)]),
        R('Submit a claim for Admin', 'EMPLOYEE', 'POST', '/api/claims', claimForm('Learning', '{{past2}}', '2500', 'Postman test: course fee', 'bill-d.pdf'), [st(201), set('claimD', 'pm.response.json().id')]),
        R('Admin approves the first step: fully approved', 'ADMIN', 'POST', '/api/claims/{{claimD}}/approve', {}, [st(200)]),
        R('Approved, waiting for payment', 'HR', 'GET', '/api/claims/{{claimD}}', undefined, [st(200), t('Approved and payable', 'j.item.status === "Approved" && j.item.canPay')]),
      ],
    }, {
      name: '3. Search, filters, pagination, scope',
      item: [
        R('Search by claim ID', 'HR', 'GET', '/api/claims?view=all&q={{claimA}}', undefined, [st(200), t('Found', 'j.items.length === 1 && j.items[0].id === pm.collectionVariables.get("claimA")')]),
        R('Search by employee name', 'HR', 'GET', '/api/claims?view=all&q={{empName}}', undefined, [st(200), t('Their claims', 'j.items.length >= 3 && j.items.every(c => c.employeeId === pm.collectionVariables.get("empId"))')]),
        R('Filter by status', 'HR', 'GET', '/api/claims?view=all&status=Withdrawn', undefined, [st(200), t('Only withdrawn', 'j.items.length > 0 && j.items.every(c => c.status === "Withdrawn")')]),
        R('Filter by category', 'ADMIN', 'GET', '/api/claims?view=all&category=Learning', undefined, [st(200), t('Only Learning', 'j.items.length > 0 && j.items.every(c => c.category === "Learning")')]),
        R('Pagination', 'HR', 'GET', '/api/claims?view=all&limit=2&page=1', undefined, [st(200), t('Two per page', 'j.items.length === 2 && j.pagination.total >= 4 && j.pagination.pages >= 2')]),
        R('Sort by amount', 'HR', 'GET', '/api/claims?view=all&sort=amount', undefined, [st(200), t('Largest first', 'j.items.every((c, i) => !i || j.items[i - 1].amount >= c.amount)')]),
        R('Manager sees only their team and themselves', 'MANAGER', 'GET', '/api/claims?view=all', undefined, [st(200),
          'const ok = JSON.parse(pm.collectionVariables.get("teamIds")).concat([pm.collectionVariables.get("mgrId")]);', t('Nobody outside the reporting tree', 'j.items.length > 0 && j.items.every(c => ok.includes(c.employeeId))')]),
        R('Employee sees only their own', 'EMPLOYEE', 'GET', '/api/claims?view=mine&limit=100', undefined, [st(200), t('Own only', mine)]),
        R('Nothing waits for an employee', 'EMPLOYEE', 'GET', '/api/claims?view=approve', undefined, [st(200), t('Empty', 'j.items.length === 0')]),
        R('Unknown claim → 404', 'HR', 'GET', '/api/claims/EXP-999999', undefined, [st(404)]),
        R('Invalid token → 401', 'NONE', 'GET', '/api/claims?view=mine', undefined, [st(401)]),
      ],
    }],
  };
}

/* ───────────── Announcements ───────────── */
function announcements() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  return {
    info: { name: 'Buvvas_HRMS_Announcements', _postman_id: 'buvvas-hrms-announcements', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Announcements: publish, edit, pin, delete (HR/Admin), audience targeting (whole company or one department), mark as read, "seen by" statistics, filters, search, pagination and access checks. Fill the four *Password variables. Test announcements are titled "QA …" and are deleted at the end.' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'otherDept', 'ann1', 'ann2', 'ann3']),
    item: [signIn(), {
      name: '1. Publish',
      item: [
        R('Publish → 403', 'EMPLOYEE', 'POST', '/api/announcements', { title: 'No', category: 'General', audience: 'All company', body: 'No' }, [st(403)]),
        R('Publish → 403', 'MANAGER', 'POST', '/api/announcements', { title: 'No', category: 'General', audience: 'All company', body: 'No' }, [st(403)]),
        R('Missing message → 400', 'HR', 'POST', '/api/announcements', { title: 'QA empty', category: 'General', audience: 'All company', body: '' }, [st(400), t('Error on body', 'j.errors.some(e => e.field === "body")')]),
        R('Unknown audience → 400', 'HR', 'POST', '/api/announcements', { title: 'QA bad', category: 'General', audience: 'Nobody Team', body: 'x x x' }, [st(400), t('Error on audience', 'j.errors.some(e => e.field === "audience")')]),
        R('Unknown category → 400', 'HR', 'POST', '/api/announcements', { title: 'QA bad', category: 'Gossip', audience: 'All company', body: 'x x x' }, [st(400)]),
        R('Publish to the whole company (with email)', 'HR', 'POST', '/api/announcements', { title: 'QA Company {{stamp}}', category: 'Policy', audience: 'All company', body: 'Postman test: company-wide', notify: true }, [st(201), set('ann1', 'pm.response.json().id'), t('Says whether anyone was emailed', '/emailed|app/i.test(j.message)')]),
        R('Publish to the employee\'s department', 'ADMIN', 'POST', '/api/announcements', { title: 'QA Dept {{stamp}}', category: 'Event', audience: '{{empDept}}', body: 'Postman test: own department' }, [st(201), set('ann2', 'pm.response.json().id')]),
        R('Publish to another department', 'HR', 'POST', '/api/announcements', { title: 'QA Other {{stamp}}', category: 'General', audience: '{{otherDept}}', body: 'Postman test: other department' }, [st(201), set('ann3', 'pm.response.json().id')],
          [set('otherDept', 'pm.collectionVariables.get("empDept") === "Management" ? "Sales" : "Management"')]),
      ],
    }, {
      name: '2. Audience and reading',
      item: [
        R('Employee sees company and own department only', 'EMPLOYEE', 'GET', '/api/announcements', undefined, [st(200),
          t('Right audiences', `j.items.every(a => a.audience === "All company" || a.audience === ${v('empDept')})`),
          t('Both test announcements in, the other department\'s out', `j.items.some(a => a.id === ${v('ann1')}) && j.items.some(a => a.id === ${v('ann2')}) && !j.items.some(a => a.id === ${v('ann3')})`),
          t('New ones are unread', `j.items.find(a => a.id === ${v('ann1')}).read === false && j.unread >= 2`),
          t('No read counts for an employee', 'j.items.every(a => a.seenBy === undefined)')]),
        R('Another department\'s announcement → 404', 'EMPLOYEE', 'GET', '/api/announcements/{{ann3}}', undefined, [st(404)]),
        R('Asking for another department\'s audience returns nothing', 'EMPLOYEE', 'GET', '/api/announcements?audience={{otherDept}}', undefined, [st(200), t('Empty', 'j.items.length === 0')]),
        R('Mark as read (the other department\'s is ignored)', 'EMPLOYEE', 'POST', '/api/announcements/read', { ids: ['{{ann1}}', '{{ann3}}'] }, [st(200), t('One marked, one ignored', 'j.marked === 1 && j.ignored === 1')]),
        R('Mark again changes nothing', 'EMPLOYEE', 'POST', '/api/announcements/read', { ids: ['{{ann1}}'] }, [st(200), t('Nothing new', 'j.marked === 0')]),
        R('Mark with no IDs → 400', 'EMPLOYEE', 'POST', '/api/announcements/read', { ids: [] }, [st(400)]),
        R('Unread filter', 'EMPLOYEE', 'GET', '/api/announcements?unread=true', undefined, [st(200), t('Read one gone, unread one there', `!j.items.some(a => a.id === ${v('ann1')}) && j.items.some(a => a.id === ${v('ann2')})`)]),
        R('Read state saved', 'EMPLOYEE', 'GET', '/api/announcements/{{ann1}}', undefined, [st(200), t('Read', 'j.item.read === true')]),
        R('Read statistics → 403', 'EMPLOYEE', 'GET', '/api/announcements/{{ann1}}/reads', undefined, [st(403)]),
        R('Read statistics → 403', 'MANAGER', 'GET', '/api/announcements/{{ann1}}/reads', undefined, [st(403)]),
        R('Who has read it', 'HR', 'GET', '/api/announcements/{{ann1}}/reads', undefined, [st(200),
          t('The employee is in Read, not in Not yet', `j.read.some(r => r.employeeId === ${v('empId')}) && !j.notRead.some(r => r.employeeId === ${v('empId')})`),
          t('Counts add up', 'j.seenBy === j.read.length && j.read.length + j.notRead.length === j.audienceSize')]),
        R('HR list carries "seen by"', 'HR', 'GET', '/api/announcements', undefined, [st(200), t('Counts on every item', `j.items.every(a => typeof a.seenBy === "number" && typeof a.audienceSize === "number") && j.items.find(a => a.id === ${v('ann1')}).seenBy >= 1`)]),
        R('HR sees every audience', 'HR', 'GET', '/api/announcements', undefined, [st(200), t('Other department\'s too', `j.items.some(a => a.id === ${v('ann3')})`)]),
        R('Manager sees company and own department only', 'MANAGER', 'GET', '/api/announcements', undefined, [st(200), 'const me = pm.response.json(); pm.test("Every item is company-wide or one department", () => pm.expect(new Set(me.items.filter(a => a.audience !== "All company").map(a => a.audience)).size).to.be.at.most(1));']),
      ],
    }, {
      name: '3. Edit, pin, filters, delete',
      item: [
        R('Edit → 403', 'EMPLOYEE', 'PUT', '/api/announcements/{{ann2}}', { title: 'hack' }, [st(403)]),
        R('Edit', 'HR', 'PUT', '/api/announcements/{{ann2}}', { title: 'QA Dept edited {{stamp}}' }, [st(200)]),
        R('Edit reads back', 'EMPLOYEE', 'GET', '/api/announcements/{{ann2}}', undefined, [st(200), t('New title, marked edited', 'j.item.title.startsWith("QA Dept edited") && j.item.edited === true')]),
        R('Pin → 403', 'MANAGER', 'POST', '/api/announcements/{{ann1}}/pin', { pinned: true }, [st(403)]),
        R('Pin without true/false → 400', 'HR', 'POST', '/api/announcements/{{ann1}}/pin', { pinned: 'yes' }, [st(400)]),
        R('Pin', 'HR', 'POST', '/api/announcements/{{ann1}}/pin', { pinned: true }, [st(200)]),
        R('Pinned comes first', 'EMPLOYEE', 'GET', '/api/announcements', undefined, [st(200), t('Pinned ones lead', 'j.items[0].pinned === true && j.items.findIndex(a => !a.pinned) === -1 || j.items.slice(j.items.findIndex(a => !a.pinned)).every(a => !a.pinned)'), t('Test one is pinned', `j.items.find(a => a.id === ${v('ann1')}).pinned === true`)]),
        R('Unpin', 'HR', 'POST', '/api/announcements/{{ann1}}/pin', { pinned: false }, [st(200)]),
        R('Filter by category', 'HR', 'GET', '/api/announcements?category=Event', undefined, [st(200), t('Only Event', `j.items.length > 0 && j.items.every(a => a.category === "Event")`)]),
        R('Search', 'HR', 'GET', '/api/announcements?q=QA Other {{stamp}}', undefined, [st(200), t('Found', `j.items.length === 1 && j.items[0].id === ${v('ann3')}`)]),
        R('Pagination', 'HR', 'GET', '/api/announcements?limit=2&page=1', undefined, [st(200), t('Two per page', 'j.items.length === 2 && j.pagination.total >= 3')]),
        R('Move to another department', 'HR', 'PUT', '/api/announcements/{{ann2}}', { audience: '{{otherDept}}' }, [st(200)]),
        R('The employee no longer sees it', 'EMPLOYEE', 'GET', '/api/announcements/{{ann2}}', undefined, [st(404)]),
        R('Delete → 403', 'EMPLOYEE', 'DELETE', '/api/announcements/{{ann1}}', undefined, [st(403)]),
        ...['ann1', 'ann2', 'ann3'].map(k => R(`Delete test announcement ${k}`, 'HR', 'DELETE', `/api/announcements/{{${k}}}`, undefined, [st(200)])),
        R('Deleted is gone for everyone', 'EMPLOYEE', 'GET', '/api/announcements', undefined, [st(200), t('Not listed', `!j.items.some(a => [${v('ann1')}, ${v('ann2')}, ${v('ann3')}].includes(a.id))`)]),
        R('Delete again → 404', 'HR', 'DELETE', '/api/announcements/{{ann1}}', undefined, [st(404)]),
      ],
    }],
  };
}

/* ───────────── Helpdesk ───────────── */
function helpdesk() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const ticket = (cat, pri, subj) => ({ category: cat, priority: pri, subject: subj, details: 'Postman test: ' + subj });
  return {
    info: { name: 'Buvvas_HRMS_Helpdesk', _postman_id: 'buvvas-hrms-helpdesk', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Helpdesk: raise, role-based queues (HR team / Admin team), ticket privacy, assignment (HR and Admin users only), status moves allowed per person, comments, service-level dates, filters, search and pagination. Fill the four *Password variables. Test tickets have subjects starting "QA".' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'hrUser', 'adminUser', 'mgrUser', 'tA', 'tB', 'tC']),
    item: [signIn(), {
      name: '1. Raise and see',
      item: [
        R('HR login id', 'HR', 'GET', '/api/auth/me', undefined, [st(200), set('hrUser', 'pm.response.json().user.id')]),
        R('Admin login id', 'ADMIN', 'GET', '/api/auth/me', undefined, [st(200), set('adminUser', 'pm.response.json().user.id')]),
        R('Manager login id', 'MANAGER', 'GET', '/api/auth/me', undefined, [st(200), set('mgrUser', 'pm.response.json().user.id')]),
        ...['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'].map(r => R('Categories and queues', r, 'GET', '/api/helpdesk/categories', undefined, [st(200), t('IT goes to Admin, payroll to HR', 'j.categories.find(c => c.name === "IT support").queue === "ADMIN" && j.categories.find(c => c.name === "Payroll query").queue === "HR" && j.slaDays.High === 1')])),
        R('Unknown category → 400', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets', ticket('Gossip', 'Low', 'QA bad'), [st(400)]),
        R('No details → 400', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets', { category: 'IT support', priority: 'Low', subject: 'QA no details', details: '' }, [st(400), t('Error on details', 'j.errors.some(e => e.field === "details")')]),
        R('Raise a payroll query (HR queue, High)', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets', ticket('Payroll query', 'High', 'QA payslip question {{stamp}}'), [st(201), set('tA', 'pm.response.json().id'), t('Says which team', '/HR team/.test(j.message)')]),
        R('Raise an IT request (Admin queue)', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets', ticket('IT support', 'Low', 'QA laptop slow {{stamp}}'), [st(201), set('tB', 'pm.response.json().id'), t('Says which team', '/Admin team/.test(j.message)')]),
        R('Manager raises a workplace concern', 'MANAGER', 'POST', '/api/helpdesk/tickets', ticket('Workplace concern', 'Medium', 'QA private concern {{stamp}}'), [st(201), set('tC', 'pm.response.json().id')]),
        R('Due date from the service level', 'EMPLOYEE', 'GET', '/api/helpdesk/tickets/{{tA}}', undefined, [st(200), t('High: due tomorrow, unassigned, in the HR queue', `j.item.dueDate === ${v('tomorrow')} && j.item.assignee === "" && j.item.queue === "HR" && j.item.thread.length === 1`)]),
        R('Employee sees only their own', 'EMPLOYEE', 'GET', '/api/helpdesk/tickets', undefined, [st(200), t('Own only', 'j.items.length >= 2 && j.items.every(x => x.mine)')]),
        R('Someone else\'s ticket → 404', 'EMPLOYEE', 'GET', '/api/helpdesk/tickets/{{tC}}', undefined, [st(404)]),
        R('A team member\'s ticket stays private from the manager → 404', 'MANAGER', 'GET', '/api/helpdesk/tickets/{{tA}}', undefined, [st(404)]),
        R('HR sees the HR queue, not the Admin queue', 'HR', 'GET', '/api/helpdesk/tickets', undefined, [st(200), t('HR tickets in, IT ticket out', `j.items.some(x => x.id === ${v('tA')}) && j.items.some(x => x.id === ${v('tC')}) && !j.items.some(x => x.id === ${v('tB')})`)]),
        R('An Admin-queue ticket → 404 for HR', 'HR', 'GET', '/api/helpdesk/tickets/{{tB}}', undefined, [st(404)]),
        R('Admin sees every queue', 'ADMIN', 'GET', '/api/helpdesk/tickets', undefined, [st(200), t('All three', `[${v('tA')}, ${v('tB')}, ${v('tC')}].every(id => j.items.some(x => x.id === id))`)]),
      ],
    }, {
      name: '2. Assign',
      item: [
        R('Assignees → 403', 'MANAGER', 'GET', '/api/helpdesk/assignees?queue=HR', undefined, [st(403)]),
        R('Admin-queue assignees → 403 for HR', 'HR', 'GET', '/api/helpdesk/assignees?queue=ADMIN', undefined, [st(403)]),
        R('HR-queue assignees', 'HR', 'GET', '/api/helpdesk/assignees?queue=HR', undefined, [st(200), t('Only HR and Admin users', `j.items.length > 0 && j.items.every(u => ["HR", "ADMIN"].includes(u.role)) && j.items.some(u => u.id === ${v('hrUser')}) && !j.items.some(u => u.id === ${v('mgrUser')})`)]),
        R('Assign → 403', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/assign', { assigneeId: '{{hrUser}}' }, [st(403)]),
        R('Assign to a manager → 400', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/assign', { assigneeId: '{{mgrUser}}' }, [st(400)]),
        R('Assign to HR', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/assign', { assigneeId: '{{hrUser}}' }, [st(200)]),
        R('Assign an Admin-queue ticket → 404 for HR', 'HR', 'POST', '/api/helpdesk/tickets/{{tB}}/assign', { assigneeId: '{{hrUser}}' }, [st(404)]),
        R('Admin-queue ticket to an HR user → 400', 'ADMIN', 'POST', '/api/helpdesk/tickets/{{tB}}/assign', { assigneeId: '{{hrUser}}' }, [st(400)]),
        R('Admin-queue ticket to Admin', 'ADMIN', 'POST', '/api/helpdesk/tickets/{{tB}}/assign', { assigneeId: '{{adminUser}}' }, [st(200)]),
        R('Assigned to me', 'HR', 'GET', '/api/helpdesk/tickets?scope=assigned', undefined, [st(200), t('Has the ticket', `j.items.some(x => x.id === ${v('tA')}) && j.items.every(x => x.assignedToMe)`)]),
        R('Assignment shows to the employee', 'EMPLOYEE', 'GET', '/api/helpdesk/tickets/{{tA}}', undefined, [st(200), t('Assignee named, history has it', 'j.item.assignee.length > 0 && j.item.history.some(h => /Assigned to/.test(h.action))')]),
      ],
    }, {
      name: '3. Work, comment, close',
      item: [
        R('Raiser cannot start work → 409', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'In progress' }, [st(409)]),
        R('Outsider cannot change status → 404', 'MANAGER', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Resolved' }, [st(404)]),
        R('Unknown status → 400', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Done' }, [st(400)]),
        R('Start work', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'In progress' }, [st(200)]),
        R('Employee comments', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/comments', { text: 'Postman test: any update?' }, [st(200)]),
        R('Comment from someone who cannot see it → 404', 'MANAGER', 'POST', '/api/helpdesk/tickets/{{tA}}/comments', { text: 'hello' }, [st(404)]),
        R('Empty comment → 400', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/comments', { text: ' ' }, [st(400)]),
        R('Resolve with a note', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Resolved', comment: 'Postman test: corrected in the next payslip' }, [st(200)]),
        R('Raiser reopens', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'In progress', comment: 'Postman test: still wrong' }, [st(200)]),
        R('Resolve again', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Resolved' }, [st(200)]),
        R('Raiser closes', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Closed' }, [st(200)]),
        R('No comments on a closed request → 409', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/comments', { text: 'late' }, [st(409)]),
        R('Raiser cannot reopen a closed request → 409', 'EMPLOYEE', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Open' }, [st(409)]),
        R('Conversation and history saved', 'EMPLOYEE', 'GET', '/api/helpdesk/tickets/{{tA}}', undefined, [st(200), t('4 messages, every move in history', 'j.item.status === "Closed" && j.item.thread.length === 4 && j.item.history.filter(h => /Status/.test(h.action)).length === 5')]),
        R('HR reopens a closed request', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Open' }, [st(200)]),
        R('Reopening restarts the service level', 'HR', 'GET', '/api/helpdesk/tickets/{{tA}}', undefined, [st(200), t('Due again from today', `j.item.status === "Open" && j.item.dueDate === ${v('tomorrow')}`)]),
        R('Resolve', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Resolved' }, [st(200)]),
        R('Close', 'HR', 'POST', '/api/helpdesk/tickets/{{tA}}/status', { status: 'Closed' }, [st(200)]),
        R('Admin resolves the IT request', 'ADMIN', 'POST', '/api/helpdesk/tickets/{{tB}}/status', { status: 'Resolved', comment: 'Postman test: replaced the charger' }, [st(200)]),
      ],
    }, {
      name: '4. Search, filters, pagination',
      item: [
        R('Search by ID', 'ADMIN', 'GET', '/api/helpdesk/tickets?q={{tB}}', undefined, [st(200), t('Found', `j.items.length === 1 && j.items[0].id === ${v('tB')}`)]),
        R('Filter by status', 'ADMIN', 'GET', '/api/helpdesk/tickets?status=Closed', undefined, [st(200), t('Only closed', 'j.items.length > 0 && j.items.every(x => x.status === "Closed")')]),
        R('Active filter', 'HR', 'GET', '/api/helpdesk/tickets?status=Active', undefined, [st(200), t('Open or in progress only', 'j.items.every(x => ["Open", "In progress"].includes(x.status))')]),
        R('Filter by priority', 'ADMIN', 'GET', '/api/helpdesk/tickets?priority=Low', undefined, [st(200), t('Only Low', 'j.items.length > 0 && j.items.every(x => x.priority === "Low")')]),
        R('Filter by category', 'HR', 'GET', '/api/helpdesk/tickets?category=Workplace concern', undefined, [st(200), t('Only that category', 'j.items.length > 0 && j.items.every(x => x.category === "Workplace concern")')]),
        R('Raised by me', 'MANAGER', 'GET', '/api/helpdesk/tickets?scope=mine', undefined, [st(200), t('Own only', `j.items.every(x => x.mine) && j.items.some(x => x.id === ${v('tC')})`)]),
        R('Overdue filter', 'ADMIN', 'GET', '/api/helpdesk/tickets?overdue=true', undefined, [st(200), t('Only active and past due', 'j.items.every(x => x.overdue)')]),
        R('Pagination', 'ADMIN', 'GET', '/api/helpdesk/tickets?limit=1&page=2', undefined, [st(200), t('One per page', 'j.items.length === 1 && j.pagination.page === 2 && j.pagination.total >= 3')]),
        R('Unknown ticket → 404', 'ADMIN', 'GET', '/api/helpdesk/tickets/HR-999999', undefined, [st(404)]),
      ],
    }],
  };
}

/* ───────────── Assets ───────────── */
function assets() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const tag = 'QA-LT-{{stamp}}', tag2 = 'QA-PH-{{stamp}}';
  return {
    info: { name: 'Buvvas_HRMS_Assets', _postman_id: 'buvvas-hrms-assets', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Assets: Admin-only inventory (add, edit, assign, return, condition, repaired, retire, history), own assets for everyone, read-only assigned list for HR (exit clearance), asset requests to the Admin team, filters, search and pagination. Fill the four *Password variables. Test assets have tags starting "QA-".' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'reqTicket']),
    item: [signIn(), {
      name: '1. Inventory (Admin only)',
      item: [
        ...['HR', 'MANAGER', 'EMPLOYEE'].map(r => R('Add asset → 403', r, 'POST', '/api/assets', { type: 'Laptop', tag: 'QA-NO', model: 'x', serial: 'x' }, [st(403)])),
        ...['HR', 'MANAGER', 'EMPLOYEE'].map(r => R('Inventory → 403', r, 'GET', '/api/assets', undefined, [st(403)])),
        R('Bad tag → 400', 'ADMIN', 'POST', '/api/assets', { type: 'Laptop', tag: 'no spaces allowed', model: 'Dell', serial: 'S1' }, [st(400), t('Error on tag', 'j.errors.some(e => e.field === "tag")')]),
        R('Add a laptop', 'ADMIN', 'POST', '/api/assets', { type: 'Laptop', tag, model: 'Dell Latitude 5440', serial: 'QA-SN-{{stamp}}-1', condition: 'Good' }, [st(201), t('In stock', 'j.item.status === "In stock"')]),
        R('Add a phone', 'ADMIN', 'POST', '/api/assets', { type: 'Mobile phone', tag: tag2, model: 'Samsung A15', serial: 'QA-SN-{{stamp}}-2', condition: 'Good' }, [st(201)]),
        R('Same tag again → 400', 'ADMIN', 'POST', '/api/assets', { type: 'Laptop', tag, model: 'Dell Vostro', serial: 'QA-SN-{{stamp}}-3' }, [st(400), t('Tag in use', 'j.errors[0].field === "tag"')]),
        R('Same serial again → 400', 'ADMIN', 'POST', '/api/assets', { type: 'Laptop', tag: 'QA-X-{{stamp}}', model: 'Dell Vostro', serial: 'qa-sn-{{stamp}}-1' }, [st(400), t('Serial in use', 'j.errors[0].field === "serial"')]),
        R('Edit → 403', 'HR', 'PUT', `/api/assets/${tag}`, { model: 'x' }, [st(403)]),
        R('Edit', 'ADMIN', 'PUT', `/api/assets/${tag}`, { model: 'Dell Latitude 5450' }, [st(200), t('Saved', 'j.item.model === "Dell Latitude 5450"')]),
        R('Search by tag', 'ADMIN', 'GET', `/api/assets?q=${tag}`, undefined, [st(200), t('Found', 'j.items.length === 1 && j.items[0].model === "Dell Latitude 5450"')]),
        R('Filter by type', 'ADMIN', 'GET', '/api/assets?type=Mobile phone', undefined, [st(200), t('Only phones', 'j.items.length > 0 && j.items.every(a => a.type === "Mobile phone")')]),
        R('Filter by status', 'ADMIN', 'GET', '/api/assets?status=In stock', undefined, [st(200), t('Only in stock', 'j.items.every(a => a.status === "In stock")'), t('Counts by status', 'j.counts["In stock"] >= 2')]),
        R('Pagination', 'ADMIN', 'GET', '/api/assets?limit=1&page=1', undefined, [st(200), t('One per page', 'j.items.length === 1 && j.pagination.total >= 2')]),
      ],
    }, {
      name: '2. Assign, return, repair, retire',
      item: [
        R('Assign → 403', 'HR', 'POST', `/api/assets/${tag}/assign`, { employeeId: '{{empId}}' }, [st(403)]),
        R('Handover date in the future → 400', 'ADMIN', 'POST', `/api/assets/${tag}/assign`, { employeeId: '{{empId}}', since: '{{tomorrow}}' }, [st(400)]),
        R('Assign to the employee', 'ADMIN', 'POST', `/api/assets/${tag}/assign`, { employeeId: '{{empId}}', since: '{{today}}', condition: 'Good' }, [st(200)]),
        R('Assign again → 409', 'ADMIN', 'POST', `/api/assets/${tag}/assign`, { employeeId: '{{teamMemberId}}' }, [st(409)]),
        R('The employee sees it under their assets', 'EMPLOYEE', 'GET', '/api/assets/mine', undefined, [st(200), t('Listed with the holder', `j.items.some(a => a.tag === "QA-LT-" + ${v('stamp')} && a.holderId === ${v('empId')})`)]),
        R('The holder can open it', 'EMPLOYEE', 'GET', `/api/assets/${tag}`, undefined, [st(200)]),
        R('Someone else\'s asset → 404', 'MANAGER', 'GET', `/api/assets/${tag}`, undefined, [st(404)]),
        R('History → 403', 'HR', 'GET', `/api/assets/${tag}/history`, undefined, [st(403)]),
        R('HR: who holds what (read-only, no serials)', 'HR', 'GET', '/api/assets/assigned', undefined, [st(200), t('Listed without serial', `j.items.some(a => a.tag === "QA-LT-" + ${v('stamp')} && a.holderId === ${v('empId')}) && j.items.every(a => a.serial === undefined)`)]),
        ...['MANAGER', 'EMPLOYEE'].map(r => R('Who holds what → 403', r, 'GET', '/api/assets/assigned', undefined, [st(403)])),
        R('Retire while assigned → 409', 'ADMIN', 'POST', `/api/assets/${tag}/retire`, {}, [st(409)]),
        R('Return damaged: goes to repair', 'ADMIN', 'POST', `/api/assets/${tag}/return`, { condition: 'Damaged', note: 'Postman test: cracked screen' }, [st(200), t('Sent for repair', '/repair/.test(j.message)')]),
        R('No longer the employee\'s', 'EMPLOYEE', 'GET', '/api/assets/mine', undefined, [st(200), t('Gone', `!j.items.some(a => a.tag === "QA-LT-" + ${v('stamp')})`)]),
        R('Return again → 409', 'ADMIN', 'POST', `/api/assets/${tag}/return`, { condition: 'Good' }, [st(409)]),
        R('Assign while under repair → 409', 'ADMIN', 'POST', `/api/assets/${tag}/assign`, { employeeId: '{{empId}}' }, [st(409)]),
        R('Repaired', 'ADMIN', 'POST', `/api/assets/${tag}/repaired`, {}, [st(200)]),
        R('Repaired again → 409', 'ADMIN', 'POST', `/api/assets/${tag}/repaired`, {}, [st(409)]),
        R('Condition needs repair while in stock: goes to repair', 'ADMIN', 'POST', `/api/assets/${tag2}/condition`, { condition: 'Needs repair', note: 'Postman test: battery' }, [st(200), t('Sent for repair', '/repair/.test(j.message)')]),
        R('Unknown condition → 400', 'ADMIN', 'POST', `/api/assets/${tag2}/condition`, { condition: 'Broken-ish' }, [st(400)]),
        R('Retire the phone from repair', 'ADMIN', 'POST', `/api/assets/${tag2}/retire`, { note: 'Postman test: not worth fixing' }, [st(200)]),
        R('Retire again → 409', 'ADMIN', 'POST', `/api/assets/${tag2}/retire`, {}, [st(409)]),
        R('Retire the laptop', 'ADMIN', 'POST', `/api/assets/${tag}/retire`, {}, [st(200)]),
        R('Full history kept, oldest last', 'ADMIN', 'GET', `/api/assets/${tag}/history`, undefined, [st(200), t('Every event in order', 'JSON.stringify(j.history.map(h => h.action).reverse()) === JSON.stringify(["Added", "Edited", "Assigned", "Returned", "Repaired", "Retired"])'), t('Return records who and how', 'j.history.find(h => h.action === "Returned").condition === "Damaged" && j.history.find(h => h.action === "Returned").employee.length > 0')]),
        R('Retired assets listed under Retired', 'ADMIN', 'GET', '/api/assets?status=Retired', undefined, [st(200), t('Both test assets', 'j.items.filter(a => a.tag.startsWith("QA-") && a.tag.endsWith(pm.collectionVariables.get("stamp"))).length === 2')]),
      ],
    }, {
      name: '3. Asking for an asset',
      item: [
        R('Ask for an asset (goes to the Admin team)', 'EMPLOYEE', 'POST', '/api/assets/requests', { subject: 'QA need a monitor {{stamp}}', details: 'Postman test: second screen for reports' }, [st(201), set('reqTicket', 'pm.response.json().id'), t('Admin team', '/Admin team/.test(j.message)')]),
        R('Missing details → 400', 'EMPLOYEE', 'POST', '/api/assets/requests', { subject: 'QA x' }, [st(400)]),
        R('Admin sees it as an asset request', 'ADMIN', 'GET', '/api/helpdesk/tickets/{{reqTicket}}', undefined, [st(200), t('Asset request in the Admin queue', 'j.item.category === "Asset request" && j.item.queue === "ADMIN"')]),
        R('HR does not handle it → 404', 'HR', 'GET', '/api/helpdesk/tickets/{{reqTicket}}', undefined, [st(404)]),
        R('Close the test request', 'ADMIN', 'POST', '/api/helpdesk/tickets/{{reqTicket}}/status', { status: 'Resolved', comment: 'Postman test' }, [st(200)]),
      ],
    }],
  };
}

/* ───────────── Recruitment ───────────── */
function recruitment() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const job = (title, mgr, openings = 1) => ({ title, department: 'Sales', location: 'Hyderabad', openings, band: '₹3–5 L', hiringManager: mgr });
  const cand = (jobId, name, phone, file) => ({ __form: [['jobId', jobId], ['name', name], ['phone', phone], ['email', ''], ['source', 'Referral'], ['experience', '2'], ['expectedCtc', '400000'], ...(file ? [['file', file, true]] : [])] });
  const getIv = (k, cv) => R(`Find the interview of ${cv}`, 'HR', 'GET', `/api/recruitment/candidates/{{${cv}}}`, undefined, [st(200), set(k, 'pm.response.json().item.interviews.slice(-1)[0].id')]);
  return {
    info: { name: 'Buvvas_HRMS_Recruitment', _postman_id: 'buvvas-hrms-recruitment', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Recruitment: openings, requisitions (Admin approves), candidates with resumes, stages, interviews and feedback, offers (HR/Admin only), hiring into onboarding, statistics, filters, search, pagination, manager scope and 403s. Fill the four *Password variables. Uses bill-a.pdf from the working folder as a resume. Test records are named "QA …".' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'hrEmpId', 'jA', 'jB', 'rq1', 'rq2', 'cA', 'cB', 'cC', 'ivA', 'ivC', 'obA']),
    item: [signIn(), {
      name: '1. Openings and requisitions',
      item: [
        R('HR\'s employee ID', 'HR', 'GET', '/api/employees/me', undefined, [st(200), set('hrEmpId', 'pm.response.json().employee.id')]),
        R('Recruitment → 403', 'EMPLOYEE', 'GET', '/api/recruitment/jobs', undefined, [st(403)]),
        R('Recruitment stats → 403', 'EMPLOYEE', 'GET', '/api/recruitment/stats', undefined, [st(403)]),
        R('New opening → 403', 'MANAGER', 'POST', '/api/recruitment/jobs', job('QA no', '{{mgrId}}'), [st(403)]),
        R('New opening with no hiring manager → 400', 'HR', 'POST', '/api/recruitment/jobs', job('QA bad', ''), [st(400), t('Error on hiring manager', 'j.errors.some(e => e.field === "hiringManager")')]),
        R('New opening (the manager hires)', 'HR', 'POST', '/api/recruitment/jobs', job('QA Sales Executive {{stamp}}', '{{mgrId}}', 1), [st(201), set('jA', 'pm.response.json().id')]),
        R('New opening (someone else hires)', 'ADMIN', 'POST', '/api/recruitment/jobs', job('QA Accountant {{stamp}}', '{{outsiderId}}', 2), [st(201), set('jB', 'pm.response.json().id')]),
        R('Manager sees only openings they hire for', 'MANAGER', 'GET', '/api/recruitment/jobs', undefined, [st(200), t('Own opening in, other out', `j.items.some(x => x.id === ${v('jA')}) && !j.items.some(x => x.id === ${v('jB')})`)]),
        R('Another manager\'s opening → 404', 'MANAGER', 'GET', '/api/recruitment/jobs/{{jB}}', undefined, [st(404)]),
        R('Raise a requisition', 'MANAGER', 'POST', '/api/recruitment/requisitions', { ...job('QA Field Sales {{stamp}}', '{{mgrId}}', 2), kind: 'New position', justification: 'Postman test: new territory' }, [st(201), set('rq1', 'pm.response.json().id')]),
        R('Requisition without a reason → 400', 'MANAGER', 'POST', '/api/recruitment/requisitions', { ...job('QA x', '{{mgrId}}'), kind: 'Replacement', justification: '' }, [st(400)]),
        R('Approve → 403 (Admin only)', 'HR', 'POST', '/api/recruitment/requisitions/{{rq1}}/approve', {}, [st(403)]),
        R('Approve → 403 (Admin only)', 'MANAGER', 'POST', '/api/recruitment/requisitions/{{rq1}}/approve', {}, [st(403)]),
        R('Admin approves', 'ADMIN', 'POST', '/api/recruitment/requisitions/{{rq1}}/approve', {}, [st(200)]),
        R('Approve again → 409', 'ADMIN', 'POST', '/api/recruitment/requisitions/{{rq1}}/approve', {}, [st(409)]),
        R('Approved requisition is an open opening', 'MANAGER', 'GET', '/api/recruitment/jobs/{{rq1}}', undefined, [st(200), t('Open, posted today', `j.item.status === "Open" && j.item.postedOn === ${v('today')} && j.item.requisition.decidedBy.length > 0`)]),
        R('Another requisition', 'HR', 'POST', '/api/recruitment/requisitions', { ...job('QA Replacement {{stamp}}', '{{mgrId}}', 1), kind: 'Replacement', justification: 'Postman test: someone left' }, [st(201), set('rq2', 'pm.response.json().id')]),
        R('Reject without a reason → 400', 'ADMIN', 'POST', '/api/recruitment/requisitions/{{rq2}}/reject', {}, [st(400)]),
        R('Admin rejects with a reason', 'ADMIN', 'POST', '/api/recruitment/requisitions/{{rq2}}/reject', { reason: 'Postman test: budget frozen' }, [st(200)]),
        R('Requisitions list', 'HR', 'GET', '/api/recruitment/jobs?requisitions=true', undefined, [st(200), t('Both, with outcome', `j.items.find(x => x.id === ${v('rq2')}).requisition.rejectReason === "Postman test: budget frozen" && j.items.find(x => x.id === ${v('rq1')}).status === "Open"`)]),
        R('Edit opening → 403', 'MANAGER', 'PUT', '/api/recruitment/jobs/{{jA}}', { band: 'x' }, [st(403)]),
        R('Edit opening', 'HR', 'PUT', '/api/recruitment/jobs/{{jA}}', { band: '₹3.5–5 L' }, [st(200)]),
        R('Filter by status', 'HR', 'GET', '/api/recruitment/jobs?status=Rejected', undefined, [st(200), t('Only rejected', 'j.items.length > 0 && j.items.every(x => x.status === "Rejected")')]),
        R('Search openings', 'HR', 'GET', '/api/recruitment/jobs?q=QA Accountant {{stamp}}', undefined, [st(200), t('Found', `j.items.length === 1 && j.items[0].id === ${v('jB')}`)]),
      ],
    }, {
      name: '2. Candidates',
      item: [
        R('Add candidate → 403', 'MANAGER', 'POST', '/api/recruitment/candidates', cand('{{jA}}', 'QA No', '9000000000'), [st(403)]),
        R('Add a candidate with a resume', 'HR', 'POST', '/api/recruitment/candidates', cand('{{jA}}', 'QA Ravi {{stamp}}', '9{{stamp}}111', 'bill-a.pdf'), [st(201), set('cA', 'pm.response.json().id')]),
        R('Same phone for the same opening → 409', 'HR', 'POST', '/api/recruitment/candidates', cand('{{jA}}', 'QA Ravi again', '+91 9{{stamp}}111'), [st(409)]),
        R('Add another candidate', 'HR', 'POST', '/api/recruitment/candidates', cand('{{jA}}', 'QA Sneha {{stamp}}', '9{{stamp}}222'), [st(201), set('cB', 'pm.response.json().id')]),
        R('Candidate for the other opening', 'ADMIN', 'POST', '/api/recruitment/candidates', cand('{{jB}}', 'QA Arun {{stamp}}', '9{{stamp}}333'), [st(201), set('cC', 'pm.response.json().id')]),
        R('Candidate for a rejected requisition → 400', 'HR', 'POST', '/api/recruitment/candidates', cand('{{rq2}}', 'QA x', '9{{stamp}}444'), [st(400)]),
        R('Manager sees candidates of their opening only', 'MANAGER', 'GET', '/api/recruitment/candidates', undefined, [st(200), t('Own opening\'s in, other out', `j.items.some(x => x.id === ${v('cA')}) && !j.items.some(x => x.id === ${v('cC')})`)]),
        R('Another opening\'s candidate → 404', 'MANAGER', 'GET', '/api/recruitment/candidates/{{cC}}', undefined, [st(404)]),
        R('Manager downloads the resume', 'MANAGER', 'GET', '/api/recruitment/candidates/{{cA}}/resume', undefined, [RAW, st(200), 'pm.test("A PDF", () => pm.expect(pm.response.headers.get("Content-Type")).to.include("application/pdf"));']),
        R('Move to screening → 403', 'MANAGER', 'POST', '/api/recruitment/candidates/{{cA}}/stage', { stage: 'Screening' }, [st(403)]),
        R('Move straight to Hired → 400', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/stage', { stage: 'Hired' }, [st(400)]),
        R('Move to screening', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/stage', { stage: 'Screening' }, [st(200)]),
        R('Edit details', 'HR', 'PUT', '/api/recruitment/candidates/{{cA}}', { experience: 3, email: 'qa.ravi@example.com' }, [st(200)]),
        R('Search candidates', 'HR', 'GET', '/api/recruitment/candidates?q=QA Sneha {{stamp}}', undefined, [st(200), t('Found', `j.items.length === 1 && j.items[0].id === ${v('cB')}`)]),
        R('Filter by stage', 'HR', 'GET', '/api/recruitment/candidates?stage=Screening', undefined, [st(200), t('Only screening', 'j.items.length > 0 && j.items.every(x => x.stage === "Screening")')]),
        R('Filter by opening', 'HR', 'GET', '/api/recruitment/candidates?jobId={{jA}}', undefined, [st(200), t('Only that opening', `j.items.length === 2 && j.items.every(x => x.jobId === ${v('jA')})`)]),
        R('Pagination', 'HR', 'GET', '/api/recruitment/candidates?limit=1&page=1', undefined, [st(200), t('One per page', 'j.items.length === 1 && j.pagination.total >= 3')]),
      ],
    }, {
      name: '3. Interviews, offers, hiring',
      item: [
        R('Interviewers are managers, HR or Admin', 'HR', 'GET', '/api/recruitment/interviewers', undefined, [st(200), t('Manager listed, plain employee not', `j.items.some(p => p.employeeId === ${v('mgrId')}) && !j.items.some(p => p.employeeId === ${v('empId')})`)]),
        R('Schedule → 403', 'MANAGER', 'POST', '/api/recruitment/candidates/{{cA}}/interviews', { date: '{{tomorrow}}', time: '11:00', interviewer: '{{mgrId}}', mode: 'Video' }, [st(403)]),
        R('An employee as interviewer → 400', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/interviews', { date: '{{tomorrow}}', time: '11:00', interviewer: '{{empId}}', mode: 'Video' }, [st(400)]),
        R('Interview in the past → 400', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/interviews', { date: '{{past2}}', time: '11:00', interviewer: '{{mgrId}}', mode: 'Video' }, [st(400)]),
        R('Schedule with the manager', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/interviews', { date: '{{tomorrow}}', time: '11:00', interviewer: '{{mgrId}}', mode: 'Video' }, [st(201)]),
        getIv('ivA', 'cA'),
        R('Feedback → 403', 'EMPLOYEE', 'POST', '/api/recruitment/interviews/{{ivA}}/feedback', { rating: 4, recommendation: 'next', feedback: 'x x x' }, [st(403)]),
        R('Rating out of range → 400', 'MANAGER', 'POST', '/api/recruitment/interviews/{{ivA}}/feedback', { rating: 9, recommendation: 'next', feedback: 'Postman test' }, [st(400)]),
        R('Interviewer gives feedback', 'MANAGER', 'POST', '/api/recruitment/interviews/{{ivA}}/feedback', { rating: 4, recommendation: 'next', feedback: 'Postman test: strong on dealer handling' }, [st(200)]),
        R('Feedback again → 409', 'MANAGER', 'POST', '/api/recruitment/interviews/{{ivA}}/feedback', { rating: 2, recommendation: 'reject', feedback: 'changed my mind' }, [st(409)]),
        R('Candidate for the other opening interviewed by HR', 'HR', 'POST', '/api/recruitment/candidates/{{cC}}/interviews', { date: '{{tomorrow}}', time: '15:00', interviewer: '{{hrEmpId}}', mode: 'In person' }, [st(201)]),
        getIv('ivC', 'cC'),
        R('Feedback on someone else\'s interview → 404', 'MANAGER', 'POST', '/api/recruitment/interviews/{{ivC}}/feedback', { rating: 4, recommendation: 'next', feedback: 'not mine' }, [st(404)]),
        R('Offer before an interview → 409', 'HR', 'POST', '/api/recruitment/candidates/{{cB}}/offer', { ctc: 420000, joiningDate: '{{in40}}' }, [st(409)]),
        R('Offer → 403', 'MANAGER', 'POST', '/api/recruitment/candidates/{{cA}}/offer', { ctc: 420000, joiningDate: '{{in40}}' }, [st(403)]),
        R('Make an offer', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/offer', { ctc: 450000, joiningDate: '{{in40}}' }, [st(201)]),
        R('Offer again → 409', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/offer', { ctc: 460000, joiningDate: '{{in40}}' }, [st(409)]),
        R('The manager never sees the offer CTC', 'MANAGER', 'GET', '/api/recruitment/candidates/{{cA}}', undefined, [st(200), t('No offer in the answer', 'j.item.stage === "Offer" && j.item.offer === undefined && !JSON.stringify(j).includes("450000")')]),
        R('HR sees the offer', 'HR', 'GET', '/api/recruitment/candidates/{{cA}}', undefined, [st(200), t('Offer saved', `j.item.offer.ctc === 450000 && j.item.offer.joiningDate === ${v('in40')} && j.item.offer.status === "Sent"`)]),
        R('Accept → 403', 'MANAGER', 'POST', '/api/recruitment/candidates/{{cA}}/offer/accept', {}, [st(403)]),
        R('Offer accepted: hired and onboarding started', 'HR', 'POST', '/api/recruitment/candidates/{{cA}}/offer/accept', {}, [st(200), set('obA', 'pm.response.json().onboardingId'), t('Onboarding ID', '/^OB\\d+$/.test(j.onboardingId)')]),
        R('Accept again → 409 (no second onboarding)', 'ADMIN', 'POST', '/api/recruitment/candidates/{{cA}}/offer/accept', {}, [st(409)]),
        R('Hired, linked to onboarding', 'HR', 'GET', '/api/recruitment/candidates/{{cA}}', undefined, [st(200), t('Hired today, same onboarding', `j.item.stage === "Hired" && j.item.hiredOn === ${v('today')} && j.item.onboardingId === ${v('obA')} && j.item.offer.status === "Accepted"`)]),
        R('The opening is filled', 'HR', 'GET', '/api/recruitment/jobs/{{jA}}', undefined, [st(200), t('0 openings, Filled', 'j.item.openings === 0 && j.item.status === "Filled"')]),
        R('A filled opening takes no candidates → 400', 'HR', 'POST', '/api/recruitment/candidates', cand('{{jA}}', 'QA Late {{stamp}}', '9{{stamp}}555'), [st(400)]),
        R('HR feedback for the other candidate', 'HR', 'POST', '/api/recruitment/interviews/{{ivC}}/feedback', { rating: 3, recommendation: 'next', feedback: 'Postman test: fine' }, [st(200)]),
        R('Offer to the other candidate', 'ADMIN', 'POST', '/api/recruitment/candidates/{{cC}}/offer', { ctc: 380000, joiningDate: '{{in40}}' }, [st(201)]),
        R('Offer declined', 'HR', 'POST', '/api/recruitment/candidates/{{cC}}/offer/decline', {}, [st(200)]),
        R('Declined candidate is rejected', 'HR', 'GET', '/api/recruitment/candidates/{{cC}}', undefined, [st(200), t('Rejected, offer declined', 'j.item.stage === "Rejected" && j.item.offer.status === "Declined"')]),
        R('Reject the second candidate', 'HR', 'POST', '/api/recruitment/candidates/{{cB}}/stage', { stage: 'Rejected', reason: 'Postman test: not enough experience' }, [st(200)]),
        R('Move back to screening', 'HR', 'POST', '/api/recruitment/candidates/{{cB}}/stage', { stage: 'Screening' }, [st(200)]),
        R('Reject again to finish', 'HR', 'POST', '/api/recruitment/candidates/{{cB}}/stage', { stage: 'Rejected', reason: 'Postman test: done' }, [st(200)]),
        R('Statistics for HR', 'HR', 'GET', '/api/recruitment/stats', undefined, [st(200), t('Has offers and hires', 'typeof j.offersOut === "number" && j.hiredThisMonth >= 1')]),
        R('Statistics for a manager (no offers)', 'MANAGER', 'GET', '/api/recruitment/stats', undefined, [st(200), t('No offer count', 'j.offersOut === undefined && typeof j.openPositions === "number"')]),
        R('Close the other test opening', 'ADMIN', 'PUT', '/api/recruitment/jobs/{{jB}}', { status: 'Closed' }, [st(200)]),
        R('Close the approved requisition opening', 'ADMIN', 'PUT', '/api/recruitment/jobs/{{rq1}}', { status: 'Closed' }, [st(200)]),
      ],
    }],
  };
}

/* ───────────── Onboarding ───────────── */
function onboarding() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const joiner = (name, mgr, email) => ({ name, designation: 'Sales Executive', department: 'Sales', location: 'Hyderabad', reportsTo: mgr, joiningDate: '{{in3}}', ctc: 320000, phone: '+91 9{{stamp}}777', workEmail: email });
  const ticks = (k, from, to) => Array.from({ length: to - from + 1 }, (_, n) => R(`Tick item ${from + n}`, 'HR', 'PATCH', `/api/onboarding/{{${k}}}/tasks/${from + n}`, { done: true }, [st(200)]));
  return {
    info: { name: 'Buvvas_HRMS_Onboarding', _postman_id: 'buvvas-hrms-onboarding', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Onboarding: add joiners, edit, checklist with owners (managers tick their own items), progress, creating the employee record once (same checks and ID sequence as Add employee) and the login through the existing sign-in system, manager scope (no CTC), 403s. Fill the four *Password variables. Creates a real test employee and login named "QA Joiner …" (remove them afterwards).' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'obA', 'obB', 'obC', 'newEmp']),
    item: [signIn(), {
      name: '1. Joiners',
      item: [
        R('Onboarding → 403', 'EMPLOYEE', 'GET', '/api/onboarding', undefined, [st(403)]),
        R('Add joiner → 403', 'MANAGER', 'POST', '/api/onboarding', joiner('QA No', '{{mgrId}}', ''), [st(403)]),
        R('Missing fields → 400', 'HR', 'POST', '/api/onboarding', { name: 'QA' }, [st(400)]),
        R('Add a joiner for the manager', 'HR', 'POST', '/api/onboarding', joiner('QA Joiner {{stamp}}', '{{mgrId}}', 'qa.joiner.{{stamp}}@example.com'), [st(201), set('obA', 'pm.response.json().id')]),
        R('Add a joiner for someone else', 'ADMIN', 'POST', '/api/onboarding', joiner('QA Joiner Two {{stamp}}', '{{outsiderId}}', ''), [st(201), set('obB', 'pm.response.json().id')]),
        R('Manager sees only their joiners, without pay or contact', 'MANAGER', 'GET', '/api/onboarding', undefined, [st(200), t('Own joiner in, other out', `j.items.some(o => o.id === ${v('obA')}) && !j.items.some(o => o.id === ${v('obB')})`), t('No CTC, phone or email', 'j.items.every(o => o.ctc === undefined && o.phone === undefined && o.workEmail === undefined)')]),
        R('Another manager\'s joiner → 404', 'MANAGER', 'GET', '/api/onboarding/{{obB}}', undefined, [st(404)]),
        R('HR sees the details', 'HR', 'GET', '/api/onboarding/{{obA}}', undefined, [st(200), t('Saved as sent, 0%', 'j.item.ctc === 320000 && j.item.workEmail.startsWith("qa.joiner.") && j.item.progress === 0 && j.item.tasks.length === 8')]),
        R('Edit → 403', 'MANAGER', 'PUT', '/api/onboarding/{{obA}}', { ctc: 1 }, [st(403)]),
        R('Search', 'HR', 'GET', '/api/onboarding?q=QA Joiner Two {{stamp}}', undefined, [st(200), t('Found', `j.items.length === 1 && j.items[0].id === ${v('obB')}`)]),
        R('Pagination', 'HR', 'GET', '/api/onboarding?limit=1', undefined, [st(200), t('One per page', 'j.items.length === 1 && j.pagination.total >= 2')]),
      ],
    }, {
      name: '2. Checklist',
      item: [
        R('Manager ticks an HR item → 403', 'MANAGER', 'PATCH', '/api/onboarding/{{obA}}/tasks/0', { done: true }, [st(403)]),
        R('Manager ticks their own item (buddy)', 'MANAGER', 'PATCH', '/api/onboarding/{{obA}}/tasks/7', { done: true }, [st(200), t('Progress 13%', 'j.progress === 13')]),
        R('Not true/false → 400', 'HR', 'PATCH', '/api/onboarding/{{obA}}/tasks/1', { done: 'yes' }, [st(400)]),
        R('Unknown item → 404', 'HR', 'PATCH', '/api/onboarding/{{obA}}/tasks/99', { done: true }, [st(404)]),
        R('Create the employee too early → 409', 'HR', 'POST', '/api/onboarding/{{obA}}/complete', {}, [st(409)]),
        ...ticks('obA', 0, 6),
        R('Checklist complete', 'HR', 'GET', '/api/onboarding/{{obA}}', undefined, [st(200), t('100%, who did what recorded', 'j.item.progress === 100 && j.item.tasks.every(x => x.done && x.doneBy) && j.item.history.length >= 9')]),
      ],
    }, {
      name: '3. Employee record and login',
      item: [
        R('A designation not in the list', 'HR', 'PUT', '/api/onboarding/{{obA}}', { designation: 'Galactic Overlord' }, [st(200)]),
        R('Employee record refused by the employee checks (nothing created)', 'HR', 'POST', '/api/onboarding/{{obA}}/complete', { createLogin: true }, [st(400), t('Says why', '/could not be created/.test(j.message)')]),
        R('Still in progress, no employee', 'HR', 'GET', '/api/onboarding/{{obA}}', undefined, [st(200), t('Not completed', 'j.item.status === "In progress" && j.item.employeeId === ""')]),
        R('Fix the designation', 'HR', 'PUT', '/api/onboarding/{{obA}}', { designation: 'Sales Executive' }, [st(200)]),
        R('Create → 403', 'MANAGER', 'POST', '/api/onboarding/{{obA}}/complete', {}, [st(403)]),
        R('Create the employee record and login', 'HR', 'POST', '/api/onboarding/{{obA}}/complete', { createLogin: true }, [st(200), set('newEmp', 'pm.response.json().employeeId'), t('New employee ID, login created', '/^BV-\\d+$/.test(j.employeeId) && j.login && j.login.ok === true')]),
        R('Again → 409 (no second employee)', 'ADMIN', 'POST', '/api/onboarding/{{obA}}/complete', {}, [st(409)]),
        R('Completed and linked', 'HR', 'GET', '/api/onboarding/{{obA}}', undefined, [st(200), t('Completed with the employee ID', `j.item.status === "Completed" && j.item.employeeId === ${v('newEmp')}`)]),
        R('The employee record', 'HR', 'GET', '/api/employees/{{newEmp}}', undefined, [st(200), t('Name, manager, probation, CTC, login', `j.employee.name.startsWith("QA Joiner") && j.employee.mgr.length > 1 && j.employee.st === "Probation" && j.employee.ctc === 320000 && j.employee.linkedUser.role === "EMPLOYEE"`)]),
        R('Its joining history', 'HR', 'GET', '/api/employees/{{newEmp}}/history', undefined, [st(200), t('Joined, from onboarding', 'JSON.stringify(j).includes("Onboarding")')]),
        R('Edit after completion → 409', 'HR', 'PUT', '/api/onboarding/{{obA}}', { ctc: 1 }, [st(409)]),
        R('Tick after completion → 409', 'HR', 'PATCH', '/api/onboarding/{{obA}}/tasks/0', { done: false }, [st(409)]),
        R('Same person added again as a joiner', 'HR', 'POST', '/api/onboarding', joiner('QA Joiner {{stamp}}', '{{mgrId}}', ''), [st(201), set('obC', 'pm.response.json().id')]),
        ...ticks('obC', 0, 7),
        R('Second employee with the same name refused', 'HR', 'POST', '/api/onboarding/{{obC}}/complete', {}, [t('Refused', 'pm.response.code === 400 || pm.response.code === 409'), t('Name check from Add employee', 'j.errors.some(e => e.field === "name") && /already has this name/.test(j.message)')]),
        R('Still no employee for the second joiner', 'HR', 'GET', '/api/onboarding/{{obC}}', undefined, [st(200), t('In progress, no employee', 'j.item.status === "In progress" && j.item.employeeId === ""')]),
        R('Filter by status', 'HR', 'GET', '/api/onboarding?status=Completed', undefined, [st(200), t('Only completed', 'j.items.length > 0 && j.items.every(o => o.status === "Completed")')]),
      ],
    }],
  };
}

/* ───────────── Payroll ───────────── */
function payroll() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const emp = (name, ctc, office, doj) => ({ name, des: 'Sales Executive', dep: 'Sales', loc: office, doj, mgr: '—', ctc, st: 'Active' });
  // expected figures, calculated the same documented way (structure 40% / 20% / ₹1,600; PF 12% capped at ₹15,000 basic; PT slabs)
  const expectOne = `const D = +${v('dim')}, G = 50000, lop = Math.round(G / D * 2), basic = 20000, pf = Math.round(Math.min(basic * (D - 2) / D, 15000) * 0.12), pt = 200;
    const net = (G + 5000) - (lop + pf + pt + 2500 + 3000);`;
  const expectTwo = `const D = +${v('dim')}, G = 15000, lop = Math.round(G / D * 14), pf = Math.round(Math.min(6000 * (D - 14) / D, 15000) * 0.12);
    const net = G - lop - pf;`;
  const findE = (name, body) => `const j = pm.response.json(); const e = j.item.entries.find(x => x.name === ${name}); ${body}`;
  return {
    info: { name: 'Buvvas_HRMS_Payroll', _postman_id: 'buvvas-hrms-payroll', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Payroll: start a month, people without salary left out, incentives/LOP/TDS, attendance lock, HR review freeze, Finance (Admin) approval, paid, payslips (own only, after paid), loans and EMI recovery, bank file (Admin), register, journal, settings (Admin) and 403s. Expected amounts are checked against the documented rules. Creates two test employees ("QA Pay …"), a payroll month and a loan: remove them afterwards. Run on a database with no payroll yet for the current month.' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'month', 'dim', 'one', 'two', 'oneName', 'twoName', 'loanId', 'adjX', 'acId', 'noSal', 'empIn']),
    item: [signIn(), {
      name: '1. Setup and start',
      item: [
        ...['MANAGER', 'EMPLOYEE'].map(r => R('Payroll runs → 403', r, 'GET', '/api/payroll/runs', undefined, [st(403)])),
        R('Next month to run', 'HR', 'GET', '/api/payroll/runs', undefined, [st(200), set('month', 'pm.response.json().nextMonth'),
          'const m = pm.response.json().nextMonth; pm.collectionVariables.set("dim", String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()));']),
        R('Test employee with ₹6 L CTC (Hyderabad)', 'HR', 'POST', '/api/employees', emp('QA Pay One {{stamp}}', 600000, 'Hyderabad', '2026-01-10'), [st(201), set('one', 'pm.response.json().employee.id'), set('oneName', 'pm.response.json().employee.name')]),
        R('Test employee with ₹1.8 L CTC joining mid-month (Visakhapatnam)', 'HR', 'POST', '/api/employees', emp('QA Pay Two {{stamp}}', 180000, 'Visakhapatnam', '{{month}}-15'), [st(201), set('two', 'pm.response.json().employee.id'), set('twoName', 'pm.response.json().employee.name')]),
        R('Loan → 403', 'MANAGER', 'POST', '/api/payroll/loans', { employeeId: '{{one}}', type: 'Salary advance', amount: 12000, emi: 3000, startMonth: '{{month}}' }, [st(403)]),
        R('EMI above half the gross → 400', 'HR', 'POST', '/api/payroll/loans', { employeeId: '{{one}}', type: 'Salary advance', amount: 60000, emi: 30000, startMonth: '{{month}}' }, [st(400)]),
        R('Salary advance ₹12,000, EMI ₹3,000', 'HR', 'POST', '/api/payroll/loans', { employeeId: '{{one}}', type: 'Salary advance', amount: 12000, emi: 3000, startMonth: '{{month}}', purpose: 'Postman test' }, [st(201), set('loanId', 'pm.response.json().id')]),
        R('Start payroll → 403', 'EMPLOYEE', 'POST', '/api/payroll/runs', { month: '{{month}}' }, [st(403)]),
        R('Start the month', 'HR', 'POST', '/api/payroll/runs', { month: '{{month}}' }, [st(201), t('Says who is left out', '/left out|employees/.test(j.message)')]),
        R('Start it again → 409', 'ADMIN', 'POST', '/api/payroll/runs', { month: '{{month}}' }, [st(409)]),
        R('Only people with salary information are in it', 'HR', 'GET', '/api/payroll/runs/{{month}}', undefined, [st(200),
          t('Both test employees in', `j.item.entries.some(e => e.employeeId === ${v('one')}) && j.item.entries.some(e => e.employeeId === ${v('two')})`),
          t('No ₹0 payslips', 'j.item.entries.every(e => e.gross > 0)'),
          t('Everyone left out is listed with the reason', 'j.item.excluded.length > 0 && j.item.excluded.every(x => /salary information/.test(x.reason))'),
          'const jj = pm.response.json();', set('noSal', 'jj.item.excluded[0].employeeId'), set('empIn', 'String(jj.item.entries.some(e => e.employeeId === pm.collectionVariables.get("empId")))'),
          t('Statutory notes returned', 'j.item.statutoryNotes.some(n => /TDS/.test(n)) && j.item.statutoryNotes.some(n => /verification/.test(n))')]),
      ],
    }, {
      name: '2. Incentives, LOP, TDS and the attendance lock',
      item: [
        R('Add → 403', 'MANAGER', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{one}}', type: 'Spot bonus', amount: 1000 }, [st(403)]),
        R('LOP over 31 days → 400', 'HR', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{one}}', type: 'Loss of pay (days)', amount: 40 }, [st(400)]),
        R('For someone not in payroll → 409', 'HR', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{noSal}}', type: 'Spot bonus', amount: 1000 }, [st(409)]),
        R('Loan for someone without salary → 409', 'HR', 'POST', '/api/payroll/loans', { employeeId: '{{noSal}}', type: 'Salary advance', amount: 12000, emi: 3000, startMonth: '{{month}}' }, [st(409)]),
        R('Sales incentive ₹5,000', 'HR', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{one}}', type: 'Sales incentive', amount: 5000, note: 'Postman test' }, [st(201)]),
        R('Loss of pay 2 days', 'HR', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{one}}', type: 'Loss of pay (days)', amount: 2 }, [st(201)]),
        R('TDS ₹2,500 (entered by HR)', 'ADMIN', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{one}}', type: 'TDS (entered by HR)', amount: 2500 }, [st(201)]),
        R('A bonus to remove', 'HR', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{two}}', type: 'Spot bonus', amount: 999 }, [st(201)]),
        R('Find it', 'HR', 'GET', '/api/payroll/runs/{{month}}', undefined, [st(200), set('adjX', 'pm.response.json().item.adjustments.find(a => a.amount === 999).id')]),
        R('Remove it', 'HR', 'DELETE', '/api/payroll/runs/{{month}}/adjustments/{{adjX}}', undefined, [st(200)]),
        R('Figures calculated by the server (first employee)', 'HR', 'GET', '/api/payroll/runs/{{month}}', undefined, [st(200),
          findE(v('oneName'), expectOne + ` pm.test("Net = gross + incentive − LOP − PF − PT − TDS − EMI (" + net + ")", () => pm.expect(e.net).to.eql(net)); pm.test("LOP days and paid days", () => pm.expect([e.lopDays, e.paidDays]).to.eql([2, D - 2])); pm.test("EMI deducted", () => pm.expect(e.deductions.some(d => d.kind === "loan" && d.amount === 3000)).to.be.true);`)]),
        R('Figures calculated by the server (joined mid-month)', 'HR', 'GET', '/api/payroll/runs/{{month}}', undefined, [st(200),
          findE(v('twoName'), expectTwo + ` pm.test("Days before joining unpaid; no PT below ₹15,000 (" + net + ")", () => pm.expect(e.net).to.eql(net)); pm.test("14 unpaid days", () => pm.expect(e.lopDays).to.eql(14)); pm.test("No professional tax", () => pm.expect(e.deductions.some(d => d.kind === "pt")).to.be.false);`),
          t('Journal balances', 'j.item.journal.reduce((a, r) => a + r[1], 0) === j.item.journal.reduce((a, r) => a + r[2], 0)')]),
        R('Advance from the wrong step → 409', 'HR', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 2 }, [st(409)]),
        R('A correction raised before the lock', 'EMPLOYEE', 'POST', '/api/attendance/corrections', { date: '{{month}}-01', type: 'Wrong time', checkIn: '09:30', checkOut: '18:30', reason: 'Postman test: payroll lock' }, [st(201), set('acId', 'pm.response.json().id')]),
        R('Manager approves it', 'MANAGER', 'POST', '/api/manager/attendance/corrections/{{acId}}/approve', {}, [st(200)]),
        R('Lock attendance', 'HR', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 0 }, [st(200)]),
        R('A new correction for the locked month → 409', 'EMPLOYEE', 'POST', '/api/attendance/corrections', { date: '{{month}}-02', type: 'Wrong time', checkIn: '09:30', checkOut: '18:30', reason: 'Postman test: payroll lock' }, [st(409)]),
        R('HR cannot apply it: month locked → 409', 'HR', 'POST', '/api/attendance/corrections/{{acId}}/apply', {}, [st(409), t('Says locked', '/locked for payroll/.test(j.message)')]),
        R('Reject it instead', 'HR', 'POST', '/api/attendance/corrections/{{acId}}/reject', { comment: 'Postman test: locked' }, [st(200)]),
        R('Confirm incentives', 'HR', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 1 }, [st(200)]),
      ],
    }, {
      name: '3. Freeze, approve, pay',
      item: [
        R('Complete HR review (freezes the figures)', 'HR', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 2 }, [st(200)]),
        R('No more adjustments → 409', 'HR', 'POST', '/api/payroll/runs/{{month}}/adjustments', { employeeId: '{{one}}', type: 'Spot bonus', amount: 1000 }, [st(409)]),
        R('Salary change after the freeze', 'HR', 'PUT', '/api/employees/{{one}}', { ctc: 900000 }, [st(200)]),
        R('Frozen figures did not change', 'HR', 'GET', '/api/payroll/runs/{{month}}', undefined, [st(200), t('Frozen', 'j.item.frozen === true && j.item.step === 3'), findE(v('oneName'), expectOne + ' pm.test("Still the frozen net", () => pm.expect(e.net).to.eql(net));')]),
        R('Finance approval → 403 for HR', 'HR', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 3 }, [st(403)]),
        R('Bank file before approval → 409', 'ADMIN', 'GET', '/api/payroll/runs/{{month}}/bank-file', undefined, [st(409)]),
        R('Finance approval (Admin)', 'ADMIN', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 3 }, [st(200)]),
        R('Bank file → 403 for HR', 'HR', 'GET', '/api/payroll/runs/{{month}}/bank-file', undefined, [st(403)]),
        R('Bank file (Admin)', 'ADMIN', 'GET', '/api/payroll/runs/{{month}}/bank-file', undefined, [RAW, st(200), 'pm.test("CSV with both test employees, missing bank details flagged", () => { const b = pm.response.text(); pm.expect(pm.response.headers.get("Content-Type")).to.include("text/csv"); pm.expect(b).to.include(pm.collectionVariables.get("one")); pm.expect(b).to.include("MISSING"); });']),
        R('Payroll register', 'HR', 'GET', '/api/payroll/runs/{{month}}/register', undefined, [RAW, st(200), 'pm.test("CSV", () => pm.expect(pm.response.text()).to.include("Net"));']),
        R('No payslip for the employee before payment', 'EMPLOYEE', 'GET', '/api/payroll/payslips/mine', undefined, [st(200), t('Empty', 'j.items.length === 0')]),
        R('Mark paid → 403 for HR', 'HR', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 4 }, [st(403)]),
        R('Mark salaries paid (Admin)', 'ADMIN', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 4 }, [st(200)]),
        R('Paid again → 409', 'ADMIN', 'POST', '/api/payroll/runs/{{month}}/advance', { from: 4 }, [st(409)]),
        R('Run is paid today', 'HR', 'GET', '/api/payroll/runs', undefined, [st(200), t('Paid', `j.items.find(r => r.month === ${v('month')}).status === "Paid" && j.items.find(r => r.month === ${v('month')}).paidOn === ${v('today')}`)]),
      ],
    }, {
      name: '4. Payslips, loans, settings',
      item: [
        R('Payslip (HR)', 'HR', 'GET', '/api/payroll/payslips/{{month}}/{{one}}', undefined, [st(200), t('Paid, with masked header only', 'j.item.status === "Paid" && j.item.net > 0 && (j.item.pan === "" || /^••••/.test(j.item.pan))')]),
        R('Someone else\'s payslip → 404', 'EMPLOYEE', 'GET', '/api/payroll/payslips/{{month}}/{{one}}', undefined, [st(404)]),
        R('Someone else\'s payslip → 404', 'MANAGER', 'GET', '/api/payroll/payslips/{{month}}/{{one}}', undefined, [st(404)]),
        R('Own payslip: released once paid (if they are in this payroll)', 'EMPLOYEE', 'GET', '/api/payroll/payslips/{{month}}/{{empId}}', undefined, ['pm.test("200 when in payroll, else 404", () => pm.response.to.have.status(pm.collectionVariables.get("empIn") === "true" ? 200 : 404));']),
        R('Own payslips list matches', 'EMPLOYEE', 'GET', '/api/payroll/payslips/mine', undefined, [st(200), t('Month listed only when in payroll', `j.items.some(p => p.month === ${v('month')}) === (${v('empIn')} === "true")`)]),
        R('Loan balance after one EMI', 'HR', 'GET', '/api/payroll/loans', undefined, [st(200), t('₹9,000 left', `j.items.find(l => l.id === ${v('loanId')}).balance === 9000`)]),
        R('Loans → 403', 'EMPLOYEE', 'GET', '/api/payroll/loans', undefined, [st(403)]),
        R('Own loans only', 'EMPLOYEE', 'GET', '/api/payroll/loans/mine', undefined, [st(200), t('Only own', `j.items.every(l => l.employeeId === ${v('empId')})`)]),
        R('Settings (HR can read)', 'HR', 'GET', '/api/payroll/settings', undefined, [st(200), t('PF and PT with verification flags', 'typeof j.item.pf.verified === "boolean" && j.item.pt.slabs.Telangana.length === 3')]),
        R('Settings → 403', 'EMPLOYEE', 'GET', '/api/payroll/settings', undefined, [st(403)]),
        R('Change settings → 403 for HR', 'HR', 'PUT', '/api/payroll/settings', { pf: { ratePct: 10 } }, [st(403)]),
        R('Invalid slabs → 400', 'ADMIN', 'PUT', '/api/payroll/settings', { pt: { slabs: { Telangana: [{ upTo: 20000, amount: 150 }, { upTo: 15000, amount: 0 }] } } }, [st(400)]),
        R('Unknown state → 400', 'ADMIN', 'PUT', '/api/payroll/settings', { pt: { slabs: { Atlantis: [{ upTo: null, amount: 200 }] } } }, [st(400)]),
        R('Mark PF verified', 'ADMIN', 'PUT', '/api/payroll/settings', { pf: { verified: true } }, [st(200), t('Note no longer asks for verification', '!j.item.statutoryNotes[0].includes("Needs statutory verification")')]),
        R('Back to not verified', 'ADMIN', 'PUT', '/api/payroll/settings', { pf: { verified: false } }, [st(200)]),
      ],
    }],
  };
}

/* ───────────── Data & security ───────────── */
function security() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  return {
    info: { name: 'Buvvas_HRMS_Data_Security', _postman_id: 'buvvas-hrms-data-security', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Data & security: settings (HR overtime only; Admin retention and two-step verification, which needs a working email first), backup (no secrets), restore checks, access review, deactivating a login signs it out, retention and anonymisation checks, export history, employee CSV import through the server checks, 403s. Fill the four *Password variables. Uses import.csv and not-a-bill.pdf from the working folder. The import creates a test employee "QA Import …" (remove it afterwards). A full restore is tested separately (it replaces data).' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'empUser', 'adminUser', 'impId']),
    item: [signIn(), {
      name: '1. Settings and two-step verification',
      item: [
        ...['MANAGER', 'EMPLOYEE'].map(r => R('Data & security → 403', r, 'GET', '/api/security/settings', undefined, [st(403)])),
        R('HR sees the overtime setting only', 'HR', 'GET', '/api/security/settings', undefined, [st(200), t('No retention or sign-in settings', 'typeof j.item.overtimeMinutes === "number" && j.item.mfa === undefined && j.item.retentionYears === undefined')]),
        R('Admin sees everything', 'ADMIN', 'GET', '/api/security/settings', undefined, [st(200), t('Retention and sign-in', 'typeof j.item.retentionYears === "number" && typeof j.item.mfa.enabled === "boolean"')]),
        R('HR changes the overtime threshold', 'HR', 'PUT', '/api/security/settings', { overtimeMinutes: 45 }, [st(200)]),
        R('HR cannot change retention → 403', 'HR', 'PUT', '/api/security/settings', { retentionYears: 5 }, [st(403)]),
        R('Retention out of range → 400', 'ADMIN', 'PUT', '/api/security/settings', { retentionYears: 2 }, [st(400)]),
        R('Retention 8 years', 'ADMIN', 'PUT', '/api/security/settings', { retentionYears: 8, overtimeMinutes: 30 }, [st(200), t('Saved', 'j.item.retentionYears === 8 && j.item.overtimeMinutes === 30')]),
        R('Back to 7 years', 'ADMIN', 'PUT', '/api/security/settings', { retentionYears: 7 }, [st(200)]),
        R('Two-step verification without a tested email → 409', 'ADMIN', 'PUT', '/api/security/settings', { mfaEnabled: true }, [st(409), t('Explains why', '/SMTP|test code/.test(j.message)')]),
        R('Test code → 403 for HR', 'HR', 'POST', '/api/security/mfa/test', {}, [st(403)]),
        R('Test code (needs SMTP on the server)', 'ADMIN', 'POST', '/api/security/mfa/test', {}, ['pm.test("200 when SMTP is set, 409 when not", () => pm.expect([200, 409]).to.include(pm.response.code));']),
        R('Still off', 'ADMIN', 'GET', '/api/security/settings', undefined, [st(200), t('Not enabled', 'j.item.mfa.enabled === false')]),
        R('Sign-in code with an unknown challenge → 400', null, 'POST', '/api/auth/login/verify', { challengeId: '0'.repeat(32), otp: '123456' }, [st(400)]),
      ],
    }, {
      name: '2. Backup and restore checks',
      item: [
        R('Backup → 403', 'HR', 'GET', '/api/security/backup', undefined, [st(403)]),
        R('Backup', 'ADMIN', 'GET', '/api/security/backup', undefined, [st(200),
          t('A Buvvas HRMS backup with a checksum', 'j.format === "buvvas-hrms-backup" && j.version === 1 && /^[a-f0-9]{64}$/.test(j.checksum) && j.counts.employees > 0'),
          t('No logins, sessions, codes or audit log', '!("users" in j.collections) && !("sessions" in j.collections) && !("otp_challenges" in j.collections) && !("audit_logs" in j.collections)'),
          'pm.test("No password hashes in the file", () => pm.expect(pm.response.text()).not.to.match(/\\$2[aby]\\$\\d\\d\\$/));']),
        R('Restore preview → 403', 'HR', 'POST', '/api/security/restore/preview', { __form: [['file', 'not-a-bill.pdf', true]] }, [st(403)]),
        R('Restore a file that is not a backup → 400', 'ADMIN', 'POST', '/api/security/restore/preview', { __form: [['file', 'not-a-bill.pdf', true]] }, [st(400), t('Says why', '/not JSON|not a Buvvas/.test(j.message)')]),
        R('Restore without typing RESTORE → 400', 'ADMIN', 'POST', '/api/security/restore/0123456789abcdef01234567/commit', { confirm: 'yes' }, [st(400)]),
        R('Restore with an unknown ID → 404', 'ADMIN', 'POST', '/api/security/restore/0123456789abcdef01234567/commit', { confirm: 'RESTORE' }, [st(404)]),
      ],
    }, {
      name: '3. Access review and logins',
      item: [
        R('Access review → 403', 'HR', 'GET', '/api/security/access-review', undefined, [st(403)]),
        R('Every login with its role', 'ADMIN', 'GET', '/api/security/access-review', undefined, [st(200), t('Has the test logins', 'j.items.length >= 4 && j.items.every(u => ["ADMIN", "HR", "MANAGER", "EMPLOYEE"].includes(u.role))'),
          'const j = pm.response.json();', set('empUser', `j.items.find(u => u.employeeId === ${v('empId')}).id`), set('adminUser', 'j.items.find(u => u.me).id')]),
        R('Confirm the employee\'s access', 'ADMIN', 'POST', '/api/security/access-review/{{empUser}}/confirm', {}, [st(200)]),
        R('Review recorded', 'ADMIN', 'GET', '/api/security/access-review', undefined, [st(200), t('Reviewed today, not due', `(u => u.lastReviewedAt && !u.due)(j.items.find(u => u.id === ${v('empUser')}))`)]),
        R('Deactivate own login → 409', 'ADMIN', 'POST', '/api/security/users/{{adminUser}}/deactivate', {}, [st(409)]),
        R('Deactivate → 403 for HR', 'HR', 'POST', '/api/security/users/{{empUser}}/deactivate', {}, [st(403)]),
        R('Deactivate the employee', 'ADMIN', 'POST', '/api/security/users/{{empUser}}/deactivate', {}, [st(200)]),
        R('Their session ended at once', 'EMPLOYEE', 'GET', '/api/auth/me', undefined, ['pm.test("401 or 403", () => pm.expect([401, 403]).to.include(pm.response.code));']),
        R('They cannot sign in', null, 'POST', '/api/auth/login', { email: '{{employeeEmail}}', password: '{{employeePassword}}' }, [st(403)]),
        R('Activate again', 'ADMIN', 'POST', '/api/security/users/{{empUser}}/activate', {}, [st(200)]),
        R('Sign in again', null, 'POST', '/api/auth/login', { email: '{{employeeEmail}}', password: '{{employeePassword}}' }, [st(200), set('employeeToken', 'pm.response.json().token')]),
      ],
    }, {
      name: '4. Retention, exports, CSV import',
      item: [
        R('Retention list', 'ADMIN', 'GET', '/api/security/retention', undefined, [st(200), t('Rows with eligibility', 'typeof j.retentionYears === "number" && Array.isArray(j.items)')]),
        R('Anonymise without typing ANONYMISE → 400', 'ADMIN', 'POST', '/api/security/anonymise/{{empId}}', { confirm: 'yes' }, [st(400)]),
        R('Anonymise someone still employed → 409', 'ADMIN', 'POST', '/api/security/anonymise/{{empId}}', { confirm: 'ANONYMISE' }, [st(409)]),
        R('Anonymise → 403 for HR', 'HR', 'POST', '/api/security/anonymise/{{empId}}', { confirm: 'ANONYMISE' }, [st(403)]),
        R('Export history', 'ADMIN', 'GET', '/api/security/exports', undefined, [st(200), t('The backup download is logged', 'j.items.some(x => /backup/i.test(x.action))')]),
        R('Import → 403', 'EMPLOYEE', 'POST', '/api/employees/import/preview', { __form: [['file', 'import.csv', true]] }, [st(403)]),
        R('Import preview (server checks every row)', 'HR', 'POST', '/api/employees/import/preview', { __form: [['file', 'import.csv', true]] }, [st(200), set('impId', 'pm.response.json().importId'), t('One ready, one with problems', 'j.ready === 1 && j.withProblems === 1 && j.rows.find(r => r.err.length).err.some(e => /Department/.test(e))')]),
        R('Import the ready row', 'HR', 'POST', '/api/employees/import/{{impId}}/commit', {}, [st(200), t('One created', 'j.created.length === 1')]),
        R('Import again → 409', 'HR', 'POST', '/api/employees/import/{{impId}}/commit', {}, [st(409)]),
      ],
    }],
  };
}

/* ───────────── Users & access ───────────── */
function access() {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const relogin = role => R(`Sign in again as ${role}`, null, 'POST', '/api/auth/login', { email: `{{${role.toLowerCase()}Email}}`, password: `{{${role.toLowerCase()}Password}}` }, [st(200), set(TOKEN[role], 'pm.response.json().token')]);
  return {
    info: { name: 'Buvvas_HRMS_Users_Access', _postman_id: 'buvvas-hrms-users-access', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Users & access (Admin only): logins with the four HRMS roles, invite, rename, role assignment (never your own; ends that person\'s sessions), activate/deactivate, removing unused invitations only, account activity, sessions (sign out one, all others), the permission matrix (switch a role off, enforced with 403; never widened; Admin fixed) and the session policy. Fill the four *Password variables. The last folder signs out every other session, including your own browser.' },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'invId', 'empUser', 'adminUser', 'mgrSession']),
    item: [signIn(), {
      name: '1. Users and roles',
      item: [
        ...['HR', 'MANAGER', 'EMPLOYEE'].map(r => R('Users & access → 403', r, 'GET', '/api/access/users', undefined, [st(403)])),
        R('Every login with one of the four roles, no passwords', 'ADMIN', 'GET', '/api/access/users', undefined, [st(200),
          t('Only HRMS roles', 'j.items.every(u => ["ADMIN", "HR", "MANAGER", "EMPLOYEE"].includes(u.role)) && JSON.stringify(j.roles) === JSON.stringify(["ADMIN", "HR", "MANAGER", "EMPLOYEE"])'),
          'pm.test("No password or hash anywhere", () => pm.expect(pm.response.text()).not.to.match(/password|\\$2[aby]\\$/i));',
          'const j = pm.response.json();', set('empUser', `j.items.find(u => u.employeeId === ${v('empId')}).id`), set('adminUser', 'j.items.find(u => u.me).id')]),
        R('Invite with a legacy role name → 400', 'ADMIN', 'POST', '/api/access/users/invite', { name: 'QA Invite', email: 'qa.invite.{{stamp}}@example.com', role: 'Super Admin' }, [st(400)]),
        R('Invite with a bad email → 400', 'ADMIN', 'POST', '/api/access/users/invite', { name: 'QA Invite', email: 'nope', role: 'EMPLOYEE' }, [st(400)]),
        R('Invite', 'ADMIN', 'POST', '/api/access/users/invite', { name: 'QA Invite {{stamp}}', email: 'qa.invite.{{stamp}}@example.com', role: 'EMPLOYEE' }, [st(201), set('invId', 'pm.response.json().id'), t('Says how they set a password', '/Forgot password|invite email/.test(j.message)')]),
        R('Same email again → 409', 'ADMIN', 'POST', '/api/access/users/invite', { name: 'QA Invite again', email: 'qa.invite.{{stamp}}@example.com', role: 'EMPLOYEE' }, [st(409)]),
        R('Listed as invited', 'ADMIN', 'GET', '/api/access/users?status=invited', undefined, [st(200), t('Invited, never signed in', `j.items.some(u => u.id === ${v('invId')} && u.invited && !u.lastLoginAt)`)]),
        R('Search', 'ADMIN', 'GET', '/api/access/users?q=qa.invite.{{stamp}}', undefined, [st(200), t('Found', `j.items.length === 1 && j.items[0].id === ${v('invId')}`)]),
        R('Change own role → 403', 'ADMIN', 'PUT', '/api/access/users/{{adminUser}}/role', { role: 'HR' }, [st(403)]),
        R('Unknown role → 400', 'ADMIN', 'PUT', '/api/access/users/{{invId}}/role', { role: 'Finance' }, [st(400)]),
        R('Assign a role', 'ADMIN', 'PUT', '/api/access/users/{{invId}}/role', { role: 'MANAGER' }, [st(200)]),
        R('Rename', 'ADMIN', 'PUT', '/api/access/users/{{invId}}', { name: 'QA Invite renamed {{stamp}}' }, [st(200)]),
        R('Account activity', 'ADMIN', 'GET', '/api/access/users/{{invId}}/activity', undefined, [st(200), t('Invite and role change in the audit', 'j.audit.some(a => /Invited/.test(a.action)) && j.audit.some(a => /role/.test(a.action)) && j.sessions.length === 0')]),
        R('Remove a login that has signed in → 409', 'ADMIN', 'DELETE', '/api/access/users/{{empUser}}', undefined, [st(409)]),
        R('Remove the unused invitation', 'ADMIN', 'DELETE', '/api/access/users/{{invId}}', undefined, [st(200)]),
        R('Gone', 'ADMIN', 'GET', '/api/access/users?q=qa.invite.{{stamp}}', undefined, [st(200), t('Not listed', 'j.items.length === 0')]),
        R('Role change ends that person\'s sessions', 'ADMIN', 'PUT', '/api/access/users/{{empUser}}/role', { role: 'HR' }, [st(200)]),
        R('Their old session no longer works', 'EMPLOYEE', 'GET', '/api/auth/me', undefined, [st(401)]),
        relogin('EMPLOYEE'),
        R('They now sign in as HR', 'EMPLOYEE', 'GET', '/api/auth/me', undefined, [st(200), t('HR', 'j.user.role === "HR"')]),
        R('Back to Employee', 'ADMIN', 'PUT', '/api/access/users/{{empUser}}/role', { role: 'EMPLOYEE' }, [st(200)]),
        relogin('EMPLOYEE'),
        R('Employee again', 'EMPLOYEE', 'GET', '/api/auth/me', undefined, [st(200), t('EMPLOYEE', 'j.user.role === "EMPLOYEE"')]),
        R('Deactivate own login → 409', 'ADMIN', 'POST', '/api/access/users/{{adminUser}}/deactivate', {}, [st(409)]),
        R('Deactivate the employee', 'ADMIN', 'POST', '/api/access/users/{{empUser}}/deactivate', {}, [st(200)]),
        R('Signed out at once', 'EMPLOYEE', 'GET', '/api/auth/me', undefined, [st(401)]),
        R('Activate', 'ADMIN', 'POST', '/api/access/users/{{empUser}}/activate', {}, [st(200)]),
        relogin('EMPLOYEE'),
      ],
    }, {
      name: '2. Permission matrix (enforced by the server)',
      item: [
        R('Matrix with the four roles', 'ADMIN', 'GET', '/api/access/permissions', undefined, [st(200), t('Four roles, policy levels', 'JSON.stringify(j.roles) === JSON.stringify(["ADMIN", "HR", "MANAGER", "EMPLOYEE"]) && j.items.find(m => m.key === "payroll").roles.MANAGER.level === "Own payslips"')]),
        R('Change Admin\'s access → 403', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'claims', role: 'ADMIN', enabled: false }, [st(403)]),
        R('Give a role more than the policy → 403', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'recruitment', role: 'EMPLOYEE', enabled: true }, [st(403)]),
        R('Change a fixed module → 403', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'employees', role: 'HR', enabled: false }, [st(403)]),
        R('Change the matrix → 403', 'HR', 'PUT', '/api/access/permissions', { module: 'claims', role: 'EMPLOYEE', enabled: false }, [st(403)]),
        R('Reimbursements before', 'EMPLOYEE', 'GET', '/api/claims?view=mine', undefined, [st(200)]),
        R('Switch Reimbursements off for employees', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'claims', role: 'EMPLOYEE', enabled: false }, [st(200)]),
        R('Employees are refused by the server', 'EMPLOYEE', 'GET', '/api/claims?view=mine', undefined, [st(403), t('Says why', '/switched off/.test(j.message)')], ['setTimeout(() => {}, 5500);']),
        R('The page is told', 'EMPLOYEE', 'GET', '/api/auth/me', undefined, [st(200), t('claims in modulesOff', 'j.modulesOff.includes("claims")')]),
        R('Managers are not affected', 'MANAGER', 'GET', '/api/claims?view=mine', undefined, [st(200)]),
        R('Switch it back on', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'claims', role: 'EMPLOYEE', enabled: true }, [st(200)]),
        R('Employees can use it again', 'EMPLOYEE', 'GET', '/api/claims?view=mine', undefined, [st(200)]),
        R('Switch Payroll off for employees', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'payroll', role: 'EMPLOYEE', enabled: false }, [st(200)]),
        R('Own payslips stay open', 'EMPLOYEE', 'GET', '/api/payroll/payslips/mine', undefined, [st(200)]),
        R('Payroll back on', 'ADMIN', 'PUT', '/api/access/permissions', { module: 'payroll', role: 'EMPLOYEE', enabled: true }, [st(200)]),
        R('Matrix shows nothing switched off', 'ADMIN', 'GET', '/api/access/permissions', undefined, [st(200), t('All on', 'j.items.every(m => Object.values(m.roles).every(c => !c.off))')]),
      ],
    }, {
      name: '3. Sessions and policy',
      item: [
        R('Session policy', 'ADMIN', 'GET', '/api/access/session-policy', undefined, [st(200), t('Idle time and rules', 'typeof j.idleMinutes === "number" && j.passwordRules.length >= 4')]),
        R('Idle time not in the list → 400', 'ADMIN', 'PUT', '/api/access/session-policy', { idleMinutes: 45 }, [st(400)]),
        R('Idle time 60 minutes', 'ADMIN', 'PUT', '/api/access/session-policy', { idleMinutes: 60 }, [st(200)]),
        R('Every page is told', 'MANAGER', 'GET', '/api/auth/me', undefined, [st(200), t('60', 'j.sessionIdleMinutes === 60')]),
        R('Back to 30', 'ADMIN', 'PUT', '/api/access/session-policy', { idleMinutes: 30 }, [st(200)]),
        R('Active sessions', 'ADMIN', 'GET', '/api/access/sessions', undefined, [st(200), t('This one is marked', 'j.items.filter(s => s.current).length === 1'), 'const j = pm.response.json();', set('mgrSession', 'j.items.find(s => s.role === "MANAGER" && !s.current).id')]),
        R('Sign out one session', 'ADMIN', 'POST', '/api/access/sessions/{{mgrSession}}/revoke', {}, [st(200)]),
        R('That session ended', 'MANAGER', 'GET', '/api/auth/me', undefined, [st(401)]),
        relogin('MANAGER'),
        R('Sign out all others → 403', 'HR', 'POST', '/api/access/sessions/revoke-others', {}, [st(403)]),
        R('Sign out all other sessions', 'ADMIN', 'POST', '/api/access/sessions/revoke-others', {}, [st(200), t('Some signed out', 'j.count >= 3')]),
        R('This Admin session still works', 'ADMIN', 'GET', '/api/auth/me', undefined, [st(200)]),
        R('Others ended', 'HR', 'GET', '/api/auth/me', undefined, [st(401)]),
        R('Only this session left', 'ADMIN', 'GET', '/api/access/sessions', undefined, [st(200), t('One', 'j.items.length === 1 && j.items[0].current')]),
      ],
    }],
  };
}

const write = (file, c) => { fs.writeFileSync(path.join(OUT, file), JSON.stringify(c, null, 2) + '\n'); console.log('wrote', file, c.item.reduce((n, f) => n + f.item.length, 0), 'requests'); };
write('Buvvas_HRMS_Shifts_Holidays.postman_collection.json', shiftsHolidays());
write('Buvvas_HRMS_Reimbursements.postman_collection.json', claims());
write('Buvvas_HRMS_Announcements.postman_collection.json', announcements());
write('Buvvas_HRMS_Helpdesk.postman_collection.json', helpdesk());
write('Buvvas_HRMS_Assets.postman_collection.json', assets());
write('Buvvas_HRMS_Recruitment.postman_collection.json', recruitment());
write('Buvvas_HRMS_Onboarding.postman_collection.json', onboarding());
write('Buvvas_HRMS_Payroll.postman_collection.json', payroll());
write('Buvvas_HRMS_Data_Security.postman_collection.json', security());
write('Buvvas_HRMS_Users_Access.postman_collection.json', access());
write('Buvvas_HRMS_Everyday.postman_collection.json', everyday({ R, RAW, st, set, t, signIn, vars }));
