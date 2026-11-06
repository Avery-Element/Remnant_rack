// Turns rows from the Daily Program Cutlist "Current" tab into the list of programs that have run.
// Pure functions (no Deno / network) so they can be unit-tested with Node.
//
// Current tab (row 1 headers):  A date · B Prgmr · C Qty to Run · D Qty Ran · E Complete or Not ·
//                               F FILE NAME · G NOTES · H MATERIAL · I Thickness
// A remnant's Source Program is the FILE NAME. The program has run when Qty Ran holds a number > 0.

export const COLS = { date: 0, programmer: 1, qtyToRun: 2, qtyRan: 3, complete: 4, fileName: 5, notes: 6, material: 7, thickness: 8 };

// Hand-typed cells: "26", " 1 ", "`2", "1.5". Blank or non-numeric → null.
export function parseQty(cell: unknown): number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return cell;
  const cleaned = String(cell).replace(/[^0-9.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export type CutlistRow = { fileName: string; qtyToRun: number | null; qtyRan: number | null; sheetRow: number };

export function rowsToPrograms(rows: unknown[][], firstRow = 2): CutlistRow[] {
  const out: CutlistRow[] = [];
  rows.forEach((row, i) => {
    const fileName = String(row[COLS.fileName] ?? '').trim();
    if (!fileName) return;
    out.push({ fileName, qtyToRun: parseQty(row[COLS.qtyToRun]), qtyRan: parseQty(row[COLS.qtyRan]), sheetRow: firstRow + i });
  });
  return out;
}

// FILE NAMEs with a Qty Ran > 0 — what rem_apply_cutlist() matches Source Program against
export function programsThatRan(rows: unknown[][]): string[] {
  return [...new Set(rowsToPrograms(rows).filter(r => (r.qtyRan ?? 0) > 0).map(r => r.fileName))];
}
