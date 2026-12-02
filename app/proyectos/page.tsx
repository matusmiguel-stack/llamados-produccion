"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { supabase } from "../../lib/supabase"
import { requireSessionProfile } from "../../lib/session-profile"
import { AppSidebar } from "../../components/AppSidebar"
import { employeeDisplayName } from "../../lib/employee-dates"
import { Icon, MacDocument, MacFolder } from "../../components/Icons"
import { useTitulo } from "../../lib/titulo"

type Client = {
  id: string
  name: string
  created_at: string
}

type Subfolder = {
  id: string
  client_id: string
  name: string
  created_at: string
}

type Employee = {
  id: string
  nombre: string
  apellido_paterno: string | null
  apellido_materno: string | null
  puesto: string | null
  nickname: string | null
}

type Project = {
  id: string
  client_id: string
  subfolder_id: string
  name: string
  code: string | null
  description: string | null
  responsable: string | null
  created_at: string
  updated_at: string
}

function projectDisplayName(p: { code: string | null; name: string }) {
  return p.code ? `${p.code} ${p.name}` : p.name
}

type DriveView =
  | { level: "root" }
  | { level: "client"; clientId: string }
  | { level: "subfolder"; clientId: string; subfolderId: string }

type SelectedItem =
  | { type: "client"; id: string }
  | { type: "subfolder"; id: string }
  | { type: "project"; id: string }
  | null

