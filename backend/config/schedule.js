/**
 * Company configuration used the first time the Shifts and Offices collections are created.
 * After that, MongoDB is the source of truth and HR changes these from the Shifts and Holidays screens.
 */

// Timings the app already showed for the five existing shifts (hr_masters.shifts holds only their ids and names).
const INITIAL_SHIFT_TIMES = {
  S1: { start: '09:30', end: '18:30', days: 'Mon–Sat', grace: 10, color: 'blue' },
  S2: { start: '07:00', end: '16:00', days: 'Mon–Sat', grace: 5, color: 'teal' },
  S3: { start: '13:00', end: '22:00', days: 'Mon–Sat', grace: 5, color: 'indigo' },
  S4: { start: '09:00', end: '19:00', days: 'Mon–Sat', grace: 15, color: 'orange' },
  S5: { start: '08:00', end: '17:00', days: 'Mon–Sat', grace: 10, color: 'green' },
};

// State of each office that exists today. New offices are added with their state through POST /api/offices.
const INITIAL_OFFICE_STATES = { Hyderabad: 'Telangana', Visakhapatnam: 'Andhra Pradesh' };

const WORK_DAYS = ['Mon–Sat', 'Mon–Fri', 'Rotational'];
const SHIFT_COLORS = ['blue', 'teal', 'indigo', 'orange', 'green', 'pink'];
const HOLIDAY_TYPES = ['National', 'State', 'Festival', 'Optional'];

// Indian states and union territories, for the office's state
const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

module.exports = { INITIAL_SHIFT_TIMES, INITIAL_OFFICE_STATES, WORK_DAYS, SHIFT_COLORS, HOLIDAY_TYPES, STATES };
