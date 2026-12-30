/**
 * Buvvas CRM — user access (who can open which CRM screen, and whose records they see).
 *
 * Uses the supplier app's own roles and permissions (utils/permissions.js, Role Management screen).
 * Nothing new is stored on users or roles; this file only reads req.user.permissions from the login token.
 *
 * Two modes, so existing roles keep working exactly as before:
 *  - Old roles (only crm:read / crm:write / crm:all): crm:read = view every CRM screen, crm:write = edit every CRM screen.
 *    Whose records they see follows the data scope below, the same as for new roles.
 *  - New roles (have at least one "crm.<area>:<action>" permission): each screen is checked on its own
 *    (crm.leads:read, crm.leads:write ...). Write includes read. crm:read is still needed to open the CRM.
 *
 * Data scope (whose records someone sees in full):
 *  - all  : super-admin, '*', 'crm:*' or 'crm:all'
 *  - team : 'crm:team' — the person's own records + everyone in the same Sales Team (Masters → Salesperson)
 *  - own  : everyone else — their own records, ones they follow / are tagged on
 *
 * Leads: own  → only leads where they are the Salesperson or Presales Person 1 / 2 (no unassigned leads)
 *        team → the same for everyone in the team, plus unassigned leads (to assign them)
 * Changing the Salesperson (leads, opportunities, quotations): team and all only, see canAssign.
 */
const CrmMaster = require('./model/CrmMaster.model');
const { AppError } = require('../../middlewares/error.middleware');

const SP_TEAMS = 'Salesperson Teams';
const AREAS = ['leads', 'opps', 'quotes', 'invoices', 'products', 'masters', 'reports'];

// CRM admin powers (cancel / reopen a Sales Order, approve cancellations, create and edit salespeople): the super admin and the
// crm-admin role. Only inside the CRM: users and roles of the whole app stay with User / Role Management.
const ADMIN_ROLES = ['super-admin', 'crm-admin'];
const isCrmAdmin = (user) => [].concat((user && user.role) || []).some((r) => ADMIN_ROLES.includes(r));

const crmPerms = (user) => {
  const roles = [].concat((user && user.role) || []);
  const p = (user && user.permissions) || [];
  const full = roles.includes('super-admin') || p.includes('*') || p.includes('crm:*');
  const granular = !full && p.some((x) => typeof x === 'string' && x.startsWith('crm.'));
  return { p, full, granular };
};

/**
 * can(user, 'leads', 'write') → true / false
 * actions: read, write, plus extra ones: leads:import, leads:archive
 */
const can = (user, area, action = 'read') => {
  const { p, full, granular } = crmPerms(user);
  if (full) return true;
  if (!granular) {
    // old roles: crm:read opens everything read-only, crm:write edits everything
    if (action === 'read') return p.includes('crm:read') || p.includes('crm:write');
    return p.includes('crm:write');
  }
  const has = (a) => p.includes(`crm.${area}:${a}`) || p.includes(`crm.${area}:*`);
  if (action === 'read') {
    // anything inside an area includes reading it
    return p.some((x) => typeof x === 'string' && (x.startsWith(`crm.${area}:`)));
  }
  if (action === 'write') return has('write');
  return has(action); // import, archive …
};

// Express guard: router.post('/leads', need('leads', 'write'), …)
// "any" form: need(['leads', 'opps'], 'write') passes when one of the areas allows it.
const need = (areas, action = 'read') => (req, res, next) => {
  const list = [].concat(areas);
  if (list.some((a) => can(req.user, a, action))) return next();
  return next(new AppError('Forbidden: You do not have permission to perform this action.', 403));
};

// only lets someone in who may at least read one CRM area (or has the old crm:read / crm:write)
const enter = (req, res, next) => {
  if (AREAS.some((a) => can(req.user, a, 'read'))) return next();
  return next(new AppError('Forbidden: You do not have permission to perform this action.', 403));
};

const scopeOf = (user) => {
  const { p, full } = crmPerms(user);
  if (full || p.includes('crm:all')) return 'all';
  if (p.includes('crm:team')) return 'team';
  return 'own';
};

// user ids whose records this person sees in full (own scope: just themselves)
const teamIds = async (user) => {
  const id = String(user.id);
  const doc = await CrmMaster.findOne({ category: SP_TEAMS }).select('map').lean();
  const map = (doc && doc.map) || {};
  const mine = map[id];
  if (!mine) return [id];
  return [...new Set([id, ...Object.keys(map).filter((k) => map[k] === mine)])];
};

/**
 * The "who is asking" object the CRM services use.
 * all   → sees everything (old meaning of crm:all, unchanged)
 * ids   → user ids whose records count as "mine" (self, or self + team)
 * leadScope → true for everyone below "all": leads are limited to own, or team + unassigned
 */
