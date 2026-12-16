"use client"
import { PageLoader } from "../../components/PageLoader"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { supabase } from "../../lib/supabase"
import { requireSessionProfile } from "../../lib/session-profile"
import { AppSidebar } from "../../components/AppSidebar"
import { DatePickerField } from "../../components/DatePickerField"
import { Icon } from "../../components/Icons"
import { CloseIcon, SideDrawer, drawerBarStyle, drawerBodyStyle } from "../../components/SideDrawer"
import {
  resumenVacaciones, diasPorAnios, antiguedadDesdeIngreso, periodoPorIngreso, diaMesLargo,
  businessDaysInclusive, describirRango,
} from "../../lib/vacaciones"

type Employee = {
  id: string
  nombre: string
  apellido_paterno: string
  apellido_materno: string | null
  nickname: string | null
  email: string
  puesto: string
  sueldo_mensual: number
  fecha_ingreso: string
  cumpleanos: string | null
  vac_anios: number | null
  vac_mes_reseteo: number | null
  vac_dias_base: number | null
  vac_ultimo_reset_anio: number | null
}

type SalaryChange = {
  id: string
  employee_id: string
  sueldo_anterior: number | null
  sueldo_nuevo: number
  effective_date: string
  applied: boolean
  created_at: string
}

type EmployeeForm = {
  nombre: string
  apellido_paterno: string
  apellido_materno: string
  nickname: string
  email: string
  puesto: string
  sueldo_mensual: string
  fecha_ingreso: string
  cumpleanos: string
  vac_dias_base: string
}

const emptyForm: EmployeeForm = {
  nombre: "",
  apellido_paterno: "",
  apellido_materno: "",
  nickname: "",
  email: "",
  puesto: "",
  sueldo_mensual: "",
  fecha_ingreso: "",
  cumpleanos: "",
  vac_dias_base: "0",
}

