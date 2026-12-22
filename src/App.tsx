import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeft, Calculator, Download, Eye, FileSearch, FileSpreadsheet, FileText, FolderArchive, Gavel, Landmark, LayoutDashboard, PackageCheck, Bell, ChevronRight, ChevronsLeft, ChevronsRight, Inbox, Menu, Pencil, Plus, RefreshCw, Search, Settings, ShieldCheck, Trash2, UploadCloud, Wallet, X, type LucideIcon
} from "lucide-react";
import readXlsxFile from "read-excel-file/browser";
import { api, type ApiResponse } from "./api";
/* Standalone replacements for the Muse SDK helpers this file used:
   - fileToBase64: reads a File into { dataBase64, mimeType } in the browser.
   - FIELDS: the SDK macro emitted one { name } prop object per action field,
     spread onto inputs purely as form-field naming metadata. A nested Proxy
     reproduces that shape for every action/field pair. */
async function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return { dataBase64: btoa(bin), mimeType: file.type || "application/octet-stream" };
}
const FIELDS: Record<string, Record<string, { name: string }>> = new Proxy(
  {},
  {
    get: (_t, action) =>
      new Proxy(
        {},
        { get: (_t2, field) => ({ name: String(field) }) },
      ),
  },
) as Record<string, Record<string, { name: string }>>;

type State = ApiResponse<typeof api, "getState">;
type Row = Record<string, unknown>;
const asRows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const s = (v: unknown): string => (v == null ? "" : String(v));
const n = (v: unknown): number => (typeof v === "number" ? v : Number(v) || 0);
const b = (v: unknown): boolean => v === 1 || v === true;

export const inr = (v: number): string =>
  "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 0 });
export const inrFull = (v: number): string =>
  "₹" + v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-");
}
export function daysUntil(iso: string): number | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}
export const STATUSES = ["New", "Under Review", "Ready to Submit", "Bid Submitted", "Under Evaluation", "Won", "Lost", "Cancelled", "Completed"];
export const ROLES = ["Super Admin", "Management", "Tender Manager", "Tender Executive", "Accounts / Finance", "Viewer"];
export const DOC_TYPES = [
  "Tender Document", "PAN Card", "GST Certificate", "MSME / Udyam Certificate",
  "Turnover Certificate", "Experience / Work Order", "OEM Authorization",
  "EMD Document", "PBG Document", "Bid Acknowledgement", "Invoice", "Other",
];
export function statusColor(status: string): string {
  if (["Won", "Eligible", "Completed", "Order Received"].includes(status)) return "var(--good)";
  if (["Lost", "Not Eligible", "Cancelled"].includes(status)) return "var(--bad)";
  if (["Bid Submitted", "Technical Evaluation", "Financial Evaluation", "Work in Progress"].includes(status)) return "var(--accent)";
  if (["On Hold", "Eligibility Pending", "Under Review", "AI Processing"].includes(status)) return "var(--warn)";
  return "var(--dim)";
}

export interface CostingCalc { direct: number; indirect: number; totalCost: number; grossProfit: number; netProfit: number; margin: number; markup: number; gstAmount: number; totalQuote: number }
export function costingCalc(c: Row): CostingCalc {
  const direct = n(c.material) + n(c.labour) + n(c.installation) + n(c.transport) + n(c.accessories) + n(c.subcontractor) + n(c.otherDirect) + n(c.civil) + n(c.electrical) + n(c.engineering) + n(c.travelStay) + n(c.testingCommissioning);
  const indirect = n(c.admin) + n(c.finance) + n(c.bank) + n(c.processing) + n(c.warrantyProv) + n(c.amcProv) + n(c.contingency) + n(c.otherOverhead);
  const totalCost = direct + indirect + n(c.nonRecoverableGst);
  const selling = n(c.sellingExGst);
  const grossProfit = selling - direct;
  const netProfit = selling - totalCost;
  const gstAmount = (selling * n(c.gstRate)) / 100;
  return {
    direct, indirect, totalCost, grossProfit, netProfit,
    margin: selling > 0 ? (netProfit / selling) * 100 : 0,
    markup: totalCost > 0 ? (netProfit / totalCost) * 100 : 0,
    gstAmount, totalQuote: selling + gstAmount,
  };
}
/* ---------- Excel workbook parsing (BOQ automation) ----------
   Reads EVERY worksheet of an uploaded .xlsx workbook in the browser,
   finds each sheet's header row, and maps columns by header
   keywords. Sheet names and row structure are preserved on the imported
   BOQ rows; sheets or rows whose text mentions spares / optionals are
   categorised separately so spare quantities are never mixed into the
   main BOQ. Amounts are never trusted from the sheet — the ERP always
   recomputes Amount = Quantity × Rate. */
export interface WorkbookRow { itemNo: string; description: string; specs: string; make: string; model: string; unit: string; qty: number; rate: number; remarks: string; category: string }
export interface WorkbookSheet { name: string; rows: WorkbookRow[] }
const cellText = (v: unknown): string => (v == null ? "" : String(v).trim());
const cellNum = (v: unknown): number => { const x = Number(String(v ?? "").replace(/[^0-9.]/g, "")); return Number.isFinite(x) ? x : 0; };
function headerIndex(headers: string[], keys: string[]): number {
  return headers.findIndex((h) => keys.some((k) => h === k || h.startsWith(k) || h.includes(k)));
}
export async function parseWorkbookFile(file: File): Promise<{ sheets: WorkbookSheet[]; totalRows: number }> {
  const sheets: WorkbookSheet[] = [];
  let totalRows = 0;
  const workbookSheets = await readXlsxFile(file);
  for (const workbookSheet of workbookSheets) {
    const name = workbookSheet.sheet;
    const aoa = workbookSheet.data as unknown[][];
    let headerRow = -1;
    let cols = { itemNo: -1, desc: -1, specs: -1, make: -1, model: -1, unit: -1, qty: -1, rate: -1, remarks: -1 };
    for (let r = 0; r < Math.min(aoa.length, 20); r++) {
      const headers = (aoa[r] ?? []).map((c) => cellText(c).toLowerCase().replace(/\s+/g, " "));
      const desc = headerIndex(headers, ["description", "item name", "particulars", "item description", "name of item", "product"]);
      const qty = headerIndex(headers, ["quantity", "qty", "qnty"]);
      const rate = headerIndex(headers, ["rate", "unit price", "price per", "unit rate"]);
      if (desc >= 0 && (qty >= 0 || rate >= 0)) {
        headerRow = r;
        cols = {
          itemNo: headerIndex(headers, ["s.no", "sno", "sr no", "item no", "item number", "sl no", "sl."]),
          desc, specs: headerIndex(headers, ["specification", "spec", "technical"]),
          make: headerIndex(headers, ["make", "brand"]), model: headerIndex(headers, ["model"]),
          unit: headerIndex(headers, ["unit", "uom"]), qty, rate,
          remarks: headerIndex(headers, ["remark", "note", "comment"]),
        };
        break;
      }
    }
    if (headerRow < 0) continue;
    const sheetCat = /spare/i.test(name) ? "Spare" : /optional/i.test(name) ? "Optional" : "Main";
    const rows: WorkbookRow[] = [];
    for (let r = headerRow + 1; r < aoa.length; r++) {
      const row = aoa[r] ?? [];
      const get = (ix: number) => (ix >= 0 ? row[ix] : "");
      const description = cellText(get(cols.desc));
      const qty = cellNum(get(cols.qty));
      if (!description && qty === 0) continue;
      if (/^total|^grand total/i.test(description)) continue;
      const rowText = `${description} ${cellText(get(cols.remarks))}`;
      rows.push({
        itemNo: cellText(get(cols.itemNo)), description,
        specs: cellText(get(cols.specs)), make: cellText(get(cols.make)), model: cellText(get(cols.model)),
        unit: cellText(get(cols.unit)) || "Nos", qty, rate: cellNum(get(cols.rate)),
        remarks: cellText(get(cols.remarks)),
        category: /spare/i.test(rowText) ? "Spare" : /optional/i.test(rowText) ? "Optional" : sheetCat,
      });
    }
    if (rows.length > 0) { sheets.push({ name, rows }); totalRows += rows.length; }
  }
  return { sheets, totalRows };
}

export function blockedTotals(data: State): { emd: number; pbg: number } {
  const securities = asRows(data.securities);
  const tenders = asRows(data.tenders);
  const bids = asRows(data.bids);
  const orders = asRows(data.orders);
  let emd = 0, pbg = 0;
  for (const t of tenders) {
    const secEmd = securities.filter((x) => n(x.tenderId) === n(t.id) && s(x.kind) === "EMD" && s(x.status) === "Blocked").reduce((a, x) => a + n(x.amount), 0);
    if (secEmd > 0) emd += secEmd;
    else if (bids.some((x) => n(x.tenderId) === n(t.id) && b(x.emdSubmitted) && s(x.result) !== "Lost")) emd += n(t.emdAmount);
    const secPbg = securities.filter((x) => n(x.tenderId) === n(t.id) && s(x.kind) === "PBG" && s(x.status) === "Blocked").reduce((a, x) => a + n(x.amount), 0);
    if (secPbg > 0) pbg += secPbg;
    else {
      const o = orders.find((x) => n(x.tenderId) === n(t.id) && s(x.status) !== "Completed");
      if (o) pbg += n(o.pbgAmount);
    }
  }
  return { emd, pbg };
}

export interface EligCheck { label: string; requirement: string; companyValue: string; verdict: "Pass" | "Fail" | "Verify" | "Not Required" }
export function eligibilityChecks(tender: Row, profile: Row | null): { checks: EligCheck[]; pct: number; verdict: string } {
  const checks: EligCheck[] = [];
  const p = profile ?? {};
  if (n(tender.minTurnover) > 0) {
    const have = n(p.annualTurnover);
    checks.push({ label: "Annual Turnover", requirement: `Min ${inr(n(tender.minTurnover))}`, companyValue: have > 0 ? inr(have) : "Not recorded in profile", verdict: have === 0 ? "Verify" : have >= n(tender.minTurnover) ? "Pass" : "Fail" });
  }
  if (n(tender.reqExperienceYears) > 0) {
    const have = n(p.yearsExperience);
    checks.push({ label: "Years of Experience", requirement: `${n(tender.reqExperienceYears)} years`, companyValue: have > 0 ? `${have} years` : "Not recorded in profile", verdict: have === 0 ? "Verify" : have >= n(tender.reqExperienceYears) ? "Pass" : "Fail" });
  }
  if (s(tender.similarWork)) {
    const have = n(p.similarProjects);
    checks.push({ label: "Similar Work Experience", requirement: s(tender.similarWork), companyValue: have > 0 ? `${have} similar projects recorded` : "Not recorded in profile", verdict: have > 0 ? "Verify" : "Verify" });
  }
  // A credential that is simply not recorded in SAC's own profile is "Needs
  // Verification", never a Fail — absence from the profile does not prove the
  // company lacks the credential. Fail is reserved for recorded values that
  // genuinely fall short (e.g. turnover below the tender minimum).
  if (b(tender.gstRequired)) checks.push({ label: "GST Registration", requirement: "GSTIN required", companyValue: s(p.gstin) || "Not recorded in profile — add it in Settings to verify", verdict: s(p.gstin) ? "Pass" : "Verify" });
  if (b(tender.panRequired)) checks.push({ label: "PAN", requirement: "PAN required", companyValue: s(p.pan) || "Not recorded in profile — add it in Settings to verify", verdict: s(p.pan) ? "Pass" : "Verify" });
  if (b(tender.oemRequired)) {
    const oem = s(p.oemAuthorizations);
    checks.push({ label: "OEM Authorization", requirement: s(tender.manufacturerAuth) || "OEM / manufacturer authorization required", companyValue: oem || "None recorded in profile — record OEM authorizations in Settings / Document Repository to verify", verdict: "Verify" });
  }
  if (s(tender.msmeRequired)) {
    const msme = s(p.msmeStatus);
    checks.push({ label: "MSME / Udyam", requirement: s(tender.msmeRequired), companyValue: msme || "Not recorded in profile", verdict: msme ? "Verify" : "Verify" });
  }
  if (s(tender.certificationsRequired)) {
    const certs = s(p.certifications).toLowerCase();
    const req = s(tender.certificationsRequired);
    const first = (req.split(",")[0] ?? "").trim().toLowerCase();
    checks.push({ label: "Required Certifications", requirement: req, companyValue: s(p.certifications) || "None recorded in profile", verdict: first && certs.includes(first) ? "Pass" : "Verify" });
  }
  if (s(tender.techQualification)) checks.push({ label: "Technical Qualification", requirement: s(tender.techQualification), companyValue: "Manual verification required", verdict: "Verify" });
  if (s(tender.finQualification)) checks.push({ label: "Financial Qualification", requirement: s(tender.finQualification), companyValue: "Manual verification required", verdict: "Verify" });
  const verifiable = checks.filter((c) => c.verdict === "Pass" || c.verdict === "Fail");
  const passed = verifiable.filter((c) => c.verdict === "Pass").length;
  const pct = verifiable.length > 0 ? Math.round((passed / verifiable.length) * 100) : 0;
  const verdict = checks.some((c) => c.verdict === "Fail") ? "Not Eligible" : checks.length === 0 ? "Needs Verification" : verifiable.length === checks.length && pct === 100 ? "Eligible" : "Needs Verification";
  return { checks, pct, verdict };
}

