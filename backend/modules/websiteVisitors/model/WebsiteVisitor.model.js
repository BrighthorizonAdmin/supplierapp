const mongoose = require('mongoose');

// One record per browser that accepted "Offers & notifications" cookies on the
// Buvvas website (buvvas.com). Created and updated by the website through the
// public /api/website-visitors/public/* endpoints; shown in the supplier app's
// "Cookies" section, where the team can send notifications.
//
// Name / email / phone are only known when the visitor signed in on the website
// (or entered them at checkout); otherwise the visitor shows as a guest.
// Withdrawing consent on the website deletes the record.

const pageSchema = new mongoose.Schema({
  path: { type: String, maxlength: 300 },
  title: { type: String, maxlength: 200 },
  at: { type: Date, default: Date.now },
}, { _id: false });

const notificationLogSchema = new mongoose.Schema({
  title: { type: String, maxlength: 120 },
  message: { type: String, maxlength: 500 },
  url: { type: String, maxlength: 500 },
  push: { type: String, enum: ['sent', 'failed', 'none'], default: 'none' },
  email: { type: String, enum: ['sent', 'failed', 'none'], default: 'none' },
  sentBy: { type: String, maxlength: 120 },
  sentAt: { type: Date, default: Date.now },
}, { _id: false });

const websiteVisitorSchema = new mongoose.Schema({
  visitorId: { type: String, required: true, unique: true, index: true, maxlength: 64 },

  consent: {
    analytics: { type: Boolean, default: false },
    marketing: { type: Boolean, default: true },
    updatedAt: { type: Date, default: Date.now },
  },

  // From the website account (signed in) or the checkout form.
  customerId: { type: String, maxlength: 64 },
  name: { type: String, maxlength: 120, index: true },
  email: { type: String, maxlength: 160, lowercase: true, index: true },
  phone: { type: String, maxlength: 30 },
  city: { type: String, maxlength: 80 },
  state: { type: String, maxlength: 80 },
  pincode: { type: String, maxlength: 12 },

  device: {
    // 'kind', not 'type': a nested `type` key would make Mongoose treat `device`
    // itself as a type declaration.
    kind: { type: String, maxlength: 20 },      // mobile | tablet | desktop
    os: { type: String, maxlength: 40 },
    browser: { type: String, maxlength: 40 },
    language: { type: String, maxlength: 20 },
    screen: { type: String, maxlength: 20 },    // e.g. 390x844
    timezone: { type: String, maxlength: 60 },
  },
  userAgent: { type: String, maxlength: 400 },
  ip: { type: String, maxlength: 64 },

  firstSeenAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now, index: true },
  visitCount: { type: Number, default: 1 },
  pageViewCount: { type: Number, default: 0 },
  landingPage: { type: String, maxlength: 300 },
  lastPage: { type: String, maxlength: 300 },
  recentPages: { type: [pageSchema], default: [] },
  referrer: { type: String, maxlength: 300 },
  utm: {
    source: { type: String, maxlength: 80 },
    medium: { type: String, maxlength: 80 },
    campaign: { type: String, maxlength: 120 },
  },

  push: {
    enabled: { type: Boolean, default: false, index: true },
    subscription: {
      endpoint: { type: String, maxlength: 1000 },
      expirationTime: { type: Number },
      keys: {
        p256dh: { type: String, maxlength: 200 },
        auth: { type: String, maxlength: 100 },
      },
    },
    subscribedAt: { type: Date },
    lastError: { type: String, maxlength: 200 },
  },

  notificationsSent: { type: Number, default: 0 },
  lastNotifiedAt: { type: Date },
  notifications: { type: [notificationLogSchema], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('WebsiteVisitor', websiteVisitorSchema);
