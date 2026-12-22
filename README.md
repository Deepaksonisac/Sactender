# SAC INDIA ERP — Complete Latest Code (Standalone, Vercel-ready)

**Version:** 1.3.0 · **Package date:** 22 December 2026
**Root folder:** `SAC_INDIA_ERP_COMPLETE_LATEST`

Ye SAC INDIA Tender Management & Bidding ERP ka **complete latest standalone code** hai — 22 December 2026 ke live app jaisa hi. Isme hai:

- **Sirf kaam ke tabs:** Dashboard, Tenders (+ Tender Detail), BOQ & Costing, Documents, Bids, EMD & PBG, Orders & Execution, Payments & Expenses, Settings. Faltu tabs hata diye gaye hain (purana data database me safe hai, delete nahi hua).
- **Payments & Expenses:** Add Payment Received + **Add Manual Expense** — Staff Salary, Staff Advance, Staff Travel, Office, Rent, Electricity, Fuel, Bank Charges, Tender Fee, Material, Labour, Other. Bina tender ke General company expense bhi add hota hai. Upar totals: Total Received, Total Expense, Balance, This Month Expense, Staff Expense. Search, Type/Category/Month filter, CSV export.
- **Tender Profit Dashboard:** Settings me apne rules set karo (Minimum Tender Value, Minimum/Target/Preferred Margin %, Minimum Net Profit, Working Capital, EMD Budget, BG Limit, default GST/Transport/Installation/Labour %). Har tender par **product-wise costing** (BOQ Qty × Rate + GST) + **site-wise costing** (Transport, Installation, Labour, Cabling, Testing, Travel/Stay, Warranty + extra site kharche) = Total Cost automatic. Bid Price daalte hi **Expected Profit ₹ + Margin %**, 3 margin scenarios (Minimum/Target/Preferred), **Minimum Bid Price**, har rule ka Pass/Fail aur final verdict — Recommended / Needs Review / Not Recommended (override reason ke saath, auto-reject kabhi nahi). Main Dashboard par saare tenders ki profit summary ek table me.
- Premium light-green design, Ctrl+K search, global + Add, **Add / View / Edit / Delete** baaki sab tabs me, tender PDF/Excel upload + auto-extraction, scanned PDF/image OCR, decision verdict, BOQ Amount = Quantity × Rate automatic. (17 standard internal tasks ka data/action layer database me retained hai; simplified UI me alag Tasks tab nahi hai.)
- **Real login** (role switcher nahi hai): pehli baar app khulne par owner (Super Admin) ka username/password banao. Uske baad login ya **Sign up request** available hai. Naye registrations Pending rahenge, aur Super Admin approval ke baad hi Viewer login se data access milega. Pending accounts ERP pages, APIs ya documents access nahi kar sakte. Approved Viewer records dekh sakta hai, lekin Add/Edit/Delete nahi; Super Admin Viewer login seedha bana sakta hai.

> **Ye ZIP pichhle 1.2.0 package (16 December 2026) ko supersede karta hai.** Sirf isi latest copy ko rakho/use karo, purana delete kar do taaki purana version galti se deploy na ho.

## Pehle ye samjho

- Ye **standalone runnable package** hai: VS Code me chalega aur Vercel par deploy hoga. Koi Muse SDK ya Muse-only dependency nahi hai; dependencies public npm se aati hain.
- `node_modules` ZIP me nahi hai. `npm install` use banayega; `package-lock.json` included hai.
- Standalone copy **business records ke bina empty start** hoti hai. Company Profile aur Business Rules ke defaults seed honge, lekin live app ke tenders/BOQ/documents/costing records transfer nahi honge. **Ek hi jagah data bharo** taaki rates/costing do jagah split na hon.
- Koi secret, real database file ya production data ZIP me nahi hai. `.env.example` me sirf placeholders hain.

## 🔐 Security — deploy ke baad turant

Is version me **real login hai**, phir bhi ye steps follow karo:

1. Deploy hote hi **sabse pehle khud link kholo aur Super Admin account banao** — jo pehle setup karega, wahi owner banega. Setup se pehle link kisi ko mat bhejo.
2. Setup ke baad public **Sign up** par koi bhi approval request kar sakta hai. Super Admin ko **Viewer Login** panel me Pending signup approve/reject karna hoga. Signup approval se pehle koi ERP data access nahi milta.
3. Approved Viewer tender, costing aur financial records dekh sakta hai; read-only hone ka matlab private data se restriction nahi hai. Vercel Deployment Protection use karke site ko sirf authorized deployment users tak limit karein.
4. Team ko access dena hai to Super Admin login mat do — Viewer access use karein.
5. Password bhool gaye to reset ka button nahi hai — database (Turso) me `auth_accounts` table se row delete karne par setup screen dobara aayegi. Isliye password safe jagah likh kar rakho.