const who = async (req) => {
  const u = req.user || {};
  const scope = scopeOf(u);
  const ids = scope === 'team' ? await teamIds(u) : [String(u.id)];
  return { id: u.id, name: u.name, sa: isCrmAdmin(u), all: scope === 'all', scope, ids, leadScope: scope !== 'all' };
};

// is this owner id one of "mine"?
const rid = (v) => String((v && v._id) || v || '');
const mine = (u, v) => !!v && (u.ids || [String(u.id)]).includes(rid(v));

// salespeople (own scope) may not change who a record belongs to; integrations have no scope and are not limited
const canAssign = (u) => !u || u.scope !== 'own';

// leads: who may see a lead. Having created or generated it is not enough once it belongs to someone else.
const leadVisible = (l, u) => {
  if (!u || !u.leadScope) return true;
  if (!l.salesperson && u.scope === 'team') return true; // team leads see unassigned leads so they can assign them
  return mine(u, l.salesperson) || mine(u, l.presales1) || mine(u, l.presales2);
};
const leadFilter = (u) => {
  if (!u || !u.leadScope) return {};
  const ids = u.ids;
  return { $or: [...(u.scope === 'team' ? [{ salesperson: null }] : []), { salesperson: { $in: ids } }, { presales1: { $in: ids } }, { presales2: { $in: ids } }] };
};

// opportunities in full (with their quotations and invoices): salesperson, Presales Person 1 / 2, tagged people, and "all"
const oppVisible = (o, u) => !u || u.all || mine(u, o.salesperson) || mine(u, o.presales1) || mine(u, o.presales2) || (o.followers || []).some((f) => rid(f) === String(u.id));
const oppFilter = (u) => {
  const ids = u.ids || [String(u.id)];
  return { $or: [{ salesperson: { $in: ids } }, { presales1: { $in: ids } }, { presales2: { $in: ids } }, { followers: u.id }] };
};

// names of the roles that can open the CRM at all (super-admin, '*', crm:* / crm:read / crm.<area>:…).
// Used so leads, dropdowns and round robin never go to someone without CRM access (e.g. Support staff).
const crmRoleSet = async () => {
  const Role = require('../roles/role.model');
  const roles = await Role.find({}).select('name permissions').lean();
  const ok = (p) => typeof p === 'string' && (p === '*' || p.startsWith('crm:') || p.startsWith('crm.'));
  return new Set(['super-admin', ...roles.filter((r) => (r.permissions || []).some(ok)).map((r) => r.name)]);
};
const hasCrm = (user, set) => [].concat((user && user.role) || []).some((r) => set.has(r));

// managers approve discounts above the limit (cancelling a confirmed Sales Order is for the super admin and CRM admin, see `sa` in who()): all-records or team scope
const isManager = (u) => !!u && (u.all || u.scope === 'all' || u.scope === 'team');

module.exports = { can, need, enter, who, scopeOf, mine, rid, leadVisible, leadFilter, oppVisible, oppFilter, canAssign, AREAS, crmRoleSet, hasCrm, isManager, isCrmAdmin, ADMIN_ROLES };

/**
 * Three ready-made CRM roles, added once if a role with that name does not exist yet.
 * Existing roles are never changed; admins can edit or delete these on the Role Management screen.
 */
const READY_ROLES = [
  {
    name: 'crm-sales-executive',
    description: 'CRM salesperson: own leads, opportunities and quotations; views invoices.',
    permissions: ['crm:read', 'crm.leads:write', 'crm.opps:write', 'crm.quotes:write', 'crm.invoices:read'],
  },
  {
    name: 'crm-sales-manager',
    description: 'CRM team lead: everything of the sales team, invoices, import and reports.',
    permissions: ['crm:read', 'crm:team', 'crm.leads:write', 'crm.leads:import', 'crm.leads:archive', 'crm.opps:write',
      'crm.quotes:write', 'crm.invoices:write', 'crm.reports:read'],
  },
  {
    name: 'crm-admin',
    description: 'CRM admin: all CRM records, masters, products and reports.',
    permissions: ['crm:read', 'crm:all', 'crm.leads:write', 'crm.leads:import', 'crm.leads:archive', 'crm.opps:write', 'crm.quotes:write',
      'crm.invoices:write', 'crm.products:write', 'crm.masters:write', 'crm.reports:read'],
  },
];
const ensureRoles = () => {
  const Role = require('../roles/role.model');
  Promise.all(READY_ROLES.map((r) => Role.updateOne({ name: r.name }, { $setOnInsert: { ...r, isSystem: false, isActive: true } }, { upsert: true })))
    .catch((e) => console.warn('[crm] ready-made roles not added:', e.message));
};

module.exports.ensureRoles = ensureRoles;
module.exports.READY_ROLES = READY_ROLES;
