package pt.basecom.crm

import android.content.Context
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Ligação ao CRM (https://crm.basecom.pt). O telemóvel identifica-se com o seu token («Authorization: Device …»). */
class Api(private val ctx: Context) {
    private val prefs = ctx.getSharedPreferences("basecom", Context.MODE_PRIVATE)

    var server: String
        get() = prefs.getString("server", "https://crm.basecom.pt") ?: "https://crm.basecom.pt"
        set(v) = prefs.edit().putString("server", v.trimEnd('/')).apply()
    var token: String?
        get() = prefs.getString("token", null)
        set(v) = prefs.edit().putString("token", v).apply()
    var userName: String?
        get() = prefs.getString("userName", null)
        set(v) = prefs.edit().putString("userName", v).apply()

    class HttpError(val status: Int, message: String) : IOException(message)

    fun request(method: String, path: String, body: JSONObject? = null, timeoutMs: Int = 15_000): JSONObject {
        val c = URL(server + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 10_000
            c.readTimeout = timeoutMs
            c.setRequestProperty("Accept", "application/json")
            token?.let { c.setRequestProperty("Authorization", "Device $it") }
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = c.responseCode
            val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
            if (code !in 200..299) throw HttpError(code, json.optString("error", "Erro $code"))
            return json
        } finally {
            c.disconnect()
        }
    }

    /** Troca o código de 6 algarismos (gerado no CRM) pelo token deste telemóvel. */
    fun pair(code: String, model: String): String {
        val r = request("POST", "/device/pair", JSONObject().put("code", code).put("model", model))
        token = r.getString("token")
        userName = r.optString("userName")
        return userName ?: ""
    }

    /** 11/12/2026: emparelhar com email + palavra-passe + código 2FA (alternativa ao código do CRM). */
    fun pairLogin(email: String, password: String, code: String, model: String): String {
        val r = request("POST", "/device/login", JSONObject().put("email", email).put("password", password).put("code", code).put("model", model))
        token = r.getString("token")
        userName = r.optString("userName")
        return userName ?: ""
    }

    /** Espera até 25 s por uma chamada a fazer. */
    fun next(): JSONObject? {
        val r = request("GET", "/device/next", timeoutMs = 40_000)
        return if (r.isNull("command")) null else r.getJSONObject("command")
    }

    fun event(e: JSONObject): JSONObject = request("POST", "/device/events", e)

    /** Versão mais recente publicada da app (atualização com um toque). Devolve null se não houver ou falhar. */
    fun latestVersion(): Pair<Long, String>? = try {
        val r = request("GET", "/android/version.json")
        Pair(r.getLong("versionCode"), r.optString("versionName"))
    } catch (_: Exception) { null }

    /** 11/12/2026: marcar reunião na app (comercial de rua, para si). */
    fun meetingForm(): JSONObject = request("GET", "/device/meetings/form")
    fun meetingNif(nif: String): JSONObject = request("GET", "/device/meetings/nif/" + java.net.URLEncoder.encode(nif, "UTF-8"))
    fun createMeeting(m: JSONObject): JSONObject = request("POST", "/device/meetings", m)

    /** 16/12/2026: o ponto começa no 1.º toque do dia na app; cada toque é um sinal de vida. */
    fun touch() { request("POST", "/device/touch", JSONObject()) }

    /** Agenda do comercial emparelhado (09/12/2026). */
    fun agenda(): JSONObject = request("GET", "/device/agenda")

    /** «Ligar» na Agenda: o CRM regista a chamada; a app marca o número (14/12/2026). Devolve callId e phone. */
    fun callTask(id: String): JSONObject = request("POST", "/device/agenda/$id/call")

    /** 14/12/2026: reagendar (nova data e justificação) e eliminar (cancelar com o motivo) na app. */
    fun rescheduleTask(id: String, dueAtIso: String, reason: String) { request("POST", "/device/agenda/$id/reschedule", JSONObject().put("dueAt", dueAtIso).put("reason", reason)) }
    fun cancelTask(id: String, note: String) { request("POST", "/device/agenda/$id/cancel", JSONObject().put("note", note)) }

    /** «Terminar»: fecha a tarefa no CRM com a nota escrita no telemóvel. */
    fun closeTask(id: String, note: String) { request("POST", "/device/agenda/$id/close", JSONObject().put("note", note)) }

    val apkUrl: String get() = "$server/android/BASECOM.apk"
}