export default function EmpleadosPage() {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [vacRangesByEmp, setVacRangesByEmp] = useState<Record<string, { start_date: string; end_date: string }[]>>({})
  const [profile, setProfile] = useState<any>(null)
  const [form, setForm] = useState<EmployeeForm>(emptyForm)
  const [editingId, setEditingId] = useState("")
  const [editForm, setEditForm] = useState<EmployeeForm>(emptyForm)
  const [menuOpen, setMenuOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [salaryChanges, setSalaryChanges] = useState<SalaryChange[]>([])
  const [adjustingId, setAdjustingId] = useState("")
  const [adjustMonto, setAdjustMonto] = useState("")
  const [adjustFecha, setAdjustFecha] = useState("")
  const [savingAdjust, setSavingAdjust] = useState(false)
  const [buscar, setBuscar] = useState("")
  // Panel lateral: la ficha de una persona, su edición o un alta nueva
  const [panel, setPanel] = useState<null | { tipo: "ver" | "editar"; id: string } | { tipo: "nuevo" }>(null)

  const isAdmin = profile?.role === "admin"
  // Editor premium entra pero solo ve/edita vacaciones (sin sueldos)
  const vacOnly = profile?.role === "editor_premium"
  const canSeeSalary = isAdmin

  useEffect(() => {
    function checkMobile() {
      setIsMobile(window.innerWidth < 768)
    }

    checkMobile()
    window.addEventListener("resize", checkMobile)
    return () => window.removeEventListener("resize", checkMobile)
  }, [])

  async function loadPage() {
    const auth = await requireSessionProfile()
    if (!auth) return

    const myProfile = auth.profile

    if (myProfile.role !== "admin" && myProfile.role !== "editor_premium") {
      window.location.href = "/"
      return
    }

    setProfile(myProfile)

    // Aplicar aumentos programados cuya fecha ya llegó (solo admin)
    const todayStr = new Date().toLocaleDateString("sv")
    const { data: pendientes } = myProfile.role === "admin"
      ? await supabase
          .from("employee_salary_changes")
          .select("*")
          .eq("applied", false)
          .lte("effective_date", todayStr)
      : { data: null }

    if (pendientes && pendientes.length > 0) {
      const latestByEmp: Record<string, SalaryChange> = {}
      for (const change of pendientes as SalaryChange[]) {
        const current = latestByEmp[change.employee_id]
        if (!current || change.effective_date > current.effective_date) {
          latestByEmp[change.employee_id] = change
        }
      }
      for (const change of Object.values(latestByEmp)) {
        await supabase
          .from("employee_compensation")
          .upsert({ employee_id: change.employee_id, sueldo_mensual: change.sueldo_nuevo, updated_at: new Date().toISOString() })
      }
      await supabase
        .from("employee_salary_changes")
        .update({ applied: true })
        .in("id", pendientes.map((p) => p.id))
    }

    const [{ data, error }, { data: changes }] = await Promise.all([
      supabase
        .from("employees")
        .select("*")
        .order("nombre", { ascending: true })
        .order("apellido_paterno", { ascending: true }),
      myProfile.role === "admin"
        ? supabase
            .from("employee_salary_changes")
            .select("*")
            .order("effective_date", { ascending: false })
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
    ])

    if (error) return alert(error.message)

    // Vacaciones del calendario por empleado (para descontar días)
    const { data: vacAssign } = await supabase
      .from("vacation_employees")
      .select("employee_id, vacations(start_date, end_date)")
    const rangesByEmp: Record<string, { start_date: string; end_date: string }[]> = {}
    for (const va of (vacAssign as any[]) || []) {
      const v = va.vacations
      if (!v?.start_date || !v?.end_date) continue
      ;(rangesByEmp[va.employee_id] ||= []).push({ start_date: v.start_date, end_date: v.end_date })
    }
    setVacRangesByEmp(rangesByEmp)

    // Sueldos (solo admin): vienen de una tabla aparte protegida
    const emps = (data || []) as unknown as Employee[]
    if (myProfile.role === "admin") {
      const { data: comp } = await supabase
        .from("employee_compensation")
        .select("employee_id, sueldo_mensual")
      const compMap = new Map((comp || []).map((c: any) => [c.employee_id, Number(c.sueldo_mensual)]))
      for (const e of emps) e.sueldo_mensual = compMap.get(e.id) ?? 0
    }

    // Reinicio automático: si pasó el mes de reseteo, sube años y limpia base
    for (const e of emps) {
      if (e.vac_mes_reseteo == null || e.vac_anios == null) continue
      const r = resumenVacaciones(e, rangesByEmp[e.id] || [])
      if (r.needsReset) {
        await supabase.from("employees")
          .update({ vac_anios: r.newAnios, vac_dias_base: 0, vac_ultimo_reset_anio: r.startISO.slice(0, 4) })
          .eq("id", e.id)
        e.vac_anios = r.newAnios
        e.vac_dias_base = 0
        e.vac_ultimo_reset_anio = parseInt(r.startISO.slice(0, 4))
      }
    }

    setEmployees(emps)
    setSalaryChanges((changes as SalaryChange[]) || [])
  }

  useEffect(() => {
    loadPage()
  }, [])

  function buildPayload(values: EmployeeForm) {
    const sueldo = Number(values.sueldo_mensual)

    if (
      !values.nombre.trim() ||
      !values.apellido_paterno.trim() ||
      !values.email.trim() ||
      !values.puesto.trim() ||
      !values.fecha_ingreso ||
      Number.isNaN(sueldo) ||
      sueldo < 0
    ) {
      alert("Completa nombre, apellido paterno, email, puesto, sueldo y fecha de ingreso")
      return null
    }

    const { anios, mesReseteo } = antiguedadDesdeIngreso(values.fecha_ingreso)

    return {
      nombre: values.nombre.trim(),
      apellido_paterno: values.apellido_paterno.trim(),
      apellido_materno: values.apellido_materno.trim() || null,
      nickname: values.nickname.trim() || null,
      email: values.email.trim().toLowerCase(),
      puesto: values.puesto.trim(),
      fecha_ingreso: values.fecha_ingreso,
      cumpleanos: values.cumpleanos.trim() || null,
      vac_anios: anios,
      vac_mes_reseteo: mesReseteo,
      vac_dias_base: values.vac_dias_base.trim() !== "" ? parseFloat(values.vac_dias_base) : 0,
    }
  }

  async function createEmployee(): Promise<boolean> {
    const payload = buildPayload(form)
    if (!payload) return false

    const { data: created, error } = await supabase.from("employees").insert(payload).select("id").single()
    if (error) { alert(error.message); return false }

    // Sueldo en la tabla protegida
    if (created) {
      await supabase.from("employee_compensation")
        .upsert({ employee_id: created.id, sueldo_mensual: Number(form.sueldo_mensual) || 0, updated_at: new Date().toISOString() })
    }

    setForm(emptyForm)
    await loadPage()
    return true
  }

  function startEdit(employee: Employee) {
    setEditingId(employee.id)
    setEditForm({
      nombre: employee.nombre,
      apellido_paterno: employee.apellido_paterno,
      apellido_materno: employee.apellido_materno || "",
      nickname: employee.nickname || "",
      email: employee.email,
      puesto: employee.puesto,
      sueldo_mensual: String(employee.sueldo_mensual),
      fecha_ingreso: employee.fecha_ingreso,
      cumpleanos: employee.cumpleanos || "",
      vac_dias_base: employee.vac_dias_base != null ? String(employee.vac_dias_base) : "0",
    })
  }

  function cancelEdit() {
    setEditingId("")
    setEditForm(emptyForm)
  }

  async function saveEmployee(id: string): Promise<boolean> {
    let payload: Record<string, unknown> | null
    if (vacOnly) {
      // Editor premium: corrige la fecha de ingreso y los días ya tomados;
      // años y mes de reinicio se derivan de la fecha de ingreso.
      if (!editForm.fecha_ingreso) { alert("Captura la fecha de ingreso"); return false }
      const { anios, mesReseteo } = antiguedadDesdeIngreso(editForm.fecha_ingreso)
      payload = {
        fecha_ingreso: editForm.fecha_ingreso,
        vac_anios: anios,
        vac_mes_reseteo: mesReseteo,
        vac_dias_base: editForm.vac_dias_base.trim() !== "" ? parseFloat(editForm.vac_dias_base) : 0,
      }
    } else {
      payload = buildPayload(editForm)
    }
    if (!payload) return false
    // Si cambió la fecha de ingreso, el periodo vigente se recalcula desde ahí:
    // se marca como ya iniciado para que no se cuente un "reinicio" de más.
    const antes = employees.find((e) => e.id === id)
    if (antes && antes.fecha_ingreso !== editForm.fecha_ingreso) {
      payload.vac_ultimo_reset_anio = periodoPorIngreso(editForm.fecha_ingreso).startYear
    }

    const { error } = await supabase.from("employees").update(payload).eq("id", id)
    if (error) { alert(error.message); return false }

    // Sueldo (solo admin) en la tabla protegida
    if (!vacOnly && isAdmin) {
      await supabase.from("employee_compensation")
        .upsert({ employee_id: id, sueldo_mensual: Number(editForm.sueldo_mensual) || 0, updated_at: new Date().toISOString() })
    }

    cancelEdit()
    await loadPage()
    return true
  }

  async function deleteEmployee(id: string, fullName: string): Promise<boolean> {
    if (!confirm(`¿Eliminar a ${fullName}? Esta acción no se puede deshacer.`)) {
      return false
    }

    const { error } = await supabase.from("employees").delete().eq("id", id)

    if (error) { alert(error.message); return false }

    if (editingId === id) cancelEdit()
    await loadPage()
    return true
  }

  function startAdjust(employee: Employee) {
    setAdjustingId(employee.id)
    setAdjustMonto("")
    setAdjustFecha("")
    if (editingId === employee.id) cancelEdit()
  }

  function cancelAdjust() {
    setAdjustingId("")
    setAdjustMonto("")
    setAdjustFecha("")
  }

  async function saveAdjust(employee: Employee) {
    const monto = Number(adjustMonto)

    if (!adjustMonto.trim() || Number.isNaN(monto) || monto < 0) {
      alert("Ingresa la nueva cantidad mensual")
      return
    }
    if (!adjustFecha) {
      alert("Selecciona a partir de qué día se aplicará el ajuste")
      return
    }

    setSavingAdjust(true)
    const todayStr = new Date().toLocaleDateString("sv")
    const applyNow = adjustFecha <= todayStr

    const { error } = await supabase.from("employee_salary_changes").insert({
      employee_id: employee.id,
      sueldo_anterior: employee.sueldo_mensual,
      sueldo_nuevo: monto,
      effective_date: adjustFecha,
      applied: applyNow,
    })

    if (error) {
      setSavingAdjust(false)
      return alert(error.message)
    }

    if (applyNow) {
      const { error: updateError } = await supabase
        .from("employee_compensation")
        .upsert({ employee_id: employee.id, sueldo_mensual: monto, updated_at: new Date().toISOString() })
      if (updateError) {
        setSavingAdjust(false)
        return alert(updateError.message)
      }
    }

    setSavingAdjust(false)
    cancelAdjust()
    await loadPage()
  }

  async function logout() {
    await supabase.auth.signOut()
    window.location.href = "/login"
  }

  function formatSalary(value: number) {
    return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 }).format(value)
  }

  function fullName(employee: Employee) {
    return [employee.nombre, employee.apellido_paterno, employee.apellido_materno].filter(Boolean).join(" ")
  }

  // ── Lo que se calcula de cada persona ──────────────────────────────────────
  const hoyISO = new Date().toLocaleDateString("sv")

  const personas = useMemo(() => employees.map((e) => {
    const rangos = vacRangesByEmp[e.id] || []
    const configurado = e.vac_mes_reseteo != null && e.vac_anios != null
    const vac = configurado ? resumenVacaciones(e, rangos) : null
    return {
      e,
      nombre: fullName(e),
      corto: `${e.nombre} ${e.apellido_paterno}`,
      anios: e.fecha_ingreso ? antiguedadDesdeIngreso(e.fecha_ingreso).anios : 0,
      vac,
      rangos: [...rangos].sort((a, b) => a.start_date.localeCompare(b.start_date)),
      fuera: rangos.find((r) => r.start_date <= hoyISO && r.end_date >= hoyISO) || null,
      cumpleEn: e.cumpleanos ? diasHasta(e.cumpleanos) : null,
      aniversarioEn: e.fecha_ingreso ? diasHasta(e.fecha_ingreso) : null,
    }
  }), [employees, vacRangesByEmp, hoyISO])

  type Persona = (typeof personas)[number]

  const visibles = useMemo(() => {
    const q = normalizar(buscar)
    if (!q) return personas
    return personas.filter((p) =>
      normalizar([p.nombre, p.e.nickname, p.e.puesto, p.e.email].filter(Boolean).join(" ")).includes(q))
  }, [personas, buscar])

  // Lo que viene: quién está fuera o se va pronto, cumpleaños y aniversarios
  const proximas = useMemo(() => {
    const vacaciones = personas.flatMap((p) => p.rangos
      .filter((r) => r.end_date >= hoyISO && diasEntre(hoyISO, r.start_date) <= 30)
      .map((r) => ({ p, r, ahora: r.start_date <= hoyISO })))
      .sort((a, b) => a.r.start_date.localeCompare(b.r.start_date))
    const cumples = personas.filter((p) => p.cumpleEn != null && p.cumpleEn <= 30)
      .sort((a, b) => a.cumpleEn! - b.cumpleEn!)
    const aniversarios = personas
      .filter((p) => p.aniversarioEn != null && p.aniversarioEn <= 30 && aniosAlCumplir(p.e.fecha_ingreso) >= 1)
      .sort((a, b) => a.aniversarioEn! - b.aniversarioEn!)
    return { vacaciones, cumples, aniversarios }
  }, [personas, hoyISO])

  const abierta = panel && panel.tipo !== "nuevo" ? personas.find((p) => p.e.id === panel.id) || null : null

  function abrir(p: Persona) {
    cancelAdjust()
    setPanel({ tipo: "ver", id: p.e.id })
  }

  function cerrarPanel() {
    cancelAdjust()
    cancelEdit()
    setPanel(null)
  }

  function editar(p: Persona) {
    cancelAdjust()
    startEdit(p.e)
    setPanel({ tipo: "editar", id: p.e.id })
  }

  function nuevo() {
    cancelAdjust()
    setForm(emptyForm)
    setPanel({ tipo: "nuevo" })
  }

  if (!profile) return <PageLoader />

  // ── Tarjetas de arriba ──────────────────────────────────────────────────────
  const tarjetaVacaciones = (
    <Tarjeta titulo="Vacaciones" icono="sun" vacio="Nadie de vacaciones en los próximos 30 días">
      {proximas.vacaciones.slice(0, 4).map(({ p, r, ahora }) => (
        <Renglon key={p.e.id + r.start_date} color={ahora ? "#34C759" : "#C7C7CC"} fuerte={ahora} nombre={p.corto} onClick={() => abrir(p)}
          detalle={ahora ? `fuera hasta el ${fechaCorta(r.end_date)}` : describirRango(r.start_date, r.end_date).replace(/ \d{4}$/, "")} />
      ))}
    </Tarjeta>
  )
  const tarjetaCumples = (
    <Tarjeta titulo="Cumpleaños" icono="cal" vacio="Ninguno en los próximos 30 días">
      {proximas.cumples.slice(0, 4).map((p) => (
        <Renglon key={p.e.id} color="#FF2D55" fuerte nombre={p.corto} onClick={() => abrir(p)}
          detalle={`${fechaCorta(p.e.cumpleanos!)} · ${cuando(p.cumpleEn!)}`} />
      ))}
    </Tarjeta>
  )
  const tarjetaAniversarios = (
    <Tarjeta titulo="Aniversarios" icono="check" vacio="Ninguno en los próximos 30 días">
      {proximas.aniversarios.slice(0, 4).map((p) => {
        const n = aniosAlCumplir(p.e.fecha_ingreso)
        return (
          <Renglon key={p.e.id} color="#F5B800" fuerte nombre={p.corto} onClick={() => abrir(p)}
            detalle={`${n} año${n === 1 ? "" : "s"} · ${cuando(p.aniversarioEn!)}`} />
        )
      })}
    </Tarjeta>
  )
  // En celular, lo mismo en una sola tarjeta ordenada por fecha
  const proximosDias = [
    ...proximas.vacaciones.filter((v) => v.ahora || diasEntre(hoyISO, v.r.start_date) <= 10).map((v) => ({
      clave: `v${v.p.e.id}${v.r.start_date}`, en: v.ahora ? 0 : diasEntre(hoyISO, v.r.start_date), p: v.p, color: "#34C759",
      detalle: v.ahora ? `de vacaciones hasta el ${fechaCorta(v.r.end_date)}` : `de vacaciones ${cuando(diasEntre(hoyISO, v.r.start_date))}`,
    })),
    ...proximas.cumples.filter((p) => p.cumpleEn! <= 10).map((p) => ({
      clave: `c${p.e.id}`, en: p.cumpleEn!, p, color: "#FF2D55", detalle: `cumpleaños ${cuando(p.cumpleEn!)}`,
    })),
    ...proximas.aniversarios.filter((p) => p.aniversarioEn! <= 10).map((p) => ({
      clave: `a${p.e.id}`, en: p.aniversarioEn!, p, color: "#F5B800",
      detalle: `${aniosAlCumplir(p.e.fecha_ingreso)} años ${cuando(p.aniversarioEn!)}`,
    })),
  ].sort((a, b) => a.en - b.en)

  const columnas = canSeeSalary
    ? "minmax(200px, 1.6fr) 130px minmax(170px, 1fr) 110px 150px 20px"
    : "minmax(200px, 1.6fr) 130px minmax(170px, 1fr) 110px 20px"

  return (
    <div style={appShellStyle}>
      <AppSidebar
        profile={profile}
        user={null}
        isAdmin={isAdmin}
        isMobile={isMobile}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen(!menuOpen)}
        onMenuClose={() => setMenuOpen(false)}
        onLogout={logout}
      />

      <main style={{ ...mainStyle, padding: isMobile ? "calc(20px + env(safe-area-inset-top)) 16px 24px" : "30px 28px 40px" }}>
        <header style={{ ...encabezadoStyle, flexWrap: isMobile ? "wrap" : "nowrap" }}>
          <div>
            <h1 style={pageTitleStyle}>Empleados</h1>
            <p style={pageSubtitleStyle}>{employees.length} persona{employees.length === 1 ? "" : "s"}</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginLeft: isMobile ? 0 : "auto", width: isMobile ? "100%" : undefined }}>
            <label className="mac-search" style={{ width: isMobile ? "auto" : 220, flex: isMobile ? 1 : undefined }}>
              <Icon name="search" size={14} />
              <input type="search" placeholder="Buscar persona" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar persona" />
            </label>
            {!vacOnly && (
              <button type="button" onClick={nuevo} className="mac-cap mac-cap-blue" style={{ flexShrink: 0 }}>
                <Icon name="plus" size={14} stroke={2.2} />
                Nuevo empleado
              </button>
            )}
          </div>
        </header>

        {employees.length > 0 && (isMobile ? (
          proximosDias.length > 0 && (
            <div style={{ ...tarjetaStyle, marginBottom: 14 }}>
              <p style={tarjetaTituloStyle}>Próximos días</p>
              {proximosDias.map((x) => (
                <Renglon key={x.clave} color={x.color} fuerte nombre={x.p.corto} detalle={x.detalle} onClick={() => abrir(x.p)} />
              ))}
            </div>
          )
        ) : (
          <div style={tarjetasStyle}>
            {tarjetaVacaciones}
            {tarjetaCumples}
            {tarjetaAniversarios}
          </div>
        ))}

        <div role="table" aria-label="Plantilla" style={{ borderTop: "1px solid var(--sep)" }}>
          {!isMobile && employees.length > 0 && (
            <div role="row" style={{ ...filaCabezaStyle, gridTemplateColumns: columnas }}>
              <span role="columnheader">Persona</span>
              <span role="columnheader">Antigüedad</span>
              <span role="columnheader">Vacaciones disponibles</span>
              <span role="columnheader">Cumpleaños</span>
              {canSeeSalary && <span role="columnheader">Sueldo</span>}
              <span />
            </div>
          )}

          {employees.length === 0 ? (
            <p style={vacioStyle}>Sin empleados registrados</p>
          ) : visibles.length === 0 ? (
            <p style={vacioStyle}>Nadie coincide con “{buscar}”</p>
          ) : visibles.map((p) => {
            const aumento = salaryChanges.find((c) => c.employee_id === p.e.id && !c.applied)
            const sel = abierta?.e.id === p.e.id
            return (
              <button
                key={p.e.id}
                type="button"
                role="row"
                onClick={() => abrir(p)}
                className="fila-persona"
                data-sel={sel}
                style={{ ...filaStyle, gridTemplateColumns: isMobile ? "minmax(0, 1fr) auto" : columnas, minHeight: isMobile ? 64 : 58 }}
              >
                <span style={personaStyle}>
                  <Iniciales e={p.e} />
                  <span style={{ minWidth: 0 }}>
                    <span style={nombreStyle}>{p.corto}</span>
                    <span style={subStyle}>{p.e.puesto}</span>
                  </span>
                </span>

                {!isMobile && (
                  <span>
                    {p.e.fecha_ingreso ? (p.anios === 0 ? "Primer año" : `${p.anios} año${p.anios === 1 ? "" : "s"}`) : "—"}
                    {p.e.fecha_ingreso && <span style={subStyle}>desde {mesAnio(p.e.fecha_ingreso)}</span>}
                  </span>
                )}

                <VacacionesCelda p={p} alinear={isMobile ? "end" : "start"} />

                {!isMobile && (
                  <span>
                    {p.e.cumpleanos ? fechaCorta(p.e.cumpleanos) : "—"}
                    {p.cumpleEn != null && p.cumpleEn <= 30 && (
                      <span style={{ ...subStyle, color: "#E0245E" }}>{cuando(p.cumpleEn)}</span>
                    )}
                  </span>
                )}

                {!isMobile && canSeeSalary && (
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>
                    {formatSalary(p.e.sueldo_mensual)}
                    {aumento && (
                      <span style={{ ...subStyle, color: "#B25000" }}>
                        {formatSalary(aumento.sueldo_nuevo)} desde el {fechaCorta(aumento.effective_date)}
                      </span>
                    )}
                  </span>
                )}

                {!isMobile && <span style={{ color: "#C7C7CC", display: "grid", placeItems: "center" }}><Icon name="right" size={14} /></span>}
              </button>
            )
          })}
        </div>
      </main>

      {/* ── Ficha de una persona ── */}
      {panel?.tipo === "ver" && abierta && (
        <SideDrawer onClose={cerrarPanel} label={`Ficha de ${abierta.nombre}`}>
          <Barra onClose={cerrarPanel}>
            <button type="button" onClick={() => editar(abierta)} className="mac-cap mac-cap-blue">
              {vacOnly ? "Editar ingreso y vacaciones" : "Editar"}
            </button>
            {canSeeSalary && (
              <MenuMas opciones={[{ label: "Borrar empleado", danger: true, onClick: async () => {
                if (await deleteEmployee(abierta.e.id, abierta.nombre)) cerrarPanel()
              } }]} />
            )}
          </Barra>
          <div style={drawerBodyStyle}>
            <div style={heroStyle}>
              <Iniciales e={abierta.e} tamano={72} />
              <h2 style={heroNombreStyle}>{abierta.nombre}</h2>
              <p style={{ margin: "3px 0 0", color: "#6E6E73", fontSize: 14 }}>{abierta.e.puesto}</p>
            </div>

            <Seccion titulo="Vacaciones">
              {abierta.vac ? (
                <div style={grupoStyle}>
                  <div style={{ padding: "16px 14px 14px", textAlign: "center" }}>
                    <p style={{ margin: 0, fontSize: 32, fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1.05, color: colorVacaciones(abierta.vac.restantes, true) }}>
                      {abierta.vac.restantes} día{abierta.vac.restantes === 1 ? "" : "s"}
                    </p>
                    <p style={{ margin: "4px 0 0", color: "#6E6E73" }}>
                      disponibles de {abierta.vac.corresponden} en este periodo · {abierta.vac.tomados} tomado{abierta.vac.tomados === 1 ? "" : "s"}
                    </p>
                    <Barrita restantes={abierta.vac.restantes} total={abierta.vac.corresponden} ancho="100%" alto={6} />
                  </div>
                  <Dato etiqueta="Ingreso">{abierta.e.fecha_ingreso ? fechaLarga(abierta.e.fecha_ingreso) : "—"}</Dato>
                  <Dato etiqueta="Periodo">{fechaCortaAnio(abierta.vac.startISO)} al {fechaCortaAnio(abierta.vac.endISO)}</Dato>
                  <Dato etiqueta="Se reinician">{fechaLarga(abierta.vac.reseteoISO)}</Dato>
                  {(abierta.e.vac_dias_base || 0) > 0 && (
                    <Dato etiqueta="Tomados antes de registrarlos">{abierta.e.vac_dias_base}</Dato>
                  )}
                </div>
              ) : (
                <p style={notaStyle}>Sin configurar. Captura su fecha de ingreso en “Editar” y los días se calculan solos.</p>
              )}
            </Seccion>

            {abierta.vac && (() => {
              const vac = abierta.vac
              const delPeriodo = abierta.rangos.filter((r) => r.end_date >= vac.startISO && r.start_date <= vac.endISO)
              return (
                <Seccion titulo="Tomadas en este periodo">
                  {delPeriodo.length === 0 ? (
                    <p style={notaStyle}>Ninguna registrada en el calendario.</p>
                  ) : (
                    <div style={grupoStyle}>
                      {delPeriodo.map((r) => {
                        const dias = businessDaysInclusive(r.start_date < vac.startISO ? vac.startISO : r.start_date, r.end_date > vac.endISO ? vac.endISO : r.end_date)
                        const estado = r.start_date > hoyISO ? " · próximas" : r.end_date >= hoyISO ? " · ahora" : ""
                        return (
                          <Dato key={r.start_date + r.end_date} etiqueta={<span style={{ color: "#1D1D1F" }}>{describirRango(r.start_date, r.end_date)}</span>} tenue>
                            {dias} día{dias === 1 ? "" : "s"}{estado}
                          </Dato>
                        )
                      })}
                    </div>
                  )}
                </Seccion>
              )
            })()}

            <Seccion titulo="Datos">
              <div style={grupoStyle}>
                <Dato etiqueta="Correo">{abierta.e.email}</Dato>
                {abierta.e.nickname && <Dato etiqueta="Nickname">{abierta.e.nickname}</Dato>}
                <Dato etiqueta="Ingreso">
                  {abierta.e.fecha_ingreso ? fechaLarga(abierta.e.fecha_ingreso) : "—"}
                  {abierta.e.fecha_ingreso && (
                    <span style={subStyle}>{abierta.anios === 0 ? "Primer año en Retro" : `${abierta.anios} año${abierta.anios === 1 ? "" : "s"} en Retro`}</span>
                  )}
                </Dato>
                <Dato etiqueta="Cumpleaños">{abierta.e.cumpleanos ? diaMesLargo(abierta.e.cumpleanos) : "—"}</Dato>
              </div>
            </Seccion>

            {canSeeSalary && (() => {
              const historia = salaryChanges.filter((c) => c.employee_id === abierta.e.id)
              const programado = historia.find((c) => !c.applied)
              const ajustando = adjustingId === abierta.e.id
              return (
                <Seccion titulo="Sueldo" nota="solo admin">
                  <div style={grupoStyle}>
                    <div style={{ padding: "16px 14px 12px", textAlign: "center" }}>
                      <p style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-0.03em", fontVariantNumeric: "tabular-nums" }}>{formatSalary(abierta.e.sueldo_mensual)}</p>
                      <p style={{ margin: "3px 0 0", color: "#6E6E73" }}>al mes</p>
                    </div>
                    {programado && (
                      <div style={{ ...datoStyle, flexDirection: "column", alignItems: "flex-start", gap: 2, background: "#FFF4E0", color: "#B25000" }}>
                        <span style={{ fontSize: 12.5 }}>Aumento programado</span>
                        <span><strong>{formatSalary(programado.sueldo_nuevo)}</strong> a partir del {fechaLarga(programado.effective_date)}</span>
                      </div>
                    )}
                    {historia.filter((c) => c.applied).map((c) => (
                      <Dato key={c.id} etiqueta={fechaCortaAnio(c.effective_date)}>
                        {c.sueldo_anterior != null ? `${formatSalary(c.sueldo_anterior)} → ` : ""}{formatSalary(c.sueldo_nuevo)}
                      </Dato>
                    ))}
                    {ajustando ? (
                      <div style={{ ...datoStyle, display: "grid", gap: 10 }}>
                        <Field label="Nueva cantidad mensual">
                          <input type="number" min="0" step="0.01" placeholder="0.00" value={adjustMonto}
                            onChange={(e) => setAdjustMonto(e.target.value)} style={inputStyle} />
                        </Field>
                        <DatePickerField label="Se aplica a partir de" value={adjustFecha} labelStyle={fieldLabelStyle} onChange={setAdjustFecha} />
                        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                          <button type="button" onClick={cancelAdjust} className="mac-cap" style={{ background: "var(--fill)" }}>Cancelar</button>
                          <button type="button" onClick={() => saveAdjust(abierta.e)} disabled={savingAdjust} className="mac-cap mac-cap-blue" style={{ opacity: savingAdjust ? 0.6 : 1 }}>
                            {savingAdjust ? "Guardando…" : "Guardar ajuste"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" onClick={() => startAdjust(abierta.e)} style={{ ...datoStyle, ...ligaStyle }}>
                        Programar un ajuste
                      </button>
                    )}
                  </div>
                  {historia.length === 0 && !ajustando && (
                    <p style={{ ...notaStyle, marginTop: 8 }}>Sin ajustes registrados desde su ingreso.</p>
                  )}
                </Seccion>
              )
            })()}
          </div>
        </SideDrawer>
      )}

      {/* ── Editar o dar de alta ── */}
      {(panel?.tipo === "nuevo" || (panel?.tipo === "editar" && abierta)) && (
        <SideDrawer onClose={cerrarPanel} label={panel.tipo === "nuevo" ? "Nuevo empleado" : `Editar a ${abierta?.nombre}`}>
          <Barra onClose={panel.tipo === "nuevo" ? cerrarPanel : () => { cancelEdit(); setPanel({ tipo: "ver", id: panel.id }) }}>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 600, marginRight: "auto", paddingLeft: 4 }}>
              {panel.tipo === "nuevo" ? "Nuevo empleado" : abierta?.nombre}
            </p>
          </Barra>
          <div style={drawerBodyStyle}>
            <EmployeeFormFields
              values={panel.tipo === "nuevo" ? form : editForm}
              onChange={panel.tipo === "nuevo" ? setForm : setEditForm}
              vacOnly={panel.tipo === "editar" && vacOnly}
              conSueldo={panel.tipo === "nuevo" ? canSeeSalary : canSeeSalary && !vacOnly}
            />
          </div>
          <div style={pieDrawerStyle}>
            {panel.tipo === "nuevo" ? (
              <>
                <button type="button" onClick={cerrarPanel} className="mac-cap" style={{ background: "var(--fill)" }}>Cancelar</button>
                <button type="button" onClick={async () => { if (await createEmployee()) cerrarPanel() }} className="mac-cap mac-cap-blue">Agregar</button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => { cancelEdit(); setPanel({ tipo: "ver", id: panel.id }) }} className="mac-cap" style={{ background: "var(--fill)" }}>Cancelar</button>
                <button type="button" onClick={async () => { if (await saveEmployee(panel.id)) setPanel({ tipo: "ver", id: panel.id }) }} className="mac-cap mac-cap-blue">Guardar</button>
              </>
            )}
          </div>
        </SideDrawer>
      )}
    </div>
  )
}

