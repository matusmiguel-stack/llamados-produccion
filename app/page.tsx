"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Select from "react-select"
import FullCalendar from "@fullcalendar/react"
import dayGridPlugin from "@fullcalendar/daygrid"
import timeGridPlugin from "@fullcalendar/timegrid"
import interactionPlugin from "@fullcalendar/interaction"
import esLocale from "@fullcalendar/core/locales/es"
import { supabase } from "../lib/supabase"
import { requireSessionProfile } from "../lib/session-profile"
import { AppSidebar } from "../components/AppSidebar"
import { PageLoader } from "../components/PageLoader"
import { ProximosLlamados } from "../components/ProximosLlamados"
import { MobileCalendar } from "../components/MobileCalendar"
import { ESTATUS_LOOK } from "../components/AgendaCard"
import { EventDrawer, HeroTimes, PeopleList } from "../components/EventDrawer"
import { DrawerEmpty, DrawerSection, LocationMap } from "../components/SideDrawer"
import { Icon } from "../components/Icons"
import { PushNotificationManager } from "../components/PushNotificationManager"
import { DatePickerField } from "../components/DatePickerField"
import { CalendarSearch, type CalendarSearchItem } from "../components/CalendarSearch"
import {
  DraggableModalPanel,
  draggableModalHeaderStyle,
} from "../components/DraggableModalPanel"
import {
  ANNIVERSARY_EVENT_PREFIX,
  BIRTHDAY_EVENT_PREFIX,
  buildAnniversaryCalendarEvents,
  buildBirthdayCalendarEvents,
  employeeDisplayName,
} from "../lib/employee-dates"
import { puedeEventosPersonales } from "../lib/eventos-personales"

const VACATION_COLOR = "#34C759"
const VACATION_EVENT_PREFIX = "vacation:"
const BIRTHDAY_COLOR = "#FF2D55"
const ANNIVERSARY_COLOR = "#F5B800"
const JUNTA_EVENT_PREFIX = "junta:"
const JUNTA_COLOR = "#0B8A80"
const ENSAYO_EVENT_PREFIX = "ensayo:"
const ENSAYO_COLOR = "#FF9500"
const PERSONAL_EVENT_PREFIX = "personal:"
const PERSONAL_COLOR = "#8E8E93"
const LLAMADO_COLOR = "#0071E3"

// ── Colores del calendario ──────────────────────────────────────────────────
// Llamados y juntas son cápsulas sólidas: son lo que manda en el día. Lo de todo
// el día (vacaciones, cumpleaños…) va en tinte suave, y ensayos y personales con
// hora van sin fondo, con un punto. El estatus del llamado se lee en el estilo:
// tentativo = rayado, wrap = tinte, cancelado = tinte rojo tachado.
const TIPO: Record<"llamado" | "junta" | "ensayo" | "vacaciones" | "personal" | "cumple" | "aniv", { label: string; color: string; fondo: string; tinta: string }> = {
  llamado:    { label: "Llamado",     color: LLAMADO_COLOR,     fondo: "#E3EEFC", tinta: "#0058B0" },
  junta:      { label: "Junta",       color: JUNTA_COLOR,       fondo: "#DDF2EF", tinta: "#066A62" },
  ensayo:     { label: "Ensayo",      color: ENSAYO_COLOR,      fondo: "#FFF0DB", tinta: "#A65800" },
  vacaciones: { label: "Vacaciones",  color: VACATION_COLOR,    fondo: "#E1F5E6", tinta: "#1C7634" },
  personal:   { label: "Personal",    color: PERSONAL_COLOR,    fondo: "#EEEEF0", tinta: "#55555A" },
  cumple:     { label: "Cumpleaños",  color: BIRTHDAY_COLOR,    fondo: "#FFE3E9", tinta: "#BE1440" },
  aniv:       { label: "Aniversario", color: ANNIVERSARY_COLOR, fondo: "#FFF4CC", tinta: "#876400" },
}

function pintarEvento<T extends Record<string, any>>(ev: T, tipo: keyof typeof TIPO) {
  const t = TIPO[tipo]
  const punto = !ev.allDay && (tipo === "ensayo" || tipo === "personal")
  return {
    ...ev,
    sup: t.label,
    backgroundColor: t.fondo,
    borderColor: t.color,
    textColor: punto ? "#1D1D1F" : t.tinta,
    classNames: [punto ? "ev-dot" : "ev-tint"],
    stripColor: t.color,
  }
}

// Quita el emoji inicial de los títulos que vienen armados (cumpleaños, etc.)
function sinEmojiInicial(title: string) {
  return title.replace(/^\S+\s+/, (m) => (/[A-Za-z0-9ÁÉÍÓÚÑáéíóúñ]/.test(m) ? m : ""))
}

// Colores que la app ha guardado según el estatus. Si el llamado trae otro
// color, es uno elegido a mano y se respeta.
const STATUS_DEFAULT_COLORS = new Set([
  "#16a34a", "#dc2626", "#64748b", "#eab308", "#7c3aed",
  "#c2362b", "#8a8a8a", "#a86b00", "#131313", "#0071e3",
])

// Texto oscuro sobre colores claros (p. ej. un verde lima elegido a mano) y
// blanco sobre los oscuros, para que el título siempre se lea.
function textoSobre(hex: string) {
  const h = hex.replace("#", "")
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
  if ([r, g, b].some((v) => Number.isNaN(v))) return "#FFFFFF"
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  return lum > 0.4 ? "#1D1D1F" : "#FFFFFF"
}

function llamadoLook(shoot: { color?: string | null; status?: string | null }) {
  const t = TIPO.llamado
  const propio = String(shoot.color || "").toLowerCase()
  if (propio && !STATUS_DEFAULT_COLORS.has(propio)) {
    return { backgroundColor: shoot.color as string, borderColor: shoot.color as string, textColor: textoSobre(propio), classNames: ["ev-solid"], stripColor: shoot.color as string }
  }
  if (shoot.status === "confirmed") {
    return { backgroundColor: t.color, borderColor: t.color, textColor: "#FFFFFF", classNames: ["ev-solid"], stripColor: t.color }
  }
  if (shoot.status === "cancelled") {
    return { backgroundColor: "#FFE5E3", borderColor: "#FF3B30", textColor: "#C2140A", classNames: ["ev-tint", "ev-cancel"], stripColor: "#FF3B30" }
  }
  if (shoot.status === "wrap") {
    return { backgroundColor: t.fondo, borderColor: t.color, textColor: t.tinta, classNames: ["ev-wrap"], stripColor: "#8DBDF0" }
  }
  return { backgroundColor: t.fondo, borderColor: t.color, textColor: t.tinta, classNames: ["ev-tent"], stripColor: t.color }
}

// "Google Meet" a partir de la liga de la junta
function nombreDeReunion(link: string) {
  if (/meet\.google/i.test(link)) return "Google Meet"
  if (/zoom\.us/i.test(link)) return "Zoom"
  if (/teams\.(microsoft|live)/i.test(link)) return "Microsoft Teams"
  return "Reunión en línea"
}

