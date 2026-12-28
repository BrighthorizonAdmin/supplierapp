const mongoose = require('mongoose');

/**
 * CRM prospect master (same fields as the CRM mockup's "Create Prospect" window):
 * a company, or an individual who can be linked to a company. Own collection ("crmprospects").
 */
const contactSchema = new mongoose.Schema(
  {
    kind: { type: String, trim: true, default: 'Contact' }, // Contact | Invoice Address | Delivery Address | Follow-up Address | Other Address
    name: { type: String, trim: true, default: '' },
    purpose: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: '' },
    job: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    mobile: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    // address parts (kept so an address can be edited again); "address" above is the joined text
    street: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    zip: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    isDefault: { type: Boolean, default: false }, // the default contact fills the Contact section of a lead
    notes: { type: String, trim: true, default: '' },
    license: { type: Boolean, default: false },
    gift: { type: String, trim: true, default: '' },
  },
  { _id: true }
);

const s = { type: String, trim: true, default: '' };

const crmProspectSchema = new mongoose.Schema(
  {
    code: { type: String, unique: true, uppercase: true, trim: true },
    type: { type: String, enum: ['Company', 'Individual'], default: 'Company' },
    name: { type: String, required: [true, 'Name is required'], trim: true, maxlength: 200 },
    company: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' }, // for individuals
    title: s, job: s, purpose: s,
    street: s, street2: s, city: s, state: s, pin: s, country: { type: String, trim: true, default: 'India' },
    baCode: s, subAccount: s, license: { type: Boolean, default: false }, gstTreatment: s,
    gstin: { type: String, trim: true, uppercase: true, default: '' },
    pan: { type: String, trim: true, uppercase: true, default: '' },
    landline: s, phone: s, email: { type: String, trim: true, lowercase: true, default: '' }, website: s,
    grade: s, productLines: [{ type: String, trim: true }], tags: s, invoiceBranch: s,
    salesperson: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, paymentTerms: s, priceList: s,
    notes: s, about: s, stores: s, turnover: s, established: s, employees: s,
    swCurrent: s, swPast: s, msmeStatus: s, msmeType: s, msmeNo: s,
    contacts: [contactSchema],
    partner: { type: Boolean, default: false }, // Masters → Partner: offered in Lead Referred By
    active: { type: Boolean, default: true }, // inactive = hidden from every dropdown, kept on old records
    mergedInto: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' }, // set when merged into another prospect
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CrmProspect', crmProspectSchema);
