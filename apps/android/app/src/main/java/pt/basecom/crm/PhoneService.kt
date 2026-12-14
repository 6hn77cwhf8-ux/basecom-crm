package pt.basecom.crm

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.CallLog
import android.view.KeyEvent
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.Executors

/**
 * Trabalha em segundo plano (com uma notificação fixa, como o Android exige):
 * 1. pergunta ao CRM se há uma chamada para fazer e marca-a;
 * 2. quando a chamada acaba, lê a duração no registo de chamadas e informa o CRM (duração > 0 = atendida);
 * 3. nas chamadas recebidas, informa o CRM do número (o CRM mostra «Chamada a entrar» com a ficha) e quando é atendida;
 * 4. no fim de cada chamada, lê no registo as que entraram e não foram atendidas entretanto (chamada em espera);
 * 5. Mute e Desligar pedidos no CRM.
 */
class PhoneService : Service() {
    companion object {
        private const val CHANNEL = "basecom"
        fun start(ctx: Context) {
            val i = Intent(ctx, PhoneService::class.java)
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
        }
        /** As autorizações sem as quais o telemóvel não consegue ligar (as outras — SMS, notificações, atender — são extra). */
        val ESSENTIAL = arrayOf(Manifest.permission.CALL_PHONE, Manifest.permission.READ_PHONE_STATE)
        fun missingEssential(ctx: Context) = ESSENTIAL.filter { ctx.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        /**
         * 14/12/2026: arranca a ligação ao CRM sempre que a app abre (antes só arrancava no ecrã de emparelhamento e só com
         * todas as autorizações dadas — num OPPO com o SMS recusado ficava parada e as chamadas do CRM não chegavam).
         */
        /** 14/12/2026: chamada marcada pela própria app (Agenda): o serviço acompanha-a e avisa o CRM quando acaba. */
        fun track(ctx: Context, callId: String) {
            if (callId.isBlank()) return
            val i = Intent(ctx, PhoneService::class.java).setAction("track").putExtra("callId", callId)
            try { if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i) } catch (_: Exception) {}
        }
        fun ensure(ctx: Context) {
            if (Api(ctx).token != null && missingEssential(ctx).isEmpty()) try { start(ctx) } catch (_: Exception) {}
        }
    }

    private lateinit var api: Api
    private val events = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var running = false

