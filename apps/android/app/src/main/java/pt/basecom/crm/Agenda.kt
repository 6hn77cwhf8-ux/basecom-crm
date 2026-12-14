package pt.basecom.crm

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

val LISBON: ZoneId = ZoneId.of("Europe/Lisbon")

private fun JSONObject.str(k: String): String? = if (!has(k) || isNull(k)) null else optString(k).trim().ifBlank { null }

/**
 * 14/12/2026: aceita «2026-12-14T10:00:00Z» e também o formato do PostgreSQL «2026-12-14 10:00:00.123+00»
 * (antes, este formato fazia desaparecer todas as tarefas da Agenda).
 */
fun parseInstant(raw: String): Instant {
    var s = raw.trim().replace(' ', 'T')
    if (Regex("[+-]\\d{2}$").containsMatchIn(s)) s += ":00"
    return java.time.OffsetDateTime.parse(s).toInstant()
}

/** Uma tarefa da Agenda do CRM (Reunião, Ligar, …). As tarefas não têm duração: a Reunião usa a das Configurações, as outras 30 min. */
data class Task(
    val id: String, val type: String, val due: LocalDateTime, val status: String, val description: String?,
    val company: String, val address: String?, val postalCode: String?, val locality: String?,
    val phone: String?, val person: String?, val nosOp: String?, val stage: String?, val minutes: Int,
) {
    val end: LocalDateTime get() = due.plusMinutes(minutes.toLong())
    val done: Boolean get() = status == "done"
    val isMeeting: Boolean get() = type == "Reunião"
    val isCall: Boolean get() = type == "Ligar"
    val day: LocalDate get() = due.toLocalDate()
    val fullAddress: String?
        get() {
            val place = listOfNotNull(postalCode, locality).joinToString(" ").ifBlank { null }
            return listOfNotNull(address, place).joinToString(", ").ifBlank { null }
        }
}

class AgendaData(val userName: String, val meetingMinutes: Int, val tasks: List<Task>, val fieldSales: Boolean = false)

/** Definições da app, guardadas só neste telemóvel (cada comercial escolhe as suas). */
class Settings(ctx: Context) {
    private val p = ctx.getSharedPreferences("basecom", Context.MODE_PRIVATE)
    var alarmMeetings: Boolean
        get() = p.getBoolean("alarmMeetings", true)
        set(v) = p.edit().putBoolean("alarmMeetings", v).apply()
    var alarmCalls: Boolean
        get() = p.getBoolean("alarmCalls", false)
        set(v) = p.edit().putBoolean("alarmCalls", v).apply()
    var alarmMinutes: Int
        get() = p.getInt("alarmMinutes", 15)
        set(v) = p.edit().putInt("alarmMinutes", v).apply()
    var vibrate: Boolean
        get() = p.getBoolean("alarmVibrate", true)
        set(v) = p.edit().putBoolean("alarmVibrate", v).apply()
    var waze: Boolean
        get() = p.getBoolean("navWaze", false)
        set(v) = p.edit().putBoolean("navWaze", v).apply()
    var calView: String
        get() = p.getString("calView", "semana") ?: "semana"
        set(v) = p.edit().putString("calView", v).apply()
}

object Agenda {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("basecom", Context.MODE_PRIVATE)

    fun parse(json: JSONObject): AgendaData {
        val mm = json.optInt("meetingMinutes", 50)
        val arr = json.optJSONArray("tasks") ?: JSONArray()
        val list = (0 until arr.length()).mapNotNull { i ->
            val o = arr.getJSONObject(i)
            try {
                val type = o.str("type") ?: "Tarefa"
                Task(
                    id = o.getString("id"), type = type,
                    due = parseInstant(o.getString("dueAt")).atZone(LISBON).toLocalDateTime(),
                    status = o.str("status") ?: "open", description = o.str("description"),
                    company = o.str("company") ?: "", address = o.str("address"), postalCode = o.str("postalCode"), locality = o.str("locality") ?: o.str("municipality"),
                    phone = o.str("phone"), person = o.str("person"), nosOp = o.str("nosOp"), stage = o.str("stage"),
                    minutes = if (type == "Reunião") mm else 30,
                )
            } catch (_: Exception) { null }
        }
        return AgendaData(json.optJSONObject("user")?.str("name") ?: "", mm, list.sortedBy { it.due }, json.optJSONObject("user")?.optBoolean("fieldSales") ?: false)
    }

