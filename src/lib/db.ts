cd C:\Users\GM_Pa\Desktop\RepairOps\repairops
New-Item -ItemType Directory -Force -Path src\lib | Out-Null
Set-Content -Path src\lib\db.ts -Encoding ASCII -Value @(
  'import { neon } from "@neondatabase/serverless";',
  'if (!process.env.DATABASE_URL) { throw new Error("Missing DATABASE_URL"); }',
  'export const sql = neon(process.env.DATABASE_URL);'
)
git add -f src/lib/db.ts
git ls-files src/lib