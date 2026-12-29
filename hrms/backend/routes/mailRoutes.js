const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const M = require('../controllers/mailController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* /api/mail – email of the signed-in login (controllers/mailController.js) */
const mail = express.Router();
// Microsoft sends the browser back here; the person is identified by the single-use sign-in state, not by this request
mail.get('/oauth/callback', a(M.oauthCallback));
mail.use(protect, sanitize);
mail.get('/status', a(M.status));
mail.get('/oauth/start', a(M.oauthStart));
mail.delete('/account', a(M.disconnect));
mail.get('/recipients', a(M.recipients));
mail.post('/send', a(M.send));
mail.get('/logs', a(M.logs));
mail.get('/prefs', a(M.getPrefs));
mail.put('/prefs', a(M.setPrefs));

module.exports = { mail };
