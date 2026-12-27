const mongoose = require('mongoose');
const CrmLead = require('./CrmLead.model');

/**
 * CRM opportunity: a lead that reached Interested and was converted. Same fields as the lead
 * (all of them carry over on convert) plus the opportunity fields. Own collection ("crmopportunities").
 */
const OPP_STAGES = ['Suspect', 'Prospect', 'Exploration', 'Serious Consideration', 'Negotiation', 'Suspension', 'Won', 'Lost'];
const PROB = { Suspect: 5, Prospect: 15, Exploration: 30, 'Serious Consideration': 50, Negotiation: 75, Suspension: 10, Won: 100, Lost: 0 };

const schema = CrmLead.schema.clone();
schema.remove(['leadCode', 'stage', 'probability', 'converted']);
schema.add({
  oppCode: { type: String, unique: true, uppercase: true, trim: true },
  stage: { type: String, enum: OPP_STAGES, default: 'Prospect' },
  prevStage: { type: String, trim: true, default: '' },
  requirement: { type: String, trim: true, default: '' },
  expectedRevenue: { type: Number, min: 0, default: 0 },
  expectedClosing: { type: Date },
  stagnant: { type: Boolean, default: false },
  stagnantDate: { type: Date },
  wonLostDate: { type: Date },
  followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // tagged people (full access)
  fromLead: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmLead' },
  // requirement doc, chapter 2
  srcVia: { type: String, trim: true, default: '' }, // copied from the lead: Source was filled automatically and is locked
  invoiceBranch: { type: String, trim: true, default: '' },          // branch the invoice is raised from
  salesBuddy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  misTag: { type: String, trim: true, default: '' },                 // Sales / MIS tag
  // hand over to field: the field person accepts or declines
  handover: {
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date },
    status: { type: String, enum: ['', 'Pending', 'Accepted', 'Declined'], default: '' },
    repliedAt: { type: Date },
    note: { type: String, trim: true, default: '' },
  },
  wonByQuote: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmQuotation' }, // the Sales Order that moved it to Won
  mergedLeads: [{ type: mongoose.Schema.Types.ObjectId, ref: 'CrmLead' }], // leads merged into this opportunity on convert
});

module.exports = mongoose.model('CrmOpportunity', schema);
module.exports.OPP_STAGES = OPP_STAGES;
module.exports.PROB = PROB;