// "Jueves 26 de noviembre de 2026"
function fechaLarga(fecha: string) {
  const t = new Date(`${String(fecha).slice(0, 10)}T12:00:00`).toLocaleDateString("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).replace(",", "")
  return t.charAt(0).toUpperCase() + t.slice(1)
}

function rangoLargo(inicio: string, fin?: string | null) {
  if (!fin || fin === inicio) return fechaLarga(inicio)
  return `${fechaLarga(inicio)} al ${fechaLarga(fin).replace(/^./, (c) => c.toLowerCase())}`
}

function inicialesDe(e: { nombre?: string | null; apellido_paterno?: string | null }) {
  return `${(e.nombre || "").charAt(0)}${(e.apellido_paterno || "").charAt(0)}`.toUpperCase()
}

function copiarTexto(texto: string, ok: string) {
  navigator.clipboard?.writeText(texto).then(() => alert(ok), () => alert("No se pudo copiar"))
}

// Nombre completo de un empleado (para el valor guardado de responsable)
function fullEmployeeName(e: { nombre: string; apellido_paterno?: string | null; apellido_materno?: string | null }) {
  return [e.nombre, e.apellido_paterno, e.apellido_materno].filter(Boolean).join(" ")
}

type CatalogClient = {
  id: string
  name: string
}

type CatalogSubfolder = {
  id: string
  client_id: string
  name: string
}

type CatalogProject = {
  id: string
  client_id: string
  subfolder_id: string
  name: string
}

function shootMatchesClientFilter(
  shoot: any,
  filterClientId: string,
  clients: CatalogClient[]
) {
  if (!filterClientId) return true

  if (shoot.client_id === filterClientId) return true

  const clientName = clients.find((client) => client.id === filterClientId)?.name
  return !shoot.client_id && !!clientName && shoot.client === clientName
}

function shootMatchesProjectFilter(
  shoot: any,
  filterProjectId: string,
  projects: CatalogProject[]
) {
  if (!filterProjectId) return true

  if (shoot.project_id === filterProjectId) return true

  const projectName = projects.find((project) => project.id === filterProjectId)?.name
  return !shoot.project_id && !!projectName && shoot.project === projectName
}

function resolveShootClientId(shoot: any, clients: CatalogClient[]) {
  if (shoot.client_id) return shoot.client_id

  return (
    clients.find((client) => client.name === shoot.client)?.id || ""
  )
}

function resolveShootSubfolderId(
  shoot: any,
  clientId: string,
  subfolderIdFromProject: string,
  subfolders: CatalogSubfolder[]
) {
  if (subfolderIdFromProject) return subfolderIdFromProject

  const scopedSubfolders = clientId
    ? subfolders.filter((subfolder) => subfolder.client_id === clientId)
    : subfolders

  if (scopedSubfolders.length === 1) return scopedSubfolders[0].id

  return ""
}

function resolveShootProjectId(
  shoot: any,
  subfolderId: string,
  projects: CatalogProject[]
) {
  if (shoot.project_id) return shoot.project_id

  const scopedProjects = subfolderId
    ? projects.filter((project) => project.subfolder_id === subfolderId)
    : projects

  return (
    scopedProjects.find((project) => project.name === shoot.project)?.id || ""
  )
}

// Cuántos meses extra se apilan debajo del mes actual al activar "months"
const STACK_OFFSETS = [1, 2]

function monthTitle(d: Date) {
  const mes = d.toLocaleDateString("es-MX", { month: "long" })
  return { mes: mes.charAt(0).toUpperCase() + mes.slice(1), anio: d.getFullYear() }
}

export default function Home() {
  const [isMobile, setIsMobile] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const calendarShellRef = useRef<HTMLDivElement>(null)
  const calendarRef = useRef<FullCalendar>(null)
  const dayNumberNavRef = useRef(false)
  const icsInputRef = useRef<HTMLInputElement>(null)

  // Vista de meses apilados: se dibuja como varios dayGridMonth uno debajo de
  // otro para que las filas crezcan y se vean TODOS los eventos.
  const [stackedMonths, setStackedMonths] = useState(false)
  // Columna "Próximos llamados": plegada por defecto para que el calendario use
  // todo el ancho; se recuerda en este navegador. La página solo se pinta en el
  // cliente (antes hay PageLoader), así que leer localStorage aquí es seguro.
  const [showProximos, setShowProximos] = useState(() => {
    try { return typeof window !== "undefined" && localStorage.getItem("calendario.proximos") === "1" } catch { return false }
  })
  const [detailCrewTab, setDetailCrewTab] = useState<"personal" | "tecnicos">("personal")
  function toggleProximos(open: boolean) {
    setShowProximos(open)
    try { localStorage.setItem("calendario.proximos", open ? "1" : "0") } catch {}
  }
  const [calViewType, setCalViewType] = useState("dayGridMonth")
  const [calMonthStart, setCalMonthStart] = useState<Date | null>(null)
  const [calEnd, setCalEnd] = useState<Date | null>(null)
  const [calTitle, setCalTitle] = useState("")
  const [calWeeks, setCalWeeks] = useState(5)
  const [calMenuOpen, setCalMenuOpen] = useState(false)
  // Hoja de búsqueda y filtros del celular
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  // Todos los eventos por tipo, aunque su casilla esté apagada: de aquí salen los conteos
  const [eventsByType, setEventsByType] = useState<Record<string, any[]>>({})
  // Día seleccionado en la vista móvil estilo iPhone: al picar un día se
  // resalta y abajo aparece la lista de sus eventos.
  const [mobileSelectedDay, setMobileSelectedDay] = useState<string>(() =>
    new Date().toLocaleDateString("sv")
  )
  // Tooltip de escritorio al pasar el mouse sobre un evento del calendario.
  const [hoverTip, setHoverTip] = useState<
    | null
    | { x: number; y: number; below: boolean; title: string; time: string; participants: string[] }
  >(null)

  const [events, setEvents] = useState<any[]>([])
  const [allShoots, setAllShoots] = useState<any[]>([])
  const [resources, setResources] = useState<any[]>([])
  const [shootResources, setShootResources] = useState<any[]>([])
  const [employees, setEmployees] = useState<any[]>([])
  const [shootEmployees, setShootEmployees] = useState<any[]>([])
  const [allClients, setAllClients] = useState<CatalogClient[]>([])
  const [allSubfolders, setAllSubfolders] = useState<CatalogSubfolder[]>([])
  const [allProjects, setAllProjects] = useState<CatalogProject[]>([])
  const [allVacations, setAllVacations] = useState<any[]>([])
  const [vacationEmployees, setVacationEmployees] = useState<any[]>([])
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<any>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [vacationDetailsOpen, setVacationDetailsOpen] = useState(false)
  const [selectedShoot, setSelectedShoot] = useState<any>(null)
  const [selectedVacation, setSelectedVacation] = useState<any>(null)
  const [showDupePicker, setShowDupePicker] = useState(false)
  const [dupeDate, setDupeDate] = useState("")
  const [duplicating, setDuplicating] = useState(false)
  const [liveConnected, setLiveConnected] = useState(false)

  const [entryMode, setEntryMode] = useState<"shoot" | "vacation" | "junta" | "ensayo" | "personal">("shoot")
  const [vacationStartDate, setVacationStartDate] = useState("")
  const [vacationEndDate, setVacationEndDate] = useState("")

  const [filterClient, setFilterClient] = useState("")
  const [filterSubfolder, setFilterSubfolder] = useState("")
  const [filterProject, setFilterProject] = useState("")
  const [filterStatus, setFilterStatus] = useState("")
  const [filterHumanResource, setFilterHumanResource] = useState("")
  const [showLlamados, setShowLlamados] = useState(true)
  const [showVacaciones, setShowVacaciones] = useState(true)
  const [showJuntas, setShowJuntas] = useState(true)
  const [showEnsayos, setShowEnsayos] = useState(true)
  const [showPersonal, setShowPersonal] = useState(true)
  const [showCumpleanos, setShowCumpleanos] = useState(true)
  const [showAniversarios, setShowAniversarios] = useState(true)

  const [selectedDate, setSelectedDate] = useState("")
  const [selectedEndDate, setSelectedEndDate] = useState("")
  const [title, setTitle] = useState("")
  const [clientId, setClientId] = useState("")
  const [subfolderId, setSubfolderId] = useState("")
  const [projectId, setProjectId] = useState("")
  const [location, setLocation] = useState("")
  const [address, setAddress] = useState("")
  const [publicNotes, setPublicNotes] = useState("")
  const [privateNotes, setPrivateNotes] = useState("")
  const [productionNotes, setProductionNotes] = useState("")
  const [status, setStatus] = useState("tentative")
  const [color, setColor] = useState("#0071E3")
  const [useCustomColor, setUseCustomColor] = useState(false)
  const [allDay, setAllDay] = useState(false)
  const [startTime, setStartTime] = useState("09:00")
  const [endTime, setEndTime] = useState("18:00")
  const [selectedResources, setSelectedResources] = useState<string[]>([])
  const [selectedEmployees, setSelectedEmployees] = useState<string[]>([])
  const [horarioAvanzada, setHorarioAvanzada] = useState("")

  // ── Juntas ─────────────────────────────────────────────────────────────────
  // ── Birthday / Anniversary preview ────────────────────────────────────────
  const [selectedDateEvent, setSelectedDateEvent] = useState<{ type: "birthday" | "anniversary"; employee: any; year: number } | null>(null)
  const [dateEventDetailsOpen, setDateEventDetailsOpen] = useState(false)

  const [allJuntas, setAllJuntas] = useState<any[]>([])
  const [juntaAttendeeMap, setJuntaAttendeeMap] = useState<Record<string, string[]>>({})
  const [selectedJunta, setSelectedJunta] = useState<any>(null)
  const [juntaDetailsOpen, setJuntaDetailsOpen] = useState(false)
  // junta form state
  const [juntaTipo, setJuntaTipo] = useState<"Brief" | "PPM" | "Junta Cliente" | "Junta Interna">("Brief")
  const [juntaDate, setJuntaDate] = useState("")
  const [juntaStartTime, setJuntaStartTime] = useState("09:00")
  const [juntaEndTime, setJuntaEndTime] = useState("")
  const [juntaTitulo, setJuntaTitulo] = useState("")
  const [juntaNotas, setJuntaNotas] = useState("")
  const [juntaLink, setJuntaLink] = useState("")
  const [juntaDireccion, setJuntaDireccion] = useState("")
  const [juntaMapsLink, setJuntaMapsLink] = useState("")
  const [juntaAttendees, setJuntaAttendees] = useState<string[]>([])
  const [juntaExternalEmails, setJuntaExternalEmails] = useState<string[]>([])
  const [juntaEmailInput, setJuntaEmailInput] = useState("")
  const [juntaRecurrente, setJuntaRecurrente] = useState(false)
  const [juntaRecurrenteSemanas, setJuntaRecurrenteSemanas] = useState(8)
  const [externalContacts, setExternalContacts] = useState<string[]>([])
  const [juntaAttendeeSearch, setJuntaAttendeeSearch] = useState("")
  const [juntaAttendeeDropOpen, setJuntaAttendeeDropOpen] = useState(false)
  const [savingEntry, setSavingEntry] = useState(false)

  // ── Ensayos (obra de teatro) — solo admin ─────────────────────────────────
  const [allEnsayos, setAllEnsayos] = useState<any[]>([])
  const [selectedEnsayo, setSelectedEnsayo] = useState<any>(null)
  const [ensayoDetailsOpen, setEnsayoDetailsOpen] = useState(false)
  const [ensayoTitulo, setEnsayoTitulo] = useState("")
  const [ensayoDate, setEnsayoDate] = useState("")
  const [ensayoStartTime, setEnsayoStartTime] = useState("09:00")
  const [ensayoEndTime, setEnsayoEndTime] = useState("")
  const [ensayoAllDay, setEnsayoAllDay] = useState(false)

  // ── Eventos personales (privados, solo para su dueño — ver lib/eventos-personales.ts) ──
  const [allPersonal, setAllPersonal] = useState<any[]>([])
  const [selectedPersonal, setSelectedPersonal] = useState<any>(null)
  const [personalDetailsOpen, setPersonalDetailsOpen] = useState(false)
  const [personalTitulo, setPersonalTitulo] = useState("")
  const [personalDate, setPersonalDate] = useState("")
  const [personalStartTime, setPersonalStartTime] = useState("09:00")
  const [personalEndTime, setPersonalEndTime] = useState("")
  const [personalAllDay, setPersonalAllDay] = useState(false)
  const [personalNotas, setPersonalNotas] = useState("")

  // ── Crear cliente inline ──────────────────────────────────────────────────
  const [showAddClient, setShowAddClient] = useState(false)
  const [newClientName, setNewClientName] = useState("")
  const [savingClient, setSavingClient] = useState(false)

  // ── Crear subcarpeta inline ───────────────────────────────────────────────
  const [showAddSubfolder, setShowAddSubfolder] = useState(false)
  const [newSubfolderName, setNewSubfolderName] = useState("")
  const [savingSubfolder, setSavingSubfolder] = useState(false)

  // ── Crear proyecto inline ─────────────────────────────────────────────────
  const [showAddProject, setShowAddProject] = useState(false)
  const [newProjectName, setNewProjectName] = useState("")
  const [savingProject, setSavingProject] = useState(false)

  // El recordatorio previo a juntas y llamados lo manda el servidor
  // (/api/cron/event-reminder, 10 min antes) como push real, así llega aunque
  // la app esté cerrada y SOLO a los participantes registrados. Antes se hacía
  // aquí con un setInterval, que únicamente funcionaba con el calendario
  // abierto y avisaba de todas las juntas a cualquiera que lo tuviera abierto.

  const canEdit = profile?.role === "admin" || profile?.role === "editor" || profile?.role === "editor_premium"
  const isAdmin = profile?.role === "admin"
  const isProductorRole = profile?.role === "productor"
  const canJunta = canEdit || isProductorRole
  const canManageJuntas = canJunta // admin, editor, editor_premium y productor pueden crear/editar/borrar juntas
  const canManageVacations = isAdmin || profile?.role === "editor_premium"
  const canPersonal = puedeEventosPersonales(profile?.email)
  // loadAll vive en el closure del primer render (profile aún null): el ref sí está al día.
  const canPersonalRef = useRef(false)
  canPersonalRef.current = canPersonal

  async function loadPersonalEvents() {
    const { data } = await supabase.from("personal_events").select("*").order("fecha", { ascending: true })
    setAllPersonal(data || [])
  }

  // Al saber quién es el usuario (tras la primera carga) trae sus eventos personales.
  useEffect(() => {
    if (canPersonal) loadPersonalEvents()
  }, [canPersonal])

  useEffect(() => {
    function checkMobile() {
      setIsMobile(window.innerWidth < 768)
    }

    checkMobile()
    window.addEventListener("resize", checkMobile)
    return () => window.removeEventListener("resize", checkMobile)
  }, [])

  useEffect(() => {
    const shell = calendarShellRef.current
    if (!shell) return

    function isDayNumberTarget(target: EventTarget | null) {
      return Boolean((target as HTMLElement | null)?.closest(".fc-daygrid-day-number"))
    }

    function handleDayNumberClick(event: MouseEvent) {
      if (!isDayNumberTarget(event.target)) return

      // En móvil no navegamos a la vista diaria: el tap lo maneja dateClick,
      // que selecciona el día y muestra la lista de eventos abajo (estilo iPhone).
      if (window.innerWidth < 768) return

      const calendarApi = calendarRef.current?.getApi()
      if (!calendarApi || calendarApi.view.type !== "dayGridMonth") return

      const dayCell = (event.target as HTMLElement).closest(".fc-daygrid-day")
      const dateStr = dayCell?.getAttribute("data-date")
      if (!dateStr) return

      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()

      calendarApi.unselect()
      calendarApi.changeView("timeGridDay", dateStr)

      window.setTimeout(() => {
        dayNumberNavRef.current = false
      }, 0)
    }

    shell.addEventListener("click", handleDayNumberClick, true)
    return () => {
      shell.removeEventListener("click", handleDayNumberClick, true)
    }
  }, [profile?.id, isMobile])

  async function loadAll() {
    const [
      { data: shoots },
      { data: res },
      { data: assignments },
      { data: emps },
      { data: employeeAssignments },
      { data: vacations },
      { data: vacationAssignments },
      { data: clients },
      { data: subfolders },
      { data: projects },
    ] = await Promise.all([
      supabase.from("shoots").select("*").order("start_time"),
      supabase.from("resources").select("*").order("type"),
      supabase.from("shoot_resources").select("*, shoots(*), resources(*)"),
      supabase
        .from("employees")
        .select("*")
        .order("nombre")
        .order("apellido_paterno"),
      supabase.from("shoot_employees").select("*, shoots(*), employees(*)"),
      supabase.from("vacations").select("*").order("start_date"),
      supabase.from("vacation_employees").select("*, vacations(*), employees(*)"),
      supabase.from("clients").select("id, name").order("name"),
      supabase
        .from("client_subfolders")
        .select("id, client_id, name")
        .order("name"),
      supabase
        .from("projects")
        .select("id, client_id, subfolder_id, name")
        .order("name"),
    ])

    setAllShoots(shoots || [])
    setResources(res || [])
    setShootResources(assignments || [])
    setEmployees(emps || [])
    setShootEmployees(employeeAssignments || [])
    setAllVacations(vacations || [])
    setVacationEmployees(vacationAssignments || [])
    setAllClients(clients || [])
    setAllSubfolders(subfolders || [])
    setAllProjects(projects || [])

    const { data: juntasData } = await supabase
      .from("juntas")
      .select("*")
      .order("fecha", { ascending: true })

    const juntaAttendeesData = await fetchAllJuntaAttendees()

    const attMap: Record<string, string[]> = {}
    for (const ja of juntaAttendeesData) {
      if (!attMap[ja.junta_id]) attMap[ja.junta_id] = []
      attMap[ja.junta_id].push(ja.employee_id)
    }
    setAllJuntas(juntasData || [])
    setJuntaAttendeeMap(attMap)

    const { data: ensayosData } = await supabase
      .from("ensayos")
      .select("*")
      .order("fecha", { ascending: true })
    setAllEnsayos(ensayosData || [])

    if (canPersonalRef.current) await loadPersonalEvents()

    // Memoria de emails externos para autocompletar invitaciones
    const { data: contactsData } = await supabase
      .from("external_contacts")
      .select("email")
      .order("invite_count", { ascending: false })
      .order("last_used_at", { ascending: false })
    setExternalContacts((contactsData || []).map((c) => c.email))
  }

  useEffect(() => {
    async function init() {
      const auth = await requireSessionProfile()
      if (!auth) return

      setUser(auth.session.user)
      setProfile(auth.profile)
      await loadAll()
    }

    init()
  }, [])

  // ── Realtime: sincronización en vivo con todos los usuarios ────────────────
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let channel: ReturnType<typeof supabase.channel> | null = null
    let cancelled = false
    let hasSubscribed = false
    let lastLoad = Date.now()
    let lastDay = toDateInputValue(new Date())

    function reload() {
      lastLoad = Date.now()
      loadAll()
    }

    function scheduleReload() {
      if (timer) clearTimeout(timer)
      // Debounce 400ms: agrupa múltiples eventos del mismo guardado
      timer = setTimeout(reload, 400)
    }

    // Si el canal se une antes de que el cliente tenga el token del usuario, entra
    // como "anon": las políticas RLS (to authenticated) no le dejan pasar ningún
    // evento aunque el indicador diga EN VIVO. Por eso se fija el token primero.
    async function connect() {
      const { data: { session } } = await supabase.auth.getSession()
      if (cancelled) return
      if (session?.access_token) await supabase.realtime.setAuth(session.access_token)
      if (cancelled) return

      channel = supabase
        .channel("calendar-realtime")
        .on("postgres_changes", { event: "*", schema: "public", table: "shoots" },             scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "shoot_employees" },    scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "shoot_resources" },    scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "vacations" },          scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "vacation_employees" }, scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "juntas" },             scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "junta_attendees" },    scheduleReload)
        .on("postgres_changes", { event: "*", schema: "public", table: "ensayos" },            scheduleReload)
        .subscribe((status) => {
          setLiveConnected(status === "SUBSCRIBED")
          // Al reconectar (laptop dormida, red caída) se pudieron perder eventos: resincroniza.
          if (status === "SUBSCRIBED") {
            if (hasSubscribed) scheduleReload()
            hasSubscribed = true
          }
        })
    }
    connect()

    // Mantiene el token del canal al día cuando la sesión se renueva.
    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.access_token && (event === "TOKEN_REFRESHED" || event === "SIGNED_IN")) {
        supabase.realtime.setAuth(session.access_token)
      }
    })

    // Si ya pasó la medianoche y el calendario estaba mostrando "hoy", avanza al día nuevo.
    function checkDayRollover() {
      const today = toDateInputValue(new Date())
      if (today === lastDay) return
      const api = calendarRef.current?.getApi()
      if (api) {
        const prev = new Date(`${lastDay}T12:00:00`)
        if (prev >= api.view.activeStart && prev < api.view.activeEnd) api.today()
      }
      setMobileSelectedDay((sel) => (sel === lastDay ? today : sel))
      lastDay = today
    }

    // Al volver a la pestaña/ventana: cambia de día si hace falta y recarga lo que pasó mientras no se veía.
    function onBackInView() {
      if (document.visibilityState !== "visible") return
      checkDayRollover()
      if (Date.now() - lastLoad > 15_000) scheduleReload()
    }
    document.addEventListener("visibilitychange", onBackInView)
    window.addEventListener("focus", onBackInView)
    window.addEventListener("online", onBackInView)

    // Red de seguridad: si el websocket muere sin avisar, el calendario igual se refresca solo.
    const tick = setInterval(() => {
      checkDayRollover()
      if (document.visibilityState === "visible" && Date.now() - lastLoad > 120_000) reload()
    }, 60_000)

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      clearInterval(tick)
      document.removeEventListener("visibilitychange", onBackInView)
      window.removeEventListener("focus", onBackInView)
      window.removeEventListener("online", onBackInView)
      authSub.subscription.unsubscribe()
      if (channel) supabase.removeChannel(channel)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const filtered = allShoots.filter((shoot) => {
      const clientOk = shootMatchesClientFilter(shoot, filterClient, allClients)
      const projectOk = shootMatchesProjectFilter(
        shoot,
        filterProject,
        allProjects
      )
      const statusOk = !filterStatus || shoot.status === filterStatus

      const humanResourceOk =
        !filterHumanResource ||
        shootEmployees.some(
          (assignment) =>
            assignment.shoot_id === shoot.id &&
            assignment.employee_id === filterHumanResource
        )

      return clientOk && projectOk && statusOk && humanResourceOk
    })

    const filteredVacations = allVacations.filter((vacation) => {
      if (!filterHumanResource) return true

      return vacationEmployees.some(
        (assignment) =>
          assignment.vacation_id === vacation.id &&
          assignment.employee_id === filterHumanResource
      )
    })

    const shootEvents = filtered.map((shoot) => {
      const { start, end } = shootToCalendarEventTimes(shoot)

      return {
        id: shoot.id,
        title: shoot.title,
        start,
        end,
        allDay: shoot.all_day,
        sup: shoot.client || "Sin cliente",
        lugar: shoot.location || shoot.address || "",
        estatus: shoot.status || "tentative",
        ...llamadoLook(shoot),
      }
    })

    const vacationEvents = filteredVacations.map((vacation) => pintarEvento({
      id: `${VACATION_EVENT_PREFIX}${vacation.id}`,
      title: `${formatVacationTitle(vacation, vacationEmployees)} de vacaciones`,
      start: vacation.start_date,
      end: addDaysToDateString(vacation.end_date, 1),
      allDay: true,
      editable: false,
    }, "vacaciones"))

    const birthdayEvents = buildBirthdayCalendarEvents(employees, {
      filterEmployeeId: filterHumanResource || undefined,
      color: BIRTHDAY_COLOR,
    }).map((ev) => pintarEvento({ ...ev, title: `Cumple de ${sinEmojiInicial(ev.title)}` }, "cumple"))

    const anniversaryEvents = buildAnniversaryCalendarEvents(employees, {
      filterEmployeeId: filterHumanResource || undefined,
      color: ANNIVERSARY_COLOR,
    }).map((ev) => {
      const [quien, anios] = sinEmojiInicial(ev.title).split(" · ")
      return pintarEvento({ ...ev, title: anios ? `${anios} de ${quien} en Retro` : quien }, "aniv")
    })

    // Las juntas solo tienen asistentes: no guardan cliente, proyecto ni estatus.
    // Si se filtra por alguno de esos (que son propios del llamado), no pueden
    // coincidir y se ocultan; por personal sí se filtran por asistente.
    const filtrandoPorDatosDeLlamado = !!(filterClient || filterProject || filterStatus)
    const filteredJuntas = allJuntas.filter((j) => {
      if (filtrandoPorDatosDeLlamado) return false
      if (!filterHumanResource) return true
      return (juntaAttendeeMap[j.id] || []).includes(filterHumanResource)
    })

    // Los ensayos no guardan participantes ni cliente/proyecto, así que
    // cualquier filtro activo los deja fuera.
    const filteredEnsayos =
      filtrandoPorDatosDeLlamado || filterHumanResource ? [] : allEnsayos

    // Juntas: cápsula sólida, con el mismo peso visual que los llamados
    const juntaEvents = filteredJuntas.map((j) => ({
      id: `${JUNTA_EVENT_PREFIX}${j.id}`,
      title: j.titulo || j.tipo,
      start: j.hora_inicio ? `${j.fecha}T${j.hora_inicio}` : j.fecha,
      end:   j.hora_fin    ? `${j.fecha}T${j.hora_fin}`    : undefined,
      allDay: !j.hora_inicio,
      editable: false,
      sup: j.titulo ? j.tipo : "Junta",
      lugar: j.link ? nombreDeReunion(j.link) : j.direccion || "",
      enLinea: !!j.link,
      backgroundColor: JUNTA_COLOR,
      borderColor: JUNTA_COLOR,
      textColor: "#FFFFFF",
      classNames: ["ev-solid", "ev-junta"],
      stripColor: JUNTA_COLOR,
    }))

    const ensayoEvents = filteredEnsayos.map((e) => pintarEvento({
      id: `${ENSAYO_EVENT_PREFIX}${e.id}`,
      title: e.titulo || "Ensayo",
      start: !e.all_day && e.hora_inicio ? `${e.fecha}T${e.hora_inicio}` : e.fecha,
      end:   !e.all_day && e.hora_fin    ? `${e.fecha}T${e.hora_fin}`    : undefined,
      allDay: !!e.all_day || !e.hora_inicio,
      editable: false,
    }, "ensayo"))

    // Personales: solo existen para su dueño (RLS) y no tienen cliente/participantes.
    const personalEvents = (filtrandoPorDatosDeLlamado || filterHumanResource ? [] : allPersonal).map((e) => pintarEvento({
      id: `${PERSONAL_EVENT_PREFIX}${e.id}`,
      title: e.titulo || "Personal",
      start: !e.all_day && e.hora_inicio ? `${e.fecha}T${e.hora_inicio}` : e.fecha,
      end:   !e.all_day && e.hora_fin    ? `${e.fecha}T${e.hora_fin}`    : undefined,
      allDay: !!e.all_day || !e.hora_inicio,
      editable: false,
    }, "personal"))

    setEventsByType({
      llamados: shootEvents,
      juntas: juntaEvents,
      ensayos: ensayoEvents,
      vacaciones: vacationEvents,
      personal: personalEvents,
      cumple: birthdayEvents,
      aniv: anniversaryEvents,
    })
    setEvents([
      ...(showLlamados ? shootEvents : []),
      ...(showVacaciones ? vacationEvents : []),
      ...(showCumpleanos ? birthdayEvents : []),
      ...(showAniversarios ? anniversaryEvents : []),
      ...(showJuntas ? juntaEvents : []),
      ...(showEnsayos ? ensayoEvents : []),
      ...(showPersonal ? personalEvents : []),
    ])
  }, [
    allShoots,
    allVacations,
    allJuntas,
    allEnsayos,
    allPersonal,
    juntaAttendeeMap,
    employees,
    shootResources,
    shootEmployees,
    vacationEmployees,
    filterClient,
    filterSubfolder,
    filterProject,
    filterStatus,
    filterHumanResource,
    allClients,
    allSubfolders,
    allProjects,
    showLlamados,
    showVacaciones,
    showJuntas,
    showEnsayos,
    showPersonal,
    showCumpleanos,
    showAniversarios,
  ])

  async function handleSaveNewClient() {
    if (!newClientName.trim()) return
    setSavingClient(true)
    try {
      const { data, error } = await supabase
        .from("clients")
        .insert({ name: newClientName.trim() })
        .select("id, name")
        .single()
      if (error) throw error
      // Add to local list sorted alphabetically
      setAllClients((prev) =>
        [...prev, data].sort((a, b) => a.name.localeCompare(b.name))
      )
      // Auto-select the new client
      setClientId(data.id)
      setSubfolderId("")
      setProjectId("")
      setShowAddClient(false)
      setNewClientName("")
    } catch (err: any) {
      alert("Error al crear cliente: " + err.message)
    } finally {
      setSavingClient(false)
    }
  }

  async function handleSaveNewSubfolder() {
    if (!newSubfolderName.trim() || !clientId) return
    setSavingSubfolder(true)
    try {
      const { data, error } = await supabase
        .from("client_subfolders")
        .insert({ client_id: clientId, name: newSubfolderName.trim() })
        .select("id, client_id, name")
        .single()
      if (error) throw error
      setAllSubfolders((prev) =>
        [...prev, data].sort((a, b) => a.name.localeCompare(b.name))
      )
      setSubfolderId(data.id)
      setProjectId("")
      setShowAddSubfolder(false)
      setNewSubfolderName("")
    } catch (err: any) {
      alert("Error al crear subcarpeta: " + err.message)
    } finally {
      setSavingSubfolder(false)
    }
  }

  async function handleSaveNewProject() {
    if (!newProjectName.trim() || !subfolderId || !clientId) return
    setSavingProject(true)
    try {
      const { data, error } = await supabase
        .from("projects")
        .insert({
          client_id: clientId,
          subfolder_id: subfolderId,
          name: newProjectName.trim(),
          updated_at: new Date().toISOString(),
        })
        .select("id, client_id, subfolder_id, name")
        .single()
      if (error) throw error
      setAllProjects((prev) =>
        [...prev, data].sort((a, b) => a.name.localeCompare(b.name))
      )
      setProjectId(data.id)
      setShowAddProject(false)
      setNewProjectName("")
    } catch (err: any) {
      alert("Error al crear proyecto: " + err.message)
    } finally {
      setSavingProject(false)
    }
  }

  // ── Importar invite .ics ───────────────────────────────────────────────────
  function parseICS(text: string): {
    fecha: string; horaInicio: string; horaFin: string; titulo: string; link: string
  } | null {
    // RFC 5545: unfold continuation lines (lines starting with space/tab)
    const unfolded = text.replace(/\r?\n[ \t]/g, "")
    const allLines = unfolded.split(/\r?\n/)

    // ── Extract only lines inside BEGIN:VEVENT ... END:VEVENT ──────────────
    // The ICS file also has DTSTART inside BEGIN:VTIMEZONE (DST definition),
    // which has nothing to do with the event time. We must ignore it.
    const veventStart = allLines.findIndex(l => l.trim().toUpperCase() === "BEGIN:VEVENT")
    const veventEnd   = allLines.findIndex((l, i) => i > veventStart && l.trim().toUpperCase() === "END:VEVENT")
    const lines = veventStart >= 0
      ? allLines.slice(veventStart, veventEnd >= 0 ? veventEnd + 1 : undefined)
      : allLines  // fallback: search entire file if no VEVENT found

    // ── Robust datetime extraction ─────────────────────────────────────────
    // Matches the datetime value at the end of the line using a regex, which is
    // immune to TZID values that contain colons (e.g. "(UTC-06:00) Central Time").
    const DT_PATTERN = /(\d{8}(?:T\d{6}Z?)?|\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z?)?)\s*$/

    function getDT(name: string): string | null {
      for (const line of lines) {
        if (!line.toUpperCase().startsWith(name.toUpperCase())) continue
        const m = line.match(DT_PATTERN)
        return m ? m[1] : null
      }
      return null
    }

    // For text props (SUMMARY, DESCRIPTION, etc.) the first-colon approach is fine
    // because those values don't have a TZID parameter with colons.
    function getProp(name: string): string | null {
      for (const line of lines) {
        const col = line.indexOf(":")
        if (col < 0) continue
        const key = line.slice(0, col).split(";")[0].toUpperCase()
        if (key === name.toUpperCase()) return line.slice(col + 1).trim()
      }
      return null
    }

    // Parse a datetime string → { fecha: "YYYY-MM-DD", hora: "HH:MM" }
    // Handles compact (20260601T140000[Z]) and extended (2026-06-01T14:00:00[Z]).
    // Does NOT convert timezone — shows the time as the organiser wrote it.
    function parseDateTime(dt: string | null): { fecha: string; hora: string } | null {
      if (!dt) return null
      const raw = dt.replace(/Z$/i, "").trim()

      if (raw.includes("-")) {
        // Extended: 2026-06-01[T14:00:00]
        return {
          fecha: raw.slice(0, 10),
          hora:  raw.length > 10 ? raw.slice(11, 16) : "",
        }
      }

      // Compact: 20260601[T140000]
      if (raw.length < 8) return null
      return {
        fecha: `${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}`,
        hora:  raw.length >= 13 ? `${raw.slice(9,11)}:${raw.slice(11,13)}` : "",
      }
    }

    // Extract first Zoom / Meet / Teams / Webex URL from any field
    function extractMeetingLink(): string {
      const MEETING_RE = /https?:\/\/\S*(?:zoom\.us\/j\/|meet\.google\.com\/|teams\.microsoft\.com\/l\/|webex\.com\/|whereby\.com\/|meet\.jit\.si\/)\S*/i
      const searchIn = [
        getProp("X-GOOGLE-CONFERENCE"),
        getProp("LOCATION"),
        getProp("URL"),
        getProp("DESCRIPTION"),
      ]
      for (const src of searchIn) {
        if (!src) continue
        const clean = src.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\/g, "")
        const m = clean.match(MEETING_RE)
        if (m) return m[0].replace(/[>"\s].*$/, "")
      }
      return ""
    }

    const start = parseDateTime(getDT("DTSTART"))
    if (!start) return null
    const end = parseDateTime(getDT("DTEND"))

    const cleanText = (s: string) =>
      s.replace(/\\,/g, ",").replace(/\\n/gi, " ").replace(/\\/g, "").trim()

    return {
      fecha:       start.fecha,
      horaInicio:  start.hora || "09:00",
      horaFin:     end?.hora  || "",
      titulo:      cleanText(getProp("SUMMARY") || ""),
      link:        extractMeetingLink(),
    }
  }

  function handleICSImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target?.result as string
      const parsed = parseICS(text)
      if (!parsed) {
        alert("No se pudo leer el archivo .ics. Asegúrate de que es un invite de calendario válido.")
        return
      }
      resetForm()
      setEntryMode("junta")
      setJuntaDate(parsed.fecha)
      setJuntaStartTime(parsed.horaInicio)
      setJuntaEndTime(parsed.horaFin)
      setJuntaNotas(parsed.titulo)
      setJuntaLink(parsed.link)
      setModalOpen(true)
    }
    reader.readAsText(file)
    e.target.value = ""
  }

  function resetForm() {
    setSelectedShoot(null)
    setSelectedVacation(null)
    setEntryMode("shoot")
    setVacationStartDate("")
    setVacationEndDate("")
    setSelectedDate("")
    setSelectedEndDate("")
    setTitle("")
    setClientId("")
    setSubfolderId("")
    setProjectId("")
    setLocation("")
    setAddress("")
    setPublicNotes("")
    setPrivateNotes("")
    setProductionNotes("")
    setStatus("tentative")
    setUseCustomColor(false)
    setAllDay(false)
    setStartTime("09:00")
    setEndTime("18:00")
    setSelectedResources([])
    setSelectedEmployees([])
    setHorarioAvanzada("")
    setJuntaTipo("Brief")
    setJuntaDate("")
    setJuntaStartTime("09:00")
    setJuntaEndTime("")
    setJuntaTitulo("")
    setJuntaNotas("")
    setJuntaLink("")
    setJuntaDireccion("")
    setJuntaMapsLink("")
    setJuntaAttendees([])
    setJuntaExternalEmails([])
    setJuntaEmailInput("")
    setJuntaRecurrente(false)
    setJuntaRecurrenteSemanas(8)
    setJuntaAttendeeSearch("")
    setJuntaAttendeeDropOpen(false)
    setSelectedJunta(null)
    setJuntaDetailsOpen(false)
    setEnsayoTitulo("")
    setEnsayoDate("")
    setEnsayoStartTime("09:00")
    setEnsayoEndTime("")
    setEnsayoAllDay(false)
    setSelectedEnsayo(null)
    setEnsayoDetailsOpen(false)
    setPersonalTitulo("")
    setPersonalDate("")
    setPersonalStartTime("09:00")
    setPersonalEndTime("")
    setPersonalAllDay(false)
    setPersonalNotas("")
    setSelectedPersonal(null)
    setPersonalDetailsOpen(false)
  }

  function clearFilters() {
    setFilterClient("")
    setFilterSubfolder("")
    setFilterProject("")
    setFilterStatus("")
    setFilterHumanResource("")
  }

  const hasActiveFilters =
    !!filterClient ||
    !!filterSubfolder ||
    !!filterProject ||
    !!filterStatus ||
    !!filterHumanResource

  function handleCalendarSelect(info: any) {
    if (dayNumberNavRef.current) {
      info.view.calendar.unselect()
      return
    }

    if (info.jsEvent?.target?.closest?.(".fc-daygrid-day-number")) {
      info.view.calendar.unselect()
      return
    }

    if (!canJunta) return
    resetForm()
    if (isProductorRole) setEntryMode("junta")

    const { startDate, endDate } = selectionToDateRange(info)

    setSelectedDate(startDate)
    setSelectedEndDate(endDate)
    setVacationStartDate(startDate)
    setVacationEndDate(endDate)
    setJuntaDate(startDate)
    setEnsayoDate(startDate)
    setPersonalDate(startDate)

    const isMultiDay = endDate > startDate

    if (isMultiDay || info.allDay) {
      setAllDay(true)
      setEnsayoAllDay(true)
      setPersonalAllDay(true)
    } else {
      const st = info.start.toTimeString().slice(0, 5)
      setStartTime(st)
      setEndTime(info.end.toTimeString().slice(0, 5))
      setJuntaStartTime(st)
      setEnsayoStartTime(st)
      setEnsayoEndTime(info.end.toTimeString().slice(0, 5))
      setEnsayoAllDay(false)
      setPersonalStartTime(st)
      setPersonalEndTime(info.end.toTimeString().slice(0, 5))
      setPersonalAllDay(false)
    }

    setModalOpen(true)
    info.view.calendar.unselect()
  }

  function handleEventClick(info: any) {
    if (dayNumberNavRef.current) return

    if (info.jsEvent?.target?.closest?.(".fc-daygrid-day-number")) {
      return
    }

    const eventId = String(info.event.id)

    if (eventId.startsWith(JUNTA_EVENT_PREFIX)) {
      const juntaId = eventId.slice(JUNTA_EVENT_PREFIX.length)
      const junta = allJuntas.find((j) => j.id === juntaId)
      if (junta) {
        setSelectedJunta(junta)
        setJuntaDetailsOpen(true)
      }
      return
    }

    if (eventId.startsWith(VACATION_EVENT_PREFIX)) {
      const vacationId = eventId.slice(VACATION_EVENT_PREFIX.length)
      const vacation = allVacations.find((item) => item.id === vacationId)
      setSelectedVacation(vacation || null)
      setVacationDetailsOpen(true)
      return
    }

    if (eventId.startsWith(PERSONAL_EVENT_PREFIX)) {
      const personalId = eventId.slice(PERSONAL_EVENT_PREFIX.length)
      setSelectedPersonal(allPersonal.find((item) => item.id === personalId) || null)
      setPersonalDetailsOpen(true)
      return
    }

    if (eventId.startsWith(ENSAYO_EVENT_PREFIX)) {
      const ensayoId = eventId.slice(ENSAYO_EVENT_PREFIX.length)
      const ensayo = allEnsayos.find((item) => item.id === ensayoId)
      setSelectedEnsayo(ensayo || null)
      setEnsayoDetailsOpen(true)
      return
    }

    if (eventId.startsWith(BIRTHDAY_EVENT_PREFIX)) {
      const [empId, yearStr] = eventId.slice(BIRTHDAY_EVENT_PREFIX.length).split(":")
      const emp = employees.find((e: any) => e.id === empId)
      if (emp) {
        setSelectedDateEvent({ type: "birthday", employee: emp, year: parseInt(yearStr) })
        setDateEventDetailsOpen(true)
      }
      return
    }

    if (eventId.startsWith(ANNIVERSARY_EVENT_PREFIX)) {
      const [empId, yearStr] = eventId.slice(ANNIVERSARY_EVENT_PREFIX.length).split(":")
      const emp = employees.find((e: any) => e.id === empId)
      if (emp) {
        setSelectedDateEvent({ type: "anniversary", employee: emp, year: parseInt(yearStr) })
        setDateEventDetailsOpen(true)
      }
      return
    }

    const shoot = allShoots.find((s) => s.id === eventId)
    setSelectedShoot(shoot || null)
    setDetailsOpen(true)
  }

  // ── Tooltip de escritorio ─────────────────────────────────────────────────
  // Etiqueta de fecha/horario legible a partir de un evento de FullCalendar.
  function hoverTimeLabel(ev: any): string {
    const start: Date | null = ev.start
    if (!start) return ""
    const dateFmt = (d: Date) => d.toLocaleDateString("es-MX", { day: "numeric", month: "short" })
    const timeFmt = (d: Date) =>
      d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false })

    if (ev.allDay) {
      const end: Date | null = ev.end
      // El `end` de un evento de día completo es exclusivo: le restamos un día
      // para mostrar el último día real del rango.
      if (end) {
        const lastDay = new Date(end.getTime() - 24 * 60 * 60 * 1000)
        if (lastDay.toDateString() !== start.toDateString()) {
          return `${dateFmt(start)} – ${dateFmt(lastDay)}`
        }
      }
      return `${dateFmt(start)} · Todo el día`
    }

    const end: Date | null = ev.end
    const base = `${dateFmt(start)} · ${timeFmt(start)}`
    return end ? `${base} – ${timeFmt(end)}` : base
  }

  // Nombres de los participantes de un evento según su tipo.
  function hoverParticipants(id: string): string[] {
    if (id.startsWith(JUNTA_EVENT_PREFIX)) {
      const juntaId = id.slice(JUNTA_EVENT_PREFIX.length)
      return (juntaAttendeeMap[juntaId] || [])
        .map((empId) => employees.find((e: any) => e.id === empId))
        .filter(Boolean)
        .map((e: any) => employeeDisplayName(e))
    }
    if (id.startsWith(VACATION_EVENT_PREFIX)) {
      return getVacationEmployees(id.slice(VACATION_EVENT_PREFIX.length)).map((e: any) =>
        employeeDisplayName(e)
      )
    }
    if (id.startsWith(BIRTHDAY_EVENT_PREFIX) || id.startsWith(ANNIVERSARY_EVENT_PREFIX)) {
      const prefix = id.startsWith(BIRTHDAY_EVENT_PREFIX) ? BIRTHDAY_EVENT_PREFIX : ANNIVERSARY_EVENT_PREFIX
      const empId = id.slice(prefix.length).split(":")[0]
      const emp = employees.find((e: any) => e.id === empId)
      return emp ? [employeeDisplayName(emp)] : []
    }
    if (id.startsWith(ENSAYO_EVENT_PREFIX) || id.startsWith(PERSONAL_EVENT_PREFIX)) return []
    // Llamado
    return getShootEmployees(id).map((e: any) => employeeDisplayName(e))
  }

  function handleEventMouseEnter(info: any) {
    if (isMobile) return
    const rect = info.el.getBoundingClientRect()
    // Si el evento está muy arriba, mostramos el tooltip debajo para que no se
    // salga de la pantalla.
    const below = rect.top < 170
    setHoverTip({
      x: rect.left + rect.width / 2,
      y: below ? rect.bottom : rect.top,
      below,
      title: info.event.title,
      time: hoverTimeLabel(info.event),
      participants: hoverParticipants(String(info.event.id)),
    })
  }

  // Abre el formulario de creación con el día ya prellenado.
  function openCreateForDay(dayStr: string) {
    if (!canJunta) return
    resetForm()
    if (isProductorRole) setEntryMode("junta")
    setSelectedDate(dayStr)
    setSelectedEndDate(dayStr)
    setVacationStartDate(dayStr)
    setVacationEndDate(dayStr)
    setJuntaDate(dayStr)
    setModalOpen(true)
  }