/* ---------- shared UI bits ---------- */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] transition duration-200 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-pop)] sm:p-6 ${className}`}>{children}</div>;
}
export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display flex min-w-0 items-center gap-2.5 text-[17px] font-bold text-[var(--navy)]">
        <span aria-hidden="true" className="h-6 w-1.5 shrink-0 rounded-full bg-[linear-gradient(180deg,var(--gold),var(--accent))]" />
        <span className="min-w-0">{children}</span>
      </h2>
      {right}
    </div>
  );
}
export function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-dashed border-[var(--border-strong)] bg-[linear-gradient(180deg,var(--surface2),var(--surface))] px-5 py-9 text-center">
      <span aria-hidden="true" className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-strong)] shadow-[var(--shadow-card)]"><Inbox size={22} strokeWidth={2} /></span>
      <p className="mx-auto max-w-md text-sm leading-6 text-[var(--dim)]">{text}</p>
    </div>
  );
}
export const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--text)] shadow-[inset_0_1px_2px_rgb(15_61_34/0.05)] transition duration-150 placeholder:font-normal placeholder:text-[#7d9a86] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:ring-4 focus:ring-[var(--accent)]/15 focus:outline-none disabled:bg-[var(--surface2)] disabled:text-[var(--dim)]";
export const btnPrimary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))] px-4 py-2.5 text-sm font-bold text-white shadow-[var(--shadow-btn)] transition duration-150 hover:-translate-y-px hover:brightness-105 active:translate-y-0 disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none";
export const btnGhost = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-semibold text-[var(--navy)] shadow-[0_1px_2px_rgb(15_61_34/0.05)] transition duration-150 hover:-translate-y-px hover:border-[var(--accent)] hover:bg-[var(--surface2)] hover:text-[var(--accent-strong)] active:translate-y-0 disabled:translate-y-0 disabled:opacity-50";
export const btnDanger = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-3.5 py-2.5 text-sm font-semibold text-[var(--bad)] transition duration-150 hover:-translate-y-px hover:border-[var(--bad)]/50 hover:bg-red-100 active:translate-y-0 disabled:translate-y-0 disabled:opacity-50";
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-extrabold tracking-[0.09em] text-[var(--navy2)] uppercase">{label}</span>
      {children}
    </label>
  );
}
export function NumField({ label, value, onChange, disabled }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <Field label={label}>
      <input aria-label={label} type="number" min={0} className={inputCls} disabled={disabled} value={value || ""} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </Field>
  );
}
export function Badge({ text, color }: { text: string; color?: string }) {
  const c = color ?? "var(--accent)";
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold tracking-wide whitespace-normal text-center leading-tight shadow-[0_1px_2px_rgb(15_61_34/0.06)]" style={{ color: c, background: `color-mix(in srgb, ${c} 10%, white)`, border: `1px solid color-mix(in srgb, ${c} 35%, white)` }}>
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} />
      {text}
    </span>
  );
}
export function TenderPicker({ tenders, value, onChange, label = "Tender" }: { tenders: Row[]; value: number; onChange: (id: number) => void; label?: string }) {
  return (
    <Field label={label}>
      <select aria-label={label} className={inputCls} value={value || ""} onChange={(e) => onChange(Number(e.target.value))}>
        <option value="">Select a tender…</option>
        {tenders.map((t) => <option key={n(t.id)} value={n(t.id)}>{s(t.tenderNo)} — {s(t.title)}</option>)}
      </select>
    </Field>
  );
}

/* ---------- Tender form (create / edit / AI review) ---------- */
export type TenderFormState = Record<string, string | number>;
export function emptyTenderForm(): TenderFormState {
  return {
    tenderNo: "", refNo: "", title: "", department: "", buyer: "", category: "", productCategory: "",
    tenderType: "", procurementType: "", location: "", deliveryLocation: "", quantity: "",
    estValue: 0, docFee: 0, emdAmount: 0, emdExemption: "", status: "New",
    publishedDate: "", downloadStart: "", clarificationStart: "", clarificationEnd: "", preBidDate: "",
    submissionStart: "", deadline: "", techOpening: "", finOpening: "", resultDate: "",
    minTurnover: 0, reqExperienceYears: 0, similarWork: "", workOrdersReq: "", completionCertReq: "",
    oemRequired: 0, manufacturerAuth: "", gstRequired: 0, panRequired: 0, msmeRequired: "",
    startupExemption: "", techQualification: "", finQualification: "", certificationsRequired: "",
    emdValidity: "", pbgAmount: 0, pbgTerms: "", securityDeposit: "", paymentTerms: "", advanceTerms: "",
    deliveryPenalty: "", liquidatedDamages: "", warrantyPeriod: "", amcRequirements: "", additionalFinancial: "",
    techSpecs: "", brandRequirements: "", modelRequirements: "", standardsRequired: "", installationReq: "",
    testingReq: "", commissioningReq: "", afterSales: "", submissionInstructions: "", specialTerms: "",
    risks: "", extractionConfidence: 0, summary: "", sourceFileName: "", fieldSources: "{}", notes: "",
  };
}
export function tenderToForm(t: Row): TenderFormState {
  const f = emptyTenderForm();
  for (const k of Object.keys(f)) {
    const v = t[k];
    if (typeof v === "number") f[k] = v;
    else if (typeof v === "string") f[k] = v;
  }
  return f;
}
const TF_TEXT: [string, string][] = [
  ["tenderNo", "Tender No. *"], ["title", "Work / Title *"],
  ["department", "Department"], ["buyer", "Buyer"],
  ["location", "Location"], ["deliveryLocation", "Delivery Period & Location"],
  ["quantity", "Quantity"],
];
const TF_DATES: [string, string][] = [
  ["submissionStart", "Bid Start Date"], ["deadline", "Bid End Date"], ["techOpening", "Opening Date"],
];
const TF_ELIG: [string, string][] = [
  ["similarWork", "Experience / Similar Work"], ["certificationsRequired", "Certificates Required"],
];
const TF_FIN: [string, string][] = [
  ["pbgTerms", "ePBG Terms"], ["paymentTerms", "Payment Terms"], ["warrantyPeriod", "Warranty"],
];

export function TenderForm({ form, setForm, pages, readOnly }: { form: TenderFormState; setForm: (f: TenderFormState) => void; pages?: Record<string, string>; readOnly?: boolean }) {
  const set = (k: string, v: string | number) => setForm({ ...form, [k]: v });
  const notFound = (k: string) => s(form[k]) === "Not Found";
  const pageTag = (k: string) => pages && pages[k] ? <span className="ml-1 font-normal text-[var(--accent)]">(p. {pages[k]})</span> : null;
  const textGrid = (fields: [string, string][]) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(([k, label]) => (
        <Field key={k} label={label}>
          <input aria-label={label} className={`${inputCls} ${notFound(k) ? "border-[var(--warn)] bg-[var(--warn-soft)]" : ""}`} disabled={readOnly}
            value={s(form[k])} onChange={(e) => set(k, e.target.value)} placeholder={notFound(k) ? "Not Found in document" : ""} />
          {pageTag(k)}
        </Field>
      ))}
    </div>
  );
  const statusOptions = Array.from(new Set([...STATUSES, s(form.status)].filter(Boolean)));
  const head = "font-display mb-4 flex items-center gap-2 rounded-xl bg-[linear-gradient(90deg,var(--accent-soft),transparent)] px-3.5 py-2.5 text-[13px] font-bold tracking-[0.1em] text-[var(--navy)] uppercase";
  return (
    <div className="space-y-6">
      <div>
        <h3 className={head}>Tender Details</h3>
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Status">
            <select aria-label="Status" className={inputCls} disabled={readOnly} value={s(form.status)} onChange={(e) => set("status", e.target.value)}>
              {statusOptions.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </Field>
          <NumField label="Estimated Value (₹)" value={n(form.estValue)} onChange={(v) => set("estValue", v)} disabled={readOnly} />
          <NumField label="EMD Amount (₹)" value={n(form.emdAmount)} onChange={(v) => set("emdAmount", v)} disabled={readOnly} />
        </div>
        {textGrid(TF_TEXT)}
      </div>
      <div>
        <h3 className={head}>Important Dates</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {TF_DATES.map(([k, label]) => (
            <Field key={k} label={label}>
              <input aria-label={label} type="date" className={inputCls} disabled={readOnly} value={s(form[k]).slice(0, 10)} onChange={(e) => set(k, e.target.value)} />
            </Field>
          ))}
        </div>
      </div>
      <div>
        <h3 className={head}>Eligibility &amp; Terms</h3>
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumField label="Minimum Turnover (₹)" value={n(form.minTurnover)} onChange={(v) => set("minTurnover", v)} disabled={readOnly} />
          <NumField label="Experience (Years)" value={n(form.reqExperienceYears)} onChange={(v) => set("reqExperienceYears", v)} disabled={readOnly} />
        </div>
        {textGrid([...TF_ELIG, ...TF_FIN])}
      </div>
    </div>
  );
}

const TENDER_NUM_FIELDS = new Set(["estValue", "docFee", "emdAmount", "minTurnover", "reqExperienceYears", "pbgAmount", "extractionConfidence"]);
const TENDER_BOOL_FIELDS = new Set(["oemRequired", "gstRequired", "panRequired"]);
// Mirrors the createTender/updateTender request caps in server/src/actions.ts.
// Extracted GeM clause text is truncated to the cap instead of failing the save.
const TENDER_TEXT_CAPS: Record<string, number> = {
  tenderNo: 120, refNo: 300, title: 1000, department: 1000, buyer: 1000, category: 500, productCategory: 500,
  tenderType: 300, procurementType: 300, location: 1000, deliveryLocation: 1000, quantity: 2000, emdExemption: 2000,
  status: 60, similarWork: 8000, workOrdersReq: 4000, completionCertReq: 4000, manufacturerAuth: 4000,
  msmeRequired: 1000, startupExemption: 1000, techQualification: 8000, finQualification: 8000,
  certificationsRequired: 4000, emdValidity: 1000, pbgTerms: 4000, securityDeposit: 4000, paymentTerms: 8000,
  advanceTerms: 4000, deliveryPenalty: 4000, liquidatedDamages: 4000, warrantyPeriod: 1000, amcRequirements: 4000,
  additionalFinancial: 8000, techSpecs: 20000, brandRequirements: 4000, modelRequirements: 4000,
  standardsRequired: 4000, installationReq: 8000, testingReq: 8000, commissioningReq: 8000, afterSales: 4000,
  submissionInstructions: 8000, specialTerms: 8000, risks: 8000, summary: 12000, sourceFileName: 300, fieldSources: 20000, notes: 8000,
};

export function formToPayload(f: TenderFormState) {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(f)) {
    if (TENDER_NUM_FIELDS.has(k)) {
      // A numeric field the document did not state arrives as "Not Found" or
      // "" — it must reach the server as the number 0, never as a string, or
      // request validation rejects the whole save.
      out[k] = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.]/g, "")) || 0;
    } else if (TENDER_BOOL_FIELDS.has(k)) {
      out[k] = v === 1 || v === "1" || v === "Yes" ? 1 : 0;
    } else if (typeof v === "string") {
      const cleaned = v === "Not Found" ? "" : v;
      out[k] = cleaned.slice(0, TENDER_TEXT_CAPS[k] ?? 8000);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// Turns an action failure into the specific reason (field-level validation
// issues when the server provides them) instead of a generic failure line.
export function errText(e: unknown, fallback: string): string {
  if (e && typeof e === "object") {
    const issues = (e as { issues?: unknown }).issues;
    if (Array.isArray(issues) && issues.length > 0) {
      return issues.map((i) => {
        const it = i as { path?: unknown; message?: unknown };
        const path = Array.isArray(it.path) ? it.path.map(String).join(".") : "";
        return `${path ? `${path}: ` : ""}${String(it.message ?? "invalid value")}`;
      }).join(" · ");
    }
    const msg = (e as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim() && !/something went wrong/i.test(msg)) return msg;
  }
  return fallback;
}

/* ================= VIEWS ================= */
function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["state"] });
}

/* Delete with a confirmation dialog that names the record. Used by every
   record list in the ERP so no delete is ever one accidental tap, and the
   user always sees exactly what (and what connected data) will go. */
export function ConfirmDeleteButton({ recordName, warning, label = "Delete", small = false, onConfirm }: {
  recordName: string;
  warning?: string;
  label?: string;
  small?: boolean;
  onConfirm: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    setBusy(true); setErr("");
    try { await onConfirm(); setOpen(false); }
    catch (e) { setErr(errText(e, "Delete failed. Nothing was removed — try again.")); }
    finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" aria-label={`${label} ${recordName}`}
        className={small ? "inline-flex min-h-8 items-center gap-1 rounded-full border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-2.5 py-1 text-xs font-bold text-[var(--bad)] transition hover:border-[var(--bad)]/50 hover:bg-red-100" : btnDanger}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}>
        <Trash2 size={small ? 13 : 15} />{label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgb(15_61_34/0.45)] p-4 backdrop-blur-sm sm:items-center" role="presentation" onClick={() => !busy && setOpen(false)}>
          <div role="alertdialog" aria-modal="true" aria-label={`Confirm delete ${recordName}`}
            className="sac-animate-in w-full max-w-md rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-pop)]"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display flex items-center gap-2 text-base font-bold text-[var(--bad)]"><AlertTriangle size={18} /> Delete this record?</h3>
            <p className="mt-2 text-sm text-[var(--text)]"><strong>{recordName}</strong></p>
            {warning && <p className="mt-1.5 text-sm text-[var(--dim)]">{warning}</p>}
            <p className="mt-1.5 text-sm text-[var(--dim)]">This cannot be undone.</p>
            {err && <p role="alert" className="mt-2 text-sm font-medium text-[var(--bad)]">{err}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className={btnGhost} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--bad)] px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_20px_-8px_rgb(200_30_43/0.7)] transition hover:-translate-y-px hover:brightness-110 active:translate-y-0 disabled:opacity-50" disabled={busy} onClick={() => void run()}>
                <Trash2 size={15} />{busy ? "Deleting…" : "Yes, Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* Full-record detail grid used by the View expansion in record lists. */
export function DetailGrid({ entries }: { entries: [string, string][] }) {
  const shown = entries.filter(([, v]) => v !== "" && v !== "—");
  if (shown.length === 0) return <p className="text-sm text-[var(--dim)]">No further details recorded.</p>;
  return (
    <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
      {shown.map(([k, v]) => (
        <div key={k} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5">
          <dt className="text-[10.5px] font-extrabold tracking-[0.09em] text-[var(--dim)] uppercase">{k}</dt>
          <dd className="mt-0.5 text-sm font-semibold break-words text-[var(--text)]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* Prominent "+ Add" button shown at the top of every list/module (and in
   empty states) so creating a record manually — without uploading a PDF —
   is always one obvious tap away, in every tab. */
export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className={btnPrimary} aria-label={label} onClick={onClick}>
      <Plus size={16} strokeWidth={2.6} />{label}
    </button>
  );
}
/* Ask the All Tenders tab to open its manual Add Tender form on arrival
   (used by the Dashboard / global + Add menu). */
export function requestAddTender() {
  try { sessionStorage.setItem("sac-open-add-tender", "1"); } catch { /* storage unavailable */ }
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="group relative overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[linear-gradient(160deg,var(--surface),var(--surface2))] p-4 shadow-[var(--shadow-card)] transition duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-pop)]">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${accent ?? "var(--navy)"}, var(--gold))` }} />
      <p className="text-[11px] font-extrabold tracking-[0.09em] text-[var(--dim)] uppercase">{label}</p>
      <p className="font-display mt-1.5 truncate text-[23px] leading-7 font-bold [font-variant-numeric:tabular-nums]" style={{ color: accent ?? "var(--navy)" }}>{value}</p>
      {sub && <p className="mt-0.5 text-xs font-medium text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

/* ================= SIMPLE ERP — only what a company needs =================
   After AI extraction: tender details, BOQ & costing, documents.
   After bidding: bids, EMD/PBG, orders, payments & expenses.
   Removed tabs (calendar, decision, eligibility, compliance, vendors,
   tasks, results, execution, AMC, finance, reports, assistant, users)
   are gone from the active UI; their records stay untouched in the DB. */
export const nf = (v: unknown): string => (s(v).trim() && s(v).trim() !== "Not Found" ? s(v) : "Not Found");
export const moneyNF = (v: unknown): string => (n(v) > 0 ? inr(n(v)) : "Not Found");
export const dateNF = (v: unknown): string => (s(v).trim() ? fmtDate(s(v)) : "Not Found");
export function decisionColor(r: string): string {
  if (r.startsWith("HIGH") || r === "RECOMMENDED") return "var(--good)";
  if (r === "NEEDS MANAGEMENT REVIEW") return "var(--warn)";
  return "var(--bad)";
}
export function decisionShort(data: State, t: Row): { label: string; color: string; reason: string } {
  const d = evaluateDecision(t, data, { advancePct: 50, collectionDays: 45 });
  const label = d.recommendation.startsWith("HIGH") || d.recommendation === "RECOMMENDED"
    ? "Recommended"
    : d.recommendation === "NEEDS MANAGEMENT REVIEW" ? "Needs Review" : "Not Recommended";
  return { label, color: decisionColor(d.recommendation), reason: d.reasons[0] ?? "" };
}
export const thCls = "px-2.5 py-2.5 text-left whitespace-normal";
export const tdCls = "px-2.5 py-2.5 align-top break-words";
export function SimpleTable({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
      <table className="w-full min-w-[680px] text-[13px]">
        <thead><tr>{head.map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function tenderLabel(data: State, id: unknown): string {
  const t = asRows(data.tenders).find((x) => n(x.id) === n(id));
  return t ? `${s(t.tenderNo)} — ${s(t.title)}` : "—";
}
export function receivedFor(data: State, orderId: number): number {
  return asRows(data.payments).filter((p) => n(p.orderId) === orderId && s(p.kind) === "Payment").reduce((a, p) => a + n(p.amount), 0);
}
export function RowActions({ name, canEdit, onView, onEdit, onDelete, deleteWarning }: {
  name: string; canEdit: boolean; onView?: () => void; onEdit?: () => void;
  onDelete?: () => Promise<void>; deleteWarning?: string;
}) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {onView && <button type="button" className={btnGhost} aria-label={`View ${name}`} onClick={onView}><Eye size={15} />View</button>}
      {canEdit && onEdit && <button type="button" className={btnGhost} aria-label={`Edit ${name}`} onClick={onEdit}><Pencil size={15} />Edit</button>}
      {canEdit && onDelete && <ConfirmDeleteButton recordName={name} warning={deleteWarning} onConfirm={onDelete} />}
    </span>
  );
}

export function HomeView({ data, canEdit, go, openTender, openProfit }: { data: State; canEdit: boolean; go: (v: string) => void; openTender: (id: number) => void; openTenderEdit?: (id: number) => void; openProfit: (id: number) => void }) {
  const tenders = asRows(data.tenders);
  const bids = asRows(data.bids);
  const orders = asRows(data.orders);
  const submitted = bids.filter((x) => s(x.approvalStage) === "Submitted" || ["Submitted", "Under Evaluation", "Won", "Lost"].includes(s(x.result)) || s(x.submissionDate)).length;
  const won = tenders.filter((t) => s(t.status) === "Won" || bids.some((x) => n(x.tenderId) === n(t.id) && s(x.result) === "Won")).length;
  const outstanding = orders.reduce((a, o) => a + Math.max(0, n(o.awardValue) - receivedFor(data, n(o.id))), 0);
  const upcoming = tenders
    .filter((t) => { const d = daysUntil(s(t.deadline)); return d !== null && d >= 0 && !["Won", "Lost", "Cancelled", "Completed"].includes(s(t.status)); })
    .sort((a, b2) => s(a.deadline).localeCompare(s(b2.deadline)))
    .slice(0, 5);
  const recent = tenders.slice(0, 5);
  const profitRows = tenders.map((t) => ({ t, f: profitFigures(data, t) }));
  const totalExpectedProfit = profitRows
    .filter(({ t, f }) => f.hasCosting && f.bidPrice > 0 && !["Lost", "Cancelled", "Completed"].includes(s(t.status)))
    .reduce((a, { f }) => a + f.profit, 0);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Total Tenders" value={String(tenders.length)} />
        <Kpi label="Bid Submitted" value={String(submitted)} accent="var(--accent)" />
        <Kpi label="Won" value={String(won)} accent="var(--good)" />
        <Kpi label="EMD Blocked" value={inr(blockedTotals(data).emd)} accent="var(--warn)" />
        <Kpi label="Pending Payment" value={inr(outstanding)} sub="Order value − received" accent="var(--warn)" />
        <Kpi label="Total Expected Profit" value={inr(totalExpectedProfit)} sub="Active tenders, costing ke hisab se" accent={totalExpectedProfit >= 0 ? "var(--good)" : "var(--bad)"} />
      </div>
      <Card>
        <SectionTitle>Tender Profit Summary — Fayda Ek Nazar Me</SectionTitle>
        {tenders.length === 0 ? <Empty text="Abhi koi tender nahi hai. Neeche PDF upload karein — phir har tender ka profit yahan automatic dikhega." /> : (
          <>
          <div className="space-y-3 sm:hidden">
            {profitRows.map(({ t, f }) => {
              const v = profitVerdict(data, t, f);
              return (
                <button key={n(t.id)} type="button" className="block w-full rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4 text-left" onClick={() => openProfit(n(t.id))} aria-label={`Profit Dashboard ${s(t.tenderNo)}`}>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-[var(--navy)]">{s(t.tenderNo)}</strong>
                    <Badge text={v.label} color={v.color} />
                  </span>
                  <span className="mt-1 block truncate text-sm text-[var(--dim)]">{s(t.title)}</span>
                  <span className="mt-2 grid grid-cols-2 gap-2 text-[13px]">
                    <span>Value<br /><strong>{moneyNF(t.estValue)}</strong></span>
                    <span>Total Cost<br /><strong>{f.totalCost > 0 ? inr(f.totalCost) : "Costing baki"}</strong></span>
                    <span>Bid Price<br /><strong>{f.bidPrice > 0 ? inr(f.bidPrice) : "—"}</strong></span>
                    <span>Expected Profit<br /><strong style={{ color: f.bidPrice > 0 ? (f.profit >= 0 ? "var(--good)" : "var(--bad)") : undefined }}>{f.bidPrice > 0 ? `${inr(f.profit)} (${f.margin.toFixed(1)}%)` : "—"}</strong></span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="hidden sm:block">
          <SimpleTable head={["Tender", "Site", "Value", "Total Cost", "Bid Price", "Expected Profit", "Margin %", "Decision"]}>
            {profitRows.map(({ t, f }) => {
              const v = profitVerdict(data, t, f);
              return (
                <tr key={n(t.id)} className="cursor-pointer border-t border-[var(--border)]" onClick={() => openProfit(n(t.id))} title="Profit Dashboard kholo">
                  <td className={`${tdCls} font-bold text-[var(--navy)]`}>{s(t.tenderNo)}<span className="block text-xs font-normal text-[var(--dim)]">{s(t.title)}</span></td>
                  <td className={tdCls}>{nf(f.siteName)}</td>
                  <td className={tdCls}>{moneyNF(t.estValue)}</td>
                  <td className={tdCls}>{f.totalCost > 0 ? inr(f.totalCost) : "Costing baki"}</td>
                  <td className={tdCls}>{f.bidPrice > 0 ? inr(f.bidPrice) : "—"}</td>
                  <td className={`${tdCls} font-bold`} style={{ color: f.bidPrice > 0 ? (f.profit >= 0 ? "var(--good)" : "var(--bad)") : undefined }}>{f.bidPrice > 0 ? inr(f.profit) : "—"}</td>
                  <td className={tdCls}>{f.bidPrice > 0 ? `${f.margin.toFixed(1)}%` : "—"}</td>
                  <td className={tdCls}><Badge text={v.label} color={v.color} /></td>
                </tr>
              );
            })}
          </SimpleTable>
          </div>
          </>
        )}
        <p className="mt-3 text-xs font-medium text-[var(--dim)]">Kisi bhi row par tap karein — us tender ka pura Profit Dashboard khulega: product-wise + site-wise costing, bid price scenarios aur rules check. Profit bhare hue rates/costs par based estimate hai.</p>
      </Card>
      <UploadView data={data} canEdit={canEdit} go={go} openTender={openTender} embedded />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle right={<button type="button" className={btnGhost} onClick={() => go("tenders")}>All Tenders</button>}>Upcoming Deadlines</SectionTitle>
          {upcoming.length === 0 ? <Empty text="Koi upcoming bid deadline nahi hai. Tender upload karein — deadline automatic yahan dikhegi." /> : (
            <ul className="divide-y divide-[var(--border)]">
              {upcoming.map((t) => {
                const d = daysUntil(s(t.deadline));
                return (
                  <li key={n(t.id)}>
                    <button type="button" className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => openTender(n(t.id))}>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-[var(--navy)]">{s(t.tenderNo)}</span>
                        <span className="block truncate text-sm text-[var(--dim)]">{s(t.title)}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-bold">{fmtDate(s(t.deadline))}</span>
                        <Badge text={d === 0 ? "Aaj last date" : `${d} din bache`} color={d !== null && d <= 3 ? "var(--bad)" : "var(--warn)"} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <SectionTitle right={canEdit ? <AddButton label="Add Tender" onClick={() => { requestAddTender(); go("tenders"); }} /> : undefined}>Recent Tenders</SectionTitle>
          {recent.length === 0 ? <Empty text="Abhi koi tender nahi hai. Upar PDF upload karein, AI details automatic bhar dega." /> : (
            <ul className="divide-y divide-[var(--border)]">
              {recent.map((t) => (
                <li key={n(t.id)}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => openTender(n(t.id))}>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-[var(--navy)]">{s(t.tenderNo)}</span>
                      <span className="block truncate text-sm text-[var(--dim)]">{s(t.title)}</span>
                    </span>
                    <Badge text={s(t.status) || "New"} color={statusColor(s(t.status))} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export interface FileTextResult { text: string; pages: number; error: string; ocrNote?: string }

async function extractFileText(file: File): Promise<FileTextResult> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".txt") || name.endsWith(".csv") || name.endsWith(".md")) {
    try {
      return { text: await file.text(), pages: 0, error: "" };
    } catch (e) {
      return { text: "", pages: 0, error: e instanceof Error ? e.message : "The file could not be read." };
    }
  }
  if (name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    // Image uploads (scan / photo of a tender page) are transcribed with
    // the vision model and feed the same extraction pipeline.
    try {
      const conv = await fileToBase64(file);
      const res = await api.ocrImageText({ fileName: file.name, dataBase64: conv.dataBase64, mimeType: conv.mimeType || file.type || "image/png" });
      if (res.text.trim().length >= 40) return { text: res.text, pages: 1, error: "", ocrNote: `Image upload — OCR se text padha gaya.` };
      return { text: "", pages: 1, error: "", ocrNote: res.note };
    } catch (e) {
      return { text: "", pages: 0, error: errText(e, "The image could not be sent to the server for OCR reading.") };
    }
  }
  if (name.endsWith(".pdf")) {
    // The PDF is parsed on the server with PDF.js (extractPdfText action),
    // which returns its text layer page by page under "[Page N]" markers.
    // GeM PDFs compress their content streams (FlateDecode), so the text
    // only exists after real decoding — scanning the raw bytes in the
    // browser finds nothing. A scanned-image PDF has no text layer: the
    // server then OCRs its page scans (ocrPdfText action — PDF.js pulls
    // the embedded page images out, the vision model transcribes them)
    // and that text feeds the same extraction. Only when OCR also cannot
    // read the file does the caller fall back to paste-text / manual
    // entry, with the exact reason — never invented data.
    // Failures are RETURNED, never swallowed: the caller shows the exact
    // reason (a network failure or a server rejection must not look like
    // "this PDF has no text").
    try {
      const conv = await fileToBase64(file);
      const res = await api.extractPdfText({ fileName: file.name, fileBase64: conv.dataBase64 });
      if (res.text.trim().length >= 40) return { text: res.text, pages: res.pages, error: "" };
      // No usable text layer — this is a scanned / image-only PDF. Run OCR
      // on the page scans instead of giving up: OCR text feeds the same
      // extraction pipeline, so upload → autofill stays one automatic flow.
      try {
        const ocr = await api.ocrPdfText({ fileName: file.name, fileBase64: conv.dataBase64 });
        if (ocr.text.trim().length >= 40) return { text: ocr.text, pages: ocr.pages, error: "", ocrNote: `Scanned PDF — no text layer mila, isliye OCR se ${ocr.pages} page(s) padhe gaye aur details nikali gayi.` };
        return { text: "", pages: ocr.pages, error: "", ocrNote: ocr.note };
      } catch (e) {
        return { text: "", pages: res.pages, error: "", ocrNote: `Scanned PDF detected, lekin OCR nahi chal paya. Reason: ${errText(e, "the OCR reader did not respond")}. Paste the document text below instead, or fill the form manually.` };
      }
    } catch (e) {
      return { text: "", pages: 0, error: errText(e, "The PDF could not be sent to the server for reading. Check your connection and try again.") };
    }
  }
  return { text: "", pages: 0, error: "" };
}

/* One-shot note shown at the top of a tender page after navigation (e.g.
   "this tender was already saved — the existing record was opened"). */
export function setOpenNote(msg: string) { try { sessionStorage.setItem("sac-tender-note", msg); } catch { /* storage unavailable */ } }
export function takeOpenNote(): string {
  try { const v = sessionStorage.getItem("sac-tender-note") ?? ""; sessionStorage.removeItem("sac-tender-note"); return v; } catch { return ""; }
}
export interface ExtractedBoq { description: string; qty: number; unit: string; specs: string }

export function UploadView({ data, canEdit, openTender, embedded }: { data: State; canEdit: boolean; go: (v: string) => void; openTender: (id: number) => void; embedded?: boolean }) {
  const invalidate = useInvalidate();
  const [fileName, setFileName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [note, setNote] = useState("");
  const [confidence, setConfidence] = useState(0);
  const [pages, setPages] = useState<Record<string, string>>({});
  const [docType, setDocType] = useState("");
  const [docLabel, setDocLabel] = useState("");
  const [docSaved, setDocSaved] = useState(false);
  const [form, setForm] = useState<TenderFormState | null>(null);
  const [boq, setBoq] = useState<ExtractedBoq[]>([]);
  const [err, setErr] = useState("");
  const [stage, setStage] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const sourceFileRef = useRef<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  // Multi-file batch state: an uploaded Excel workbook waits here until a
  // tender is saved in the same session, then its BOQ rows import into that
  // tender automatically. Cross-file field conflicts are collected and
  // shown as a red alert — values are never overwritten silently.
  const excelRef = useRef<{ fileName: string; sheets: WorkbookSheet[] } | null>(null);
  const [excelInfo, setExcelInfo] = useState("");
  const [conflicts, setConflicts] = useState<{ field: string; a: string; b: string }[]>([]);
  const [batchSaved, setBatchSaved] = useState<number[]>([]);
  const batchRef = useRef<{ active: boolean; savedIds: number[] }>({ active: false, savedIds: [] });
  const batchFieldsRef = useRef<Map<string, { value: string; file: string }>>(new Map());

  async function importPendingExcel(tenderId: number) {
    const pending = excelRef.current;
    if (!pending || !tenderId) return;
    excelRef.current = null;
    try {
      const res = await api.importWorkbook({ tenderId, fileName: pending.fileName, sheets: pending.sheets });
      invalidate();
      setExcelInfo(`Excel workbook "${pending.fileName}" imported: ${res.count} BOQ rows (${res.sheets.map((x) => `${x.name}: ${x.count}`).join(" · ")}) — spares and optionals kept in their own categories, amounts recomputed as Quantity × Rate.`);
    } catch (e) {
      setExcelInfo(`Excel workbook "${pending.fileName}" could not be imported automatically: ${errText(e, "the server returned no specific reason")}. You can import it any time from the BOQ tab.`);
    }
  }

  // If the extracted Bid Number is already in the database, this upload is a
  // re-upload — never an error and never a duplicate. The user can open the
  // saved tender or update it with the freshly extracted details.
  const existingTender = form ? asRows(data.tenders).find((t) => s(t.tenderNo).trim().toLowerCase() === s(form.tenderNo).trim().toLowerCase() && s(form.tenderNo).trim() !== "") : undefined;
  const isNonTenderDoc = docType === "Bank Guarantee Format" || docType === "EMD / PBG Document" || docType === "Other Document";
  const boqPayload = () => boq.map((x) => ({ description: x.description, productName: x.description, specs: x.specs, unit: x.unit || "Nos", qty: x.qty }));

  // Preserve the original uploaded document with the saved tender, so the
  // PDF can be opened / downloaded later from the tender page and the
  // Document Repository. Best-effort only: a storage hiccup must never fail
  // the tender save itself, and re-uploads never store a second copy.
  async function storeOriginal(tenderId: number) {
    const file = sourceFileRef.current;
    if (!file || !tenderId) return;
    const already = asRows(data.documents).some((d) => n(d.tenderId) === tenderId && s(d.fileName) === file.name && s(d.blobKey) !== "");
    if (already) return;
    try {
      const conv = await fileToBase64(file);
      if (conv.dataBase64.length > 13000000) return;
      await api.saveDocument({
        tenderId, docType: "Tender Document",
        name: `Original tender document — ${file.name}`,
        fileBase64: conv.dataBase64, fileName: file.name, mimeType: conv.mimeType || file.type || "application/pdf",
      });
    } catch { /* best-effort preservation only */ }
  }

  const createMut = useMutation({
    mutationFn: async (f: TenderFormState) => {
      const res = await api.createTender({ ...(formToPayload(f) as object), boqItems: boqPayload() } as never);
      await storeOriginal(res.id);
      return res;
    },
    onSuccess: (res) => {
      invalidate();
      void importPendingExcel(res.id);
      if (res.alreadyExists) setOpenNote(`Bid Number ${s(form?.tenderNo)} is already saved — the existing tender was opened instead of creating a duplicate. To refresh it with newly extracted details, upload the document again and choose "Update saved tender".`);
      openTender(res.id);
    },
    onError: (e) => setErr(errText(e, "The tender could not be saved and the server returned no specific reason. Please try again.")),
  });
  const updateMut = useMutation({
    mutationFn: async (f: TenderFormState) => {
      const res = await api.updateTender({ id: n(existingTender?.id), ...(formToPayload(f) as object), boqItems: boqPayload() } as never);
      await storeOriginal(n(existingTender?.id));
      return res;
    },
    onSuccess: () => {
      const id = n(existingTender?.id);
      invalidate();
      void importPendingExcel(id);
      setOpenNote(`The saved tender ${s(form?.tenderNo)} was updated with the details extracted from this upload${boq.length > 0 ? ", including its BOQ lines" : ""}.`);
      openTender(id);
    },
    onError: (e) => setErr(errText(e, "The saved tender could not be updated and the server returned no specific reason. Please try again.")),
  });

  async function runExtraction(text: string, name: string) {
    setExtracting(true); setErr(""); setNote("");
    setStage("AI is reading the document and filling the tender details — this usually takes under a minute. Please keep this page open.");
    try {
      const res = await api.extractTender({ fileName: name, text });
      const f = emptyTenderForm();
      const numFields = new Set(["estValue", "docFee", "emdAmount", "minTurnover", "reqExperienceYears", "pbgAmount"]);
      const boolFields = new Set(["oemRequired", "gstRequired", "panRequired"]);
      for (const [k, v] of Object.entries(res.fields)) {
        if (!(k in f)) continue;
        // Numeric and Yes/No fields keep a numeric form value even when the
        // document did not state them (0 = not stated) — putting the text
        // "Not Found" into them made REVIEW & SAVE fail validation.
        if (numFields.has(k)) { const num = Number(String(v).replace(/[^0-9.]/g, "")); f[k] = v !== "Not Found" && Number.isFinite(num) ? num : 0; continue; }
        if (boolFields.has(k)) { f[k] = v.toLowerCase().startsWith("y") ? 1 : 0; continue; }
        if (v === "Not Found") { f[k] = "Not Found"; continue; }
        f[k] = v;
      }
      f.status = "Under Review";
      f.extractionConfidence = res.confidence;
      if (res.summary && res.summary !== "Not Found") f.summary = res.summary;
      f.sourceFileName = name;
      f.fieldSources = JSON.stringify(res.fieldPages);
      if (res.boqSummary && res.boqSummary !== "Not Found") f.notes = `BOQ summary from document: ${res.boqSummary}`;
      const extractedBoq = (res.boqItems ?? []).filter((x) => x.description.trim() !== "").map((x) => ({ description: x.description, qty: Number(x.qty) || 0, unit: x.unit || "Nos", specs: x.specs || "" }));
      setPages(res.fieldPages);
      setConfidence(res.confidence);
      setDocType(res.docType ?? "");
      setDocLabel(res.docLabel ?? "");
      setDocSaved(false);
      setNote(res.note);
      setBoq(extractedBoq);
      setForm(f);

      // Cross-document conflict check (multi-file uploads): if another
      // document in this batch states a DIFFERENT deadline, EMD or value
      // for the same tender, record a red conflict for administrator
      // verification. Neither value is ever overwritten automatically.
      if (batchRef.current.active) {
        const watch: [string, string][] = [["deadline", "Bid Submission Deadline"], ["emdAmount", "EMD Amount"], ["estValue", "Estimated Tender Value"], ["techOpening", "Bid Opening Date"]];
        const found: { field: string; a: string; b: string }[] = [];
        for (const [key, label] of watch) {
          const raw = res.fields[key];
          if (!raw || raw === "Not Found") continue;
          const prev = batchFieldsRef.current.get(key);
          if (prev && prev.value !== raw) found.push({ field: label, a: `${prev.file}: ${prev.value}`, b: `${name}: ${raw}` });
          else if (!prev) batchFieldsRef.current.set(key, { value: raw, file: name });
        }
        if (found.length > 0) setConflicts((prev) => [...prev, ...found]);
      }

      // UPLOAD HOTE HI SAB AUTOMATIC: extraction ke baad koi REVIEW & SAVE
      // click nahi. Ek valid tender document seedha save hokar khul jata
      // hai (verdict, eligibility, BOQ — sab tender page par automatic);
      // ek non-tender document (BG format, EMD/PBG paper) seedha Document
      // Repository me save ho jata hai. Review form sirf tab bachti hai jab
      // automatic save sach me na ho sake — Bid Number / Title document me
      // hi na mile, save fail ho jaye, ya role read-only ho — aur wajah
      // hamesha screen par saaf likhi aati hai.
      if (canEdit) {
        const dt = res.docType ?? "";
        const nonTender = dt === "Bank Guarantee Format" || dt === "EMD / PBG Document" || dt === "Other Document";
        if (nonTender) {
          const file = sourceFileRef.current;
          if (file) {
            setStage("Document pehchana gaya — Document Repository me automatic save ho raha hai…");
            try {
              const conv = await fileToBase64(file);
              if (conv.dataBase64.length <= 14000000) {
                const linked = asRows(data.tenders).find((t) => s(t.tenderNo).trim() !== "" && s(t.tenderNo).trim().toLowerCase() === s(f.tenderNo).trim().toLowerCase());
                await api.saveDocument({
                  tenderId: linked ? n(linked.id) : null,
                  docType: dt.includes("Guarantee") ? "Bank Guarantee" : dt.includes("EMD") || dt.includes("PBG") ? "EMD Document" : "Other",
                  name: res.docLabel || file.name,
                  fileBase64: conv.dataBase64, fileName: file.name, mimeType: conv.mimeType || file.type || "application/pdf",
                });
                invalidate();
                setDocSaved(true);
                setNote(`Sab automatic ho gaya: ye ${dt} pehchana gaya aur Document Repository me save kar diya gaya hai — koi extra click nahi karna pada. Neeche jo document me tha wahi dikh raha hai; blank fields Not Found hain.`);
              }
            } catch (e) {
              setErr(`Document Repository me automatic save nahi ho paya: ${errText(e, "the server returned no specific reason")}. Neeche "Save to Document Repository" button se save kar sakte hain.`);
            }
          }
        } else {
          const missingField = !s(f.tenderNo).trim() || s(f.tenderNo) === "Not Found" ? "Bid Number" : !s(f.title).trim() || s(f.title) === "Not Found" ? "Title" : "";
          if (missingField) {
            // Automatic save needs a real Bid Number and Title from the
            // document itself — inventing either would create a wrong
            // record, so the reason is shown and the filled form stays as
            // the one-step fallback.
            setNote(`Extraction pura ho gaya aur saari details neeche autofill hain, lekin document me ${missingField} nahi mila — isliye automatic save nahi ho saka (galat record save karna sahi nahi hota). Bas ${missingField} bhar dein aur REVIEW & SAVE dabayein; baaki sab pehle se bhara hai.`);
          } else {
            setStage("Extraction complete — tender automatic save ho raha hai, phir seedha tender page khulega…");
            try {
              const saved = await api.createTender({
                ...(formToPayload(f) as object),
                boqItems: extractedBoq.map((x) => ({ description: x.description, productName: x.description, specs: x.specs, unit: x.unit || "Nos", qty: x.qty })),
              } as never);
              await storeOriginal(saved.id);
              await importPendingExcel(saved.id);
              invalidate();
              if (batchRef.current.active) {
                // Batch upload: keep processing the remaining files; the
                // batch summary (and any conflict alert) is shown at the
                // end instead of navigating away mid-batch.
                batchRef.current.savedIds.push(saved.id);
                setBatchSaved([...batchRef.current.savedIds]);
                setNote(`Batch: "${name}" processed — tender ${s(f.tenderNo)} ${saved.alreadyExists ? "was already saved (opened, not duplicated)" : "saved automatically"}. Baaki files process ho rahi hain…`);
                return;
              }
              setOpenNote(saved.alreadyExists
                ? `Bid Number ${s(f.tenderNo)} pehle se saved hai — wahi tender khol diya gaya hai, duplicate nahi bana. Agar is upload ke naye details se update karna hai to neeche is page ke Full Tender Record form me Edit karke save kar dein.`
                : `Upload hote hi sab automatic ho gaya: "${name}" se saari details extract karke tender save kar diya gaya hai${extractedBoq.length > 0 ? ` (${extractedBoq.length} BOQ lines ke saath)` : ""} — koi REVIEW & SAVE click nahi karna pada. Is page par iska automatic rules verdict, eligibility, summary aur BOQ sab ek sath dikh raha hai. Koi field galat lage to neeche Full Tender Record me Edit kar sakte hain.`);
              openTender(saved.id);
              return;
            } catch (e) {
              setErr(`Tender ka automatic save nahi ho paya: ${errText(e, "the server returned no specific reason")}. Ghabraiye nahi — extract ki hui details neeche form me bhari hui hain, check karke REVIEW & SAVE dabayein.`);
            }
          }
        }
      }
    } catch (e) {
      setErr(errText(e, "AI extraction failed on the server and returned no specific reason. Your document text is still in the paste box above — press Extract & Save Automatically to try again, or fill the form manually below."));
      const f = emptyTenderForm(); f.status = "Under Review"; f.sourceFileName = name; setForm(f); setBoq([]); setDocType(""); setDocLabel("");
    } finally {
      setExtracting(false);
      setStage("");
    }
  }

  const saveDocMut = useMutation({
    mutationFn: async () => {
      const file = sourceFileRef.current;
      if (!file) throw new Error("The original file is no longer attached to this review. Choose the file again, then save it to the Document Repository.");
      const { dataBase64, mimeType } = await fileToBase64(file);
      if (dataBase64.length > 14000000) throw new Error("This file is larger than about 10 MB, so it cannot be stored in the repository. The extraction above still stands — save the tender normally, or add the file from the Documents tab.");
      return api.saveDocument({
        tenderId: existingTender ? n(existingTender.id) : null,
        docType: docType.includes("Guarantee") ? "Bank Guarantee" : docType.includes("EMD") || docType.includes("PBG") ? "EMD Document" : "Other",
        name: docLabel || file.name,
        fileBase64: dataBase64, fileName: file.name, mimeType: mimeType || file.type || "application/pdf",
      });
    },
    onSuccess: () => { invalidate(); setDocSaved(true); },
    onError: (e) => setErr(errText(e, "The document could not be saved to the repository and the server returned no specific reason. Please try again.")),
  });

  async function onFile(file: File) {
    setFileName(file.name);
    sourceFileRef.current = file;
    setExtracting(true); setErr(""); setNote("");
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".xlsx")) {
      // Excel working sheet: parse EVERY worksheet now (sheet names and
      // row structure preserved). The BOQ rows import automatically into
      // the tender saved in this same session — or later from the BOQ tab.
      setStage(`Reading Excel workbook "${file.name}" — saari worksheets parse ho rahi hain…`);
      try {
        const parsed = await parseWorkbookFile(file);
        if (parsed.totalRows === 0) {
          setNote(`"${file.name}": kisi bhi worksheet me BOQ header row (Description + Quantity/Rate) nahi mila, isliye koi row import nahi hui. File tender ke saath store karne ke liye Documents tab ka use karein. Kuch invent nahi kiya gaya.`);
        } else {
          excelRef.current = { fileName: file.name, sheets: parsed.sheets };
          setExcelInfo(`Excel workbook "${file.name}" ready: ${parsed.totalRows} BOQ rows across ${parsed.sheets.length} sheet(s) (${parsed.sheets.map((x) => `${x.name}: ${x.rows.length}`).join(" · ")}). Jaise hi is session me tender save hoga, ye rows usi tender ke BOQ me automatic import ho jayengi — spares/optionals alag categories me rahenge.`);
          setNote(`Excel workbook parse ho gaya. Ab tender PDF bhi upload kar dein (ya agar tender pehle se saved hai to BOQ tab se bhi import ho sakta hai).`);
        }
      } catch (e) {
        setErr(`"${file.name}" could not be parsed as an Excel workbook. Reason: ${errText(e, "the workbook reader failed")}. Nothing was imported.`);
      }
      setExtracting(false);
      setStage("");
      return;
    }
    const isPdf = lower.endsWith(".pdf");
    if (isPdf) setStage(`Reading "${file.name}" — pehle PDF ka text padha ja raha hai. Agar ye scanned PDF hua to OCR apne aap chalega — "Scanned PDF detected — OCR chal raha hai…" dikhega. Please keep this page open.`);
    const res = await extractFileText(file);
    if (res.text) {
      setNote(`${res.ocrNote ? `${res.ocrNote} ` : ""}Read ${res.pages > 0 ? `${res.pages} page(s), ` : ""}${res.text.length.toLocaleString("en-IN")} characters of text from "${file.name}". AI extraction is running on it now.`);
      await runExtraction(res.text, file.name);
      return;
    }
    setExtracting(false);
    setStage("");
    if (res.error) {
      // A real failure (network / server) — say exactly what happened. This
      // must never be confused with "the PDF has no text".
      setErr(`"${file.name}" could not be read. Reason: ${res.error} Nothing was extracted and nothing was invented. Check your connection, then choose the file again — or paste the document text below and press Extract & Save Automatically.`);
    } else if (isPdf) {
      // The server opened the PDF, found no text layer, AND OCR could not
      // read it either — say exactly why (res.ocrNote carries the reason);
      // the paste / manual paths still work.
      setNote(`"${file.name}" (${res.pages} page${res.pages === 1 ? "" : "s"}): ${res.ocrNote ?? "Is PDF me koi readable text nahi mila aur OCR se bhi kuch nahi padha ja saka. No data was invented. Do working options: (1) paste the document text in the box below and press Extract & Save Automatically, or (2) fill the review form manually — it is open below. The original file is still saved with the tender when you save, so it stays downloadable later."}`);
    } else {
      setNote(`"${file.name}" is not a file whose text can be read here (Word and ZIP packages are stored with the tender but their text is not extracted; Excel workbooks and images are read automatically). No data was invented. Paste the document text below and run AI extraction, or fill the review form manually. The original file is saved with the tender when you save, so it stays downloadable later.`);
    }
    const f = emptyTenderForm(); f.status = "Under Review"; f.sourceFileName = file.name; setForm(f); setBoq([]);
  }

  /* Multiple documents at once: files are processed one by one in order.
     Tender PDFs auto-save as before; Excel workbooks queue their BOQ rows
     into the tender saved in the same batch; differing key values across
     files raise the red conflict alert instead of overwriting anything. */
  async function onFiles(files: File[]) {
    if (files.length === 0) return;
    if (files.length === 1) { await onFile(files[0] as File); return; }
    batchRef.current = { active: true, savedIds: [] };
    batchFieldsRef.current = new Map();
    setConflicts([]);
    setBatchSaved([]);
    setNote(`Batch upload: ${files.length} files mili hain — ek-ek karke sab process hongi. Tender documents automatic save honge, Excel ki BOQ rows usi tender me import hongi, aur agar do documents me dates/amounts alag mile to RED conflict alert aayega.`);
    for (const f of files) {
      await onFile(f);
    }
    batchRef.current.active = false;
    const ids = batchRef.current.savedIds;
    if (ids.length > 0) {
      setNote(`Batch complete: ${ids.length} tender document(s) process hue aur tender automatic save/open hue. ${excelRef.current ? "Excel workbook abhi bhi pending hai — koi tender is batch me save nahi hua jisme import ho sake; BOQ tab se import karein." : ""}`);
    }
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-pop)]">
        <div className="sac-hero relative overflow-hidden px-5 py-5 text-[var(--navy)] sm:px-7 sm:py-6">
          <div aria-hidden="true" className="pointer-events-none absolute -top-14 right-10 h-36 w-36 rounded-full border-[18px] border-[var(--accent)]/10" />
          <div className="relative">
            <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-white/70 px-3 py-1 text-[11px] font-extrabold tracking-[0.12em] text-[var(--accent-strong)] uppercase backdrop-blur"><UploadCloud size={13} /> Smart Upload · AI Extraction</p>
            <h2 className="font-display mt-2.5 text-[22px] leading-7 font-bold sm:text-2xl">Upload Tender PDF + Excel — Upload Hote Hi Sab Automatic</h2>
            <p className="mt-1.5 max-w-3xl text-sm leading-6 font-medium text-[var(--dim)]">Bas file choose kijiye — baaki sab khud hoga: document padhna (scanned PDF par OCR bhi), saari details extract karna, BOQ lines, summary, <strong className="text-[var(--navy)]">tender automatic save</strong> aur phir seedha tender page par aapke business-rules ka decision aur eligibility. <strong className="text-[var(--navy)]">Koi REVIEW & SAVE click nahi hai.</strong> Jo document me nahi hai woh <strong className="text-[var(--navy)]">Not Found</strong> rahega, kabhi invent nahi hoga.</p>
            <div className="mt-4 flex flex-wrap gap-2 text-[12px] font-bold">
              {["1 · File upload", "2 · AI extraction + OCR", "3 · BOQ + Summary", "4 · Decision + Summary"].map((step) => (
                <span key={step} className="rounded-full border border-[var(--border)] bg-white/80 px-3 py-1.5 text-[var(--accent-strong)] shadow-[0_1px_2px_rgb(15_61_34/0.06)] backdrop-blur">{step}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="p-5 sm:p-6">
        <div
          className={`rounded-[20px] border-2 border-dashed px-6 py-9 text-center transition duration-200 ${dragOver ? "scale-[1.01] border-[var(--accent)] bg-[var(--accent-soft)] shadow-[var(--shadow-pop)]" : "border-[var(--border-strong)] bg-[linear-gradient(180deg,var(--surface2),var(--surface))] hover:border-[var(--accent)] hover:shadow-[var(--shadow-card)]"}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); void onFiles(Array.from(e.dataTransfer.files)); }}
        >
          <span className={`mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-[20px] shadow-[var(--shadow-pop)] transition duration-200 ${dragOver ? "scale-110 text-[var(--on-accent)] bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))]" : "bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))] text-white"}`}>
            <UploadCloud size={28} strokeWidth={1.9} />
          </span>
          <p className="font-display text-xl font-bold text-[var(--navy)]">{extracting ? "AI is reading the document…" : "Drop the tender document here"}</p>
          {extracting && stage && <p className="mx-auto mt-1 max-w-md text-sm font-medium text-[var(--accent-strong)]" role="status">{stage}</p>}
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">PDF, Excel (.xlsx — saari worksheets), images (OCR), Word or ZIP downloaded from GeM — ek sath kai files bhi de sakte hain. File milte hi details, dates, EMD, eligibility aur BOQ extract hokar tender automatic save ho jayega; Excel ki BOQ rows usi tender me import ho jayengi.</p>
          <input ref={fileRef} type="file" multiple aria-label="Upload tender documents" className="hidden" accept=".pdf,.xlsx,.doc,.docx,.zip,.txt,.csv,.png,.jpg,.jpeg"
            onChange={(e) => { void onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          <button type="button" className={`${btnPrimary} mt-4 px-5 py-2.5`} disabled={!canEdit || extracting} onClick={() => fileRef.current?.click()}>
            <UploadCloud size={17} />
            {extracting ? "AI is reading the document…" : "Choose Tender Documents"}
          </button>
          {fileName && <p className="mt-3 text-xs font-medium text-[var(--dim)]">Selected: <span className="text-[var(--text)]">{fileName}</span></p>}
          {!canEdit && <p className="mt-2 text-xs font-medium text-[var(--warn)]">Your access is view-only. Ask the workspace owner for edit access to upload.</p>}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto]">
          <Field label="…or paste tender document text">
            <textarea aria-label="Paste tender document text" {...FIELDS.extractTender.text} className={inputCls} rows={4} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste the full text of the GeM bid document here, then run AI extraction." />
          </Field>
          <div className="flex items-end gap-2">
            <button type="button" className={btnPrimary} disabled={!canEdit || extracting || pasteText.trim().length < 40} onClick={() => void runExtraction(pasteText, fileName || "Pasted text")}>
              {extracting ? "Extracting…" : "Extract & Save Automatically"}
            </button>
            <button type="button" className={btnGhost} disabled={!canEdit} onClick={() => { setForm(emptyTenderForm()); setBoq([]); setNote("Manual entry: fill the tender details below. Fields you leave blank stay empty — nothing is auto-filled."); setConfidence(0); setPages({}); }}>
              + Add Tender Manually
            </button>
          </div>
        </div>
        {note && <p className="mt-3 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--navy)]" role="status">{note}</p>}
        {err && <p className="mt-3 rounded-xl border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-4 py-3 text-sm font-medium text-[var(--bad)]" role="alert">{err}</p>}
        {excelInfo && <p className="mt-3 rounded-lg border border-[var(--accent)]/30 bg-[var(--surface2)] px-3 py-2 text-sm text-[var(--navy)]" role="status"><FileSpreadsheet size={15} className="mr-1 inline" />{excelInfo}</p>}
        {conflicts.length > 0 && (
          <div className="mt-3 rounded-lg border-2 border-[var(--bad)] bg-[var(--bad-soft)] px-4 py-3" role="alert">
            <p className="flex items-center gap-2 text-sm font-bold text-[var(--bad)]"><AlertTriangle size={17} /> CONFLICT ALERT — uploaded documents disagree</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text)]">
              {conflicts.map((c, i) => <li key={i}><strong>{c.field}:</strong> {c.a} <span className="font-bold text-[var(--bad)]">vs</span> {c.b}</li>)}
            </ul>
            <p className="mt-2 text-sm text-[var(--text)]">Administrator must verify the correct value against the original documents. <strong>Neither value was overwritten automatically</strong> — the first document's value stands in the saved record until you correct it in the tender's Full Tender Record.</p>
          </div>
        )}
        {batchSaved.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-[var(--navy)]">Batch me save hue tender:</span>
            {batchSaved.map((id) => { const t = asRows(data.tenders).find((x) => n(x.id) === id); return <button key={id} type="button" className={btnGhost} onClick={() => openTender(id)}>{t ? s(t.tenderNo) : `Tender ${id}`} kholo</button>; })}
          </div>
        )}
        <p className="mt-3 text-xs font-medium text-[var(--dim)]">{asRows(data.tenders).length} tender(s) already in the database. Re-uploading an already-saved Bid Number opens the existing tender — it never creates a duplicate and never errors.</p>
        </div>
      </div>

      {form && (
        <Card>
          <SectionTitle right={confidence > 0 ? <Badge text={`AI confidence: ${Math.round(confidence)}%`} color={confidence >= 70 ? "var(--good)" : "var(--warn)"} /> : undefined}>
            Review Extracted Tender — Sirf Jab Automatic Save Na Ho Sake
          </SectionTitle>
          <p className="mb-4 text-sm text-[var(--dim)]">Normally ye form aati hi nahi — upload hote hi tender automatic save hokar khul jata hai. Ye form sirf tab dikhti hai jab automatic save na ho saka ho (upar wajah likhi hai) ya document tender na ho. Fields highlighted amber show <strong>Not Found</strong> — the document did not contain them. Correct or complete the fields, then save. Saving keeps the source file name and per-field page references with the record.</p>
          {docType && (
            <div className={`mb-4 rounded-lg border px-4 py-3 ${isNonTenderDoc ? "border-[var(--warn)]/40 bg-[var(--warn-soft)]" : "border-[var(--accent)]/30 bg-[var(--accent-soft)]"}`}>
              <p className="text-sm font-semibold text-[var(--navy)]">Document type detected: {docLabel || docType}</p>
              {isNonTenderDoc ? (
                <p className="mt-1 text-sm text-[var(--text)]">This is <strong>not a tender notice</strong> — it is a {docType === "Bank Guarantee Format" ? "blank bank-guarantee format / annexure" : "supporting document"}. Jo fields document me blank (dotted) hain, woh <strong>Not Found</strong> dikh rahe hain — koi tender value, date ya ID invent nahi kiya gaya hai. Ise tender ki tarah save karne ke bajaye <strong>Document Repository</strong> me save karna sahi rahega — neeche wala button wahi karta hai{existingTender ? ", aur ye document saved tender ke saath link ho jayega" : ""}.</p>
              ) : (
                <p className="mt-1 text-sm text-[var(--text)]">Neeche ki details isi document se autofill hui hain. Jo information document me nahi hai, woh <strong>Not Found</strong> hai — kuch bhi invent nahi kiya gaya.</p>
              )}
            </div>
          )}
          {existingTender && (
            <div className="mb-4 rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3.5">
              <p className="text-sm font-semibold text-[var(--navy)]">This tender is already saved.</p>
              <p className="mt-1 text-sm text-[var(--text)]">Bid Number <strong>{s(existingTender.tenderNo)}</strong> already exists in the database ({s(existingTender.title)}). No duplicate will be created and this is not an error. Open the saved tender as it is, or update it with the details extracted from this upload.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={btnPrimary} onClick={() => openTender(n(existingTender.id))}>Open Saved Tender</button>
                <button type="button" className={btnGhost} disabled={!canEdit || updateMut.isPending} onClick={() => updateMut.mutate(form)}>
                  {updateMut.isPending ? "Updating…" : "Update Saved Tender With These Details"}
                </button>
              </div>
            </div>
          )}
          {s(form.summary).trim() && (
            <div className="mb-4 rounded-2xl border border-[var(--border)] bg-[linear-gradient(160deg,var(--surface),var(--surface2))] px-4 py-3.5">
              <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-[var(--navy)]"><FileText size={16} /> AI Summary of this PDF</p>
              <p className="mb-2 text-xs text-[var(--dim)]">Generated from the document itself — what is being bought, the money, the key dates and the main conditions, in one minute's reading. Edit it if needed: it saves with the tender, and a PDF of this summary can be downloaded from the tender page at any time.</p>
              <textarea aria-label="AI tender summary" className={inputCls} rows={8} value={s(form.summary)} disabled={!canEdit}
                onChange={(e) => setForm({ ...form, summary: e.target.value })} />
            </div>
          )}
          <TenderForm form={form} setForm={setForm} pages={pages} readOnly={!canEdit} />
          {boq.length > 0 && (
            <div className="mt-4">
              <h3 className="font-display mb-2 text-sm font-bold text-[var(--navy)]">BOQ Lines Found In The Document — saved with the tender</h3>
              <div className="overflow-x-auto rounded-2xl border border-[var(--border)] shadow-[0_1px_2px_rgb(15_61_34/0.04)]">
                <table className="w-full min-w-[480px] text-sm">
                  <thead><tr className="border-b border-[var(--border)] text-left text-xs tracking-wide text-[var(--dim)] uppercase"><th className="py-2 pr-3">Item</th><th className="py-2 pr-3">Specification</th><th className="py-2 pr-3">Qty</th><th className="py-2">Unit</th></tr></thead>
                  <tbody>
                    {boq.map((x, i) => (
                      <tr key={`${x.description}-${i}`} className="border-b border-[var(--border)]">
                        <td className="py-2 pr-3 font-medium">{x.description}</td>
                        <td className="py-2 pr-3 text-[var(--dim)]">{x.specs || "—"}</td>
                        <td className="py-2 pr-3">{x.qty}</td>
                        <td className="py-2">{x.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {err && <p className="mt-3 rounded-xl border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-4 py-3 text-sm text-[var(--bad)]">{err}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            {existingTender ? (
              <>
                <button type="button" className={btnPrimary} disabled={!canEdit || updateMut.isPending} onClick={() => updateMut.mutate(form)}>
                  {updateMut.isPending ? "Updating…" : "Update Saved Tender"}
                </button>
                <button type="button" className={btnGhost} onClick={() => openTender(n(existingTender.id))}>Open Saved Tender</button>
              </>
            ) : (
              <button type="button" className={btnPrimary} disabled={!canEdit || createMut.isPending || !s(form.tenderNo).trim() || !s(form.title).trim()}
                onClick={() => createMut.mutate(form)}>
                {createMut.isPending ? "Saving…" : "REVIEW & SAVE TENDER"}
              </button>
            )}
            <button type="button" className={btnGhost} onClick={() => { setForm(null); setBoq([]); }}>Discard</button>
            {isNonTenderDoc && !docSaved && (
              <button type="button" className={btnPrimary} disabled={!canEdit || saveDocMut.isPending} onClick={() => saveDocMut.mutate()}>
                {saveDocMut.isPending ? "Saving…" : "Save to Document Repository"}
              </button>
            )}
            {isNonTenderDoc && docSaved && <span className="self-center text-sm font-semibold text-[var(--good)]">Saved to the Document Repository — see the Documents tab.</span>}
            {!existingTender && !isNonTenderDoc && (!s(form.tenderNo).trim() || !s(form.title).trim()) && <span className="self-center text-xs text-[var(--warn)]">Tender ID / Bid Number and Title are required.</span>}
          </div>
        </Card>
      )}
      {!embedded && <p className="text-xs text-[var(--dim)]">After saving, the tender opens with everything together: autofilled details, eligibility, your business-rules verdict, priority score, BOQ, costing and bid — one page. There is no direct GeM API integration — documents are downloaded from GeM manually, exactly as described above.</p>}
    </div>
  );
}

export function TendersView({ data, canEdit, openTender, openTenderEdit, openProfit }: { data: State; canEdit: boolean; openTender: (id: number) => void; openTenderEdit?: (id: number) => void; openProfit: (id: number) => void }) {
  const tenders = asRows(data.tenders);
  const invalidate = useInvalidate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [showAdd, setShowAdd] = useState(() => {
    try {
      const v = sessionStorage.getItem("sac-open-add-tender");
      sessionStorage.removeItem("sac-open-add-tender");
      return v === "1";
    } catch { return false; }
  });
  const [addForm, setAddForm] = useState<TenderFormState>(() => emptyTenderForm());
  const delMut = useMutation({ mutationFn: async (id: number) => api.deleteTender({ id }), onSuccess: invalidate });
  const createMut = useMutation({
    mutationFn: async () => api.createTender({ ...(formToPayload(addForm) as object), boqItems: [] } as never),
    onSuccess: (res) => { invalidate(); openTender(res.id); },
    onError: (e) => setErr(errText(e, "Tender save nahi hua. Dobara try karein.")),
  });
  const filtered = tenders.filter((t) => {
    if (q && !`${s(t.tenderNo)} ${s(t.title)} ${s(t.department)} ${s(t.buyer)} ${s(t.location)}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (status && s(t.status) !== status) return false;
    return true;
  });
  const statuses = Array.from(new Set([...STATUSES, ...tenders.map((t) => s(t.status)).filter(Boolean)]));
  return (
    <div className="space-y-5">
      <Card>
        <SectionTitle right={canEdit ? <AddButton label="Add Tender" onClick={() => setShowAdd(!showAdd)} /> : undefined}>Tenders ({filtered.length})</SectionTitle>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Search"><input aria-label="Search tenders" className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tender No. / Work / Department…" /></Field>
          <Field label="Status">
            <select aria-label="Filter by status" className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Sab status</option>
              {statuses.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </Field>
        </div>
        {showAdd && canEdit && (
          <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
            <SectionTitle>Add Tender (manual)</SectionTitle>
            <TenderForm form={addForm} setForm={setAddForm} />
            {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={createMut.isPending} onClick={() => {
                if (!s(addForm.tenderNo).trim()) { setErr("Tender No. zaroori hai."); return; }
                if (!s(addForm.title).trim()) { setErr("Work / Title zaroori hai."); return; }
                setErr(""); createMut.mutate();
              }}>{createMut.isPending ? "Saving…" : "Save Tender"}</button>
              <button type="button" className={btnGhost} onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </div>
        )}
        {filtered.length === 0 ? <Empty text="Koi tender nahi mila. Dashboard se PDF upload karein ya Add Tender se manual entry karein." /> : (
          <SimpleTable head={["Tender No.", "Work / Title", "Department / Buyer", "Location", "Estimated Value", "EMD", "Bid Deadline", "Status", "Decision", "Actions"]}>
            {filtered.map((t) => {
              const dec = decisionShort(data, t);
              return (
                <tr key={n(t.id)} className="border-t border-[var(--border)]">
                  <td className={`${tdCls} font-bold text-[var(--navy)]`}>{s(t.tenderNo)}</td>
                  <td className={tdCls}>{s(t.title)}</td>
                  <td className={tdCls}>{nf(t.department || t.buyer)}</td>
                  <td className={tdCls}>{nf(t.location || t.deliveryLocation)}</td>
                  <td className={tdCls}>{moneyNF(t.estValue)}</td>
                  <td className={tdCls}>{moneyNF(t.emdAmount)}</td>
                  <td className={tdCls}>{dateNF(t.deadline)}</td>
                  <td className={tdCls}><Badge text={s(t.status) || "New"} color={statusColor(s(t.status))} /></td>
                  <td className={tdCls}><Badge text={dec.label} color={dec.color} /></td>
                  <td className={tdCls}>
                    <span className="flex flex-wrap gap-1.5">
                    <button type="button" className={btnPrimary} aria-label={`Profit Dashboard ${s(t.tenderNo)}`} onClick={() => openProfit(n(t.id))}><Calculator size={15} />Profit Dashboard</button>
                    <RowActions name={`tender ${s(t.tenderNo)}`} canEdit={canEdit}
                      onView={() => openTender(n(t.id))}
                      onEdit={() => (openTenderEdit ?? openTender)(n(t.id))}
                      onDelete={async () => { await delMut.mutateAsync(n(t.id)); }}
                      deleteWarning="Is tender ke BOQ, costing, bids, EMD/PBG, documents aur order records bhi delete ho jayenge." />
                    </span>
                  </td>
                </tr>
              );
            })}
          </SimpleTable>
        )}
      </Card>
    </div>
  );
}

/* Documents checklist for one tender, derived only from what the tender
   document itself requires (documents-required list, OEM / certification /
   turnover clauses) and matched against the Document Repository. A required
   document is "In repository" only when a stored document actually matches
   it — otherwise it is honestly shown as Missing. */
export interface DocCheck { label: string; source: string; found: Row | null }
export function docChecklist(tender: Row, documents: Row[]): DocCheck[] {
  const out: DocCheck[] = [];
  const seen = new Set<string>();
  const hay = (d: Row) => `${s(d.name)} ${s(d.docType)}`.toLowerCase();
  const find = (keys: string[]) => documents.find((d) => (!d.tenderId || n(d.tenderId) === n(tender.id)) && keys.some((k) => hay(d).includes(k))) ?? null;
  const add = (label: string, source: string, keys: string[]) => {
    const key = label.toLowerCase();
    if (!label.trim() || seen.has(key)) return;
    seen.add(key);
    out.push({ label, source, found: find(keys) });
  };
  // The verbatim "Documents required from seller" list extracted from the bid
  // document (stored in submissionInstructions by the AI extraction).
  const listText = s(tender.submissionInstructions);
  if (listText.includes(",")) {
    for (const part of listText.split(",").map((x) => x.trim()).filter((x) => x.length > 2 && x.length < 90)) {
      const keys = part.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !["from", "seller", "required", "document", "documents", "requested"].includes(w));
      add(part, "Documents required from seller (bid document)", keys.slice(0, 3));
    }
  }
  if (b(tender.oemRequired) || s(tender.manufacturerAuth)) add("OEM Authorization Certificate", s(tender.manufacturerAuth) || "OEM authorization required by the tender", ["oem", "authorization", "authorisation"]);
  if (s(tender.certificationsRequired)) {
    const certText = s(tender.certificationsRequired);
    if (certText.length <= 160) for (const part of certText.split(/[;,]/).map((x) => x.trim()).filter((x) => x.length > 2)) add(part, "Required certifications (bid document)", [part.toLowerCase().slice(0, 12), "certificate", "iso"]);
    else add("Required certifications — see tender record", certText.slice(0, 120), ["certificate", "iso", "bis"]);
  }
  if (s(tender.similarWork)) add("Experience / Past Performance proof", s(tender.similarWork).slice(0, 140), ["experience", "past performance", "work order", "completion"]);
  if (s(tender.workOrdersReq)) add("Previous Work Orders", s(tender.workOrdersReq).slice(0, 140), ["work order"]);
  if (s(tender.completionCertReq)) add("Completion Certificates", s(tender.completionCertReq).slice(0, 140), ["completion"]);
  if (s(tender.finQualification) || n(tender.minTurnover) > 0) add("Bidder Turnover Certificate (CA)", s(tender.finQualification).slice(0, 140) || `Minimum turnover ${inr(n(tender.minTurnover))}`, ["turnover"]);
  if (b(tender.gstRequired)) add("GST Certificate", "GST registration required by the tender", ["gst"]);
  if (b(tender.panRequired)) add("Company PAN", "PAN required by the tender", ["pan"]);
  return out;
}

export function TenderSummaryCard({ tender, canEdit }: { tender: Row; canEdit: boolean }) {
  const invalidate = useInvalidate();
  const [err, setErr] = useState("");
  const [downloading, setDownloading] = useState(false);
  const genMut = useMutation({
    mutationFn: async () => api.generateTenderSummary({ tenderId: n(tender.id) }),
    onSuccess: () => { invalidate(); setErr(""); },
    onError: (e) => setErr(errText(e, "The summary could not be generated. Please try again.")),
  });
  async function downloadPdf() {
    setErr(""); setDownloading(true);
    try {
      const res = await api.getTenderSummaryPdf({ tenderId: n(tender.id) });
      window.open(res.url, "_blank");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The summary PDF could not be created. Please try again.");
    } finally { setDownloading(false); }
  }
  const summary = s(tender.summary).trim();
  return (
    <Card>
      <SectionTitle right={
        <span className="flex flex-wrap gap-2">
          {canEdit && (
            <button type="button" className={btnGhost} disabled={genMut.isPending} onClick={() => genMut.mutate()}>
              {genMut.isPending ? "Generating…" : summary ? "Regenerate Summary" : "Generate Summary"}
            </button>
          )}
          <button type="button" className={btnPrimary} disabled={downloading} onClick={() => void downloadPdf()}>
            <Download size={16} /> {downloading ? "Preparing PDF…" : "Download Summary PDF"}
          </button>
        </span>
      }>
        <span className="inline-flex items-center gap-2"><FileText size={17} /> Tender Summary — From The PDF</span>
      </SectionTitle>
      {summary ? (
        <div className="space-y-3">
          {summary.split(/\n\s*\n/).filter((p) => p.trim()).map((p, i) => <p key={i} className="text-sm leading-6 text-[var(--text)]">{p.trim()}</p>)}
        </div>
      ) : (
        <p className="text-sm text-[var(--dim)]">No summary saved for this tender yet.{canEdit ? " Use Generate Summary — the AI writes a one-minute summary from this tender's saved record (everything extracted from its PDF)." : ""} The Download Summary PDF button works either way: it builds a PDF of this tender's key facts{summary ? " and summary" : ""} that you can save or share at any time.</p>
      )}
      {err && <p className="mt-3 rounded-xl border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-4 py-3 text-sm text-[var(--bad)]">{err}</p>}
    </Card>
  );
}

export function TenderDetail({ data, id, canEdit, focusEdit = false, back, goModule, openProfit }: { data: State; id: number; canEdit: boolean; focusEdit?: boolean; back: () => void; goModule: (v: string, tenderId: number) => void; openProfit: (id: number) => void }) {
  const invalidate = useInvalidate();
  const tender = asRows(data.tenders).find((t) => n(t.id) === id);
  const [form, setForm] = useState<TenderFormState | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (tender) setForm(tenderToForm(tender)); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focusEdit) { const tm = setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 250); return () => clearTimeout(tm); }
  }, [focusEdit, id]);
  const saveMut = useMutation({
    mutationFn: async () => api.updateTender({ ...(formToPayload(form ?? emptyTenderForm()) as object), id, boqItems: [] } as never),
    onSuccess: () => { invalidate(); setMsg("Tender details save ho gayi."); setErr(""); },
    onError: (e) => setErr(errText(e, "Save nahi hua. Dobara try karein.")),
  });
  const delMut = useMutation({ mutationFn: async () => api.deleteTender({ id }), onSuccess: () => { invalidate(); back(); } });
  if (!tender) return <Card><Empty text="Ye tender nahi mila — shayad delete ho gaya hai." /><div className="mt-3 text-center"><button type="button" className={btnGhost} onClick={back}><ArrowLeft size={15} />Back to Tenders</button></div></Card>;
  const dec = decisionShort(data, tender);
  const elig = eligibilityChecks(tender, (data.profile as unknown as Row | null) ?? null);
  const checklist = docChecklist(tender, asRows(data.documents));
  const boqCount = asRows(data.boqItems).filter((i) => n(i.tenderId) === id).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} onClick={back}><ArrowLeft size={15} />Back</button>
        <Badge text={s(tender.status) || "New"} color={statusColor(s(tender.status))} />
        <Badge text={`Decision: ${dec.label}`} color={dec.color} />
        <Badge text={`Eligibility: ${elig.verdict}`} color={elig.verdict === "Eligible" ? "var(--good)" : elig.verdict === "Not Eligible" ? "var(--bad)" : "var(--warn)"} />
        {canEdit && <span className="ml-auto"><ConfirmDeleteButton recordName={`${s(tender.tenderNo)} — ${s(tender.title)}`} warning="Is tender ke BOQ, costing, bids, EMD/PBG, documents aur order records bhi delete ho jayenge." onConfirm={async () => { await delMut.mutateAsync(); }} /></span>}
      </div>
      <Card>
        <h2 className="font-display text-xl font-bold text-[var(--navy)]">{s(tender.title)}</h2>
        <p className="mt-1 text-sm font-semibold text-[var(--dim)]">{s(tender.tenderNo)}{s(tender.deadline) ? ` · Bid deadline ${fmtDate(s(tender.deadline))}` : ""}</p>
        {dec.reason && <p className="mt-3 rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm">{dec.reason}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => openProfit(id)}><Calculator size={15} />Profit Dashboard — Fayda + Costing</button>
          <button type="button" className={btnGhost} onClick={() => goModule("boq", id)}>BOQ &amp; Costing ({boqCount} items)</button>
          <button type="button" className={btnGhost} onClick={() => goModule("documents", id)}>Documents</button>
          <button type="button" className={btnGhost} onClick={() => goModule("bids", id)}>Bids</button>
          <button type="button" className={btnGhost} onClick={() => goModule("securities", id)}>EMD &amp; PBG</button>
          <button type="button" className={btnGhost} onClick={() => goModule("orders", id)}>Orders</button>
        </div>
      </Card>
      <Card>
        <SectionTitle>Tender Details (AI Extracted)</SectionTitle>
        <DetailGrid entries={[
          ["Tender No.", nf(tender.tenderNo)],
          ["Department", nf(tender.department)],
          ["Buyer", nf(tender.buyer)],
          ["Work Description", nf(tender.title)],
          ["Quantity", nf(tender.quantity)],
          ["Estimated Value", moneyNF(tender.estValue)],
          ["EMD", moneyNF(tender.emdAmount)],
          ["ePBG", s(tender.pbgTerms).trim() ? s(tender.pbgTerms) : moneyNF(tender.pbgAmount)],
          ["Bid Start Date", dateNF(tender.submissionStart)],
          ["Bid End Date", dateNF(tender.deadline)],
          ["Opening Date", dateNF(tender.techOpening)],
          ["Delivery Period & Location", nf(tender.deliveryLocation || tender.location)],
          ["Payment Terms", nf(tender.paymentTerms)],
          ["Warranty", nf(tender.warrantyPeriod)],
          ["Eligibility — Turnover", n(tender.minTurnover) > 0 ? `Min ${inr(n(tender.minTurnover))}` : "Not Found"],
          ["Eligibility — Experience", n(tender.reqExperienceYears) > 0 ? `${n(tender.reqExperienceYears)} years` : nf(tender.similarWork)],
          ["Eligibility — Certificates", nf(tender.certificationsRequired)],
        ]} />
      </Card>
      <TenderSummaryCard tender={tender} canEdit={canEdit} />
      <Card>
        <SectionTitle right={<button type="button" className={btnGhost} onClick={() => goModule("documents", id)}>Documents</button>}>Required Documents</SectionTitle>
        {checklist.length === 0 ? <p className="text-sm text-[var(--dim)]">Is tender ke liye required documents ki list document me nahi mili (Not Found).</p> : (
          <ul className="divide-y divide-[var(--border)]">
            {checklist.map((c) => (
              <li key={c.label} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="min-w-0 text-sm"><strong>{c.label}</strong>{c.source ? <span className="block text-xs text-[var(--dim)]">{c.source}</span> : null}</span>
                <Badge text={c.found ? "Uploaded" : "Pending"} color={c.found ? "var(--good)" : "var(--warn)"} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      {canEdit && form && (
        <div ref={formRef}>
          <Card>
            <SectionTitle>Edit Tender Details</SectionTitle>
            <TenderForm form={form} setForm={setForm} />
            {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
            {msg && <p className="mt-3 text-sm font-medium text-[var(--good)]">{msg}</p>}
            <button type="button" className={`${btnPrimary} mt-4`} disabled={saveMut.isPending} onClick={() => {
              if (!s(form.tenderNo).trim()) { setErr("Tender No. zaroori hai."); return; }
              if (!s(form.title).trim()) { setErr("Work / Title zaroori hai."); return; }
              setErr(""); setMsg(""); saveMut.mutate();
            }}>{saveMut.isPending ? "Saving…" : "Save Changes"}</button>
          </Card>
        </div>
      )}
    </div>
  );
}

export function DocumentsView({ data, canEdit, initialTender }: { data: State; canEdit: boolean; initialTender: number }) {
  const invalidate = useInvalidate();
  const docs = asRows(data.documents);
  const tenders = asRows(data.tenders);
  const [tid, setTid] = useState(initialTender || 0);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(0);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ name: "", docType: "Other", tenderId: initialTender || 0 });
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const saveMut = useMutation({
    mutationFn: async () => {
      const existing = docs.find((d) => n(d.id) === editId);
      let filePart: Record<string, string> = {};
      if (file) {
        const conv = await fileToBase64(file);
        filePart = { fileBase64: conv.dataBase64, fileName: file.name, mimeType: file.type || conv.mimeType };
      }
      return api.saveDocument({
        ...(editId > 0 ? { id: editId } : {}),
        name: form.name.trim(), docType: form.docType,
        tenderId: form.tenderId > 0 ? form.tenderId : null,
        expiryDate: existing ? s(existing.expiryDate) : "", owner: existing ? s(existing.owner) : "",
        verified: existing ? n(existing.verified) : 0, mandatory: existing ? n(existing.mandatory) : 0,
        uploadedBy: existing ? s(existing.uploadedBy) : "", aiStatus: existing ? s(existing.aiStatus) : "",
        ...filePart,
      });
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditId(0); setFile(null); setForm({ name: "", docType: "Other", tenderId: tid }); },
    onError: (e) => setErr(errText(e, "Document save nahi hua.")),
  });
  const delMut = useMutation({ mutationFn: async (id: number) => api.deleteDocument({ id }), onSuccess: invalidate });
  async function openDoc(d: Row) {
    try {
      const res = await api.getDocumentUrl({ id: n(d.id) });
      window.open(res.url, "_blank");
    } catch (e) { setErr(errText(e, "Is document ki file stored nahi hai.")); }
  }
  const shown = tid > 0 ? docs.filter((d) => n(d.tenderId) === tid || !d.tenderId) : docs;
  const checklistTender = tenders.find((t) => n(t.id) === tid);
  const checklist = checklistTender ? docChecklist(checklistTender, docs) : [];
  return (
    <div className="space-y-5">
      <Card>
        <SectionTitle right={canEdit ? <AddButton label="Add Document" onClick={() => { setEditId(0); setForm({ name: "", docType: "Other", tenderId: tid }); setShowForm(!showForm); }} /> : undefined}>Documents ({shown.length})</SectionTitle>
        <div className="mb-4 max-w-xl">
          <Field label="Tender (filter)">
            <select aria-label="Filter documents by tender" className={inputCls} value={tid || ""} onChange={(e) => setTid(Number(e.target.value))}>
              <option value="">Sab documents</option>
              {tenders.map((t) => <option key={n(t.id)} value={n(t.id)}>{s(t.tenderNo)} — {s(t.title)}</option>)}
            </select>
          </Field>
        </div>
        {showForm && canEdit && (
          <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
            <SectionTitle>{editId > 0 ? "Edit Document" : "Add Document"}</SectionTitle>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Document Name *"><input aria-label="Document name" {...FIELDS.saveDocument.name} className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. GST Certificate" /></Field>
              <Field label="Type">
                <select aria-label="Document type" className={inputCls} value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value })}>
                  {Array.from(new Set([...DOC_TYPES, form.docType])).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <TenderPicker tenders={tenders} value={form.tenderId} onChange={(v) => setForm({ ...form, tenderId: v })} label="Tender (company document ho to khaali chhodein)" />
              <Field label="File (PDF / Image)">
                <input ref={fileRef} aria-label="Document file" type="file" className={inputCls} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !form.name.trim()) setForm({ ...form, name: f.name.replace(/\.[^.]+$/, "") }); }} />
              </Field>
            </div>
            {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={() => {
                if (!form.name.trim()) { setErr("Document Name zaroori hai."); return; }
                setErr(""); saveMut.mutate();
              }}>{saveMut.isPending ? "Saving…" : editId > 0 ? "Save Document" : "Add Document"}</button>
              <button type="button" className={btnGhost} onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </div>
        )}
        {err && !showForm && <p role="alert" className="mb-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
        {shown.length === 0 ? <Empty text="Koi document nahi hai. Add Document se PAN, GST, OEM letter aadi upload karein." /> : (
          <SimpleTable head={["Document Name", "Tender", "Type", "Date", "Actions"]}>
            {shown.map((d) => (
              <tr key={n(d.id)} className="border-t border-[var(--border)]">
                <td className={`${tdCls} font-semibold`}>{s(d.name)}{s(d.fileName) ? <span className="block text-xs font-normal text-[var(--dim)]">{s(d.fileName)}</span> : null}</td>
                <td className={tdCls}>{d.tenderId ? tenderLabel(data, d.tenderId) : "Company"}</td>
                <td className={tdCls}>{s(d.docType)}</td>
                <td className={tdCls}>{s(d.createdAt) ? fmtDate(s(d.createdAt)) : "—"}</td>
                <td className={tdCls}>
                  <span className="flex flex-wrap gap-1.5">
                    {s(d.blobKey) ? <button type="button" className={btnGhost} aria-label={`View document ${s(d.name)}`} onClick={() => void openDoc(d)}><Eye size={15} />View / Download</button> : <span className="text-xs text-[var(--dim)]">File nahi hai</span>}
                    {canEdit && <button type="button" className={btnGhost} aria-label={`Edit document ${s(d.name)}`} onClick={() => { setEditId(n(d.id)); setForm({ name: s(d.name), docType: s(d.docType) || "Other", tenderId: n(d.tenderId) }); setShowForm(true); }}><Pencil size={15} />Edit</button>}
                    {canEdit && <ConfirmDeleteButton recordName={`Document — ${s(d.name)}`} warning="Stored file bhi delete ho jayegi." onConfirm={async () => { await delMut.mutateAsync(n(d.id)); }} />}
                  </span>
                </td>
              </tr>
            ))}
          </SimpleTable>
        )}
      </Card>
      {checklistTender && (
        <Card>
          <SectionTitle>Required Documents — {s(checklistTender.tenderNo)}</SectionTitle>
          {checklist.length === 0 ? <p className="text-sm text-[var(--dim)]">Required documents ki list is tender me nahi mili (Not Found).</p> : (
            <ul className="divide-y divide-[var(--border)]">
              {checklist.map((c) => (
                <li key={c.label} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="text-sm font-semibold">{c.label}</span>
                  <Badge text={c.found ? "Uploaded" : "Pending"} color={c.found ? "var(--good)" : "var(--warn)"} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

export function BoqView({ data, canEdit, initialTender }: { data: State; canEdit: boolean; initialTender: number }) {
  const invalidate = useInvalidate();
  const tenders = asRows(data.tenders);
  const [tid, setTid] = useState(initialTender || n(tenders[0]?.id));
  const items = asRows(data.boqItems).filter((i) => n(i.tenderId) === tid);
  const quotes = asRows(data.quotes);
  const bestQuote = (itemId: number) => quotes.filter((q) => n(q.boqItemId) === itemId).sort((a, b2) => n(a.price) - n(b2.price))[0];
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(0);
  const [viewId, setViewId] = useState(0);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const blank = { description: "", specs: "", qty: 0, unit: "Nos", estRate: 0, supplier: "", supplierRate: 0 };
  const [form, setForm] = useState(blank);
  const saveMut = useMutation({
    mutationFn: async () => {
      const existing = items.find((i) => n(i.id) === editId);
      const res = await api.saveBoqItem({
        ...(editId > 0 ? { id: editId } : {}), tenderId: tid,
        itemNo: existing ? s(existing.itemNo) : "", description: form.description.trim(),
        productName: existing ? s(existing.productName) : form.description.trim(),
        specs: form.specs, make: existing ? s(existing.make) : "", model: existing ? s(existing.model) : "",
        unit: form.unit || "Nos", qty: form.qty, estRate: form.estRate,
        category: existing ? s(existing.category) || "Main" : "Main",
        sheetName: existing ? s(existing.sheetName) : "", remarks: existing ? s(existing.remarks) : "",
        purchase: form.supplierRate > 0 ? form.supplierRate : existing ? n(existing.purchase) : 0,
        transport: existing ? n(existing.transport) : 0, loading: existing ? n(existing.loading) : 0,
        installation: existing ? n(existing.installation) : 0, labour: existing ? n(existing.labour) : 0,
        cabling: existing ? n(existing.cabling) : 0, configuration: existing ? n(existing.configuration) : 0,
        testing: existing ? n(existing.testing) : 0, misc: existing ? n(existing.misc) : 0,
        warrantyProvision: existing ? n(existing.warrantyProvision) : 0, otherCost: existing ? n(existing.otherCost) : 0,
        gstRate: existing ? n(existing.gstRate) : n(data.profile?.defaultGstRate) || 18,
      });
      if (form.supplierRate > 0) {
        const q = bestQuote(res.id);
        await api.saveQuote({ ...(q ? { id: n(q.id) } : {}), boqItemId: res.id, supplier: form.supplier.trim(), price: form.supplierRate, remarks: q ? s(q.remarks) : "" });
      }
      return res;
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditId(0); setForm(blank); setMsg("BOQ item save ho gaya. Amount = Qty × Rate automatic hai."); },
    onError: (e) => setErr(errText(e, "BOQ item save nahi hua.")),
  });
  const delMut = useMutation({ mutationFn: async (id: number) => api.deleteBoqItem({ id }), onSuccess: invalidate });
  async function importExcel(file: File) {
    setErr(""); setMsg("");
    try {
      const parsed = await parseWorkbookFile(file);
      if (parsed.totalRows === 0) { setErr("Excel me BOQ rows nahi mili — header row me Item / Description / Qty / Rate hona chahiye."); return; }
      const res = await api.importWorkbook({ tenderId: tid, fileName: file.name, sheets: parsed.sheets });
      invalidate();
      setMsg(`Excel se ${res.count} BOQ items import ho gaye.`);
    } catch (e) { setErr(errText(e, "Excel import nahi hua.")); }
  }
  const boqTotal = items.reduce((a, i) => a + n(i.qty) * n(i.estRate), 0);
  const supplierTotal = items.reduce((a, i) => { const q = bestQuote(n(i.id)); const rate = q ? n(q.price) : n(i.purchase); return a + n(i.qty) * rate; }, 0);

  /* Costing summary — sirf 5 input, baaki sab automatic */
  const costing = asRows(data.costings).find((c) => n(c.tenderId) === tid);
  const [cost, setCost] = useState({ material: 0, transport: 0, instLabour: 0, other: 0, margin: 15 });
  useEffect(() => {
    const c = asRows(data.costings).find((x) => n(x.tenderId) === tid);
    if (!c) { setCost({ material: 0, transport: 0, instLabour: 0, other: 0, margin: n((data.rules as Row | null)?.targetProfitMargin) || 15 }); return; }
    const calc = costingCalc(c);
    const instLabour = n(c.installation) + n(c.labour);
    /* Profit Dashboard ke site kharche (accessories/testing/travel/warranty/
       contingency + extra site rows) yahan se save karne par wipe nahi honge —
       "Other" me sirf bacha hua hissa aata hai, total dono jagah same rehta hai. */
    const preservedSite = n(c.accessories) + n(c.testingCommissioning) + n(c.travelStay) + n(c.warrantyProv) + n(c.amcProv) + n(c.contingency);
    const extraSite = asRows((data as unknown as Row).siteCosts).filter((x) => n(x.tenderId) === tid).reduce((a, x) => a + n(x.amount), 0);
    setCost({
      material: n(c.material), transport: n(c.transport), instLabour,
      other: Math.max(0, Math.round(calc.totalCost + extraSite - n(c.material) - n(c.transport) - instLabour - preservedSite - extraSite)),
      margin: n(c.sellingExGst) > 0 ? Math.round(((n(c.sellingExGst) - (calc.totalCost + extraSite)) / n(c.sellingExGst)) * 10000) / 100 : n(c.desiredMargin) || 15,
    });
  }, [tid]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Profit Dashboard ke site kharche + extra site rows is total me bhi
     shamil hain, taaki dono screens par total cost / bid price same rahe. */
  const preservedSiteTotal = costing
    ? n(costing.accessories) + n(costing.testingCommissioning) + n(costing.travelStay) + n(costing.warrantyProv) + n(costing.amcProv) + n(costing.contingency)
    : 0;
  const extraSiteTotal = asRows((data as unknown as Row).siteCosts).filter((x) => n(x.tenderId) === tid).reduce((a, x) => a + n(x.amount), 0);
  const totalCost = cost.material + cost.transport + cost.instLabour + cost.other + preservedSiteTotal + extraSiteTotal;
  const bidPrice = totalCost > 0 && cost.margin < 100 ? totalCost / (1 - cost.margin / 100) : 0;
  const profit = bidPrice - totalCost;
  const costMut = useMutation({
    mutationFn: async () => api.saveCosting({
      tenderId: tid, material: cost.material, transport: cost.transport,
      installation: cost.instLabour, labour: 0, otherDirect: cost.other,
      civil: 0, electrical: 0, engineering: 0, accessories: costing ? n(costing.accessories) : 0, subcontractor: 0,
      admin: 0, finance: 0, bank: 0, processing: 0, warrantyProv: costing ? n(costing.warrantyProv) : 0, amcProv: costing ? n(costing.amcProv) : 0,
      contingency: costing ? n(costing.contingency) : 0, otherOverhead: 0, gstRate: costing ? n(costing.gstRate) : n(data.profile?.defaultGstRate) || 18,
      inputGstRecoverable: costing ? n(costing.inputGstRecoverable) : 0, nonRecoverableGst: 0,
      tdsRate: costing ? n(costing.tdsRate) : 0, otherDeductions: costing ? n(costing.otherDeductions) : 0,
      sellingExGst: Math.round(bidPrice), desiredMargin: cost.margin,
      siteName: costing ? s(costing.siteName) : "", travelStay: costing ? n(costing.travelStay) : 0, testingCommissioning: costing ? n(costing.testingCommissioning) : 0,
      advancePct: costing ? n(costing.advancePct) : 0, overrideReason: costing ? s(costing.overrideReason) : "",
    }),
    onSuccess: () => { invalidate(); setMsg("Costing save ho gayi — Bid Price aur Expected Profit automatic calculate hue."); },
    onError: (e) => setErr(errText(e, "Costing save nahi hui.")),
  });
  const viewItem = items.find((i) => n(i.id) === viewId);
  return (
    <div className="space-y-5">
      <Card>
        <SectionTitle right={canEdit && tid > 0 ? (
          <span className="flex flex-wrap gap-2">
            <label className={`${btnGhost} cursor-pointer`}>
              <FileSpreadsheet size={15} />Excel BOQ Import
              <input aria-label="Import BOQ Excel file" type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importExcel(f); e.target.value = ""; }} />
            </label>
            <AddButton label="Add BOQ Item" onClick={() => { setEditId(0); setForm(blank); setShowForm(!showForm); }} />
          </span>
        ) : undefined}>BOQ</SectionTitle>
        <div className="mb-4 max-w-xl"><TenderPicker tenders={tenders} value={tid} onChange={setTid} /></div>
        {msg && <p className="mb-3 rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--navy)]">{msg}</p>}
        {err && <p role="alert" className="mb-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
        {tid === 0 ? <Empty text="Pehle tender select karein. Tender nahi hai to Dashboard se PDF upload karein." /> : items.length === 0 && !showForm ? (
          <Empty text="Is tender ka BOQ khaali hai. Add BOQ Item se entry karein ya Excel BOQ Import karein." />
        ) : items.length > 0 && (
          <SimpleTable head={["Item", "Specification", "Qty", "Unit", "Rate", "Amount", "Actions"]}>
            {items.map((i) => {
              const q = bestQuote(n(i.id));
              return (
                <tr key={n(i.id)} className="border-t border-[var(--border)]">
                  <td className={`${tdCls} font-semibold`}>{s(i.description) || s(i.productName)}
                    {q ? <span className="block text-xs font-normal text-[var(--dim)]">Supplier: {s(q.supplier)} @ {inr(n(q.price))}</span> : n(i.purchase) > 0 ? <span className="block text-xs font-normal text-[var(--dim)]">Supplier rate: {inr(n(i.purchase))}</span> : null}
                  </td>
                  <td className={tdCls}>{nf(i.specs)}</td>
                  <td className={tdCls}>{n(i.qty)}</td>
                  <td className={tdCls}>{s(i.unit) || "Nos"}</td>
                  <td className={tdCls}>{inr(n(i.estRate))}</td>
                  <td className={`${tdCls} font-bold`}>{inr(n(i.qty) * n(i.estRate))}</td>
                  <td className={tdCls}>
                    <RowActions name={`BOQ item ${s(i.description) || s(i.productName)}`} canEdit={canEdit}
                      onView={() => setViewId(viewId === n(i.id) ? 0 : n(i.id))}
                      onEdit={() => { setEditId(n(i.id)); setForm({ description: s(i.description) || s(i.productName), specs: s(i.specs), qty: n(i.qty), unit: s(i.unit) || "Nos", estRate: n(i.estRate), supplier: q ? s(q.supplier) : "", supplierRate: q ? n(q.price) : n(i.purchase) }); setShowForm(true); }}
                      onDelete={async () => { await delMut.mutateAsync(n(i.id)); }} />
                  </td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--surface2)] font-bold">
              <td className={tdCls} colSpan={5}>BOQ Total (Qty × Rate)</td>
              <td className={tdCls}>{inr(boqTotal)}</td><td className={tdCls} />
            </tr>
          </SimpleTable>
        )}
        {viewItem && (
          <div className="mt-4"><DetailGrid entries={[
            ["Item", s(viewItem.description) || s(viewItem.productName)], ["Specification", nf(viewItem.specs)],
            ["Qty", `${n(viewItem.qty)} ${s(viewItem.unit)}`], ["Rate", inr(n(viewItem.estRate))],
            ["Amount (Qty × Rate)", inr(n(viewItem.qty) * n(viewItem.estRate))],
          ]} /></div>
        )}
        {showForm && canEdit && tid > 0 && (
          <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
            <SectionTitle>{editId > 0 ? "Edit BOQ Item" : "Add BOQ Item"}</SectionTitle>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Item *"><input aria-label="BOQ item" {...FIELDS.saveBoqItem.description} className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
              <Field label="Specification"><input aria-label="Specification" {...FIELDS.saveBoqItem.specs} className={inputCls} value={form.specs} onChange={(e) => setForm({ ...form, specs: e.target.value })} /></Field>
              <NumField label="Qty *" value={form.qty} onChange={(v) => setForm({ ...form, qty: v })} />
              <Field label="Unit"><input aria-label="Unit" {...FIELDS.saveBoqItem.unit} className={inputCls} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="Nos / Mtr / Set" /></Field>
              <NumField label="Rate (₹)" value={form.estRate} onChange={(v) => setForm({ ...form, estRate: v })} />
              <Field label="Supplier Name"><input aria-label="Supplier name" {...FIELDS.saveQuote.supplier} className={inputCls} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Field>
              <NumField label="Supplier Rate (₹)" value={form.supplierRate} onChange={(v) => setForm({ ...form, supplierRate: v })} />
            </div>
            <p className="mt-3 text-sm">Amount (auto): <strong>{form.qty} × {inr(form.estRate)} = {inr(form.qty * form.estRate)}</strong></p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={() => {
                if (!form.description.trim()) { setErr("Item ka naam zaroori hai."); return; }
                if (form.qty <= 0) { setErr("Qty 0 se zyada honi chahiye — Amount = Qty × Rate automatic hoga."); return; }
                if (form.supplierRate > 0 && !form.supplier.trim()) { setErr("Supplier Rate bhara hai to Supplier Name bhi bharna zaroori hai."); return; }
                setErr(""); saveMut.mutate();
              }}>{saveMut.isPending ? "Saving…" : editId > 0 ? "Save Item" : "Add Item"}</button>
              <button type="button" className={btnGhost} onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </div>
        )}
      </Card>
      {tid > 0 && (
        <Card>
          <SectionTitle>Costing Summary</SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NumField label="Material Cost (₹)" value={cost.material} onChange={(v) => setCost({ ...cost, material: v })} />
            <NumField label="Transport (₹)" value={cost.transport} onChange={(v) => setCost({ ...cost, transport: v })} />
            <NumField label="Installation / Labour (₹)" value={cost.instLabour} onChange={(v) => setCost({ ...cost, instLabour: v })} />
            <NumField label="Other Cost (₹)" value={cost.other} onChange={(v) => setCost({ ...cost, other: v })} />
            <NumField label="Margin (%)" value={cost.margin} onChange={(v) => setCost({ ...cost, margin: v })} />
          </div>
          {supplierTotal > 0 && canEdit && (
            <button type="button" className={`${btnGhost} mt-3`} onClick={() => setCost({ ...cost, material: Math.round(supplierTotal) })}>
              Material Cost = BOQ Supplier Total ({inr(supplierTotal)})
            </button>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Total Cost" value={inr(totalCost)} />
            <Kpi label="Margin" value={`${cost.margin}%`} />
            <Kpi label="Bid Price (excl. GST)" value={inr(bidPrice)} accent="var(--accent)" />
            <Kpi label="Expected Profit" value={inr(profit)} accent={profit >= 0 ? "var(--good)" : "var(--bad)"} />
          </div>
          {(preservedSiteTotal + extraSiteTotal) > 0 && <p className="mt-3 text-sm text-[var(--dim)]">Total Cost me Profit Dashboard ke site kharche {inr(preservedSiteTotal + extraSiteTotal)} shamil hain — dono screens par total same rahega.</p>}
          {canEdit && (
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={costMut.isPending} onClick={() => {
                if (cost.material + cost.transport + cost.instLabour + cost.other <= 0) { setErr("Costing ke liye kam se kam ek cost bharna zaroori hai."); return; }
                if (cost.margin >= 100) { setErr("Margin 100% se kam hona chahiye."); return; }
                setErr(""); costMut.mutate();
              }}>{costMut.isPending ? "Saving…" : "Save Costing"}</button>
              {costing && <ConfirmDeleteButton recordName={`Costing — ${tenderLabel(data, tid)}`} onConfirm={async () => { await api.deleteCosting({ tenderId: tid }); invalidate(); setCost({ material: 0, transport: 0, instLabour: 0, other: 0, margin: 15 }); }} />}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/* ================= TENDER PROFIT DASHBOARD =================
   Ek tender = ek screen: product-wise costing (BOQ), site-wise costing,
   total cost, bid price ke 3 margin scenarios, expected profit (fayda)
   aur humare business rules ka Pass/Fail check — sab ek jagah, sab
   automatic. Profit sirf bhare hue rates/costs par based estimate hai. */
export interface ProfitFigures {
  productTotal: number; productGst: number; siteTotal: number; extraSiteTotal: number;
  contingency: number; legacyOther: number; totalCost: number; totalCostWithGst: number;
  bidPrice: number; profit: number; margin: number; emd: number; pbg: number; pbgEstimated: boolean;
  siteName: string; hasCosting: boolean;
}
export function purchaseRateOf(data: State, item: Row): number {
  const q = asRows(data.quotes).filter((x) => n(x.boqItemId) === n(item.id)).sort((a, b2) => n(a.price) - n(b2.price))[0];
  return q ? n(q.price) : n(item.purchase);
}
export function legacyOtherOf(c: Row | undefined): number {
  if (!c) return 0;
  return n(c.civil) + n(c.electrical) + n(c.engineering) + n(c.subcontractor) + n(c.admin) + n(c.finance)
    + n(c.bank) + n(c.processing) + n(c.otherOverhead) + n(c.nonRecoverableGst);
}
export function profitFigures(data: State, tender: Row): ProfitFigures {
  const tid = n(tender.id);
  const items = asRows(data.boqItems).filter((i) => n(i.tenderId) === tid);
  const costing = asRows(data.costings).find((c) => n(c.tenderId) === tid);
  const boqProduct = items.reduce((a, i) => a + n(i.qty) * purchaseRateOf(data, i), 0);
  const productTotal = boqProduct > 0 ? boqProduct : costing ? n(costing.material) : 0;
  const productGst = items.reduce((a, i) => a + n(i.qty) * purchaseRateOf(data, i) * (n(i.gstRate) || 0) / 100, 0);
  const extraSiteTotal = asRows((data as unknown as Row).siteCosts).filter((x) => n(x.tenderId) === tid).reduce((a, x) => a + n(x.amount), 0);
  const siteTotal = costing
    ? n(costing.transport) + n(costing.installation) + n(costing.labour) + n(costing.accessories)
      + n(costing.testingCommissioning) + n(costing.travelStay) + n(costing.otherDirect)
      + n(costing.warrantyProv) + n(costing.amcProv) + extraSiteTotal
    : extraSiteTotal;
  const contingency = costing ? n(costing.contingency) : 0;
  const legacyOther = legacyOtherOf(costing);
  const totalCost = productTotal + siteTotal + contingency + legacyOther;
  const bidPrice = costing ? n(costing.sellingExGst) : 0;
  const profit = bidPrice - totalCost;
  let pbg = n(tender.pbgAmount);
  let pbgEstimated = false;
  if (pbg === 0) {
    const m = s(tender.pbgTerms).match(/(\d+(?:\.\d+)?)\s*%/);
    const base = bidPrice > 0 ? bidPrice : n(tender?.estValue);
    if (m && base > 0) { pbg = Math.round(base * Number(m[1]) / 100); pbgEstimated = true; }
  }
  return {
    productTotal, productGst, siteTotal, extraSiteTotal, contingency, legacyOther,
    totalCost, totalCostWithGst: totalCost + productGst, bidPrice, profit,
    margin: bidPrice > 0 ? (profit / bidPrice) * 100 : 0,
    emd: n(tender.emdAmount), pbg, pbgEstimated,
    siteName: (costing && s(costing.siteName)) || s(tender.deliveryLocation) || s(tender.location),
    hasCosting: !!costing,
  };
}
export function profitVerdict(data: State, tender: Row, f: ProfitFigures): { label: string; color: string; reason: string } {
  const rules = (data.rules as unknown as Row | null) ?? {};
  if (f.totalCost <= 0 || f.bidPrice <= 0) return { label: "Needs Review", color: "var(--warn)", reason: "Costing / bid price abhi pura nahi bhara — product rates aur site cost bharte hi profit aur verdict automatic banega." };
  const fails: string[] = [];
  if (n(tender?.estValue) > 0 && n(rules.minTenderValue) > 0 && n(tender?.estValue) < n(rules.minTenderValue)) fails.push(`tender value minimum ${inr(n(rules.minTenderValue))} se kam hai`);
  if (f.margin < n(rules.minProfitMargin)) fails.push(`margin ${f.margin.toFixed(1)}% minimum ${n(rules.minProfitMargin)}% se kam hai`);
  if (f.profit < n(rules.minNetProfit)) fails.push(`profit ${inr(f.profit)} minimum ${inr(n(rules.minNetProfit))} se kam hai`);
  if (n(rules.emdBudget) > 0 && f.emd > n(rules.emdBudget)) fails.push("EMD budget se zyada hai");
  if (n(rules.workingCapital) > 0 && f.totalCost > n(rules.workingCapital)) fails.push("working capital kam pad raha hai");
  if (n(rules.bgLimit) > 0 && f.pbg > n(rules.bgLimit)) fails.push("ePBG BG limit se zyada hai");
  if (fails.length > 0) return { label: "Not Recommended", color: "var(--bad)", reason: `Rules fail: ${fails.join("; ")}. Ye auto-reject nahi hai — override reason likh kar aage badh sakte hain.` };
  if (n(tender?.estValue) === 0) return { label: "Needs Review", color: "var(--warn)", reason: "Tender value document me nahi mili (Not Found) — minimum value rule check nahi ho sakta. Profit rules pass hain." };
  if (f.margin < n(rules.targetProfitMargin)) return { label: "Needs Review", color: "var(--warn)", reason: `Margin ${f.margin.toFixed(1)}% minimum se upar hai lekin target ${n(rules.targetProfitMargin)}% se kam hai.` };
  return { label: "Recommended", color: "var(--good)", reason: `Expected profit ${inr(f.profit)} (${f.margin.toFixed(1)}% margin) — saare set rules pass hain.` };
}

export function ProfitDashboard({ data, id, canEdit, back, openTender }: { data: State; id: number; canEdit: boolean; back: () => void; openTender: (id: number) => void }) {
  const invalidate = useInvalidate();
  const tender = asRows(data.tenders).find((t) => n(t.id) === id);
  const rules = (data.rules as unknown as Row | null) ?? {};
  const costing = asRows(data.costings).find((c) => n(c.tenderId) === id);
  const items = asRows(data.boqItems).filter((i) => n(i.tenderId) === id);
  const extraRows = asRows((data as unknown as Row).siteCosts).filter((x) => n(x.tenderId) === id);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [site, setSite] = useState({ siteName: "", transport: 0, installation: 0, labour: 0, accessories: 0, testing: 0, travel: 0, siteOther: 0, warranty: 0, contingency: 0, advancePct: 0, overrideReason: "" });
  const [bidPrice, setBidPrice] = useState(0);
  useEffect(() => {
    const c = asRows(data.costings).find((x) => n(x.tenderId) === id);
    const t = asRows(data.tenders).find((x) => n(x.id) === id);
    setSite({
      siteName: (c && s(c.siteName)) || s(t?.deliveryLocation) || s(t?.location),
      transport: c ? n(c.transport) : 0, installation: c ? n(c.installation) : 0, labour: c ? n(c.labour) : 0,
      accessories: c ? n(c.accessories) : 0, testing: c ? n(c.testingCommissioning) : 0, travel: c ? n(c.travelStay) : 0,
      siteOther: c ? n(c.otherDirect) : 0, warranty: c ? n(c.warrantyProv) + n(c.amcProv) : 0,
      contingency: c ? n(c.contingency) : 0, advancePct: c ? n(c.advancePct) : 0,
      overrideReason: c ? s(c.overrideReason) : "",
    });
    setBidPrice(c ? n(c.sellingExGst) : 0);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Product form (add/edit BOQ item yahi se) */
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(0);
  const blankItem = { description: "", specs: "", qty: 0, unit: "Nos", purchaseRate: 0, supplier: "", gstRate: n(data.profile?.defaultGstRate) || 18 };
  const [itemForm, setItemForm] = useState(blankItem);
  const itemMut = useMutation({
    mutationFn: async () => {
      const existing = items.find((i) => n(i.id) === editId);
      const res = await api.saveBoqItem({
        ...(editId > 0 ? { id: editId } : {}), tenderId: id,
        itemNo: existing ? s(existing.itemNo) : "", description: itemForm.description.trim(),
        productName: existing ? s(existing.productName) : itemForm.description.trim(),
        specs: itemForm.specs, make: existing ? s(existing.make) : "", model: existing ? s(existing.model) : "",
        unit: itemForm.unit || "Nos", qty: itemForm.qty,
        estRate: existing && n(existing.estRate) > 0 ? n(existing.estRate) : itemForm.purchaseRate,
        category: existing ? s(existing.category) || "Main" : "Main",
        sheetName: existing ? s(existing.sheetName) : "", remarks: existing ? s(existing.remarks) : "",
        purchase: itemForm.purchaseRate,
        transport: existing ? n(existing.transport) : 0, loading: existing ? n(existing.loading) : 0,
        installation: existing ? n(existing.installation) : 0, labour: existing ? n(existing.labour) : 0,
        cabling: existing ? n(existing.cabling) : 0, configuration: existing ? n(existing.configuration) : 0,
        testing: existing ? n(existing.testing) : 0, misc: existing ? n(existing.misc) : 0,
        warrantyProvision: existing ? n(existing.warrantyProvision) : 0, otherCost: existing ? n(existing.otherCost) : 0,
        gstRate: itemForm.gstRate,
      });
      const q = asRows(data.quotes).filter((x) => n(x.boqItemId) === res.id).sort((a, b2) => n(a.price) - n(b2.price))[0];
      if (itemForm.supplier.trim() || q) {
        await api.saveQuote({ ...(q ? { id: n(q.id) } : {}), boqItemId: res.id, supplier: itemForm.supplier.trim() || s(q?.supplier), price: itemForm.purchaseRate, remarks: q ? s(q.remarks) : "" });
      }
      return res;
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditId(0); setItemForm(blankItem); setMsg("Product save ho gaya — totals aur profit automatic update hue."); },
    onError: (e) => setErr(errText(e, "Product save nahi hua.")),
  });
  const delItemMut = useMutation({ mutationFn: async (itemId: number) => api.deleteBoqItem({ id: itemId }), onSuccess: invalidate });

  /* Extra site cost rows */
  const [extraForm, setExtraForm] = useState({ name: "", amount: 0 });
  const [extraEditId, setExtraEditId] = useState(0);
  const extraMut = useMutation({
    mutationFn: async () => api.saveSiteCost({ ...(extraEditId > 0 ? { id: extraEditId } : {}), tenderId: id, name: extraForm.name.trim(), amount: extraForm.amount }),
    onSuccess: () => { invalidate(); setExtraForm({ name: "", amount: 0 }); setExtraEditId(0); },
    onError: (e) => setErr(errText(e, "Site cost row save nahi hui.")),
  });
  const delExtraMut = useMutation({ mutationFn: async (rowId: number) => api.deleteSiteCost({ id: rowId }), onSuccess: invalidate });

  const saved: ProfitFigures = tender ? profitFigures(data, tender) : { productTotal: 0, productGst: 0, siteTotal: 0, extraSiteTotal: 0, contingency: 0, legacyOther: 0, totalCost: 0, totalCostWithGst: 0, bidPrice: 0, profit: 0, margin: 0, emd: 0, pbg: 0, pbgEstimated: false, siteName: "", hasCosting: false };
  const productTotal = saved.productTotal;
  const productGst = saved.productGst;
  const siteTotal = site.transport + site.installation + site.labour + site.accessories + site.testing + site.travel + site.siteOther + site.warranty + saved.extraSiteTotal;
  const legacyOther = saved.legacyOther;
  const totalCost = productTotal + siteTotal + site.contingency + legacyOther;
  const totalCostWithGst = totalCost + productGst;
  const gstRate = costing ? n(costing.gstRate) : n(data.profile?.defaultGstRate) || 18;
  const profit = bidPrice - totalCost;
  const margin = bidPrice > 0 ? (profit / bidPrice) * 100 : 0;
  const live: ProfitFigures = { ...saved, siteTotal, contingency: site.contingency, totalCost, totalCostWithGst, bidPrice, profit, margin, siteName: site.siteName };
  const verdict = tender ? profitVerdict(data, tender, live) : { label: "Needs Review", color: "var(--warn)", reason: "" };
  const scenario = (m: number) => {
    const bid = totalCost > 0 && m < 100 ? totalCost / (1 - m / 100) : 0;
    return { margin: m, bid, profit: bid - totalCost };
  };
  const scenarios = [
    { label: "Minimum Margin", ...scenario(n(rules.minProfitMargin)) },
    { label: "Target Margin", ...scenario(n(rules.targetProfitMargin)) },
    { label: "Preferred Margin", ...scenario(n(rules.preferredProfitMargin)) },
  ];
  const minBidForProfit = totalCost + n(rules.minNetProfit);
  const minBidForMargin = totalCost > 0 && n(rules.minProfitMargin) < 100 ? totalCost / (1 - n(rules.minProfitMargin) / 100) : 0;
  const minBidNeeded = Math.max(minBidForProfit, minBidForMargin);
  const advanceAmt = bidPrice * site.advancePct / 100;
  const bidWithGst = bidPrice * (1 + gstRate / 100);
  const receivable = Math.max(0, bidWithGst - advanceAmt);
  const netCashNeeded = Math.max(0, totalCostWithGst + saved.emd - advanceAmt);

  const saveMut = useMutation({
    mutationFn: async () => api.saveCosting({
      tenderId: id, material: Math.round(productTotal), transport: site.transport,
      installation: site.installation, labour: site.labour, accessories: site.accessories,
      otherDirect: site.siteOther, warrantyProv: site.warranty, amcProv: 0, contingency: site.contingency,
      civil: costing ? n(costing.civil) : 0, electrical: costing ? n(costing.electrical) : 0,
      engineering: costing ? n(costing.engineering) : 0, subcontractor: costing ? n(costing.subcontractor) : 0,
      admin: costing ? n(costing.admin) : 0, finance: costing ? n(costing.finance) : 0,
      bank: costing ? n(costing.bank) : 0, processing: costing ? n(costing.processing) : 0,
      otherOverhead: costing ? n(costing.otherOverhead) : 0, gstRate,
      inputGstRecoverable: costing ? n(costing.inputGstRecoverable) : 0,
      nonRecoverableGst: costing ? n(costing.nonRecoverableGst) : 0,
      tdsRate: costing ? n(costing.tdsRate) : 0, otherDeductions: costing ? n(costing.otherDeductions) : 0,
      sellingExGst: Math.round(bidPrice), desiredMargin: Math.min(95, Math.max(0, Math.round(margin * 100) / 100)),
      siteName: site.siteName, travelStay: site.travel, testingCommissioning: site.testing,
      advancePct: site.advancePct, overrideReason: site.overrideReason,
    }),
    onSuccess: () => { invalidate(); setMsg("Costing save ho gayi — Dashboard ke Tender Profit Summary me bhi automatic update ho gaya."); setErr(""); },
    onError: (e) => setErr(errText(e, "Costing save nahi hui.")),
  });

  const ruleRows: { label: string; detail: string; status: "Pass" | "Fail" | "Not Set" }[] = [
    { label: "Tender Value vs Minimum Value", detail: n(tender?.estValue) > 0 ? `${inr(n(tender?.estValue))} vs minimum ${inr(n(rules.minTenderValue))}` : `Value Not Found (document me nahi mili) vs minimum ${inr(n(rules.minTenderValue))} — check nahi ho sakta`, status: n(tender?.estValue) === 0 || n(rules.minTenderValue) === 0 ? "Not Set" : n(tender?.estValue) >= n(rules.minTenderValue) ? "Pass" : "Fail" },
    { label: "Margin vs Minimum / Target / Preferred", detail: `${margin.toFixed(1)}% vs ${n(rules.minProfitMargin)}% / ${n(rules.targetProfitMargin)}% / ${n(rules.preferredProfitMargin)}%`, status: bidPrice <= 0 ? "Not Set" : margin >= n(rules.minProfitMargin) ? "Pass" : "Fail" },
    { label: "Net Profit vs Minimum Profit", detail: `${inr(profit)} vs minimum ${inr(n(rules.minNetProfit))}`, status: bidPrice <= 0 ? "Not Set" : profit >= n(rules.minNetProfit) ? "Pass" : "Fail" },
    { label: "EMD vs EMD Budget", detail: n(rules.emdBudget) > 0 ? `${inr(saved.emd)} vs budget ${inr(n(rules.emdBudget))}` : `EMD ${inr(saved.emd)} — EMD Budget Settings me set nahi hai`, status: n(rules.emdBudget) === 0 ? "Not Set" : saved.emd <= n(rules.emdBudget) ? "Pass" : "Fail" },
    { label: "Working Capital Needed vs Available", detail: n(rules.workingCapital) > 0 ? `Total cost ${inr(totalCost)} vs available ${inr(n(rules.workingCapital))}` : `Total cost ${inr(totalCost)} — Working Capital Settings me set nahi hai`, status: n(rules.workingCapital) === 0 ? "Not Set" : totalCost <= n(rules.workingCapital) ? "Pass" : "Fail" },
    { label: "ePBG vs BG Limit", detail: n(rules.bgLimit) > 0 ? `${inr(saved.pbg)}${saved.pbgEstimated ? " (estimated)" : ""} vs limit ${inr(n(rules.bgLimit))}` : `ePBG ${inr(saved.pbg)}${saved.pbgEstimated ? " (estimated)" : ""} — BG Limit Settings me set nahi hai`, status: n(rules.bgLimit) === 0 ? "Not Set" : saved.pbg <= n(rules.bgLimit) ? "Pass" : "Fail" },
  ];

  if (!tender) return <Card><Empty text="Ye tender nahi mila — shayad delete ho gaya hai." /><div className="mt-3 text-center"><button type="button" className={btnGhost} onClick={back}><ArrowLeft size={15} />Back</button></div></Card>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} onClick={back}><ArrowLeft size={15} />Back</button>
        <Badge text={`Decision: ${verdict.label}`} color={verdict.color} />
        <Badge text={s(tender.status) || "New"} color={statusColor(s(tender.status))} />
        <button type="button" className={`${btnGhost} ml-auto`} onClick={() => openTender(id)}>Tender Detail</button>
      </div>
      {msg && <p className="rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--navy)]" role="status">{msg}</p>}
      {err && <p role="alert" className="rounded-xl bg-[var(--bad-soft)] px-4 py-3 text-sm font-medium text-[var(--bad)]">{err}</p>}

      <Card>
        <p className="text-[11px] font-extrabold tracking-[0.12em] text-[var(--accent-strong)] uppercase">Tender Profit Dashboard — Fayda + Costing, Ek Screen Par</p>
        <h2 className="font-display mt-1 text-xl font-bold text-[var(--navy)]">{s(tender.title)}</h2>
        <p className="mt-1 text-sm font-semibold text-[var(--dim)]">{s(tender.tenderNo)} · {nf(tender.department || tender.buyer)}</p>
        <div className="mt-4">
          <DetailGrid entries={[
            ["Site / Location", nf(site.siteName || tender.deliveryLocation || tender.location)],
            ["Estimated Value", moneyNF(tender.estValue)],
            ["EMD (blocked, cost nahi)", moneyNF(tender.emdAmount)],
            ["ePBG", s(tender.pbgTerms).trim() ? `${s(tender.pbgTerms)}${saved.pbg > 0 ? ` — ${inr(saved.pbg)}${saved.pbgEstimated ? " (bid price par estimated)" : ""}` : ""}` : moneyNF(tender.pbgAmount)],
            ["Bid Deadline", dateNF(tender.deadline)],
            ["Status", s(tender.status) || "New"],
          ]} />
        </div>
        <p className="mt-4 rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm">
          <strong>Humare Rules (Settings se set):</strong> Minimum Value {inr(n(rules.minTenderValue))} · Margin Minimum {n(rules.minProfitMargin)}% / Target {n(rules.targetProfitMargin)}% / Preferred {n(rules.preferredProfitMargin)}% · Minimum Profit {inr(n(rules.minNetProfit))}
          {n(rules.workingCapital) > 0 ? ` · Working Capital ${inr(n(rules.workingCapital))}` : " · Working Capital set nahi"}
          {n(rules.emdBudget) > 0 ? ` · EMD Budget ${inr(n(rules.emdBudget))}` : " · EMD Budget set nahi"}
          {n(rules.bgLimit) > 0 ? ` · BG Limit ${inr(n(rules.bgLimit))}` : " · BG Limit set nahi"}
        </p>
        <p className="mt-3 rounded-xl px-4 py-3 text-sm font-medium" style={{ background: `color-mix(in srgb, ${verdict.color} 10%, white)`, color: "var(--text)" }}>
          <strong style={{ color: verdict.color }}>{verdict.label}:</strong> {verdict.reason}
        </p>
      </Card>

      <Card>
        <SectionTitle right={canEdit ? <AddButton label="Add Product" onClick={() => { setEditId(0); setItemForm(blankItem); setShowForm(!showForm); }} /> : undefined}>
          Product-Wise Costing (BOQ)
        </SectionTitle>
        {items.length === 0 && !showForm ? (
          <Empty text="Is tender me koi product nahi hai. Add Product se item, qty aur purchase rate bharein — amount aur profit automatic banega." />
        ) : items.length > 0 && (
          <SimpleTable head={["Product / Item", "Specification", "Qty", "Unit", "Purchase Rate", "Amount (Qty × Rate)", "GST %", "Total with GST", "Actions"]}>
            {items.map((i) => {
              const rate = purchaseRateOf(data, i);
              const amt = n(i.qty) * rate;
              const q = asRows(data.quotes).filter((x) => n(x.boqItemId) === n(i.id)).sort((a, b2) => n(a.price) - n(b2.price))[0];
              return (
                <tr key={n(i.id)} className="border-t border-[var(--border)]">
                  <td className={`${tdCls} font-semibold`}>{s(i.description) || s(i.productName)}
                    {q ? <span className="block text-xs font-normal text-[var(--dim)]">Supplier: {s(q.supplier)}</span> : null}
                    {rate === 0 ? <span className="block text-xs font-bold text-[var(--warn)]">Purchase rate bharna baki hai</span> : null}
                  </td>
                  <td className={tdCls}>{nf(i.specs)}</td>
                  <td className={tdCls}>{n(i.qty)}</td>
                  <td className={tdCls}>{s(i.unit) || "Nos"}</td>
                  <td className={tdCls}>{rate > 0 ? inr(rate) : "—"}</td>
                  <td className={`${tdCls} font-bold`}>{inr(amt)}</td>
                  <td className={tdCls}>{n(i.gstRate)}%</td>
                  <td className={tdCls}>{inr(amt * (1 + n(i.gstRate) / 100))}</td>
                  <td className={tdCls}>
                    <RowActions name={`product ${s(i.description) || s(i.productName)}`} canEdit={canEdit}
                      onEdit={() => { setEditId(n(i.id)); setItemForm({ description: s(i.description) || s(i.productName), specs: s(i.specs), qty: n(i.qty), unit: s(i.unit) || "Nos", purchaseRate: rate, supplier: q ? s(q.supplier) : "", gstRate: n(i.gstRate) }); setShowForm(true); }}
                      onDelete={async () => { await delItemMut.mutateAsync(n(i.id)); }} />
                  </td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--surface2)] font-bold">
              <td className={tdCls} colSpan={5}>Product Total (ex-GST) · Product GST {inr(productGst)}</td>
              <td className={tdCls}>{inr(productTotal)}</td><td className={tdCls} />
              <td className={tdCls}>{inr(productTotal + productGst)}</td><td className={tdCls} />
            </tr>
          </SimpleTable>
        )}
        {showForm && canEdit && (
          <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
            <SectionTitle>{editId > 0 ? "Edit Product" : "Add Product"}</SectionTitle>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Product / Item *"><input aria-label="Product name" {...FIELDS.saveBoqItem.description} className={inputCls} value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} /></Field>
              <Field label="Specification"><input aria-label="Product specification" {...FIELDS.saveBoqItem.specs} className={inputCls} value={itemForm.specs} onChange={(e) => setItemForm({ ...itemForm, specs: e.target.value })} /></Field>
              <NumField label="Qty *" value={itemForm.qty} onChange={(v) => setItemForm({ ...itemForm, qty: v })} />
              <Field label="Unit"><input aria-label="Product unit" {...FIELDS.saveBoqItem.unit} className={inputCls} value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} placeholder="Nos / Mtr / Set" /></Field>
              <NumField label="Purchase Rate (₹) *" value={itemForm.purchaseRate} onChange={(v) => setItemForm({ ...itemForm, purchaseRate: v })} />
              <Field label="Supplier Name"><input aria-label="Supplier name" {...FIELDS.saveQuote.supplier} className={inputCls} value={itemForm.supplier} onChange={(e) => setItemForm({ ...itemForm, supplier: e.target.value })} /></Field>
              <NumField label="GST (%)" value={itemForm.gstRate} onChange={(v) => setItemForm({ ...itemForm, gstRate: v })} />
            </div>
            <p className="mt-3 text-sm">Amount (auto): <strong>{itemForm.qty} × {inr(itemForm.purchaseRate)} = {inr(itemForm.qty * itemForm.purchaseRate)}</strong> · GST ke saath <strong>{inr(itemForm.qty * itemForm.purchaseRate * (1 + itemForm.gstRate / 100))}</strong></p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={itemMut.isPending} onClick={() => {
                if (!itemForm.description.trim()) { setErr("Product ka naam zaroori hai."); return; }
                if (itemForm.qty <= 0) { setErr("Qty 0 se zyada honi chahiye."); return; }
                if (itemForm.purchaseRate <= 0) { setErr("Purchase Rate bharna zaroori hai — usi se costing aur profit banega."); return; }
                setErr(""); itemMut.mutate();
              }}>{itemMut.isPending ? "Saving…" : editId > 0 ? "Save Product" : "Add Product"}</button>
              <button type="button" className={btnGhost} onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Site-Wise Costing</SectionTitle>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Site / Location Name">
            <input aria-label="Site name" {...FIELDS.saveCosting.siteName} className={inputCls} value={site.siteName} disabled={!canEdit} onChange={(e) => setSite({ ...site, siteName: e.target.value })} placeholder="e.g. IOCL Vadinar Tank Farm" />
          </Field>
          {canEdit && productTotal > 0 && (
            <div className="flex items-end">
              <button type="button" className={btnGhost} onClick={() => setSite({
                ...site,
                transport: Math.round(productTotal * n(rules.defaultTransportPct) / 100),
                installation: Math.round(productTotal * n(rules.defaultInstallationPct) / 100),
                labour: Math.round(productTotal * n(rules.defaultLabourPct) / 100),
                siteOther: Math.round(productTotal * n(rules.defaultOtherPct) / 100),
                contingency: Math.round(productTotal * n(rules.defaultContingencyPct) / 100),
              })}>
                Rules ke Default % se bharo (Transport {n(rules.defaultTransportPct)}% · Installation {n(rules.defaultInstallationPct)}% · Labour {n(rules.defaultLabourPct)}% · Other {n(rules.defaultOtherPct)}% · Contingency {n(rules.defaultContingencyPct)}%)
              </button>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NumField label="Transport to Site (₹)" value={site.transport} disabled={!canEdit} onChange={(v) => setSite({ ...site, transport: v })} />
          <NumField label="Installation (₹)" value={site.installation} disabled={!canEdit} onChange={(v) => setSite({ ...site, installation: v })} />
          <NumField label="Labour (₹)" value={site.labour} disabled={!canEdit} onChange={(v) => setSite({ ...site, labour: v })} />
          <NumField label="Cabling / Accessories (₹)" value={site.accessories} disabled={!canEdit} onChange={(v) => setSite({ ...site, accessories: v })} />
          <NumField label="Testing / Commissioning (₹)" value={site.testing} disabled={!canEdit} onChange={(v) => setSite({ ...site, testing: v })} />
          <NumField label="Travel / Stay (₹)" value={site.travel} disabled={!canEdit} onChange={(v) => setSite({ ...site, travel: v })} />
          <NumField label="Site Other Expense (₹)" value={site.siteOther} disabled={!canEdit} onChange={(v) => setSite({ ...site, siteOther: v })} />
          <NumField label="Warranty / AMC Cost (₹)" value={site.warranty} disabled={!canEdit} onChange={(v) => setSite({ ...site, warranty: v })} />
          <NumField label="Contingency (₹)" value={site.contingency} disabled={!canEdit} onChange={(v) => setSite({ ...site, contingency: v })} />
        </div>
        <div className="mt-5">
          <h3 className="font-display mb-2 text-sm font-bold text-[var(--navy)]">Extra Site Cost Rows</h3>
          {extraRows.length === 0 ? <p className="text-sm text-[var(--dim)]">Koi extra site cost nahi hai. Neeche naam + amount dekar add karein (e.g. Crane, Scaffolding, Site Office).</p> : (
            <ul className="divide-y divide-[var(--border)]">
              {extraRows.map((x) => (
                <li key={n(x.id)} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="text-sm font-semibold">{s(x.name)}</span>
                  <span className="flex items-center gap-2">
                    <strong>{inr(n(x.amount))}</strong>
                    <RowActions name={`site cost ${s(x.name)}`} canEdit={canEdit}
                      onEdit={() => { setExtraEditId(n(x.id)); setExtraForm({ name: s(x.name), amount: n(x.amount) }); }}
                      onDelete={async () => { await delExtraMut.mutateAsync(n(x.id)); }} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px_auto]">
              <Field label="Extra Cost Name"><input aria-label="Extra site cost name" {...FIELDS.saveSiteCost.name} className={inputCls} value={extraForm.name} onChange={(e) => setExtraForm({ ...extraForm, name: e.target.value })} placeholder="e.g. Crane / Scaffolding" /></Field>
              <NumField label="Amount (₹)" value={extraForm.amount} onChange={(v) => setExtraForm({ ...extraForm, amount: v })} />
              <div className="flex items-end gap-2">
                <button type="button" className={btnPrimary} disabled={extraMut.isPending} onClick={() => {
                  if (!extraForm.name.trim()) { setErr("Extra site cost ka naam zaroori hai."); return; }
                  if (extraForm.amount <= 0) { setErr("Extra site cost ka amount 0 se zyada hona chahiye."); return; }
                  setErr(""); extraMut.mutate();
                }}>{extraMut.isPending ? "Saving…" : extraEditId > 0 ? "Save Row" : "Add Row"}</button>
                {extraEditId > 0 && <button type="button" className={btnGhost} onClick={() => { setExtraEditId(0); setExtraForm({ name: "", amount: 0 }); }}>Cancel</button>}
              </div>
            </div>
          )}
        </div>
        <p className="mt-4 text-sm">Site Total (auto): <strong>{inr(siteTotal)}</strong>{saved.extraSiteTotal > 0 ? ` (extra rows ${inr(saved.extraSiteTotal)} samet)` : ""} · Contingency alag se neeche summary me hai.</p>
      </Card>

      <Card>
        <SectionTitle>Total Costing Summary (Automatic)</SectionTitle>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Product Cost (ex-GST)" value={inr(productTotal)} />
          <Kpi label="Site Cost" value={inr(siteTotal)} />
          <Kpi label="Contingency" value={inr(site.contingency)} />
          <Kpi label="Total Cost (ex-GST)" value={inr(totalCost)} accent="var(--accent)" />
          <Kpi label="Product GST (input)" value={inr(productGst)} sub="ITC me adjust hota hai" />
          <Kpi label="Total Cost with GST" value={inr(totalCostWithGst)} />
          <Kpi label="EMD Blocked (cost nahi)" value={inr(saved.emd)} accent="var(--warn)" />
          <Kpi label={`ePBG${saved.pbgEstimated ? " (estimated)" : ""}`} value={inr(saved.pbg)} accent="var(--warn)" />
        </div>
        {legacyOther > 0 && <p className="mt-3 text-sm text-[var(--dim)]">Purani costing entry ke other kharche {inr(legacyOther)} bhi Total Cost me shamil hain.</p>}
      </Card>

      <Card>
        <SectionTitle>Profit (Fayda) &amp; Bid Price — Rules ke Hisab se</SectionTitle>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {scenarios.map((sc) => (
            <button key={sc.label} type="button" disabled={!canEdit || sc.bid <= 0} onClick={() => setBidPrice(Math.round(sc.bid))}
              className={`rounded-[var(--radius)] border p-4 text-left shadow-[var(--shadow-card)] transition duration-150 ${Math.abs(bidPrice - Math.round(sc.bid)) < 1 && sc.bid > 0 ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]"}`}
              aria-label={`${sc.label} scenario — bid price ${inr(sc.bid)} select karein`}>
              <p className="text-[11px] font-extrabold tracking-[0.09em] text-[var(--dim)] uppercase">{sc.label} · {sc.margin}%</p>
              <p className="font-display mt-1.5 text-[21px] leading-6 font-bold text-[var(--navy)]">{inr(sc.bid)}</p>
              <p className="mt-0.5 text-sm font-semibold text-[var(--good)]">Profit {inr(sc.profit)}</p>
              <p className="mt-1 text-xs text-[var(--dim)]">Bid price (ex-GST) — tap karke select karein</p>
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumField label="Bid Price (ex-GST) ₹ — apna price bhi bhar sakte hain" value={bidPrice} disabled={!canEdit} onChange={setBidPrice} />
          <div className="rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm">
            <strong>Minimum Bid Price zaroori:</strong> {inr(minBidNeeded)}<br />
            <span className="text-[var(--dim)]">Minimum profit {inr(n(rules.minNetProfit))} ke liye {inr(minBidForProfit)} · Minimum margin {n(rules.minProfitMargin)}% ke liye {inr(minBidForMargin)} — jo zyada, wahi minimum hai.</span>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Expected Profit (Fayda)" value={inr(profit)} sub="Bid price − total cost (ex-GST)" accent={profit >= 0 ? "var(--good)" : "var(--bad)"} />
          <Kpi label="Margin (auto)" value={`${margin.toFixed(1)}%`} sub={`Minimum ${n(rules.minProfitMargin)}% · Target ${n(rules.targetProfitMargin)}%`} accent={margin >= n(rules.minProfitMargin) ? "var(--good)" : "var(--bad)"} />
          <Kpi label={`Bid Price + GST (${gstRate}%)`} value={inr(bidWithGst)} sub="GST collected profit nahi hota" />
          <Kpi label="Break-Even Bid Price" value={inr(totalCost)} sub="Isse kam = nuksan" />
        </div>
        <p className="mt-3 text-sm text-[var(--dim)]">Profit hamesha <strong>ex-GST</strong> basis par hai: Bid Price (ex-GST) − Total Cost (ex-GST). Customer se liya gaya GST sarkar ko jata hai, woh fayda nahi hai. Ye profit bhare hue rates/costs par based estimate hai.</p>
      </Card>

      <Card>
        <SectionTitle>Rules Check — Pass / Fail</SectionTitle>
        <ul className="divide-y divide-[var(--border)]">
          {ruleRows.map((r) => (
            <li key={r.label} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="min-w-0 text-sm"><strong>{r.label}</strong><span className="block text-xs text-[var(--dim)]">{r.detail}</span></span>
              <Badge text={r.status === "Pass" ? "Pass" : r.status === "Fail" ? "Fail" : "Not Set / Not Found"} color={r.status === "Pass" ? "var(--good)" : r.status === "Fail" ? "var(--bad)" : "var(--warn)"} />
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <Field label="Override Reason (rule fail ho phir bhi bid karna hai to wajah likhein — auto-reject kabhi nahi hota)">
            <textarea aria-label="Override reason" {...FIELDS.saveCosting.overrideReason} className={inputCls} rows={2} value={site.overrideReason} disabled={!canEdit}
              onChange={(e) => setSite({ ...site, overrideReason: e.target.value })} placeholder="e.g. Strategic client hai, pehla order hai isliye minimum se kam margin par bhi bid karenge." />
          </Field>
        </div>
      </Card>

      <Card>
        <SectionTitle>Payment &amp; Cash</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm"><strong>Payment Terms:</strong> {nf(tender.paymentTerms)}</div>
          <NumField label="Advance (%) — tender me ho to bharein" value={site.advancePct} disabled={!canEdit} onChange={(v) => setSite({ ...site, advancePct: v })} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Advance Amount" value={inr(advanceAmt)} sub={site.advancePct > 0 ? `Bid price ka ${site.advancePct}%` : "Advance % bhara nahi hai"} />
          <Kpi label="Expected Receivable" value={inr(receivable)} sub="Bid + GST − advance" />
          <Kpi label="Blocked in EMD / ePBG" value={inr(saved.emd + saved.pbg)} sub={`EMD ${inr(saved.emd)} + ePBG ${inr(saved.pbg)}`} accent="var(--warn)" />
          <Kpi label="Net Cash Needed to Execute" value={inr(netCashNeeded)} sub="Total cost with GST + EMD − advance" accent="var(--accent)" />
        </div>
      </Card>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={() => {
            if (totalCost <= 0) { setErr("Costing save karne ke liye pehle product rates / site cost bharna zaroori hai."); return; }
            setErr(""); saveMut.mutate();
          }}>{saveMut.isPending ? "Saving…" : "Save Costing & Bid Price"}</button>
          {costing && <ConfirmDeleteButton recordName={`Costing — ${s(tender.tenderNo)}`} warning="Site costing aur bid price delete ho jayegi. Product (BOQ) aur extra site rows bane rahenge." onConfirm={async () => { await api.deleteCosting({ tenderId: id }); invalidate(); setSite({ siteName: site.siteName, transport: 0, installation: 0, labour: 0, accessories: 0, testing: 0, travel: 0, siteOther: 0, warranty: 0, contingency: 0, advancePct: 0, overrideReason: "" }); setBidPrice(0); }} />}
          <span className="text-xs font-medium text-[var(--dim)]">Site cost / bid price ke changes is button se save hote hain; calculations har change par live automatic hain.</span>
        </div>
      )}
    </div>
  );
}

export const BID_STATUSES = ["Submitted", "Under Evaluation", "Won", "Lost"];
export function bidStatusOf(x: Row): string {
  if (s(x.result) === "Won") return "Won";
  if (s(x.result) === "Lost") return "Lost";
  if (["Technical Evaluation", "Financial Evaluation", "Under Evaluation"].includes(s(x.techStatus)) || s(x.approvalStage) === "Submitted" && s(x.result) === "Under Evaluation") return "Under Evaluation";
  return "Submitted";
}
export function BidsView({ data, canEdit, initialTender }: { data: State; canEdit: boolean; initialTender: number }) {
  const invalidate = useInvalidate();
  const tenders = asRows(data.tenders);
  const bids = asRows(data.bids);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(0);
  const [viewId, setViewId] = useState(0);
  const [err, setErr] = useState("");
  const blank = { tenderId: initialTender || 0, quotedExGst: 0, submissionDate: "", status: "Submitted", resultDate: "", remarks: "" };
  const [form, setForm] = useState(blank);
  const saveMut = useMutation({
    mutationFn: async () => {
      const existing = bids.find((x) => n(x.id) === editId);
      const costing = asRows(data.costings).find((c) => n(c.tenderId) === form.tenderId);
      return api.saveBid({
        ...(editId > 0 ? { id: editId } : {}), tenderId: form.tenderId,
        submissionDate: form.submissionDate, quotedExGst: form.quotedExGst,
        gstRate: existing ? n(existing.gstRate) : costing ? n(costing.gstRate) : 18,
        estimatedCost: existing ? n(existing.estimatedCost) : costing ? Math.round(costingCalc(costing).totalCost) : 0,
        approvalStage: "Submitted",
        emdSubmitted: existing ? n(existing.emdSubmitted) : 0, emdMode: existing ? s(existing.emdMode) : "",
        securityDetails: existing ? s(existing.securityDetails) : "",
        techStatus: form.status === "Under Evaluation" ? "Under Evaluation" : existing ? s(existing.techStatus) : "Pending",
        finStatus: existing ? s(existing.finStatus) : "Pending",
        position: existing ? s(existing.position) : "",
        result: form.status === "Won" ? "Won" : form.status === "Lost" ? "Lost" : form.status === "Under Evaluation" ? "Under Evaluation" : "Pending",
        resultDate: form.resultDate,
        competitorL1: existing ? n(existing.competitorL1) : 0,
        awardValue: form.status === "Won" ? (existing && n(existing.awardValue) > 0 ? n(existing.awardValue) : form.quotedExGst) : existing ? n(existing.awardValue) : 0,
        lossReason: existing ? s(existing.lossReason) : "", techRejection: existing ? s(existing.techRejection) : "",
        finRejection: existing ? s(existing.finRejection) : "", remarks: form.remarks,
      });
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditId(0); setForm(blank); },
    onError: (e) => setErr(errText(e, "Bid save nahi hua.")),
  });
  const delMut = useMutation({ mutationFn: async (id: number) => api.deleteBid({ id }), onSuccess: invalidate });
  const viewBid = bids.find((x) => n(x.id) === viewId);
  return (
    <Card>
      <SectionTitle right={canEdit ? <AddButton label="Add Bid" onClick={() => { setEditId(0); setForm(blank); setShowForm(!showForm); }} /> : undefined}>Bids ({bids.length})</SectionTitle>
      <p className="mb-4 text-sm text-[var(--dim)]">GeM par bid submit manual hota hai — yahan sirf record rakhein. Result (Won/Lost) bhi yahi update hota hai.</p>
      {showForm && canEdit && (
        <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
          <SectionTitle>{editId > 0 ? "Edit Bid" : "Add Bid"}</SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <TenderPicker tenders={tenders} value={form.tenderId} onChange={(v) => {
              const costing = asRows(data.costings).find((c) => n(c.tenderId) === v);
              setForm({ ...form, tenderId: v, quotedExGst: form.quotedExGst || (costing ? n(costing.sellingExGst) : 0) });
            }} />
            <NumField label="Bid Price (₹, excl. GST)" value={form.quotedExGst} onChange={(v) => setForm({ ...form, quotedExGst: v })} />
            <Field label="Submission Date"><input aria-label="Submission date" type="date" className={inputCls} value={form.submissionDate} onChange={(e) => setForm({ ...form, submissionDate: e.target.value })} /></Field>
            <Field label="Status">
              <select aria-label="Bid status" className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {BID_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </Field>
            <Field label="Result Date"><input aria-label="Result date" type="date" className={inputCls} value={form.resultDate} onChange={(e) => setForm({ ...form, resultDate: e.target.value })} /></Field>
            <Field label="Remarks"><input aria-label="Bid remarks" {...FIELDS.saveBid.remarks} className={inputCls} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </div>
          {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={() => {
              if (form.tenderId === 0) { setErr("Tender select karna zaroori hai."); return; }
              if (form.quotedExGst <= 0) { setErr("Bid Price bharna zaroori hai."); return; }
              setErr(""); saveMut.mutate();
            }}>{saveMut.isPending ? "Saving…" : editId > 0 ? "Save Bid" : "Add Bid"}</button>
            <button type="button" className={btnGhost} onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}
      {bids.length === 0 ? <Empty text="Koi bid record nahi hai. Bid submit karne ke baad Add Bid se record karein." /> : (
        <SimpleTable head={["Tender", "Bid Price", "Submission Date", "Status", "Result Date", "Remarks", "Actions"]}>
          {bids.map((x) => {
            const st = bidStatusOf(x);
            return (
              <tr key={n(x.id)} className="border-t border-[var(--border)]">
                <td className={`${tdCls} font-semibold`}>{tenderLabel(data, x.tenderId)}</td>
                <td className={tdCls}>{inr(n(x.quotedExGst))}</td>
                <td className={tdCls}>{dateNF(x.submissionDate)}</td>
                <td className={tdCls}><Badge text={st} color={st === "Won" ? "var(--good)" : st === "Lost" ? "var(--bad)" : "var(--accent)"} /></td>
                <td className={tdCls}>{dateNF(x.resultDate)}</td>
                <td className={tdCls}>{s(x.remarks) || "—"}</td>
                <td className={tdCls}>
                  <RowActions name={`bid for ${tenderLabel(data, x.tenderId)}`} canEdit={canEdit}
                    onView={() => setViewId(viewId === n(x.id) ? 0 : n(x.id))}
                    onEdit={() => { setEditId(n(x.id)); setForm({ tenderId: n(x.tenderId), quotedExGst: n(x.quotedExGst), submissionDate: s(x.submissionDate), status: st, resultDate: s(x.resultDate), remarks: s(x.remarks) }); setShowForm(true); }}
                    onDelete={async () => { await delMut.mutateAsync(n(x.id)); }} />
                </td>
              </tr>
            );
          })}
        </SimpleTable>
      )}
      {viewBid && (
        <div className="mt-4"><DetailGrid entries={[
          ["Tender", tenderLabel(data, viewBid.tenderId)], ["Bid Price", inr(n(viewBid.quotedExGst))],
          ["Submission Date", dateNF(viewBid.submissionDate)], ["Status", bidStatusOf(viewBid)],
          ["Result Date", dateNF(viewBid.resultDate)], ["Remarks", s(viewBid.remarks) || "—"],
        ]} /></div>
      )}
    </Card>
  );
}

export function SecuritiesView({ data, canEdit, initialTender = 0 }: { data: State; canEdit: boolean; initialTender?: number }) {
  const invalidate = useInvalidate();
  const tenders = asRows(data.tenders);
  const secs = asRows(data.securities);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(0);
  const [viewId, setViewId] = useState(0);
  const [err, setErr] = useState("");
  const blank = { tenderId: initialTender || 0, kind: "EMD", amount: 0, bankDetails: "", issueDate: "", expiryDate: "", status: "Blocked" };
  const [form, setForm] = useState(blank);
  const saveMut = useMutation({
    mutationFn: async () => {
      const existing = secs.find((x) => n(x.id) === editId);
      return api.saveSecurity({
        ...(editId > 0 ? { id: editId } : {}), tenderId: form.tenderId, kind: form.kind, amount: form.amount,
        mode: existing ? s(existing.mode) : "", reference: existing ? s(existing.reference) : "",
        issueDate: form.issueDate, expiryDate: form.expiryDate, status: form.status,
        beneficiary: existing ? s(existing.beneficiary) : "", bankDetails: form.bankDetails,
      });
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditId(0); setForm(blank); },
    onError: (e) => setErr(errText(e, "EMD/PBG record save nahi hua.")),
  });
  const delMut = useMutation({ mutationFn: async (id: number) => api.deleteSecurity({ id }), onSuccess: invalidate });
  const kindLabel = (k: string) => (k === "PBG" ? "ePBG" : k);
  const viewSec = secs.find((x) => n(x.id) === viewId);
  const blocked = secs.filter((x) => s(x.status) === "Blocked").reduce((a, x) => a + n(x.amount), 0);
  return (
    <Card>
      <SectionTitle right={canEdit ? <AddButton label="Add EMD / PBG" onClick={() => { setEditId(0); setForm(blank); setShowForm(!showForm); }} /> : undefined}>EMD &amp; PBG ({secs.length})</SectionTitle>
      <p className="mb-4 text-sm text-[var(--dim)]">Abhi blocked total: <strong className="text-[var(--navy)]">{inr(blocked)}</strong></p>
      {showForm && canEdit && (
        <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
          <SectionTitle>{editId > 0 ? "Edit EMD / PBG" : "Add EMD / PBG"}</SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <TenderPicker tenders={tenders} value={form.tenderId} onChange={(v) => {
              const t = tenders.find((x) => n(x.id) === v);
              setForm({ ...form, tenderId: v, amount: form.amount || (t ? n(t.emdAmount) : 0) });
            }} />
            <Field label="Type">
              <select aria-label="Security type" className={inputCls} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                <option value="EMD">EMD</option><option value="PBG">ePBG</option><option value="BSD">BSD</option>
              </select>
            </Field>
            <NumField label="Amount (₹)" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
            <Field label="Bank"><input aria-label="Bank" {...FIELDS.saveSecurity.bankDetails} className={inputCls} value={form.bankDetails} onChange={(e) => setForm({ ...form, bankDetails: e.target.value })} placeholder="e.g. SBI, Jaipur" /></Field>
            <Field label="Issue Date"><input aria-label="Issue date" type="date" className={inputCls} value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} /></Field>
            <Field label="Expiry Date"><input aria-label="Expiry date" type="date" className={inputCls} value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} /></Field>
            <Field label="Status">
              <select aria-label="Security status" className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {["Blocked", "Released", "Refunded", "Expired"].map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </Field>
          </div>
          {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={() => {
              if (form.tenderId === 0) { setErr("Tender select karna zaroori hai."); return; }
              if (form.amount <= 0) { setErr("Amount bharna zaroori hai."); return; }
              setErr(""); saveMut.mutate();
            }}>{saveMut.isPending ? "Saving…" : editId > 0 ? "Save" : "Add"}</button>
            <button type="button" className={btnGhost} onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}
      {secs.length === 0 ? <Empty text="Koi EMD/PBG record nahi hai. EMD jama karne par Add EMD / PBG se record karein." /> : (
        <SimpleTable head={["Tender", "Type", "Amount", "Bank", "Issue Date", "Expiry Date", "Status", "Actions"]}>
          {secs.map((x) => (
            <tr key={n(x.id)} className="border-t border-[var(--border)]">
              <td className={`${tdCls} font-semibold`}>{tenderLabel(data, x.tenderId)}</td>
              <td className={tdCls}><Badge text={kindLabel(s(x.kind))} /></td>
              <td className={tdCls}>{inr(n(x.amount))}</td>
              <td className={tdCls}>{nf(x.bankDetails)}</td>
              <td className={tdCls}>{dateNF(x.issueDate)}</td>
              <td className={tdCls}>{dateNF(x.expiryDate)}</td>
              <td className={tdCls}><Badge text={s(x.status)} color={s(x.status) === "Blocked" ? "var(--warn)" : "var(--good)"} /></td>
              <td className={tdCls}>
                <RowActions name={`${kindLabel(s(x.kind))} for ${tenderLabel(data, x.tenderId)}`} canEdit={canEdit}
                  onView={() => setViewId(viewId === n(x.id) ? 0 : n(x.id))}
                  onEdit={() => { setEditId(n(x.id)); setForm({ tenderId: n(x.tenderId), kind: s(x.kind) || "EMD", amount: n(x.amount), bankDetails: s(x.bankDetails), issueDate: s(x.issueDate), expiryDate: s(x.expiryDate), status: s(x.status) || "Blocked" }); setShowForm(true); }}
                  onDelete={async () => { await delMut.mutateAsync(n(x.id)); }} />
              </td>
            </tr>
          ))}
        </SimpleTable>
      )}
      {viewSec && (
        <div className="mt-4"><DetailGrid entries={[
          ["Tender", tenderLabel(data, viewSec.tenderId)], ["Type", kindLabel(s(viewSec.kind))],
          ["Amount", inr(n(viewSec.amount))], ["Bank", nf(viewSec.bankDetails)],
          ["Issue Date", dateNF(viewSec.issueDate)], ["Expiry Date", dateNF(viewSec.expiryDate)], ["Status", s(viewSec.status)],
        ]} /></div>
      )}
    </Card>
  );
}

export const ORDER_STATUSES = ["In Progress", "Delivered", "Completed"];
export function orderStatusOf(o: Row): string {
  const st = s(o.status);
  if (ORDER_STATUSES.includes(st)) return st;
  if (st === "Completed") return "Completed";
  return "In Progress";
}
export function OrdersView({ data, canEdit, initialTender }: { data: State; canEdit: boolean; initialTender: number }) {
  const invalidate = useInvalidate();
  const tenders = asRows(data.tenders);
  const orders = asRows(data.orders);
  const amc = asRows(data.amc);
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState(0);
  const [viewId, setViewId] = useState(0);
  const [err, setErr] = useState("");
  const blank = { tenderId: initialTender || 0, orderNo: "", awardValue: 0, deliveryDate: "", status: "In Progress", warrantyEndDate: "" };
  const [form, setForm] = useState(blank);
  const saveMut = useMutation({
    mutationFn: async () => {
      if (editId > 0) {
        const o = orders.find((x) => n(x.id) === editId);
        return api.saveOrder({
          id: editId, orderNo: form.orderNo, awardValue: form.awardValue, status: form.status,
          estimatedCost: o ? n(o.estimatedCost) : 0, pbgAmount: o ? n(o.pbgAmount) : 0,
          retention: o ? n(o.retention) : 0, warrantyObligations: o ? s(o.warrantyObligations) : "",
          deliveryDate: form.deliveryDate, warrantyEndDate: form.warrantyEndDate,
          tdsDeducted: o ? n(o.tdsDeducted) : 0, outputGst: o ? n(o.outputGst) : 0,
          recoverableItc: o ? n(o.recoverableItc) : 0, nonRecoverableGst: o ? n(o.nonRecoverableGst) : 0,
        });
      }
      const costing = asRows(data.costings).find((c) => n(c.tenderId) === form.tenderId);
      const tender = tenders.find((t) => n(t.id) === form.tenderId);
      return api.convertToOrder({
        tenderId: form.tenderId, orderNo: form.orderNo, awardValue: form.awardValue,
        estimatedCost: costing ? Math.round(costingCalc(costing).totalCost) : 0,
        pbgAmount: tender ? n(tender.pbgAmount) : 0, retention: 0,
        warrantyObligations: tender ? s(tender.warrantyPeriod) : "",
        deliveryDate: form.deliveryDate, warrantyEndDate: form.warrantyEndDate,
      });
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditId(0); setForm(blank); },
    onError: (e) => setErr(errText(e, "Order save nahi hua. Agar is tender ka order pehle se hai to wahi edit karein.")),
  });
  const delMut = useMutation({ mutationFn: async (id: number) => api.deleteOrder({ id }), onSuccess: invalidate });
  const warrantyEnd = (o: Row): string => {
    if (s(o.warrantyEndDate)) return fmtDate(s(o.warrantyEndDate));
    const rec = amc.filter((a) => n(a.orderId) === n(o.id) && s(a.endDate)).sort((a, b2) => s(b2.endDate).localeCompare(s(a.endDate)))[0];
    return rec ? fmtDate(s(rec.endDate)) : s(o.warrantyObligations) || "Not Found";
  };
  const viewOrder = orders.find((o) => n(o.id) === viewId);
  return (
    <Card>
      <SectionTitle right={canEdit ? <AddButton label="Add Order" onClick={() => { setEditId(0); setForm(blank); setShowForm(!showForm); }} /> : undefined}>Orders &amp; Execution ({orders.length})</SectionTitle>
      {showForm && canEdit && (
        <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
          <SectionTitle>{editId > 0 ? "Edit Order" : "Add Order (Won Tender)"}</SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {editId === 0 && (
              <TenderPicker tenders={tenders.filter((t) => !orders.some((o) => n(o.tenderId) === n(t.id)))} value={form.tenderId} onChange={(v) => {
                const bid = asRows(data.bids).find((x) => n(x.tenderId) === v);
                setForm({ ...form, tenderId: v, awardValue: form.awardValue || (bid ? n(bid.awardValue) || n(bid.quotedExGst) : 0) });
              }} />
            )}
            <Field label="Order No."><input aria-label="Order number" {...FIELDS.saveOrder.orderNo} className={inputCls} value={form.orderNo} onChange={(e) => setForm({ ...form, orderNo: e.target.value })} placeholder="PO / Order number" /></Field>
            <NumField label="Order Value (₹)" value={form.awardValue} onChange={(v) => setForm({ ...form, awardValue: v })} />
            <Field label="Delivery Date"><input aria-label="Delivery date" type="date" className={inputCls} value={form.deliveryDate} onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })} /></Field>
            <Field label="Status">
              <select aria-label="Order status" className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {ORDER_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </Field>
            <Field label="Warranty / AMC End Date"><input aria-label="Warranty AMC end date" type="date" className={inputCls} value={form.warrantyEndDate} onChange={(e) => setForm({ ...form, warrantyEndDate: e.target.value })} /></Field>
          </div>
          {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={() => {
              if (editId === 0 && form.tenderId === 0) { setErr("Tender select karna zaroori hai."); return; }
              if (form.awardValue <= 0) { setErr("Order Value bharna zaroori hai."); return; }
              setErr(""); saveMut.mutate();
            }}>{saveMut.isPending ? "Saving…" : editId > 0 ? "Save Order" : "Add Order"}</button>
            <button type="button" className={btnGhost} onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}
      {orders.length === 0 ? <Empty text="Koi order nahi hai. Tender Won hone par Add Order se order banayein." /> : (
        <SimpleTable head={["Order No.", "Tender", "Order Value", "Delivery Date", "Status", "Received Amount", "Balance Amount", "Warranty / AMC End", "Actions"]}>
          {orders.map((o) => {
            const received = receivedFor(data, n(o.id));
            return (
              <tr key={n(o.id)} className="border-t border-[var(--border)]">
                <td className={`${tdCls} font-bold text-[var(--navy)]`}>{s(o.orderNo) || "—"}</td>
                <td className={tdCls}>{tenderLabel(data, o.tenderId)}</td>
                <td className={tdCls}>{inr(n(o.awardValue))}</td>
                <td className={tdCls}>{dateNF(o.deliveryDate)}</td>
                <td className={tdCls}><Badge text={orderStatusOf(o)} color={orderStatusOf(o) === "Completed" ? "var(--good)" : "var(--accent)"} /></td>
                <td className={tdCls}>{inr(received)}</td>
                <td className={`${tdCls} font-bold`}>{inr(Math.max(0, n(o.awardValue) - received))}</td>
                <td className={tdCls}>{warrantyEnd(o)}</td>
                <td className={tdCls}>
                  <RowActions name={`order ${s(o.orderNo) || tenderLabel(data, o.tenderId)}`} canEdit={canEdit}
                    onView={() => setViewId(viewId === n(o.id) ? 0 : n(o.id))}
                    onEdit={() => { setEditId(n(o.id)); setForm({ tenderId: n(o.tenderId), orderNo: s(o.orderNo), awardValue: n(o.awardValue), deliveryDate: s(o.deliveryDate), status: orderStatusOf(o), warrantyEndDate: s(o.warrantyEndDate) }); setShowForm(true); }}
                    onDelete={async () => { await delMut.mutateAsync(n(o.id)); }}
                    deleteWarning="Is order ke payments aur expenses bhi delete ho jayenge." />
                </td>
              </tr>
            );
          })}
        </SimpleTable>
      )}
      {viewOrder && (
        <div className="mt-4"><DetailGrid entries={[
          ["Order No.", s(viewOrder.orderNo) || "—"], ["Tender", tenderLabel(data, viewOrder.tenderId)],
          ["Order Value", inr(n(viewOrder.awardValue))], ["Delivery Date", dateNF(viewOrder.deliveryDate)],
          ["Status", orderStatusOf(viewOrder)], ["Received Amount", inr(receivedFor(data, n(viewOrder.id)))],
          ["Balance Amount", inr(Math.max(0, n(viewOrder.awardValue) - receivedFor(data, n(viewOrder.id))))],
          ["Warranty / AMC End", warrantyEnd(viewOrder)],
        ]} /></div>
      )}
    </Card>
  );
}

export const EXPENSE_CATEGORIES = [
  "Staff Salary", "Staff Advance", "Staff Travel / TA-DA", "Office Expense", "Rent",
  "Electricity", "Internet / Phone", "Fuel / Vehicle", "Bank Charges", "Tender / GeM Fee",
  "Material Purchase", "Labour", "Courier / Printing", "Food / Refreshment", "Other",
];
const STAFF_CATEGORIES = ["Staff Salary", "Staff Advance", "Staff Travel / TA-DA"];
const PAY_MODES = ["Cash", "UPI", "Bank Transfer", "Cheque", "NEFT", "RTGS", "DD"];

export function ExpensesView({ data, canEdit }: { data: State; canEdit: boolean; go?: (v: string) => void }) {
  const invalidate = useInvalidate();
  const orders = asRows(data.orders);
  const payments = asRows(data.payments);
  const expenses = asRows(data.expenses);
  const today = new Date().toISOString().slice(0, 10);
  const blank = { kind: "expense", orderId: 0, category: "Staff Salary", party: "", amount: 0, date: today, mode: "Cash", remarks: "" };
  const [showForm, setShowForm] = useState(false);
  const [editKey, setEditKey] = useState("");
  const [viewKey, setViewKey] = useState("");
  const [err, setErr] = useState("");
  const [form, setForm] = useState(blank);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [catFilter, setCatFilter] = useState("All");
  const [monthFilter, setMonthFilter] = useState("All");

  const orderLabel = (orderId: number) => {
    if (!orderId) return "General";
    const o = orders.find((x) => n(x.id) === orderId);
    return o ? `${s(o.orderNo) || "Order"} · ${tenderLabel(data, o.tenderId)}` : "General";
  };
  type Entry = { key: string; id: number; orderId: number; kind: string; type: string; category: string; party: string; amount: number; date: string; mode: string; remarks: string; raw: Row };
  const entries: Entry[] = [
    ...payments.map((p): Entry => ({
      key: `p-${n(p.id)}`, id: n(p.id), orderId: n(p.orderId),
      kind: s(p.kind) === "Payment" ? "received" : "invoice",
      type: s(p.kind) === "Payment" ? "Payment Received" : "Invoice Raised",
      category: "", party: s(p.receivedFrom) || s(p.refNo),
      amount: n(p.amount), date: s(p.payDate), mode: s(p.mode), remarks: s(p.remarks), raw: p,
    })),
    ...expenses.map((e): Entry => {
      const cat = s(e.category).trim();
      return {
        key: `e-${n(e.id)}`, id: n(e.id), orderId: n(e.orderId), kind: "expense", type: "Expense",
        category: !cat || cat === "General" ? "Other" : cat,
        party: s(e.paidTo), amount: n(e.amount), date: s(e.expenseDate), mode: s(e.mode),
        remarks: s(e.description), raw: e,
      };
    }),
  ].sort((a, b2) => b2.date.localeCompare(a.date) || b2.id - a.id);

  const months = [...new Set([today.slice(0, 7), ...entries.map((e) => e.date.slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m))])].sort().reverse();
  const monthLabel = (m: string) => {
    const d = new Date(`${m}-01T00:00:00`);
    return Number.isNaN(d.getTime()) ? m : d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  };
  const filterCats = [...new Set([...EXPENSE_CATEGORIES, ...entries.map((e) => e.category).filter(Boolean)])];
  const q = search.trim().toLowerCase();
  const filtered = entries.filter((e) =>
    (typeFilter === "All" || e.type === typeFilter) &&
    (catFilter === "All" || e.category === catFilter) &&
    (monthFilter === "All" || e.date.slice(0, 7) === monthFilter) &&
    (!q || [e.type, e.category, e.party, e.remarks, e.mode, orderLabel(e.orderId)].join(" ").toLowerCase().includes(q)),
  );
  const filtersActive = q !== "" || typeFilter !== "All" || catFilter !== "All" || monthFilter !== "All";
  const scope = filtersActive ? "Filtered entries" : "All entries";
  const totalReceived = filtered.filter((e) => e.kind === "received").reduce((a, e) => a + e.amount, 0);
  const totalExpense = filtered.filter((e) => e.kind === "expense").reduce((a, e) => a + e.amount, 0);
  const staffExpense = filtered.filter((e) => e.kind === "expense" && STAFF_CATEGORIES.includes(e.category)).reduce((a, e) => a + e.amount, 0);
  const thisMonthExpense = entries.filter((e) => e.kind === "expense" && e.date.slice(0, 7) === today.slice(0, 7)).reduce((a, e) => a + e.amount, 0);
  const paidToNames = [...new Set(expenses.map((e) => s(e.paidTo)).filter(Boolean))];
  const receivedFromNames = [...new Set(payments.map((p) => s(p.receivedFrom)).filter(Boolean))];

  const openForm = (kind: string) => {
    setEditKey(""); setErr("");
    setForm({ ...blank, kind, category: "Staff Salary", mode: kind === "expense" ? "Cash" : "Bank Transfer" });
    setShowForm(true);
  };
  useEffect(() => {
    const open = () => { if (canEdit) openForm("expense"); };
    try {
      if (sessionStorage.getItem("sac-open-manual-expense") === "1") { sessionStorage.removeItem("sac-open-manual-expense"); open(); }
    } catch { /* storage unavailable */ }
    window.addEventListener("sac-add-manual-expense", open);
    return () => window.removeEventListener("sac-add-manual-expense", open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const editing = entries.find((e) => e.key === editKey);
      if (form.kind === "expense") {
        return api.saveExpense({
          ...(editing && editing.kind === "expense" ? { id: editing.id } : {}),
          orderId: form.orderId, category: form.category, paidTo: form.party.trim(),
          description: form.remarks.trim(), amount: form.amount, expenseDate: form.date, mode: form.mode,
        });
      }
      return api.savePayment({
        ...(editing && editing.kind !== "expense" ? { id: editing.id } : {}),
        orderId: form.orderId, kind: form.kind === "invoice" ? "Invoice" : "Payment",
        receivedFrom: form.party.trim(),
        refNo: editing && editing.kind !== "expense" ? s(editing.raw.refNo) : "",
        amount: form.amount, payDate: form.date, remarks: form.remarks.trim(), mode: form.mode,
      });
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditKey(""); setForm(blank); setErr(""); },
    onError: (e) => setErr(errText(e, "Entry save nahi hui. Dobara try karein.")),
  });
  const submit = () => {
    if (!form.date) { setErr("Date bharna zaroori hai."); return; }
    if (form.kind === "expense" && !form.category) { setErr("Expense category select karna zaroori hai."); return; }
    if (!(form.amount > 0)) { setErr("Amount ₹0 se zyada bharna zaroori hai."); return; }
    setErr(""); saveMut.mutate();
  };
  const startEdit = (e: Entry) => {
    setEditKey(e.key); setErr("");
    setForm({
      kind: e.kind, orderId: e.orderId,
      category: e.category || "Other",
      party: e.kind === "expense" ? s(e.raw.paidTo) : s(e.raw.receivedFrom),
      amount: e.amount, date: e.date || today, mode: e.mode || "Cash", remarks: e.remarks,
    });
    setShowForm(true);
  };
  const exportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ["Date", "Type", "Category", "Paid To / Received From", "Tender / Order", "Amount (Rs)", "Mode", "Remarks"].join(","),
      ...filtered.map((e) => [fmtDate(e.date), e.type, e.category, e.party, orderLabel(e.orderId), String(e.kind === "expense" ? -e.amount : e.amount), e.mode, e.remarks].map(esc).join(",")),
    ];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "sac-payments-expenses.csv"; a.click();
    URL.revokeObjectURL(url);
  };
  const viewEntry = entries.find((e) => e.key === viewKey);
  const formTitle = editKey
    ? form.kind === "expense" ? "Edit Expense" : form.kind === "invoice" ? "Edit Invoice" : "Edit Payment Received"
    : form.kind === "expense" ? "Add Manual Expense" : "Add Payment Received";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Total Received" value={inr(totalReceived)} sub={scope} accent="var(--good)" />
        <Kpi label="Total Expense" value={inr(totalExpense)} sub={scope} accent="var(--bad)" />
        <Kpi label="Balance" value={inr(totalReceived - totalExpense)} sub="Received − Expense" accent={totalReceived - totalExpense >= 0 ? "var(--good)" : "var(--bad)"} />
        <Kpi label="This Month Expense" value={inr(thisMonthExpense)} sub={monthLabel(today.slice(0, 7))} accent="var(--warn)" />
        <Kpi label="Staff Expense" value={inr(staffExpense)} sub="Salary + Advance + Travel" accent="var(--accent-strong)" />
      </div>
      <Card>
        <SectionTitle right={canEdit ? (
          <span className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} aria-label="Add Payment Received" onClick={() => openForm("received")}><Plus size={16} strokeWidth={2.6} />Add Payment Received</button>
            <AddButton label="Add Manual Expense" onClick={() => openForm("expense")} />
          </span>
        ) : undefined}>Payments &amp; Expenses ({filtered.length}{filtersActive ? ` of ${entries.length}` : ""})</SectionTitle>
        <p className="-mt-2 mb-4 text-sm text-[var(--dim)]">Staff salary, advance, office aur roz ke kharche bina tender ke bhi add karein — tender/order link sirf jab kharcha usi kaam ka ho.</p>

        {showForm && canEdit && (
          <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
            <SectionTitle>{formTitle}</SectionTitle>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Date *"><input aria-label="Entry date" type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
              {form.kind === "expense" ? (
                <>
                  <Field label="Expense Category *">
                    <select aria-label="Expense category" className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                      {filterCats.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </Field>
                  <Field label="Paid To / Staff Name">
                    <input aria-label="Paid to staff name" {...FIELDS.saveExpense.paidTo} list="sac-paid-to-names" className={inputCls} placeholder="Jaise: Ramesh Kumar" value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value })} />
                    <datalist id="sac-paid-to-names">{paidToNames.map((nm) => <option key={nm} value={nm} />)}</datalist>
                  </Field>
                </>
              ) : (
                <Field label="Received From (Client / Department)">
                  <input aria-label="Received from" {...FIELDS.savePayment.receivedFrom} list="sac-received-from-names" className={inputCls} placeholder="Jaise: IOCL / Client name" value={form.party} onChange={(e) => setForm({ ...form, party: e.target.value })} />
                  <datalist id="sac-received-from-names">{receivedFromNames.map((nm) => <option key={nm} value={nm} />)}</datalist>
                </Field>
              )}
              <NumField label="Amount (₹) *" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
              <Field label="Payment Mode">
                <select aria-label="Payment mode" className={inputCls} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                  {PAY_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                  {form.mode && !PAY_MODES.includes(form.mode) && <option value={form.mode}>{form.mode}</option>}
                </select>
              </Field>
              <Field label="Tender / Order (optional)">
                <select aria-label="Linked tender order" className={inputCls} value={form.orderId || ""} onChange={(e) => setForm({ ...form, orderId: Number(e.target.value) })}>
                  <option value="">General — koi tender link nahi</option>
                  {orders.map((o) => <option key={n(o.id)} value={n(o.id)}>{orderLabel(n(o.id))}</option>)}
                </select>
              </Field>
              <Field label="Remarks"><input aria-label="Entry remarks" {...FIELDS.savePayment.remarks} className={inputCls} placeholder="Optional note" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
            </div>
            {form.kind === "received" && form.orderId > 0 && <p className="mt-3 text-xs font-medium text-[var(--dim)]">Order se link hai — order ka Received / Balance aur Dashboard ka Pending Payment automatic update hoga.</p>}
            {err && <p role="alert" className="mt-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={saveMut.isPending} onClick={submit}>{saveMut.isPending ? "Saving…" : editKey ? "Save Entry" : form.kind === "expense" ? "Add Expense" : "Add Payment"}</button>
              <button type="button" className={btnGhost} onClick={() => { setShowForm(false); setEditKey(""); setErr(""); }}>Cancel</button>
            </div>
          </div>
        )}

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Search"><input aria-label="Search payments and expenses" className={inputCls} placeholder="Naam, category, remarks…" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
          <Field label="Type">
            <select aria-label="Filter by type" className={inputCls} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="All">All</option><option value="Payment Received">Payment Received</option><option value="Expense">Expense</option><option value="Invoice Raised">Invoice Raised</option>
            </select>
          </Field>
          <Field label="Category">
            <select aria-label="Filter by category" className={inputCls} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="All">All Categories</option>
              {filterCats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Month">
            <select aria-label="Filter by month" className={inputCls} value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
              <option value="All">All Months</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </Field>
          <div className="flex items-end gap-2">
            <button type="button" className={btnGhost} aria-label="Export filtered list as CSV" disabled={filtered.length === 0} onClick={exportCsv}><Download size={15} />Export CSV</button>
            {filtersActive && <button type="button" className={btnGhost} aria-label="Clear filters" onClick={() => { setSearch(""); setTypeFilter("All"); setCatFilter("All"); setMonthFilter("All"); }}>Clear</button>}
          </div>
        </div>

        {filtered.length === 0 ? (
          <Empty text={entries.length === 0 ? "Abhi koi payment ya expense entry nahi hai. Upar se Add Manual Expense ya Add Payment Received karein." : "Is filter me koi entry nahi mili. Filter clear karke dekhein."} />
        ) : (
          <>
            <div className="hidden md:block">
              <SimpleTable head={["Date", "Type", "Category / Paid To – Received From", "Tender / Order", "Amount", "Mode", "Remarks", "Actions"]}>
                {filtered.map((e) => (
                  <tr key={e.key} className="border-t border-[var(--border)]">
                    <td className={`${tdCls} whitespace-nowrap`}>{fmtDate(e.date)}</td>
                    <td className={tdCls}><Badge text={e.type} color={e.kind === "received" ? "var(--good)" : e.kind === "expense" ? "var(--bad)" : "var(--accent)"} /></td>
                    <td className={tdCls}>
                      <span className="font-semibold">{e.kind === "expense" ? e.category : e.party || "—"}</span>
                      {e.kind === "expense" && e.party && <span className="block text-xs text-[var(--dim)]">Paid to: {e.party}</span>}
                    </td>
                    <td className={tdCls}>{orderLabel(e.orderId)}</td>
                    <td className={`${tdCls} font-bold whitespace-nowrap`} style={{ color: e.kind === "expense" ? "var(--bad)" : "var(--good)" }}>{e.kind === "expense" ? "− " : "+ "}{inr(e.amount)}</td>
                    <td className={tdCls}>{e.mode || "—"}</td>
                    <td className={tdCls}>{e.remarks || "—"}</td>
                    <td className={tdCls}>
                      <RowActions name={`${e.type} ${inr(e.amount)}`} canEdit={canEdit}
                        onView={() => setViewKey(viewKey === e.key ? "" : e.key)}
                        onEdit={() => startEdit(e)}
                        onDelete={async () => {
                          if (e.kind === "expense") await api.deleteExpense({ id: e.id });
                          else await api.deletePayment({ id: e.id });
                          invalidate();
                        }} />
                    </td>
                  </tr>
                ))}
              </SimpleTable>
            </div>
            <div className="space-y-3 md:hidden">
              {filtered.map((e) => (
                <div key={e.key} className="rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{e.kind === "expense" ? e.category : e.party || e.type}</p>
                      {e.kind === "expense" && e.party && <p className="text-xs text-[var(--dim)]">Paid to: {e.party}</p>}
                      <p className="mt-1 text-xs text-[var(--dim)]">{fmtDate(e.date)} · {orderLabel(e.orderId)}{e.mode ? ` · ${e.mode}` : ""}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-[17px] font-bold whitespace-nowrap" style={{ color: e.kind === "expense" ? "var(--bad)" : "var(--good)" }}>{e.kind === "expense" ? "− " : "+ "}{inr(e.amount)}</p>
                      <Badge text={e.type} color={e.kind === "received" ? "var(--good)" : e.kind === "expense" ? "var(--bad)" : "var(--accent)"} />
                    </div>
                  </div>
                  {e.remarks && <p className="mt-2 text-sm text-[var(--dim)]">{e.remarks}</p>}
                  <div className="mt-3">
                    <RowActions name={`${e.type} ${inr(e.amount)}`} canEdit={canEdit}
                      onView={() => setViewKey(viewKey === e.key ? "" : e.key)}
                      onEdit={() => startEdit(e)}
                      onDelete={async () => {
                        if (e.kind === "expense") await api.deleteExpense({ id: e.id });
                        else await api.deletePayment({ id: e.id });
                        invalidate();
                      }} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        {viewEntry && (
          <div className="mt-4"><DetailGrid entries={[
            ["Date", fmtDate(viewEntry.date)], ["Type", viewEntry.type],
            ["Category", viewEntry.category], [viewEntry.kind === "expense" ? "Paid To" : "Received From", viewEntry.party],
            ["Tender / Order", orderLabel(viewEntry.orderId)],
            ["Amount", `${viewEntry.kind === "expense" ? "− " : "+ "}${inr(viewEntry.amount)}`],
            ["Mode", viewEntry.mode], ["Remarks", viewEntry.remarks],
          ]} /></div>
        )}
      </Card>
    </div>
  );
}

export function SettingsView({ data, canEdit, currentRole }: { data: State; canEdit: boolean; currentRole: string }) {
  const invalidate = useInvalidate();
  const profile = (data.profile as unknown as Row | null) ?? {};
  const rules = (data.rules as unknown as Row | null) ?? {};
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [f, setF] = useState(() => ({
    name: s(profile.name), pan: s(profile.pan), gstin: s(profile.gstin),
    annualTurnover: n(profile.annualTurnover), certifications: s(profile.certifications),
    address: s(profile.address), phone: s(profile.phone), email: s(profile.email),
  }));
  const [r, setR] = useState(() => ({
    minTenderValue: n(rules.minTenderValue), minProfitMargin: n(rules.minProfitMargin),
    targetProfitMargin: n(rules.targetProfitMargin), preferredProfitMargin: n(rules.preferredProfitMargin) || 25,
    minNetProfit: n(rules.minNetProfit), workingCapital: n(rules.workingCapital),
    emdBudget: n(rules.emdBudget), bgLimit: n(rules.bgLimit),
    defaultGstRate: n(profile.defaultGstRate) || 18,
    defaultTransportPct: n(rules.defaultTransportPct), defaultInstallationPct: n(rules.defaultInstallationPct),
    defaultLabourPct: n(rules.defaultLabourPct), defaultOtherPct: n(rules.defaultOtherPct),
    defaultContingencyPct: n(rules.defaultContingencyPct),
  }));
  const profileMut = useMutation({
    mutationFn: async () => api.saveProfile({
      name: f.name.trim(), address: f.address, phone: f.phone, email: f.email,
      website: s(profile.website), gstin: f.gstin, pan: f.pan,
      msmeStatus: s(profile.msmeStatus), udyam: s(profile.udyam),
      annualTurnover: f.annualTurnover, yearsExperience: n(profile.yearsExperience),
      similarProjects: n(profile.similarProjects), certifications: f.certifications,
      oemAuthorizations: s(profile.oemAuthorizations),
      defaultGstRate: n(profile.defaultGstRate) || 18,
      notifyEmail: s(profile.notifyEmail), emailReminders: n(profile.emailReminders),
    }),
    onSuccess: () => { invalidate(); setMsg("Company Profile save ho gaya."); setErr(""); },
    onError: (e) => setErr(errText(e, "Profile save nahi hua.")),
  });
  const rulesMut = useMutation({
    mutationFn: async () => {
      await api.saveProfile({
        name: f.name.trim() || s(profile.name), address: f.address, phone: f.phone, email: f.email,
        website: s(profile.website), gstin: f.gstin, pan: f.pan,
        msmeStatus: s(profile.msmeStatus), udyam: s(profile.udyam),
        annualTurnover: f.annualTurnover, yearsExperience: n(profile.yearsExperience),
        similarProjects: n(profile.similarProjects), certifications: f.certifications,
        oemAuthorizations: s(profile.oemAuthorizations),
        defaultGstRate: r.defaultGstRate,
        notifyEmail: s(profile.notifyEmail), emailReminders: n(profile.emailReminders),
      });
      return api.saveBusinessRules({
      businessCategories: s(rules.businessCategories), productsServices: s(rules.productsServices),
      operatingLocations: s(rules.operatingLocations),
      minTenderValue: r.minTenderValue, maxTenderValue: n(rules.maxTenderValue),
      minNetProfit: r.minNetProfit, minProfitMargin: r.minProfitMargin,
      targetProfitMargin: r.targetProfitMargin, preferredProfitMargin: r.preferredProfitMargin,
      targetAnnualProfit: n(rules.targetAnnualProfit), maxCostOverrunPct: n(rules.maxCostOverrunPct) || 10,
      maxRiskLevel: s(rules.maxRiskLevel) || "Medium", maxProjectDurationMonths: n(rules.maxProjectDurationMonths),
      maxPaymentDelayDays: n(rules.maxPaymentDelayDays), preferredDepartments: s(rules.preferredDepartments),
      preferredCategories: s(rules.preferredCategories), preferredProjectTypes: s(rules.preferredProjectTypes),
      preferredPaymentTerms: s(rules.preferredPaymentTerms), workingCapital: r.workingCapital,
      bgLimit: r.bgLimit, emdBudget: r.emdBudget,
      manpowerCapacity: s(rules.manpowerCapacity), categoryRules: s(rules.categoryRules) || "[]",
      departmentMinimums: s(rules.departmentMinimums), rulesConfig: s(rules.rulesConfig) || "[]",
      defaultTransportPct: r.defaultTransportPct, defaultInstallationPct: r.defaultInstallationPct,
      defaultLabourPct: r.defaultLabourPct, defaultOtherPct: r.defaultOtherPct,
      defaultContingencyPct: r.defaultContingencyPct,
      });
    },
    onSuccess: () => { invalidate(); setMsg("Business Rules save ho gaye — Decision badge inhi rules se banta hai."); setErr(""); },
    onError: (e) => setErr(errText(e, "Business Rules save nahi hue. Ye sirf Super Admin badal sakta hai.")),
  });
  return (
    <div className="space-y-5">
      {msg && <p className="rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--navy)]">{msg}</p>}
      {err && <p role="alert" className="rounded-xl bg-[var(--bad-soft)] px-4 py-3 text-sm font-medium text-[var(--bad)]">{err}</p>}
      <Card>
        <SectionTitle>Company Profile</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Company Name *"><input aria-label="Company name" {...FIELDS.saveProfile.name} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="PAN"><input aria-label="Company PAN" {...FIELDS.saveProfile.pan} className={inputCls} value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value })} /></Field>
          <Field label="GSTIN"><input aria-label="Company GSTIN" {...FIELDS.saveProfile.gstin} className={inputCls} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value })} /></Field>
          <NumField label="Annual Turnover (₹)" value={f.annualTurnover} onChange={(v) => setF({ ...f, annualTurnover: v })} />
          <Field label="Certificates"><input aria-label="Certificates" {...FIELDS.saveProfile.certifications} className={inputCls} value={f.certifications} onChange={(e) => setF({ ...f, certifications: e.target.value })} placeholder="e.g. ISO 9001, ISO 27001" /></Field>
          <Field label="Address"><input aria-label="Company address" {...FIELDS.saveProfile.address} className={inputCls} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="Contact Phone"><input aria-label="Contact phone" {...FIELDS.saveProfile.phone} className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Contact Email"><input aria-label="Contact email" {...FIELDS.saveProfile.email} className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        </div>
        {canEdit && (
          <button type="button" className={`${btnPrimary} mt-4`} disabled={profileMut.isPending} onClick={() => {
            if (!f.name.trim()) { setErr("Company Name zaroori hai."); return; }
            setErr(""); setMsg(""); profileMut.mutate();
          }}>{profileMut.isPending ? "Saving…" : "Save Company Profile"}</button>
        )}
      </Card>
      <Card>
        <SectionTitle>Business Rules — Humare Rules, Hum Set Karenge</SectionTitle>
        <p className="mb-3 text-sm text-[var(--dim)]">Ye rules har tender ke <strong>Profit Dashboard</strong> par automatic lagte hain: kitna fayda hoga, bid price kitna rakhein, aur tender Recommended hai ya nahi. Values example defaults hain — apne hisab se badal kar save karein.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NumField label="Minimum Tender Value (₹)" value={r.minTenderValue} onChange={(v) => setR({ ...r, minTenderValue: v })} />
          <NumField label="Minimum Margin (%)" value={r.minProfitMargin} onChange={(v) => setR({ ...r, minProfitMargin: v })} />
          <NumField label="Target Margin (%)" value={r.targetProfitMargin} onChange={(v) => setR({ ...r, targetProfitMargin: v })} />
          <NumField label="Preferred Margin (%)" value={r.preferredProfitMargin} onChange={(v) => setR({ ...r, preferredProfitMargin: v })} />
          <NumField label="Minimum Net Profit (₹)" value={r.minNetProfit} onChange={(v) => setR({ ...r, minNetProfit: v })} />
          <NumField label="Working Capital (₹)" value={r.workingCapital} onChange={(v) => setR({ ...r, workingCapital: v })} />
          <NumField label="EMD Budget (₹)" value={r.emdBudget} onChange={(v) => setR({ ...r, emdBudget: v })} />
          <NumField label="BG Limit (₹)" value={r.bgLimit} onChange={(v) => setR({ ...r, bgLimit: v })} />
          <NumField label="Default GST (%)" value={r.defaultGstRate} onChange={(v) => setR({ ...r, defaultGstRate: v })} />
        </div>
        <h3 className="font-display mt-5 mb-2 text-sm font-bold text-[var(--navy)]">Costing Default % (Product Cost par — nayi costing ki starting values, har tender par badal sakte hain)</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NumField label="Default Transport (%)" value={r.defaultTransportPct} onChange={(v) => setR({ ...r, defaultTransportPct: v })} />
          <NumField label="Default Installation (%)" value={r.defaultInstallationPct} onChange={(v) => setR({ ...r, defaultInstallationPct: v })} />
          <NumField label="Default Labour (%)" value={r.defaultLabourPct} onChange={(v) => setR({ ...r, defaultLabourPct: v })} />
          <NumField label="Default Other Cost (%)" value={r.defaultOtherPct} onChange={(v) => setR({ ...r, defaultOtherPct: v })} />
          <NumField label="Default Contingency (%)" value={r.defaultContingencyPct} onChange={(v) => setR({ ...r, defaultContingencyPct: v })} />
        </div>
        <p className="mt-3 text-sm text-[var(--dim)]">In rules se har tender par Recommended / Needs Review / Not Recommended decision automatic banta hai. Rule fail hone par bhi tender auto-reject nahi hota — Profit Dashboard par override reason likh sakte hain.</p>
        {currentRole === "Super Admin" ? (
          <button type="button" className={`${btnPrimary} mt-4`} disabled={rulesMut.isPending} onClick={() => {
            if (r.minProfitMargin >= 100 || r.targetProfitMargin >= 100 || r.preferredProfitMargin >= 100) { setErr("Margin 100% se kam hona chahiye."); return; }
            if (!(r.minProfitMargin <= r.targetProfitMargin && r.targetProfitMargin <= r.preferredProfitMargin)) { setErr("Margin ka order sahi karein: Minimum ≤ Target ≤ Preferred hona chahiye."); return; }
            setErr(""); setMsg(""); rulesMut.mutate();
          }}>
            {rulesMut.isPending ? "Saving…" : "Save Business Rules"}
          </button>
        ) : <p className="mt-3 text-sm text-[var(--dim)]">Business Rules sirf Super Admin badal sakta hai.</p>}
      </Card>
    </div>
  );
}

/* ================= APP SHELL — SIMPLE LEFT-SIDE TABS =================
   Sirf kaam ke tabs: Dashboard, Tenders, BOQ & Costing, Documents, Bids,
   EMD & PBG, Orders & Execution, Payments & Expenses, Settings.
   Tender Detail Tenders se khulta hai. Baaki purane tabs active UI se
   hat gaye hain; unka data database me surakshit hai, delete nahi hua. */
const ROLE_EDIT: Record<string, boolean> = {
  "Super Admin": true, "Management": true, "Tender Manager": true, "Tender Executive": true, "Accounts / Finance": true, "Viewer": false,
};

interface TabDef { id: string; icon: LucideIcon; label: string; sub: string; group: string }
const TABS: TabDef[] = [
  { id: "home", icon: LayoutDashboard, label: "Dashboard", sub: "Tender upload, main numbers, upcoming deadlines aur recent tenders", group: "Tender" },
  { id: "tenders", icon: FileSearch, label: "Tenders", sub: "Har tender ek line me — value, EMD, deadline, status aur decision", group: "Tender" },
  { id: "boq", icon: Calculator, label: "BOQ & Costing", sub: "Item, qty, rate, amount automatic — saath me costing summary aur bid price", group: "Tender" },
  { id: "documents", icon: FolderArchive, label: "Documents", sub: "Tender aur company documents, required checklist ke saath", group: "Tender" },
  { id: "bids", icon: Gavel, label: "Bids", sub: "Bid price, submission date aur result (Won / Lost)", group: "Bidding ke Baad" },
  { id: "securities", icon: Landmark, label: "EMD & PBG", sub: "EMD, ePBG, BSD — amount, bank, expiry aur status", group: "Bidding ke Baad" },
  { id: "orders", icon: PackageCheck, label: "Orders & Execution", sub: "Order value, delivery, received aur balance amount automatic", group: "Bidding ke Baad" },
  { id: "expenses", icon: Wallet, label: "Payments & Expenses", sub: "Payment received aur kharcha — total aur balance automatic", group: "Bidding ke Baad" },
  { id: "settings", icon: Settings, label: "Settings", sub: "Company profile aur business rules", group: "System" },
];
const TAB_GROUPS = ["Tender", "Bidding ke Baad", "System"];

function TabHeading({ tab }: { tab: TabDef }) {
  const Icon = tab.icon;
  return (
    <div className="relative mb-5 overflow-hidden rounded-[22px] border border-[var(--border)] bg-[linear-gradient(120deg,var(--surface),var(--accent-soft))] px-5 py-4 shadow-[var(--shadow-card)] sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -top-10 right-6 h-28 w-28 rounded-full border-[14px] border-[var(--accent)]/10" />
      <div className="relative flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))] text-white shadow-[var(--shadow-btn)]">
          <Icon size={22} strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <p className="text-[10.5px] font-extrabold tracking-[0.16em] text-[var(--accent-strong)] uppercase">SAC India · {tab.group}</p>
          <h2 className="font-display text-[22px] leading-7 font-bold text-[var(--navy)]">{tab.label}</h2>
          <p className="mt-0.5 max-w-3xl text-[13px] leading-5 font-medium text-[var(--dim)]">{tab.sub}</p>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState("home");
  const [navOpen, setNavOpen] = useState(false);
  const [tenderId, setTenderId] = useState(0);
  const [profitId, setProfitId] = useState(0);
  const [detailFocusEdit, setDetailFocusEdit] = useState(false);
  const [moduleTender, setModuleTender] = useState(0);
  const [search, setSearch] = useState("");
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sac-nav-collapsed") === "1");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      if (e.key === "Escape") { setAddMenuOpen(false); setSearch(""); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const role = state.data?.role ?? "Viewer";
  const canEdit = ROLE_EDIT[role] ?? false;

  const data = state.data;
  const searchResults = useMemo(() => {
    if (!data || search.trim().length < 2) return [];
    const q = search.toLowerCase();
    return asRows(data.tenders).filter((t) => `${s(t.tenderNo)} ${s(t.title)} ${s(t.department)} ${s(t.buyer)}`.toLowerCase().includes(q)).slice(0, 6);
  }, [data, search]);

  const TAB_ALIAS: Record<string, string> = {
    upload: "home", calendar: "tenders", decision: "tenders", eligibility: "tenders",
    compliance: "documents", vendors: "boq", tasks: "tenders", costing: "boq",
    results: "bids", execution: "orders", amc: "orders", finance: "expenses",
    reports: "home", assistant: "home", users: "settings",
  };
  function go(v: string) {
    setTenderId(0);
    setProfitId(0);
    setNavOpen(false);
    setTab(TAB_ALIAS[v] ?? v);
    window.scrollTo({ top: 0 });
  }
  function openTender(id: number) { setDetailFocusEdit(false); setProfitId(0); setTenderId(id); window.scrollTo({ top: 0 }); }
  function openProfit(id: number) { setTenderId(0); setProfitId(id); window.scrollTo({ top: 0 }); }
  function openTenderEdit(id: number) { setDetailFocusEdit(true); setTenderId(id); window.scrollTo({ top: 0 }); }
  function goModule(v: string, id: number) { setModuleTender(id); setTenderId(0); setProfitId(0); setTab(TAB_ALIAS[v] ?? v); setNavOpen(false); window.scrollTo({ top: 0 }); }
  const activeTab = TABS.find((t) => t.id === tab) ?? TABS[0]!;
  const navCounts: Record<string, number> = data ? {
    tenders: asRows(data.tenders).length,
    boq: asRows(data.boqItems).length,
    documents: asRows(data.documents).length,
    bids: asRows(data.bids).length,
    securities: asRows(data.securities).length,
    orders: asRows(data.orders).length,
    expenses: asRows(data.payments).length + asRows(data.expenses).length,
  } : {};
  const alertCount = data
    ? asRows(data.tenders).filter((x) => { const d = daysUntil(s(x.deadline)); return d !== null && d >= 0 && d <= 3 && !["Won", "Lost", "Cancelled", "Completed"].includes(s(x.status)); }).length
    : 0;

  /* All module tabs together in one vertical rail on the left side. The
     same element renders in the desktop sidebar and in the phone drawer. */
  const renderSideNav = (mini: boolean) => (
    <nav aria-label="Modules" role="tablist" aria-orientation="vertical" className={`flex min-h-full flex-col ${mini ? "p-2" : "p-3.5"}`}>
      <div className={`mb-2 flex items-center gap-3 border-b border-[var(--border)] px-1.5 pt-1 pb-4 ${mini ? "justify-center px-0" : ""}`}>
        <span aria-hidden="true" className="font-display relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,var(--accent),var(--navy2))] text-[13px] font-extrabold tracking-tight text-white shadow-[var(--shadow-btn)]">
          SAC
          <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-white bg-[var(--gold)]" />
        </span>
        {!mini && (
          <span className="min-w-0">
            <span className="font-display block truncate text-[16px] leading-5 font-bold text-[var(--navy)]">SAC INDIA</span>
            <span className="block truncate text-[10px] leading-4 font-semibold tracking-tight text-[var(--dim)]">Tender Management ERP · Jaipur</span>
          </span>
        )}
      </div>
      {TAB_GROUPS.map((g) => (
        <div key={g} className="mb-1">
          {mini
            ? <div aria-hidden="true" className="mx-auto my-2.5 h-px w-7 bg-[var(--border-strong)]" />
            : <p className="px-2.5 pt-3 pb-1.5 text-[10.5px] font-extrabold tracking-[0.16em] text-[var(--dim)] uppercase">{g}</p>}
          <div className="flex flex-col gap-1">
            {TABS.filter((x) => x.group === g).map((x) => {
              const Icon = x.icon;
              const active = tenderId === 0 && profitId === 0 && tab === x.id;
              const count = navCounts[x.id] ?? 0;
              return (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={x.label}
                  title={mini ? x.label : undefined}
                  onClick={() => go(x.id)}
                  className={`group flex w-full items-center gap-2.5 rounded-xl text-left text-[13.5px] font-bold transition duration-150 ${mini ? "justify-center px-0 py-2" : "px-2.5 py-[7px]"} ${
                    active
                      ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))] text-white shadow-[var(--shadow-btn)]"
                      : "text-[var(--navy)] hover:translate-x-0.5 hover:bg-[var(--surface)] hover:text-[var(--accent-strong)] hover:shadow-[var(--shadow-card)]"
                  }`}
                >
                  <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${active ? "bg-white/20 text-white" : "bg-[var(--accent-soft)] text-[var(--accent-strong)] group-hover:bg-[var(--surface3)]"}`}>
                    <Icon size={15} strokeWidth={2.3} />
                  </span>
                  {!mini && <span className="min-w-0 flex-1 truncate">{x.label}</span>}
                  {!mini && count > 0 && (
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold [font-variant-numeric:tabular-nums] ${active ? "bg-white/25 text-white" : "bg-[var(--surface3)] text-[var(--accent-strong)]"}`}>{count}</span>
                  )}
                  {mini && count > 0 && <span aria-hidden="true" className="absolute hidden" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!mini && (
        <div className="mt-auto rounded-2xl border border-[var(--border)] bg-[linear-gradient(160deg,var(--surface),var(--accent-soft))] p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.1em] text-[var(--navy)] uppercase"><ShieldCheck size={14} className="text-[var(--accent-strong)]" /> Secure Automation Consultants</p>
          <p className="mt-1 text-[11px] leading-4 font-medium text-[var(--dim)]">Government tenders · GeM bidding · Profitability — since 2010, Jaipur.</p>
        </div>
      )}
    </nav>
  );

  return (
    <div className="min-h-screen text-[var(--text)] lg:flex">
      <aside className={`no-print sac-glass sticky top-0 hidden h-screen shrink-0 overflow-y-auto border-r border-[var(--border)] shadow-[8px_0_30px_-18px_rgb(15_61_34/0.35)] transition-[width] duration-200 lg:block ${collapsed ? "w-[76px]" : "w-[268px]"}`}>
        {renderSideNav(collapsed)}
      </aside>
      {navOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-[rgb(15_61_34/0.45)] backdrop-blur-sm" onClick={() => setNavOpen(false)} />
          <aside className="sac-animate-in absolute inset-y-0 left-0 w-72 max-w-[84vw] overflow-y-auto border-r border-[var(--border)] bg-[linear-gradient(180deg,#ffffff,var(--surface2))] shadow-[var(--shadow-pop)]">
            <div className="flex items-center justify-end px-2 pt-2">
              <button type="button" aria-label="Close menu" className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--navy)] transition hover:bg-[var(--surface)]" onClick={() => setNavOpen(false)}>
                <X size={18} />
              </button>
            </div>
            {renderSideNav(false)}
          </aside>
        </div>
      )}
      <div className="min-w-0 flex-1">
      <header className="no-print sac-glass sticky top-0 z-20 border-b border-[var(--border)] shadow-[0_10px_30px_-22px_rgb(15_61_34/0.45)] pt-safe">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2.5 px-4 py-3 sm:px-6">
          <button type="button" aria-label="Open menu" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--navy)] shadow-[var(--shadow-card)] transition hover:border-[var(--accent)] hover:text-[var(--accent-strong)] lg:hidden" onClick={() => setNavOpen(true)}>
            <Menu size={20} />
          </button>
          <button type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--navy)] shadow-[var(--shadow-card)] transition hover:border-[var(--accent)] hover:text-[var(--accent-strong)] lg:inline-flex" onClick={() => { const v = !collapsed; setCollapsed(v); localStorage.setItem("sac-nav-collapsed", v ? "1" : "0"); }}>
            {collapsed ? <ChevronsRight size={19} /> : <ChevronsLeft size={19} />}
          </button>
          <div className="relative min-w-48 flex-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--accent-strong)]" />
            <input ref={searchRef} aria-label="Global search tenders" className={`${inputCls} rounded-full pr-16 pl-10 shadow-[var(--shadow-card)]`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tenders by ID, title, department, buyer…" />
            <kbd aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--dim)] sm:block">Ctrl K</kbd>
            {searchResults.length > 0 && (
              <div className="sac-animate-in absolute right-0 left-0 z-30 mt-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-pop)]">
                {searchResults.map((t) => (
                  <button key={n(t.id)} type="button" className="block w-full rounded-xl px-3.5 py-2.5 text-left text-sm transition hover:bg-[var(--accent-soft)]" onClick={() => { openTender(n(t.id)); setSearch(""); }}>
                    <strong className="text-[var(--navy)]">{s(t.tenderNo)}</strong> — {s(t.title)} <span className="text-xs text-[var(--dim)]">({s(t.status)})</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" aria-label={alertCount > 0 ? `${alertCount} tenders closing in 3 days — open tenders` : "No closing deadlines — open tenders"} title="3 din me band hone wale tenders" className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--navy)] shadow-[var(--shadow-card)] transition hover:border-[var(--accent)] hover:text-[var(--accent-strong)]" onClick={() => go("tenders")}>
            <Bell size={19} />
            {alertCount > 0 && <span className="sac-alert-dot absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--bad)] px-1 text-[10px] font-extrabold text-white">{alertCount > 99 ? "99+" : alertCount}</span>}
          </button>
          {canEdit && (
            <span className="relative">
              <button type="button" className={btnPrimary} aria-label="Add new record" aria-haspopup="menu" aria-expanded={addMenuOpen} onClick={() => setAddMenuOpen(!addMenuOpen)}>
                <Plus size={16} strokeWidth={2.6} />Add
              </button>
              {addMenuOpen && (
                <span className="sac-animate-in absolute right-0 z-30 mt-2 block max-h-[70vh] w-64 overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-pop)]" role="menu" aria-label="Add new record menu">
                  {([
                    ["Add Tender (manual, bina PDF)", () => { requestAddTender(); go("tenders"); }],
                    ["Add BOQ Item / Costing", () => go("boq")],
                    ["Add Document", () => go("documents")],
                    ["Add Bid", () => go("bids")],
                    ["Add EMD / ePBG / BSD", () => go("securities")],
                    ["Add Order", () => go("orders")],
                    ["Add Manual Expense (Staff / Office)", () => { try { sessionStorage.setItem("sac-open-manual-expense", "1"); } catch { /* ignore */ } go("expenses"); window.setTimeout(() => window.dispatchEvent(new Event("sac-add-manual-expense")), 60); }],
                    ["Add Payment Received", () => go("expenses")],
                  ] as [string, () => void][]).map(([label, fn]) => (
                    <button key={label} type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--text)] transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent-strong)]" onClick={() => { setAddMenuOpen(false); fn(); }}>
                      <Plus size={14} className="shrink-0 text-[var(--accent-strong)]" />{label}
                    </button>
                  ))}
                </span>
              )}
            </span>
          )}
          <label className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pr-1.5 pl-1 shadow-[var(--shadow-card)] text-[11px] font-extrabold tracking-[0.1em] text-[var(--dim)] uppercase">
            <span aria-hidden="true" className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--navy2))] text-[11px] font-extrabold text-white">{role.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
            <span className="hidden sm:inline">Role</span>
<span className="px-1 py-1 text-sm font-bold normal-case tracking-normal text-[var(--navy)]">{role}</span>
          </label>
          {!canEdit && <Badge text="Read-only" color="var(--warn)" />}
        </div>
        <div className="border-t border-[var(--border)] bg-[linear-gradient(90deg,var(--surface2),transparent)]">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
            <span className="text-[11px] font-extrabold tracking-[0.12em] text-[var(--dim)] uppercase">SAC India</span>
            <ChevronRight size={13} className="text-[var(--dim)]" aria-hidden="true" />
            <span className="text-[11px] font-extrabold tracking-[0.12em] text-[var(--dim)] uppercase">{tenderId > 0 ? "Tenders" : activeTab.group}</span>
            <ChevronRight size={13} className="text-[var(--dim)]" aria-hidden="true" />
            <h1 className="font-display text-[15px] font-bold text-[var(--navy)]">
              {profitId > 0 ? "Tender Profit Dashboard" : tenderId > 0 ? "Tender Profile" : activeTab.label}
            </h1>
            <span className="ml-auto hidden items-center gap-2 text-[11px] font-bold text-[var(--dim)] md:inline-flex">
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1">{fmtDate(new Date().toISOString().slice(0, 10))}</span>
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1">₹ INR</span>
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1">Asia/Kolkata</span>
            </span>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1600px] px-4 py-5 pb-10 sm:px-6 sm:py-6">
        {state.isPending && (
          <div role="status" aria-label="Loading SAC India Tender ERP" className="space-y-4">
            <div className="sac-skeleton h-36 w-full" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="sac-skeleton h-28" />)}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="sac-skeleton h-56" /><div className="sac-skeleton h-56" />
            </div>
            <p className="text-center text-sm font-semibold text-[var(--dim)]">Loading SAC India Tender ERP…</p>
          </div>
        )}
        {state.error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-5 py-4 text-sm font-medium text-[var(--bad)] shadow-[var(--shadow-card)]">
            <AlertTriangle size={18} className="shrink-0" />
            <span className="min-w-0 flex-1">Could not load ERP data. {state.error instanceof Error ? state.error.message : ""} Aapka saved data safe hai — bas dobara try kijiye.</span>
            <button type="button" className={btnPrimary} onClick={() => void state.refetch()}><RefreshCw size={15} /> Retry</button>
          </div>
        )}
        {data && (
          profitId > 0 ? (
            <div key={`profit-${profitId}`} className="sac-animate-in">
              <ProfitDashboard data={data} id={profitId} canEdit={canEdit} back={() => setProfitId(0)} openTender={openTender} />
            </div>
          ) : tenderId > 0 ? (
            <div key={`tender-${tenderId}`} className="sac-animate-in">
              <TenderDetail data={data} id={tenderId} canEdit={canEdit} focusEdit={detailFocusEdit} back={() => setTenderId(0)} goModule={goModule} openProfit={openProfit} />
            </div>
          ) : (
            <div key={tab} role="tabpanel" aria-label={activeTab.label} className="sac-animate-in">
              {tab !== "home" && <TabHeading tab={activeTab} />}
              {tab === "home" && <HomeView data={data} canEdit={canEdit} go={go} openTender={openTender} openTenderEdit={openTenderEdit} openProfit={openProfit} />}
              {tab === "tenders" && <TendersView data={data} canEdit={canEdit} openTender={openTender} openTenderEdit={openTenderEdit} openProfit={openProfit} />}
              {tab === "boq" && <BoqView key={`boq-${moduleTender}`} data={data} canEdit={canEdit} initialTender={moduleTender} />}
              {tab === "documents" && <DocumentsView key={`documents-${moduleTender}`} data={data} canEdit={canEdit} initialTender={moduleTender} />}
              {tab === "bids" && <BidsView key={`bids-${moduleTender}`} data={data} canEdit={canEdit} initialTender={moduleTender} />}
              {tab === "securities" && <SecuritiesView key={`securities-${moduleTender}`} data={data} canEdit={canEdit} initialTender={moduleTender} />}
              {tab === "orders" && <OrdersView key={`orders-${moduleTender}`} data={data} canEdit={canEdit} initialTender={moduleTender} />}
              {tab === "expenses" && <ExpensesView data={data} canEdit={canEdit} go={go} />}
              {tab === "settings" && <SettingsView data={data} canEdit={canEdit} currentRole={role} />}
            </div>
          )
        )}
        <footer className="no-print mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4 text-[11px] font-semibold text-[var(--dim)]">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} className="text-[var(--accent-strong)]" /> SAC INDIA — Secure Automation Consultants, Jaipur</span>
          <span>Government tenders · GeM bidding (manual submission) · ₹ INR · DD-MM-YYYY · Asia/Kolkata</span>
        </footer>
      </main>
      </div>
    </div>
  );
}

/* ================= BUSINESS RULES & DECISION ENGINE ================= */
export interface RuleDef { key: string; label: string; importance: string; active: boolean; overrideAllowed: boolean }
export const RULE_DEFS: [string, string][] = [
  ["minValue", "Minimum Tender Value"], ["minMargin", "Minimum Profit Margin"], ["minNetProfit", "Minimum Net Profit"],
  ["turnover", "Minimum Turnover Eligibility"], ["experience", "Minimum Work Experience"], ["similar", "Similar Project Experience"],
  ["certifications", "Required Certifications"], ["emd", "EMD Affordability"], ["pbg", "PBG Affordability"],
  ["workingCapital", "Working Capital Availability"], ["paymentTerms", "Payment Terms"], ["duration", "Project Duration"],
  ["location", "Delivery Location"], ["technical", "Technical Capability"], ["manpower", "Manpower Availability"],
  ["warranty", "Warranty Obligations"], ["penalty", "Penalty / LD"], ["risk", "Risk Assessment"],
];
export function ruleConfig(rules: Row | null): RuleDef[] {
  let saved: Row[] = [];
  try { saved = JSON.parse(s(rules?.rulesConfig) || "[]") as Row[]; } catch { saved = []; }
  return RULE_DEFS.map(([key, label]) => {
    const sv = saved.find((x) => s(x.key) === key);
    return { key, label, importance: sv ? s(sv.importance) || "High" : "High", active: sv ? sv.active !== 0 && sv.active !== false : true, overrideAllowed: sv ? sv.overrideAllowed !== 0 && sv.overrideAllowed !== false : true };
  });
}
export interface CatRule { category: string; minValue: number; minMargin: number }
export function categoryRules(rules: Row | null): CatRule[] {
  try { return (JSON.parse(s(rules?.categoryRules) || "[]") as Row[]).map((c) => ({ category: s(c.category), minValue: n(c.minValue), minMargin: n(c.minMargin) })); } catch { return []; }
}
export function matchCategoryRule(tender: Row, rules: Row | null): CatRule | null {
  const text = `${s(tender.category)} ${s(tender.productCategory)} ${s(tender.title)}`.toLowerCase();
  for (const cr of categoryRules(rules)) {
    const key = cr.category.toLowerCase();
    if (key.includes("cctv") && (text.includes("surveillance") || text.includes("cctv") || text.includes("camera"))) return cr;
    if (key.includes("access") && text.includes("access")) return cr;
    if (key.includes("fire") && text.includes("fire")) return cr;
    if (key.includes("network") && (text.includes("network") || text.includes("wi-fi") || text.includes("wifi") || text.includes("it "))) return cr;
    if (key.includes("automation") && (text.includes("automation") || text.includes("building management") || text.includes("bms"))) return cr;
  }
  return null;
}
export function effectiveMinValue(tender: Row, rules: Row | null): { value: number; source: string } {
  const cr = matchCategoryRule(tender, rules);
  let best = n(rules?.minTenderValue);
  let source = "SAC global minimum";
  if (cr && cr.minValue > 0) { best = cr.minValue; source = `category rule: ${cr.category}`; }
  const deptLines = s(rules?.departmentMinimums).split("\n");
  for (const line of deptLines) {
    const [dept, val] = line.split("|").map((x) => x.trim());
    if (dept && val && s(tender.department).toLowerCase().includes(dept.toLowerCase())) {
      const v = Number(val.replace(/[^0-9.]/g, ""));
      if (Number.isFinite(v) && v > 0) { best = v; source = `department rule: ${dept}`; }
    }
  }
  return { value: best, source };
}

export interface RuleResult { key: string; label: string; status: "Pass" | "Fail" | "Warning" | "Not Evaluated" | "Inactive"; detail: string; importance: string }
export interface DecisionResult {
  results: RuleResult[]; recommendation: string; reasons: string[];
  score: number; scoreParts: { label: string; got: number; max: number; why: string }[];
  capacity: { emd: number; advancePurchase: number; operatingOutlay: number; peak: number; available: number; gap: number; feasible: boolean; pbgNeeded: number; bgAvailable: number };
  profitCompare: { revenue: number; direct: number; indirect: number; netProfit: number; margin: number; minRequired: number; targetProfit: number; diffFromTarget: number; breakEven: number } | null;
  belowMinValue: boolean;
}
export function evaluateDecision(tender: Row, data: State, opts: { advancePct: number; collectionDays: number }): DecisionResult {
  const rules = (data.rules as unknown as Row | null) ?? null;
  const profile = (data.profile as unknown as Row | null) ?? null;
  const cfg = new Map(ruleConfig(rules).map((r) => [r.key, r]));
  const costings = asRows(data.costings);
  const costing = costings.find((c) => n(c.tenderId) === n(tender.id));
  const calcBase = costing ? costingCalc(costing) : null;
  const extraSite = asRows((data as unknown as Row).siteCosts).filter((x) => n(x.tenderId) === n(tender.id)).reduce((a, x) => a + n(x.amount), 0);
  const calc = calcBase && costing ? {
    ...calcBase,
    direct: calcBase.direct + extraSite,
    totalCost: calcBase.totalCost + extraSite,
    netProfit: n(costing.sellingExGst) - (calcBase.totalCost + extraSite),
    margin: n(costing.sellingExGst) > 0 ? ((n(costing.sellingExGst) - (calcBase.totalCost + extraSite)) / n(costing.sellingExGst)) * 100 : 0,
    markup: calcBase.totalCost + extraSite > 0 ? ((n(costing.sellingExGst) - (calcBase.totalCost + extraSite)) / (calcBase.totalCost + extraSite)) * 100 : 0,
  } : null;
  const btD = blockedTotals(data);
  const blockedEmd = btD.emd;
  const blockedPbg = btD.pbg;
  const emdAvailable = Math.max(0, n(rules?.emdBudget) - blockedEmd);
  const bgAvailable = Math.max(0, n(rules?.bgLimit) - blockedPbg);
  const elig = eligibilityChecks(tender, profile);
  const minVal = effectiveMinValue(tender, rules);
  const cr = matchCategoryRule(tender, rules);
  const minMargin = cr && cr.minMargin > 0 ? cr.minMargin : n(rules?.minProfitMargin);
  const R: RuleResult[] = [];
  const push = (key: string, status: RuleResult["status"], detail: string) => {
    const c = cfg.get(key);
    R.push({ key, label: c?.label ?? key, status: c && !c.active ? "Inactive" : status, detail, importance: c?.importance ?? "High" });
  };
  const belowMinValue = minVal.value > 0 && n(tender.estValue) > 0 && n(tender.estValue) < minVal.value;
  push("minValue", minVal.value === 0 ? "Not Evaluated" : n(tender.estValue) === 0 ? "Not Evaluated" : belowMinValue ? "Fail" : "Pass",
    minVal.value === 0 ? "No minimum tender value configured." : n(tender.estValue) === 0 ? `Estimated tender value is not stated in this document (Not Found) — GeM bid documents normally do not print one. SAC's minimum is ${inr(minVal.value)}, so this rule cannot be checked until the value is known. It is NOT treated as below-minimum and NOT invented.` :
    belowMinValue ? `Tender value ${inr(n(tender.estValue))} is below the SAC minimum ${inr(minVal.value)} (${minVal.source}) by ${inr(minVal.value - n(tender.estValue))}. This tender does not meet SAC India's minimum tender value criteria.` :
    `Tender value ${inr(n(tender.estValue))} meets the SAC minimum ${inr(minVal.value)} (${minVal.source}).`);
  if (n(rules?.maxTenderValue) > 0 && n(tender.estValue) > n(rules?.maxTenderValue)) R[R.length - 1] = { ...R[R.length - 1] as RuleResult, status: "Warning", detail: `${(R[R.length - 1] as RuleResult).detail} Note: it also exceeds the configured maximum tender value ${inr(n(rules?.maxTenderValue))}.` };
  push("minMargin", !calc ? "Not Evaluated" : calc.margin >= minMargin ? "Pass" : "Fail",
    !calc ? "No costing saved for this tender yet — margin cannot be verified." : `Expected margin ${calc.margin.toFixed(1)}% vs minimum required ${minMargin}%${cr ? ` (category rule: ${cr.category})` : ""}.`);
  push("minNetProfit", !calc ? "Not Evaluated" : calc.netProfit >= n(rules?.minNetProfit) ? "Pass" : "Fail",
    !calc ? "No costing saved yet." : `Expected net profit ${inr(calc.netProfit)} vs minimum required ${inr(n(rules?.minNetProfit))}.`);
  const turnoverCheck = elig.checks.find((c) => c.label === "Annual Turnover");
  push("turnover", !turnoverCheck ? "Not Evaluated" : turnoverCheck.verdict === "Pass" ? "Pass" : turnoverCheck.verdict === "Fail" ? "Fail" : "Warning",
    !turnoverCheck ? "Tender states no minimum turnover requirement." : `Tender requires ${turnoverCheck.requirement}; SAC profile turnover: ${turnoverCheck.companyValue}.`);
  const expCheck = elig.checks.find((c) => c.label === "Years of Experience");
  push("experience", !expCheck ? "Not Evaluated" : expCheck.verdict === "Pass" ? "Pass" : expCheck.verdict === "Fail" ? "Fail" : "Warning",
    !expCheck ? "Tender states no experience requirement." : `Tender requires ${expCheck.requirement}; SAC profile: ${expCheck.companyValue}.`);
  const simCheck = elig.checks.find((c) => c.label === "Similar Work Experience");
  push("similar", !simCheck ? "Not Evaluated" : n(profile?.similarProjects) > 0 ? "Warning" : "Warning",
    !simCheck ? "Tender states no similar-work requirement." : `Tender requires: ${simCheck.requirement}. SAC profile records ${n(profile?.similarProjects)} similar project(s) — documentary proof needs manual verification.`);
  const certCheck = elig.checks.find((c) => c.label === "Required Certifications");
  push("certifications", !certCheck ? "Not Evaluated" : certCheck.verdict === "Pass" ? "Pass" : "Warning",
    !certCheck ? "Tender states no specific certifications." : `Tender requires: ${certCheck.requirement}. SAC profile certifications: ${certCheck.companyValue}.`);
  push("emd", n(tender.emdAmount) === 0 ? "Not Evaluated" : n(rules?.emdBudget) === 0 ? "Not Evaluated" : n(tender.emdAmount) <= emdAvailable ? "Pass" : "Fail",
    n(tender.emdAmount) === 0 ? "No EMD amount recorded on the tender." : n(rules?.emdBudget) === 0 ? `EMD required ${inr(n(tender.emdAmount))}, but no EMD budget is configured in Settings.` : `EMD required ${inr(n(tender.emdAmount))}; available EMD budget ${inr(emdAvailable)} (budget ${inr(n(rules?.emdBudget))} − blocked ${inr(blockedEmd)}).`);
  push("pbg", n(tender.pbgAmount) === 0 ? "Not Evaluated" : n(rules?.bgLimit) === 0 ? "Not Evaluated" : n(tender.pbgAmount) <= bgAvailable ? "Pass" : "Fail",
    n(tender.pbgAmount) === 0 ? "No PBG amount recorded on the tender." : n(rules?.bgLimit) === 0 ? `PBG required ${inr(n(tender.pbgAmount))}, but no bank guarantee limit is configured in Settings.` : `PBG required ${inr(n(tender.pbgAmount))}; available BG limit ${inr(bgAvailable)} (limit ${inr(n(rules?.bgLimit))} − blocked ${inr(blockedPbg)}).`);
  const material = costing ? n(costing.material) : 0;
  const advancePurchase = material * (opts.advancePct / 100);
  const operatingOutlay = calc ? Math.max(0, calc.totalCost - material) * Math.min(opts.collectionDays, 90) / 90 : 0;
  const peak = n(tender.emdAmount) + advancePurchase + operatingOutlay;
  const available = n(rules?.workingCapital);
  const gap = Math.max(0, peak - available);
  push("workingCapital", !calc ? "Not Evaluated" : available === 0 ? "Not Evaluated" : gap === 0 ? "Pass" : "Fail",
    !calc ? "No costing saved yet — capital requirement cannot be computed." : available === 0 ? `Peak cash requirement estimated at ${inr(peak)}, but available working capital is not configured in Settings.` : gap === 0 ? `Peak cash requirement ${inr(peak)} is within available working capital ${inr(available)}.` : `Peak cash requirement ${inr(peak)} exceeds available working capital ${inr(available)} — funding gap ${inr(gap)}.`);
  const delayMatch = s(tender.paymentTerms).match(/(\d{2,3})\s*days/i);
  push("paymentTerms", !s(tender.paymentTerms) ? "Not Evaluated" : delayMatch && n(rules?.maxPaymentDelayDays) > 0 ? (Number(delayMatch[1]) <= n(rules?.maxPaymentDelayDays) ? "Pass" : "Fail") : "Warning",
    !s(tender.paymentTerms) ? "Payment terms are not recorded on the tender." : `Tender payment terms: "${s(tender.paymentTerms).slice(0, 120)}"${n(rules?.maxPaymentDelayDays) > 0 ? ` Configured maximum acceptable payment delay: ${n(rules?.maxPaymentDelayDays)} days.` : ""}`);
  push("duration", "Not Evaluated", n(rules?.maxProjectDurationMonths) > 0 ? `Configured maximum project duration is ${n(rules?.maxProjectDurationMonths)} months, but this tender's duration is not recorded — verify from the tender document.` : "No maximum duration configured and tender duration not recorded.");
  const locText = `${s(tender.deliveryLocation)} ${s(tender.location)}`.toLowerCase();
  const ops = s(rules?.operatingLocations).toLowerCase();
  push("location", !locText.trim() ? "Not Evaluated" : ops && (ops.includes("pan-india") || ops.split(",").some((o) => o.trim() && locText.includes(o.trim()))) ? "Pass" : "Warning",
    !locText.trim() ? "Delivery location not recorded." : `Delivery location: ${s(tender.deliveryLocation) || s(tender.location)}. SAC operating locations: ${s(rules?.operatingLocations) || "not configured"}.`);
  const catText = `${s(tender.category)} ${s(rules?.businessCategories)}`.toLowerCase();
  push("technical", !s(tender.category) ? "Not Evaluated" : s(rules?.businessCategories).toLowerCase().includes(s(tender.category).toLowerCase()) || catText.includes("other") ? "Pass" : "Warning",
    !s(tender.category) ? "Tender category not recorded." : `Tender category "${s(tender.category)}" ${s(rules?.businessCategories).toLowerCase().includes(s(tender.category).toLowerCase()) ? "is one of SAC's configured business categories." : "is not listed in SAC's configured business categories — verify technical capability manually."}`);
  push("manpower", s(rules?.manpowerCapacity) ? "Warning" : "Not Evaluated",
    s(rules?.manpowerCapacity) ? `SAC manpower capacity on record: ${s(rules?.manpowerCapacity)}. Project-specific manpower need is not quantified in the tender record — verify before bidding.` : "Manpower capacity is not configured in Settings.");
  push("warranty", s(tender.warrantyPeriod) ? "Warning" : "Not Evaluated",
    s(tender.warrantyPeriod) ? `Warranty obligation stated: ${s(tender.warrantyPeriod)}${s(tender.amcRequirements) ? `; AMC: ${s(tender.amcRequirements)}` : ""}. Warranty/AMC provision is included in costing: ${costing ? inr(n(costing.warrantyProv) + n(costing.amcProv)) : "no costing yet"}.` : "No warranty period recorded on the tender.");
  push("penalty", s(tender.liquidatedDamages) || s(tender.deliveryPenalty) ? "Warning" : "Not Evaluated",
    s(tender.liquidatedDamages) || s(tender.deliveryPenalty) ? `LD: ${s(tender.liquidatedDamages) || "—"}; Delivery penalty: ${s(tender.deliveryPenalty) || "—"}. Maximum acceptable risk level configured: ${s(rules?.maxRiskLevel) || "Medium"}.` : "No LD / penalty clause recorded on the tender.");
  push("risk", s(tender.risks) ? "Warning" : "Not Evaluated",
    s(tender.risks) ? `Risks identified in the tender document: ${s(tender.risks).slice(0, 200)}` : "No risks recorded from the tender document — run AI extraction or review the document manually.");

  const active = R.filter((r) => r.status !== "Inactive");
  const fails = active.filter((r) => r.status === "Fail");
  const hardFails = fails.filter((r) => ["minValue", "minMargin", "minNetProfit", "emd", "pbg", "workingCapital", "turnover", "experience"].includes(r.key));
  const eligHardFail = elig.checks.some((c) => c.verdict === "Fail");
  const profitCompare = calc ? {
    revenue: n(costing?.sellingExGst), direct: calc.direct, indirect: calc.indirect, netProfit: calc.netProfit, margin: calc.margin,
    minRequired: n(rules?.minNetProfit), targetProfit: n(costing?.sellingExGst) * (n(rules?.targetProfitMargin) / 100),
    diffFromTarget: calc.netProfit - n(costing?.sellingExGst) * (n(rules?.targetProfitMargin) / 100), breakEven: calc.totalCost,
  } : null;
  let recommendation: string;
  if (eligHardFail) recommendation = "NOT ELIGIBLE";
  else if (hardFails.length > 0) recommendation = "NOT RECOMMENDED";
  else if (!calc || fails.length > 0 || active.some((r) => r.status === "Warning") || (calc && calc.margin < n(rules?.targetProfitMargin))) recommendation = "NEEDS MANAGEMENT REVIEW";
  else if (calc && calc.margin >= n(rules?.preferredProfitMargin) && calc.netProfit >= 2 * n(rules?.minNetProfit)) recommendation = "HIGH PRIORITY – STRONGLY RECOMMENDED";
  else recommendation = "RECOMMENDED";
  const reasons: string[] = [];
  if (n(tender.estValue) === 0) reasons.push(`Estimated tender value is not stated in this document (Not Found), so the minimum-value rule (SAC minimum ${inr(minVal.value)}) cannot be checked — verify the value before approving participation. The value has not been invented.`);
  if (belowMinValue) reasons.push(`Tender value ${inr(n(tender.estValue))} is ${inr(minVal.value - n(tender.estValue))} below SAC's minimum ${inr(minVal.value)} — marked Not Recommended (Super Admin may override with a recorded reason).`);
  if (calc) reasons.push(`Expected revenue ${inr(n(costing?.sellingExGst))} (excl. GST), estimated cost ${inr(calc.totalCost)}, expected net profit ${inr(calc.netProfit)} at ${calc.margin.toFixed(1)}% margin vs minimum ${minMargin}% / target ${n(rules?.targetProfitMargin)}% / preferred ${n(rules?.preferredProfitMargin)}%.`);
  if (!calc) reasons.push("No costing has been saved for this tender, so profitability cannot be verified — complete costing before any approval.");
  if (gap > 0) reasons.push(`Working capital warning: peak cash requirement ${inr(peak)} exceeds available working capital ${inr(available)} by ${inr(gap)}.`);
  if (eligHardFail) reasons.push(`Eligibility: ${elig.checks.filter((c) => c.verdict === "Fail").map((c) => c.label).join(", ")} not satisfied against SAC's saved profile.`);
  else reasons.push(`Eligibility: ${elig.pct}% of verifiable requirements passed (${elig.verdict}).`);
  const days = daysUntil(s(tender.deadline));
  const scoreParts: DecisionResult["scoreParts"] = [
    { label: "Tender Value", max: 15, got: minVal.value > 0 && n(tender.estValue) > 0 ? Math.round(Math.min(n(tender.estValue) / (minVal.value * 3), 1) * 15) : 0, why: n(tender.estValue) === 0 ? `Estimated value not stated in the document — the value component cannot be scored (minimum ${inr(minVal.value)})` : `Value ${inr(n(tender.estValue))} vs minimum ${inr(minVal.value)} (full marks at 3× minimum — value alone never dominates)` },
    { label: "Expected Net Profit", max: 20, got: calc ? Math.round(Math.min(Math.max(calc.netProfit, 0) / Math.max(n(rules?.minNetProfit) * 3, 1), 1) * 20) : 0, why: calc ? `Net profit ${inr(calc.netProfit)} vs minimum ${inr(n(rules?.minNetProfit))}` : "No costing yet" },
    { label: "Profit Margin", max: 20, got: calc ? Math.round(Math.min(Math.max(calc.margin, 0) / Math.max(n(rules?.preferredProfitMargin), 1), 1) * 20) : 0, why: calc ? `Margin ${calc.margin.toFixed(1)}% vs preferred ${n(rules?.preferredProfitMargin)}%` : "No costing yet" },
    { label: "Eligibility Strength", max: 15, got: Math.round((elig.pct / 100) * 15), why: `${elig.pct}% of verifiable eligibility requirements passed` },
    { label: "Technical Capability", max: 10, got: R.find((r) => r.key === "technical")?.status === "Pass" ? 10 : R.find((r) => r.key === "technical")?.status === "Warning" ? 5 : 0, why: R.find((r) => r.key === "technical")?.detail ?? "" },
    { label: "Financial Feasibility", max: 10, got: !calc || available === 0 ? 0 : gap === 0 ? 10 : 0, why: available === 0 ? "Working capital not configured" : gap === 0 ? `Peak need ${inr(peak)} within available ${inr(available)}` : `Funding gap ${inr(gap)}` },
    { label: "Payment Terms", max: 5, got: R.find((r) => r.key === "paymentTerms")?.status === "Pass" ? 5 : R.find((r) => r.key === "paymentTerms")?.status === "Warning" ? 2 : 0, why: R.find((r) => r.key === "paymentTerms")?.detail ?? "" },
    { label: "Execution Risk", max: 5, got: s(tender.risks) ? 2 : 4, why: s(tender.risks) ? "Risks recorded in the tender document — provision required" : "No specific risks recorded" },
    { label: "Deadline Availability", max: 5, got: days === null ? 0 : days >= 14 ? 5 : days >= 7 ? 3 : days >= 0 ? 1 : 0, why: days === null ? "No deadline recorded" : `${days} day(s) to bid deadline` },
  ];
  const score = scoreParts.reduce((a, p) => a + p.got, 0);
  return {
    results: R, recommendation, reasons, score, scoreParts,
    capacity: { emd: n(tender.emdAmount), advancePurchase, operatingOutlay, peak, available, gap, feasible: gap === 0 && available > 0, pbgNeeded: n(tender.pbgAmount), bgAvailable },
    profitCompare, belowMinValue,
  };
}
