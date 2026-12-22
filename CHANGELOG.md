# Changelog

## 1.3.0 — 22 December 2026

- Synced the CURRENT live SAC INDIA ERP (22 December 2026): simplified tabs — Dashboard, Tenders (+ Tender Detail), BOQ & Costing, Documents, Bids, EMD & PBG, Orders & Execution, Payments & Expenses, Settings. Faltu tabs (Calendar, Decision & Rules, Eligibility, Technical Compliance, Vendors, Internal Tasks, Results, Finance, Reports, AI Assistant, Users) removed from the active UI; their old data stays in the database, nothing deleted.
- Payments & Expenses upgraded: Add Payment Received + Add Manual Expense (Staff Salary/Advance/Travel, Office, Rent, Electricity, Fuel, Bank Charges, Tender Fee, Material, Labour, Other), Paid To / Received From, General (no-tender) expenses, summary cards (Total Received, Total Expense, Balance, This Month Expense, Staff Expense), search + Type/Category/Month filters, CSV export, order Balance + dashboard Pending Payment auto-update.
- Tender Profit Dashboard: rules set in Settings (min value, min/target/preferred margin %, min net profit, working capital, EMD budget, BG limit, default GST/transport/installation/labour %), product-wise costing (BOQ Qty x Rate + GST), site-wise costing (transport/installation/labour/cabling/testing/travel-stay/warranty + extra site rows), total cost, expected profit + margin %, 3 margin scenarios, minimum bid price, rules Pass/Fail, Recommended / Needs Review / Not Recommended verdict with override reason, and a dashboard profit summary table for all tenders.
- Real login in the standalone copy (no role switcher): first-run owner (Super Admin) account setup, scrypt-hashed passwords, signed HttpOnly session cookie, Super Admin can add read-only Viewer logins, server rejects Viewer Add/Edit/Delete and every action/file download without a session.
- Kept: premium light-green redesign, Add/View/Edit/Delete in the remaining tabs, tender upload auto-extraction + Tesseract OCR, decision verdict, BOQ Amount = Quantity x Rate, 17 standard internal tasks retained in the data/action layer (no separate Tasks tab in the simplified UI), Drizzle + libSQL/Turso via DATABASE_URL/DATABASE_AUTH_TOKEN with local SQLite fallback, database file blobs, optional AI via AI_API_KEY (honest not-configured message).
- Supersedes the 1.2.0 ZIP (16 December 2026). Keep only this copy.

## 1.2.0 — 16 December 2026

- Synced the complete current SAC INDIA ERP code, including the 16 December 2026 complete best redesign: premium light-green enterprise UI, grouped collapsible sidebar with icons and record-count pills, Ctrl+K search + critical-alerts bell + global + Add header, dashboard hero with Smart Upload, 18 KPI cards and charts, and tender profile hero with verdict, deadline countdown and priority score.
- Kept everything from 1.1.0: Add / View / Edit / Delete in all tabs, manual Add Tender, upload auto-extraction/OCR with duplicate and conflict handling, decision engine, BOQ Amount = Quantity × Rate, compliance evidence rule, 17 auto internal tasks, and server-side Viewer mutation rejection.
- Same standalone architecture: own RPC client/server, Vercel serverless api + local dev server, Drizzle + libSQL/Turso via `DATABASE_URL`/`DATABASE_AUTH_TOKEN` with local SQLite fallback, database file blobs, Tesseract.js OCR, and optional AI via `AI_API_KEY` (honest not-configured message without a key).
- Supersedes the 1.1.0 ZIP (15 December 2026) and both 9 December 2026 ZIPs. Keep only this copy.

## 1.1.0 — 15 December 2026

- Synced the complete current SAC INDIA ERP code into the standalone VS Code/Vercel package.
- Included Add / View / Edit / Delete in all tabs, the global + Add menu, and manual Add Tender.
- Included server-side Viewer mutation rejection and role-restricted actions.
- Kept the standalone architecture: own RPC client/server, Drizzle + libSQL/Turso, local SQLite fallback, database file blobs, Tesseract.js OCR, and optional AI via `AI_API_KEY`.
- Supersedes both 9 December 2026 ZIPs: `SAC_INDIA_ERP_STANDALONE` and `SAC_INDIA_TENDER_ERP`.