function getVacationEmployees(vacationId: string) {
  return vacationEmployees
    .filter((assignment) => assignment.vacation_id === vacationId)
    .map((assignment) => assignment.employees)
    .filter(Boolean)
}

function getShootEmployees(shootId: string) {
  return shootEmployees
    .filter((a) => a.shoot_id === shootId)
    .map((a) => a.employees)
    .filter(Boolean)
}

function getShootTechnicalResources(shootId: string) {
  return shootResources
    .filter((a) => a.shoot_id === shootId && a.resources?.type === "technical")
    .map((a) => a.resources)
    .filter(Boolean)
}

function employeeSelectLabel(employee: any) {
  return `${employeeDisplayName(employee)} — ${employee.puesto}`
}

function getProducer(shootId: string) {
  return getShootEmployees(shootId).find((employee) => {
    const puesto = employee.puesto?.trim().toLowerCase()

    return puesto === "productor" || puesto === "productora"
  })
}

function openEditShoot() {
    if (!selectedShoot || !canEdit) return

    const { startDate, endDate } = shootToDateRange(selectedShoot)
    const singleDay = endDate === startDate

    setTitle(selectedShoot.title || "")
    const nextClientId = resolveShootClientId(selectedShoot, allClients)
    const nextProjectId = resolveShootProjectId(
      selectedShoot,
      "",
      allProjects
    )
    const nextSubfolderId = resolveShootSubfolderId(
      selectedShoot,
      nextClientId,
      allProjects.find((project) => project.id === nextProjectId)?.subfolder_id ||
        "",
      allSubfolders
    )

    setClientId(nextClientId)
    setSubfolderId(nextSubfolderId)
    setProjectId(
      nextProjectId ||
        resolveShootProjectId(selectedShoot, nextSubfolderId, allProjects)
    )
    setLocation(selectedShoot.location || "")
    setAddress(selectedShoot.address || "")
    setPublicNotes(selectedShoot.public_notes || "")
    setPrivateNotes(selectedShoot.private_notes || "")
    setProductionNotes(selectedShoot.production_notes || "")
    setStatus(selectedShoot.status || "tentative")
    setColor(selectedShoot.color || "#0071E3")
    setSelectedDate(startDate)
    setSelectedEndDate(endDate)
    setStartTime(timePartFromTimestamp(selectedShoot.start_time))
    setEndTime(timePartFromTimestamp(selectedShoot.end_time))
    setAllDay(singleDay ? !!selectedShoot.all_day : true)
    setSelectedEmployees(getShootEmployees(selectedShoot.id).map((employee) => employee.id))
    setSelectedResources(
      getShootTechnicalResources(selectedShoot.id).map((resource) => resource.id)
    )
    setHorarioAvanzada(selectedShoot.horario_avanzada || "")
    setEntryMode("shoot")

    setDetailsOpen(false)
    setModalOpen(true)
  }

