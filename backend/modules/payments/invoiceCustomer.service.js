const InvoiceCustomer = require('./model/InvoiceCustomer.model');
const Dealer = require('../dealer/model/Dealer.model');
const { AppError } = require('../../middlewares/error.middleware');

const ADDRESS_FIELDS = ['street', 'city', 'state', 'pincode'];
const nameKeyOf = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
const hasAddress = (a) => ADDRESS_FIELDS.some((f) => String(a?.[f] || '').trim());
const pickAddress = (a) => Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, String(a?.[f] || '').trim()]));

const list = () => InvoiceCustomer.find().select('name ownerName phone gstNumber address').sort({ name: 1 }).lean();

/** Adds a party from the "Add Party" popup. A name or GSTIN already on file is refused. */
const create = async (body = {}) => {
  const text = (v) => String(v || '').trim();
  const name = text(body.name).replace(/\s+/g, ' ');
  if (!name) throw new AppError('Enter the party name', 400);
  const nameKey = nameKeyOf(name);
  const gstNumber = text(body.gstNumber).toUpperCase();

  if (await InvoiceCustomer.exists({ nameKey })) {
    throw new AppError(`"${name}" is already in the party list. Pick it from the Bill To search.`, 409);
  }
  if (gstNumber) {
    const [customer, dealer] = await Promise.all([
      InvoiceCustomer.findOne({ gstNumber }).select('name').lean(),
      Dealer.findOne({ gstNumber }).select('businessName').lean(),
    ]);
    const owner = customer?.name || dealer?.businessName;
    if (owner) throw new AppError(`This GSTIN already belongs to "${owner}"`, 409);
  }

  const customer = new InvoiceCustomer({
    name, nameKey, gstNumber, ownerName: text(body.ownerName), phone: text(body.phone), address: pickAddress(body.address),
  });
  const invalid = customer.validateSync();
  if (invalid) throw new AppError(Object.values(invalid.errors)[0].message, 400);
  await customer.save();
  return customer;
};

/**
 * Address to put on an invoice for this customer. Only a new customer's address can be
 * entered on the invoice; one already on file is used as it is.
 */
const addressFor = async (name, entered) => {
  const saved = await InvoiceCustomer.findOne({ nameKey: nameKeyOf(name) }).select('address').lean();
  if (hasAddress(saved?.address)) return pickAddress(saved.address);
  return hasAddress(entered) ? pickAddress(entered) : null;
};

/** Saves a customer the first time they are invoiced (or their address, if none was on file). */
const remember = async (name, address) => {
  const nameKey = nameKeyOf(name);
  await InvoiceCustomer.updateOne(
    { nameKey },
    { $setOnInsert: { name: String(name).trim(), ...(address ? { address } : {}) } },
    { upsert: true }
  );
  if (!address) return;
  const blank = Object.fromEntries(ADDRESS_FIELDS.map((f) => [`address.${f}`, { $in: ['', null] }]));
  await InvoiceCustomer.updateOne({ nameKey, ...blank }, { $set: { address } });
};

module.exports = { list, create, addressFor, remember };
