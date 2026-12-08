const express = require('express');
const service = require('./productDownload.service');
const { CHUNK_SIZE } = require('./productDownload.files');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');
const asyncHandler = require('../../utils/asyncHandler');
const { success } = require('../../utils/response');

// Drivers & datasheets per product (Catalog & stock → Drivers & datasheets).
const router = express.Router();
router.use(authenticate);

const canWrite = authorize('products:write');
const rawChunk = express.raw({ type: 'application/octet-stream', limit: CHUNK_SIZE });

router.get('/', authorize('products:read'),
  asyncHandler(async (req, res) => success(res, await service.listProducts(), 'Products fetched')));

// Upload in three steps: start → chunks → complete (see productDownload.service.js)
router.post('/:productId/uploads', canWrite,
  asyncHandler(async (req, res) => success(res, await service.startUpload(req.params.productId, req.body), 'Upload started', 201)));
router.put('/:productId/uploads/:uploadId', canWrite, rawChunk,
  asyncHandler(async (req, res) => success(res, await service.appendChunk(req.params.productId, req.params.uploadId, Number(req.query.offset), req.body), 'Received')));
router.post('/:productId/uploads/:uploadId/complete', canWrite,
  asyncHandler(async (req, res) => success(res, await service.completeUpload(req.params.productId, req.params.uploadId, req.body, req.user.id), 'File published')));

router.patch('/:productId/drivers/:driverId', canWrite,
  asyncHandler(async (req, res) => success(res, await service.updateDriver(req.params.productId, req.params.driverId, req.body, req.user.id), 'Driver updated')));
router.delete('/:productId/drivers/:driverId', canWrite,
  asyncHandler(async (req, res) => success(res, await service.removeDriver(req.params.productId, req.params.driverId, req.user.id), 'Driver removed')));
router.delete('/:productId/datasheet', canWrite,
  asyncHandler(async (req, res) => success(res, await service.removeDatasheet(req.params.productId, req.user.id), 'Datasheet removed')));

module.exports = router;