function openEditVacation() {
    if (!selectedVacation || !canManageVacations) return

    setVacationStartDate(selectedVacation.start_date)
    setVacationEndDate(selectedVacation.end_date)
    setSelectedEmployees(
      getVacationEmployees(selectedVacation.id).map((employee) => employee.id)
    )
    setEntryMode("vacation")
    setVacationDetailsOpen(false)
    setModalOpen(true)
  }

  function isEmployeeUnavailableForVacation(employeeId: string) {
    if (!vacationStartDate || !vacationEndDate) return false

    const shootConflict = shootEmployees.some((assignment) => {
      if (assignment.employee_id !== employeeId) return false
      if (!assignment.shoots) return false

      const { startDate: shootStart, endDate: shootEnd } = shootToDateRange(
        assignment.shoots
      )

      return datesOverlapInclusive(
        vacationStartDate,
        vacationEndDate,
        shootStart,
        shootEnd
      )
    })

    const vacationConflict = vacationEmployees.some((assignment) => {
      if (assignment.employee_id !== employeeId) return false
      if (!assignment.vacations) return false
      if (selectedVacation && assignment.vacation_id === selectedVacation.id) {
        return false
      }

      return datesOverlapInclusive(
        vacationStartDate,
        vacationEndDate,
        assignment.vacations.start_date,
        assignment.vacations.end_date
      )
    })

    return shootConflict || vacationConflict
  }

  function getEffectiveShootEndDate() {
    return selectedEndDate || selectedDate
  }

  function isMultiDayShoot() {
    if (!selectedDate) return false
    return getEffectiveShootEndDate() > selectedDate
  }

  function getShootDateTimeRange() {
    if (!selectedDate) return null

    const endDate = getEffectiveShootEndDate()
    const multiDay = endDate > selectedDate

    if (multiDay) {
      return {
        start: `${selectedDate}T00:00:00`,
        end: `${addDaysToDateString(endDate, 1)}T00:00:00`,
        allDay: true,
      }
    }

    if (allDay) {
      return {
        start: `${selectedDate}T00:00:00`,
        end: `${addDaysToDateString(selectedDate, 1)}T00:00:00`,
        allDay: true,
      }
    }

    return {
      start: `${selectedDate}T${startTime}:00`,
      end: `${selectedDate}T${endTime}:00`,
      allDay: false,
    }
  }

  function isEmployeeBusy(employeeId: string) {
    const range = getShootDateTimeRange()
    if (!range) return false

    const shootStartDate = selectedDate
    const shootEndDate = getEffectiveShootEndDate()

    const onVacation = vacationEmployees.some((assignment) => {
      if (assignment.employee_id !== employeeId) return false
      if (!assignment.vacations) return false

      return datesOverlapInclusive(
        shootStartDate,
        shootEndDate,
        assignment.vacations.start_date,
        assignment.vacations.end_date
      )
    })

    if (onVacation) return true

    const proposedStart = new Date(range.start)
    const proposedEnd = new Date(range.end)

    return shootEmployees.some((assignment) => {
      if (assignment.employee_id !== employeeId) return false
      if (!assignment.shoots) return false
      if (selectedShoot && assignment.shoot_id === selectedShoot.id) return false

      const existingStart = new Date(assignment.shoots.start_time)
      const existingEnd = new Date(assignment.shoots.end_time)

      return proposedStart < existingEnd && proposedEnd > existingStart
    })
  }

  function isResourceBusy(resourceId: string) {
    const range = getShootDateTimeRange()
    if (!range) return false

    const proposedStart = new Date(range.start)
    const proposedEnd = new Date(range.end)

    return shootResources.some((assignment) => {
      if (assignment.resource_id !== resourceId) return false
      if (!assignment.shoots) return false
      if (selectedShoot && assignment.shoot_id === selectedShoot.id) return false

      const existingStart = new Date(assignment.shoots.start_time)
      const existingEnd = new Date(assignment.shoots.end_time)

      return proposedStart < existingEnd && proposedEnd > existingStart
    })
  }

  async function saveShoot() {
    if (savingEntry) return
    if (!canEdit) return alert("No tienes permisos para editar.")
    if (!title) return alert("Ponle nombre al llamado")
    if (!selectedDate) return alert("Selecciona las fechas del llamado")
    if (selectedEmployees.length === 0 && selectedResources.length === 0) {
      return alert("Selecciona al menos un empleado o recurso técnico")
    }

    const range = getShootDateTimeRange()
    if (!range) return alert("Selecciona las fechas del llamado")

    // Sólo validar disponibilidad al CREAR un nuevo llamado, no al editar uno existente
    if (!selectedShoot) {
      const busyEmployee = selectedEmployees.find((employeeId) =>
        isEmployeeBusy(employeeId)
      )
      if (busyEmployee) {
        const employee = employees.find((item) => item.id === busyEmployee)
        return alert(
          `${employee ? employeeSelectLabel(employee) : "Un empleado"} no está disponible en esas fechas`
        )
      }
    }

    const selectedClient = allClients.find((item) => item.id === clientId)
    const selectedSubfolder = allSubfolders.find((item) => item.id === subfolderId)
    const selectedProject = allProjects.find((item) => item.id === projectId)

    if (
      subfolderId &&
      selectedSubfolder &&
      selectedSubfolder.client_id !== clientId
    ) {
      return alert("La subcarpeta seleccionada no pertenece al cliente elegido")
    }

    if (
      projectId &&
      selectedProject &&
      selectedProject.subfolder_id !== subfolderId
    ) {
      return alert("El proyecto seleccionado no pertenece a la subcarpeta elegida")
    }

    setSavingEntry(true)

    const payload = {
      title,
      client_id: clientId || null,
      project_id: projectId || null,
      client: selectedClient?.name || null,
      project: selectedProject?.name || null,
      location,
      address,
      public_notes: publicNotes,
      private_notes: privateNotes,
      production_notes: productionNotes,
      status,
      color: useCustomColor ? color : getStatusColor(status),
      start_time: range.start,
      end_time: range.end,
      all_day: range.allDay,
      horario_avanzada: horarioAvanzada.trim() || null,
    }

    let shootId = selectedShoot?.id

    if (selectedShoot) {
      const { error } = await supabase
        .from("shoots")
        .update(payload)
        .eq("id", selectedShoot.id)

      if (error) { setSavingEntry(false); return alert(error.message) }

      await supabase
        .from("shoot_resources")
        .delete()
        .eq("shoot_id", selectedShoot.id)

      await supabase
        .from("shoot_employees")
        .delete()
        .eq("shoot_id", selectedShoot.id)
    } else {
      const { data, error } = await supabase
        .from("shoots")
        .insert(payload)
        .select()
        .single()

      if (error) { setSavingEntry(false); return alert(error.message) }
      shootId = data.id
    }

    if (selectedEmployees.length > 0) {
      await supabase.from("shoot_employees").insert(
        selectedEmployees.map((employeeId) => ({
          shoot_id: shootId,
          employee_id: employeeId,
        }))
      )
      // Notificar a los empleados asignados
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        fetch("/api/push/shoot-assigned", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            shootId,
            shootTitle: title,
            shootDate: selectedDate,
            employeeIds: selectedEmployees,
          }),
        }).catch(() => {}) // fire-and-forget
      }
    }

    if (selectedResources.length > 0) {
      await supabase.from("shoot_resources").insert(
        selectedResources.map((resourceId) => ({
          shoot_id: shootId,
          resource_id: resourceId,
        }))
      )
    }

    setModalOpen(false)
    resetForm()
    await loadAll()
    setSavingEntry(false)
  }

  async function saveVacation() {
    if (!canManageVacations) {
      return alert("Solo admin puede gestionar vacaciones.")
    }
    if (!vacationStartDate || !vacationEndDate) {
      return alert("Selecciona las fechas de vacaciones")
    }
    if (vacationEndDate < vacationStartDate) {
      return alert("La fecha final debe ser igual o posterior a la inicial")
    }
    if (selectedEmployees.length === 0) {
      return alert("Selecciona al menos un empleado")
    }

    const payload = {
      start_date: vacationStartDate,
      end_date: vacationEndDate,
    }

    let vacationId = selectedVacation?.id

    if (selectedVacation) {
      const { error } = await supabase
        .from("vacations")
        .update(payload)
        .eq("id", selectedVacation.id)

      if (error) return alert(error.message)

      await supabase
        .from("vacation_employees")
        .delete()
        .eq("vacation_id", selectedVacation.id)
    } else {
      const { data, error } = await supabase
        .from("vacations")
        .insert(payload)
        .select()
        .single()

      if (error) return alert(error.message)
      vacationId = data.id
    }

    await supabase.from("vacation_employees").insert(
      selectedEmployees.map((employeeId) => ({
        vacation_id: vacationId,
        employee_id: employeeId,
      }))
    )

    setModalOpen(false)
    resetForm()
    await loadAll()
  }

  async function saveJunta() {
    if (savingEntry) return
    if (!juntaDate) { alert("Selecciona una fecha para la junta"); return }
    setSavingEntry(true)

    // Auto-agregar email si quedó escrito en el input sin presionar Enter
    const pendingEmail = juntaEmailInput.trim()
    const finalExternalEmails = pendingEmail.includes("@") && !juntaExternalEmails.includes(pendingEmail)
      ? [...juntaExternalEmails, pendingEmail]
      : juntaExternalEmails

    const basePayload = {
      tipo:        juntaTipo,
      titulo:      juntaTitulo.trim() || null,
      hora_inicio: juntaStartTime || "09:00",
      hora_fin:    juntaEndTime   || null,
      notas:       juntaNotas.trim() || null,
      link:        juntaLink.trim()  || null,
      direccion:   juntaDireccion.trim() || null,
      maps_link:   juntaMapsLink.trim()  || null,
      external_emails: finalExternalEmails.length > 0 ? finalExternalEmails : null,
      created_by:  user?.id || null,
      updated_at:  new Date().toISOString(),
    }

    const { data: { session: juntaSession } } = await supabase.auth.getSession()
    const juntaAuthHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${juntaSession?.access_token}`,
    }

    async function sendInvitesAndPush(payload: any, juntaId: string) {
      let sent = 0
      let inviteError: string | null = null
      if (juntaAttendees.length > 0 || finalExternalEmails.length > 0) {
        try {
          const res = await fetch("/api/juntas/send-invites", {
            method: "POST",
            headers: juntaAuthHeaders,
            body: JSON.stringify({
              junta: { ...payload, id: juntaId },
              attendeeEmployeeIds: juntaAttendees,
            }),
          })
          const data = await res.json()
          if (!res.ok || data.error) {
            inviteError = data.error || res.statusText
          } else {
            sent = data.sent || 0
          }
        } catch (e: any) {
          inviteError = e.message
        }
      }

      // Push notification a todos (fire-and-forget)
      fetch("/api/push/junta-created", {
        method: "POST",
        headers: juntaAuthHeaders,
        body: JSON.stringify({
          juntaId,
          tipo:        payload.tipo,
          titulo:      payload.titulo,
          fecha:       payload.fecha,
          horaInicio:  payload.hora_inicio,
          attendeeEmployeeIds: juntaAttendees,
        }),
      }).catch(() => {})

      return { sent, inviteError }
    }

    if (selectedJunta) {
      const payload = { ...basePayload, fecha: juntaDate }
      // Al editar no se toca created_by: sigue siendo quien creó la junta.
      const { created_by: _creador, ...cambios } = payload
      void _creador
      const { error } = await supabase.from("juntas").update(cambios).eq("id", selectedJunta.id)
      if (error) { setSavingEntry(false); alert(error.message); return }
      const juntaId = selectedJunta.id
      await supabase.from("junta_attendees").delete().eq("junta_id", juntaId)
      if (juntaAttendees.length > 0) {
        await supabase.from("junta_attendees").insert(
          juntaAttendees.map((emp_id) => ({ junta_id: juntaId, employee_id: emp_id }))
        )
      }

      const { sent, inviteError } = await sendInvitesAndPush(payload, juntaId)
      if (inviteError) {
        alert(`Error al enviar invitaciones: ${inviteError}`)
      } else if (juntaAttendees.length > 0 || finalExternalEmails.length > 0) {
        alert(`Invitaciones enviadas: ${sent} correo(s)`)
      }
    } else {
      // Junta(s) nueva(s): si es recurrente, se crea una fila independiente por semana
      // (borrar una no afecta a las demás, no existe vínculo de serie entre ellas).
      const weeks = juntaRecurrente ? Math.max(1, Math.min(52, juntaRecurrenteSemanas || 1)) : 1
      let totalSent = 0
      let creationError: string | null = null
      const inviteErrors: string[] = []

      for (let i = 0; i < weeks; i++) {
        const fecha = i === 0 ? juntaDate : addDaysToDateString(juntaDate, i * 7)
        const payload = { ...basePayload, fecha }

        const { data, error } = await supabase.from("juntas").insert(payload).select("id").single()
        if (error) { creationError = error.message; break }
        const juntaId = data.id

        if (juntaAttendees.length > 0) {
          await supabase.from("junta_attendees").insert(
            juntaAttendees.map((emp_id) => ({ junta_id: juntaId, employee_id: emp_id }))
          )
        }

        const { sent, inviteError } = await sendInvitesAndPush(payload, juntaId)
        totalSent += sent
        if (inviteError) inviteErrors.push(inviteError)
      }

      if (creationError) { setSavingEntry(false); alert(creationError); return }
      if (inviteErrors.length > 0) {
        alert(`Error al enviar invitaciones: ${inviteErrors[0]}`)
      } else if (juntaAttendees.length > 0 || finalExternalEmails.length > 0) {
        alert(`Invitaciones enviadas: ${totalSent} correo(s)${weeks > 1 ? ` (${weeks} juntas creadas)` : ""}`)
      }
    }

    setModalOpen(false)
    setJuntaDetailsOpen(false)
    resetForm()

    const { data: juntasData } = await supabase.from("juntas").select("*").order("fecha")
    const juntaAttendeesData = await fetchAllJuntaAttendees()
    const attMap: Record<string, string[]> = {}
    for (const ja of juntaAttendeesData) {
      if (!attMap[ja.junta_id]) attMap[ja.junta_id] = []
      attMap[ja.junta_id].push(ja.employee_id)
    }
    setAllJuntas(juntasData || [])
    setJuntaAttendeeMap(attMap)
    setSavingEntry(false)
  }

  async function deleteJunta(id: string) {
    if (!confirm("¿Eliminar esta junta?")) return
    await supabase.from("juntas").delete().eq("id", id)
    setJuntaDetailsOpen(false)
    setSelectedJunta(null)
    const { data } = await supabase.from("juntas").select("*").order("fecha")
    setAllJuntas(data || [])
  }

  async function saveEnsayo() {
    if (savingEntry) return
    if (!canEdit) return alert("No tienes permisos para gestionar ensayos.")
    if (!ensayoDate) { alert("Selecciona una fecha para el ensayo"); return }
    setSavingEntry(true)

    const payload = {
      titulo:      ensayoTitulo.trim() || null,
      fecha:       ensayoDate,
      all_day:     ensayoAllDay,
      hora_inicio: ensayoAllDay ? null : (ensayoStartTime || "09:00"),
      hora_fin:    ensayoAllDay ? null : (ensayoEndTime || null),
      created_by:  user?.id || null,
      updated_at:  new Date().toISOString(),
    }

    if (selectedEnsayo) {
      // Al editar no se toca created_by: sigue siendo quien creó el ensayo.
      const { created_by: _creador, ...cambios } = payload
      void _creador
      const { error } = await supabase.from("ensayos").update(cambios).eq("id", selectedEnsayo.id)
      if (error) { setSavingEntry(false); alert(error.message); return }
    } else {
      const { error } = await supabase.from("ensayos").insert(payload)
      if (error) { setSavingEntry(false); alert(error.message); return }
    }

    setModalOpen(false)
    setEnsayoDetailsOpen(false)
    resetForm()
    const { data } = await supabase.from("ensayos").select("*").order("fecha", { ascending: true })
    setAllEnsayos(data || [])
    setSavingEntry(false)
  }

  async function deleteEnsayo(id: string) {
    if (!canEdit) return
    if (!confirm("¿Eliminar este ensayo?")) return
    await supabase.from("ensayos").delete().eq("id", id)
    setEnsayoDetailsOpen(false)
    setSelectedEnsayo(null)
    const { data } = await supabase.from("ensayos").select("*").order("fecha", { ascending: true })
    setAllEnsayos(data || [])
  }

  function openEditEnsayo() {
    if (!selectedEnsayo || !canEdit) return
    setEnsayoTitulo(selectedEnsayo.titulo || "")
    setEnsayoDate(selectedEnsayo.fecha)
    setEnsayoAllDay(!!selectedEnsayo.all_day)
    setEnsayoStartTime(selectedEnsayo.hora_inicio || "09:00")
    setEnsayoEndTime(selectedEnsayo.hora_fin || "")
    setEntryMode("ensayo")
    setEnsayoDetailsOpen(false)
    setModalOpen(true)
  }

  async function savePersonal() {
    if (savingEntry) return
    if (!canPersonal) return
    if (!personalDate) { alert("Selecciona una fecha"); return }
    setSavingEntry(true)

    const payload = {
      titulo:      personalTitulo.trim() || null,
      fecha:       personalDate,
      all_day:     personalAllDay,
      hora_inicio: personalAllDay ? null : (personalStartTime || "09:00"),
      hora_fin:    personalAllDay ? null : (personalEndTime || null),
      notas:       personalNotas.trim() || null,
      updated_at:  new Date().toISOString(),
    }

    const { error } = selectedPersonal
      ? await supabase.from("personal_events").update(payload).eq("id", selectedPersonal.id)
      : await supabase.from("personal_events").insert(payload)
    if (error) { setSavingEntry(false); alert(error.message); return }

    setModalOpen(false)
    setPersonalDetailsOpen(false)
    resetForm()
    await loadPersonalEvents()
    setSavingEntry(false)
  }

  async function deletePersonal(id: string) {
    if (!canPersonal) return
    if (!confirm("¿Eliminar este evento personal?")) return
    await supabase.from("personal_events").delete().eq("id", id)
    setPersonalDetailsOpen(false)
    setSelectedPersonal(null)
    await loadPersonalEvents()
  }

  function openEditPersonal() {
    if (!selectedPersonal || !canPersonal) return
    setPersonalTitulo(selectedPersonal.titulo || "")
    setPersonalDate(selectedPersonal.fecha)
    setPersonalAllDay(!!selectedPersonal.all_day)
    setPersonalStartTime(selectedPersonal.hora_inicio || "09:00")
    setPersonalEndTime(selectedPersonal.hora_fin || "")
    setPersonalNotas(selectedPersonal.notas || "")
    setEntryMode("personal")
    setPersonalDetailsOpen(false)
    setModalOpen(true)
  }

  async function saveEntry() {
    if (entryMode === "personal") {
      await savePersonal()
      return
    }

    if (entryMode === "junta") {
      await saveJunta()
      return
    }

    if (entryMode === "ensayo") {
      await saveEnsayo()
      return
    }

    if (entryMode === "vacation" || selectedVacation) {
      if (!canManageVacations) {
        return alert("Solo admin puede gestionar vacaciones.")
      }
      await saveVacation()
      return
    }

    await saveShoot()
  }

  async function deleteShoot() {
    if (!canEdit) return alert("No tienes permisos para borrar.")
    if (!selectedShoot) return
    if (!confirm("¿Seguro que quieres borrar este llamado?")) return

    const { error } = await supabase
      .from("shoots")
      .delete()
      .eq("id", selectedShoot.id)

    if (error) return alert(error.message)

    setDetailsOpen(false)
    setSelectedShoot(null)
    await loadAll()
  }

  async function duplicateShoot() {
    if (!selectedShoot || !dupeDate) return
    setDuplicating(true)
    try {
      // Shift all timestamps by the day difference
      const origDateStr = selectedShoot.start_time.slice(0, 10)
      const origMs = new Date(origDateStr + "T12:00:00Z").getTime()
      const newMs  = new Date(dupeDate    + "T12:00:00Z").getTime()
      const dayDiffMs = newMs - origMs

      function shiftTs(iso: string): string {
        const [datePart, timePart] = iso.split("T")
        const shifted = new Date(new Date(datePart + "T12:00:00Z").getTime() + dayDiffMs)
        const newDate = shifted.toISOString().slice(0, 10)
        return `${newDate}T${timePart || "00:00:00"}`
      }

      const { data: newShootData, error } = await supabase
        .from("shoots")
        .insert({
          title:            selectedShoot.title,
          client_id:        selectedShoot.client_id        || null,
          project_id:       selectedShoot.project_id       || null,
          client:           selectedShoot.client           || null,
          project:          selectedShoot.project          || null,
          location:         selectedShoot.location         || null,
          address:          selectedShoot.address          || null,
          contact:          selectedShoot.contact          || null,
          director:         selectedShoot.director         || null,
          dop:              selectedShoot.dop              || null,
          public_notes:     selectedShoot.public_notes     || null,
          private_notes:    selectedShoot.private_notes    || null,
          production_notes: selectedShoot.production_notes || null,
          status:           selectedShoot.status,
          color:            selectedShoot.color,
          start_time:       shiftTs(selectedShoot.start_time),
          end_time:         shiftTs(selectedShoot.end_time),
          all_day:          selectedShoot.all_day,
        })
        .select()
        .single()

      if (error) throw error

      // Copy employees
      const empRows = shootEmployees
        .filter((a) => a.shoot_id === selectedShoot.id)
        .map((a) => ({ shoot_id: newShootData.id, employee_id: a.employee_id }))
      if (empRows.length > 0) await supabase.from("shoot_employees").insert(empRows)

      // Copy resources
      const resRows = shootResources
        .filter((a) => a.shoot_id === selectedShoot.id)
        .map((a) => ({ shoot_id: newShootData.id, resource_id: a.resource_id }))
      if (resRows.length > 0) await supabase.from("shoot_resources").insert(resRows)

      setShowDupePicker(false)
      setDupeDate("")
      await loadAll()
    } catch (err: any) {
      alert("Error al duplicar: " + err.message)
    } finally {
      setDuplicating(false)
    }
  }

  function shareSelectedShoot() {
    if (!selectedShoot) return

    const message = buildShootWhatsAppMessage(
      selectedShoot,
      getShootEmployees(selectedShoot.id)
    )
    shareShootOnWhatsApp(message)
  }

  async function deleteVacation() {
    if (!canManageVacations) return alert("No tienes permisos para borrar vacaciones.")
    if (!selectedVacation) return
    if (!confirm("¿Seguro que quieres borrar estas vacaciones?")) return

    const { error } = await supabase
      .from("vacations")
      .delete()
      .eq("id", selectedVacation.id)

    if (error) return alert(error.message)

    setVacationDetailsOpen(false)
    setSelectedVacation(null)
    await loadAll()
  }

  async function updateEventDate(info: any) {
    const eventId = String(info.event.id)

    if (
      eventId.startsWith(VACATION_EVENT_PREFIX) ||
      eventId.startsWith(BIRTHDAY_EVENT_PREFIX) ||
      eventId.startsWith(ANNIVERSARY_EVENT_PREFIX)
    ) {
      info.revert()
      return
    }

    if (!canEdit) {
      info.revert()
      return
    }

    let payload: {
      start_time: string
      end_time: string
      all_day: boolean
    }

    if (info.event.allDay) {
      const startDate =
        info.event.startStr || toDateInputValue(info.event.start as Date)
      const endExclusive =
        info.event.endStr ||
        toDateInputValue(info.event.end as Date) ||
        addDaysToDateString(startDate, 1)
      let endDate = addDaysToDateString(endExclusive, -1)

      if (endDate < startDate) {
        endDate = startDate
      }

      payload = {
        start_time: `${startDate}T00:00:00`,
        end_time: `${addDaysToDateString(endDate, 1)}T00:00:00`,
        all_day: true,
      }
    } else {
      const start = info.event.start as Date
      const end = (info.event.end as Date) || start

      payload = {
        start_time: formatLocalDateTime(start),
        end_time: formatLocalDateTime(end),
        all_day: false,
      }
    }

    const { error } = await supabase
      .from("shoots")
      .update(payload)
      .eq("id", info.event.id)

    if (error) {
      alert(error.message)
      info.revert()
      return
    }

    await loadAll()
  }

  async function logout() {
    await supabase.auth.signOut()
    window.location.href = "/login"
  }

  const isVacationForm =
    canManageVacations && entryMode !== "junta" && (entryMode === "vacation" || !!selectedVacation)

  const technicalResources = resources.filter((r) => r.type === "technical")

  // Busca sobre TODOS los llamados y juntas, sin importar los filtros o el
  // mes visible en el calendario.
  const searchItems: CalendarSearchItem[] = useMemo(() => {
    const llamadoItems: CalendarSearchItem[] = allShoots.map((shoot) => ({
      id: `shoot:${shoot.id}`,
      title: shoot.title,
      subtitle: [shoot.client, shoot.project].filter(Boolean).join(" · "),
      date: shootToDateRange(shoot).startDate,
    }))
    const juntaItems: CalendarSearchItem[] = allJuntas.map((j) => ({
      id: `junta:${j.id}`,
      title: j.titulo || j.tipo,
      subtitle: j.titulo ? j.tipo : undefined,
      date: j.fecha,
    }))
    return [...llamadoItems, ...juntaItems]
  }, [allShoots, allJuntas])

  function irAFecha(dateStr: string) {
    if (isMobile) {
      setMobileSelectedDay(dateStr)
      return
    }
    calendarRef.current?.getApi().changeView("timeGridDay", dateStr)
  }

  const filterSubfolderOptions = useMemo(() => {
    if (!filterClient) return allSubfolders
    return allSubfolders.filter((subfolder) => subfolder.client_id === filterClient)
  }, [allSubfolders, filterClient])

  const filterProjectOptions = useMemo(() => {
    if (filterSubfolder) {
      return allProjects.filter(
        (project) => project.subfolder_id === filterSubfolder
      )
    }

    if (filterClient) {
      return allProjects.filter((project) => project.client_id === filterClient)
    }

    return allProjects
  }, [allProjects, filterClient, filterSubfolder])

  const formSubfolderOptions = useMemo(() => {
    if (!clientId) return []
    return allSubfolders.filter((subfolder) => subfolder.client_id === clientId)
  }, [allSubfolders, clientId])

  const formProjectOptions = useMemo(() => {
    if (!subfolderId) return []
    return allProjects.filter((project) => project.subfolder_id === subfolderId)
  }, [allProjects, subfolderId])

  useEffect(() => {
    if (!filterSubfolder) return

    const subfolder = allSubfolders.find((item) => item.id === filterSubfolder)
    if (!subfolder) {
      setFilterSubfolder("")
      return
    }

    if (filterClient && subfolder.client_id !== filterClient) {
      setFilterSubfolder("")
    }
  }, [filterClient, filterSubfolder, allSubfolders])

  useEffect(() => {
    if (!filterProject) return

    const project = allProjects.find((item) => item.id === filterProject)
    if (!project) {
      setFilterProject("")
      return
    }

    if (filterSubfolder && project.subfolder_id !== filterSubfolder) {
      setFilterProject("")
      return
    }

    if (filterClient && project.client_id !== filterClient) {
      setFilterProject("")
    }
  }, [filterClient, filterSubfolder, filterProject, allProjects])

  const selectThemeStyles = {
    control: (base: any) => ({
      ...base,
      backgroundColor: "#FFFFFF",
      borderColor: "rgba(0,0,0,0.19)",
      borderRadius: 12,
      minHeight: 46,
      boxShadow: "none",
    }),
    menu: (base: any) => ({
      ...base,
      backgroundColor: "#FFFFFF",
      border: "1px solid rgba(0,0,0,0.15)",
      overflow: "hidden",
      zIndex: 1000000,
    }),
    option: (base: any, state: any) => ({
      ...base,
      backgroundColor: state.isFocused ? "rgba(0,0,0,0.08)" : "#FFFFFF",
      color: state.isDisabled ? "#86868B" : "#1D1D1F",
      cursor: state.isDisabled ? "not-allowed" : "pointer",
    }),
    multiValue: (base: any) => ({
      ...base,
      backgroundColor: "rgba(0,0,0,0.08)",
      borderRadius: 999,
    }),
    multiValueLabel: (base: any) => ({ ...base, color: "#1D1D1F" }),
    multiValueRemove: (base: any) => ({ ...base, color: "#1D1D1F" }),
    input: (base: any) => ({ ...base, color: "#1D1D1F" }),
    placeholder: (base: any) => ({ ...base, color: "#6E6E73" }),
    singleValue: (base: any) => ({ ...base, color: "#1D1D1F" }),
  }

  const compactSelectThemeStyles = {
    ...selectThemeStyles,
    control: (base: any) => ({
      ...selectThemeStyles.control(base),
      borderRadius: 10,
      minHeight: 36,
      fontSize: 13,
    }),
    valueContainer: (base: any) => ({
      ...base,
      padding: "0 8px",
    }),
    input: (base: any) => ({
      ...selectThemeStyles.input(base),
      margin: 0,
      padding: 0,
    }),
    indicatorsContainer: (base: any) => ({
      ...base,
      height: 34,
    }),
  }

  // ── Barra y filtros del calendario ────────────────────────────────────────
  const tiposCalendario = [
    { key: "llamados",   label: "Llamados",     color: LLAMADO_COLOR,     active: showLlamados,     set: setShowLlamados },
    { key: "juntas",     label: "Juntas",       color: JUNTA_COLOR,       active: showJuntas,       set: setShowJuntas },
    { key: "ensayos",    label: "Ensayos",      color: ENSAYO_COLOR,      active: showEnsayos,      set: setShowEnsayos },
    { key: "vacaciones", label: "Vacaciones",   color: VACATION_COLOR,    active: showVacaciones,   set: setShowVacaciones },
    ...(canPersonal ? [{ key: "personal", label: "Personal", color: PERSONAL_COLOR, active: showPersonal, set: setShowPersonal }] : []),
    { key: "cumple",     label: "Cumpleaños",   color: BIRTHDAY_COLOR,    active: showCumpleanos,   set: setShowCumpleanos },
    { key: "aniv",       label: "Aniversarios", color: ANNIVERSARY_COLOR, active: showAniversarios, set: setShowAniversarios },
  ]

  // Cuántos eventos de un tipo caen en lo que se está viendo (mes, semana o día)
  function conteoVisible(tipo: string) {
    if (!calMonthStart || !calEnd) return 0
    const desde = toDateInputValue(calMonthStart)
    const hasta = toDateInputValue(calEnd) // exclusivo
    return (eventsByType[tipo] || []).filter((ev) => {
      const ini = String(ev.start).slice(0, 10)
      const fin = ev.end ? String(ev.end).slice(0, 10) : ini
      const ultimo = ev.end && ev.allDay ? addDaysToDateString(fin, -1) : fin
      return ini < hasta && ultimo >= desde
    }).length
  }

  // "Nuevo llamado" abre el formulario en el día que se está viendo, o en hoy
  function diaParaNuevo() {
    const hoy = new Date().toLocaleDateString("sv")
    if (calViewType === "timeGridDay" && calMonthStart) return toDateInputValue(calMonthStart)
    if (!calMonthStart || !calEnd) return hoy
    const desde = toDateInputValue(calMonthStart)
    return hoy >= desde && hoy < toDateInputValue(calEnd) ? hoy : desde
  }

  // Evento abierto en el panel: se marca con un anillo en el calendario
  const eventoAbierto =
    detailsOpen && selectedShoot ? selectedShoot.id :
    juntaDetailsOpen && selectedJunta ? `${JUNTA_EVENT_PREFIX}${selectedJunta.id}` :
    vacationDetailsOpen && selectedVacation ? `${VACATION_EVENT_PREFIX}${selectedVacation.id}` :
    ensayoDetailsOpen && selectedEnsayo ? `${ENSAYO_EVENT_PREFIX}${selectedEnsayo.id}` :
    personalDetailsOpen && selectedPersonal ? `${PERSONAL_EVENT_PREFIX}${selectedPersonal.id}` :
    ""

  // "1 dic" en el primer día de cada mes; el número solo en los demás
  function numeroDeDia(arg: { date: Date; dayNumberText: string; view: { type: string } }) {
    if (arg.view.type !== "dayGridMonth" || arg.date.getDate() !== 1) return arg.dayNumberText
    return `1 ${arg.date.toLocaleDateString("es-MX", { month: "short" }).replace(".", "")}`
  }

  // En escritorio el filtro por persona vive en "···"; sale a la barra al usarlo
  const filtroEquipo = (
    <span className="mac-popup">
      <select aria-label="Personal" value={filterHumanResource} onChange={(e) => setFilterHumanResource(e.target.value)}>
        <option value="">Todo el equipo</option>
        {employees.map((employee) => (
          <option key={employee.id} value={employee.id}>{employeeSelectLabel(employee)}</option>
        ))}
      </select>
      <Icon name="updown" size={11} stroke={1.9} />
    </span>
  )

  const filtrosCalendario = (
    <>
      {hasActiveFilters && (
        <button type="button" className="mac-cap" style={{ height: 26, color: "#0071E3" }} onClick={clearFilters}>
          Quitar filtros
        </button>
      )}
      <span className="mac-popup">
        <select aria-label="Cliente" value={filterClient} onChange={(e) => setFilterClient(e.target.value)}>
          <option value="">Todos los clientes</option>
          {allClients.map((client) => (
            <option key={client.id} value={client.id}>{client.name}</option>
          ))}
        </select>
        <Icon name="updown" size={11} stroke={1.9} />
      </span>
      <span className="mac-popup">
        <select aria-label="Estatus" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="">Cualquier estatus</option>
          <option value="tentative">Tentativo</option>
          <option value="confirmed">Confirmado</option>
          <option value="cancelled">Cancelado</option>
          <option value="wrap">Wrap</option>
        </select>
        <Icon name="updown" size={11} stroke={1.9} />
      </span>
      {(isMobile || filterHumanResource) && filtroEquipo}
    </>
  )

  if (!profile) return <PageLoader />

  return (
    <div
      style={{ ...appShellStyle, display: isMobile ? "block" : "flex" }}
    >
      <AppSidebar
        profile={profile}
        user={user}
        isAdmin={isAdmin}
        isMobile={isMobile}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen(!menuOpen)}
        onMenuClose={() => setMenuOpen(false)}
        onLogout={logout}
      />

      <main style={isMobile ? { ...mainStyle, paddingLeft: 0, paddingTop: "env(safe-area-inset-top)" } : mainStyle}>
        {/* Input oculto para importar .ics */}
        <input
          ref={icsInputRef}
          type="file"
          accept=".ics,text/calendar"
          style={{ display: "none" }}
          onChange={handleICSImport}
        />

        {user && (
          <div style={{ padding: isMobile ? "8px 16px 0" : "14px 20px 0 22px" }} className="solo-con-contenido">
            <PushNotificationManager userId={user.id} />
          </div>
        )}

        {isMobile ? (
          <MobileCalendar
            events={events}
            selected={mobileSelectedDay}
            onSelect={setMobileSelectedDay}
            onOpen={(id) => handleEventClick({ event: { id } })}
            onNew={canJunta ? () => openCreateForDay(mobileSelectedDay) : undefined}
            onSearch={() => setMobileSearchOpen(true)}
            filtered={hasActiveFilters || tiposCalendario.some((t) => !t.active)}
          />
        ) : (
          <>
            <div style={toolbarStyle}>
              <h1 style={calTitleStyle}>
                {calViewType === "dayGridMonth" && calMonthStart ? (
                  <>
                    {monthTitle(calMonthStart).mes} <span style={{ fontWeight: 400, color: "#6E6E73" }}>{monthTitle(calMonthStart).anio}</span>
                  </>
                ) : calTitle}
              </h1>
              <div className="mac-toolbar-right">
              <div className="mac-group">
                <button type="button" className="mac-cap mac-cap-round" aria-label="Anterior" onClick={() => calendarRef.current?.getApi().prev()}>
                  <Icon name="left" size={15} />
                </button>
                <button type="button" className="mac-cap" style={{ padding: "0 4px" }} onClick={() => calendarRef.current?.getApi().today()}>
                  Hoy
                </button>
                <button type="button" className="mac-cap mac-cap-round" aria-label="Siguiente" onClick={() => calendarRef.current?.getApi().next()}>
                  <Icon name="right" size={15} />
                </button>
              </div>

              <div className="mac-seg" role="group" aria-label="Vista">
                {([
                  ["timeGridDay", "Día"],
                  ["timeGridWeek", "Semana"],
                  ["dayGridMonth", "Mes"],
                ] as const).map(([vista, texto]) => (
                  <button
                    key={vista}
                    type="button"
                    aria-pressed={calViewType === vista}
                    onClick={() => calendarRef.current?.getApi().changeView(vista)}
                  >
                    {texto}
                  </button>
                ))}
              </div>

              <CalendarSearch items={searchItems} onSelect={(it) => irAFecha(it.date)} placeholder="Buscar" />

              <button
                type="button"
                className="mac-cap mac-cap-round"
                onClick={() => toggleProximos(!showProximos)}
                aria-pressed={showProximos}
                aria-label="Próximos llamados"
                title={showProximos ? "Ocultar próximos llamados" : "Ver próximos llamados"}
              >
                <Icon name="panel" size={15} />
              </button>

              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  className="mac-cap mac-cap-round"
                  aria-label="Más opciones del calendario"
                  aria-expanded={calMenuOpen}
                  onClick={() => setCalMenuOpen((v) => !v)}
                >
                  <Icon name="more" size={15} />
                </button>
                {calMenuOpen && (
                  <>
                    <div style={{ position: "fixed", inset: 0, zIndex: 59 }} onClick={() => setCalMenuOpen(false)} />
                    <div className="mac-menu">
                      <button
                        type="button"
                        onClick={() => {
                          setCalMenuOpen(false)
                          calendarRef.current?.getApi().changeView("dayGridMonth")
                          setStackedMonths((v) => !v)
                        }}
                      >
                        <Icon name="cal" size={15} />
                        {stackedMonths ? "Ver un solo mes" : "Ver tres meses seguidos"}
                      </button>
                      {canJunta && (
                        <button type="button" onClick={() => { setCalMenuOpen(false); icsInputRef.current?.click() }}>
                          <Icon name="import" size={15} />
                          Importar invitación (.ics)
                        </button>
                      )}
                      <hr />
                      <div style={{ padding: "4px 5px" }} className="mac-popups-menu">{filtroEquipo}</div>
                      <hr />
                      <p>{liveConnected ? "Sincronización en vivo activa" : "Conectando con la sincronización en vivo"}</p>
                    </div>
                  </>
                )}
              </div>

              {canJunta && (
                <button type="button" className="mac-cap mac-cap-blue" aria-label={isProductorRole ? "Nueva junta" : "Nuevo llamado"} onClick={() => openCreateForDay(diaParaNuevo())}>
                  <Icon name="plus" size={15} stroke={2} />
                  <span className="solo-ancho">{isProductorRole ? "Nueva junta" : "Nuevo llamado"}</span>
                </button>
              )}
              </div>
            </div>

            <div style={filtersStyle}>
              {tiposCalendario.map(({ key, label, color, active, set }) => {
                const n = active ? conteoVisible(key) : 0
                return (
                  <button
                    key={key}
                    type="button"
                    className="mac-chk"
                    aria-pressed={active}
                    onClick={() => set(!active)}
                    style={{ "--c": color } as React.CSSProperties}
                  >
                    <i />
                    {label}
                    {n > 0 && <b>{n}</b>}
                  </button>
                )
              })}
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>{filtrosCalendario}</div>
            </div>

            <div style={{ display: "flex", alignItems: "flex-start", flex: 1 }}>
              <div
                ref={calendarShellRef}
                className="calendar-shell calendar-fill"
                style={{ flex: 1, minWidth: 0, "--semanas": calWeeks } as React.CSSProperties}
              >
                <FullCalendar
                  ref={calendarRef}
                  plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
                  initialView="dayGridMonth"
                  locale={esLocale}
                  firstDay={0}
                  eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
                  headerToolbar={false}
                  height="auto"
                  nowIndicator
                  views={{
                    dayGridMonth: { dayMaxEvents: false, fixedWeekCount: false },
                    timeGridWeek: { dayHeaderFormat: { weekday: "short", day: "numeric", omitCommas: true } },
                    timeGridDay: { dayHeaderFormat: { weekday: "long", day: "numeric", omitCommas: true } },
                  }}
                  scrollTime="06:00:00"
                  slotLabelFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
                  allDayText="Todo el día"
                  dayCellContent={numeroDeDia}
                  datesSet={(info) => {
                    setCalViewType(info.view.type)
                    setCalMonthStart(info.view.currentStart)
                    setCalEnd(info.view.currentEnd)
                    setCalTitle(info.view.title.charAt(0).toUpperCase() + info.view.title.slice(1))
                    setCalWeeks(Math.max(4, Math.round((info.view.activeEnd.getTime() - info.view.activeStart.getTime()) / 604800000)))
                  }}
                  events={events}
                  eventClassNames={(arg) => (arg.event.id === eventoAbierto ? ["ev-sel"] : [])}
                  selectable={canJunta}
                  selectMirror={canJunta}
                  unselectAuto
                  editable={canEdit}
                  eventResizableFromStart={canEdit}
                  select={handleCalendarSelect}
                  dateClick={(info) => {
                    // Picarle al número del día navega a la vista diaria.
                    if (
                      info.view.type === "dayGridMonth" &&
                      (info.jsEvent?.target as HTMLElement | null)?.closest(".fc-daygrid-day-number")
                    ) {
                      calendarRef.current?.getApi().changeView("timeGridDay", info.dateStr)
                    }
                  }}
                  eventClick={handleEventClick}
                  eventDrop={updateEventDate}
                  eventResize={updateEventDate}
                  eventMouseEnter={handleEventMouseEnter}
                  eventMouseLeave={() => setHoverTip(null)}
                  eventDisplay="block"
                />

                {/* Meses siguientes apilados debajo. Son la misma vista de mes, así
                    que las filas crecen y se ven todos los eventos. Picarle al número
                    del día abre la vista diaria vía el handler del shell. */}
                {stackedMonths && calViewType === "dayGridMonth" && calMonthStart &&
                  STACK_OFFSETS.map((offset) => {
                    const d = new Date(calMonthStart.getFullYear(), calMonthStart.getMonth() + offset, 1)
                    return (
                      <div key={`${d.getFullYear()}-${d.getMonth()}`}>
                        <h2 style={stackedMonthTitleStyle}>
                          {monthTitle(d).mes} <span style={{ fontWeight: 400, color: "#6E6E73" }}>{monthTitle(d).anio}</span>
                        </h2>
                        <FullCalendar
                          plugins={[dayGridPlugin, interactionPlugin]}
                          initialView="dayGridMonth"
                          locale={esLocale}
                          firstDay={0}
                          eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
                          initialDate={d}
                          headerToolbar={false}
                          height="auto"
                          dayMaxEvents={false}
                          fixedWeekCount={false}
                          // Sin días del mes vecino: el mes de arriba ya los muestra y
                          // se verían repetidos con sus eventos.
                          showNonCurrentDates={false}
                          dayCellContent={numeroDeDia}
                          events={events}
                          eventClassNames={(arg) => (arg.event.id === eventoAbierto ? ["ev-sel"] : [])}
                          editable={canEdit}
                          eventResizableFromStart={canEdit}
                          eventClick={handleEventClick}
                          eventDrop={updateEventDate}
                          eventResize={updateEventDate}
                          eventMouseEnter={handleEventMouseEnter}
                          eventMouseLeave={() => setHoverTip(null)}
                          eventDisplay="block"
                        />
                      </div>
                    )
                  })}
              </div>

              {showProximos && (
                <ProximosLlamados
                  events={eventsByType.llamados || []}
                  onOpen={(id) => handleEventClick({ event: { id } })}
                  onClose={() => toggleProximos(false)}
                />
              )}
            </div>
          </>
        )}

        {/* Celular: buscar, filtrar y elegir qué se ve */}
        {isMobile && mobileSearchOpen && (
          <div className="mac-sheet-veil" onClick={() => setMobileSearchOpen(false)}>
            <div className="mac-sheet" role="dialog" aria-modal="true" aria-label="Buscar y filtrar" onClick={(e) => e.stopPropagation()} style={{ minHeight: "62dvh" }}>
              <CalendarSearch
                items={searchItems}
                onSelect={(it) => { irAFecha(it.date); setMobileSearchOpen(false) }}
                placeholder="Buscar llamado o junta"
                large
              />
              <p style={sheetTitleStyle}>Qué se ve</p>
              <div style={sheetListStyle}>
                {tiposCalendario.map(({ key, label, color, active, set }) => (
                  <button
                    key={key}
                    type="button"
                    className="mac-chk"
                    aria-pressed={active}
                    onClick={() => set(!active)}
                    style={{ "--c": color, height: 44, padding: "0 14px", fontSize: 16, gap: 12, borderRadius: 0 } as React.CSSProperties}
                  >
                    <i style={{ width: 20, height: 20, borderRadius: 6 }} />
                    {label}
                  </button>
                ))}
              </div>
              <p style={sheetTitleStyle}>Filtros</p>
              <div className="mac-popups-full">{filtrosCalendario}</div>
              {canJunta && (
                <button
                  type="button"
                  className="mac-cap"
                  style={{ width: "100%", height: 44, marginTop: 14, borderRadius: 14, fontSize: 16, color: "#0071E3" }}
                  onClick={() => { setMobileSearchOpen(false); icsInputRef.current?.click() }}
                >
                  Importar invitación (.ics)
                </button>
              )}
            </div>
          </div>
        )}

        {modalOpen && (
          <div style={overlayStyle} className="modal-overlay">
            <DraggableModalPanel
              enabled={!isMobile}
              resetKey={modalOpen ? "form-modal" : "form-modal-closed"}
              className={
                isMobile
                  ? "modal-panel modal-panel-mobile"
                  : "modal-panel modal-panel-draggable"
              }
              style={{
                ...formModalStyle,
                width: isMobile ? "100%" : 680,
                height: isMobile ? "100%" : "auto",
                maxHeight: isMobile ? "100%" : "88vh",
                borderRadius: isMobile ? 0 : 18,
                opacity: 1,
                animation: "none",
              }}
            >
              <div
                data-drag-handle
                style={{
                  ...formModalHeaderStyle,
                  ...(!isMobile ? draggableModalHeaderStyle : {}),
                }}
              >
                <div>
                  <h2 style={formModalTitleStyle}>
                    {selectedJunta
                      ? "Editar junta"
                      : selectedVacation
                        ? "Editar vacaciones"
                        : selectedShoot
                          ? "Editar llamado"
                          : entryMode === "personal"
                            ? (selectedPersonal ? "Editar evento personal" : "Nuevo evento personal")
                          : entryMode === "ensayo"
                            ? (selectedEnsayo ? "Editar ensayo" : "Nuevo ensayo")
                            : entryMode === "junta"
                              ? "Nueva junta"
                              : isVacationForm
                                ? "Nuevas vacaciones"
                                : "Nuevo llamado"}
                  </h2>
                  {!isVacationForm && selectedDate && (
                    <p style={formModalMetaStyle}>
                      {formatVacationRange(
                        selectedDate,
                        getEffectiveShootEndDate()
                      )}
                    </p>
                  )}
                </div>

                <button
                  onClick={() => {
                    setModalOpen(false)
                    resetForm()
                  }}
                  style={formModalCloseStyle}
                  aria-label="Cerrar"
                >
                  ×
                </button>
              </div>

              <div style={formModalBodyStyle}>
                {!selectedShoot && !selectedVacation && !selectedJunta && !selectedEnsayo && !selectedPersonal && (canEdit || isProductorRole) && (
                  <div style={{
                    ...entryModeSwitchWrapStyle,
                    // En teléfono las pestañas no caben en una fila: se acomodan en dos.
                    ...(isMobile
                      ? { display: "flex", flexWrap: "wrap" as const, gap: 6, alignSelf: "start" }
                      : { gridTemplateColumns: `repeat(${(canEdit ? 1 : 0) + (canManageVacations ? 1 : 0) + 1 + (canEdit ? 1 : 0) + (canPersonal ? 1 : 0)}, 1fr)` }),
                  }}>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          if (vacationStartDate) {
                            setSelectedDate(vacationStartDate)
                            setSelectedEndDate(vacationEndDate || vacationStartDate)
                          }
                          setEntryMode("shoot")
                        }}
                        style={{
                          ...entryModeSwitchButtonStyle,
                          ...(entryMode === "shoot" ? entryModeSwitchActiveStyle : {}),
                        }}
                      >
                        Llamado
                      </button>
                    )}
                    {canManageVacations && (
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedDate) {
                            setVacationStartDate(selectedDate)
                            setVacationEndDate(getEffectiveShootEndDate())
                          }
                          setEntryMode("vacation")
                        }}
                        style={{
                          ...entryModeSwitchButtonStyle,
                          ...(entryMode === "vacation" ? entryModeSwitchActiveStyle : {}),
                        }}
                      >
                        Vacaciones
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedDate) setJuntaDate(selectedDate)
                        setEntryMode("junta")
                      }}
                      style={{
                        ...entryModeSwitchButtonStyle,
                        ...(entryMode === "junta" ? entryModeSwitchActiveStyle : {}),
                      }}
                    >
                      Junta
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedDate) setEnsayoDate(selectedDate)
                          setEntryMode("ensayo")
                        }}
                        style={{
                          ...entryModeSwitchButtonStyle,
                          ...(entryMode === "ensayo" ? entryModeSwitchActiveStyle : {}),
                        }}
                      >
                        Ensayo
                      </button>
                    )}
                    {canPersonal && (
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedDate) setPersonalDate(selectedDate)
                          setEntryMode("personal")
                        }}
                        style={{
                          ...entryModeSwitchButtonStyle,
                          ...(entryMode === "personal" ? entryModeSwitchActiveStyle : {}),
                        }}
                      >
                        Personal
                      </button>
                    )}
                  </div>
                )}

                {entryMode === "personal" && canPersonal && !selectedShoot && !selectedVacation && !selectedJunta ? (
                  <div style={formModalColumnStyle}>
                    <p style={formModalSectionLabelStyle}>{selectedPersonal ? "Editar evento personal" : "Nuevo evento personal"}</p>
                    <p style={{ margin: 0, color: "#6E6E73", fontSize: 12 }}>
                      Solo tú ves este evento. No se avisa ni se muestra a nadie más.
                    </p>

                    <div>
                      <label style={formModalLabelStyle}>Título</label>
                      <input
                        type="text"
                        value={personalTitulo}
                        onChange={(e) => setPersonalTitulo(e.target.value)}
                        placeholder="Ej. Dentista, comida con familia..."
                        style={formModalInputStyle}
                      />
                    </div>

                    <DatePickerField
                      label="Fecha"
                      value={personalDate}
                      labelStyle={formModalLabelStyle}
                      onChange={setPersonalDate}
                    />

                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", color: "#3A3A3C", fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={personalAllDay}
                        onChange={(e) => setPersonalAllDay(e.target.checked)}
                      />
                      Todo el día
                    </label>

                    {!personalAllDay && (
                      <div style={{ display: "flex", gap: 12 }}>
                        <div style={{ flex: 1 }}>
                          <label style={formModalLabelStyle}>Hora inicio</label>
                          <input
                            type="time"
                            value={personalStartTime}
                            onChange={(e) => setPersonalStartTime(e.target.value)}
                            style={formModalInputStyle}
                          />
                        </div>
                        <div style={{ flex: 1 }}>
                          <label style={formModalLabelStyle}>Hora fin</label>
                          <input
                            type="time"
                            value={personalEndTime}
                            onChange={(e) => setPersonalEndTime(e.target.value)}
                            style={formModalInputStyle}
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label style={formModalLabelStyle}>Notas (opcional)</label>
                      <textarea
                        value={personalNotas}
                        onChange={(e) => setPersonalNotas(e.target.value)}
                        rows={3}
                        style={{ ...formModalInputStyle, resize: "vertical", minHeight: 72 }}
                      />
                    </div>
                  </div>
                ) : entryMode === "ensayo" && !selectedShoot && !selectedVacation && !selectedJunta ? (
                  <div style={formModalColumnStyle}>
                    <p style={formModalSectionLabelStyle}>{selectedEnsayo ? "Editar ensayo" : "Nuevo ensayo"}</p>

                    <div>
                      <label style={formModalLabelStyle}>Título (opcional)</label>
                      <input
                        type="text"
                        value={ensayoTitulo}
                        onChange={(e) => setEnsayoTitulo(e.target.value)}
                        placeholder="Ej. Ensayo general, Acto II..."
                        style={formModalInputStyle}
                      />
                    </div>

                    <DatePickerField
                      label="Fecha"
                      value={ensayoDate}
                      labelStyle={formModalLabelStyle}
                      onChange={setEnsayoDate}
                    />

                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", color: "#3A3A3C", fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={ensayoAllDay}
                        onChange={(e) => setEnsayoAllDay(e.target.checked)}
                      />
                      Todo el día
                    </label>

                    {!ensayoAllDay && (
                      <div style={{ display: "flex", gap: 12 }}>
                        <div style={{ flex: 1 }}>
                          <label style={formModalLabelStyle}>Hora inicio</label>
                          <input
                            type="time"
                            value={ensayoStartTime}
                            onChange={(e) => setEnsayoStartTime(e.target.value)}
                            style={formModalInputStyle}
                          />
                        </div>
                        <div style={{ flex: 1 }}>
                          <label style={formModalLabelStyle}>Hora fin</label>
                          <input
                            type="time"
                            value={ensayoEndTime}
                            onChange={(e) => setEnsayoEndTime(e.target.value)}
                            style={formModalInputStyle}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : entryMode === "junta" && !selectedShoot && !selectedVacation ? (
                  <div style={formModalColumnStyle}>
                    <p style={formModalSectionLabelStyle}>Nueva Junta</p>

                    {/* Tipo */}
                    <div>
                      <label style={formModalLabelStyle}>Tipo de Junta</label>
                      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        {(["Brief", "PPM", "Junta Cliente", "Junta Interna"] as const).map((tipo) => (
                          <button
                            key={tipo}
                            type="button"
                            onClick={() => setJuntaTipo(tipo)}
                            style={{
                              padding: "6px 14px",
                              borderRadius: 8,
                              border: juntaTipo === tipo ? "1px solid #2C6FB7" : "1px solid rgba(0,0,0,0.14)",
                              background: juntaTipo === tipo ? "rgba(8,145,178,0.15)" : "transparent",
                              color: juntaTipo === tipo ? "#0E7490" : "#6E6E73",
                              fontSize: 13,
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            {tipo}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Título */}
                    <div>
                      <label style={formModalLabelStyle}>Título</label>
                      <input
                        type="text"
                        value={juntaTitulo}
                        onChange={(e) => setJuntaTitulo(e.target.value)}
                        style={formModalInputStyle}
                        placeholder="Ej. Kick-off campaña verano"
                      />
                    </div>

                    {/* Fecha y horas */}
                    <div style={formModalRowStyle}>
                      <DatePickerField
                        label="Fecha"
                        value={juntaDate}
                        labelStyle={formModalLabelStyle}
                        onChange={setJuntaDate}
                      />
                    </div>
                    <div style={formModalRowStyle}>
                      <div style={{ flex: 1 }}>
                        <label style={formModalLabelStyle}>
                          Hora inicio
                          <span style={{ marginLeft: 6, fontSize: 10, color: "#6E6E73", fontWeight: 400 }}>
                            (hora del invite — ajusta si es necesario)
                          </span>
                        </label>
                        <input
                          type="time"
                          value={juntaStartTime}
                          onChange={(e) => setJuntaStartTime(e.target.value)}
                          style={{ ...formModalInputStyle, colorScheme: "dark" }}
                        />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={formModalLabelStyle}>Hora fin (opcional)</label>
                        <input
                          type="time"
                          value={juntaEndTime}
                          onChange={(e) => setJuntaEndTime(e.target.value)}
                          style={{ ...formModalInputStyle, colorScheme: "dark" }}
                        />
                      </div>
                    </div>

                    {/* Recurrencia semanal */}
                    {!selectedJunta && (
                      <div>
                        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={juntaRecurrente}
                            onChange={(e) => setJuntaRecurrente(e.target.checked)}
                            style={{ width: 16, height: 16, cursor: "pointer" }}
                          />
                          <span style={{ ...formModalLabelStyle, margin: 0 }}>Junta recurrente (se repite cada semana)</span>
                        </label>
                        {juntaRecurrente && (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                            <span style={{ fontSize: 13, color: "#6E6E73" }}>Repetir durante</span>
                            <input
                              type="number"
                              min={1}
                              max={52}
                              value={juntaRecurrenteSemanas}
                              onChange={(e) => setJuntaRecurrenteSemanas(Math.max(1, Math.min(52, Number(e.target.value) || 1)))}
                              style={{ ...formModalInputStyle, width: 64, textAlign: "center" }}
                            />
                            <span style={{ fontSize: 13, color: "#6E6E73" }}>
                              semana{juntaRecurrenteSemanas === 1 ? "" : "s"} (crea {juntaRecurrenteSemanas} junta{juntaRecurrenteSemanas === 1 ? "" : "s"} independientes, una por semana; borrar una no afecta a las demás)
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Liga de reunión */}
                    <div>
                      <label style={formModalLabelStyle}>
                        Liga de reunión
                        {juntaLink && (
                          <span style={{ marginLeft: 8, fontSize: 10, color: "#248A3D", fontWeight: 700 }}>
                            ✓ Detectada automáticamente
                          </span>
                        )}
                      </label>
                      <input
                        type="url"
                        value={juntaLink}
                        onChange={(e) => setJuntaLink(e.target.value)}
                        style={formModalInputStyle}
                        placeholder="https://meet.google.com/... o https://zoom.us/j/..."
                      />
                    </div>

                    {/* Dirección */}
                    <div>
                      <label style={formModalLabelStyle}>Dirección (opcional)</label>
                      <input
                        type="text"
                        value={juntaDireccion}
                        onChange={(e) => setJuntaDireccion(e.target.value)}
                        style={formModalInputStyle}
                        placeholder="Calle, número, colonia..."
                      />
                    </div>

                    {/* Liga Google Maps */}
                    <div>
                      <label style={formModalLabelStyle}>Liga de Google Maps (opcional)</label>
                      <input
                        type="url"
                        value={juntaMapsLink}
                        onChange={(e) => setJuntaMapsLink(e.target.value)}
                        style={formModalInputStyle}
                        placeholder="https://maps.google.com/... o https://maps.app.goo.gl/..."
                      />
                    </div>

                    {/* Notas */}
                    <div>
                      <label style={formModalLabelStyle}>Notas (opcional)</label>
                      <textarea
                        value={juntaNotas}
                        onChange={(e) => setJuntaNotas(e.target.value)}
                        rows={3}
                        style={{ ...formModalInputStyle, resize: "vertical", minHeight: 72 }}
                        placeholder="Tema, agenda, etc."
                      />
                    </div>

                    {/* Personal asistente */}
                    <div>
                      <label style={formModalLabelStyle}>Personal asistente</label>

                      {/* Chips de seleccionados */}
                      {juntaAttendees.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6, marginBottom: 8 }}>
                          {juntaAttendees.map((empId) => {
                            const emp = employees.find((e: any) => e.id === empId)
                            if (!emp) return null
                            return (
                              <span key={empId} style={{
                                display: "inline-flex", alignItems: "center", gap: 5,
                                padding: "3px 10px", borderRadius: 999,
                                background: "rgba(8,145,178,0.15)",
                                border: "1px solid rgba(8,145,178,0.35)",
                                color: "#0E7490", fontSize: 12,
                              }}>
                                {employeeDisplayName(emp)}
                                <button
                                  type="button"
                                  onClick={() => setJuntaAttendees(prev => prev.filter(id => id !== empId))}
                                  style={{ background: "none", border: "none", color: "#0E7490", cursor: "pointer", padding: 0, fontSize: 14, lineHeight: 1, marginLeft: 2 }}
                                >×</button>
                              </span>
                            )
                          })}
                        </div>
                      )}

                      {/* Buscador */}
                      <div style={{ position: "relative" }}>
                        <input
                          type="text"
                          value={juntaAttendeeSearch}
                          onChange={(e) => { setJuntaAttendeeSearch(e.target.value); setJuntaAttendeeDropOpen(true) }}
                          onFocus={() => setJuntaAttendeeDropOpen(true)}
                          onBlur={() => setTimeout(() => setJuntaAttendeeDropOpen(false), 150)}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return
                            const q = juntaAttendeeSearch.toLowerCase()
                            const filtered = (employees as any[]).filter(emp =>
                              !juntaAttendees.includes(emp.id) && (
                                emp.nombre?.toLowerCase().includes(q) ||
                                emp.apellido_paterno?.toLowerCase().includes(q) ||
                                emp.apellido_materno?.toLowerCase().includes(q) ||
                                emp.nickname?.toLowerCase().includes(q) ||
                                emp.puesto?.toLowerCase().includes(q)
                              )
                            )
                            // ENTER selecciona cuando queda una sola coincidencia
                            if (filtered.length === 1) {
                              e.preventDefault()
                              setJuntaAttendees(prev => [...prev, filtered[0].id])
                              setJuntaAttendeeSearch("")
                              setJuntaAttendeeDropOpen(true)
                            }
                          }}
                          placeholder="Buscar empleado..."
                          style={{ ...formModalInputStyle, width: "100%", boxSizing: "border-box" }}
                        />
                        {juntaAttendeeDropOpen && (() => {
                          const q = juntaAttendeeSearch.toLowerCase()
                          const filtered = (employees as any[]).filter(emp =>
                            !juntaAttendees.includes(emp.id) && (
                              emp.nombre?.toLowerCase().includes(q) ||
                              emp.apellido_paterno?.toLowerCase().includes(q) ||
                              emp.apellido_materno?.toLowerCase().includes(q) ||
                              emp.nickname?.toLowerCase().includes(q) ||
                              emp.puesto?.toLowerCase().includes(q)
                            )
                          )
                          if (!filtered.length) return null
                          return (
                            <div style={{
                              position: "absolute", top: "100%", left: 0, right: 0, zIndex: 100,
                              background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.14)",
                              borderRadius: 10, marginTop: 4, maxHeight: 200, overflowY: "auto",
                              boxShadow: "0 8px 24px rgba(0,0,0,0.09)",
                            }}>
                              {filtered.map((emp: any) => (
                                <button
                                  key={emp.id}
                                  type="button"
                                  onMouseDown={() => {
                                    setJuntaAttendees(prev => [...prev, emp.id])
                                    setJuntaAttendeeSearch("")
                                    setJuntaAttendeeDropOpen(true)
                                  }}
                                  style={{
                                    display: "block", width: "100%", textAlign: "left",
                                    padding: "8px 12px", background: "none", border: "none",
                                    color: "#1D1D1F", fontSize: 13, cursor: "pointer",
                                    borderBottom: "1px solid rgba(0,0,0,0.07)",
                                  }}
                                  onMouseEnter={e => (e.currentTarget.style.background = "rgba(0,0,0,0.07)")}
                                  onMouseLeave={e => (e.currentTarget.style.background = "none")}
                                >
                                  <span style={{ fontWeight: 500 }}>{employeeDisplayName(emp)}</span>
                                  {emp.puesto && <span style={{ color: "#6E6E73", marginLeft: 6, fontSize: 11 }}>· {emp.puesto}</span>}
                                </button>
                              ))}
                            </div>
                          )
                        })()}
                      </div>
                    </div>

                    {/* Invitar personas externas */}
                    <div>
                      <label style={formModalLabelStyle}>
                        Invitar personas externas
                        <span style={{ marginLeft: 6, fontSize: 10, color: "#6E6E73", fontWeight: 400 }}>
                          (recibirán email con .ics)
                        </span>
                      </label>
                      {/* Chips de emails externos */}
                      {juntaExternalEmails.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8, marginTop: 6 }}>
                          {juntaExternalEmails.map((email) => (
                            <span key={email} style={{
                              display: "inline-flex", alignItems: "center", gap: 5,
                              padding: "3px 10px", borderRadius: 999,
                              background: "rgba(14,165,233,0.12)",
                              border: "1px solid rgba(56,189,248,0.25)",
                              color: "#0066CC", fontSize: 12,
                            }}>
                              {email}
                              <button
                                type="button"
                                onClick={() => setJuntaExternalEmails(prev => prev.filter(e => e !== email))}
                                style={{ background: "none", border: "none", color: "#0066CC", cursor: "pointer", padding: 0, fontSize: 13, lineHeight: 1 }}
                              >×</button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div style={{ display: "flex", gap: 8 }}>
                        <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                        <input
                          type="email"
                          value={juntaEmailInput}
                          onChange={(e) => setJuntaEmailInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === ",") {
                              e.preventDefault()
                              const typed = juntaEmailInput.trim().replace(/,$/, "")
                              // Si hay sugerencias, Enter toma la primera coincidencia
                              const q = typed.toLowerCase()
                              const firstMatch = q
                                ? externalContacts.find(c => c.includes(q) && !juntaExternalEmails.includes(c))
                                : undefined
                              const email = typed.includes("@") ? typed : (firstMatch || typed)
                              if (email.includes("@") && !juntaExternalEmails.includes(email)) {
                                setJuntaExternalEmails(prev => [...prev, email])
                              }
                              setJuntaEmailInput("")
                            }
                          }}
                          style={{ ...formModalInputStyle, width: "100%" }}
                          placeholder="nombre@empresa.com — Enter para agregar"
                        />
                        {(() => {
                          const q = juntaEmailInput.trim().toLowerCase()
                          if (!q) return null
                          const matches = externalContacts
                            .filter(c => c.includes(q) && !juntaExternalEmails.includes(c) && c !== q)
                            .slice(0, 6)
                          if (matches.length === 0) return null
                          return (
                            <div style={{
                              position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 50,
                              background: "#FFFFFF", border: "1px solid rgba(56,189,248,0.25)",
                              borderRadius: 10, boxShadow: "0 16px 48px rgba(0,0,0,0.12)",
                              maxHeight: 200, overflowY: "auto", padding: "4px 0",
                            }}>
                              <div style={{ padding: "6px 12px 4px", fontSize: 10, fontWeight: 700, color: "#86868B",}}>
                                Contactos anteriores
                              </div>
                              {matches.map((email) => (
                                <button
                                  key={email}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault()
                                    setJuntaExternalEmails(prev => [...prev, email])
                                    setJuntaEmailInput("")
                                  }}
                                  style={{
                                    display: "block", width: "100%", textAlign: "left",
                                    padding: "7px 12px", background: "none", border: "none",
                                    color: "#0066CC", fontSize: 12, cursor: "pointer",
                                  }}
                                >
                                  {email}
                                </button>
                              ))}
                            </div>
                          )
                        })()}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const email = juntaEmailInput.trim()
                            if (email.includes("@") && !juntaExternalEmails.includes(email)) {
                              setJuntaExternalEmails(prev => [...prev, email])
                            }
                            setJuntaEmailInput("")
                          }}
                          style={{
                            padding: "0 14px", borderRadius: 8, border: "1px solid rgba(56,189,248,0.25)",
                            background: "rgba(14,165,233,0.10)", color: "#0066CC",
                            fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
                          }}
                        >
                          + Agregar
                        </button>
                      </div>
                    </div>
                  </div>
                ) : isVacationForm ? (
                  <div style={formModalColumnStyle}>
                    <p style={formModalSectionLabelStyle}>Vacaciones</p>

                    <div style={formModalRowStyle}>
                      <DatePickerField
                        label="Desde"
                        value={vacationStartDate}
                        labelStyle={formModalLabelStyle}
                        onChange={(nextValue) => {
                          setVacationStartDate(nextValue)
                          if (vacationEndDate && nextValue > vacationEndDate) {
                            setVacationEndDate(nextValue)
                          }
                        }}
                      />
                      <DatePickerField
                        label="Hasta"
                        value={vacationEndDate}
                        minDate={vacationStartDate || undefined}
                        labelStyle={formModalLabelStyle}
                        onChange={setVacationEndDate}
                      />
                    </div>

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Empleados</label>
                      <Select
                        isMulti
                        styles={compactSelectThemeStyles}
                        placeholder="Seleccionar..."
                        options={employees.map((employee) => ({
                          value: employee.id,
                          label: `${employeeSelectLabel(employee)}${
                            isEmployeeUnavailableForVacation(employee.id)
                              ? " — NO DISPONIBLE"
                              : ""
                          }`,
                          isDisabled: isEmployeeUnavailableForVacation(employee.id),
                        }))}
                        value={employees
                          .filter((employee) => selectedEmployees.includes(employee.id))
                          .map((employee) => ({
                            value: employee.id,
                            label: employeeSelectLabel(employee),
                          }))}
                        onChange={(selected) => {
                          setSelectedEmployees(selected.map((item) => item.value))
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <>
                <div
                  style={{
                    ...formModalColumnsStyle,
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                  }}
                >
                  <div style={formModalColumnStyle}>
                    <p style={formModalSectionLabelStyle}>Detalles</p>

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Nombre</label>
                      <input
                        placeholder="Nombre del llamado"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        style={formModalInputStyle}
                      />
                    </div>

                    <div style={formModalRowStyle}>
                      <div style={formModalFieldStyle}>
                        <label style={formModalLabelStyle}>Cliente</label>
                        <select
                          value={clientId}
                          onChange={(event) => {
                            const val = event.target.value
                            if (val === "__NEW_CLIENT__") {
                              setNewClientName("")
                              setShowAddClient(true)
                            } else {
                              setClientId(val)
                              setSubfolderId("")
                              setProjectId("")
                            }
                          }}
                          style={formModalSelectStyle}
                        >
                          <option value="">Selecciona cliente</option>
                          {allClients.map((client) => (
                            <option key={client.id} value={client.id}>
                              {client.name}
                            </option>
                          ))}
                          <option value="__NEW_CLIENT__">＋ Crear cliente nuevo...</option>
                        </select>
                      </div>
                      <div style={formModalFieldStyle}>
                        <label style={formModalLabelStyle}>Subcarpeta</label>
                        <select
                          value={subfolderId}
                          onChange={(event) => {
                            const val = event.target.value
                            if (val === "__NEW_SUBFOLDER__") {
                              setNewSubfolderName("")
                              setShowAddSubfolder(true)
                            } else {
                              setSubfolderId(val)
                              setProjectId("")
                            }
                          }}
                          disabled={!clientId}
                          style={{
                            ...formModalSelectStyle,
                            opacity: clientId ? 1 : 0.65,
                          }}
                        >
                          <option value="">
                            {clientId
                              ? "Selecciona subcarpeta"
                              : "Primero elige cliente"}
                          </option>
                          {formSubfolderOptions.map((subfolder) => (
                            <option key={subfolder.id} value={subfolder.id}>
                              {subfolder.name}
                            </option>
                          ))}
                          {clientId && (
                            <option value="__NEW_SUBFOLDER__">＋ Crear subcarpeta nueva...</option>
                          )}
                        </select>
                      </div>
                    </div>

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Proyecto</label>
                      <select
                        value={projectId}
                        onChange={(event) => {
                          const val = event.target.value
                          if (val === "__NEW_PROJECT__") {
                            setNewProjectName("")
                            setShowAddProject(true)
                          } else {
                            setProjectId(val)
                          }
                        }}
                        disabled={!subfolderId}
                        style={{
                          ...formModalSelectStyle,
                          opacity: subfolderId ? 1 : 0.65,
                        }}
                      >
                        <option value="">
                          {subfolderId
                            ? "Selecciona proyecto"
                            : "Primero elige subcarpeta"}
                        </option>
                        {formProjectOptions.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                        {subfolderId && (
                          <option value="__NEW_PROJECT__">＋ Crear proyecto nuevo...</option>
                        )}
                      </select>
                    </div>

                    {allClients.length === 0 && isAdmin && (
                      <p style={formModalHintStyle}>
                        Crea carpetas de cliente en{" "}
                        <a href="/proyectos" style={formModalLinkStyle}>
                          Proyectos
                        </a>
                        .
                      </p>
                    )}

                    <div style={formModalRowStyle}>
                      <div style={formModalFieldStyle}>
                        <label style={formModalLabelStyle}>Locación</label>
                        <input
                          placeholder="Locación"
                          value={location}
                          onChange={(e) => setLocation(e.target.value)}
                          style={formModalInputStyle}
                        />
                      </div>
                      </div>

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Dirección</label>
                      <input
                        placeholder="Dirección"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        style={formModalInputStyle}
                      />
                    </div>

                    <div style={formModalInlineOptionsStyle}>
                      <label style={formModalInlineCheckStyle}>
                        <input
                          type="checkbox"
                          checked={useCustomColor}
                          onChange={(e) => setUseCustomColor(e.target.checked)}
                        />
                        Color especial
                      </label>
                      {useCustomColor && (
                        <input
                          type="color"
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          style={formModalColorInputStyle}
                        />
                      )}
                    </div>
                  </div>

                  <div style={formModalColumnStyle}>
                    <p style={formModalSectionLabelStyle}>Producción</p>

                    <div style={formModalRowStyle}>
                      <DatePickerField
                        label="Desde"
                        value={selectedDate}
                        labelStyle={formModalLabelStyle}
                        onChange={(nextValue) => {
                          setSelectedDate(nextValue)
                          setVacationStartDate(nextValue)
                          if (selectedEndDate && nextValue > selectedEndDate) {
                            setSelectedEndDate(nextValue)
                            setVacationEndDate(nextValue)
                          }
                        }}
                      />
                      <DatePickerField
                        label="Hasta"
                        value={getEffectiveShootEndDate()}
                        minDate={selectedDate || undefined}
                        labelStyle={formModalLabelStyle}
                        onChange={(nextValue) => {
                          setSelectedEndDate(nextValue)
                          setVacationEndDate(nextValue)
                          if (selectedDate && nextValue > selectedDate) {
                            setAllDay(true)
                          }
                        }}
                      />
                    </div>

                    <div style={formModalRowStyle}>
                      <div style={formModalFieldStyle}>
                        <label style={formModalLabelStyle}>Estado</label>
                        <select
                          value={status}
                          onChange={(e) => setStatus(e.target.value)}
                          style={formModalInputStyle}
                        >
                          <option value="tentative">Tentativo</option>
                          <option value="confirmed">Confirmado</option>
                          <option value="cancelled">Cancelado</option>
                          <option value="wrap">Wrap</option>
                        </select>
                      </div>
                      <div style={formModalFieldStyle}>
                        <label style={formModalLabelStyle}>Horario</label>
                        <label style={formModalInlineCheckStyle}>
                          <input
                            type="checkbox"
                            checked={allDay}
                            onChange={(e) => setAllDay(e.target.checked)}
                          />
                          Todo el día
                        </label>
                      </div>
                    </div>

                    {!allDay && (
                      <div style={formModalRowStyle}>
                        <div style={formModalFieldStyle}>
                          <label style={formModalLabelStyle}>Inicio</label>
                          <input
                            type="time"
                            value={startTime}
                            onChange={(e) => setStartTime(e.target.value)}
                            style={formModalInputStyle}
                          />
                        </div>
                        <div style={formModalFieldStyle}>
                          <label style={formModalLabelStyle}>Fin</label>
                          <input
                            type="time"
                            value={endTime}
                            onChange={(e) => setEndTime(e.target.value)}
                            style={formModalInputStyle}
                          />
                        </div>
                      </div>
                    )}

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Horario Avanzada (Retro)</label>
                      <input
                        type="time"
                        value={horarioAvanzada}
                        onChange={(e) => setHorarioAvanzada(e.target.value)}
                        style={formModalInputStyle}
                      />
                    </div>

                    <p style={{ ...formModalSectionLabelStyle, marginTop: 14 }}>
                      Recursos
                    </p>

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Personal Retro</label>
                      <Select
                        isMulti
                        styles={compactSelectThemeStyles}
                        placeholder="Seleccionar..."
                        options={employees.map((employee) => ({
                          value: employee.id,
                          label: `${employeeSelectLabel(employee)}${
                            isEmployeeBusy(employee.id) ? " — OCUPADO" : ""
                          }`,
                          isDisabled: isEmployeeBusy(employee.id),
                        }))}
                        value={employees
                          .filter((employee) => selectedEmployees.includes(employee.id))
                          .map((employee) => ({
                            value: employee.id,
                            label: employeeSelectLabel(employee),
                          }))}
                        onChange={(selected) => {
                          setSelectedEmployees(selected.map((item) => item.value))
                        }}
                      />
                    </div>

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Técnicos</label>
                      <Select
                        isMulti
                        styles={compactSelectThemeStyles}
                        placeholder="Seleccionar..."
                        options={technicalResources.map((resource) => ({
                          value: resource.id,
                          label: `${resource.name} — ${resource.category}${
                            isResourceBusy(resource.id) ? " — OCUPADO" : ""
                          }`,
                          isDisabled: isResourceBusy(resource.id),
                        }))}
                        value={technicalResources
                          .filter((r) => selectedResources.includes(r.id))
                          .map((r) => ({
                            value: r.id,
                            label: `${r.name} — ${r.category}`,
                          }))}
                        onChange={(selected) => {
                          setSelectedResources(selected.map((item) => item.value))
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div style={formModalNotesBlockStyle}>
                  <p style={formModalSectionLabelStyle}>Notas</p>
                  <div
                    style={{
                      ...formModalNotesGridStyle,
                      gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)",
                    }}
                  >
                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Públicas</label>
                      <textarea
                        placeholder="Visibles para el equipo"
                        value={publicNotes}
                        onChange={(e) => setPublicNotes(e.target.value)}
                        style={formModalTextareaStyle}
                      />
                    </div>

                    {canEdit && (
                      <div style={formModalFieldStyle}>
                        <label style={formModalLabelStyle}>Privadas</label>
                        <textarea
                          placeholder="Solo admins"
                          value={privateNotes}
                          onChange={(e) => setPrivateNotes(e.target.value)}
                          style={formModalTextareaStyle}
                        />
                      </div>
                    )}

                    <div style={formModalFieldStyle}>
                      <label style={formModalLabelStyle}>Producción</label>
                      <textarea
                        placeholder="Logística y detalles"
                        value={productionNotes}
                        onChange={(e) => setProductionNotes(e.target.value)}
                        style={formModalTextareaStyle}
                      />
                    </div>
                  </div>
                </div>
                  </>
                )}
              </div>

              <div style={formModalFooterStyle}>
                <button
                  onClick={() => {
                    setModalOpen(false)
                    resetForm()
                  }}
                  style={formModalSecondaryButtonStyle}
                >
                  Cancelar
                </button>
                <button
                  onClick={saveEntry}
                  disabled={savingEntry}
                  style={{ ...formModalPrimaryButtonStyle, opacity: savingEntry ? 0.6 : 1, cursor: savingEntry ? "not-allowed" : "pointer" }}
                >
                  {savingEntry
                    ? "Guardando..."
                    : entryMode === "personal"
                    ? selectedPersonal
                      ? "Guardar evento"
                      : "Crear evento"
                    : entryMode === "ensayo"
                    ? selectedEnsayo
                      ? "Guardar ensayo"
                      : "Crear ensayo"
                    : entryMode === "junta"
                    ? selectedJunta
                      ? "Guardar junta"
                      : "Crear junta"
                    : isVacationForm
                      ? selectedVacation
                        ? "Guardar"
                        : "Crear vacaciones"
                      : selectedShoot
                        ? "Guardar"
                        : "Crear llamado"}
                </button>
              </div>
            </DraggableModalPanel>
          </div>
        )}

        {vacationDetailsOpen && selectedVacation && (() => {
          const gente = getVacationEmployees(selectedVacation.id)
          return (
            <EventDrawer
              onClose={() => setVacationDetailsOpen(false)}
              label="Vacaciones"
              tipo={TIPO.vacaciones}
              title={formatVacationTitle(selectedVacation, vacationEmployees)}
              date={rangoLargo(selectedVacation.start_date, selectedVacation.end_date)}
              onEdit={canManageVacations ? openEditVacation : undefined}
              menu={canManageVacations ? [{ label: "Borrar vacaciones", onClick: deleteVacation, danger: true }] : []}
            >
              <DrawerSection title="Quién" hint={`${gente.length} ${gente.length === 1 ? "persona" : "personas"}`}>
                {gente.length > 0 ? (
                  <PeopleList
                    people={gente.map((e: any) => ({ id: e.id, name: employeeDisplayName(e), detail: e.puesto, initials: inicialesDe(e) }))}
                  />
                ) : (
                  <DrawerEmpty>Nadie asignado.</DrawerEmpty>
                )}
              </DrawerSection>
            </EventDrawer>
          )
        })()}

        {/* ── Cumpleaños / Aniversario ── */}
        {dateEventDetailsOpen && selectedDateEvent && (() => {
          const { type, employee, year } = selectedDateEvent
          const isBirthday = type === "birthday"

          let subtitle = ""
          if (isBirthday && employee.cumpleanos) {
            const [, month, day] = employee.cumpleanos.split("-")
            subtitle = fechaLarga(`${year}-${month}-${day}`)
          } else if (!isBirthday && employee.fecha_ingreso) {
            const hireYear = parseInt(employee.fecha_ingreso.split("-")[0])
            const years = year - hireYear
            subtitle = `${years} ${years === 1 ? "año" : "años"} en Retro Casa`
          }

          return (
            <EventDrawer
              onClose={() => { setDateEventDetailsOpen(false); setSelectedDateEvent(null) }}
              label={isBirthday ? "Cumpleaños" : "Aniversario"}
              tipo={isBirthday ? TIPO.cumple : TIPO.aniv}
              overline={employee.puesto || undefined}
              title={employeeDisplayName(employee)}
              date={subtitle}
            />
          )
        })()}

        {juntaDetailsOpen && selectedJunta && (() => {
          const cerrar = () => { setJuntaDetailsOpen(false); setSelectedJunta(null) }
          const inicio = selectedJunta.hora_inicio ? String(selectedJunta.hora_inicio).slice(0, 5) : ""
          const fin = selectedJunta.hora_fin ? String(selectedJunta.hora_fin).slice(0, 5) : ""
          const asistentes = (juntaAttendeeMap[selectedJunta.id] || [])
            .map((empId) => employees.find((e: any) => e.id === empId))
            .filter(Boolean) as any[]
          const externos: string[] = selectedJunta.external_emails || []
          const total = asistentes.length + externos.length
          const direccion = selectedJunta.direccion?.trim()
          const mapsHref = selectedJunta.maps_link
            || (direccion ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}` : "")

          return (
            <EventDrawer
              onClose={cerrar}
              label={`Junta: ${selectedJunta.titulo || selectedJunta.tipo || ""}`}
              tipo={TIPO.junta}
              tags={selectedJunta.tipo && <span className="in-tag" style={tagGrisStyle}>{selectedJunta.tipo}</span>}
              title={selectedJunta.titulo || selectedJunta.tipo}
              date={fechaLarga(selectedJunta.fecha)}
              actions={selectedJunta.link && (
                <a href={selectedJunta.link} target="_blank" rel="noopener noreferrer" className="mac-cap">
                  <Icon name="video" size={15} />
                  Unirse
                </a>
              )}
              onEdit={canManageJuntas ? () => {
                setJuntaTipo(selectedJunta.tipo as "Brief" | "PPM" | "Junta Cliente" | "Junta Interna")
                setJuntaTitulo(selectedJunta.titulo || "")
                setJuntaDate(selectedJunta.fecha)
                setJuntaStartTime(selectedJunta.hora_inicio || "09:00")
                setJuntaEndTime(selectedJunta.hora_fin || "")
                setJuntaNotas(selectedJunta.notas || "")
                setJuntaLink(selectedJunta.link || "")
                setJuntaDireccion(selectedJunta.direccion || "")
                setJuntaMapsLink(selectedJunta.maps_link || "")
                setJuntaAttendees(juntaAttendeeMap[selectedJunta.id] || [])
                setJuntaExternalEmails(selectedJunta.external_emails || [])
                setEntryMode("junta")
                setJuntaDetailsOpen(false)
                setModalOpen(true)
              } : undefined}
              menu={canManageJuntas ? [{ label: "Borrar junta", onClick: () => deleteJunta(selectedJunta.id), danger: true }] : []}
            >
              <HeroTimes
                label="Inicio"
                value={inicio || "Todo el día"}
                color={JUNTA_COLOR}
                rows={fin ? [{ label: "Fin", value: fin }] : []}
              />

              <DrawerSection title="Dónde">
                {selectedJunta.link || mapsHref ? (
                  <div style={{ display: "grid", gap: 14 }}>
                    {selectedJunta.link && (
                      <div>
                        <div style={tarjetaLugarStyle}>
                          <div style={{ padding: "10px 14px 12px" }}>
                            <p style={lugarNombreStyle}>{nombreDeReunion(selectedJunta.link)}</p>
                            <p style={{ ...lugarDetalleStyle, wordBreak: "break-all" }}>{selectedJunta.link}</p>
                          </div>
                        </div>
                        <div style={accionesStyle}>
                          <a href={selectedJunta.link} target="_blank" rel="noopener noreferrer" className="mac-cap" style={accionStyle}>
                            <span style={accionIconoStyle}><Icon name="video" size={14} /></span>
                            Unirse a la reunión
                          </a>
                          <button type="button" className="mac-cap" style={accionStyle} onClick={() => copiarTexto(selectedJunta.link, "Liga copiada")}>
                            <span style={accionIconoStyle}><Icon name="dup" size={14} /></span>
                            Copiar liga
                          </button>
                        </div>
                      </div>
                    )}
                    {mapsHref && (
                      <div>
                        {direccion && (
                          <div style={tarjetaLugarStyle}>
                            <LocationMap query={direccion} />
                            <div style={{ padding: "10px 14px 12px" }}>
                              <p style={{ ...lugarNombreStyle, whiteSpace: "pre-wrap" }}>{direccion}</p>
                            </div>
                          </div>
                        )}
                        <div style={accionesStyle}>
                          <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="mac-cap" style={accionStyle}>
                            <span style={accionIconoStyle}><Icon name="map" size={14} /></span>
                            Abrir en Maps
                          </a>
                          {direccion && (
                            <button type="button" className="mac-cap" style={accionStyle} onClick={() => copiarTexto(direccion, "Dirección copiada")}>
                              <span style={accionIconoStyle}><Icon name="dup" size={14} /></span>
                              Copiar dirección
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <DrawerEmpty>Sin liga ni dirección.</DrawerEmpty>
                )}
              </DrawerSection>

              <DrawerSection title="Asistentes" hint={total ? `${total} ${total === 1 ? "persona" : "personas"}` : undefined}>
                {total > 0 ? (
                  <PeopleList
                    people={[
                      ...asistentes.map((e: any) => ({ id: e.id, name: employeeDisplayName(e), detail: e.puesto, initials: inicialesDe(e) })),
                      ...externos.map((email) => ({ id: email, name: email, detail: "Invitado externo", icon: <Icon name="mail" size={14} /> })),
                    ]}
                  />
                ) : (
                  <DrawerEmpty>Sin asistentes.</DrawerEmpty>
                )}
              </DrawerSection>

              <DrawerSection title="Notas">
                {selectedJunta.notas?.trim() ? (
                  <div style={notaStyle}>{selectedJunta.notas}</div>
                ) : (
                  <DrawerEmpty>Sin notas.</DrawerEmpty>
                )}
              </DrawerSection>
            </EventDrawer>
          )
        })()}

        {personalDetailsOpen && selectedPersonal && canPersonal && (
          <EventDrawer
            onClose={() => { setPersonalDetailsOpen(false); setSelectedPersonal(null) }}
            label="Evento personal"
            tipo={TIPO.personal}
            tags={<span className="in-tag" style={tagGrisStyle}><Icon name="lock" size={11} />Solo tú lo ves</span>}
            title={selectedPersonal.titulo || "Personal"}
            date={fechaLarga(selectedPersonal.fecha)}
            onEdit={openEditPersonal}
            menu={[{ label: "Borrar evento", onClick: () => deletePersonal(selectedPersonal.id), danger: true }]}
          >
            <HeroTimes
              label="Inicio"
              value={selectedPersonal.all_day || !selectedPersonal.hora_inicio ? "Todo el día" : String(selectedPersonal.hora_inicio).slice(0, 5)}
              color="#1D1D1F"
              rows={!selectedPersonal.all_day && selectedPersonal.hora_fin ? [{ label: "Fin", value: String(selectedPersonal.hora_fin).slice(0, 5) }] : []}
            />
            {selectedPersonal.notas?.trim() && (
              <DrawerSection title="Notas">
                <div style={notaStyle}>{selectedPersonal.notas}</div>
              </DrawerSection>
            )}
          </EventDrawer>
        )}

        {ensayoDetailsOpen && selectedEnsayo && (
          <EventDrawer
            onClose={() => { setEnsayoDetailsOpen(false); setSelectedEnsayo(null) }}
            label="Ensayo"
            tipo={TIPO.ensayo}
            title={selectedEnsayo.titulo || "Ensayo de la obra"}
            date={fechaLarga(selectedEnsayo.fecha)}
            onEdit={canEdit ? openEditEnsayo : undefined}
            menu={canEdit ? [{ label: "Borrar ensayo", onClick: () => deleteEnsayo(selectedEnsayo.id), danger: true }] : []}
          >
            <HeroTimes
              label="Inicio"
              value={selectedEnsayo.all_day || !selectedEnsayo.hora_inicio ? "Todo el día" : String(selectedEnsayo.hora_inicio).slice(0, 5)}
              color={TIPO.ensayo.tinta}
              rows={!selectedEnsayo.all_day && selectedEnsayo.hora_fin ? [{ label: "Fin", value: String(selectedEnsayo.hora_fin).slice(0, 5) }] : []}
            />
          </EventDrawer>
        )}

        {detailsOpen && selectedShoot && (() => {
          const inicio = selectedShoot.all_day ? "" : String(selectedShoot.start_time || "").slice(11, 16)
          const fin = selectedShoot.all_day ? "" : String(selectedShoot.end_time || "").slice(11, 16)
          const { startDate, endDate } = shootToDateRange(selectedShoot)
          const personal = getShootEmployees(selectedShoot.id)
          const tecnicos = getShootTechnicalResources(selectedShoot.id)
          const total = personal.length + tecnicos.length
          const subcarpeta = allSubfolders.find(
            (subfolder) => subfolder.id === allProjects.find((project) => project.id === selectedShoot.project_id)?.subfolder_id
          )?.name
          const ruta = [subcarpeta, selectedShoot.project].filter(Boolean).join(" / ")
          const lugar = selectedShoot.location?.trim()
          const direccion = selectedShoot.address?.trim()
          const destinoMaps = direccion || lugar || ""
          const mapsHref = /^https?:\/\//i.test(destinoMaps)
            ? destinoMaps
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destinoMaps)}`
          const estatus = ESTATUS_LOOK[selectedShoot.status || "tentative"] || ESTATUS_LOOK.tentative
          const notas = [
            { titulo: "Para todo el equipo", texto: selectedShoot.public_notes, privado: false },
            { titulo: "Producción", texto: selectedShoot.production_notes, privado: false },
            ...(canEdit ? [{ titulo: "Solo admins", texto: selectedShoot.private_notes, privado: true }] : []),
          ].filter((n) => n.texto && String(n.texto).trim())

          return (
            <EventDrawer
              onClose={() => setDetailsOpen(false)}
              label={`Llamado: ${selectedShoot.title || ""}`}
              tipo={TIPO.llamado}
              tags={
                <>
                  <span className="in-tag" style={{ color: estatus.color, background: estatus.fondo }}>{statusLabel(selectedShoot.status)}</span>
                  {ruta && (
                    <span className="in-tag" title={ruta} style={{ ...tagGrisStyle, flexShrink: 1 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{ruta}</span>
                    </span>
                  )}
                </>
              }
              overline={selectedShoot.client || "Sin cliente"}
              title={selectedShoot.title}
              date={rangoLargo(startDate, endDate)}
              actions={
                <>
                  <button type="button" onClick={shareSelectedShoot} className="mac-cap">
                    <Icon name="share" size={15} />
                    WhatsApp
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      className="mac-cap"
                      onClick={() => {
                        setDupeDate(selectedShoot.start_time.slice(0, 10))
                        // El selector de fecha va encima: se cierra el panel primero
                        setDetailsOpen(false)
                        setShowDupePicker(true)
                      }}
                    >
                      <Icon name="dup" size={15} />
                      Duplicar
                    </button>
                  )}
                </>
              }
              onEdit={canEdit ? openEditShoot : undefined}
              menu={canEdit ? [{ label: "Borrar llamado", onClick: deleteShoot, danger: true }] : []}
            >
              <HeroTimes
                label="Llamado general"
                value={inicio || "Todo el día"}
                color={LLAMADO_COLOR}
                rows={[
                  ...(selectedShoot.horario_avanzada ? [{ label: "Avanzada Retro", value: String(selectedShoot.horario_avanzada).trim() }] : []),
                  ...(fin ? [{ label: "Fin estimado", value: fin }] : []),
                ]}
              />

              <DrawerSection title="Locación">
                {destinoMaps ? (
                  <>
                    <div style={tarjetaLugarStyle}>
                      <LocationMap query={destinoMaps} />
                      <div style={{ padding: "10px 14px 12px" }}>
                        <p style={lugarNombreStyle}>{lugar || direccion}</p>
                        {lugar && direccion && direccion !== lugar && (
                          <p style={{ ...lugarDetalleStyle, overflowWrap: "anywhere" }}>{direccion}</p>
                        )}
                      </div>
                    </div>
                    <div style={accionesStyle}>
                      <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="mac-cap" style={accionStyle}>
                        <span style={accionIconoStyle}><Icon name="map" size={14} /></span>
                        Abrir en Maps
                      </a>
                      <button type="button" className="mac-cap" style={accionStyle} onClick={() => copiarTexto(destinoMaps, "Dirección copiada")}>
                        <span style={accionIconoStyle}><Icon name="dup" size={14} /></span>
                        Copiar dirección
                      </button>
                    </div>
                  </>
                ) : (
                  <DrawerEmpty>Sin locación todavía.</DrawerEmpty>
                )}
              </DrawerSection>

              <DrawerSection title="Equipo" hint={total ? `${total} ${total === 1 ? "persona" : "personas"}` : undefined}>
                <div className="mac-seg mac-seg-full" role="tablist" style={{ marginBottom: 8 }}>
                  {([
                    { key: "personal", label: "Personal Retro", n: personal.length },
                    { key: "tecnicos", label: "Técnicos", n: tecnicos.length },
                  ] as const).map((t) => (
                    <button key={t.key} type="button" role="tab" aria-selected={detailCrewTab === t.key} onClick={() => setDetailCrewTab(t.key)}>
                      {t.label}
                      <span style={{ marginLeft: 4, color: "#A1A1A6", fontWeight: 400 }}>{t.n}</span>
                    </button>
                  ))}
                </div>
                {detailCrewTab === "personal" ? (
                  personal.length > 0 ? (
                    <PeopleList
                      people={personal.map((e: any) => ({ id: e.id, name: employeeDisplayName(e), detail: e.puesto, initials: inicialesDe(e) }))}
                    />
                  ) : (
                    <DrawerEmpty>Nadie asignado todavía.</DrawerEmpty>
                  )
                ) : tecnicos.length > 0 ? (
                  <PeopleList people={tecnicos.map((r: any) => ({ id: r.id, name: r.name, icon: <Icon name="box" size={14} /> }))} />
                ) : (
                  <DrawerEmpty>Sin técnicos asignados.</DrawerEmpty>
                )}
              </DrawerSection>

              <DrawerSection title="Notas">
                {notas.length > 0 ? (
                  <div style={{ display: "grid", gap: 8 }}>
                    {notas.map((n) => (
                      <div key={n.titulo} style={notaStyle}>
                        <p style={{ display: "flex", alignItems: "center", gap: 5, margin: "0 0 2px", color: "#6E6E73", fontSize: 12 }}>
                          {n.privado && <Icon name="lock" size={12} />}
                          {n.titulo}
                        </p>
                        {n.texto}
                      </div>
                    ))}
                  </div>
                ) : (
                  <DrawerEmpty>Sin notas.</DrawerEmpty>
                )}
              </DrawerSection>
            </EventDrawer>
          )
        })()}

      {/* Mini-modal: selecciona fecha para duplicar */}
      {showDupePicker && selectedShoot && (
        <div
          style={{
            position: "fixed", inset: 0, zIndex: 1000001,
            background: "rgba(17,17,17,0.32)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#FFFFFF",
              border: "1px solid rgba(0,0,0,0.11)",
              borderRadius: 16,
              boxShadow: "0 24px 64px rgba(0,0,0,0.13)",
              width: 320,
              overflow: "hidden",
            }}
          >
            {/* Header */}
            <div style={{
              padding: "16px 18px 12px",
              borderBottom: "1px solid rgba(0,0,0,0.08)",
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <div>
                <p style={{ color: "#6E6E73", fontSize: 10, fontWeight: 700, marginBottom: 3 }}>
                  Duplicar llamado
                </p>
                <p style={{ color: "#1D1D1F", fontSize: 14, fontWeight: 600 }}>
                  {selectedShoot.title}
                </p>
              </div>
              <button
                onClick={() => { setShowDupePicker(false); setDupeDate("") }}
                style={{ background: "none", border: "none", color: "#6E6E73", fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" }}
              >×</button>
            </div>

            {/* Body */}
            <div style={{ padding: "20px 18px 16px" }}>
              <p style={{ color: "#6E6E73", fontSize: 12, marginBottom: 10 }}>
                ¿En qué fecha quieres colocar el duplicado?
              </p>
              <input
                type="date"
                value={dupeDate}
                onChange={(e) => setDupeDate(e.target.value)}
                autoFocus
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#FFFFFF",
                  border: "1px solid rgba(0,0,0,0.14)",
                  borderRadius: 10,
                  color: "#1D1D1F",
                  fontSize: 15,
                  fontWeight: 500,
                  cursor: "pointer",
                  boxSizing: "border-box",
                  colorScheme: "dark",
                }}
                onKeyDown={(e) => { if (e.key === "Enter" && dupeDate) duplicateShoot() }}
              />
              <p style={{ color: "#86868B", fontSize: 11, marginTop: 8 }}>
                Se copiará el llamado completo: equipo, recursos y todas las notas.
              </p>
            </div>

            {/* Footer */}
            <div style={{
              padding: "12px 18px",
              borderTop: "1px solid rgba(0,0,0,0.08)",
              display: "flex", gap: 8, justifyContent: "flex-end",
            }}>
              <button
                onClick={() => { setShowDupePicker(false); setDupeDate("") }}
                style={formModalSecondaryButtonStyle}
              >
                Cancelar
              </button>
              <button
                onClick={duplicateShoot}
                disabled={!dupeDate || duplicating}
                style={{
                  ...formModalPrimaryButtonStyle,
                  opacity: !dupeDate || duplicating ? 0.5 : 1,
                  cursor: !dupeDate || duplicating ? "not-allowed" : "pointer",
                }}
              >
                {duplicating ? "Duplicando..." : "✓ Duplicar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mini-modal: crear subcarpeta nueva */}
      {showAddSubfolder && (
        <div
          style={{
            position: "fixed", inset: 0, zIndex: 1000002,
            background: "rgba(17,17,17,0.32)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#FFFFFF",
              border: "1px solid rgba(0,0,0,0.11)",
              borderRadius: 16,
              boxShadow: "0 24px 64px rgba(0,0,0,0.13)",
              width: 340,
              overflow: "hidden",
            }}
          >
            <div style={{
              padding: "16px 18px 12px",
              borderBottom: "1px solid rgba(0,0,0,0.08)",
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <div>
                <p style={{ color: "#248A3D", fontSize: 10, fontWeight: 700, margin: 0 }}>
                  Nueva subcarpeta
                </p>
                <p style={{ color: "#1D1D1F", fontSize: 14, fontWeight: 600, margin: "3px 0 0" }}>
                  Agregar a {allClients.find((c) => c.id === clientId)?.name || "cliente"}
                </p>
              </div>
              <button
                onClick={() => setShowAddSubfolder(false)}
                style={{ background: "none", border: "none", color: "#6E6E73", fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" }}
              >×</button>
            </div>
            <div style={{ padding: "20px 18px 16px" }}>
              <p style={{ color: "#6E6E73", fontSize: 11, fontWeight: 600, marginBottom: 6 }}>
                Nombre de la subcarpeta
              </p>
              <input
                type="text"
                value={newSubfolderName}
                onChange={(e) => setNewSubfolderName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && newSubfolderName.trim()) handleSaveNewSubfolder() }}
                placeholder="Ej. Campaña Verano, Spot TV..."
                autoFocus
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#FFFFFF",
                  border: "1px solid rgba(0,0,0,0.14)",
                  borderRadius: 10,
                  color: "#1D1D1F",
                  fontSize: 14,
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>
            <div style={{
              padding: "12px 18px",
              borderTop: "1px solid rgba(0,0,0,0.08)",
              display: "flex", gap: 8, justifyContent: "flex-end",
            }}>
              <button onClick={() => setShowAddSubfolder(false)} style={formModalSecondaryButtonStyle}>
                Cancelar
              </button>
              <button
                onClick={handleSaveNewSubfolder}
                disabled={!newSubfolderName.trim() || savingSubfolder}
                style={{
                  ...formModalPrimaryButtonStyle,
                  opacity: !newSubfolderName.trim() || savingSubfolder ? 0.5 : 1,
                  cursor: !newSubfolderName.trim() || savingSubfolder ? "not-allowed" : "pointer",
                }}
              >
                {savingSubfolder ? "Guardando..." : "✓ Crear subcarpeta"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mini-modal: crear proyecto nuevo */}
      {showAddProject && (
        <div
          style={{
            position: "fixed", inset: 0, zIndex: 1000002,
            background: "rgba(17,17,17,0.32)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#FFFFFF",
              border: "1px solid rgba(0,0,0,0.11)",
              borderRadius: 16,
              boxShadow: "0 24px 64px rgba(0,0,0,0.13)",
              width: 340,
              overflow: "hidden",
            }}
          >
            <div style={{
              padding: "16px 18px 12px",
              borderBottom: "1px solid rgba(0,0,0,0.08)",
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <div>
                <p style={{ color: "#0066CC", fontSize: 10, fontWeight: 700, margin: 0 }}>
                  Nuevo proyecto
                </p>
                <p style={{ color: "#1D1D1F", fontSize: 14, fontWeight: 600, margin: "3px 0 0" }}>
                  En {allSubfolders.find((s) => s.id === subfolderId)?.name || "subcarpeta"}
                </p>
              </div>
              <button
                onClick={() => setShowAddProject(false)}
                style={{ background: "none", border: "none", color: "#6E6E73", fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" }}
              >×</button>
            </div>
            <div style={{ padding: "20px 18px 16px" }}>
              <p style={{ color: "#6E6E73", fontSize: 11, fontWeight: 600, marginBottom: 6 }}>
                Nombre del proyecto
              </p>
              <input
                type="text"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && newProjectName.trim()) handleSaveNewProject() }}
                placeholder="Ej. Spot 30seg, Video Corporativo..."
                autoFocus
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#FFFFFF",
                  border: "1px solid rgba(0,0,0,0.14)",
                  borderRadius: 10,
                  color: "#1D1D1F",
                  fontSize: 14,
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>
            <div style={{
              padding: "12px 18px",
              borderTop: "1px solid rgba(0,0,0,0.08)",
              display: "flex", gap: 8, justifyContent: "flex-end",
            }}>
              <button onClick={() => setShowAddProject(false)} style={formModalSecondaryButtonStyle}>
                Cancelar
              </button>
              <button
                onClick={handleSaveNewProject}
                disabled={!newProjectName.trim() || savingProject}
                style={{
                  ...formModalPrimaryButtonStyle,
                  opacity: !newProjectName.trim() || savingProject ? 0.5 : 1,
                  cursor: !newProjectName.trim() || savingProject ? "not-allowed" : "pointer",
                }}
              >
                {savingProject ? "Guardando..." : "✓ Crear proyecto"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mini-modal: crear cliente nuevo */}
      {showAddClient && (
        <div
          style={{
            position: "fixed", inset: 0, zIndex: 1000002,
            background: "rgba(17,17,17,0.32)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#FFFFFF",
              border: "1px solid rgba(0,0,0,0.11)",
              borderRadius: 16,
              boxShadow: "0 24px 64px rgba(0,0,0,0.13)",
              width: 340,
              overflow: "hidden",
            }}
          >
            {/* Header */}
            <div style={{
              padding: "16px 18px 12px",
              borderBottom: "1px solid rgba(0,0,0,0.08)",
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <div>
                <p style={{ color: "#1D1D1F", fontSize: 10, fontWeight: 700, margin: 0 }}>
                  Nuevo cliente
                </p>
                <p style={{ color: "#1D1D1F", fontSize: 14, fontWeight: 600, margin: "3px 0 0" }}>
                  Agregar al catálogo
                </p>
              </div>
              <button
                onClick={() => setShowAddClient(false)}
                style={{ background: "none", border: "none", color: "#6E6E73", fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" }}
              >×</button>
            </div>

            {/* Body */}
            <div style={{ padding: "20px 18px 16px" }}>
              <p style={{ color: "#6E6E73", fontSize: 11, fontWeight: 600, marginBottom: 6 }}>
                Nombre del cliente
              </p>
              <input
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && newClientName.trim()) handleSaveNewClient() }}
                placeholder="Ej. Coca-Cola, Nike, Volkswagen..."
                autoFocus
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  background: "#FFFFFF",
                  border: "1px solid rgba(0,0,0,0.14)",
                  borderRadius: 10,
                  color: "#1D1D1F",
                  fontSize: 14,
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>

            {/* Footer */}
            <div style={{
              padding: "12px 18px",
              borderTop: "1px solid rgba(0,0,0,0.08)",
              display: "flex", gap: 8, justifyContent: "flex-end",
            }}>
              <button
                onClick={() => setShowAddClient(false)}
                style={formModalSecondaryButtonStyle}
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveNewClient}
                disabled={!newClientName.trim() || savingClient}
                style={{
                  ...formModalPrimaryButtonStyle,
                  opacity: !newClientName.trim() || savingClient ? 0.5 : 1,
                  cursor: !newClientName.trim() || savingClient ? "not-allowed" : "pointer",
                }}
              >
                {savingClient ? "Guardando..." : "✓ Crear cliente"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tooltip de escritorio al pasar el mouse sobre un evento */}
      {!isMobile && hoverTip && (
        <div
          style={{
            ...eventTooltipStyle,
            left: hoverTip.x,
            top: hoverTip.y,
            transform: hoverTip.below
              ? "translate(-50%, 10px)"
              : "translate(-50%, calc(-100% - 10px))",
          }}
        >
          <p style={eventTooltipTitleStyle}>{hoverTip.title}</p>
          {hoverTip.time && <p style={eventTooltipTimeStyle}>{hoverTip.time}</p>}
          {hoverTip.participants.length > 0 && (
            <div style={eventTooltipPeopleStyle}>
              <span style={eventTooltipPeopleLabelStyle}>
                {hoverTip.participants.length}
              </span>
              <span style={eventTooltipPeopleNamesStyle}>
                {hoverTip.participants.join(", ")}
              </span>
            </div>
          )}
        </div>
      )}

      </main>
    </div>
  )
}

function toDateInputValue(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function datePartFromTimestamp(iso: string) {
  return toDateInputValue(new Date(iso))
}

function storedDatePart(iso: string) {
  return iso.slice(0, 10)
}

function storedTimePart(iso: string) {
  const match = iso.match(/T(\d{2}:\d{2}:\d{2})/)
  return match?.[1] ?? "00:00:00"
}

function timePartFromDate(date: Date) {
  const hours = String(date.getHours()).padStart(2, "0")
  const minutes = String(date.getMinutes()).padStart(2, "0")
  return `${hours}:${minutes}`
}

function timePartFromTimestamp(iso: string) {
  return timePartFromDate(new Date(iso))
}

function formatLocalDateTime(date: Date) {
  return `${toDateInputValue(date)}T${timePartFromDate(date)}:00`
}

function isEndOfDayTimestamp(iso: string) {
  return storedTimePart(iso).startsWith("23:59")
}

function shootToDateRange(shoot: {
  start_time: string
  end_time: string
  all_day: boolean
}) {
  if (!shoot.all_day) {
    const startDate = datePartFromTimestamp(shoot.start_time)
    const endDate = datePartFromTimestamp(shoot.end_time)

    return {
      startDate,
      endDate: endDate < startDate ? startDate : endDate,
    }
  }

  const startDate = storedDatePart(shoot.start_time)
  let endDate = storedDatePart(shoot.end_time)

  // Fin exclusivo (medianoche del día siguiente), también si Supabase lo devuelve desplazado en UTC.
  if (endDate > startDate && !isEndOfDayTimestamp(shoot.end_time)) {
    endDate = addDaysToDateString(endDate, -1)
  }

  if (endDate < startDate) {
    endDate = startDate
  }

  return { startDate, endDate }
}

function shootToCalendarEventTimes(shoot: {
  start_time: string
  end_time: string
  all_day: boolean
}) {
  if (!shoot.all_day) {
    return { start: shoot.start_time, end: shoot.end_time }
  }

  const { startDate, endDate } = shootToDateRange(shoot)

  return {
    start: startDate,
    end: addDaysToDateString(endDate, 1),
  }
}

function selectionToDateRange(info: {
  start: Date
  end: Date
  allDay: boolean
}) {
  const startDate = toDateInputValue(info.start)
  let endDate = startDate

  if (info.allDay) {
    const end = new Date(info.end)
    end.setDate(end.getDate() - 1)
    endDate = toDateInputValue(end)
  } else {
    endDate = toDateInputValue(info.end)
  }

  return { startDate, endDate }
}

function addDaysToDateString(dateStr: string, days: number) {
  const date = new Date(`${dateStr}T12:00:00`)
  date.setDate(date.getDate() + days)
  return toDateInputValue(date)
}

// Supabase/PostgREST corta cada select en 1000 filas por default. junta_attendees
// ya superó ese tope, así que un .select() sin paginar pierde asistentes en
// silencio (sin error) — se pagina en bloques hasta traer la tabla completa.
async function fetchAllJuntaAttendees(): Promise<{ junta_id: string; employee_id: string }[]> {
  const pageSize = 1000
  const rows: { junta_id: string; employee_id: string }[] = []
  let from = 0

  while (true) {
    const { data, error } = await supabase
      .from("junta_attendees")
      .select("junta_id, employee_id")
      .range(from, from + pageSize - 1)
    if (error || !data) break
    rows.push(...data)
    if (data.length < pageSize) break
    from += pageSize
  }

  return rows
}

function datesOverlapInclusive(
  startA: string,
  endA: string,
  startB: string,
  endB: string
) {
  return startA <= endB && endA >= startB
}

function formatVacationTitle(vacation: any, assignments: any[]) {
  const people = assignments
    .filter((assignment) => assignment.vacation_id === vacation.id)
    .map((assignment) => assignment.employees)
    .filter(Boolean)
    .map((employee) => employeeDisplayName(employee))

  if (people.length === 0) return "Vacaciones"
  return people.join(", ")
}

function formatVacationDate(dateStr: string) {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString("es-CL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function formatVacationRange(startDate: string, endDate: string) {
  if (startDate === endDate) return formatVacationDate(startDate)
  return `${formatVacationDate(startDate)} – ${formatVacationDate(endDate)}`
}

function buildShootWhatsAppMessage(
  shoot: any,
  employees: any[]
) {
  // Date line: only the date part (no time), formatted as "jue, 18 jun 2026"
  const startDate = new Date(shoot.start_time)
  const dateLabel = startDate.toLocaleDateString("es-MX", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
  })

  // Start time only (no end time)
  const startTimeLabel = shoot.all_day
    ? null
    : startDate.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false })

  const lines: string[] = [
    "LLAMADO",
    `*${shoot.title || "Sin título"}*`,
    `${dateLabel} ·`,
  ]

  if (shoot.horario_avanzada?.trim()) {
    lines.push(`Avanzada (Retro): ${shoot.horario_avanzada.trim()}`)
  }

  if (startTimeLabel) {
    lines.push(`Locación: ${startTimeLabel}`)
  }

  const clientProject = [shoot.client, shoot.project].filter(Boolean).join(" · ")
  if (clientProject) lines.push(`${clientProject}`)

  if (shoot.location?.trim()) {
    lines.push(`${shoot.location.trim()}`)
  }

  if (shoot.address?.trim() && shoot.address.trim() !== shoot.location?.trim()) {
    lines.push(`${shoot.address.trim()}`)
  }

  lines.push(`Estado: ${statusLabel(shoot.status)}`)

  if (employees.length > 0) {
    lines.push("")
    lines.push("CREW")
    for (const employee of employees) {
      lines.push(`• ${employeeDisplayName(employee)} — ${employee.puesto}`)
    }
  }

  if (shoot.public_notes?.trim()) {
    lines.push("")
    lines.push("NOTAS")
    lines.push(shoot.public_notes.trim())
  }

  return lines.join("\n")
}

function shareShootOnWhatsApp(message: string) {
  const encoded = encodeURIComponent(message)
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  const url = isMobile
    ? `https://api.whatsapp.com/send?text=${encoded}`
    : `whatsapp://send?text=${encoded}`

  const link = document.createElement("a")
  link.href = url
  if (isMobile) {
    link.target = "_blank"
    link.rel = "noopener noreferrer"
  }
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

function statusLabel(status: string) {
  if (status === "confirmed") return "Confirmado"
  if (status === "cancelled") return "Cancelado"
  if (status === "wrap") return "Wrap"
  return "Tentativo"
}

function roleBadgeStyle(role?: string): React.CSSProperties {
  const colors: Record<string, { bg: string; border: string; text: string }> = {
    admin: {
      bg: "rgba(0,0,0,0.05)",
      border: "rgba(0,0,0,0.12)",
      text: "#1D1D1F",
    },
    editor: {
      bg: "rgba(14,165,233,0.14)",
      border: "rgba(56,189,248,0.24)",
      text: "#0066CC",
    },
    editor_premium: {
      bg: "rgba(236,72,153,0.14)",
      border: "rgba(236,72,153,0.28)",
      text: "#C93F5D",
    },
    finanzas: {
      bg: "rgba(245,158,11,0.14)",
      border: "rgba(245,158,11,0.28)",
      text: "#8A5B00",
    },
    viewer: {
      bg: "rgba(0,0,0,0.05)",
      border: "rgba(0,0,0,0.15)",
      text: "#3A3A3C",
    },
  }

  const palette = colors[role || "viewer"] || colors.viewer

  return {
    display: "inline-flex",
    alignItems: "center",
    width: "fit-content",
    padding: "4px 10px",
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 600,
    textTransform: "capitalize",
    background: palette.bg,
    border: `1px solid ${palette.border}`,
    color: palette.text,
  }
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div style={detailCardStyle}>
      <p style={detailLabelStyle}>{label}</p>
      <p style={detailValueStyle}>{value}</p>
    </div>
  )
}

// Colores que se guardan en la base según el estatus. Son los mismos que usa
// producción: el calendario no los pinta, dibuja el estatus con su propio estilo.
function getStatusColor(status: string) {
  if (status === "confirmed") return "#16a34a"
  if (status === "cancelled") return "#dc2626"
  if (status === "wrap") return "#64748b"
  return "#eab308"
}

const appShellStyle: React.CSSProperties = {
  display: "flex",
  minHeight: "100vh",
  color: "#1D1D1F",
}

const mainStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  paddingLeft: 4,
  fontSize: 13,
}

const toolbarStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 8,
  padding: "30px 20px 12px 22px",
}

const calTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 26,
  letterSpacing: "-0.022em",
  lineHeight: 1,
  whiteSpace: "nowrap",
}

const filtersStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 4,
  padding: "8px 20px 12px 18px",
}

const stackedMonthTitleStyle: React.CSSProperties = {
  margin: "0 0 14px",
  padding: "34px 22px 0",
  fontSize: 22,
  fontWeight: 700,
  letterSpacing: "-0.022em",
}

// ── Panel de detalle ────────────────────────────────────────────────────────
const tagGrisStyle: React.CSSProperties = {
  background: "rgba(118,118,128,0.075)",
  color: "#6E6E73",
  fontWeight: 500,
}

const tarjetaLugarStyle: React.CSSProperties = {
  borderRadius: 14,
  overflow: "hidden",
  background: "#F5F5F7",
}

const lugarNombreStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 13.5,
  fontWeight: 600,
}

const lugarDetalleStyle: React.CSSProperties = {
  margin: "1px 0 0",
  color: "#6E6E73",
  fontSize: 12.5,
}

const accionesStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  marginTop: 10,
}

const accionStyle: React.CSSProperties = {
  height: 26,
  padding: "0 11px",
  fontSize: 12.5,
}