// ── Fechas ────────────────────────────────────────────────────────────────────

const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
const MES_LARGO = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
const partes = (iso: string) => iso.slice(0, 10).split("-").map(Number)
const fechaCorta = (iso: string) => { const [, m, d] = partes(iso); return `${d} ${MES[m - 1]}` }
const fechaCortaAnio = (iso: string) => { const [y, m, d] = partes(iso); return `${d} ${MES[m - 1]} ${y}` }
const fechaLarga = (iso: string) => { const [y, m, d] = partes(iso); return `${d} de ${MES_LARGO[m - 1]} de ${y}` }
const mesAnio = (iso: string) => { const [y, m] = partes(iso); return `${MES[m - 1]} ${y}` }
const mediodia = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12)

function diasEntre(desdeISO: string, hastaISO: string): number {
  const [y1, m1, d1] = partes(desdeISO)
  const [y2, m2, d2] = partes(hastaISO)
  return Math.round((mediodia(y2, m2, d2).getTime() - mediodia(y1, m1, d1).getTime()) / 86400000)
}

/** Días que faltan para la próxima vez que cae esta fecha (cumpleaños, aniversario). */
function diasHasta(iso: string): number {
  const [, m, d] = partes(iso)
  const hoy = new Date()
  const base = mediodia(hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate())
  let proxima = mediodia(hoy.getFullYear(), m, d)
  if (proxima < base) proxima = mediodia(hoy.getFullYear() + 1, m, d)
  return Math.round((proxima.getTime() - base.getTime()) / 86400000)
}

