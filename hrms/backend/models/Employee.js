const mongoose = require('mongoose');

/**
 * One document per employee (collection "employees").
 * Field names here are descriptive; the API uses the page's existing short names (see services/employeeMapper.js).
 * Sensitive values (account number, PAN, Aadhaar, UAN, PF, ESI, insurance) are stored encrypted (utils/fieldCrypto.js).
 * No passwords are stored here: the login lives in "users" and is linked through `user`.
 */
const STATUSES = ['Active', 'Probation', 'On leave', 'Exited'];
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'];
const GRADES = ['E1', 'E2', 'E3', 'M1', 'M2', 'M3', 'M4', 'M5'];

const str = (max, extra = {}) => ({ type: String, trim: true, maxlength: max, ...extra });

const familySchema = new mongoose.Schema({ name: str(100), relation: str(40), dob: str(10), phone: str(20) }, { _id: false });
const emergencySchema = new mongoose.Schema({ name: str(100), relation: str(40), phone: str(20) }, { _id: false });
const educationSchema = new mongoose.Schema({ degree: str(120), institution: str(160), year: str(4), score: str(30) }, { _id: false });
const experienceSchema = new mongoose.Schema({ company: str(160), role: str(120), from: str(7), to: str(7) }, { _id: false });
const noteSchema = new mongoose.Schema({
  text: str(2000, { required: true }),
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: str(100),
  date: { type: Date, default: Date.now },
  // HR-021: edits never overwrite silently – each earlier text is kept in versions; a removed note is kept, marked deleted
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  editedByName: str(100),
  editedAt: Date,
  versions: { type: [new mongoose.Schema({ text: str(2000), by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: str(100), at: Date }, { _id: false })], default: [] },
  deletedAt: Date,
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  deletedByName: str(100),
});

const employeeSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true, unique: true, trim: true, uppercase: true, match: [/^BV-\d{4,}$/, 'Employee ID must look like BV-1001'] },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } } },

    // Basic
    name: str(100, { required: [true, 'Name is required'], minlength: 2 }),
    designation: str(80, { required: [true, 'Designation is required'] }),
    department: str(60, { required: [true, 'Department is required'] }),
    reportingManager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    office: str(80, { required: [true, 'Office is required'] }),
    dateOfJoining: { type: Date, required: [true, 'Date of joining is required'] },
    workEmail: str(254, { lowercase: true, match: [/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Work email is not valid'] }),
    phone: str(20),
    phoneKey: str(10), // last 10 digits, for the duplicate-mobile check
    status: { type: String, enum: STATUSES, default: 'Probation', index: true },
    photo: { type: String, maxlength: 120000 }, // small square JPEG (data URL) made by the page

    // Job
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'Full-time' },
    grade: { type: String, enum: GRADES, default: 'E2' },
    shift: str(10),
    probationMonths: { type: Number, min: 0, max: 24, default: 6 },
    probationEnd: str(8), // "Mar 2027" when probation was extended
    noticeDays: { type: Number, min: 0, max: 180, default: 30 },
    contractEnd: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }, // last day of an internship or contract (YYYY-MM-DD)
    ctc: { type: Number, min: 0, default: 0 },
    rehireEligible: { type: String, enum: ['Yes', 'No', null], default: null },
    // HR-092: professional tax not deducted for this person, with the recorded reason (e.g. exempt by law); HR / Admin only
    ptExempt: { reason: String, by: String, at: Date },

    // Personal (pan and aadhaar encrypted)
    personal: {
      dob: str(10), gender: str(20), bloodGroup: str(3), maritalStatus: str(20),
      aadhaar: String, pan: String,
      personalEmail: str(254, { lowercase: true }), altMobile: str(20),
      currentAddress: str(500), permanentAddress: str(500),
    },
    panHash: { type: String, index: { unique: true, partialFilterExpression: { panHash: { $type: 'string' } } } },
    aadhaarHash: { type: String, index: { unique: true, partialFilterExpression: { aadhaarHash: { $type: 'string' } } } },

    // Bank & statutory (accountNumber, pfNumber, uan, esiNumber, healthInsuranceNumber encrypted)
    bank: {
      bankName: str(80), accountHolder: str(100), accountNumber: String, ifsc: str(11),
      pfNumber: String, uan: String, esiNumber: String, healthInsuranceNumber: String,
    },

    // Family & emergency, education & experience
    family: { type: [familySchema], default: [] },
    emergencyContacts: { type: [emergencySchema], default: [] },
    education: { type: [educationSchema], default: [] },
    experience: { type: [experienceSchema], default: [] },

    // HR only
    hrNotes: { type: [noteSchema], default: [], select: false },
    leaveOverrides: { type: Map, of: Number, default: undefined },
    salaryStructure: {
      type: new mongoose.Schema({ basicPct: Number, hraPct: Number, conv: Number, allow: [[mongoose.Schema.Types.Mixed]] }, { _id: false }),
      default: undefined,
    },

    // Soft deactivation (records are never deleted)
    isActive: { type: Boolean, default: true, index: true },
    deactivatedAt: Date,
    deactivatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    deactivationReason: str(300),
    exitedAt: Date,
    anonymisedAt: Date, // personal details removed after the retention period (Data & security)

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'employees' }
);

employeeSchema.index({ workEmail: 1 }, { unique: true, partialFilterExpression: { workEmail: { $type: 'string' } } });
employeeSchema.index({ phoneKey: 1 }, { unique: true, partialFilterExpression: { phoneKey: { $type: 'string' } } });
employeeSchema.index({ name: 1 });
employeeSchema.index({ department: 1, office: 1, status: 1 });

employeeSchema.pre('validate', function setKeys(next) {
  const d = String(this.phone || '').replace(/\D/g, '');
  this.phoneKey = d.length >= 10 ? d.slice(-10) : undefined;
  if (!this.workEmail) this.workEmail = undefined;
  next();
});

module.exports = mongoose.model('Employee', employeeSchema);
module.exports.STATUSES = STATUSES;
module.exports.EMPLOYMENT_TYPES = EMPLOYMENT_TYPES;
module.exports.GRADES = GRADES;