    fun cached(ctx: Context): AgendaData? = prefs(ctx).getString("agendaJson", null)?.let { try { parse(JSONObject(it)) } catch (_: Exception) { null } }

    /** Vai buscar a Agenda ao CRM, guarda-a (para ver sem rede) e agenda os alarmes. Não corre na thread principal. */
    fun refresh(ctx: Context): AgendaData {
        val json = Api(ctx).agenda()
        prefs(ctx).edit().putString("agendaJson", json.toString()).apply()
        val data = parse(json)
        Alarms.schedule(ctx, data.tasks)
        return data
    }
}

/** Alarme antes das reuniões (e, se o comercial quiser, antes das chamadas). Ligado/desligado em Mais › Definições. */
object Alarms {
    const val CH_VIBRATE = "agenda_alarm"
    const val CH_NO_VIBRATE = "agenda_alarm_novib"

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_VIBRATE, "Alarmes da Agenda", NotificationManager.IMPORTANCE_HIGH).apply {
            enableVibration(true); vibrationPattern = longArrayOf(0, 400, 200, 400)
        })
        nm.createNotificationChannel(NotificationChannel(CH_NO_VIBRATE, "Alarmes da Agenda (sem vibrar)", NotificationManager.IMPORTANCE_HIGH).apply {
            enableVibration(false)
        })
    }

    private fun intent(ctx: Context, id: String) = Intent(ctx, AlarmReceiver::class.java)
        .setAction("pt.basecom.crm.AGENDA_ALARM").setData(Uri.parse("basecom://task/$id"))

    private fun pending(ctx: Context, i: Intent) = PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun schedule(ctx: Context, tasks: List<Task>) {
        val s = Settings(ctx)
        val am = ctx.getSystemService(AlarmManager::class.java)
        val prefs = ctx.getSharedPreferences("basecom", Context.MODE_PRIVATE)
        for (id in prefs.getStringSet("alarmIds", emptySet()) ?: emptySet()) am.cancel(pending(ctx, intent(ctx, id)))
        val now = System.currentTimeMillis()
        val ids = mutableSetOf<String>()
        for (t in tasks) {
            if (t.done) continue
            if (!((t.isMeeting && s.alarmMeetings) || (t.isCall && s.alarmCalls))) continue
            val at = t.due.atZone(LISBON).toInstant().toEpochMilli() - s.alarmMinutes * 60_000L
            if (at <= now || at > now + 14 * 86_400_000L) continue
            val hhmm = "%02d:%02d".format(t.due.hour, t.due.minute)
            val i = intent(ctx, t.id)
                .putExtra("id", t.id)
                .putExtra("title", "${t.type} daqui a ${s.alarmMinutes} min · $hhmm")
                .putExtra("text", listOfNotNull(t.company, t.fullAddress).joinToString(" · "))
            val pi = pending(ctx, i)
            try {
                if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } catch (_: SecurityException) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            }
            ids.add(t.id)
        }
        prefs.edit().putStringSet("alarmIds", ids).apply()
    }
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        Alarms.channels(ctx)
        val ch = if (Settings(ctx).vibrate) Alarms.CH_VIBRATE else Alarms.CH_NO_VIBRATE
        val open = PendingIntent.getActivity(ctx, id.hashCode(),
            Intent(ctx, HomeActivity::class.java).putExtra("taskId", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(ctx, ch)
            .setContentTitle(intent.getStringExtra("title") ?: "Agenda BASECOM")
            .setContentText(intent.getStringExtra("text") ?: "")
            .setStyle(Notification.BigTextStyle().bigText(intent.getStringExtra("text") ?: ""))
            .setSmallIcon(android.R.drawable.ic_menu_my_calendar)
            .setColor(0xFFFF5A00.toInt())
            .setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        if (Build.VERSION.SDK_INT < 33 || ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            ctx.getSystemService(NotificationManager::class.java).notify(id.hashCode(), n)
        }
    }
}
