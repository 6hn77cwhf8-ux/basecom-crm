import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client.js";

/** Prepara a base de dados de testes uma única vez, antes de todos os ficheiros (evita corridas). */
export default async function setup() {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const { db, pool } = createDb(url);
  await migrate(db, { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname });
  // Administrador fixo (o mais antigo): as campanhas automáticas (Leads novos, Recontactos) ficam em nome dele e não
  // de um administrador de teste que o ficheiro apaga no fim (dava erro de chave estrangeira, conforme a ordem dos testes).
  await db.execute(sql`insert into users (name, email, role, password_hash, must_change_password, created_at)
    values ('Administrador dos testes', 'admin-testes@basecom.invalid', 'admin', 'x', false, '2000-01-01')
    on conflict (email) do nothing`);
  await pool.end();
}
