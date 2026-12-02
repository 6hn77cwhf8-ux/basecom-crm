import { and, asc, eq, sql } from "drizzle-orm";
import { orderPhones } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { companyContacts } from "../db/schema.js";
import { getSetting } from "../settings.js";

/** «Telemóveis primeiro» (02 dez), configurável em Configurações › Tentativas; ligado por omissão. */
export async function mobileFirst(db: Db) {
  return (await getSetting(db, "catalogs")).attempts.mobileFirst !== false;
}

/** Números válidos de uma empresa pela ordem em que se marcam (telemóveis primeiro, se a regra estiver ligada). */
export async function phonesToDial(db: Db, companyId: string) {
  const list = await db.select().from(companyContacts)
    .where(and(eq(companyContacts.companyId, companyId), eq(companyContacts.kind, "phone"), eq(companyContacts.status, "valid")))
    .orderBy(sql`${companyContacts.isPrimary} desc`, asc(companyContacts.createdAt));
  return orderPhones(list, await mobileFirst(db));
}
