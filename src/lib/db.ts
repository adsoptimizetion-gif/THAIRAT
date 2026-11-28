import { neon } from "@neondatabase/serverless";

type SqlClient = ReturnType<typeof neon>;
let client: SqlClient | undefined;

function getSql(): SqlClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Missing DATABASE_URL environment variable");
  if (!client) client = neon(connectionString);
  return client;
}

// Defer Neon initialization until a request executes SQL so Preview builds do not
// require production database credentials just to compile route handlers.
export const sql: SqlClient = new Proxy((() => undefined) as unknown as SqlClient, {
  apply(_target, _thisArg, args) {
    return Reflect.apply(getSql(), undefined, args);
  },
});
