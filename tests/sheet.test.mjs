// Unit test for supabase/functions/sync-cutlist/sheet.ts against rows shaped like the real Current tab.
//   npm run test:sheet   (strips the TS types so Node can run it)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { makeChecker } from './db/helpers.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ts = fs.readFileSync(path.join(HERE, '../supabase/functions/sync-cutlist/sheet.ts'), 'utf8')
  .replace(/^export type .*$/m, '').replace(/: unknown\[\]\[\]/g, '').replace(/: unknown\)/g, ')').replace(/\): number \| null/g, ')')
  .replace(/\): CutlistRow\[\]/g, ')').replace(/\): string\[\]/g, ')').replace(/const out: CutlistRow\[\]/g, 'const out');
const mod = await import('data:text/javascript;base64,' + Buffer.from(ts).toString('base64'));
const { ok, done } = makeChecker();
const rows = [
  ["10/27","Tyler","1","","","43168 Noce A1","","L12- Noce","3/4\""],
  ["11/5","Bryan","26","26","","43280","","L04- Modern Oak","1_1/8\""],
  ["11/6","Bryan","2","2","","43614 WS1","","L04- Modern Oak","1_1/8\""],
  ["11/6","Bryan","3","`1","","43614 WS2","","L04- Modern Oak","1_1/8\""],
  ["11/6","Bryan","1","0","","43614 WS3","","L04- Modern Oak","1_1/8\""],
  ["11/6","Bryan","1"," 1 ","","  43572 Top ","79x61 REM","L04- Modern Oak","1_1/8\""],
  ["", "", "", "", "", "", "", "", ""],
  ["11/9","Bryan","1","1"],
];
const ran = mod.programsThatRan(rows);
ok(JSON.stringify(ran) === JSON.stringify(["43280", "43614 WS1", "43614 WS2", "43572 Top"]), 'FILE NAMEs with Qty Ran > 0 (trimmed; backtick and spaces tolerated; 0 and blank skipped)', ran);
ok(mod.parseQty('`1') === 1 && mod.parseQty('') === null && mod.parseQty(' 2 ') === 2, 'parseQty');
done();