/** Años que cumple en Retro en su próximo aniversario. */
function aniosAlCumplir(fechaIngreso: string): number {
  const [y, m, d] = partes(fechaIngreso)
  const hoy = new Date()
  const base = mediodia(hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate())
  const anio = mediodia(hoy.getFullYear(), m, d) < base ? hoy.getFullYear() + 1 : hoy.getFullYear()
  return anio - y
}

const cuando = (dias: number) => (dias === 0 ? "hoy" : dias === 1 ? "mañana" : `en ${dias} días`)

const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim()

const colorVacaciones = (restantes: number, texto = false) =>
  restantes <= 0 ? "#D70015" : restantes <= 3 ? (texto ? "#B25000" : "#FF9500") : texto ? "#248A3D" : "#34C759"

// ── Piezas ───────────────────────────────────────────────────────────────────

function Iniciales({ e, tamano = 36 }: { e: Employee; tamano?: number }) {
  const letras = `${e.nombre.charAt(0)}${e.apellido_paterno.charAt(0)}`.toUpperCase()
  return (
    <span className="in-mono" style={{ width: tamano, height: tamano, fontSize: tamano * 0.37 }} aria-hidden>
      {letras}
    </span>
  )
}

function Barrita({ restantes, total, ancho = 130, alto = 5 }: { restantes: number; total: number; ancho?: number | string; alto?: number }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (restantes / total) * 100)) : 0
  return (
    <span style={{ display: "block", width: ancho, maxWidth: "100%", height: alto, marginTop: alto > 5 ? 12 : 0, borderRadius: alto, background: "rgba(0,0,0,0.07)", overflow: "hidden" }}>
      <span style={{ display: "block", width: `${pct}%`, height: "100%", borderRadius: alto, background: colorVacaciones(restantes) }} />
    </span>
  )
}

