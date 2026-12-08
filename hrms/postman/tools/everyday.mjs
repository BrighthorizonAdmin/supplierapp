// The "Everyday" collection: notifications, punch, overtime, leave extras, company policies, resignation, performance,
// reminders and scheduled reports. Called by build-collections.mjs, which passes its helpers in.
export default function everyday({ R, RAW, st, set, t, signIn, vars }) {
  const v = k => `pm.collectionVariables.get("${k}")`;
  const file = (fields, f) => ({ __form: [...Object.entries(fields), ...(f ? [['file', f, true]] : [])] });
  const bell = (role, label, text) => R(label, role, 'GET', '/api/notifications', undefined, [st(200), t('Notification arrived', `j.unread > 0 && j.items.some(n => ${text}.test(n.text))`)]);
  const oneOf = (...codes) => `pm.test("Status is ${codes.join(' or ')}", () => pm.expect(${JSON.stringify(codes)}).to.include(pm.response.code));`;
  const leaveId = k => ['const lj = pm.response.json();', set(k, 'lj.id || (lj.leave && lj.leave.id) || (lj.item && lj.item.id)')];
  const plan = { reason: 'Postman test: response times', actions: ['Daily review', 'Weekly call'], start: '{{today}}', end: '{{in40}}' };
  const edit = { employeeId: '{{empId}}', date: '{{today}}', checkIn: '09:00', checkOut: '18:00', reason: 'Postman test' };

  const notifications = {
    name: '1. Notifications',
    item: [
      R('Without a valid sign-in → 401', 'NONE', 'GET', '/api/notifications', undefined, [st(401),
        'const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };',
        // leave dates that stay inside one year
        'let n = 40; while (d(n).slice(0, 4) !== d(n + 3).slice(0, 4)) n += 4;',
        set('in40', 'd(n)'), set('in41', 'd(n + 1)'), set('in43', 'd(n + 3)'), set('year', 'd(0).slice(0, 4)')]),
      ...['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'].map(r => R('Own notifications', r, 'GET', '/api/notifications', undefined, [st(200), t('List and unread count', 'Array.isArray(j.items) && Number.isInteger(j.unread)')])),
      R('Mark read without IDs → 400', 'EMPLOYEE', 'POST', '/api/notifications/read', {}, [st(400)]),
      R('Mark all read', 'EMPLOYEE', 'POST', '/api/notifications/read', { all: true }, [st(200)]),
      R('Nothing unread', 'EMPLOYEE', 'GET', '/api/notifications', undefined, [st(200), t('Zero unread', 'j.unread === 0')]),
    ],
  };

  const attendance = {
    name: '2. Punch, HR edit, overtime',
    item: [
      R('Check out before check-in → 409', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'out' }, [st(409)]),
      R('Unknown action → 400', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'teleport' }, [st(400)]),
      R('Check in', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'in', checkIn: '05:00', employeeId: '{{mgrId}}' }, [st(200), t('Server time is used, not the one sent', 'j.item.checkIn !== "05:00"')]),
      R('Check in again → 409', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'in' }, [st(409)]),
      R('Break', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'break' }, [st(200), t('On break', 'j.item.onBreak === true')]),
      R('Break over', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'break' }, [st(200), t('Back', 'j.item.onBreak === false')]),
      R('Check out', 'EMPLOYEE', 'POST', '/api/attendance/punch', { action: 'out' }, [st(200)]),
      R('Saved for the employee', 'EMPLOYEE', 'GET', '/api/attendance/today', undefined, [st(200), t('In and out stored', '!!j.item.checkIn && !!j.item.checkOut')]),
      R('The employee ID sent was ignored', 'MANAGER', 'GET', '/api/attendance/today', undefined, [st(200), t('Manager has no punch', '!j.item || !j.item.checkIn')]),
      ...['MANAGER', 'EMPLOYEE'].map(r => R('Edit someone\'s times → 403', r, 'PUT', '/api/attendance/records', edit, [st(403)])),
      R('Check-out before check-in → 400', 'HR', 'PUT', '/api/attendance/records', { ...edit, checkIn: '18:00', checkOut: '09:00' }, [st(400)]),
      R('Without a reason → 400', 'HR', 'PUT', '/api/attendance/records', { ...edit, reason: '' }, [st(400)]),
      R('HR edits the times', 'HR', 'PUT', '/api/attendance/records', { ...edit, breakMinutes: 60, reason: 'Postman test: forgot to punch' }, [st(200)]),
      R('New times stored', 'EMPLOYEE', 'GET', '/api/attendance/today', undefined, [st(200), t('09:00–18:00, 8 h worked', 'j.item.checkIn === "09:00" && j.item.checkOut === "18:00" && j.item.workedMinutes === 480')]),
      bell('EMPLOYEE', 'The employee is told', '/attendance for .* was changed/'),
      R('Overtime of 9 hours → 400', 'EMPLOYEE', 'POST', '/api/attendance/overtime', { date: '{{past2}}', hours: 9, reason: 'Postman test' }, [st(400)]),
      R('Overtime for someone else → 403', 'EMPLOYEE', 'POST', '/api/attendance/overtime', { employeeId: '{{mgrId}}', date: '{{past2}}', hours: 1, reason: 'Postman test' }, [st(403)]),
      R('Claim overtime', 'EMPLOYEE', 'POST', '/api/attendance/overtime', { date: '{{past2}}', hours: 1.5, reason: 'Postman test: stock count' }, [st(201), set('otId', 'pm.response.json().id')]),
      R('Same day again → 409', 'EMPLOYEE', 'POST', '/api/attendance/overtime', { date: '{{past2}}', hours: 1, reason: 'Postman test' }, [st(409)]),
      R('Approve own → 403', 'EMPLOYEE', 'POST', '/api/attendance/overtime/{{otId}}/approve', {}, [st(403)]),
      R('Team overtime → 403', 'EMPLOYEE', 'GET', '/api/attendance/overtime?view=team', undefined, [st(403)]),
      R('Record for someone outside the team → 403', 'MANAGER', 'POST', '/api/attendance/overtime', { employeeId: '{{outsiderId}}', date: '{{past2}}', hours: 1, reason: 'Postman test' }, [st(403)]),
      R('Reject without a reason → 400', 'MANAGER', 'POST', '/api/attendance/overtime/{{otId}}/reject', {}, [st(400)]),
      R('Reminder about overtime (HR → the manager)', 'HR', 'POST', '/api/notifications/remind', { kind: 'overtime' }, [st(200), t('At least one person', 'j.sent >= 1')]),
      bell('MANAGER', 'The manager got the reminder', '/Reminder: \\d+ overtime claims? waiting/'),
      R('Same reminder again: not repeated', 'HR', 'POST', '/api/notifications/remind', { kind: 'overtime' }, [st(200), t('Nobody twice', 'j.sent === 0 && /Already reminded/.test(j.message)')]),
      R('Approve', 'MANAGER', 'POST', '/api/attendance/overtime/{{otId}}/approve', {}, [st(200)]),
      R('Approve again → 409', 'HR', 'POST', '/api/attendance/overtime/{{otId}}/approve', {}, [st(409)]),
    ],
  };

  const leave = {
    name: '3. Leave: policy, edit, document, HR cancel',
    item: [
      R('Policy (everyone)', 'EMPLOYEE', 'GET', '/api/leaves/policy', undefined, [st(200), set('cdays', 'String(pm.response.json().items.find(p => p.type === "Casual leave").days)')]),
      ...['MANAGER', 'EMPLOYEE'].map(r => R('Change policy → 403', r, 'PUT', '/api/leaves/policy', { items: [{ type: 'Casual leave', days: 30 }] }, [st(403)])),
      R('61 days → 400', 'HR', 'PUT', '/api/leaves/policy', { items: [{ type: 'Casual leave', days: 61 }] }, [st(400)]),
      R('Change to 20 days', 'HR', 'PUT', '/api/leaves/policy', { items: [{ type: 'Casual leave', days: 20 }] }, [st(200)]),
      R('Everyone sees the new policy', 'EMPLOYEE', 'GET', '/api/leaves/policy', undefined, [st(200), t('20 days', 'j.items.find(p => p.type === "Casual leave").days === 20')]),
      R('Change it back', 'HR', 'PUT', '/api/leaves/policy', { items: [{ type: 'Casual leave', days: '{{cdays}}' }] }, [st(200)]),
      R('Apply', 'EMPLOYEE', 'POST', '/api/leaves', { type: 'Loss of pay', from: '{{in40}}', to: '{{in40}}', reason: 'Postman test' }, [st(201), ...leaveId('lvId')]),
      R('Someone else edits it → 403', 'MANAGER', 'PUT', '/api/leaves/{{lvId}}', { from: '{{in41}}', to: '{{in41}}', reason: 'Postman test' }, [st(403)]),
      R('End before start → 400', 'EMPLOYEE', 'PUT', '/api/leaves/{{lvId}}', { from: '{{in41}}', to: '{{in40}}', reason: 'Postman test' }, [st(400)]),
      R('Move it by a day', 'EMPLOYEE', 'PUT', '/api/leaves/{{lvId}}', { from: '{{in41}}', to: '{{in41}}', reason: 'Postman test: moved' }, [st(200)]),
      R('Saved', 'EMPLOYEE', 'GET', '/api/leaves/mine', undefined, [st(200), t('New date', `(j.items || j.leaves).find(l => l.id === ${v('lvId')}).from === ${v('in41')}`)]),
      R('HR cancel → 403', 'MANAGER', 'POST', '/api/leaves/{{lvId}}/hr-cancel', { reason: 'Postman test' }, [st(403)]),
      R('Reminder about leave', 'HR', 'POST', '/api/notifications/remind', { kind: 'leave' }, [st(200), t('Sent', 'j.sent >= 1')]),
      R('Manager approves', 'MANAGER', 'POST', '/api/manager/leaves/{{lvId}}/approve', {}, [st(200)]),
      R('Edit after approval → 409', 'EMPLOYEE', 'PUT', '/api/leaves/{{lvId}}', { from: '{{in40}}', to: '{{in40}}', reason: 'Postman test' }, [st(409)]),
      R('HR approves', 'HR', 'POST', '/api/leaves/{{lvId}}/hr-approve', {}, [st(200)]),
      R('HR cancel without a reason → 400', 'HR', 'POST', '/api/leaves/{{lvId}}/hr-cancel', {}, [st(400)]),
      R('HR cancels approved leave', 'HR', 'POST', '/api/leaves/{{lvId}}/hr-cancel', { reason: 'Postman test' }, [st(200)]),
      R('Cancel again → 409', 'HR', 'POST', '/api/leaves/{{lvId}}/hr-cancel', { reason: 'Postman test' }, [st(409)]),
      R('Sick leave of 4 days without a document → 400', 'EMPLOYEE', 'POST', '/api/leaves', { type: 'Sick leave', from: '{{in40}}', to: '{{in43}}', reason: 'Postman test' }, [st(400)]),
      R('Sick leave of 1 day', 'EMPLOYEE', 'POST', '/api/leaves', { type: 'Sick leave', from: '{{in40}}', to: '{{in40}}', reason: 'Postman test' }, [st(201), ...leaveId('sickId')]),
      R('Make it 4 days without a document → 400', 'EMPLOYEE', 'PUT', '/api/leaves/{{sickId}}', { from: '{{in40}}', to: '{{in43}}', reason: 'Postman test' }, [st(400), t('Asks for the document', '/needs a document/.test(j.message)')]),
      R('Not a real PDF → 400', 'EMPLOYEE', 'PUT', '/api/leaves/{{sickId}}/attachment', file({}, 'not-a-bill.pdf'), [st(400)]),
      R('Attach to someone else\'s → 403', 'MANAGER', 'PUT', '/api/leaves/{{sickId}}/attachment', file({}, 'bill-a.pdf'), [st(403)]),
      R('Attach the document', 'EMPLOYEE', 'PUT', '/api/leaves/{{sickId}}/attachment', file({}, 'bill-a.pdf'), [st(200)]),
      R('The manager can open it', 'MANAGER', 'GET', '/api/leaves/{{sickId}}/attachment', undefined, [RAW, st(200), 'pm.test("PDF", () => pm.expect(pm.response.headers.get("Content-Type")).to.include("pdf"));']),
      R('Cancel own', 'EMPLOYEE', 'POST', '/api/leaves/{{sickId}}/cancel', {}, [st(200)]),
    ],
  };

  const delegation = {
    name: '4. Approval delegation',
    item: [
      R('HR employee ID', 'HR', 'GET', '/api/employees/me', undefined, [st(200), set('hrId', 'pm.response.json().employee.id')]),
      R('Delegate → 403', 'EMPLOYEE', 'POST', '/api/leaves/delegations', { to: '{{hrId}}', start: '{{today}}', end: '{{in3}}' }, [st(403)]),
      R('To myself → 400', 'MANAGER', 'POST', '/api/leaves/delegations', { to: '{{mgrId}}', start: '{{today}}', end: '{{in3}}' }, [st(400)]),
      R('To someone who cannot approve → 400', 'MANAGER', 'POST', '/api/leaves/delegations', { to: '{{empId}}', start: '{{today}}', end: '{{in3}}' }, [st(400)]),
      R('To HR', 'MANAGER', 'POST', '/api/leaves/delegations', { to: '{{hrId}}', start: '{{today}}', end: '{{in3}}', note: 'Postman test' }, [st(201), set('dgId', 'pm.response.json().id')]),
      R('Overlapping dates → 409', 'MANAGER', 'POST', '/api/leaves/delegations', { to: '{{hrId}}', start: '{{tomorrow}}', end: '{{in3}}' }, [st(409)]),
      R('Remove someone else\'s → 403', 'EMPLOYEE', 'DELETE', '/api/leaves/delegations/{{dgId}}', undefined, [st(403)]),
      R('Not visible to others', 'EMPLOYEE', 'GET', '/api/leaves/delegations', undefined, [st(200), t('Not listed', `!j.items.some(d => d.id === ${v('dgId')})`)]),
      R('Remove', 'MANAGER', 'DELETE', '/api/leaves/delegations/{{dgId}}', undefined, [st(200)]),
      R('Gone → 404', 'MANAGER', 'DELETE', '/api/leaves/delegations/{{dgId}}', undefined, [st(404)]),
    ],
  };

  const mine = p => `(p => ${p})(j.items.find(p => p.id === ${v('polId')}))`;
  const policies = {
    name: '5. Company policies',
    item: [
      ...['MANAGER', 'EMPLOYEE'].map(r => R('Publish → 403', r, 'POST', '/api/policies', file({ title: 'QA Policy {{stamp}}' }, 'bill-a.pdf'), [st(403)])),
      R('Not a real PDF → 400', 'HR', 'POST', '/api/policies', file({ title: 'QA Policy {{stamp}}' }, 'not-a-bill.pdf'), [st(400)]),
      R('Publish', 'HR', 'POST', '/api/policies', file({ title: 'QA Policy {{stamp}}' }, 'bill-a.pdf'), [st(201), set('polId', 'pm.response.json().id')]),
      R('Same name → 409', 'HR', 'POST', '/api/policies', file({ title: 'qa policy {{stamp}}' }, 'bill-a.pdf'), [st(409)]),
      bell('EMPLOYEE', 'Everyone is told', '/New company policy: QA Policy/'),
      R('Read it', 'EMPLOYEE', 'GET', '/api/policies/{{polId}}/download', undefined, [RAW, st(200)]),
      R('Acknowledge', 'EMPLOYEE', 'POST', '/api/policies/{{polId}}/acknowledge', {}, [st(200)]),
      R('HR sees who has', 'HR', 'GET', '/api/policies', undefined, [st(200), t('Employee listed', mine(`p.acknowledged.includes(${v('empName')})`))]),
      R('Others do not see who has', 'EMPLOYEE', 'GET', '/api/policies', undefined, [st(200), t('No names', mine('p.acknowledgedByMe === true && p.acknowledged === undefined && p.notYet === undefined'))]),
      R('New version', 'HR', 'POST', '/api/policies/{{polId}}/versions', file({ note: 'Postman test' }, 'bill-b.pdf'), [st(200)]),
      R('Has to be acknowledged again', 'EMPLOYEE', 'GET', '/api/policies', undefined, [st(200), t('Version 2, not acknowledged', mine('p.version === 2 && p.acknowledgedByMe === false'))]),
      R('Remind → 403', 'EMPLOYEE', 'POST', '/api/policies/{{polId}}/remind', {}, [st(403)]),
      R('Remind', 'HR', 'POST', '/api/policies/{{polId}}/remind', {}, [st(200)]),
      R('Remove → 403', 'MANAGER', 'DELETE', '/api/policies/{{polId}}', undefined, [st(403)]),
      R('Remove', 'HR', 'DELETE', '/api/policies/{{polId}}', undefined, [st(200)]),
      R('Gone → 404', 'EMPLOYEE', 'GET', '/api/policies/{{polId}}/download', undefined, [st(404)]),
    ],
  };

  const exit = {
    name: '6. Resignation and settlement',
    item: [
      R('Last day in the past → 400', 'EMPLOYEE', 'POST', '/api/exits/resign', { lwd: '{{past2}}', reason: 'Postman test' }, [st(400)]),
      R('Resign', 'EMPLOYEE', 'POST', '/api/exits/resign', { lwd: '{{in3}}', reason: 'Postman test', employeeId: '{{mgrId}}' }, [st(201), t('Own resignation, waiting for HR', `j.exit.status === "Pending approval" && JSON.stringify(j.exit).includes(${v('empName')})`), set('exId', 'pm.response.json().exit.id')]),
      R('Again → 409', 'EMPLOYEE', 'POST', '/api/exits/resign', { lwd: '{{in3}}', reason: 'Postman test' }, [st(409)]),
      R('Approve own → 403', 'EMPLOYEE', 'POST', '/api/exits/{{exId}}/approve', {}, [st(403)]),
      R('Withdraw', 'EMPLOYEE', 'POST', '/api/exits/{{exId}}/withdraw-mine', {}, [st(200)]),
      R('Resign again', 'EMPLOYEE', 'POST', '/api/exits/resign', { lwd: '{{in3}}', reason: 'Postman test' }, [st(201), set('exId', 'pm.response.json().exit.id')]),
      R('HR approves', 'HR', 'POST', '/api/exits/{{exId}}/approve', {}, [st(200)]),
      R('Withdraw after approval → 409', 'EMPLOYEE', 'POST', '/api/exits/{{exId}}/withdraw-mine', {}, [st(409)]),
      R('Reminder for an unknown exit → 404', 'HR', 'POST', '/api/notifications/remind', { kind: 'exit', ref: 'EX99999' }, [st(404)]),
      R('Reminder about the exit', 'HR', 'POST', '/api/notifications/remind', { kind: 'exit', ref: '{{exId}}' }, [st(200), t('The manager is reminded', 'j.sent >= 1')]),
      ...['MANAGER', 'EMPLOYEE'].map(r => R('Settlement estimate → 403', r, 'GET', '/api/exits/{{exId}}/fnf-estimate', undefined, [st(403)])),
      R('Settlement estimate (no invented salary)', 'HR', 'GET', '/api/exits/{{exId}}/fnf-estimate', undefined, [st(200), t('Figures, or a message that salary is missing', 'j.estimate ? j.estimate.lines.length > 0 : /no salary information/.test(j.message)')]),
      R('No amount → 400', 'HR', 'PUT', '/api/exits/{{exId}}/fnf', { status: 'In progress' }, [st(400)]),
      R('In progress', 'HR', 'PUT', '/api/exits/{{exId}}/fnf', { amount: 25000, status: 'In progress' }, [st(200)]),
      R('Paid → 403 for HR', 'HR', 'PUT', '/api/exits/{{exId}}/fnf', { amount: 25000, status: 'Paid' }, [st(403)]),
      R('Paid (Admin)', 'ADMIN', 'PUT', '/api/exits/{{exId}}/fnf', { amount: 25000, status: 'Paid' }, [st(200), t('Checklist ticked', 'j.exit.checklist.find(c => /Full and final/.test(c.t)).done === true')]),
      R('Change after payment → 409', 'ADMIN', 'PUT', '/api/exits/{{exId}}/fnf', { amount: 1, status: 'Paid' }, [st(409)]),
      R('HR withdraws the test exit', 'HR', 'POST', '/api/exits/{{exId}}/withdraw', {}, [st(200)]),
    ],
  };

  const performance = {
    name: '7. Performance',
    item: [
      R('Goal without a due date → 400', 'EMPLOYEE', 'POST', '/api/performance/goals', { title: 'Postman test goal' }, [st(400)]),
      R('Own goal', 'EMPLOYEE', 'POST', '/api/performance/goals', { title: 'Postman test goal', kpi: 'Demos', target: '10', weight: 10, due: '{{in40}}', employeeId: '{{mgrId}}' }, [st(201), set('goalId', 'pm.response.json().id')]),
      R('Progress on someone else\'s goal → 404', 'MANAGER', 'PATCH', '/api/performance/goals/{{goalId}}', { progress: 50 }, [st(404)]),
      R('Progress 140% → 400', 'EMPLOYEE', 'PATCH', '/api/performance/goals/{{goalId}}', { progress: 140 }, [st(400)]),
      R('Progress 40%', 'EMPLOYEE', 'PATCH', '/api/performance/goals/{{goalId}}', { progress: 40 }, [st(200)]),
      R('Start a cycle → 403', 'MANAGER', 'POST', '/api/performance/cycles', { name: 'QA {{stamp}}' }, [st(403)]),
      R('Start a cycle', 'HR', 'POST', '/api/performance/cycles', { name: 'QA {{stamp}}' }, [st(201)]),
      R('Same name → 409', 'HR', 'POST', '/api/performance/cycles', { name: 'QA {{stamp}}' }, [st(409)]),
      R('It is the current one', 'EMPLOYEE', 'GET', '/api/performance/cycles', undefined, [st(200), t('Current', `j.current === "QA " + ${v('stamp')}`)]),
      R('Reminder about reviews', 'HR', 'POST', '/api/notifications/remind', { kind: 'review' }, [st(200), t('Sent', 'j.sent >= 1')]),
      R('Plan for myself → 403', 'MANAGER', 'POST', '/api/performance/plans', { employeeId: '{{mgrId}}', ...plan }, [st(403)]),
      R('Plan outside the team → refused', 'MANAGER', 'POST', '/api/performance/plans', { employeeId: '{{outsiderId}}', ...plan }, [oneOf(403, 404)]),
      R('Plan by an employee → refused', 'EMPLOYEE', 'POST', '/api/performance/plans', { employeeId: '{{mgrId}}', ...plan }, [oneOf(403, 404)]),
      R('Start a plan', 'MANAGER', 'POST', '/api/performance/plans', { employeeId: '{{empId}}', ...plan }, [st(201), set('pipId', 'pm.response.json().id')]),
      R('Second active plan → 409', 'HR', 'POST', '/api/performance/plans', { employeeId: '{{empId}}', ...plan }, [st(409)]),
      R('The employee sees only their own', 'EMPLOYEE', 'GET', '/api/performance/plans', undefined, [st(200), t('Only own', `j.items.length > 0 && j.items.every(p => p.employeeId === ${v('empId')})`)]),
      R('Own check-in → 403', 'EMPLOYEE', 'POST', '/api/performance/plans/{{pipId}}/checkins', { note: 'Postman test' }, [st(403)]),
      R('Check-in', 'MANAGER', 'POST', '/api/performance/plans/{{pipId}}/checkins', { note: 'Postman test: better' }, [st(200)]),
      R('Outcome', 'MANAGER', 'POST', '/api/performance/plans/{{pipId}}/outcome', { outcome: 'Completed', note: 'Postman test' }, [st(200)]),
      R('Outcome again → 409', 'HR', 'POST', '/api/performance/plans/{{pipId}}/outcome', { outcome: 'Not met', note: 'Postman test' }, [st(409)]),
      R('Development action', 'EMPLOYEE', 'POST', '/api/performance/development', { kind: 'Training', action: 'Postman test course', due: '{{in40}}' }, [st(201), set('devId', 'pm.response.json().id')]),
      R('Done', 'MANAGER', 'PATCH', '/api/performance/development/{{devId}}', { status: 'Done' }, [st(200)]),
      R('Saved', 'EMPLOYEE', 'GET', '/api/performance/development', undefined, [st(200), t('Done', `j.items.find(d => d.id === ${v('devId')}).status === "Done"`)]),
    ],
  };

  const weekly = { report: 'headcount', frequency: 'Weekly, Monday 9 AM', recipients: 'HR team' };
  const isCsv = 'pm.test("CSV with a header", () => { pm.expect(pm.response.headers.get("Content-Type")).to.include("text/csv"); pm.expect(pm.response.text()).to.match(/^\\ufeff?"/); });';
  const reports = {
    name: '8. Reminders and scheduled reports',
    item: [
      R('Reminder → 403', 'EMPLOYEE', 'POST', '/api/notifications/remind', { kind: 'leave' }, [st(403)]),
      R('Unknown reminder → 400', 'HR', 'POST', '/api/notifications/remind', { kind: 'constructor' }, [st(400)]),
      ...['profile', 'payroll', 'ticket', 'document'].map(k => R(`Reminder "${k}" → 403`, 'MANAGER', 'POST', '/api/notifications/remind', { kind: k }, [st(403)])),
      R('Requisition reminder → 403 for HR', 'HR', 'POST', '/api/notifications/remind', { kind: 'requisition' }, [st(403)]),
      R('Probation of someone outside the team → 404', 'MANAGER', 'POST', '/api/notifications/remind', { kind: 'probation', ref: '{{outsiderId}}' }, [st(404)]),
      ...['leave', 'correction', 'claim', 'overtime', 'profile', 'requisition', 'review', 'payroll', 'ticket', 'document'].map(k => R(`Reminder "${k}" answers`, 'ADMIN', 'POST', '/api/notifications/remind', { kind: k }, [st(200), t('Says how many people', 'Number.isInteger(j.sent) && !!j.message')])),
      ...['MANAGER', 'EMPLOYEE'].flatMap(r => [
        R('Schedules → 403', r, 'GET', '/api/reports/schedules', undefined, [st(403)]),
        R('Payroll report → 403', r, 'GET', '/api/reports/payroll.csv', undefined, [st(403)]),
        R('Schedule → 403', r, 'POST', '/api/reports/schedules', weekly, [st(403)]),
      ]),
      R('Unknown report → 400', 'HR', 'POST', '/api/reports/schedules', { ...weekly, report: 'constructor' }, [st(400)]),
      R('An outside address → 400', 'HR', 'POST', '/api/reports/schedules', { ...weekly, recipients: 'someone@example.org' }, [st(400), t('Says why', '/people with a login/.test(j.message)')]),
      R('Payroll to managers → 400', 'HR', 'POST', '/api/reports/schedules', { ...weekly, report: 'payroll', recipients: 'All managers' }, [st(400), t('Says why', '/only to HR and Admin/.test(j.message)')]),
      R('Payroll to one manager\'s email → 400', 'HR', 'POST', '/api/reports/schedules', { ...weekly, report: 'payroll', recipients: '{{managerEmail}}' }, [st(400)]),
      R('Schedule headcount', 'HR', 'POST', '/api/reports/schedules', { ...weekly, recipients: 'HR team, All managers' }, [st(201), t('Next run is a Monday in the future', 'new Date(j.item.nextRunAt) > new Date() && new Date(j.item.nextRunAt).getDay() === 1'), set('rsId', 'pm.response.json().item.id')]),
      R('Listed', 'ADMIN', 'GET', '/api/reports/schedules', undefined, [st(200), t('There', `j.items.some(s => s.id === ${v('rsId')})`)]),
      R('Send now: says whether it was really sent', 'HR', 'POST', '/api/reports/schedules/{{rsId}}/run', {}, [st(200), t('Sent, or not sent with the reason', '/^(Sent to \\d+|Not sent: .+)/.test(j.message)')]),
      R('Stop', 'HR', 'DELETE', '/api/reports/schedules/{{rsId}}', undefined, [st(200)]),
      R('Stop again → 404', 'HR', 'DELETE', '/api/reports/schedules/{{rsId}}', undefined, [st(404)]),
      ...['headcount', 'leave', 'attendance', 'turnover', 'recruitment', 'payroll', 'joiners', 'grade', 'tenure', 'overtime', 'liability', 'sources', 'helpdesk'].map(k => R(`Report ${k}`, 'HR', 'GET', `/api/reports/${k}.csv`, undefined, [RAW, st(200), isCsv])),
      R('Unknown report → 404', 'HR', 'GET', '/api/reports/salaries.csv', undefined, [st(404)]),
      R('Attendance trend from the records', 'HR', 'GET', '/api/reports/attendance-trend', undefined, [st(200), t('Six months; no figure without records', 'j.items.length === 6 && j.items.every(x => x.days ? x.pct >= 0 && x.pct <= 100 : x.pct === null)')]),
    ],
  };

  const oneWay = {
    name: '9. ONE-WAY: leave year-end and attendance lock (only on a copy of the database)',
    item: [
      ...['MANAGER', 'EMPLOYEE'].flatMap(r => [
        R('Year-end → 403', r, 'POST', '/api/leaves/year-end', { year: '{{year}}' }, [st(403)]),
        R('Lock → 403', r, 'PUT', '/api/attendance/lock', { date: '{{tomorrow}}' }, [st(403)]),
      ]),
      R('A future year → 400', 'HR', 'POST', '/api/leaves/year-end', { year: 2099 }, [st(400)]),
      R('Preview', 'HR', 'GET', '/api/leaves/year-end', undefined, [st(200), t('Adds up for everyone', 'j.done === false && j.rows.length > 0 && j.rows.every(r => Math.abs(r.carry + r.encash + r.lapse - r.earnedLeft) < 0.01)')]),
      R('Close the year (from December; before that 409)', 'HR', 'POST', '/api/leaves/year-end', { year: '{{year}}' }, ['pm.test("200 in December, else 409", () => pm.response.to.have.status(new Date().getMonth() === 11 ? 200 : 409));']),
      R('Again → 409', 'ADMIN', 'POST', '/api/leaves/year-end', { year: '{{year}}' }, [st(409)]),
      R('Lock date not a date → 400', 'HR', 'PUT', '/api/attendance/lock', { date: 'soon' }, [st(400)]),
      R('Lock date years ahead → 400', 'HR', 'PUT', '/api/attendance/lock', { date: '2099-01-31' }, [st(400)]),
      R('Set the lock date two months ahead', 'HR', 'PUT', '/api/attendance/lock', { date: '{{in70}}' }, [st(200)]),
      R('Move it back → 409', 'ADMIN', 'PUT', '/api/attendance/lock', { date: '{{today}}' }, [st(409)]),
      R('Edit a locked day → 409', 'HR', 'PUT', '/api/attendance/records', edit, [st(409)]),
      R('Overtime on a locked day → 409', 'EMPLOYEE', 'POST', '/api/attendance/overtime', { date: '{{today}}', hours: 1, reason: 'Postman test' }, [st(409)]),
    ],
  };

  return {
    info: {
      name: 'Buvvas_HRMS_Everyday', _postman_id: 'buvvas-hrms-everyday', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      description: 'Notifications, punch in/out, HR time edits, overtime, leave policy/edit/document/HR cancel/delegation/year-end, company policies, resignation and settlement, own goals, review cycles, improvement plans, development actions, reminders and scheduled reports, for all four roles. Fill the four *Password variables; use postman/samples/bills as the working folder. RUN IT ON A COPY OF THE DATABASE: it creates test records, and folder 9 sets the attendance lock date and closes the leave year, which cannot be undone in the app. The test employee must not have checked in today.',
    },
    variable: vars(['empId', 'empName', 'empDept', 'empOffice', 'mgrId', 'teamIds', 'teamMemberId', 'outsiderId', 'today', 'tomorrow', 'in3', 'in40', 'in41', 'in43', 'in70', 'past2', 'optDate', 'fixDate', 'stamp', 'year', 'cdays', 'lvId', 'sickId', 'hrId', 'dgId', 'otId', 'polId', 'exId', 'goalId', 'pipId', 'devId', 'rsId']),
    item: [signIn(), notifications, attendance, leave, delegation, policies, exit, performance, reports, oneWay],
  };
}