    // Chamada pedida pelo CRM em curso.
    @Volatile private var outCallId: String? = null
    @Volatile private var outOffhook = false
    @Volatile private var outPlacedAt = 0L
    // Chamada recebida em curso.
    @Volatile private var inId: String? = null
    @Volatile private var inNumber: String? = null
    @Volatile private var inRinging = false
    @Volatile private var inAnswered = false
    // A recebida tocou com outra chamada já em curso (chamada em espera): voltar a «em chamada» não quer dizer atendida.
    @Volatile private var inWhileBusy = false
    // Início da chamada em curso (para ler as não atendidas que entraram durante ela).
    @Volatile private var busySince = 0L

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
            @Suppress("DEPRECATION")
            val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
            onState(state, number)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        api = Api(this)
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Ligação ao CRM", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this))
            .setContentTitle("BASECOM ligado ao CRM")
            .setContentText("As chamadas pedidas no CRM são marcadas neste telemóvel.")
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setColor(0xFFFF5A00.toInt())
            .setContentIntent(open)
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(1, n)
        val filter = IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(stateReceiver, filter, Context.RECEIVER_EXPORTED) else registerReceiver(stateReceiver, filter)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "track") intent.getStringExtra("callId")?.let { id ->
            outCallId = id; outOffhook = false; outPlacedAt = System.currentTimeMillis()
            main.postDelayed({ if (outCallId == id && !outOffhook) finishOutgoing(0) }, 60_000)
        }
        if (!running && api.token != null) {
            running = true
            Thread({ loop() }, "basecom-crm").start()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        try { unregisterReceiver(stateReceiver) } catch (_: Exception) {}
        super.onDestroy()
    }

    /** Versão nova da app: aviso uma vez por versão (tocar abre a transferência). Vê de 6 em 6 horas. */
    private var lastUpdateCheck = 0L
    private fun checkUpdate() {
        if (System.currentTimeMillis() - lastUpdateCheck < 6 * 3_600_000L) return
        lastUpdateCheck = System.currentTimeMillis()
        val v = api.latestVersion() ?: return
        val installed = if (Build.VERSION.SDK_INT >= 28) packageManager.getPackageInfo(packageName, 0).longVersionCode else @Suppress("DEPRECATION") packageManager.getPackageInfo(packageName, 0).versionCode.toLong()
        val prefs = getSharedPreferences("basecom", MODE_PRIVATE)
        if (v.first <= installed || prefs.getLong("updateNotified", 0) == v.first) return
        prefs.edit().putLong("updateNotified", v.first).apply()
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel("update", "Atualizações da app", NotificationManager.IMPORTANCE_DEFAULT))
        val pi = PendingIntent.getActivity(this, 7, Intent(Intent.ACTION_VIEW, Uri.parse(api.apkUrl)), PendingIntent.FLAG_IMMUTABLE)
        val n = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "update") else @Suppress("DEPRECATION") Notification.Builder(this))
            .setContentTitle("Nova versão da app BASECOM (${v.second})")
            .setContentText("Toque para descarregar e instalar.")
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setColor(0xFFFF5A00.toInt())
            .setContentIntent(pi).setAutoCancel(true).build()
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) nm.notify(7, n)
    }

    /** Agenda (09/12/2026): de 15 em 15 min vai buscar a Agenda ao CRM e volta a pôr os alarmes das reuniões. */
    private var lastAgenda = 0L
    private fun refreshAgenda() {
        if (System.currentTimeMillis() - lastAgenda < 15 * 60_000L) return
        lastAgenda = System.currentTimeMillis()
        try { Agenda.refresh(this) } catch (_: Exception) {}
    }

    /** Ciclo principal: espera por pedidos do CRM; em falha de rede, volta a tentar com pausa crescente. */
    private fun loop() {
        var backoff = 2_000L
        while (running && api.token != null) {
            try {
                checkUpdate()
                refreshAgenda()
                val cmd = api.next()
                backoff = 2_000L
                if (cmd != null) main.post {
                    when (cmd.optString("kind")) {
                        "hangup" -> hangUp()
                        "answer" -> answer(cmd.optString("id"))
                        "mute" -> mute(cmd.optString("text") == "1")
                        "sms" -> sendSms(cmd.optString("id"), cmd.getString("number"), cmd.optString("text"))
                        else -> dial(cmd.getString("number"), cmd.optString("callId").ifBlank { null })
                    }
                }
            } catch (e: Api.HttpError) {
                if (e.status == 401) { api.token = null; running = false; stopSelf(); return }
                Thread.sleep(backoff); backoff = (backoff * 2).coerceAtMost(30_000)
            } catch (_: Exception) {
                Thread.sleep(backoff); backoff = (backoff * 2).coerceAtMost(30_000)
            }
        }
    }

    /**
     * SMS pedida no CRM (20 nov): com autorização, o telemóvel envia sozinho e informa o CRM («enviada» ou «falhou»).
     * Sem autorização, abre a mensagem como antes (o comercial carrega em enviar).
     */
    private fun sendSms(commandId: String, number: String, text: String) {
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            openSms(number, text); report(commandId, "opened", null); return
        }
        try {
            val sms = if (Build.VERSION.SDK_INT >= 31) getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault()
            val parts = sms.divideMessage(text)
            sms.sendMultipartTextMessage(number, null, parts, null, null)
            report(commandId, "sent", null)
        } catch (e: Exception) {
            report(commandId, "failed", e.message ?: e.javaClass.simpleName)
        }
    }

    private fun report(commandId: String, result: String, error: String?) {
        if (commandId.isBlank()) return
        events.execute {
            try { api.event(JSONObject().put("type", "sms_result").put("commandId", commandId).put("result", result).apply { if (error != null) put("error", error) }) } catch (_: Exception) {}
        }
    }

    /**
     * SMS pedida no CRM: abre a app de mensagens com o número e o texto (o comercial carrega em enviar).
     * Como o Android não deixa abrir ecrãs a partir de segundo plano, aparece também um aviso: tocar nele abre a mensagem.
     */
    private fun openSms(number: String, text: String) {
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$number")).putExtra("sms_body", text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { startActivity(intent) } catch (_: Exception) {}
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel("sms", "SMS do CRM", NotificationManager.IMPORTANCE_HIGH))
        val pi = PendingIntent.getActivity(this, number.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "sms") else @Suppress("DEPRECATION") Notification.Builder(this))
            .setContentTitle("SMS para $number")
            .setContentText("Toque para abrir a mensagem e enviar.")
            .setSmallIcon(android.R.drawable.sym_action_chat)
            .setColor(0xFFFF5A00.toInt())
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build()
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) nm.notify(number.hashCode(), n)
    }

    private fun dial(number: String, callId: String?) {
        if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) return
        outCallId = callId; outOffhook = false; outPlacedAt = System.currentTimeMillis()
        try {
            getSystemService(TelecomManager::class.java).placeCall(Uri.fromParts("tel", number, null), Bundle())
        } catch (_: Exception) {
            startActivity(Intent(Intent.ACTION_CALL, Uri.fromParts("tel", number, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        // Se a chamada nunca chegar a começar (sem rede, cancelada), fecha-a ao fim de 60 s.
        main.postDelayed({ if (outCallId == callId && !outOffhook) finishOutgoing(0) }, 60_000)
    }

    /** «Desligar» no CRM: termina a chamada em curso (precisa da autorização de atender/terminar chamadas). */
    @Suppress("DEPRECATION")
    private fun hangUp() {
        if (checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) != PackageManager.PERMISSION_GRANTED) return
        try { getSystemService(TelecomManager::class.java).endCall() } catch (_: Exception) {}
    }

    /**
     * «Atender» no CRM (27 nov): atende a chamada que está a tocar (mesma autorização de atender/terminar chamadas).
     * 27 nov (0.16.3): alguns telemóveis ignoram o pedido normal; se ao fim de 1,5 s ainda estiver a tocar, tenta como
     * o botão de uns auriculares. No fim diz ao CRM se atendeu (o CRM avisa o comercial para atender no telemóvel).
     */
    @Suppress("DEPRECATION")
    private fun answer(commandId: String) {
        if (checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) != PackageManager.PERMISSION_GRANTED) {
            reportCommand(commandId, "failed", "Falta a autorização «Atender chamadas» na app BASECOM."); return
        }
        var err: String? = null
        try { getSystemService(TelecomManager::class.java).acceptRingingCall() } catch (e: Exception) { err = e.message ?: e.javaClass.simpleName }
        main.postDelayed({
            if (callStateNow() == TelephonyManager.CALL_STATE_RINGING) {
                try {
                    val am = getSystemService(AudioManager::class.java)
                    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_HEADSETHOOK))
                    am.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_HEADSETHOOK))
                } catch (e: Exception) { if (err == null) err = e.message ?: e.javaClass.simpleName }
            }
            main.postDelayed({
                when (callStateNow()) {
                    TelephonyManager.CALL_STATE_OFFHOOK -> reportCommand(commandId, "done", null)
                    TelephonyManager.CALL_STATE_RINGING -> reportCommand(commandId, "failed", "O telemóvel (${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}) não deixou atender pelo CRM${err?.let { ": $it" } ?: "."}")
                    else -> reportCommand(commandId, "done", null) // já não estava a tocar (o cliente desligou): nada a avisar
                }
            }, 1_500)
        }, 1_500)
    }

    @Suppress("DEPRECATION")
    private fun callStateNow(): Int = try { (getSystemService(TELEPHONY_SERVICE) as TelephonyManager).callState } catch (_: Exception) { -1 }

    private fun reportCommand(commandId: String, result: String, error: String?) {
        if (commandId.isBlank()) return
        events.execute {
            try { api.event(JSONObject().put("type", "command_result").put("commandId", commandId).put("result", result).apply { if (error != null) put("error", error) }) } catch (_: Exception) {}
        }
    }

    /** Mute pedido no CRM (desenho 13): desliga ou volta a ligar o microfone durante a chamada. */
    private fun mute(on: Boolean) {
        try { getSystemService(AudioManager::class.java).isMicrophoneMute = on } catch (_: Exception) {}
    }

    /** Chamadas que entraram durante a chamada que acabou e não foram atendidas: o CRM mostra-as em «Chamadas recebidas». */
    private fun reportMissedSince(since: Long) {
        if (since <= 0 || checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return
        val found = mutableListOf<Pair<String, Long>>()
        try {
            contentResolver.query(CallLog.Calls.CONTENT_URI, arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE),
                CallLog.Calls.DATE + " >= ?", arrayOf((since - 5_000).toString()), CallLog.Calls.DATE + " DESC")?.use { c ->
                while (c.moveToNext()) {
                    val t = c.getInt(1)
                    if (t == CallLog.Calls.MISSED_TYPE || t == CallLog.Calls.REJECTED_TYPE) found.add((c.getString(0) ?: "") to c.getLong(2))
                }
            }
        } catch (_: Exception) {}
        if (found.isEmpty()) return
        events.execute {
            for ((n, at) in found) if (n.isNotBlank()) try {
                api.event(JSONObject().put("type", "incoming_missed").put("number", n).put("at", Instant.ofEpochMilli(at).toString()))
            } catch (_: Exception) {}
        }
    }

    private fun onState(state: String, number: String?) {
        when (state) {
            TelephonyManager.EXTRA_STATE_RINGING -> {
                // 18 nov: também durante uma chamada feita pelo CRM (o CRM segue o telemóvel e pergunta se houver dúvida).
                if (number.isNullOrBlank() || inRinging) return
                inRinging = true; inNumber = number; inWhileBusy = busySince > 0
                events.execute {
                    try {
                        val r = api.event(JSONObject().put("type", "incoming_ringing").put("number", number).put("at", Instant.now().toString()))
                        inId = r.optString("incomingId").ifBlank { null }
                    } catch (_: Exception) {}
                }
            }
            TelephonyManager.EXTRA_STATE_OFFHOOK -> {
                if (busySince == 0L) busySince = System.currentTimeMillis()
                // Atender uma recebida antes de a chamada do CRM ligar não conta como a chamada do CRM.
                if (outCallId != null && !(inRinging && !inAnswered && !outOffhook)) outOffhook = true
                // Chamada recebida atendida: o CRM abre a janela da chamada com a empresa.
                if (inRinging && !inAnswered && !inWhileBusy) {
                    inAnswered = true
                    events.execute {
                        var tries = 0
                        while (inId == null && tries++ < 6) Thread.sleep(500)
                        val id = inId ?: return@execute
                        try { api.event(JSONObject().put("type", "incoming_answered").put("incomingId", id).put("at", Instant.now().toString())) } catch (_: Exception) {}
                    }
                }
            }
            TelephonyManager.EXTRA_STATE_IDLE -> {
                val since = busySince
                busySince = 0L
                if (since > 0) main.postDelayed({ reportMissedSince(since) }, 3_000)
                // 23 nov: guarda AGORA qual é a chamada que acabou. Se, nos 2 s de espera, o telemóvel voltar a estar em chamada
                // (estado trocado por momentos ou nova chamada já a marcar), não se dá por terminada a chamada errada.
                val endedId = outCallId
                if (endedId != null && outOffhook) main.postDelayed({
                    if (outCallId == endedId && isIdleNow()) finishOutgoing(null)
                }, 2_000)
                if (inRinging) {
                    val n = inNumber
                    inRinging = false; inAnswered = false
                    main.postDelayed({ finishIncoming(n) }, 2_000)
                }
            }
        }
    }

    /** O telemóvel está mesmo sem chamada? (se não for possível saber, assume que sim, como antes). */
    @Suppress("DEPRECATION")
    private fun isIdleNow(): Boolean = try {
        (getSystemService(TELEPHONY_SERVICE) as TelephonyManager).callState == TelephonyManager.CALL_STATE_IDLE
    } catch (_: Exception) { true }

    /** Duração da última chamada no registo do telemóvel (0 = não atendida). */
    private fun lastDuration(type: Int, number: String?): Int {
        if (checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return 0
        return try {
            contentResolver.query(CallLog.Calls.CONTENT_URI, arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DURATION),
                null, null, CallLog.Calls.DATE + " DESC")?.use { c ->
                var checked = 0
                while (c.moveToNext() && checked < 5) {
                    checked++
                    val t = c.getInt(1)
                    val n = c.getString(0) ?: ""
                    val sameNumber = number == null || n.filter { it.isDigit() }.takeLast(9) == number.filter { it.isDigit() }.takeLast(9)
                    if (sameNumber && (t == type || (type == CallLog.Calls.INCOMING_TYPE && t == CallLog.Calls.MISSED_TYPE))) return c.getInt(2)
                }
                0
            } ?: 0
        } catch (_: Exception) { 0 }
    }

    private fun finishOutgoing(forced: Int?) {
        val id = outCallId ?: return
        outCallId = null; outOffhook = false
        val duration = forced ?: lastDuration(CallLog.Calls.OUTGOING_TYPE, null)
        events.execute {
            for (attempt in 1..3) {
                try {
                    api.event(JSONObject().put("type", "outgoing_ended").put("callId", id).put("endedAt", Instant.now().toString()).put("durationSeconds", duration))
                    break
                } catch (_: Exception) { Thread.sleep(2_000L * attempt) }
            }
        }
    }

    private fun finishIncoming(number: String?) {
        val duration = lastDuration(CallLog.Calls.INCOMING_TYPE, number)
        events.execute {
            // O aviso de chamada a entrar pode ainda estar a ser enviado: espera um pouco pelo id.
            var tries = 0
            while (inId == null && tries++ < 5) Thread.sleep(500)
            val id = inId ?: return@execute
            inId = null; inNumber = null
            try { api.event(JSONObject().put("type", "incoming_ended").put("incomingId", id).put("endedAt", Instant.now().toString()).put("durationSeconds", duration)) } catch (_: Exception) {}
        }
    }
}