function VacacionesCelda({ p, alinear }: {
  p: { vac: ReturnType<typeof resumenVacaciones> | null; fuera: { end_date: string } | null }
  alinear: "start" | "end"
}) {
  if (!p.vac) return <span style={{ color: "#A1A1A6", textAlign: alinear === "end" ? "right" : "left" }}>Sin configurar</span>
  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 5, alignItems: alinear === "end" ? "flex-end" : "flex-start", minWidth: 0 }}>
      <span><strong style={{ fontWeight: 600 }}>{p.vac.restantes}</strong> de {p.vac.corresponden} días</span>
      {p.fuera ? (
        <span style={fueraStyle}><Icon name="sun" size={12} /> De vacaciones hasta el {fechaCorta(p.fuera.end_date)}</span>
      ) : (
        <Barrita restantes={p.vac.restantes} total={p.vac.corresponden} ancho={alinear === "end" ? 110 : 130} />
      )}
    </span>
  )
}

function Tarjeta({ titulo, icono, vacio, children }: { titulo: string; icono: "sun" | "cal" | "check"; vacio: string; children: ReactNode[] }) {
  return (
    <section style={tarjetaStyle}>
      <p style={tarjetaTituloStyle}><Icon name={icono} size={15} /> {titulo}</p>
      {children.length > 0 ? children : <p style={{ ...notaStyle, padding: "6px 0 10px" }}>{vacio}</p>}
    </section>
  )
}

