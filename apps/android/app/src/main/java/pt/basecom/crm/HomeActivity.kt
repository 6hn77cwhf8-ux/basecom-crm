package pt.basecom.crm

import android.app.Activity
import android.app.AlarmManager
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings as AndroidSettings
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Agenda na app BASECOM (09/12/2026, maqueta «proposta 2» aprovada pelo Leonardo).
 * Separadores: Hoje · Calendário (Dia, Semana, Mês, Lista) · Mais (Definições e ligação ao CRM).
 * Detalhe da tarefa com Navegar, Ligar e Iniciar; «Em cliente» com cronómetro e nota rápida.
 * Ainda por fazer: Nova marcação (+), Clientes e os calendários Pessoal/Google.
 */
class HomeActivity : Activity() {
    private val orange = Color.parseColor("#FF5A00")
    private val ink = Color.parseColor("#0B0B0B")
    private val muted = Color.parseColor("#6E6E73")
    private val line = Color.parseColor("#E5E5EA")
    private val surface = Color.parseColor("#F5F5F7")
    private val soft = Color.parseColor("#FFF1E8")
    private val green = Color.parseColor("#1E6F33")
    private val red = Color.parseColor("#A1000F")
    private val blue = Color.parseColor("#2563EB")
    private val blueSoft = Color.parseColor("#EEF3FE")
    private val grey = Color.parseColor("#9CA3AF")

    private val days = listOf("Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo")
    private val daysShort = listOf("Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom")
    private val months = listOf("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro")
    private val stagePt = mapOf("interest" to "Interesse", "survey" to "Levantamento", "proposal" to "Proposta enviada", "negotiation" to "Em negociação",
        "documents" to "Aguarda docs", "won" to "Ganha", "lost" to "Perdida")

    private lateinit var api: Api
    private lateinit var settings: Settings
    private lateinit var content: FrameLayout
    private lateinit var nav: LinearLayout
    private val handler = Handler(Looper.getMainLooper())
    private var ticker: Runnable? = null

    private var data: AgendaData? = null
    private var error: String? = null
    private var loading = false
    private var tab = "hoje"
    private var calView = "semana"
    private var anchor: LocalDate = LocalDate.now(LISBON)
    private var detail: Task? = null
    private var pendingTaskId: String? = null
    private var clientView = false
    /** 11/12/2026: formulário «Marcar reunião» aberto (comercial de rua, para si). */
    private var draft: MeetingDraft? = null

    class MeetingDraft {
        var nif = ""; var companyId: String? = null; var isNew = false; var companyName = ""; var decisor = ""; var phone = ""
        var address = ""; var postalCode = ""; var municipality = ""; var note = ""
        var date: LocalDate = LocalDate.now(ZoneId.of("Europe/Lisbon")).plusDays(1); var time = "10:00"
        var mode = "meeting"; var kind = "NN"; var status = ""; var statuses: List<String> = emptyList()
        var decisors: List<String> = emptyList(); var phones: List<Pair<String, String?>> = emptyList()
        var saving = false; var msg: String? = null
    }

