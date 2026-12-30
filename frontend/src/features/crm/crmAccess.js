// Buvvas CRM — what the signed-in user may open and change (same rules as backend/modules/crm/crm.access.js).
// Uses the permissions from the supplier login (Role Management). Old roles: crm:read = view all, crm:write = edit all.
// Roles with per-screen permissions (crm.leads:write …) are checked screen by screen; write includes read.
import { useMemo } from 'react';
import { useSelector } from 'react-redux';

export const crmCan = (perms, role) => {
  const p = Array.isArray(perms) ? perms : [];
  const full = [].concat(role || []).includes('super-admin') || p.includes('*') || p.includes('crm:*');
  const granular = !full && p.some((x) => typeof x === 'string' && x.startsWith('crm.'));
  const can = (area, action = 'read') => {
    if (full) return true;
    if (!granular) return action === 'read' ? p.includes('crm:read') || p.includes('crm:write') : p.includes('crm:write');
    if (action === 'read') return p.some((x) => typeof x === 'string' && x.startsWith(`crm.${area}:`));
    return p.includes(`crm.${area}:${action}`) || p.includes(`crm.${area}:*`);
  };
  const scope = full || p.includes('crm:all') ? 'all' : p.includes('crm:team') ? 'team' : 'own';
  // changing the Salesperson on leads, opportunities and quotations: team leads and admins only (same rule as the server)
  // the super admin and the crm-admin role: cancel Sales Orders, approve cancellations, create salespeople (same rule as the server)
  const isAdmin = [].concat(role || []).some((r) => r === 'super-admin' || r === 'crm-admin');
  return { can, scope, granular, canAssign: scope !== 'own', isAdmin };
};

export const useCrmAccess = () => {
  const perms = useSelector((s) => s.auth.permissions);
  const role = useSelector((s) => s.auth.user && s.auth.user.role);
  return useMemo(() => crmCan(perms, role), [perms, role]);
};

// menu page → what it needs to be shown (pages not listed are open to every CRM user)
export const PAGE_NEEDS = {
  leads: ['leads'], opps: ['opps'], pipeline: ['opps'], quotes: ['quotes'], invoices: ['invoices'],
  dashboard: ['reports'], team: ['reports'], targets: ['reports', 'masters'], sources: ['reports'],
};
export const canOpenPage = (acc, page) => {
  const need = PAGE_NEEDS[page];
  return !need || need.some((a) => acc.can(a, 'read'));
};