const accionIconoStyle: React.CSSProperties = {
  display: "inline-flex",
  color: "#0071E3",
}

const notaStyle: React.CSSProperties = {
  padding: "10px 14px 12px",
  borderRadius: 14,
  background: "#F5F5F7",
  lineHeight: 1.45,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
}

const sheetTitleStyle: React.CSSProperties = {
  margin: "20px 14px 8px",
  fontSize: 13,
  color: "#6E6E73",
}

const sheetListStyle: React.CSSProperties = {
  display: "grid",
  borderRadius: 14,
  overflow: "hidden",
  background: "#F5F5F7",
}

// ── Tooltip de escritorio al pasar el mouse sobre un evento ──────────────────
const eventTooltipStyle: React.CSSProperties = {
  position: "fixed",
  zIndex: 4000,
  maxWidth: 280,
  padding: "10px 12px",
  borderRadius: 10,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.15)",
  boxShadow: "0 14px 40px rgba(0,0,0,0.1)",
  backdropFilter: "blur(8px)",
  pointerEvents: "none",
  animation: "modal-overlay-in 0.12s ease-out both",
}

const eventTooltipTitleStyle: React.CSSProperties = {
  margin: 0,
  color: "#1D1D1F",
  fontSize: 13,
  fontWeight: 700,
  lineHeight: 1.3,
}

