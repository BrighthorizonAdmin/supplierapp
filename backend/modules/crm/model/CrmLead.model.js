const mongoose = require('mongoose');

/**
 * CRM lead (Buvvas CRM, phase 1).
 * Separate from the existing MarketingLead — its own collection ("crmleads"), nothing shared.
 */

// One line in the lead's timeline: a call log, an internal note, a field change or a system event.
const timelineSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['call', 'wa', 'mail', 'sms', 'note', 'change', 'sys'], required: true },
    text: { type: String, trim: true, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

// A planned activity (call, meeting, demo...) shown under "Planned activities".
const activitySchema = new mongoose.Schema(
  {
    type: { type: String, trim: true, required: true },
    due: { type: Date, required: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    summary: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, default: '' },
    done: { type: Boolean, default: false },
    doneAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: true, timestamps: true }
);

const CRM_STAGES = ['Raw', 'Details Found', 'Interested', 'Suspension'];

const crmLeadSchema = new mongoose.Schema(
  {
    leadCode: { type: String, unique: true, uppercase: true, trim: true },
    name: { type: String, required: [true, 'Lead name is required'], trim: true, maxlength: 200 },
    stage: { type: String, enum: CRM_STAGES, default: 'Raw' },
    probability: { type: Number, min: 0, max: 100, default: 10 },

    // Prospect block
    prospect: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' },
    intRef: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' },
    language: { type: String, trim: true, default: 'English' },
    street: { type: String, trim: true, default: '' },
    street2: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    pin: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: '' },

    // Contact block
    contactName: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    jobPosition: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    mobile: { type: String, trim: true, default: '' },

    // Sales block
    salesperson: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    presales1: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    presales2: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    salesTeam: { type: String, trim: true, default: '' },
    dealType: { type: String, trim: true, default: 'Suspect' },
    product: { type: String, trim: true, default: '' },
    brand: { type: String, trim: true, default: '' },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' },
    partner: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' }, // from Masters → Partner

    // Classification block
    priority: { type: Number, min: 0, max: 3, default: 0 },
    tags: [{ type: String, trim: true }],
    nature: { type: String, trim: true, default: '' },
    industry: { type: String, trim: true, default: '' },
    verticals: [{ type: String, trim: true }],
    userReq: { type: String, trim: true, default: '' },
    territory: { type: String, trim: true, default: '' },
    generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    source: { type: String, trim: true, default: '' },

    // Tabs: Internal notes, More info, Sizing, Software
    notes: { type: String, trim: true, default: '' },
    campaign: { type: String, trim: true, default: '' },
    medium: { type: String, trim: true, default: '' },
    srcRef: { type: String, trim: true, default: '' },
    srcVia: { type: String, trim: true, default: '' }, // how Source was filled automatically (IndiaMART integration, Website form, Excel upload); locked when set
    sizing: {
      stores: { type: String, trim: true, default: '' },
      counters: { type: String, trim: true, default: '' },
      bills: { type: String, trim: true, default: '' },
      peak: { type: String, trim: true, default: '' },
    },
    software: {
      current: { type: String, trim: true, default: '' },
      past: { type: String, trim: true, default: '' },
      accounting: { type: String, trim: true, default: '' },
      hardware: { type: String, trim: true, default: '' },
      pains: { type: String, trim: true, default: '' },
    },

    // Lost / archived
    lost: { type: Boolean, default: false },
    lostReason: { type: String, trim: true, default: '' },
    lostRemarks: { type: String, trim: true, default: '' },
    closedDate: { type: Date },
    archived: { type: Boolean, default: false },
    following: { type: Boolean, default: true },
    // activity status picked by hand ('' = automatic from the scheduled activities)
    actStatus: { type: String, enum: ['', 'planned', 'none', 'late'], default: '' },
    // timestamps: enquiry received (from the source), assigned to the salesperson, first action by that salesperson
    receivedAt: { type: Date },
    assignedAt: { type: Date },
    startedAt: { type: Date },
    notStartedAlertAt: { type: Date },
    converted: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmOpportunity' }, // set when converted / merged into an opportunity
    extRef: { type: String, trim: true }, // where an automatic lead came from, e.g. "web:<website enquiry id>" (no duplicates)

    timeline: [timelineSchema],
    activities: [activitySchema],

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

crmLeadSchema.index({ stage: 1, lost: 1, archived: 1 });
crmLeadSchema.index({ extRef: 1 }, { sparse: true });
crmLeadSchema.index({ salesperson: 1 });
crmLeadSchema.index({ createdAt: -1 });

module.exports = mongoose.model('CrmLead', crmLeadSchema);
module.exports.CRM_STAGES = CRM_STAGES;