## 1. VS Code me chalana (Windows / PowerShell)

Requirement: **Node.js 22 ya usse naya** (`node -v` se check karo).

1. ZIP extract karo.
2. VS Code me **File → Open Folder** se andar wala `SAC_INDIA_ERP_COMPLETE_LATEST` folder kholo (jisme `package.json` hai).
3. Terminal kholo (**Ctrl + `**) aur chalao:

```powershell
npm install
npm run dev
```

4. Browser me kholo: **http://localhost:5173** — pehli baar Super Admin setup screen aayegi.
5. Band karne ke liye terminal me **Ctrl + C** dabao.

Local me `DATABASE_URL` set na ho to app automatic local SQLite file `data/app.db` banayegi. Pehli request par tables aur profile/rules seed ban jayenge.

Useful commands:

```powershell
npm run typecheck
npm run build
npm start
```

## 2. Vercel par live karna — step by step

### Step 1 — Turso database banao (free)

Vercel ki filesystem temporary hoti hai, isliye wahan local SQLite file par data save nahi rahega. Turso (libSQL) use karo:

1. Browser me **turso.tech** kholo → Sign up (GitHub se login sabse easy hai).
2. **Create Database** → naam do `sac-india-erp` → region me Mumbai/closest chuno → Create.
3. Database page par **Database URL** copy karo (`libsql://...` se shuru hoga) — ye `DATABASE_URL` hai.
4. **Create Token** se auth token banao aur copy karke safe rakho — ye `DATABASE_AUTH_TOKEN` hai.
   ⚠️ Token chat/WhatsApp par mat bhejo, sirf Vercel me daalna hai.

(CLI pasand hai to: `turso db create sac-india-erp`, `turso db show --url sac-india-erp`, `turso db tokens create sac-india-erp`.)

### Step 2 — Code GitHub par daalo

1. ZIP extract karo, andar wala `SAC_INDIA_ERP_COMPLETE_LATEST` folder kholo.
2. **github.com** par naya repository banao: `sac-india-erp` (**Private** rakho).
3. Folder ki saari files upload/commit karo (GitHub website par "uploading an existing file" se, ya VS Code Source Control se). `node_modules`, `data`, `dist`, `.env` upload mat karo — `.gitignore` ready hai.

### Step 3 — Vercel par deploy karo

1. **vercel.com** kholo → Sign up with GitHub.
2. **Add New → Project** → apna `sac-india-erp` repository Import karo.
3. Framework Preset **Vite** rakho (`vercel.json` pehle se included hai).
4. Deploy dabane se **pehle** Environment Variables me ye daalo:
   - `DATABASE_URL` = Turso wala Database URL
   - `DATABASE_AUTH_TOKEN` = Turso wala token
   - `AI_API_KEY` = optional, AI features ke liye (nahi hai to chhod do)
5. **Deploy** dabao — 2-3 minute me link ban jayega, jaise `sac-india-erp.vercel.app`. **Yehi shareable link hai.**

### Step 4 — Pehla login + security test (zaroori)

1. Link **khud sabse pehle kholo** aur Super Admin username/password banao (8+ characters). Ye setup sirf ek baar hota hai.
2. Logout karke link **incognito/private window** me kholo — login screen aani chahiye, data nahi.
3. Chaho to Vercel **Settings → Deployment Protection → Vercel Authentication → All Deployments** bhi on kar do.
4. Team ke liye top bar se **+ Viewer Login** banao; Super Admin password kisi ko mat do.

## 3. Environment variables

| Variable | Kab chahiye | Matlab |
|---|---|---|
| `DATABASE_URL` | Vercel par required; local me blank chhod sakte ho | Turso/libSQL database URL |
| `DATABASE_AUTH_TOKEN` | Vercel/Turso ke liye | Turso auth token |
| `AI_API_KEY` | Optional AI features ke liye | OpenAI-compatible provider ki key |
| `AI_BASE_URL` | Optional | Default `https://api.openai.com/v1` |
| `AI_MODEL` | Optional | Default `gpt-4o-mini` |
| `BLOB_READ_WRITE_TOKEN` | Optional Vercel Blob storage ke liye | Private document blobs ke liye token |

Login ke liye koi env var nahi chahiye. Real keys kabhi GitHub/ZIP me commit mat karo. Local AI chahiye to `.env.example` ko `.env` copy karo: `Copy-Item .env.example .env`

## 4. First-run setup

1. Super Admin account banao, login karo. Dashboard empty business records ke saath khulega; profile/rules defaults seed honge.
2. **Settings** me Company Profile check karo — PAN, GSTIN, turnover, certifications real values se bharo.
3. **Settings → Business Rules** me example defaults ko apne real rules se badlo: minimum tender value, margins, minimum profit, working capital, EMD budget, BG limit.
4. Tender laane ke liye PDF/Excel upload karo ya **Tenders → + Add Tender** se manual entry karo.
5. Tender ke **Profit Dashboard** me product rates + site cost bharo — fayda, scenarios aur verdict automatic banega.
6. Staff/other kharche **Payments & Expenses → Add Manual Expense** se add karo.

## 5. Honest limits

| Feature | Standalone behaviour |
|---|---|
| Login | Real login hai: first-run Super Admin setup + Viewer logins, hashed passwords, session cookie. Password reset button nahi hai (upar Security section dekho). |
| AI extraction, summary, BOQ text parsing | Sirf `AI_API_KEY` set hone par chalenge. Bina key ke clear "AI is not configured" message aayega; kuch fake/invent nahi hoga. |
| Scanned PDF/image OCR | Local **Tesseract.js (English)** se chalta hai, language data bundled hai, AI key nahi chahiye. Quality faint/skewed scans par kam ho sakti hai; failure ki wajah screen par dikhegi. |
| Database | Local: SQLite `data/app.db`. Vercel: Turso/libSQL via `DATABASE_URL` + `DATABASE_AUTH_TOKEN`. |
| Uploaded/generated files | Default: Turso/libSQL ki `file_blobs` table me private base64 bytes store hote hain. Optional: `BLOB_READ_WRITE_TOKEN` set ho to private Vercel Blob objects use honge aur `/api/blob` authenticated serve karega. |
| Bade uploads | Vercel free plan ki request-body limit lagbhag **4.5 MB** hai; bahut badi base64 PDF reject ho sakti hai. Local dev me ye limit nahi hai. |
| Word/ZIP extraction | Word/ZIP ka text extraction supported nahi hai. PDF, Excel aur image workflows supported hain. |
| GeM submission | Manual hi hai; koi fake GeM API nahi hai. |

## 6. Project structure

```text
SAC_INDIA_ERP_COMPLETE_LATEST/
├── api/                  Vercel functions: actions.ts, blob.ts
├── drizzle/              SQL migrations (reference copies)
├── public/               App icon
├── server/               ERP actions, schema, runtime, login, OCR
│   ├── actions.ts        Saare ERP operations + role guard
│   ├── auth.ts           Real login (setup, session, Viewer accounts)
│   ├── handler.ts        Shared HTTP handler
│   ├── migrationsData.ts Embedded migrations used at runtime
│   ├── pdfImages.ts      Scanned-PDF page-image extraction
│   ├── runtime.ts        DB, file blobs, AI/OCR runtime
│   └── schema.ts         Database schema
├── src/                  React client
│   ├── App.tsx           Complete ERP interface (simple tabs + Profit Dashboard)
│   ├── AuthGate.tsx      Login / first-run setup screen
│   ├── api.ts            Typed RPC client
│   ├── main.tsx          React entry point
│   └── theme.css         Light-green theme
├── dev-server.ts         Local API + Vite server
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

Runtime migrations `server/migrationsData.ts` me embedded hain taaki Vercel function filesystem tracing par depend na kare. `drizzle/*.sql` unhi migrations ki readable reference copies hain.

## 7. Troubleshooting

- **`npm install` fail:** Node 20+ confirm karo. Phir `npm cache clean --force` karke dobara `npm install` chalao.
- **Port 5173 busy hai:** purana dev server Ctrl+C se band karo, ya PowerShell me `$env:PORT=5174; npm run dev` chalakar `http://localhost:5174` kholo.
- **Vercel par data save nahi ho raha:** `DATABASE_URL`/`DATABASE_AUTH_TOKEN` check karo aur env change ke baad redeploy karo.
- **Login screen par atke ho / password bhool gaye:** Turso dashboard me database kholo, `auth_accounts` table ki row delete karo, phir link kholo — setup screen dobara aayegi. Business data delete nahi hoga.
- **"AI is not configured":** `AI_API_KEY` set karo; Vercel par redeploy, local par `.env` update karke dev server restart karo.
- **OCR slow hai:** Tesseract har scanned page ko process karta hai; bade scans me samay lagega.
- **Badi PDF Vercel par fail hai:** file ko chhota karo, local run use karo, ya Vercel plan limit check karo.
