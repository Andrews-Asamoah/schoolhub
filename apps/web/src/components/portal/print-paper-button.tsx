import { useState } from "react";
import { Printer } from "lucide-react";

type Paper = "a4" | "80" | "58";
const KEY = "schoolhub.receipt-paper";

/** Thermal layout: one narrow black-and-white column. */
function thermalCss(width: "80" | "58") {
  const doc = "html[data-paper] .finance-document-print";
  return `${doc}{box-sizing:border-box;width:${width}mm!important;max-width:${width}mm!important;margin:0!important;padding:3mm ${width === "80" ? 4 : 5}mm!important;border:0!important;border-radius:0!important;font-size:${width === "80" ? 9 : 8}pt;line-height:1.3}
${doc} *{color:#000!important;background:transparent!important;box-shadow:none!important;font-size:inherit!important;letter-spacing:0!important;min-width:0!important;overflow-wrap:anywhere}
${doc} :is(div,section){display:block!important;margin:0!important;padding:1mm 0!important;text-align:left!important;border-radius:0!important}
${doc} h2{font-size:1.25em!important}${doc} img{display:block;width:12mm!important;height:12mm!important;filter:grayscale(1)}
${doc} table{width:100%!important;table-layout:fixed;border-collapse:collapse}${doc} :is(th,td){padding:1mm .5mm!important;border-bottom:1px dashed #000!important}
${doc} :is(th,td):last-child:not(:first-child){text-align:right!important}
${doc} button{display:none!important}`;
}

function print(paper: Paper) {
  const target = document.querySelector<HTMLElement>(".finance-document-print");
  if (paper === "a4" || !target) return window.print();
  const style = document.createElement("style");
  style.textContent = thermalCss(paper);
  document.head.append(style);
  document.documentElement.dataset.paper = paper;
  // A roll has no page length, so size the page to the document to avoid blank feed or a second slip.
  const height = Math.ceil((target.scrollHeight * 25.4) / 96) + 6;
  style.textContent += `@media print{@page{size:${paper}mm ${height}mm;margin:0}}`;
  const reset = () => { style.remove(); delete document.documentElement.dataset.paper; };
  window.addEventListener("afterprint", reset, { once: true });
  window.print();
}

/** Print button with a paper choice that is remembered on this computer. */
export function PrintPaperButton({ className }: { className?: string }) {
  const [paper, setPaper] = useState<Paper>(() => {
    try { return (localStorage.getItem(KEY) as Paper | null) ?? "a4"; } catch { return "a4"; }
  });
  return (
    <div className="payment-receipt-actions flex items-center gap-2">
      <select aria-label="Printer paper" className="rounded-lg border border-border bg-background px-2 py-2 text-sm" value={paper}
        onChange={(event) => {
          const next = event.target.value as Paper;
          setPaper(next);
          try { localStorage.setItem(KEY, next); } catch { /* not remembered */ }
        }}>
        <option value="a4">A4 printer</option><option value="80">80 mm receipt</option><option value="58">58 mm receipt</option>
      </select>
      <button type="button" className={className} onClick={() => print(paper)}><Printer className="size-4" /> Print / Save PDF</button>
    </div>
  );
}
