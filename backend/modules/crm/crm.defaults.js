/**
 * Starting values for the CRM masters (same lists as the Buvvas CRM mockup).
 * Only used to fill a list the first time it is read; after that the values are edited on the Masters page.
 */
const DEFAULT_MASTERS = {
  'Source': ['IndiaMART', 'Meta Ads', 'Inbound Enquiry', 'Excel Upload', 'Event', 'Website'],
  'Deal Product or Service': ['Android POS terminal', 'Thermal receipt printer', 'KOT kitchen printer', 'Barcode label printer', 'Barcode scanner', 'Billing software licence', 'AMC and support'],
  'Title': ['Mr.', 'Ms.', 'Mrs.', 'Dr.', 'Prof.'],
  'Tags': ['New', 'Upsell', 'Cross Sell', 'Renewal', 'Hot'], // Deal Tags: the kind of deal (the stage bar tracks progress)
  'Nature of Business': ['MBO', 'Brand with EBO', 'Wholesaler', 'Brand'],
  'Industry': ['Retail', 'Hospitality', 'Healthcare', 'Fuel and Energy', 'Education', 'Manufacturing'],
  'Vertical': ['Supermarket', 'Apparel', 'Footwear', 'Restaurant', 'Pharmacy', 'Fuel station', 'Electronics', 'Jewellery'],
  'User Requirement': ['XS (0-2)', 'Small (3-7)', 'Medium (8-20)', 'Large (21-100)', 'Enterprise (100+) / National Brand'],
  'Sales Territory': ['East', 'West', 'North', 'South'],
  'Sales Team': ['Hyderabad', 'Bengaluru', 'Visakhapatnam', 'Chennai', 'Pune'],
  'Type of Deal': ['Suspect', 'Prospect'],
  'State': ['Telangana', 'Andhra Pradesh', 'Karnataka', 'Tamil Nadu', 'Kerala', 'Maharashtra'],
  'Language': ['English', 'Telugu', 'Hindi', 'Tamil', 'Kannada', 'Malayalam', 'Marathi'],
  'Activity Type': ['Email', 'Call', 'Revival Call', 'WhatsApp Broadcast Response', 'Email Campaign', 'Email Campaign Response', 'Outbound Cold Call', 'Meeting', 'General Task', 'Online Demo', 'Onsite Demo', 'Detailed Requirement Mapping', 'Negotiation Meeting', 'Kickoff Meeting', 'Proposal', 'Feedback Call', 'Demo', 'To-do'],
  'Priority': ['Low', 'Medium', 'High'],
  'Lost Reasons': ['Requirement postponed', 'Lost to competitor - price', 'Feature Gaps', 'Poor qualification', 'Not Reachable', 'Vertical Not Mapped', 'Junk-Marketing', 'Very Low Budget', 'Silent after demo', 'Lost to competitor - fit', 'Lost to competitor - perception', 'Silent after quote'],
};

// City master: city -> state (picking a city on a form fills its state). Only used to fill the list the first time.
const DEFAULT_CITIES = {
  Hyderabad: 'Telangana', Secunderabad: 'Telangana', Warangal: 'Telangana', Karimnagar: 'Telangana',
  Visakhapatnam: 'Andhra Pradesh', Vijayawada: 'Andhra Pradesh', Guntur: 'Andhra Pradesh', Tirupati: 'Andhra Pradesh', Nellore: 'Andhra Pradesh',
  Bengaluru: 'Karnataka', Mysuru: 'Karnataka', Chennai: 'Tamil Nadu', Coimbatore: 'Tamil Nadu', Kochi: 'Kerala', Pune: 'Maharashtra', Mumbai: 'Maharashtra',
};

module.exports = { DEFAULT_MASTERS, DEFAULT_CITIES };