const eventTooltipTimeStyle: React.CSSProperties = {
  margin: "6px 0 0",
  color: "#3A3A3C",
  fontSize: 12,
  fontWeight: 500,
}

const eventTooltipPeopleStyle: React.CSSProperties = {
  marginTop: 6,
  paddingTop: 6,
  borderTop: "1px solid rgba(0,0,0,0.12)",
  display: "flex",
  gap: 6,
}

const eventTooltipPeopleLabelStyle: React.CSSProperties = {
  color: "#6E6E73",
  fontSize: 11,
  fontWeight: 700,
  flexShrink: 0,
}

const eventTooltipPeopleNamesStyle: React.CSSProperties = {
  color: "#1D1D1F",
  fontSize: 11.5,
  fontWeight: 500,
  lineHeight: 1.35,
}

const overlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(17,17,17,0.32)",
  zIndex: 999999,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 18,
}

const peekOverlayStyle: React.CSSProperties = {
  ...overlayStyle,
  background: "#FFFFFF",
  pointerEvents: "none",
}

const modalStyle: React.CSSProperties = {
  maxWidth: "calc(100vw - 32px)",
  maxHeight: "92vh",
  overflowY: "auto",
  background: "#FFFFFF",
  color: "#1D1D1F",
  borderRadius: 24,
  padding: 24,
  border: "1px solid rgba(0,0,0,0.13)",
  boxShadow: "0 30px 120px rgba(0,0,0,0.14)",
}