export default function ProyectosPage() {
  const router = useRouter()
  const [clients, setClients] = useState<Client[]>([])
  const [subfolders, setSubfolders] = useState<Subfolder[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [profile, setProfile] = useState<any>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(false)

  const [view, setView] = useState<DriveView>({ level: "root" })
  const [selectedItem, setSelectedItem] = useState<SelectedItem>(null)
  // Carpetas de las que se regresó, para el botón de adelante
  const [adelante, setAdelante] = useState<DriveView[]>([])
  const [buscar, setBuscar] = useState("")
  const [orden, setOrden] = useState<"nombre" | "fecha">("nombre")
  const [menuAcciones, setMenuAcciones] = useState(false)
  const [comoLista, setComoLista] = useState(false)
  useEffect(() => {
    try { setComoLista(localStorage.getItem("proyectos.lista") === "1") } catch {}
  }, [])
  function cambiarVista(lista: boolean) {
    setComoLista(lista)
    try { localStorage.setItem("proyectos.lista", lista ? "1" : "0") } catch {}
  }
  const [showCreatePanel, setShowCreatePanel] = useState(false)
  const [showRenamePanel, setShowRenamePanel] = useState(false)
  const [showMovePanel, setShowMovePanel] = useState(false)

  const [createName, setCreateName] = useState("")
  const [createDescription, setCreateDescription] = useState("")
  const [createResponsable, setCreateResponsable] = useState("")
  const [renameName, setRenameName] = useState("")
  const [renameDescription, setRenameDescription] = useState("")
  const [moveTargetSubfolderId, setMoveTargetSubfolderId] = useState("")
  const [moveTargetClientId, setMoveTargetClientId] = useState("")
  const [moveNewSubfolderName, setMoveNewSubfolderName] = useState("")
  const [creatingMoveSubfolder, setCreatingMoveSubfolder] = useState(false)

  const isAdmin = profile?.role === "admin" || profile?.role === "editor" || profile?.role === "editor_premium"
  // Finanzas entra solo a consultar (presupuesto y control de egresos): no crea,
  // renombra, mueve ni borra carpetas o proyectos.
  const soloLectura = profile?.role === "finanzas"

  const currentClient = useMemo(
    () =>
      view.level !== "root"
        ? clients.find((client) => client.id === view.clientId) || null
        : null,
    [clients, view]
  )

  const currentSubfolder = useMemo(
    () =>
      view.level === "subfolder"
        ? subfolders.find((subfolder) => subfolder.id === view.subfolderId) || null
        : null,
    [subfolders, view]
  )

  const visibleSubfolders = useMemo(() => {
    if (view.level === "root") return []
    return subfolders
      .filter((subfolder) => subfolder.client_id === view.clientId)
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
  }, [subfolders, view])

  const visibleProjects = useMemo(() => {
    if (view.level !== "subfolder") return []
    return projects
      .filter((project) => project.subfolder_id === view.subfolderId)
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
  }, [projects, view])

  const selectedProject = useMemo(() => {
    if (selectedItem?.type !== "project") return null
    return projects.find((project) => project.id === selectedItem.id) || null
  }, [projects, selectedItem])

  // Subcarpetas del cliente destino elegido. Si el destino es el mismo cliente,
  // se excluye la subcarpeta actual (no tiene sentido mover al mismo lugar).
  const moveDestinationSubfolders = useMemo(() => {
    if (!selectedProject || !moveTargetClientId) return []

    return subfolders
      .filter(
        (subfolder) =>
          subfolder.client_id === moveTargetClientId &&
          !(moveTargetClientId === selectedProject.client_id && subfolder.id === selectedProject.subfolder_id)
      )
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
  }, [subfolders, selectedProject, moveTargetClientId])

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

    if (!["admin", "editor", "editor_premium", "productor", "finanzas"].includes(myProfile.role)) {
      window.location.href = "/"
      return
    }

    setProfile(myProfile)

    const [
      { data: clientsData, error: clientsError },
      { data: subfoldersData, error: subfoldersError },
      { data: projectsData, error: projectsError },
      { data: employeesData },
    ] = await Promise.all([
      supabase.from("clients").select("*").order("name", { ascending: true }),
      supabase.from("client_subfolders").select("*").order("name", { ascending: true }),
      supabase.from("projects").select("*").order("name", { ascending: true }),
      supabase
        .from("employees")
        .select("id,nombre,apellido_paterno,apellido_materno,puesto,nickname")
        .or("puesto.ilike.%Productor%,puesto.ilike.%Productora%")
        .order("nombre", { ascending: true }),
    ])

    if (clientsError) return alert(clientsError.message)
    if (subfoldersError) return alert(subfoldersError.message)
    if (projectsError) return alert(projectsError.message)

    setClients(clientsData || [])
    setSubfolders(subfoldersData || [])
    setProjects(projectsData || [])
    setEmployees((employeesData || []) as Employee[])
  }

  useEffect(() => {
    loadPage()
  }, [])

  useEffect(() => {
    if (clients.length === 0) return

    const params = new URLSearchParams(window.location.search)
    const clientId = params.get("client")
    const subfolderId = params.get("subfolder")

    if (
      clientId &&
      subfolderId &&
      subfolders.some((subfolder) => subfolder.id === subfolderId)
    ) {
      setView({ level: "subfolder", clientId, subfolderId })
      return
    }

    if (clientId && clients.some((client) => client.id === clientId)) {
      setView({ level: "client", clientId })
    }
  }, [clients, subfolders])

  function countSubfolders(clientId: string) {
    return subfolders.filter((subfolder) => subfolder.client_id === clientId).length
  }

  function countProjectsInClient(clientId: string) {
    const subfolderIds = subfolders
      .filter((subfolder) => subfolder.client_id === clientId)
      .map((subfolder) => subfolder.id)

    return projects.filter((project) => subfolderIds.includes(project.subfolder_id))
      .length
  }

  function countProjectsInSubfolder(subfolderId: string) {
    return projects.filter((project) => project.subfolder_id === subfolderId).length
  }

  function closePanels() {
    setShowCreatePanel(false)
    setShowRenamePanel(false)
    setShowMovePanel(false)
  }

  function goToRoot() {
    setView({ level: "root" })
    setSelectedItem(null)
    closePanels()
  }

  function goToClient(clientId: string) {
    setView({ level: "client", clientId })
    setSelectedItem(null)
    closePanels()
  }

  function goToSubfolder(clientId: string, subfolderId: string) {
    setView({ level: "subfolder", clientId, subfolderId })
    setSelectedItem(null)
    closePanels()
  }

  function goBack() {
    setAdelante((prev) => [...prev, view])
    if (view.level === "subfolder") {
      goToClient(view.clientId)
      return
    }

    if (view.level === "client") {
      goToRoot()
    }
  }

  function goForward() {
    const destino = adelante[adelante.length - 1]
    if (!destino) return
    setAdelante((prev) => prev.slice(0, -1))
    if (destino.level === "client") goToClient(destino.clientId)
    else if (destino.level === "subfolder") goToSubfolder(destino.clientId, destino.subfolderId)
  }

  function openProject(projectId: string) {
    router.push(`/proyectos/${projectId}`)
  }

  function openItem(type: "client" | "subfolder", id: string) {
    setAdelante([])
    setBuscar("")
    if (type === "client") {
      goToClient(id)
      return
    }

    if (type === "subfolder") {
      const subfolder = subfolders.find((item) => item.id === id)
      if (subfolder) goToSubfolder(subfolder.client_id, subfolder.id)
    }
  }

  function handleItemClick(type: NonNullable<SelectedItem>["type"], id: string) {
    setSelectedItem({ type, id })
    setShowMovePanel(false)
    setShowRenamePanel(false)

    if (isMobile && (type === "client" || type === "subfolder")) {
      openItem(type, id)
      return
    }

    if (isMobile && type === "project") {
      openProject(id)
    }
  }

  function handleItemDoubleClick(type: NonNullable<SelectedItem>["type"], id: string) {
    if (type === "client" || type === "subfolder") {
      openItem(type, id)
      return
    }

    if (type === "project") {
      openProject(id)
    }
  }

  function resetCreateForm() {
    setCreateName("")
    setCreateDescription("")
    setCreateResponsable("")
  }

  function resetRenameForm() {
    setRenameName("")
    setRenameDescription("")
  }

  function openCreatePanel() {
    resetCreateForm()
    setShowRenamePanel(false)
    setShowMovePanel(false)
    setShowCreatePanel(true)
  }

  function openRenamePanel() {
    if (!selectedItem) return

    setShowCreatePanel(false)
    setShowMovePanel(false)
    setShowRenamePanel(true)

    if (selectedItem.type === "client") {
      const client = clients.find((item) => item.id === selectedItem.id)
      setRenameName(client?.name || "")
      setRenameDescription("")
      return
    }

    if (selectedItem.type === "subfolder") {
      const subfolder = subfolders.find((item) => item.id === selectedItem.id)
      setRenameName(subfolder?.name || "")
      setRenameDescription("")
      return
    }

    const project = projects.find((item) => item.id === selectedItem.id)
    setRenameName(project?.name || "")
    setRenameDescription(project?.description || "")
  }

  // Subcarpetas de un cliente dado, excluyendo la actual si es el mismo cliente.
  function destSubfoldersFor(clientId: string): Subfolder[] {
    if (!selectedProject) return []
    return subfolders
      .filter(
        (sf) =>
          sf.client_id === clientId &&
          !(clientId === selectedProject.client_id && sf.id === selectedProject.subfolder_id)
      )
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
  }

  function openMovePanel() {
    if (!selectedProject) return

    setShowCreatePanel(false)
    setShowRenamePanel(false)
    setShowMovePanel(true)
    // Por defecto, el cliente actual del proyecto
    const defaultClientId = selectedProject.client_id
    setMoveTargetClientId(defaultClientId)
    setMoveTargetSubfolderId(destSubfoldersFor(defaultClientId)[0]?.id || "")
    setMoveNewSubfolderName("")
  }

  function handleMoveClientChange(clientId: string) {
    setMoveTargetClientId(clientId)
    setMoveTargetSubfolderId(destSubfoldersFor(clientId)[0]?.id || "")
    setMoveNewSubfolderName("")
  }

  // Crear una subcarpeta en el cliente destino sin salir del panel de mover.
  async function handleCreateMoveSubfolder() {
    const name = moveNewSubfolderName.trim()
    if (!name) { alert("Escribe un nombre para la subcarpeta"); return }
    if (!moveTargetClientId) return
    setCreatingMoveSubfolder(true)
    const { data, error } = await supabase
      .from("client_subfolders")
      .insert({ client_id: moveTargetClientId, name })
      .select("*")
      .single()
    setCreatingMoveSubfolder(false)
    if (error) return alert(error.message)
    if (data) {
      setSubfolders((prev) => [...prev, data])
      setMoveTargetSubfolderId(data.id)
      setMoveNewSubfolderName("")
    }
  }

  async function handleMoveProject() {
    if (!selectedProject) return

    if (!moveTargetSubfolderId) {
      alert("Selecciona una subcarpeta destino. Si el cliente no tiene subcarpetas, crea una primero.")
      return
    }

    if (moveTargetSubfolderId === selectedProject.subfolder_id) {
      alert("El proyecto ya está en esa subcarpeta")
      return
    }

    const targetSubfolder = subfolders.find(
      (subfolder) => subfolder.id === moveTargetSubfolderId
    )

    if (!targetSubfolder) {
      alert("La subcarpeta destino no es válida")
      return
    }

    const { error } = await supabase
      .from("projects")
      .update({
        subfolder_id: moveTargetSubfolderId,
        client_id: targetSubfolder.client_id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", selectedProject.id)

    if (error) return alert(error.message)

    // Si cambió de cliente, sincronizar el "cliente/agencia" de los ingresos
    // vinculados a este proyecto con el nombre del cliente nuevo.
    if (targetSubfolder.client_id !== selectedProject.client_id) {
      const nuevoCliente = clients.find((c) => c.id === targetSubfolder.client_id)?.name
      if (nuevoCliente) {
        await supabase
          .from("ingresos")
          .update({ cliente_agencia: nuevoCliente, updated_at: new Date().toISOString() })
          .eq("project_id", selectedProject.id)
      }
    }

    setShowMovePanel(false)
    setMoveTargetSubfolderId("")
    setMoveTargetClientId("")
    setMoveNewSubfolderName("")
    setSelectedItem(null)
    await loadPage()
    goToSubfolder(targetSubfolder.client_id, targetSubfolder.id)
  }

  async function handleCreate() {
    const name = createName.trim()
    const description = createDescription.trim()

    if (!name) {
      alert("Escribe un nombre")
      return
    }

    if (view.level === "root") {
      const { data, error } = await supabase
        .from("clients")
        .insert({ name })
        .select("*")
        .single()

      if (error) return alert(error.message)

      resetCreateForm()
      setShowCreatePanel(false)
      await loadPage()
      if (data) goToClient(data.id)
      return
    }

    if (view.level === "client") {
      const { data, error } = await supabase
        .from("client_subfolders")
        .insert({ client_id: view.clientId, name })
        .select("*")
        .single()

      if (error) return alert(error.message)

      resetCreateForm()
      setShowCreatePanel(false)
      await loadPage()
      if (data) goToSubfolder(view.clientId, data.id)
      return
    }

    if (!createResponsable) {
      alert("Selecciona un responsable del proyecto")
      return
    }

    const { error } = await supabase.from("projects").insert({
      client_id: view.clientId,
      subfolder_id: view.subfolderId,
      name,
      description: description || null,
      responsable: createResponsable,
      updated_at: new Date().toISOString(),
    })

    if (error) return alert(error.message)

    resetCreateForm()
    setShowCreatePanel(false)
    await loadPage()
  }

  async function handleRename() {
    if (!selectedItem) return

    const name = renameName.trim()
    const description = renameDescription.trim()

    if (!name) {
      alert("Escribe un nombre")
      return
    }

    if (selectedItem.type === "client") {
      const { error } = await supabase
        .from("clients")
        .update({ name })
        .eq("id", selectedItem.id)

      if (error) return alert(error.message)
    } else if (selectedItem.type === "subfolder") {
      const { error } = await supabase
        .from("client_subfolders")
        .update({ name })
        .eq("id", selectedItem.id)

      if (error) return alert(error.message)
    } else {
      const { error } = await supabase
        .from("projects")
        .update({
          name,
          description: description || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedItem.id)

      if (error) return alert(error.message)
    }

    resetRenameForm()
    setShowRenamePanel(false)
    setShowMovePanel(false)
    setSelectedItem(null)
    await loadPage()
  }

  async function handleDeleteSelected() {
    if (!selectedItem) return

    if (selectedItem.type === "client") {
      const client = clients.find((item) => item.id === selectedItem.id)
      if (!client) return

      const subfolderCount = countSubfolders(client.id)
      const projectCount = countProjectsInClient(client.id)
      const warning =
        subfolderCount > 0 || projectCount > 0
          ? `¿Eliminar "${client.name}" con ${subfolderCount} subcarpeta${subfolderCount === 1 ? "" : "s"} y ${projectCount} proyecto${projectCount === 1 ? "" : "s"}?`
          : `¿Eliminar "${client.name}"?`

      if (!confirm(`${warning} Esta acción no se puede deshacer.`)) return

      const { error } = await supabase.from("clients").delete().eq("id", client.id)
      if (error) return alert(error.message)

      if (view.level !== "root" && view.clientId === client.id) goToRoot()
    } else if (selectedItem.type === "subfolder") {
      const subfolder = subfolders.find((item) => item.id === selectedItem.id)
      if (!subfolder) return

      const projectCount = countProjectsInSubfolder(subfolder.id)
      const warning =
        projectCount > 0
          ? `¿Eliminar "${subfolder.name}" y sus ${projectCount} proyecto${projectCount === 1 ? "" : "s"}?`
          : `¿Eliminar "${subfolder.name}"?`

      if (!confirm(`${warning} Esta acción no se puede deshacer.`)) return

      const { error } = await supabase
        .from("client_subfolders")
        .delete()
        .eq("id", subfolder.id)

      if (error) return alert(error.message)

      if (
        view.level === "subfolder" &&
        view.subfolderId === subfolder.id
      ) {
        goToClient(subfolder.client_id)
      }
    } else {
      const project = projects.find((item) => item.id === selectedItem.id)
      if (!project) return

      if (
        !confirm(
          `¿Eliminar el proyecto "${project.name}"? Esta acción no se puede deshacer.`
        )
      ) {
        return
      }

      const { error } = await supabase.from("projects").delete().eq("id", project.id)
      if (error) return alert(error.message)
    }

    setSelectedItem(null)
    setShowRenamePanel(false)
    setShowMovePanel(false)
    await loadPage()
  }

  async function logout() {
    await supabase.auth.signOut()
    window.location.href = "/login"
  }

  const createLabel =
    view.level === "root"
      ? "Nuevo cliente"
      : view.level === "client"
        ? "Nueva subcarpeta"
        : "Nuevo proyecto"

  const emptyMessage =
    view.level === "root"
      ? "No hay clientes todavía. Crea el primero con el botón de arriba."
      : view.level === "client"
        ? "Esta carpeta no tiene subcarpetas. Crea una para organizar proyectos."
        : "Esta subcarpeta no tiene proyectos todavía."

  const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

  const todosLosItems =
    view.level === "root"
      ? clients.map((client) => ({
          type: "client" as const,
          id: client.id,
          name: client.name,
          meta: `${plural(countSubfolders(client.id), "subcarpeta", "subcarpetas")}, ${plural(countProjectsInClient(client.id), "proyecto", "proyectos")}`,
          creado: client.created_at,
        }))
      : view.level === "client"
        ? visibleSubfolders.map((subfolder) => ({
            type: "subfolder" as const,
            id: subfolder.id,
            name: subfolder.name,
            meta: plural(countProjectsInSubfolder(subfolder.id), "proyecto", "proyectos"),
            creado: subfolder.created_at,
          }))
        : visibleProjects.map((project) => ({
            type: "project" as const,
            id: project.id,
            name: projectDisplayName(project),
            meta: project.description?.trim() || project.responsable || "",
            creado: project.created_at,
          }))

  const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  const gridItems = todosLosItems
    .filter((item) => !buscar.trim() || normalizar(item.name).includes(normalizar(buscar.trim())))
    .sort((a, b) =>
      orden === "fecha"
        ? String(b.creado || "").localeCompare(String(a.creado || ""))
        : a.name.localeCompare(b.name, "es", { numeric: true })
    )

  const titulo =
    view.level === "root" ? "Proyectos" : view.level === "client" ? currentClient?.name : currentSubfolder?.name
  // Dentro de una carpeta, la ventana (y la pestaña del Escritorio) lleva su nombre
  useTitulo(view.level === "root" ? null : titulo)
  const resumen = [
    view.level === "root"
      ? plural(gridItems.length, "cliente", "clientes")
      : view.level === "client"
        ? plural(gridItems.length, "subcarpeta", "subcarpetas")
        : plural(gridItems.length, "proyecto", "proyectos"),
    ...(selectedItem ? ["1 seleccionado"] : []),
  ].join(", ")

  const ruta = (
    <nav aria-label="Ruta de carpetas" style={rutaStyle}>
      <button type="button" onClick={goToRoot} style={rutaItemStyle}>Proyectos</button>
      {currentClient && (
        <>
          <Icon name="right" size={11} />
          {view.level === "client" ? (
            <span style={{ color: "#1D1D1F" }}>{currentClient.name}</span>
          ) : (
            <button type="button" onClick={() => goToClient(currentClient.id)} style={rutaItemStyle}>{currentClient.name}</button>
          )}
        </>
      )}
      {currentSubfolder && (
        <>
          <Icon name="right" size={11} />
          <span style={{ color: "#1D1D1F" }}>{currentSubfolder.name}</span>
        </>
      )}
    </nav>
  )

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

      <main style={isMobile ? { ...mainStyle, paddingLeft: 0, paddingTop: "env(safe-area-inset-top)" } : mainStyle}>
        <div style={isMobile ? { ...toolbarStyle, padding: "12px 16px 0" } : toolbarStyle}>
          <div style={{ display: "inline-flex", gap: 2 }}>
            <button
              type="button"
              onClick={goBack}
              disabled={view.level === "root"}
              style={{ ...flechaStyle, color: view.level === "root" ? "#C7C7CC" : "#3A3A3C" }}
              aria-label="Atrás"
            >
              <Icon name="left" size={17} stroke={1.8} />
            </button>
            <button
              type="button"
              onClick={goForward}
              disabled={adelante.length === 0}
              style={{ ...flechaStyle, color: adelante.length === 0 ? "#C7C7CC" : "#3A3A3C" }}
              aria-label="Adelante"
            >
              <Icon name="right" size={17} stroke={1.8} />
            </button>
          </div>
          <h1 style={tituloStyle}>{titulo}</h1>
          <div style={{ flex: 1, minWidth: 8 }} />

          <div className="mac-seg" role="group" aria-label="Vista">
            <button type="button" aria-pressed={!comoLista} aria-label="Íconos" title="Íconos" style={{ padding: "0 10px" }} onClick={() => cambiarVista(false)}>
              <Icon name="grid" size={15} />
            </button>
            <button type="button" aria-pressed={comoLista} aria-label="Lista" title="Lista" style={{ padding: "0 10px" }} onClick={() => cambiarVista(true)}>
              <Icon name="list" size={15} />
            </button>
          </div>

          {!soloLectura && !isMobile && (
            <div style={{ position: "relative" }}>
              <button
                type="button"
                className="mac-cap mac-cap-round"
                aria-label="Acciones"
                aria-expanded={menuAcciones}
                onClick={() => setMenuAcciones((v) => !v)}
              >
                <Icon name="more" size={15} />
              </button>
              {menuAcciones && (
                <>
                  <div style={{ position: "fixed", inset: 0, zIndex: 59 }} onClick={() => setMenuAcciones(false)} />
                  <div className="mac-menu">
                    {!selectedItem && <p>Elige una carpeta o proyecto</p>}
                    <button type="button" disabled={!selectedItem} onClick={() => { setMenuAcciones(false); if (selectedItem) handleItemDoubleClick(selectedItem.type, selectedItem.id) }}>
                      <Icon name="folder" size={15} />
                      Abrir
                    </button>
                    <button type="button" disabled={!selectedItem} onClick={() => { setMenuAcciones(false); openRenamePanel() }}>
                      <Icon name="edit" size={15} />
                      Renombrar
                    </button>
                    <button type="button" disabled={selectedItem?.type !== "project"} onClick={() => { setMenuAcciones(false); openMovePanel() }}>
                      <Icon name="move" size={15} />
                      Mover proyecto
                    </button>
                    <hr />
                    <button type="button" disabled={!selectedItem} style={selectedItem ? { color: "#D70015" } : undefined} onClick={() => { setMenuAcciones(false); handleDeleteSelected() }}>
                      <Icon name="trash" size={15} />
                      Borrar
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <label className="mac-search" style={isMobile ? { width: "100%", height: 38, order: 9 } : undefined}>
            <Icon name="search" size={14} />
            <input
              type="text"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              placeholder="Buscar"
              aria-label="Buscar en esta carpeta"
              style={isMobile ? { height: 38, fontSize: 16 } : undefined}
            />
          </label>

          {!soloLectura && (
            <button
              type="button"
              className={isMobile ? "mac-cap mac-cap-blue mac-cap-round" : "mac-cap mac-cap-blue"}
              style={isMobile ? { width: 38, height: 38, borderRadius: 19 } : undefined}
              onClick={openCreatePanel}
              aria-label={createLabel}
            >
              <Icon name="plus" size={isMobile ? 19 : 15} stroke={2} />
              {!isMobile && createLabel}
            </button>
          )}
        </div>

        <div style={isMobile ? { ...subbarraStyle, padding: "10px 16px 4px" } : subbarraStyle}>
          {view.level === "root"
            ? isMobile ? "Toca una carpeta para abrirla" : "Doble clic para abrir una carpeta"
            : ruta}
          <div style={{ flex: 1 }} />
          <span className="mac-popup">
            <select aria-label="Orden" value={orden} onChange={(e) => setOrden(e.target.value as "nombre" | "fecha")}>
              <option value="nombre">Ordenar por nombre</option>
              <option value="fecha">Ordenar por fecha</option>
            </select>
            <Icon name="updown" size={11} stroke={1.9} />
          </span>
        </div>

        <div
          style={{ flex: 1, padding: isMobile ? "8px 8px 0" : "16px 22px 16px" }}
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedItem(null) }}
        >
            {showCreatePanel && (
              <div style={inlinePanelStyle}>
                <p style={inlinePanelTitleStyle}>{createLabel}</p>
                <div
                  style={{
                    ...inlineFormGridStyle,
                    gridTemplateColumns:
                      view.level === "subfolder" && !isMobile ? "1fr 1fr 1fr auto" : "1fr auto",
                  }}
                >
                  <Field label="Nombre">
                    <input
                      autoFocus
                      value={createName}
                      onChange={(event) => setCreateName(event.target.value)}
                      placeholder={
                        view.level === "root"
                          ? "Ej. Isla"
                          : view.level === "client"
                            ? "Ej. Tangamanga, Bernina..."
                            : "Ej. Spot verano 2026"
                      }
                      style={inputStyle}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") handleCreate()
                      }}
                    />
                  </Field>

                  {view.level === "subfolder" && (
                    <Field label="Descripción breve (opcional)">
                      <input
                        value={createDescription}
                        onChange={(event) => setCreateDescription(event.target.value)}
                        placeholder="Notas iniciales"
                        style={inputStyle}
                      />
                    </Field>
                  )}

                  {view.level === "subfolder" && (
                    <Field label="Responsable *">
                      <select
                        value={createResponsable}
                        onChange={(event) => setCreateResponsable(event.target.value)}
                        style={selectStyle}
                      >
                        <option value="">Seleccionar...</option>
                        <optgroup label="── Dirección ──">
                          <option value="Director General">Director General</option>
                          <option value="Directora de Operaciones">Directora de Operaciones</option>
                        </optgroup>
                        {employees.length > 0 && (
                          <optgroup label="── Productores ──">
                            {employees.map((e) => {
                              const full = [e.nombre, e.apellido_paterno, e.apellido_materno].filter(Boolean).join(" ")
                              return (
                                <option key={e.id} value={full}>{employeeDisplayName(e)}</option>
                              )
                            })}
                          </optgroup>
                        )}
                      </select>
                    </Field>
                  )}

                  <div style={inlineFormActionsStyle}>
                    <button onClick={handleCreate} style={primaryButtonStyle}>
                      Crear
                    </button>
                    <button
                      onClick={() => {
                        setShowCreatePanel(false)
                        resetCreateForm()
                      }}
                      style={secondaryButtonStyle}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {showRenamePanel && selectedItem && (
              <div style={inlinePanelStyle}>
                <p style={inlinePanelTitleStyle}>Renombrar</p>
                <div
                  style={{
                    ...inlineFormGridStyle,
                    gridTemplateColumns:
                      selectedItem.type === "project" && !isMobile
                        ? "1fr 1fr auto"
                        : "1fr auto",
                  }}
                >
                  <Field label="Nombre">
                    <input
                      autoFocus
                      value={renameName}
                      onChange={(event) => setRenameName(event.target.value)}
                      style={inputStyle}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") handleRename()
                      }}
                    />
                  </Field>

                  {selectedItem.type === "project" && (
                    <Field label="Descripción breve">
                      <input
                        value={renameDescription}
                        onChange={(event) => setRenameDescription(event.target.value)}
                        style={inputStyle}
                      />
                    </Field>
                  )}

                  <div style={inlineFormActionsStyle}>
                    <button onClick={handleRename} style={primaryButtonStyle}>
                      Guardar
                    </button>
                    <button
                      onClick={() => {
                        setShowRenamePanel(false)
                        resetRenameForm()
                      }}
                      style={secondaryButtonStyle}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {showMovePanel && selectedProject && (
              <div style={inlinePanelStyle}>
                <p style={inlinePanelTitleStyle}>Mover proyecto</p>
                <p style={moveHintStyle}>
                  Moviendo{" "}
                  <strong style={moveHintStrongStyle}>{projectDisplayName(selectedProject)}</strong>{" "}
                  desde{" "}
                  <strong style={moveHintStrongStyle}>
                    {subfolders.find(
                      (subfolder) => subfolder.id === selectedProject.subfolder_id
                    )?.name || "subcarpeta actual"}
                  </strong>
                </p>

                <div
                  style={{
                    ...inlineFormGridStyle,
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr auto",
                  }}
                >
                  <Field label="Cliente destino">
                    <select
                      value={moveTargetClientId}
                      onChange={(event) => handleMoveClientChange(event.target.value)}
                      style={selectStyle}
                    >
                      {[...clients]
                        .sort((a, b) => a.name.localeCompare(b.name, "es"))
                        .map((client) => (
                          <option key={client.id} value={client.id}>
                            {client.name}
                            {client.id === selectedProject.client_id ? " (actual)" : ""}
                          </option>
                        ))}
                    </select>
                  </Field>

                  <Field label={moveDestinationSubfolders.length === 0 ? "Crear subcarpeta destino" : "Mover a subcarpeta"}>
                    {moveDestinationSubfolders.length === 0 ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <input
                          value={moveNewSubfolderName}
                          onChange={(event) => setMoveNewSubfolderName(event.target.value)}
                          onKeyDown={(event) => { if (event.key === "Enter") handleCreateMoveSubfolder() }}
                          placeholder="Nombre de la nueva subcarpeta"
                          style={{ ...inputStyle, flex: 1 }}
                        />
                        <button
                          onClick={handleCreateMoveSubfolder}
                          disabled={creatingMoveSubfolder}
                          style={secondaryButtonStyle}
                        >
                          {creatingMoveSubfolder ? "Creando…" : "+ Crear"}
                        </button>
                      </div>
                    ) : (
                      <select
                        value={moveTargetSubfolderId}
                        onChange={(event) =>
                          setMoveTargetSubfolderId(event.target.value)
                        }
                        style={selectStyle}
                      >
                        {moveDestinationSubfolders.map((subfolder) => (
                          <option key={subfolder.id} value={subfolder.id}>
                            {subfolder.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>

                  <div style={inlineFormActionsStyle}>
                    <button onClick={handleMoveProject} style={primaryButtonStyle}>
                      Mover aquí
                    </button>
                    <button
                      onClick={() => {
                        setShowMovePanel(false)
                        setMoveTargetSubfolderId("")
                        setMoveTargetClientId("")
                        setMoveNewSubfolderName("")
                      }}
                      style={secondaryButtonStyle}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {gridItems.length === 0 ? (
              <div style={emptyStateStyle}>{buscar.trim() ? `Nada con "${buscar.trim()}" en esta carpeta.` : emptyMessage}</div>
            ) : comoLista ? (
              <div role="list">
                {gridItems.map((item, i) => {
                  const isSelected = selectedItem?.type === item.type && selectedItem.id === item.id
                  return (
                    <button
                      key={`${item.type}-${item.id}`}
                      type="button"
                      role="listitem"
                      className="finder-row"
                      data-sel={isSelected}
                      style={{ background: !isSelected && i % 2 === 1 ? "#F5F5F7" : undefined, height: isMobile ? 44 : 30 }}
                      onClick={() => handleItemClick(item.type, item.id)}
                      onDoubleClick={() => handleItemDoubleClick(item.type, item.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleItemDoubleClick(item.type, item.id) } }}
                    >
                      {item.type === "project" ? <MacDocument size={22} /> : <MacFolder id={`l-${item.id}`} size={22} />}
                      <span className="finder-row-name">{item.name}</span>
                      {!isMobile && <span className="finder-row-meta">{item.meta}</span>}
                      {!isMobile && <span className="finder-row-date">{item.creado ? new Date(item.creado).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : ""}</span>}
                      {isMobile && <span style={{ color: "#C7C7CC", display: "inline-flex" }}><Icon name="right" size={14} /></span>}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  alignContent: "start",
                  gap: isMobile ? "8px 0" : "10px 8px",
                  gridTemplateColumns: isMobile ? "repeat(3, minmax(0, 1fr))" : "repeat(auto-fill, minmax(176px, 1fr))",
                }}
                onClick={(e) => { if (e.target === e.currentTarget) setSelectedItem(null) }}
              >
                {gridItems.map((item) => {
                  const isSelected = selectedItem?.type === item.type && selectedItem.id === item.id
                  return (
                    <button
                      key={`${item.type}-${item.id}`}
                      type="button"
                      className="finder-item"
                      data-sel={isSelected}
                      title={item.meta || undefined}
                      onClick={() => handleItemClick(item.type, item.id)}
                      onDoubleClick={() => handleItemDoubleClick(item.type, item.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleItemDoubleClick(item.type, item.id) } }}
                    >
                      <span className="finder-icon">
                        {item.type === "project" ? <MacDocument /> : <MacFolder id={item.id} />}
                      </span>
                      <span className="finder-name">{item.name}</span>
                      <span className="finder-meta">{isMobile && item.type === "client" ? item.meta.split(", ")[1] : item.meta}</span>
                    </button>
                  )
                })}
              </div>
            )}
        </div>

        {!isMobile && <div style={statusStyle}>{resumen}</div>}
      </main>
    </div>
  )
}

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label style={fieldStyle}>
      <span style={fieldLabelStyle}>{label}</span>
      {children}
    </label>
  )
}

const appShellStyle: React.CSSProperties = {
  display: "flex",
  minHeight: "100vh",
}

const mainStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: "100vh",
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
  padding: "30px 20px 0 22px",
}

const tituloStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 22,
  letterSpacing: "-0.022em",
  lineHeight: 1.1,
}

const flechaStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  border: "none",
  borderRadius: 7,
  background: "none",
  display: "grid",
  placeItems: "center",
  cursor: "pointer",
}

const subbarraStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "18px 22px 6px",
  fontSize: 12.5,
  color: "#6E6E73",
}

const rutaStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 4,
}

const rutaItemStyle: React.CSSProperties = {
  padding: 0,
  border: "none",
  background: "none",
  color: "#6E6E73",
  fontSize: 12.5,
  cursor: "pointer",
}

const statusStyle: React.CSSProperties = {
  position: "sticky",
  bottom: 0,
  margin: "0 14px",
  padding: "8px 0 18px",
  borderTop: "1px solid rgba(0,0,0,0.055)",
  background: "#FFFFFF",
  textAlign: "center",
  fontSize: 11.5,
  color: "#6E6E73",
}

const inlinePanelStyle: React.CSSProperties = {
  margin: "6px 0 16px",
  padding: "14px 16px",
  borderRadius: 14,
  background: "#F5F5F7",
}

const inlinePanelTitleStyle: React.CSSProperties = {
  margin: "0 0 10px",
  color: "#1D1D1F",
  fontSize: 13,
  fontWeight: 600,
}

const inlineFormGridStyle: React.CSSProperties = {
  display: "grid",
  gap: 10,
  alignItems: "end",
}

const inlineFormActionsStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
}

const fieldStyle: React.CSSProperties = {
  display: "grid",
  gap: 5,
  minWidth: 0,
}

const fieldLabelStyle: React.CSSProperties = {
  color: "#6E6E73",
  fontSize: 11,
  fontWeight: 500,
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid rgba(0,0,0,0.12)",
  borderRadius: 8,
  background: "#FFFFFF",
  color: "#1D1D1F",
  outline: "none",
  fontSize: 13,
  lineHeight: 1.35,
}

const selectStyle: React.CSSProperties = {
  ...inputStyle,
  appearance: "none",
  WebkitAppearance: "none",
  backgroundImage:
    "linear-gradient(45deg, transparent 50%, #6E6E73 50%), linear-gradient(135deg, #6E6E73 50%, transparent 50%)",
  backgroundPosition: "calc(100% - 16px) calc(50% - 2px), calc(100% - 11px) calc(50% - 2px)",
  backgroundSize: "5px 5px, 5px 5px",
  backgroundRepeat: "no-repeat",
  paddingRight: 28,
}

const moveHintStyle: React.CSSProperties = {
  margin: "0 0 10px",
  color: "#6E6E73",
  fontSize: 12,
  lineHeight: 1.5,
}

const moveHintStrongStyle: React.CSSProperties = {
  color: "#1D1D1F",
  fontWeight: 600,
}

const primaryButtonStyle: React.CSSProperties = {
  padding: "8px 14px",
  background: "#0071E3",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 999,
  cursor: "pointer",
  fontWeight: 600,
  fontSize: 13,
}

const secondaryButtonStyle: React.CSSProperties = {
  padding: "8px 12px",
  background: "rgba(118,118,128,0.1)",
  color: "#3A3A3C",
  border: "1px solid transparent",
  borderRadius: 999,
  cursor: "pointer",
  fontWeight: 500,
  fontSize: 13,
}

const emptyStateStyle: React.CSSProperties = {
  padding: "56px 16px",
  textAlign: "center",
  color: "#6E6E73",
  fontSize: 13,
}
