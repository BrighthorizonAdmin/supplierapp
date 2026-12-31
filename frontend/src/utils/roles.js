// Role names the screens treat specially. What someone may open comes from their permissions
// (usePermission); these are for actions tied to seniority. Same rules as backend/utils/permissions.js.
export const MASTER_ROLE = 'master-admin';
export const SUPER_ROLE = 'super-admin';

const rolesOf = (user) => [].concat(user?.role || []);
export const isMasterAdmin = (user) => rolesOf(user).includes(MASTER_ROLE);
export const isTopAdmin = (user) => isMasterAdmin(user) || rolesOf(user).includes(SUPER_ROLE);
