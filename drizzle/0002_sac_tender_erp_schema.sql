DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE company_profile (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Secure Automation Consultants (SAC India)',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  pan TEXT NOT NULL DEFAULT '',
  msme_status TEXT NOT NULL DEFAULT '',
  udyam TEXT NOT NULL DEFAULT '',
  annual_turnover REAL NOT NULL DEFAULT 0,
  years_experience REAL NOT NULL DEFAULT 0,
  similar_projects INTEGER NOT NULL DEFAULT 0,
  certifications TEXT NOT NULL DEFAULT '',
  oem_authorizations TEXT NOT NULL DEFAULT '',
  default_gst_rate REAL NOT NULL DEFAULT 18,
  notify_email TEXT NOT NULL DEFAULT '',
  email_reminders INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE tenders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_no TEXT NOT NULL UNIQUE,
  ref_no TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  buyer TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  product_category TEXT NOT NULL DEFAULT '',
  tender_type TEXT NOT NULL DEFAULT '',
  procurement_type TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  delivery_location TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL DEFAULT '',
  est_value REAL NOT NULL DEFAULT 0,
  doc_fee REAL NOT NULL DEFAULT 0,
  emd_amount REAL NOT NULL DEFAULT 0,
  emd_exemption TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'New',
  published_date TEXT NOT NULL DEFAULT '',
  download_start TEXT NOT NULL DEFAULT '',
  clarification_start TEXT NOT NULL DEFAULT '',
  clarification_end TEXT NOT NULL DEFAULT '',
  prebid_date TEXT NOT NULL DEFAULT '',
  submission_start TEXT NOT NULL DEFAULT '',
  deadline TEXT NOT NULL DEFAULT '',
  tech_opening TEXT NOT NULL DEFAULT '',
  fin_opening TEXT NOT NULL DEFAULT '',
  result_date TEXT NOT NULL DEFAULT '',
  min_turnover REAL NOT NULL DEFAULT 0,
  req_experience_years REAL NOT NULL DEFAULT 0,
  similar_work TEXT NOT NULL DEFAULT '',
  work_orders_req TEXT NOT NULL DEFAULT '',
  completion_cert_req TEXT NOT NULL DEFAULT '',
  oem_required INTEGER NOT NULL DEFAULT 0,
  manufacturer_auth TEXT NOT NULL DEFAULT '',
  gst_required INTEGER NOT NULL DEFAULT 0,
  pan_required INTEGER NOT NULL DEFAULT 0,
  msme_required TEXT NOT NULL DEFAULT '',
  startup_exemption TEXT NOT NULL DEFAULT '',
  tech_qualification TEXT NOT NULL DEFAULT '',
  fin_qualification TEXT NOT NULL DEFAULT '',
  certifications_required TEXT NOT NULL DEFAULT '',
  emd_validity TEXT NOT NULL DEFAULT '',
  pbg_amount REAL NOT NULL DEFAULT 0,
  pbg_terms TEXT NOT NULL DEFAULT '',
  security_deposit TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT '',
  advance_terms TEXT NOT NULL DEFAULT '',
  delivery_penalty TEXT NOT NULL DEFAULT '',
  liquidated_damages TEXT NOT NULL DEFAULT '',
  warranty_period TEXT NOT NULL DEFAULT '',
  amc_requirements TEXT NOT NULL DEFAULT '',
  additional_financial TEXT NOT NULL DEFAULT '',
  tech_specs TEXT NOT NULL DEFAULT '',
  brand_requirements TEXT NOT NULL DEFAULT '',
  model_requirements TEXT NOT NULL DEFAULT '',
  standards_required TEXT NOT NULL DEFAULT '',
  installation_req TEXT NOT NULL DEFAULT '',
  testing_req TEXT NOT NULL DEFAULT '',
  commissioning_req TEXT NOT NULL DEFAULT '',
  after_sales TEXT NOT NULL DEFAULT '',
  submission_instructions TEXT NOT NULL DEFAULT '',
  special_terms TEXT NOT NULL DEFAULT '',
  risks TEXT NOT NULL DEFAULT '',
  extraction_confidence REAL NOT NULL DEFAULT 0,
  source_file_name TEXT NOT NULL DEFAULT '',
  field_sources TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE boq_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL,
  item_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  specs TEXT NOT NULL DEFAULT '',
  make TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'Nos',
  qty REAL NOT NULL DEFAULT 0,
  est_rate REAL NOT NULL DEFAULT 0,
  purchase REAL NOT NULL DEFAULT 0,
  transport REAL NOT NULL DEFAULT 0,
  loading REAL NOT NULL DEFAULT 0,
  installation REAL NOT NULL DEFAULT 0,
  labour REAL NOT NULL DEFAULT 0,
  cabling REAL NOT NULL DEFAULT 0,
  configuration REAL NOT NULL DEFAULT 0,
  testing REAL NOT NULL DEFAULT 0,
  misc REAL NOT NULL DEFAULT 0,
  warranty_provision REAL NOT NULL DEFAULT 0,
  other_cost REAL NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE supplier_quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  boq_item_id INTEGER NOT NULL,
  supplier TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  remarks TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE costings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL UNIQUE,
  material REAL NOT NULL DEFAULT 0,
  labour REAL NOT NULL DEFAULT 0,
  installation REAL NOT NULL DEFAULT 0,
  transport REAL NOT NULL DEFAULT 0,
  accessories REAL NOT NULL DEFAULT 0,
  subcontractor REAL NOT NULL DEFAULT 0,
  other_direct REAL NOT NULL DEFAULT 0,
  admin REAL NOT NULL DEFAULT 0,
  finance REAL NOT NULL DEFAULT 0,
  bank REAL NOT NULL DEFAULT 0,
  processing REAL NOT NULL DEFAULT 0,
  warranty_prov REAL NOT NULL DEFAULT 0,
  amc_prov REAL NOT NULL DEFAULT 0,
  contingency REAL NOT NULL DEFAULT 0,
  other_overhead REAL NOT NULL DEFAULT 0,
  gst_rate REAL NOT NULL DEFAULT 18,
  input_gst_recoverable REAL NOT NULL DEFAULT 0,
  non_recoverable_gst REAL NOT NULL DEFAULT 0,
  tds_rate REAL NOT NULL DEFAULT 0,
  other_deductions REAL NOT NULL DEFAULT 0,
  selling_ex_gst REAL NOT NULL DEFAULT 0,
  desired_margin REAL NOT NULL DEFAULT 10
);
--> statement-breakpoint
CREATE TABLE bids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL,
  submission_date TEXT NOT NULL DEFAULT '',
  quoted_ex_gst REAL NOT NULL DEFAULT 0,
  gst_rate REAL NOT NULL DEFAULT 18,
  estimated_cost REAL NOT NULL DEFAULT 0,
  approval_stage TEXT NOT NULL DEFAULT 'Prepared',
  emd_submitted INTEGER NOT NULL DEFAULT 0,
  emd_mode TEXT NOT NULL DEFAULT '',
  security_details TEXT NOT NULL DEFAULT '',
  tech_status TEXT NOT NULL DEFAULT 'Pending',
  fin_status TEXT NOT NULL DEFAULT 'Pending',
  position TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT 'Pending',
  competitor_l1 REAL NOT NULL DEFAULT 0,
  award_value REAL NOT NULL DEFAULT 0,
  loss_reason TEXT NOT NULL DEFAULT '',
  tech_rejection TEXT NOT NULL DEFAULT '',
  fin_rejection TEXT NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE securities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'EMD',
  amount REAL NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Blocked'
);
--> statement-breakpoint
CREATE TABLE documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER,
  doc_type TEXT NOT NULL DEFAULT 'Other',
  name TEXT NOT NULL,
  blob_key TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NOT NULL DEFAULT '',
  owner TEXT NOT NULL DEFAULT '',
  verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL UNIQUE,
  order_no TEXT NOT NULL DEFAULT '',
  award_value REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active',
  estimated_cost REAL NOT NULL DEFAULT 0,
  estimated_profit REAL NOT NULL DEFAULT 0,
  pbg_amount REAL NOT NULL DEFAULT 0,
  retention REAL NOT NULL DEFAULT 0,
  warranty_obligations TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT 'Material Purchase',
  description TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  expense_date TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Invoice',
  ref_no TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  pay_date TEXT NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE app_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'Viewer',
  active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO company_profile (id, name, address, phone, email, website, years_experience) VALUES (1, 'Secure Automation Consultants (SAC India)', 'Plot No. C-5/2, Chitrakoot Scheme, Ajmer Road, Jaipur – 302021, Rajasthan, India', '+91 93529 70001, +91 98290 84113', 'ag@sacindia.co.in, am@sacindia.co.in', 'https://www.sacindia.co.in/', 0);
