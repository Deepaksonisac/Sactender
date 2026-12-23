# SAC INDIA ERP — Complete Latest Code (Standalone, Render-ready)

**Version:** 1.3.0 · **Package date:** 22 December 2026
**Root folder:** `SAC_INDIA_ERP_COMPLETE_LATEST`

Ye SAC INDIA Tender Management & Bidding ERP ka **complete latest standalone code** hai — 22 December 2026 ke live app jaisa hi. Isme hai:

- **Sirf kaam ke tabs:** Dashboard, Tenders (+ Tender Detail), BOQ & Costing, Documents, Bids, EMD & PBG, Orders & Execution, Payments & Expenses, Settings. Faltu tabs hata diye gaye hain (purana data database me safe hai, delete nahi hua).
- **Payments & Expenses:** Add Payment Received + **Add Manual Expense** — Staff Salary, Staff Advance, Staff Travel, Office, Rent, Electricity, Fuel, Bank Charges, Tender Fee, Material, Labour, Other. Bina tender ke General company expense bhi add hota hai. Upar totals: Total Received, Total Expense, Balance, This Month Expense, Staff Expense. Search, Type/Category/Month filter, CSV export.
- **Tender Profit Dashboard:** Settings me apne rules set karo (Minimum Tender Value, Minimum/Target/Preferred Margin %, Minimum Net Profit, Working Capital, EMD Budget, BG Limit, default GST/Transport/Installation/Labour %). Har tender par **product-wise costing** (BOQ Qty × Rate + GST) + **site-wise costing** (Transport, Installation, Labour, Cabling, Testing, Travel/Stay, Warranty + extra site kharche) = Total Cost automatic. Bid Price daalte hi **Expected Profit ₹ + Margin %**, 3 margin scenarios (Minimum/Target/Preferred), **Minimum Bid Price**, har rule ka Pass/Fail aur final verdict — Recommended / Needs Review / Not Recommended (override reason ke saath, auto-reject kabhi nahi).
- Premium light-green design, Ctrl+K search, global + Add, **Add / View / Edit / Delete** baaki sab tabs me, decision verdict, BOQ Amount = Quantity × Rate automatic. Dashboard par tender KPIs, upcoming deadlines aur recent tenders dikhte hain. (17 standard internal tasks ka data/action layer database me retained hai; simplified UI me alag Tasks tab nahi hai.)

> **Ye ZIP pichhle 1.2.0 package (16 December 2026) ko supersede karta hai.** Sirf isi latest copy ko rakho/use karo, purana delete kar do taaki purana version galti se deploy na ho.

## Pehle ye samjho

- Ye **standalone runnable package** hai: VS Code me chalega aur Render par deploy hoga. Koi Muse SDK ya Muse-only dependency nahi hai; dependencies public npm se aati hain.
- `node_modules` ZIP me nahi hai. `npm install` use banayega; `package-lock.json` included hai.
- Standalone copy **business records ke bina empty start** hoti hai. Company Profile aur Business Rules ke defaults seed honge, lekin live app ke tenders/BOQ/documents/costing records transfer nahi honge. **Ek hi jagah data bharo** taaki rates/costing do jagah split na hon.
- Koi secret, real database file ya production data ZIP me nahi hai. `.env.example` me sirf placeholders hain.

## ⚠️ Public access warning

Is build me login nahi hai. Jo bhi live URL kholega woh ERP records aur documents dekh sakta hai, aur records add, edit ya delete bhi kar sakta hai. Private GitHub repository se public Render URL private nahi hota. Is app ko real or sensitive business data ke saath deploy karne se pehle network/access protection lagao; secrets sirf Render ke Environment settings me rakho, repository me nahi.

## 1. VS Code me chalana (Windows / PowerShell)

Requirement: **Node.js 22 ya usse naya** (`node -v` se check karo).

