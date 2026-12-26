const mongoose = require('mongoose');

/**
 * Payroll calculation rules (one document). Changed by Admin only. Statutory items carry a `verified` flag that stays false
 * until someone responsible has checked them against current law; payroll screens show "needs statutory verification" until then.
 */
const slab = new mongoose.Schema({ upTo: { type: Number, default: null }, amount: { type: Number, required: true, min: 0 } }, { _id: false });
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: 'payroll' },
    // company salary structure (policy, not law): share of monthly gross
    structure: { basicPct: { type: Number, default: 40, min: 10, max: 100 }, hraPct: { type: Number, default: 20, min: 0, max: 60 }, conveyance: { type: Number, default: 1600, min: 0 } },
    // Employees' Provident Fund, employee share
    pf: { enabled: { type: Boolean, default: true }, ratePct: { type: Number, default: 12, min: 0, max: 20 }, wageCeiling: { type: Number, default: 15000, min: 0 }, verified: { type: Boolean, default: false }, verifiedBy: String, verifiedAt: Date },
    // Professional tax: monthly slabs per state (gross earnings up to `upTo` → amount; null = above the last limit)
    pt: { slabs: { type: Map, of: [slab], default: undefined }, verified: { type: Boolean, default: false }, verifiedBy: String, verifiedAt: Date },
    // Overtime pay for approved overtime claims of the month: hours × (base ÷ daysDivisor ÷ hoursPerDay) × multiplier.
    // Defaults follow the common statutory "twice the ordinary rate"; confirm the company policy and set verified.
    overtime: {
      enabled: { type: Boolean, default: true }, multiplier: { type: Number, default: 2, min: 1, max: 4 },
      base: { type: String, enum: ['Gross', 'Basic'], default: 'Gross' }, daysDivisor: { type: Number, default: 26, min: 20, max: 31 },
      hoursPerDay: { type: Number, default: 8, min: 4, max: 12 }, excludeGrades: { type: [String], default: [] }, verified: { type: Boolean, default: false }, verifiedBy: String, verifiedAt: Date,
    },
    // Employees' State Insurance: covered when monthly gross at the start of the contribution period (Apr–Sep, Oct–Mar) is within
    // the wage ceiling; coverage lasts to the end of that period. Employee share is not taken when the average daily wage is at
    // or below lowWagePerDay. Contributions are rounded up to the next rupee.
    esi: {
      enabled: { type: Boolean, default: true }, employeeRatePct: { type: Number, default: 0.75, min: 0, max: 10 }, employerRatePct: { type: Number, default: 3.25, min: 0, max: 10 },
      wageCeiling: { type: Number, default: 21000, min: 0 }, lowWagePerDay: { type: Number, default: 176, min: 0 }, verified: { type: Boolean, default: false }, verifiedBy: String, verifiedAt: Date,
    },
    // Unauthorised absences: "Absent" (1 day) and "Half day" (0.5) attendance on working days without approved leave or an open
    // correction become loss of pay, only once the month's attendance is locked (payroll step 1).
    absenceLop: { type: Boolean, default: true },
    // Gratuity in the full and final settlement: last basic × daysPerYear ÷ divisor × years of service (a part-year of more than
    // six months counts as a year), for service of at least minYears, up to cap. Defaults follow the Payment of Gratuity Act.
    gratuity: {
      enabled: { type: Boolean, default: true }, minYears: { type: Number, default: 5, min: 0, max: 10 }, daysPerYear: { type: Number, default: 15, min: 0, max: 31 },
      divisor: { type: Number, default: 26, min: 20, max: 31 }, cap: { type: Number, default: 2000000, min: 0 }, verified: { type: Boolean, default: false }, verifiedBy: String, verifiedAt: Date,
    },
    // Loss of pay: per-day rate = monthly gross ÷ days in the month
    // HR-091: per-day rate for loss of pay = monthly gross ÷ (days in the month | the person's working days that month | 26)
    lopBasis: { type: String, enum: ['Days in month', 'Working days', '26 days'], default: 'Days in month' },
    // HR-091 / HR-082: printed on payslips (Admin keeps them current); GSTIN, PAN and TAN start empty until Admin confirms them
    company: {
      name: { type: String, trim: true, maxlength: 120, default: 'BUVVAS' }, city: { type: String, trim: true, maxlength: 80, default: 'Hyderabad, Telangana' },
      address: { type: String, trim: true, maxlength: 300, default: '' }, gstin: { type: String, trim: true, uppercase: true, maxlength: 15, default: '' },
      pan: { type: String, trim: true, uppercase: true, maxlength: 10, default: '' }, tan: { type: String, trim: true, uppercase: true, maxlength: 10, default: '' },
      // HR-085: the person responsible for deducting tax, who signs Form 16 / Form 130 (set by Admin; empty until the company names them)
      signatoryName: { type: String, trim: true, maxlength: 100, default: '' }, signatoryDesignation: { type: String, trim: true, maxlength: 100, default: '' }, signatoryPlace: { type: String, trim: true, maxlength: 80, default: '' },
      // letterhead footer (experience / relieving letters, F&F statement) and the logo printed on them (Admin; PNG or JPG)
      phone: { type: String, trim: true, maxlength: 30, default: '' }, email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
      logo: { data: Buffer, type: { type: String }, name: String, at: Date, by: String },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: String,
  },
  { timestamps: true, collection: 'payroll_settings' }
);

module.exports = mongoose.model('PayrollSettings', schema);
