const express = require('express');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/protected/test: a simple endpoint for checking JWT authentication in Postman.
router.get('/test', protect, (req, res) => {
  res.status(200).json({
    success: true,
    message: `Token is valid. Hello, ${req.user.name}.`,
    user: req.user.toSafeObject(req.role),
  });
});

module.exports = router;