const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 16,
  alignItems: "start",
  marginBottom: 18,
}

const modalTitleStyle: React.CSSProperties = {
  margin: "4px 0 0",
  fontSize: 28,
  letterSpacing: -0.8,
}

const iconButtonStyle: React.CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: 999,
  border: "1px solid rgba(0,0,0,0.14)",
  background: "#F5F5F7",
  color: "#1D1D1F",
  fontSize: 24,
  cursor: "pointer",
}

const sectionTitleStyle: React.CSSProperties = {
  margin: "24px 0 8px",
  color: "#3A3A3C",
  fontSize: 13,
  fontWeight: 800,
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: 13,
  marginTop: 8,
  border: "1px solid rgba(0,0,0,0.19)",
  borderRadius: 12,
  background: "#FFFFFF",
  color: "#1D1D1F",
  outline: "none",
}

const textareaStyle: React.CSSProperties = {
  ...inputStyle,
  minHeight: 92,
}

const labelStyle: React.CSSProperties = {
  display: "block",
  marginTop: 14,
  color: "#3A3A3C",
  fontSize: 13,
}

const checkRowStyle: React.CSSProperties = {
  marginTop: 18,
  padding: 12,
  borderRadius: 14,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
}

const stickyActionsStyle: React.CSSProperties = {
  position: "sticky",
  bottom: -24,
  margin: "24px -24px -24px",
  padding: 18,
  background: "#FFFFFF",
  borderTop: "1px solid rgba(0,0,0,0.12)",
}

const primaryButton: React.CSSProperties = {
  marginTop: 0,
  width: "100%",
  padding: 14,
  background: "#0071E3",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 999,
  cursor: "pointer",
  fontWeight: 800,
}

const secondaryButton: React.CSSProperties = {
  marginTop: 10,
  width: "100%",
  padding: 13,
  background: "#F5F5F7",
  color: "#1D1D1F",
  border: "1px solid rgba(0,0,0,0.14)",
  borderRadius: 999,
  cursor: "pointer",
}

const detailGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 12,
}

const detailCardStyle: React.CSSProperties = {
  borderRadius: 16,
  padding: 12,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
}

const detailLabelStyle: React.CSSProperties = {
  margin: 0,
  color: "#6E6E73",
  fontSize: 12,
}

const detailValueStyle: React.CSSProperties = {
  margin: "6px 0 0",
  color: "#1D1D1F",
  fontWeight: 700,
}

const noteBoxStyle: React.CSSProperties = {
  padding: 12,
  borderRadius: 14,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
  color: "#3A3A3C",
}

const resourceListStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  padding: 0,
  listStyle: "none",
}

const resourcePillStyle: React.CSSProperties = {
  padding: "8px 10px",
  borderRadius: 999,
  background: "rgba(0,0,0,0.08)",
  border: "1px solid rgba(0,0,0,0.12)",
  color: "#1D1D1F",
}

const formModalStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  maxWidth: "calc(100vw - 28px)",
  overflow: "hidden",
  background: "#FFFFFF",
  color: "#1D1D1F",
  border: "1px solid rgba(0,0,0,0.1)",
  boxShadow: "0 24px 80px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0) inset",
  backdropFilter: "blur(20px)",
}

const formModalHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 12,
  padding: "14px 16px 12px",
  borderBottom: "1px solid rgba(0,0,0,0.08)",
}

const formModalTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 16,
  fontWeight: 600,
  letterSpacing: -0.3,
  lineHeight: 1.2,
}

const formModalMetaStyle: React.CSSProperties = {
  margin: "4px 0 0",
  color: "#6E6E73",
  fontSize: 12,
}

const formModalCloseStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: 14,
  border: "none",
  background: "rgba(118,118,128,0.12)",
  color: "#3A3A3C",
  fontSize: 17,
  lineHeight: 1,
  cursor: "pointer",
  flexShrink: 0,
}

const formModalBodyStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: "14px 16px",
  display: "grid",
  // minmax(0, …): sin esto un hijo ancho (pestañas, selects) ensancha todo el
  // formulario y en teléfono los campos se salen de la ventana.
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 14,
}

const formModalColumnsStyle: React.CSSProperties = {
  display: "grid",
  gap: 16,
}

const formModalColumnStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 8,
  alignContent: "start",
}

const formModalSectionLabelStyle: React.CSSProperties = {
  margin: "0 0 2px",
  color: "#6E6E73",
  fontSize: 11,
  fontWeight: 600,
}

const formModalFieldStyle: React.CSSProperties = {
  display: "grid",
  gap: 4,
  minWidth: 0,
}

const formModalLabelStyle: React.CSSProperties = {
  margin: 0,
  color: "#6E6E73",
  fontSize: 11,
  fontWeight: 500,
}

const formModalRowStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
  gap: 8,
}

const formModalInputStyle: React.CSSProperties = {
  width: "100%",
  padding: "7px 10px",
  border: "1px solid rgba(0,0,0,0.1)",
  borderRadius: 8,
  background: "#FFFFFF",
  color: "#1D1D1F",
  outline: "none",
  fontSize: 13,
  lineHeight: 1.35,
}

const formModalSelectStyle: React.CSSProperties = {
  ...formModalInputStyle,
  appearance: "none",
  WebkitAppearance: "none",
  backgroundImage:
    "linear-gradient(45deg, transparent 50%, #6E6E73 50%), linear-gradient(135deg, #6E6E73 50%, transparent 50%)",
  backgroundPosition: "calc(100% - 16px) calc(50% - 2px), calc(100% - 11px) calc(50% - 2px)",
  backgroundSize: "5px 5px, 5px 5px",
  backgroundRepeat: "no-repeat",
  paddingRight: 28,
}

const formModalHintStyle: React.CSSProperties = {
  margin: "0 0 4px",
  color: "#6E6E73",
  fontSize: 12,
  lineHeight: 1.45,
}

const formModalLinkStyle: React.CSSProperties = {
  color: "#1D1D1F",
  textDecoration: "none",
  fontWeight: 600,
}

const formModalTextareaStyle: React.CSSProperties = {
  ...formModalInputStyle,
  minHeight: 56,
  resize: "vertical",
  fontFamily: "inherit",
}

const formModalInlineOptionsStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  flexWrap: "wrap",
  marginTop: 2,
}

const formModalInlineCheckStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  color: "#3A3A3C",
  fontSize: 12,
  cursor: "pointer",
  minHeight: 32,
}

const formModalColorInputStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  padding: 2,
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.1)",
  background: "#FFFFFF",
  cursor: "pointer",
}

const formModalNotesBlockStyle: React.CSSProperties = {
  paddingTop: 12,
  borderTop: "1px solid rgba(0,0,0,0.07)",
}

const formModalNotesGridStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
}

const formModalFooterStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  // Con 4–5 botones no caben en una fila de teléfono: bajan a otra línea en
  // vez de empujar "Cerrar" fuera de la pantalla.
  flexWrap: "wrap",
  gap: 8,
  padding: "12px 16px",
  borderTop: "1px solid rgba(0,0,0,0.08)",
  background: "#FFFFFF",
}

const formModalPrimaryButtonStyle: React.CSSProperties = {
  padding: "8px 14px",
  background: "#0071E3",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 999,
  cursor: "pointer",
  fontWeight: 600,
  fontSize: 13,
}

const formModalSecondaryButtonStyle: React.CSSProperties = {
  padding: "8px 12px",
  background: "transparent",
  color: "#6E6E73",
  border: "1px solid rgba(0,0,0,0.12)",
  borderRadius: 999,
  cursor: "pointer",
  fontWeight: 500,
  fontSize: 13,
}

const entryModeSwitchWrapStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  padding: 2,
  borderRadius: 9,
  background: "rgba(118,118,128,0.12)",
  marginBottom: 14,
}

const entryModeSwitchButtonStyle: React.CSSProperties = {
  flex: "1 1 auto",
  whiteSpace: "nowrap",
  height: 28,
  padding: "0 12px",
  borderRadius: 7,
  border: "none",
  background: "transparent",
  color: "#1D1D1F",
  fontSize: 13,
  fontWeight: 400,
  cursor: "pointer",
}

const entryModeSwitchActiveStyle: React.CSSProperties = {
  background: "#FFFFFF",
  fontWeight: 600,
  boxShadow: "0 0.5px 1.5px rgba(0,0,0,0.14), 0 0 0 0.5px rgba(0,0,0,0.04)",
}

const compactModalStyle: React.CSSProperties = {
  maxWidth: "calc(100vw - 28px)",
  maxHeight: "92vh",
  overflowY: "auto",
  background:
    "#FFFFFF",
  color: "#1D1D1F",
  border: "1px solid rgba(0,0,0,0.13)",
  boxShadow: "0 40px 140px rgba(0,0,0,0.14)",
  backdropFilter: "blur(24px)",
  padding: 18,
}

const compactHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 16,
  alignItems: "flex-start",
  paddingBottom: 14,
  marginBottom: 14,
  borderBottom: "1px solid rgba(0,0,0,0.1)",
}

const compactTitleStyle: React.CSSProperties = {
  margin: "4px 0 0",
  fontSize: 24,
  letterSpacing: -0.8,
  lineHeight: 1.1,
}

const compactMutedStyle: React.CSSProperties = {
  margin: "6px 0 0",
  color: "#6E6E73",
  fontSize: 13,
}

const compactCloseButtonStyle: React.CSSProperties = {
  width: 36,
  height: 36,
  borderRadius: 999,
  border: "1px solid rgba(0,0,0,0.14)",
  background: "#F5F5F7",
  color: "#1D1D1F",
  fontSize: 22,
  cursor: "pointer",
}

const compactBodyStyle: React.CSSProperties = {
  display: "grid",
  gap: 12,
}

const compactGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
  gap: 10,
}

const compactCardStyle: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
  borderRadius: 18,
  padding: 14,
}

const compactSectionHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  color: "#3A3A3C",
  fontSize: 12,
  fontWeight: 800,
  marginBottom: 10,
}

const compactInputStyle: React.CSSProperties = {
  width: "100%",
  padding: "11px 12px",
  marginTop: 0,
  border: "1px solid rgba(0,0,0,0.13)",
  borderRadius: 14,
  background: "#FFFFFF",
  color: "#1D1D1F",
  outline: "none",
  fontSize: 14,
}

const compactTextareaStyle: React.CSSProperties = {
  ...compactInputStyle,
  minHeight: 74,
  resize: "vertical",
  marginTop: 8,
}

const compactCheckStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  marginTop: 10,
  padding: "10px 12px",
  borderRadius: 14,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
  color: "#3A3A3C",
  fontSize: 13,
}

const compactFieldLabelStyle: React.CSSProperties = {
  margin: "10px 0 6px",
  color: "#6E6E73",
  fontSize: 12,
  fontWeight: 700,
}

const compactFooterStyle: React.CSSProperties = {
  position: "sticky",
  bottom: -18,
  margin: "16px -18px -18px",
  padding: 16,
  display: "grid",
  gap: 10,
  background:
    "#FFFFFF",
  borderTop: "1px solid rgba(0,0,0,0.1)",
  backdropFilter: "blur(18px)",
}

const compactPrimaryButtonStyle: React.CSSProperties = {
  width: "100%",
  padding: 13,
  background: "#0071E3",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 16,
  cursor: "pointer",
  fontWeight: 800,
  fontSize: 14,
}

const compactSecondaryButtonStyle: React.CSSProperties = {
  width: "100%",
  padding: 12,
  background: "#F5F5F7",
  color: "#1D1D1F",
  border: "1px solid rgba(0,0,0,0.14)",
  borderRadius: 16,
  cursor: "pointer",
  fontWeight: 700,
}

const compactHeroGridStyle: React.CSSProperties = {
  display: "grid",
  gap: 12,
  marginBottom: 12,
}

const compactProducerCardStyle: React.CSSProperties = {
  borderRadius: 20,
  padding: 16,
  background:
    "rgba(0,0,0,0.05)",
  border: "1px solid rgba(0,0,0,0.12)",
}

const compactProducerNameStyle: React.CSSProperties = {
  margin: "4px 0 0",
  fontSize: 24,
  letterSpacing: -0.6,
}

function compactStatusCardStyle(status: string): React.CSSProperties {
  const color = getStatusColor(status)
  return {
    borderRadius: 20,
    padding: 16,
    background: `${color}22`,
    border: `1px solid ${color}55`,
  }
}

const compactStatusTextStyle: React.CSSProperties = {
  margin: "4px 0 0",
  fontSize: 22,
  fontWeight: 900,
}

const compactMiniGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
  gap: 10,
  marginBottom: 12,
}

const compactDetailCardStyle: React.CSSProperties = {
  borderRadius: 16,
  padding: 12,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
  display: "grid",
  gap: 5,
}

const compactResourceGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
  gap: 10,
}

const compactResourceCardStyle: React.CSSProperties = {
  borderRadius: 16,
  padding: 12,
  background: "rgba(0,0,0,0.05)",
  border: "1px solid rgba(0,0,0,0.12)",
  display: "grid",
  gap: 4,
}

const compactNotesGridStyle: React.CSSProperties = {
  display: "grid",
  gap: 10,
}

const compactNoteStyle: React.CSSProperties = {
  borderRadius: 16,
  padding: 12,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.14)",
}