1. ZIP extract karo.
2. VS Code me **File → Open Folder** se andar wala `SAC_INDIA_ERP_COMPLETE_LATEST` folder kholo (jisme `package.json` hai).
3. Terminal kholo (**Ctrl + `**) aur chalao:

```powershell
npm install
npm run dev
```

4. Browser me kholo: **http://localhost:5173** — dashboard seedha khulega.
5. Band karne ke liye terminal me **Ctrl + C** dabao.

Local me `DATABASE_URL` set na ho to app automatic local SQLite file `data/app.db` banayegi. Pehli request par tables aur profile/rules seed ban jayenge.

Useful commands:

```powershell
npm run typecheck
npm run build
npm start
```

## 2. Render par live karna — step by step

### Step 1 — Turso database banao (free)

Render service ke local filesystem ko persistent database na samjhein. Production data ke liye Turso/libSQL use karo:

1. Browser me **turso.tech** kholo → Sign up (GitHub se login sabse easy hai).
2. **Create Database** → naam do `sac-india-erp` → region me Mumbai/closest chuno → Create.
3. Database page par **Database URL** copy karo (`libsql://...` se shuru hoga) — ye `DATABASE_URL` hai.
4. **Create Token** se auth token banao aur copy karke safe rakho — ye `DATABASE_AUTH_TOKEN` hai.
   ⚠️ Token chat/WhatsApp par mat bhejo, sirf Render Environment settings me daalna hai.

(CLI pasand hai to: `turso db create sac-india-erp`, `turso db show --url sac-india-erp`, `turso db tokens create sac-india-erp`.)

### Step 2 — Render web service banao

1. **dashboard.render.com** kholo → **New → Web Service**.
2. GitHub repository `Deepaksonisac/Sactender` connect karke `main` branch select karo.
3. Runtime **Node** set karo. Build Command: `npm ci && npm run build`; Start Command: `npm start`.
4. Deploy se pehle Environment Variables me ye set karo:
   - `DATABASE_URL` = Turso wala Database URL
   - `DATABASE_AUTH_TOKEN` = Turso wala token
   - `AI_API_KEY` = optional, AI features ke liye (nahi hai to chhod do)
5. **Create Web Service** dabao. Deploy ke baad Render URL kholkar app verify karo. Yaad rahe: bina access protection ke URL public hai.

## 3. Environment variables

| Variable | Kab chahiye | Matlab |
|---|---|---|
| `DATABASE_URL` | Render/Vercel production par required; local me blank chhod sakte ho | Turso/libSQL database URL |
| `DATABASE_AUTH_TOKEN` | Turso ke liye production par required | Turso auth token |
| `AI_API_KEY` | Optional AI features ke liye | OpenAI-compatible provider ki key |
| `AI_BASE_URL` | Optional | Default `https://api.openai.com/v1` |
| `AI_MODEL` | Optional | Default `gpt-4o-mini` |
| `BLOB_READ_WRITE_TOKEN` | Optional Vercel Blob storage ke liye | Document blobs ke liye token |

Real keys kabhi GitHub/ZIP me commit mat karo. Local AI chahiye to `.env.example` ko `.env` copy karo: `Copy-Item .env.example .env`

## 4. First-run setup

1. Dashboard empty business records ke saath khulega; profile/rules defaults seed honge.
2. **Settings** me Company Profile check karo — PAN, GSTIN, turnover, certifications real values se bharo.
3. **Settings → Business Rules** me example defaults ko apne real rules se badlo: minimum tender value, margins, minimum profit, working capital, EMD budget, BG limit.
4. Tender ko **Tenders → + Add Tender** se manually enter karo.
5. Tender ke **Profit Dashboard** me product rates + site cost bharo — fayda, scenarios aur verdict automatic banega.
6. Staff/other kharche **Payments & Expenses → Add Manual Expense** se add karo.

## 5. Honest limits

| Feature | Standalone behaviour |
|---|---|
| Access | Login nahi hai; public deployment par anyone can read and modify ERP records. Production business data use karne se pehle access protection lagao. |
| AI extraction, summary, BOQ text parsing | Sirf `AI_API_KEY` set hone par chalenge. Bina key ke clear "AI is not configured" message aayega; kuch fake/invent nahi hoga. |
| Tender entry | Tender details **Tenders → + Add Tender** se manually enter hote hain. Dashboard par PDF/Excel smart-upload panel nahi hai. |
| Database | Local: SQLite `data/app.db`. Render/Vercel: Turso/libSQL via `DATABASE_URL` + `DATABASE_AUTH_TOKEN`. |
| Uploaded/generated files | Default: Turso/libSQL ki `file_blobs` table me base64 bytes store hote hain. Optional: `BLOB_READ_WRITE_TOKEN` set ho to Vercel Blob use hota hai. Login nahi hai, isliye documents private nahi hain. |
| GeM submission | Manual hi hai; koi fake GeM API nahi hai. |

## 6. Project structure

```text
SAC_INDIA_ERP_COMPLETE_LATEST/
├── api/                  Vercel functions: actions.ts, blob.ts
├── drizzle/              SQL migrations (reference copies)
├── public/               App icon
├── server/               ERP actions, schema, runtime, OCR
│   ├── actions.ts        Saare ERP operations + role guard
│   ├── handler.ts        Shared HTTP handler
│   ├── migrationsData.ts Embedded migrations used at runtime
│   ├── pdfImages.ts      Scanned-PDF page-image extraction
│   ├── runtime.ts        DB, file blobs, AI/OCR runtime
│   └── schema.ts         Database schema
├── src/                  React client
│   ├── App.tsx           Complete ERP interface (simple tabs + Profit Dashboard)
│   ├── api.ts            Typed RPC client
│   ├── main.tsx          React entry point
│   └── theme.css         Light-green theme
├── dev-server.ts         Local API + Vite server
├── render-server.ts      Render web service entry point
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

Runtime migrations `server/migrationsData.ts` me embedded hain taaki Vercel function filesystem tracing par depend na kare. `drizzle/*.sql` unhi migrations ki readable reference copies hain.

## 7. Troubleshooting

- **`npm install` fail:** Node 22+ confirm karo. Phir `npm cache clean --force` karke dobara `npm install` chalao.
- **Port 5173 busy hai:** purana dev server Ctrl+C se band karo, ya PowerShell me `$env:PORT=5174; npm run dev` chalakar `http://localhost:5174` kholo.
- **Production par data save nahi ho raha:** `DATABASE_URL`/`DATABASE_AUTH_TOKEN` check karo aur env change ke baad redeploy karo.
- **"AI is not configured":** `AI_API_KEY` set karo; Render/Vercel par redeploy, local par `.env` update karke dev server restart karo.
