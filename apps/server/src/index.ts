import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { buildApp } from "./app.js";
import { applyDueWalletChanges } from "./companies/wallet.js";
import { pendencyDeadlineAlerts } from "./sales/service.js";
import { staleTicketAlerts } from "./tickets/service.js";
import { refillActiveCampaigns } from "./campaigns/service.js";
import { enqueueLeads, enqueueRecontacts } from "./dialer/service.js";

const config = loadConfig();
const { db } = createDb(config.DATABASE_URL);
const app = buildApp({ db, encryptionKey: config.ENCRYPTION_KEY, logger: true });
await app.listen({ port: config.PORT, host: "0.0.0.0" });

// Transferências de carteira agendadas para o início de um ciclo: aplicam-se sozinhas.
// Avisos de prazo das pendências (no sino): véspera e dia ao comercial; fora de prazo ao Administrador.
const tick = () => {
  applyDueWalletChanges(db).then((n) => n && app.log.info(`Carteira: ${n} transferência(s) aplicada(s)`)).catch((e) => app.log.error(e));
  pendencyDeadlineAlerts(db).catch((e) => app.log.error(e));
  // Solicitações sem movimento há N dias úteis: aviso ao responsável e ao Administrador (uma vez por paragem).
  staleTicketAlerts(db).catch((e) => app.log.error(e));
  // Empresas novas (de qualquer origem, incluindo as já carregadas) entram sozinhas nas campanhas ativas onde encaixam.
  enqueueRecontacts(db).then((n) => n && app.log.info(`Recontactos: ${n} empresa(s) na fila`)).catch((e) => app.log.error(e));
  enqueueLeads(db).then((n) => n && app.log.info(`Leads novos: ${n} empresa(s) no Ligar`)).catch((e) => app.log.error(e));
  refillActiveCampaigns(db).then((n) => n && app.log.info(`Campanhas: ${n} empresa(s) acrescentada(s)`)).catch((e) => app.log.error(e));
};
tick();
setInterval(tick, 10 * 60_000);
