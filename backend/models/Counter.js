const mongoose = require('mongoose');

/** Atomic sequences for readable IDs (BV-1054, D101, PC3, EX2). */
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { collection: 'counters', versionKey: false });
const Counter = mongoose.model('Counter', counterSchema);

/** Next value of a sequence; `floor` makes sure it starts above any existing data. */
Counter.next = async (name, floor = 0) => {
  await Counter.updateOne({ _id: name }, { $max: { seq: floor } }, { upsert: true });
  const c = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true });
  return c.seq;
};

module.exports = Counter;
