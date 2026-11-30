cd C:\Users\GM_Pa\Desktop\RepairOps\repairops

@"
import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) {
  throw new Error("Missing DATABASE_URL environment variable");
}

export const sql = neon(process.env.DATABASE_URL);
"@ | Set-Content -Path "src\lib\db.ts" -Encoding utf8

Remove-Item -Recurse -Force .next -ErrorAction SilentlyContinue
npm run build