function Renglon({ color, nombre, detalle, fuerte, onClick }: { color: string; nombre: string; detalle: string; fuerte?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="renglon-tarjeta" style={renglonStyle}>
      <span style={{ width: 8, height: 8, borderRadius: 4, background: color, flexShrink: 0 }} />
      <span style={{ fontWeight: fuerte ? 600 : 400, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nombre}</span>
      <span style={{ marginLeft: "auto", color: "#6E6E73", fontSize: 12.5, whiteSpace: "nowrap" }}>{detalle}</span>
    </button>
  )
}

function Barra({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <div style={{ ...drawerBarStyle, position: "relative", zIndex: 2 }}>
      <button type="button" onClick={onClose} className="mac-cap mac-cap-round" aria-label="Cerrar">
        <CloseIcon />
      </button>
      <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", minWidth: 0 }}>{children}</div>
    </div>
  )
}

function MenuMas({ opciones }: { opciones: { label: string; onClick: () => void; danger?: boolean }[] }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div style={{ position: "relative" }}>
      <button type="button" onClick={() => setAbierto((v) => !v)} className="mac-cap mac-cap-round" aria-label="Más opciones" aria-expanded={abierto}>
        <Icon name="more" size={15} />
      </button>
      {abierto && (
        <>
          <div style={{ position: "fixed", inset: 0 }} onClick={() => setAbierto(false)} />
          <div className="mac-menu" style={{ minWidth: 180 }}>
            {opciones.map((o) => (
              <button key={o.label} type="button" onClick={() => { setAbierto(false); o.onClick() }} style={o.danger ? { color: "#D70015" } : undefined}>
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function Seccion({ titulo, nota, children }: { titulo: string; nota?: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 20 }}>
      <h3 style={seccionTituloStyle}>
        {titulo}
        {nota && <span style={{ marginLeft: "auto", fontWeight: 400, color: "#A1A1A6" }}>{nota}</span>}
      </h3>
      {children}
    </section>
  )
}

function Dato({ etiqueta, tenue, children }: { etiqueta: ReactNode; tenue?: boolean; children: ReactNode }) {
  return (
    <div style={datoStyle}>
      <span style={{ color: "#6E6E73", flexShrink: 0 }}>{etiqueta}</span>
      <span style={{ marginLeft: "auto", textAlign: "right", color: tenue ? "#6E6E73" : "#1D1D1F", minWidth: 0, overflowWrap: "anywhere" }}>{children}</span>
    </div>
  )
}

function EmployeeFormFields({
  values,
  onChange,
  vacOnly = false,
  conSueldo = true,
}: {
  values: EmployeeForm
  onChange: (values: EmployeeForm) => void
  vacOnly?: boolean
  conSueldo?: boolean
}) {
  function updateField(field: keyof EmployeeForm, value: string) {
    onChange({ ...values, [field]: value })
  }

  const vacaciones = (
    <>
      <h3 style={seccionTituloStyle}>Vacaciones</h3>
      <div style={{ display: "grid", gap: 12 }}>
        <Field label="Días que le corresponden">
          <AntiguedadAuto fechaIngreso={values.fecha_ingreso} />
        </Field>
        <Field label="Días que ya tomó en este periodo">
          <input type="number" min="0" step="0.5" value={values.vac_dias_base}
            onChange={(e) => updateField("vac_dias_base", e.target.value)} placeholder="0" style={inputStyle} />
          <span style={notaStyle}>Solo si tomó vacaciones antes de registrarlas en el calendario.</span>
        </Field>
      </div>
    </>
  )

  if (vacOnly) {
    return (
      <div style={{ display: "grid", gap: 10, paddingTop: 4 }}>
        <DatePickerField label="Fecha de ingreso" value={values.fecha_ingreso} labelStyle={fieldLabelStyle} onChange={(v) => updateField("fecha_ingreso", v)} />
        <span style={notaStyle}>Los días que le tocan y la fecha en que se reinician se calculan a partir de este día.</span>
        {vacaciones}
      </div>
    )
  }

  return (
    <div style={{ display: "grid", gap: 12, paddingTop: 4 }}>
      <h3 style={{ ...seccionTituloStyle, marginTop: 0 }}>Datos</h3>
      <Field label="Nombre">
        <input placeholder="Ej. María" value={values.nombre} onChange={(e) => updateField("nombre", e.target.value)} style={inputStyle} />
      </Field>
      <div style={dosStyle}>
        <Field label="Apellido paterno">
          <input placeholder="Ej. López" value={values.apellido_paterno} onChange={(e) => updateField("apellido_paterno", e.target.value)} style={inputStyle} />
        </Field>
        <Field label="Apellido materno">
          <input placeholder="Opcional" value={values.apellido_materno} onChange={(e) => updateField("apellido_materno", e.target.value)} style={inputStyle} />
        </Field>
      </div>
      <div style={dosStyle}>
        <Field label="Correo">
          <input type="email" placeholder="correo@empresa.com" value={values.email} onChange={(e) => updateField("email", e.target.value)} style={inputStyle} />
        </Field>
        <Field label="Nickname">
          <input placeholder="Opcional" value={values.nickname} onChange={(e) => updateField("nickname", e.target.value)} style={inputStyle} />
        </Field>
      </div>

      <h3 style={seccionTituloStyle}>Trabajo</h3>
      <div style={dosStyle}>
        <Field label="Puesto">
          <input placeholder="Ej. Productor" value={values.puesto} onChange={(e) => updateField("puesto", e.target.value)} style={inputStyle} />
        </Field>
        {conSueldo && (
          <Field label="Sueldo mensual">
            <input type="number" min="0" step="0.01" placeholder="0.00" value={values.sueldo_mensual} onChange={(e) => updateField("sueldo_mensual", e.target.value)} style={inputStyle} />
          </Field>
        )}
      </div>
      <div style={dosStyle}>
        <DatePickerField label="Fecha de ingreso" value={values.fecha_ingreso} labelStyle={fieldLabelStyle} onChange={(v) => updateField("fecha_ingreso", v)} />
        <DatePickerField label="Cumpleaños" value={values.cumpleanos} labelStyle={fieldLabelStyle} placeholder="Opcional" onChange={(v) => updateField("cumpleanos", v)} />
      </div>

      {vacaciones}
    </div>
  )
}

// Antigüedad/días que corresponden, calculados en vivo a partir de la fecha de
// ingreso — ya no se capturan a mano (ver lib/vacaciones.ts: antiguedadDesdeIngreso).
function AntiguedadAuto({ fechaIngreso }: { fechaIngreso: string }) {
  if (!fechaIngreso) {
    return <div style={{ ...inputStyle, color: "#86868B", cursor: "default", display: "flex", alignItems: "center" }}>Captura la fecha de ingreso primero</div>
  }
  const { anios } = antiguedadDesdeIngreso(fechaIngreso)
  const { endISO } = periodoPorIngreso(fechaIngreso)
  const sig = new Date(`${endISO}T12:00:00`)
  sig.setDate(sig.getDate() + 1)
  const reseteoISO = sig.toLocaleDateString("sv")
  return (
    <div style={{ ...inputStyle, height: "auto", padding: "8px 10px", display: "grid", gap: 2, cursor: "default", background: "var(--group)" }}>
      <span style={{ color: "#1D1D1F", fontWeight: 600 }}>{diasPorAnios(anios)} días al año</span>
      <span style={{ fontSize: 12, color: "#6E6E73" }}>
        {anios === 0 ? "Primer año" : `${anios} año${anios === 1 ? "" : "s"} de antigüedad`} · se reinician el {diaMesLargo(reseteoISO)}
      </span>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={fieldStyle}>
      <span style={fieldLabelStyle}>{label}</span>
      {children}
    </label>
  )
}

// ── Estilos ──────────────────────────────────────────────────────────────────

const appShellStyle: React.CSSProperties = { display: "flex", minHeight: "100vh" }

const mainStyle: React.CSSProperties = { flex: 1, minWidth: 0 }

const encabezadoStyle: React.CSSProperties = { display: "flex", alignItems: "flex-end", gap: 12, marginBottom: 18 }

const pageTitleStyle: React.CSSProperties = { margin: 0, color: "#1D1D1F", fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.1 }

const pageSubtitleStyle: React.CSSProperties = { margin: "4px 0 0", color: "#6E6E73", fontSize: 13 }

const tarjetasStyle: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginBottom: 22 }

const tarjetaStyle: React.CSSProperties = { border: "1px solid var(--sep)", borderRadius: 14, padding: "12px 14px 4px", minWidth: 0 }

const tarjetaTituloStyle: React.CSSProperties = { margin: "0 0 4px", display: "flex", alignItems: "center", gap: 7, color: "#6E6E73", fontSize: 13, fontWeight: 600 }

const renglonStyle: React.CSSProperties = {
  width: "100%", display: "flex", alignItems: "center", gap: 9, padding: "8px 0", border: "none",
  borderTop: "1px solid var(--sep)", background: "none", color: "#1D1D1F", fontFamily: "inherit", fontSize: 13, textAlign: "left", cursor: "pointer", minWidth: 0,
}

const filaCabezaStyle: React.CSSProperties = {
  display: "grid", alignItems: "center", gap: 14, height: 32, padding: "0 12px",
  borderBottom: "1px solid var(--sep)", color: "#86868B", fontSize: 11.5, fontWeight: 600,
}

const filaStyle: React.CSSProperties = {
  width: "100%", display: "grid", alignItems: "center", gap: 14, padding: "8px 12px", border: "none",
  borderBottom: "1px solid var(--sep)", background: "none", color: "#1D1D1F", fontFamily: "inherit", fontSize: 13.5,
  lineHeight: 1.35, textAlign: "left", cursor: "pointer",
}

const personaStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 11, minWidth: 0 }

const nombreStyle: React.CSSProperties = { display: "block", fontWeight: 600, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }

const subStyle: React.CSSProperties = { display: "block", marginTop: 1, color: "#6E6E73", fontSize: 12.5 }

const fueraStyle: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 9px", borderRadius: 999,
  background: "#E3F6E8", color: "#248A3D", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap",
}

const vacioStyle: React.CSSProperties = { margin: 0, padding: "28px 12px", color: "#86868B", textAlign: "center" }

const heroStyle: React.CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "0 0 4px" }

const heroNombreStyle: React.CSSProperties = { margin: "12px 0 0", fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.15 }

const seccionTituloStyle: React.CSSProperties = { margin: "8px 2px 7px", display: "flex", alignItems: "baseline", color: "#6E6E73", fontSize: 13, fontWeight: 600 }

const grupoStyle: React.CSSProperties = { borderRadius: 12, background: "var(--group)", overflow: "hidden" }

const datoStyle: React.CSSProperties = {
  display: "flex", alignItems: "flex-start", gap: 12, padding: "11px 14px",
  borderTop: "1px solid var(--sep)", fontSize: 14, lineHeight: 1.35,
}

const ligaStyle: React.CSSProperties = {
  width: "100%", border: "none", borderTop: "1px solid var(--sep)", background: "none",
  color: "var(--accent)", fontWeight: 600, textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 14,
}

const notaStyle: React.CSSProperties = { margin: 0, color: "#6E6E73", fontSize: 12.5, lineHeight: 1.45 }

const pieDrawerStyle: React.CSSProperties = {
  display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 18px",
  borderTop: "1px solid var(--sep)", flexShrink: 0,
}

const dosStyle: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }

const fieldStyle: React.CSSProperties = { display: "grid", gap: 5, minWidth: 0 }

const fieldLabelStyle: React.CSSProperties = { color: "#6E6E73", fontSize: 12.5 }

const inputStyle: React.CSSProperties = {
  width: "100%", height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.12)",
  background: "#FFFFFF", color: "#1D1D1F", fontSize: 14, boxSizing: "border-box", outline: "none",
}
