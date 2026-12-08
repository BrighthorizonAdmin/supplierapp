// Navigate from code outside components (popups, timers). router.jsx registers the router here,
// which avoids importing the router (and every page) into popups.
let nav = to => { location.hash = '#' + to; };
export const setNavigator = fn => { nav = fn; };
export const navigate = (to, opts) => nav(to, opts);