    // ───────── ajudas de desenho ─────────
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun rounded(fill: Int, radius: Int = 14, stroke: Int? = null) = GradientDrawable().apply {
        setColor(fill); cornerRadius = dp(radius).toFloat(); if (stroke != null) setStroke(dp(1), stroke)
    }
    private fun text(t: String, size: Float, color: Int = ink, bold: Boolean = false) = TextView(this).apply {
        text = t; textSize = size; setTextColor(color); if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
    }
    private fun vbox() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    private fun hbox() = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
    private fun LinearLayout.gap(h: Int) = addView(View(context), LinearLayout.LayoutParams(MATCH_PARENT, dp(h)))
    private fun LinearLayout.full(v: View) = addView(v, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    private fun weight(w: Float = 1f) = LinearLayout.LayoutParams(0, WRAP_CONTENT, w)
    private fun scroll(inner: View) = ScrollView(this).apply { isFillViewport = true; addView(inner) }
    private fun section(t: String) = text(t.uppercase(), 12f, muted, true).apply { letterSpacing = 0.06f; setPadding(0, dp(14), 0, dp(8)) }
    private fun hhmm(d: LocalDateTime) = "%02d:%02d".format(d.hour, d.minute)
    private fun cap(s: String) = s.replaceFirstChar { it.uppercase() }
    private fun dayLong(d: LocalDate) = "${days[d.dayOfWeek.value - 1]}, ${d.dayOfMonth} de ${months[d.monthValue - 1]}"
    private fun dayShort(d: LocalDate) = "${daysShort[d.dayOfWeek.value - 1]}, ${d.dayOfMonth} ${months[d.monthValue - 1].take(3)}"
    private fun now() = LocalDateTime.now(LISBON)
    private fun today() = LocalDate.now(LISBON)
    private fun toast(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()

    private fun typeColor(t: Task) = when { t.isMeeting -> orange; t.isCall -> blue; else -> grey }
    private fun typeSoft(t: Task) = when { t.isMeeting -> soft; t.isCall -> blueSoft; else -> surface }

    private fun pill(t: String, fg: Int, bg: Int) = text(t, 11f, fg, true).apply { background = rounded(bg, 8); setPadding(dp(7), dp(2), dp(7), dp(2)) }
    private fun action(t: String, primary: Boolean = false, dark: Boolean = false, onClick: () -> Unit) = text(t, 13f, if (primary || dark) Color.WHITE else orange, true).apply {
        gravity = Gravity.CENTER; setPadding(dp(6), dp(11), dp(6), dp(11))
        background = rounded(if (primary) orange else if (dark) Color.parseColor("#2C2C2E") else soft, 12)
        setOnClickListener { onClick() }
    }
    private fun link(t: String, onClick: () -> Unit) = text(t, 15f, orange, true).apply { setPadding(dp(4), dp(8), dp(4), dp(8)); setOnClickListener { onClick() } }

    // ───────── ciclo de vida ─────────
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        api = Api(this)
        settings = Settings(this)
        if (api.token == null) { startActivity(Intent(this, MainActivity::class.java)); finish(); return }
        calView = settings.calView
        window.statusBarColor = Color.WHITE
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        content = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        nav = hbox().apply { setBackgroundColor(Color.WHITE); setPadding(0, dp(6), 0, dp(8)) }
        val root = vbox().apply { setBackgroundColor(Color.WHITE) }
        root.addView(content, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        root.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(MATCH_PARENT, dp(1)))
        root.addView(nav, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        setContentView(root)
        data = Agenda.cached(this)
        handleIntent(intent)
        render()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
        render()
    }

    override fun onResume() {
        super.onResume()
        if (api.token == null) { startActivity(Intent(this, MainActivity::class.java)); finish(); return }
        PhoneService.ensure(this)
        touch(force = true)
        render()
        load()
    }

    /** Ponto: abrir ou tocar na app conta (no máximo um aviso ao CRM por minuto). */
    private var lastTouch = 0L
    private fun touch(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastTouch < 60_000) return
        lastTouch = now
        Thread { try { api.touch() } catch (_: Exception) { } }.start()
    }

    override fun onUserInteraction() { super.onUserInteraction(); touch() }

    override fun onPause() { stopTicker(); super.onPause() }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        PhoneService.ensure(this)
        // Recusada de vez («Não perguntar outra vez»): abre as definições da app para a dar à mão.
        if (requestCode == 3 && PhoneService.missingEssential(this).isNotEmpty() && PhoneService.ESSENTIAL.none { shouldShowRequestPermissionRationale(it) })
            try { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } catch (_: Exception) {}
        render()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            clientView -> { clientView = false; render() }
            draft != null -> { draft = null; render() }
            detail != null -> { detail = null; render() }
            tab != "hoje" -> { tab = "hoje"; render() }
            else -> @Suppress("DEPRECATION") super.onBackPressed()
        }
    }

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        val id = i.getStringExtra("taskId") ?: return
        i.removeExtra("taskId")
        val t = data?.tasks?.find { it.id == id }
        if (t != null) detail = t else pendingTaskId = id
    }

    private fun load() {
        if (loading) return
        loading = true
        Thread {
            try {
                val d = Agenda.refresh(this)
                runOnUiThread {
                    loading = false; data = d; error = null
                    pendingTaskId?.let { id -> d.tasks.find { it.id == id }?.let { detail = it }; pendingTaskId = null }
                    detail = detail?.let { old -> d.tasks.find { it.id == old.id } ?: old }
                    render()
                }
            } catch (e: Exception) {
                runOnUiThread { loading = false; error = "Sem ligação ao CRM: ${e.message ?: "erro"}. Mostra a última Agenda guardada."; render() }
            }
        }.start()
    }

    // ───────── desenhar ─────────
    private fun render() {
        stopTicker()
        content.removeAllViews()
        val ct = clientTask()
        if (clientView && ct == null) clientView = false
        val v = when {
            clientView && ct != null -> clientScreen(ct)
            draft != null -> meetingScreen(draft!!)
            detail != null -> detailScreen(detail!!)
            tab == "cal" -> calendarScreen()
            tab == "mais" -> moreScreen()
            else -> todayScreen()
        }
        // 14/12/2026: sem a autorização «Telefone», as chamadas do CRM não saem — avisa em cima, com atalho para resolver.
        if (!clientView && draft == null && PhoneService.missingEssential(this).isNotEmpty()) {
            val wrap = vbox()
            wrap.addView(banner("Este telemóvel não consegue fazer as chamadas do CRM: falta a autorização «Telefone». Toque aqui para a dar.").apply {
                setOnClickListener { requestPermissions(PhoneService.ESSENTIAL, 3) }
            }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { setMargins(dp(16), dp(12), dp(16), dp(4)) })
            wrap.addView(v, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            content.addView(wrap, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        } else content.addView(v, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        nav.visibility = if (clientView || draft != null) View.GONE else View.VISIBLE
        window.statusBarColor = if (clientView) ink else Color.WHITE
        window.decorView.systemUiVisibility = if (clientView) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        renderNav()
    }

    private fun renderNav() {
        nav.removeAllViews()
        for ((id, label, icon) in listOf(Triple("hoje", "Hoje", android.R.drawable.ic_menu_today), Triple("cal", "Calendário", android.R.drawable.ic_menu_month), Triple("mais", "Mais", android.R.drawable.ic_menu_preferences))) {
            val on = tab == id && detail == null
            val c = if (on) orange else muted
            // 11/12/2026: ícone e palavra centrados um por cima do outro (antes a palavra ficava encostada à esquerda).
            val item = vbox().apply {
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(0, dp(2), 0, dp(2))
                addView(ImageView(context).apply { setImageResource(icon); setColorFilter(c); scaleType = ImageView.ScaleType.FIT_CENTER },
                    LinearLayout.LayoutParams(dp(24), dp(24)).apply { gravity = Gravity.CENTER_HORIZONTAL })
                addView(text(label, 11f, c, on).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER; maxLines = 1 },
                    LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(3) })
                setOnClickListener { tab = id; detail = null; if (id == "cal") anchor = today(); render() }
            }
            nav.addView(item, weight())
        }
    }

    private fun banner(t: String, fg: Int = red, bg: Int = Color.parseColor("#FDECEC")) = text(t, 13f, fg).apply { background = rounded(bg, 12); setPadding(dp(12), dp(10), dp(12), dp(10)) }

    // ───────── Hoje ─────────
    private fun todayScreen(): View {
        val col = vbox().apply { setPadding(dp(16), dp(14), dp(16), dp(24)) }
        val d = data
        val today = today()
        val n = now()
        col.addView(text(dayLong(today), 13f, muted))
        val first = (d?.userName ?: api.userName ?: "").trim().split(" ").firstOrNull() ?: ""
        val hi = when { n.hour < 12 -> "Bom dia"; n.hour < 20 -> "Boa tarde"; else -> "Boa noite" }
        col.addView(text(if (first.isNotBlank()) "$hi, $first" else hi, 26f, ink, true).apply { setPadding(0, dp(2), 0, dp(10)) })
        if (d?.fieldSales == true) { col.full(action("+ Marcar reunião", primary = true) { openMeetingForm() }); col.gap(12) }
        clientTask()?.let { ct ->
            col.full(banner("Em cliente: ${ct.company} · ${clock(elapsedMs())} — toque para abrir", ink, soft).apply { setOnClickListener { clientView = true; render() } })
            col.gap(10)
        }
        error?.let { col.full(banner(it)); col.gap(10) }
        if (d == null) {
            col.addView(text(if (loading) "A carregar a Agenda…" else "Ainda não há Agenda neste telemóvel.", 14f, muted))
            return scroll(col)
        }
        val todays = d.tasks.filter { it.day == today }
        val chips = hbox()
        val calls = todays.count { it.isCall }; val meetings = todays.count { it.isMeeting }; val others = todays.size - calls - meetings
        for ((num, label) in listOf(calls to (if (calls == 1) "chamada" else "chamadas"), meetings to (if (meetings == 1) "reunião" else "reuniões"), others to (if (others == 1) "tarefa" else "tarefas"))) {
            chips.addView(hbox().apply {
                background = rounded(surface, 20); setPadding(dp(10), dp(5), dp(10), dp(5))
                addView(text("$num ", 12f, orange, true)); addView(text(label, 12f, ink, true))
            }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { rightMargin = dp(6) })
        }
        col.addView(chips)
        col.gap(14)

        val next = d.tasks.filter { !it.done && it.end.isAfter(n) && !it.day.isBefore(today) }.minByOrNull { it.due }
        if (next != null) { col.full(nextCard(next)); col.gap(6) }

        val overdue = d.tasks.filter { !it.done && it.day.isBefore(today) }
        if (overdue.isNotEmpty()) {
            col.addView(section("Em atraso (${overdue.size})"))
            for (t in overdue) col.full(timelineItem(t, "${t.day.dayOfMonth}/${t.day.monthValue}", next?.id == t.id, late = true))
        }
        col.addView(section("Agenda de hoje"))
        if (todays.isEmpty()) col.addView(text("Nada marcado para hoje.", 14f, muted))
        var nowDrawn = false
        for (t in todays) {
            if (!nowDrawn && t.due.isAfter(n)) { col.full(nowLine()); nowDrawn = true }
            col.full(timelineItem(t, hhmm(t.due), next?.id == t.id))
        }
        if (!nowDrawn && todays.isNotEmpty()) col.full(nowLine())
        val upcoming = d.tasks.filter { !it.done && it.day.isAfter(today) }.take(5)
        if (upcoming.isNotEmpty()) {
            col.addView(section("Próximos dias"))
            for (t in upcoming) col.full(timelineItem(t, "${t.day.dayOfMonth}/${t.day.monthValue}", false))
        }
        return scroll(col)
    }

    private fun relative(t: Task): String {
        val n = now()
        if (!t.due.isAfter(n) && t.end.isAfter(n)) return "Agora"
        if (t.due.isBefore(n)) return "Atrasada"
        val mins = Duration.between(n, t.due).toMinutes()
        return when {
            mins < 60 -> "Daqui a ${maxOf(1, mins)} min"
            t.day == today() -> "Daqui a ${mins / 60} h" + (if (mins % 60 > 0) " ${mins % 60} min" else "")
            t.day == today().plusDays(1) -> "Amanhã ${hhmm(t.due)}"
            else -> "${dayShort(t.day)} ${hhmm(t.due)}"
        }
    }

    private fun whenText(t: Task): String {
        val prefix = when (t.day) { today() -> "Hoje"; today().plusDays(1) -> "Amanhã"; else -> dayShort(t.day) }
        return "$prefix · ${hhmm(t.due)}–${hhmm(t.end)}"
    }

    private fun nextCard(t: Task): View {
        val c = vbox().apply { background = rounded(ink, 18); setPadding(dp(16), dp(14), dp(16), dp(14)); setOnClickListener { detail = t; render() } }
        val top = hbox()
        top.addView(text("A SEGUIR", 11f, Color.parseColor("#B0B0B5"), true), weight())
        top.addView(pill(relative(t), Color.WHITE, orange))
        c.full(top)
        c.addView(text(t.company, 17f, Color.WHITE, true).apply { setPadding(0, dp(8), 0, dp(3)) })
        c.addView(text("${t.type} · ${whenText(t)}", 13f, Color.parseColor("#D1D1D6")))
        t.fullAddress?.let { c.addView(text(it, 13f, Color.parseColor("#D1D1D6"))) }
        c.gap(12)
        val row = hbox()
        val buttons = mutableListOf<View>()
        if (t.fullAddress != null) buttons.add(action("Navegar", dark = true) { navigate(t) })
        if (t.phone != null) buttons.add(action("Ligar", dark = true) { call(t) })
        buttons.add(if (t.isMeeting) action("Iniciar", primary = true) { startClient(t) } else action("Ver", primary = true) { detail = t; render() })
        buttons.forEachIndexed { i, b -> row.addView(b, weight().apply { if (i > 0) leftMargin = dp(6) }) }
        c.full(row)
        return c
    }

    private fun nowLine() = FrameLayout(this).apply {
        setPadding(0, dp(2), 0, dp(8))
        addView(View(context).apply { setBackgroundColor(red) }, FrameLayout.LayoutParams(MATCH_PARENT, dp(2)).apply { topMargin = dp(3); leftMargin = dp(48) })
        addView(View(context).apply { background = rounded(red, 4) }, FrameLayout.LayoutParams(dp(8), dp(8)).apply { leftMargin = dp(44) })
    }

    private fun timelineItem(t: Task, left: String, isNext: Boolean, late: Boolean = false): View {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, 0, 0, dp(8)) }
        row.addView(text(left, 12f, if (late) red else muted).apply { gravity = Gravity.END; setPadding(0, dp(10), dp(10), 0) }, LinearLayout.LayoutParams(dp(48), WRAP_CONTENT))
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; background = rounded(typeSoft(t), 12)
            if (t.done) alpha = 0.55f
            setOnClickListener { detail = t; render() }
        }
        card.addView(View(this).apply { background = rounded(typeColor(t), 3) }, LinearLayout.LayoutParams(dp(4), MATCH_PARENT))
        val body = vbox().apply { setPadding(dp(10), dp(8), dp(10), dp(8)) }
        val head = hbox()
        head.addView(text(t.type, 13f, ink, true).apply { if (t.done) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG }, weight())
        when {
            t.done -> head.addView(pill("✓ Feito", green, Color.parseColor("#E3F1E6")))
            isNext -> head.addView(pill("A seguir", Color.WHITE, orange))
        }
        body.full(head)
        val sub = listOfNotNull(t.company, if (t.isMeeting) "${t.minutes} min" else null, t.locality).joinToString(" · ")
        body.addView(text(sub, 12f, muted).apply { maxLines = 2 })
        card.addView(body, weight())
        row.addView(card, weight())
        return row
    }

    // ───────── Calendário ─────────
    private fun calendarScreen(): View {
        val col = vbox().apply { setPadding(dp(16), dp(12), dp(16), dp(12)) }
        val top = hbox()
        val title = when (calView) {
            "dia" -> cap(dayLong(anchor))
            else -> "${cap(months[anchor.monthValue - 1])} ${anchor.year}"
        }
        top.addView(text(title, if (calView == "dia") 18f else 20f, ink, true), weight())
        if (data?.fieldSales == true) top.addView(link("+ Reunião") { openMeetingForm(anchor) })
        top.addView(link("Hoje") { anchor = today(); render() })
        top.addView(link("‹") { shift(-1) })
        top.addView(link("›") { shift(1) })
        col.full(top)
        val seg = hbox().apply { background = rounded(surface, 11); setPadding(dp(3), dp(3), dp(3), dp(3)) }
        for ((id, label) in listOf("dia" to "Dia", "semana" to "Semana", "mes" to "Mês", "lista" to "Lista")) {
            val on = calView == id
            seg.addView(text(label, 13f, if (on) ink else muted, true).apply {
                gravity = Gravity.CENTER; setPadding(0, dp(7), 0, dp(7))
                if (on) background = rounded(Color.WHITE, 9)
                setOnClickListener { calView = id; settings.calView = id; render() }
            }, weight())
        }
        col.gap(6); col.full(seg); col.gap(10)
        error?.let { col.full(banner(it)); col.gap(8) }
        val tasks = data?.tasks ?: emptyList()
        when (calView) {
            "dia" -> { col.addView(timeGrid(listOf(anchor), tasks), LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f)) }
            "semana" -> {
                val monday = anchor.minusDays((anchor.dayOfWeek.value - 1).toLong())
                col.addView(timeGrid((0L..5L).map { monday.plusDays(it) }, tasks), LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
                col.full(legend())
            }
            "mes" -> col.addView(scroll(monthView(tasks)), LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            else -> col.addView(scroll(listView(tasks)), LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        return col
    }

    private fun shift(dir: Int) {
        anchor = when (calView) {
            "dia" -> anchor.plusDays(dir.toLong())
            "semana" -> anchor.plusWeeks(dir.toLong())
            "mes" -> anchor.plusMonths(dir.toLong())
            else -> anchor.plusDays(30L * dir)
        }
        render()
    }

    private fun legend() = hbox().apply {
        setPadding(0, dp(8), 0, 0)
        for ((c, l) in listOf(orange to "Reunião", blue to "Ligar", grey to "Outras tarefas")) {
            addView(View(context).apply { background = rounded(c, 3) }, LinearLayout.LayoutParams(dp(9), dp(9)).apply { rightMargin = dp(5) })
            addView(text(l, 11f, muted), LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { rightMargin = dp(14) })
        }
    }

    /** Grelha de horas (08h–21h) com as tarefas por dia; tarefas que se sobrepõem ficam lado a lado. */
    private fun timeGrid(daysList: List<LocalDate>, tasks: List<Task>): View {
        val startH = 8; val endH = 21; val hour = dp(52)
        val single = daysList.size == 1
        val wrap = vbox()
        if (!single) {
            val head = hbox()
            head.addView(View(this), LinearLayout.LayoutParams(dp(28), 1))
            for (d in daysList) {
                val isToday = d == today()
                head.addView(vbox().apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    setOnClickListener { anchor = d; calView = "dia"; settings.calView = "dia"; render() }
                    addView(text(daysShort[d.dayOfWeek.value - 1], 11f, muted))
                    addView(text("${d.dayOfMonth}", 15f, if (isToday) Color.WHITE else ink, true).apply {
                        gravity = Gravity.CENTER; if (isToday) background = rounded(orange, 13)
                    }, LinearLayout.LayoutParams(dp(26), dp(26)))
                }, weight())
            }
            wrap.full(head)
            wrap.gap(4)
        }
        val grid = hbox().apply { gravity = Gravity.TOP }
        val hours = vbox()
        for (h in startH until endH) hours.addView(text("%02d".format(h), 10f, muted), LinearLayout.LayoutParams(dp(28), hour))
        grid.addView(hours)
        for (d in daysList) {
            val frame = FrameLayout(this)
            val lines = vbox()
            for (h in startH until endH) {
                lines.addView(View(this), LinearLayout.LayoutParams(MATCH_PARENT, hour - dp(1)))
                lines.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(MATCH_PARENT, dp(1)))
            }
            frame.addView(lines, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            frame.addView(View(this).apply { setBackgroundColor(line) }, FrameLayout.LayoutParams(dp(1), MATCH_PARENT))
            if (d.dayOfWeek.value == 6) frame.setBackgroundColor(Color.parseColor("#FAFAFB"))
            // Faixas: cada tarefa vai para a primeira faixa livre.
            val dayTasks = tasks.filter { it.day == d }.sortedBy { it.due }
            val laneEnds = mutableListOf<LocalDateTime>()
            val laneOf = dayTasks.map { t ->
                val i = laneEnds.indexOfFirst { !it.isAfter(t.due) }
                if (i >= 0) { laneEnds[i] = t.end; i } else { laneEnds.add(t.end); laneEnds.size - 1 }
            }
            val lanes = hbox().apply { gravity = Gravity.TOP }
            val laneFrames = (0 until maxOf(1, laneEnds.size)).map { FrameLayout(this) }
            laneFrames.forEach { lanes.addView(it, LinearLayout.LayoutParams(0, hour * (endH - startH), 1f)) }
            dayTasks.forEachIndexed { i, t ->
                val fromMin = (t.due.hour - startH) * 60 + t.due.minute
                val top = (fromMin.coerceIn(0, (endH - startH) * 60 - 15) * hour) / 60
                val h = maxOf(dp(20), t.minutes * hour / 60 - dp(2))
                val label = if (single) "${hhmm(t.due)} · ${t.type} · ${t.company}" else t.company
                val ev = text(label, if (single) 12f else 9f, if (t.isMeeting) Color.WHITE else ink, true).apply {
                    setPadding(dp(4), dp(2), dp(3), dp(2)); maxLines = if (single) 2 else 3
                    background = rounded(when { t.isMeeting -> orange; t.isCall -> Color.parseColor("#DCE7FD"); else -> Color.parseColor("#E5E7EB") }, 6)
                    if (t.done) alpha = 0.5f
                    setOnClickListener { detail = t; render() }
                }
                laneFrames[laneOf[i]].addView(ev, FrameLayout.LayoutParams(MATCH_PARENT, h).apply { topMargin = top; leftMargin = dp(2); rightMargin = dp(1) })
            }
            frame.addView(lanes, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            if (d == today()) {
                val n = now()
                val min = (n.hour - startH) * 60 + n.minute
                if (min in 0 until (endH - startH) * 60) frame.addView(View(this).apply { setBackgroundColor(red) }, FrameLayout.LayoutParams(MATCH_PARENT, dp(2)).apply { topMargin = min * hour / 60 })
            }
            grid.addView(frame, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
        val sv = scroll(grid)
        // Abre às 08h–09h (topo) ou perto da hora atual.
        sv.post { val n = now(); if (n.hour > 10) sv.scrollTo(0, (n.hour - startH - 1) * hour) }
        wrap.addView(sv, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        return wrap
    }

    private fun monthView(tasks: List<Task>): View {
        val col = vbox()
        val first = anchor.withDayOfMonth(1)
        var d = first.minusDays((first.dayOfWeek.value - 1).toLong())
        val head = hbox()
        for (l in listOf("S", "T", "Q", "Q", "S", "S", "D")) head.addView(text(l, 11f, muted).apply { gravity = Gravity.CENTER }, weight())
        col.full(head); col.gap(4)
        val byDay = tasks.groupBy { it.day }
        while (d.isBefore(first.plusMonths(1))) {
            val row = hbox()
            for (i in 0 until 7) {
                val day = d
                val inMonth = day.monthValue == anchor.monthValue
                val sel = day == anchor
                val cell = vbox().apply {
                    gravity = Gravity.CENTER_HORIZONTAL; setPadding(0, dp(6), 0, dp(6))
                    if (sel) background = rounded(ink, 10)
                    setOnClickListener { anchor = day; render() }
                }
                cell.addView(text("${day.dayOfMonth}", 14f, when { sel -> Color.WHITE; day == today() -> orange; inMonth -> ink; else -> Color.parseColor("#C7C7CC") }, sel || day == today()))
                val dots = hbox().apply { gravity = Gravity.CENTER; setPadding(0, dp(3), 0, 0) }
                for (t in (byDay[day] ?: emptyList()).take(4)) dots.addView(View(this).apply { background = rounded(typeColor(t), 3) }, LinearLayout.LayoutParams(dp(5), dp(5)).apply { leftMargin = dp(1); rightMargin = dp(1) })
                cell.addView(dots, LinearLayout.LayoutParams(MATCH_PARENT, dp(9)))
                row.addView(cell, weight())
                d = d.plusDays(1)
            }
            col.full(row)
        }
        col.addView(section(dayLong(anchor)))
        val list = byDay[anchor] ?: emptyList()
        if (list.isEmpty()) col.addView(text("Nada marcado neste dia.", 14f, muted))
        for (t in list) col.full(listRow(t))
        return col
    }

    private fun listView(tasks: List<Task>): View {
        val col = vbox()
        val from = anchor
        val to = anchor.plusDays(30)
        val grouped = tasks.filter { !it.day.isBefore(from) && it.day.isBefore(to) }.groupBy { it.day }.toSortedMap()
        if (grouped.isEmpty()) col.addView(text("Nada marcado entre ${from.dayOfMonth}/${from.monthValue} e ${to.dayOfMonth}/${to.monthValue}.", 14f, muted))
        for ((day, list) in grouped) {
            col.addView(section(if (day == today()) "Hoje · ${dayLong(day)}" else dayLong(day)))
            for (t in list) col.full(listRow(t))
        }
        return col
    }

    private fun listRow(t: Task): View {
        val row = hbox().apply { setPadding(0, dp(9), 0, dp(9)); setOnClickListener { detail = t; render() }; if (t.done) alpha = 0.55f }
        row.addView(View(this).apply { background = rounded(typeColor(t), 3) }, LinearLayout.LayoutParams(dp(4), dp(36)).apply { rightMargin = dp(10) })
        val body = vbox()
        body.addView(text(t.company, 14f, ink, true))
        body.addView(text(listOfNotNull(t.type, t.locality).joinToString(" · "), 12f, muted))
        row.addView(body, weight())
        row.addView(text(hhmm(t.due), 13f, muted))
        val wrap = vbox()
        wrap.full(row)
        wrap.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(MATCH_PARENT, dp(1)))
        return wrap
    }

    // ───────── Detalhe ─────────
    private fun detailScreen(t: Task): View {
        val col = vbox().apply { setPadding(dp(16), dp(8), dp(16), dp(24)) }
        val top = hbox()
        top.addView(link("‹ Voltar") { detail = null; render() }, weight())
        col.full(top)
        col.addView(text("CRM BASECOM · ${t.type}".uppercase(), 11f, orange, true).apply { letterSpacing = 0.05f })
        col.addView(text(t.company, 22f, ink, true).apply { setPadding(0, dp(3), 0, dp(3)) })
        col.addView(text(whenText(t) + if (t.isMeeting) " (${t.minutes} min)" else "", 14f, muted))
        if (t.done) { col.gap(6); col.addView(pill("✓ Feita", green, Color.parseColor("#E3F1E6"))) }
        col.gap(12)
        val acts = hbox()
        val buttons = mutableListOf<View>()
        if (t.fullAddress != null) buttons.add(action("Navegar") { navigate(t) })
        if (t.phone != null) buttons.add(action("Ligar") { call(t) })
        if (!t.done) buttons.add(if (t.isMeeting) action("Iniciar", primary = true) { startClient(t) } else action("Terminar", primary = true) { askClose(t) })
        buttons.forEachIndexed { i, b -> acts.addView(b, weight().apply { if (i > 0) leftMargin = dp(8) }) }
        col.full(acts)
        // 14/12/2026: reagendar e eliminar na app, sempre com justificação (fica na ficha da empresa).
        if (!t.done) {
            col.gap(8)
            val more = hbox()
            more.addView(action("Reagendar") { askReschedule(t) }, weight())
            more.addView(action("Eliminar") { askCancel(t) }, weight().apply { leftMargin = dp(8) })
            col.full(more)
        }
        col.gap(12)
        val info = vbox().apply { background = rounded(surface, 14); setPadding(dp(12), dp(2), dp(12), dp(2)) }
        val rows = mutableListOf<Pair<String, String>>()
        t.nosOp?.let { rows.add("Oportunidade" to "OP $it") }
        t.stage?.let { rows.add("Etapa" to (stagePt[it] ?: it)) }
        t.person?.let { rows.add("Contacto" to it) }
        t.phone?.let { rows.add("Telefone" to it) }
        t.fullAddress?.let { rows.add("Morada" to it) }
        if (t.isMeeting || t.isCall) {
            val on = (t.isMeeting && settings.alarmMeetings) || (t.isCall && settings.alarmCalls)
            rows.add("Alarme" to (if (on) "${settings.alarmMinutes} min antes" else "Desligado"))
        }
        rows.forEachIndexed { i, (k, v) ->
            val r = hbox().apply { setPadding(0, dp(10), 0, dp(10)) }
            r.addView(text(k, 13f, muted), LinearLayout.LayoutParams(dp(110), WRAP_CONTENT))
            r.addView(text(v, 13f, ink, true).apply { gravity = Gravity.END }, weight())
            info.full(r)
            if (i < rows.size - 1) info.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(MATCH_PARENT, dp(1)))
        }
        if (rows.isNotEmpty()) col.full(info)
        t.description?.let { desc ->
            col.addView(section("Notas"))
            col.full(text(desc.split(" · ").joinToString("\n"), 14f, Color.parseColor("#333333")).apply {
                background = rounded(surface, 14); setPadding(dp(12), dp(10), dp(12), dp(10)); setLineSpacing(0f, 1.25f)
            })
        }
        return scroll(col)
    }

    // ───────── Em cliente ─────────
    private val prefs get() = getSharedPreferences("basecom", MODE_PRIVATE)

    private fun clientTask(): Task? {
        val id = prefs.getString("clientTask", null) ?: return null
        return data?.tasks?.find { it.id == id && !it.done }
    }

    private fun elapsedMs(): Long {
        val start = prefs.getLong("clientStart", 0)
        if (start == 0L) return 0
        val pausedTotal = prefs.getLong("clientPausedMs", 0)
        val pauseAt = prefs.getLong("clientPauseAt", 0)
        val end = if (pauseAt > 0) pauseAt else System.currentTimeMillis()
        return maxOf(0, end - start - pausedTotal)
    }

    private fun clock(ms: Long): String {
        val s = ms / 1000
        return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, (s / 60) % 60, s % 60) else "%02d:%02d".format(s / 60, s % 60)
    }

    private fun startClient(t: Task) {
        if (prefs.getString("clientTask", null) != t.id) {
            prefs.edit().putString("clientTask", t.id).putLong("clientStart", System.currentTimeMillis())
                .putLong("clientPausedMs", 0).putLong("clientPauseAt", 0).putString("clientNote", "").apply()
        }
        clientView = true
        render()
    }

    private fun clientScreen(t: Task): View {
        val dim = Color.parseColor("#9A9AA0")
        val col = vbox().apply { setBackgroundColor(ink); setPadding(dp(18), dp(10), dp(18), dp(18)) }
        val paused = prefs.getLong("clientPauseAt", 0) > 0
        val top = hbox()
        top.addView(text("‹ Minimizar", 15f, dim, true).apply { setPadding(0, dp(8), 0, dp(8)); setOnClickListener { clientView = false; render() } }, weight())
        top.addView(text(if (paused) "Em pausa" else "● A decorrer", 14f, orange, true))
        col.full(top)
        col.addView(text("EM CLIENTE · ${t.type.uppercase()}", 11f, orange, true).apply { letterSpacing = 0.05f; setPadding(0, dp(10), 0, 0) })
        col.addView(text(t.company, 21f, Color.WHITE, true))
        val timer = text(clock(elapsedMs()), 58f, Color.WHITE, true).apply { gravity = Gravity.CENTER; setPadding(0, dp(16), 0, dp(6)) }
        col.full(timer)
        val bar = hbox().apply { background = rounded(Color.parseColor("#2A2A2C"), 4) }
        val fill = View(this).apply { background = rounded(orange, 4) }
        val rest = View(this)
        bar.addView(fill, LinearLayout.LayoutParams(0, dp(6), 0f))
        bar.addView(rest, LinearLayout.LayoutParams(0, dp(6), 1f))
        col.full(bar)
        val startAt = LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(prefs.getLong("clientStart", System.currentTimeMillis())), LISBON)
        val until = startAt.plusMinutes(t.minutes.toLong())
        val times = hbox().apply { setPadding(0, dp(6), 0, 0) }
        times.addView(text("Início ${hhmm(startAt)}", 12f, dim), weight())
        times.addView(text("Previsto até ${hhmm(until)}", 12f, dim))
        col.full(times)
        col.gap(18)
        t.fullAddress?.let { col.addView(text(it, 13f, dim)); col.gap(4) }
        t.person?.let { col.addView(text("Contacto: $it", 13f, dim)); col.gap(12) }
        col.addView(text("Nota rápida", 12f, dim, true))
        col.gap(6)
        val note = EditText(this).apply {
            setText(prefs.getString("clientNote", "") ?: "")
            hint = "Escrever ou ditar (microfone do teclado)"
            setHintTextColor(Color.parseColor("#6E6E73")); setTextColor(Color.WHITE); textSize = 15f
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            minLines = 4; gravity = Gravity.TOP or Gravity.START
            background = rounded(Color.parseColor("#1C1C1E"), 14); setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) { prefs.edit().putString("clientNote", s?.toString() ?: "").apply() }
            })
        }
        col.full(note)
        col.addView(View(this), LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        val bottom = hbox()
        bottom.addView(action(if (paused) "Retomar" else "Pausa", dark = true) { togglePause() }, weight(1f))
        bottom.addView(action("Terminar e registar", primary = true) { finishClient(t, note.text.toString()) }, weight(2.2f).apply { leftMargin = dp(8) })
        col.full(bottom)

        val tick = object : Runnable {
            override fun run() {
                val ms = elapsedMs()
                timer.text = clock(ms)
                val frac = (ms.toFloat() / (t.minutes * 60_000f)).coerceIn(0f, 1f)
                fill.layoutParams = LinearLayout.LayoutParams(0, dp(6), frac)
                rest.layoutParams = LinearLayout.LayoutParams(0, dp(6), 1f - frac)
                fill.background = rounded(if (ms > t.minutes * 60_000L) red else orange, 4)
                bar.requestLayout()
                handler.postDelayed(this, 1000)
            }
        }
        ticker = tick
        handler.post(tick)
        return scroll(col)
    }

    private fun stopTicker() { ticker?.let { handler.removeCallbacks(it) }; ticker = null }

    private fun togglePause() {
        val p = prefs
        val at = p.getLong("clientPauseAt", 0)
        if (at > 0) p.edit().putLong("clientPausedMs", p.getLong("clientPausedMs", 0) + (System.currentTimeMillis() - at)).putLong("clientPauseAt", 0).apply()
        else p.edit().putLong("clientPauseAt", System.currentTimeMillis()).apply()
        render()
    }

    private fun finishClient(t: Task, note: String) {
        if (note.trim().length < 3) { toast("Escreva uma nota curta do que ficou combinado (fica na ficha da empresa)."); return }
        val text = "Reunião em cliente (${clock(elapsedMs())}): ${note.trim()}"
        closeTask(t, text) {
            prefs.edit().remove("clientTask").remove("clientStart").remove("clientPausedMs").remove("clientPauseAt").remove("clientNote").apply()
            clientView = false; detail = null
            toast("Reunião terminada. O resultado da oportunidade regista-se no CRM.")
        }
    }

    private fun askClose(t: Task) {
        val input = EditText(this).apply { hint = "O que ficou feito?"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_MULTI_LINE; minLines = 2 }
        val box = FrameLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input) }
        AlertDialog.Builder(this).setTitle("Terminar «${t.type}»").setMessage(t.company).setView(box)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Terminar") { _, _ ->
                val n = input.text.toString().trim()
                if (n.length < 3) toast("Escreva o feedback da tarefa.") else closeTask(t, n) { detail = null; toast("Tarefa terminada.") }
            }.show()
    }

    private fun askReschedule(t: Task) {
        val d0 = t.due
        android.app.DatePickerDialog(this, { _, y, m, d ->
            android.app.TimePickerDialog(this, { _, h, min ->
                val at = LocalDateTime.of(y, m + 1, d, h, min)
                val input = EditText(this).apply { hint = "Justificação (obrigatório)"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_MULTI_LINE; minLines = 2 }
                val box = FrameLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input) }
                AlertDialog.Builder(this).setTitle("Reagendar «${t.type}»").setMessage("${t.company}\nNova data: ${"%02d/%02d/%04d %02d:%02d".format(d, m + 1, y, h, min)}").setView(box)
                    .setNegativeButton("Voltar", null)
                    .setPositiveButton("Reagendar") { _, _ ->
                        val why = input.text.toString().trim()
                        if (why.length < 5) { toast("Escreva a justificação do reagendamento."); return@setPositiveButton }
                        val iso = at.atZone(LISBON).toInstant().toString()
                        taskAction({ api.rescheduleTask(t.id, iso, why) }) { detail = null; toast("Reagendada.") }
                    }.show()
            }, d0.hour, d0.minute, true).show()
        }, d0.year, d0.monthValue - 1, d0.dayOfMonth).apply { datePicker.minDate = System.currentTimeMillis() - 1000 }.show()
    }

    private fun askCancel(t: Task) {
        val input = EditText(this).apply { hint = "Motivo (obrigatório)"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_MULTI_LINE; minLines = 2 }
        val box = FrameLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input) }
        AlertDialog.Builder(this).setTitle("Eliminar «${t.type}»").setMessage(t.company).setView(box)
            .setNegativeButton("Voltar", null)
            .setPositiveButton("Eliminar") { _, _ ->
                val why = input.text.toString().trim()
                if (why.length < 5) toast("Escreva o motivo.") else taskAction({ api.cancelTask(t.id, why) }) { detail = null; toast("Eliminada.") }
            }.show()
    }

    private fun taskAction(work: () -> Unit, after: () -> Unit) {
        Thread {
            val err = try { work(); null } catch (e: Exception) { e.message ?: "erro" }
            runOnUiThread { if (err != null) toast("Não foi possível: $err") else { after(); render(); load() } }
        }.start()
    }

    private fun closeTask(t: Task, note: String, after: () -> Unit) {
        Thread {
            val err = try { api.closeTask(t.id, note); null } catch (e: Exception) { e.message ?: "erro" }
            runOnUiThread {
                if (err != null) toast("Não foi possível terminar: $err")
                else { after(); render(); load() }
            }
        }.start()
    }

    // ───────── Navegar e Ligar ─────────
    private fun navigate(t: Task) {
        val q = Uri.encode(t.fullAddress ?: t.company)
        val first = if (settings.waze) Uri.parse("https://waze.com/ul?q=$q&navigate=yes") else Uri.parse("google.navigation:q=$q")
        try { startActivity(Intent(Intent.ACTION_VIEW, first)) }
        catch (_: ActivityNotFoundException) {
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=$q"))) } catch (_: ActivityNotFoundException) { toast("Não há nenhuma app de mapas instalada.") }
        }
    }

    private fun call(t: Task) {
        if (t.done) { toast("Esta tarefa já está feita. Para voltar a ligar, use o CRM."); return }
        if (checkSelfPermission(android.Manifest.permission.CALL_PHONE) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(PhoneService.ESSENTIAL, 3); toast("Dê a autorização de fazer chamadas e carregue outra vez em Ligar."); return
        }
        toast("A pedir a chamada ao CRM…")
        Thread {
            val r = try { Result.success(api.callTask(t.id)) } catch (e: Exception) { Result.failure<org.json.JSONObject>(e) }
            runOnUiThread {
                r.onSuccess { j ->
                    // 14/12/2026: a própria app marca o número (antes esperava pelo pedido do CRM e no OPPO nada acontecia).
                    val phone = j.optString("phone")
                    if (phone.isBlank()) { toast("Esta empresa não tem um telefone válido."); return@onSuccess }
                    PhoneService.track(this, j.optString("callId"))
                    try { startActivity(Intent(Intent.ACTION_CALL, Uri.fromParts("tel", phone, null))) }
                    catch (e: Exception) { toast("Não foi possível ligar: ${e.message}") }
                }
                r.onFailure { toast("Não foi possível ligar: ${it.message}") }
            }
        }.start()
    }

    // ───────── Mais › Definições ─────────
    // ───────── Marcar reunião (11/12/2026) ─────────
    private fun openMeetingForm(day: LocalDate? = null) {
        val m = MeetingDraft()
        if (day != null && !day.isBefore(today())) m.date = day
        draft = m; render()
        Thread {
            try {
                val r = api.meetingForm()
                val list = r.optJSONArray("statuses")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
                runOnUiThread { if (draft === m) { m.statuses = list; m.status = list.getOrNull(1) ?: list.firstOrNull() ?: ""; render() } }
            } catch (e: Exception) { runOnUiThread { if (draft === m) { m.msg = e.message ?: "Sem ligação ao CRM."; render() } } }
        }.start()
    }

    private fun lookupNif(m: MeetingDraft) {
        val nif = m.nif.filter { it.isDigit() }
        if (nif.length != 9) { m.msg = "O NIF tem 9 algarismos."; render(); return }
        m.msg = "A procurar…"; render()
        Thread {
            try {
                val r = api.meetingNif(nif)
                runOnUiThread {
                    // 14/12/2026: NIF válido que não está no CRM — a empresa é criada ao guardar a marcação.
                    if (!r.optBoolean("found")) {
                        m.companyId = null; m.isNew = r.optBoolean("nifValid")
                        m.msg = if (m.isNew) "Empresa nova no CRM: escreva o nome e os dados. Ao guardar, a empresa é criada." else "Este NIF não é válido. Verifique-o."
                    }
                    else {
                        m.isNew = false
                        val c = r.getJSONObject("company")
                        fun s(k: String) = if (c.isNull(k)) "" else c.optString(k)
                        m.companyId = s("id"); m.companyName = s("name"); m.address = s("address"); m.postalCode = s("postalCode"); m.municipality = s("municipality"); m.kind = s("kind").ifBlank { "NN" }
                        m.decisors = r.optJSONArray("decisors")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
                        m.phones = r.optJSONArray("phones")?.let { a -> (0 until a.length()).map { val p = a.getJSONObject(it); p.getString("value") to (if (p.isNull("person")) null else p.optString("person")) } } ?: emptyList()
                        if (m.decisor.isBlank()) m.decisor = m.decisors.firstOrNull() ?: ""
                        if (m.phone.isBlank()) m.phone = m.phones.firstOrNull()?.first ?: ""
                        m.msg = null
                    }
                    render()
                }
            } catch (e: Exception) { runOnUiThread { m.msg = e.message ?: "Sem ligação ao CRM."; render() } }
        }.start()
    }

    private fun meetingScreen(m: MeetingDraft): View {
        val col = vbox().apply { setPadding(dp(16), dp(12), dp(16), dp(28)) }
        val top = hbox()
        top.addView(text("Marcar reunião", 22f, ink, true), weight())
        top.addView(link("Cancelar") { draft = null; render() })
        col.full(top)
        col.addView(text("Fica na sua Agenda. Tudo pode ser mudado.", 13f, muted))
        col.gap(10)
        m.msg?.let { col.full(banner(it, if (it.startsWith("A procurar")) muted else red, if (it.startsWith("A procurar")) surface else Color.parseColor("#FDECEC"))); col.gap(8) }

        fun input(label: String, value: String, type: Int = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, lines: Int = 1, set: (String) -> Unit): EditText {
            col.addView(text(label, 12f, muted, true).apply { setPadding(0, dp(8), 0, dp(4)) })
            val e = EditText(this).apply {
                setText(value); inputType = type; textSize = 16f; setTextColor(ink); minLines = lines
                if (lines > 1) { inputType = type or InputType.TYPE_TEXT_FLAG_MULTI_LINE; gravity = Gravity.TOP or Gravity.START }
                background = rounded(surface, 12, line); setPadding(dp(12), dp(10), dp(12), dp(10))
                addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun afterTextChanged(s: Editable?) { set(s?.toString() ?: "") }
                })
            }
            col.full(e); return e
        }
        fun chips(items: List<Pair<String, String>>, onPick: (String) -> Unit) {
            if (items.isEmpty()) return
            val row = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(6), 0, 0) }
            for ((value, label) in items) row.addView(text(label, 13f, orange, true).apply {
                background = rounded(soft, 10); setPadding(dp(10), dp(7), dp(10), dp(7)); setOnClickListener { onPick(value); render() }
            }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { bottomMargin = dp(6) })
            col.addView(row)
        }
        fun choice(label: String, options: List<Pair<String, String>>, current: String, set: (String) -> Unit) {
            col.addView(text(label, 12f, muted, true).apply { setPadding(0, dp(10), 0, dp(4)) })
            val seg = hbox().apply { background = rounded(surface, 11); setPadding(dp(3), dp(3), dp(3), dp(3)) }
            for ((id, l) in options) {
                val on = id == current
                seg.addView(text(l, 13f, if (on) ink else muted, on).apply {
                    gravity = Gravity.CENTER; setPadding(dp(4), dp(8), dp(4), dp(8)); if (on) background = rounded(Color.WHITE, 9)
                    setOnClickListener { set(id); render() }
                }, weight())
            }
            col.full(seg)
        }

        // NIF
        col.addView(text("NIF", 12f, muted, true).apply { setPadding(0, dp(4), 0, dp(4)) })
        val nifRow = hbox()
        val nifInput = EditText(this).apply {
            setText(m.nif); inputType = InputType.TYPE_CLASS_NUMBER; textSize = 18f; setTextColor(ink); hint = "9 algarismos"
            background = rounded(surface, 12, line); setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) { m.nif = s?.toString() ?: "" }
            })
        }
        nifRow.addView(nifInput, weight())
        nifRow.addView(action("Procurar", dark = true) { lookupNif(m) }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { leftMargin = dp(8) })
        col.full(nifRow)
        if (m.companyId == null && !m.isNew) {
            col.gap(16)
            col.addView(text("Escreva o NIF e carregue em «Procurar» para preencher os dados da empresa.", 14f, muted))
            return scroll(col)
        }

        input("Empresa", m.companyName) { m.companyName = it }
        input("Decisor", m.decisor, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS) { m.decisor = it }
        chips(m.decisors.filter { it != m.decisor }.map { it to it }) { m.decisor = it }
        input("Contacto direto", m.phone, InputType.TYPE_CLASS_PHONE) { m.phone = it }
        chips(m.phones.filter { it.first != m.phone }.map { it.first to (if (it.second != null) "${it.first} · ${it.second}" else it.first) }) { m.phone = it }
        input("Morada", m.address) { m.address = it }
        val pc = hbox()
        col.addView(text("Código postal · Concelho", 12f, muted, true).apply { setPadding(0, dp(8), 0, dp(4)) })
        fun small(v: String, h: String, set: (String) -> Unit) = EditText(this).apply {
            setText(v); hint = h; textSize = 16f; setTextColor(ink); background = rounded(surface, 12, line); setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) { set(s?.toString() ?: "") }
            })
        }
        pc.addView(small(m.postalCode, "0000-000") { m.postalCode = it }, weight(1f))
        pc.addView(small(m.municipality, "Concelho") { m.municipality = it }, weight(1.4f).apply { leftMargin = dp(8) })
        col.full(pc)

        // Data e hora
        col.addView(text("Data e hora", 12f, muted, true).apply { setPadding(0, dp(10), 0, dp(4)) })
        val dt = hbox()
        dt.addView(action(cap(dayShort(m.date))) {
            android.app.DatePickerDialog(this, { _, y, mo, d -> m.date = LocalDate.of(y, mo + 1, d); render() }, m.date.year, m.date.monthValue - 1, m.date.dayOfMonth)
                .apply { datePicker.minDate = System.currentTimeMillis() - 1000 }.show()
        }, weight(1.6f))
        dt.addView(action(m.time) {
            val (h, mi) = m.time.split(":").map { it.toInt() }
            android.app.TimePickerDialog(this, { _, hh, mm -> m.time = "%02d:%02d".format(hh, mm); render() }, h, mi, true).show()
        }, weight(1f).apply { leftMargin = dp(8) })
        col.full(dt)

        choice("Tipo", listOf("meeting" to "Reunião", "call" to "Chamada"), m.mode) { m.mode = it }
        choice("Tipologia", listOf("NC" to "NC", "NN" to "NN", "FC" to "FC"), m.kind) { m.kind = it }
        if (m.statuses.isNotEmpty()) {
            col.addView(text("Estado", 12f, muted, true).apply { setPadding(0, dp(10), 0, dp(4)) })
            col.full(action(m.status.ifBlank { "Escolher" }) {
                AlertDialog.Builder(this).setTitle("Estado da reunião").setItems(m.statuses.toTypedArray()) { _, i -> m.status = m.statuses[i]; render() }.show()
            })
        }
        input("Observações", m.note, lines = 3) { m.note = it }
        col.gap(18)
        col.full(action(if (m.saving) "A guardar…" else "Guardar reunião", primary = true) { if (!m.saving) saveMeeting(m) })
        return scroll(col)
    }

    private fun saveMeeting(m: MeetingDraft) {
        val id = m.companyId
        if (id == null && !m.isNew) return
        if (id == null && m.companyName.trim().length < 2) { m.msg = "Escreva o nome da empresa."; render(); return }
        val at = try { LocalDateTime.of(m.date, java.time.LocalTime.parse(m.time)).atZone(LISBON).toOffsetDateTime().format(java.time.format.DateTimeFormatter.ISO_OFFSET_DATE_TIME) } catch (_: Exception) { null }
        if (at == null) { m.msg = "Indique a data e a hora."; render(); return }
        val body = org.json.JSONObject().apply { if (id != null) put("companyId", id) else put("nif", m.nif) }.put("mode", m.mode).put("at", at).put("status", m.status.ifBlank { m.statuses.firstOrNull() ?: "Agendado" })
            .put("kind", m.kind).put("companyName", m.companyName.trim()).put("decisor", m.decisor.trim()).put("phone", m.phone.trim())
            .put("address", m.address.trim()).put("postalCode", m.postalCode.trim()).put("municipality", m.municipality.trim()).put("note", m.note.trim())
        m.saving = true; m.msg = null; render()
        Thread {
            try {
                api.createMeeting(body)
                runOnUiThread { draft = null; toast("Reunião marcada para ${dayShort(m.date)} às ${m.time}."); load(); render() }
            } catch (e: Exception) { runOnUiThread { m.saving = false; m.msg = e.message ?: "Não foi possível guardar."; render() } }
        }.start()
    }

    private fun moreScreen(): View {
        val col = vbox().apply { setPadding(dp(16), dp(14), dp(16), dp(24)) }
        col.addView(text("Definições", 24f, ink, true))
        col.addView(section("Alarmes da Agenda"))
        val g1 = group()
        g1.switchRow("Alarme antes das reuniões", settings.alarmMeetings) { settings.alarmMeetings = it; reschedule() }
        g1.valueRow("Quanto tempo antes", "${settings.alarmMinutes} min ›") {
            val opts = listOf(5, 10, 15, 30, 60)
            settings.alarmMinutes = opts[(opts.indexOf(settings.alarmMinutes) + 1) % opts.size]; reschedule(); render()
        }
        g1.switchRow("Alarme antes das chamadas", settings.alarmCalls) { settings.alarmCalls = it; reschedule() }
        g1.switchRow("Vibrar", settings.vibrate, last = true) { settings.vibrate = it }
        col.full(g1)
        col.addView(text("Cada comercial liga ou desliga o seu alarme. Não altera nada nos outros telemóveis.", 12f, muted).apply { setPadding(dp(2), dp(6), 0, 0) })
        val am = getSystemService(AlarmManager::class.java)
        if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
            col.gap(8)
            col.full(banner("Para o alarme tocar à hora certa, autorize «Alarmes e lembretes». Toque aqui.", ink, soft).apply {
                setOnClickListener { try { startActivity(Intent(AndroidSettings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$packageName"))) } catch (_: Exception) {} }
            })
        }
        col.addView(section("Navegação"))
        val g2 = group()
        g2.valueRow("Abrir moradas em", (if (settings.waze) "Waze" else "Google Maps") + " ›", last = true) { settings.waze = !settings.waze; render() }
        col.full(g2)
        col.addView(section("Ligação ao CRM"))
        val g3 = group()
        g3.valueRow("Telefone do CRM e emparelhamento", "›") { startActivity(Intent(this, MainActivity::class.java)) }
        g3.valueRow("Atualizar a Agenda agora", if (loading) "a atualizar…" else "›", last = true) { load(); render() }
        col.full(g3)
        col.gap(18)
        val who = data?.userName ?: api.userName ?: ""
        col.addView(text("BASECOM · versão ${packageManager.getPackageInfo(packageName, 0).versionName}" + (if (who.isNotBlank()) " · $who" else ""), 12f, muted).apply { gravity = Gravity.CENTER }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        return scroll(col)
    }

    private fun reschedule() { data?.let { Alarms.schedule(this, it.tasks) } }

    private fun group() = vbox().apply { background = rounded(surface, 14); setPadding(dp(12), 0, dp(12), 0) }

    private fun LinearLayout.divider(last: Boolean) { if (!last) addView(View(context).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(MATCH_PARENT, dp(1))) }

    private fun LinearLayout.switchRow(label: String, value: Boolean, last: Boolean = false, onChange: (Boolean) -> Unit) {
        val r = hbox().apply { setPadding(0, dp(6), 0, dp(6)) }
        r.addView(text(label, 14f, ink), weight())
        r.addView(Switch(context).apply {
            isChecked = value
            thumbTintList = android.content.res.ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(orange, Color.WHITE))
            trackTintList = android.content.res.ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(Color.parseColor("#FFB98F"), Color.parseColor("#D1D1D6")))
            setOnCheckedChangeListener { _, on -> onChange(on) }
        })
        full(r)
        divider(last)
    }

    private fun LinearLayout.valueRow(label: String, value: String, last: Boolean = false, onClick: () -> Unit) {
        val r = hbox().apply { setPadding(0, dp(13), 0, dp(13)); setOnClickListener { onClick() } }
        r.addView(text(label, 14f, ink), weight())
        r.addView(text(value, 14f, ink, true))
        full(r)
        divider(last)
    }

}
