const mongoose = require('mongoose');

/** Who has read which announcement (drives "Seen by"). One row per announcement and login. */
const schema = new mongoose.Schema(
  {
    announcement: { type: mongoose.Schema.Types.ObjectId, ref: 'Announcement', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    readAt: { type: Date, default: Date.now },
  },
  { collection: 'announcement_reads', versionKey: false }
);
schema.index({ announcement: 1, user: 1 }, { unique: true });
schema.index({ user: 1 });

module.exports = mongoose.model('AnnouncementRead', schema);
