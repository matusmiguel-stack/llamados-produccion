"use client"

import { useId } from "react"

// Íconos de línea de la app (24×24). Un solo juego para la barra lateral, las
// barras de herramientas, los paneles y el celular.

const TRAZOS = {
  cal: <><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></>,
  desk: <><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M9.5 4.5v15"/></>,
  check: <><circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/></>,
  folder: <><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></>,
  film: <><rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M7.5 4v16M16.5 4v16M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4"/></>,
  pen: <><path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 7l3 3"/></>,
  box: <><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></>,
  mark: <><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></>,
  doc: <><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12.5h6M9 16h6"/></>,
  truck: <><path d="M3 6.5h11v10H3zM14 10h4l3 3v3.5h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/></>,
  in: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M14.8 9.4c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.6 2.8 2 2.8.8 2.8 2-1.2 2-2.8 2c-1.3 0-2.4-.6-2.9-1.5"/></>,
  bars: <><path d="M5 20V11M10 20V5M15 20v-7M20 20V9"/></>,
  flow: <><path d="M3 15c3 0 3-6 6-6s3 6 6 6 3-6 6-6"/></>,
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></>,
  list: <><path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r=".6"/><circle cx="4.8" cy="12" r=".6"/><circle cx="4.8" cy="17.5" r=".6"/></>,
  people: <><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.7c1.8.6 3 2.2 3.5 4.8"/></>,
  user: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></>,
  history: <><path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4.5v4h4M12 8v4.3l2.8 1.7"/></>,
  search: <><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  left: <><path d="m14.5 6-6 6 6 6"/></>,
  right: <><path d="m9.5 6 6 6-6 6"/></>,
  updown: <><path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4"/></>,
  pin: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></>,
  edit: <><path d="M4 20l4-1 11-11-3-3L5 16z"/></>,
  share: <><path d="M12 3.5v11M8 7.5l4-4 4 4"/><path d="M8 11H6.5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H16"/></>,
  dup: <><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  more: <><circle cx="6" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18" cy="12" r=".9"/></>,
  out: <><path d="M14 4.5h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-4M10 16l4-4-4-4M14 12H4"/></>,
  panel: <><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M14.5 4.5v15"/></>,
  filter: <><path d="M4.5 6.5h15M7.5 12h9M10.5 17.5h3"/></>,
  map: <><path d="m9 4.5-5 2v13l5-2 6 2 5-2v-13l-5 2z"/><path d="M9 4.5v13M15 6.5v13"/></>,
  trash: <><path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2h9.2L17.5 7"/></>,
  video: <><rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="m15.5 11 5-3v8l-5-3z"/></>,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/></>,
  down: <><path d="m6 9.5 6 6 6-6"/></>,
  import: <><path d="M12 4v10.5M8 10.5l4 4 4-4"/><path d="M4.5 15.5v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5"/></>,
  move: <><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M9 13.7h6m0 0-2.3-2.3m2.3 2.3-2.3 2.3"/></>,
} as const

export type IconName = keyof typeof TRAZOS

export function Icon({ name, size = 16, stroke = 1.55 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {TRAZOS[name]}
    </svg>
  )
}

// Carpeta azul de Mac. Cada carpeta necesita sus propios ids de degradado.
export function MacFolder({ id, size = 84 }: { id: string; size?: number }) {
  return (
    <svg width={size} height={(size * 66) / 84} viewBox="0 0 84 66" aria-hidden>
      <defs>
        <linearGradient id={`fb-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5BB4F5" />
          <stop offset="1" stopColor="#3E9CEB" />
        </linearGradient>
        <linearGradient id={`ff-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8CCEFB" />
          <stop offset="1" stopColor="#62B5F6" />
        </linearGradient>
      </defs>
      <path d="M6 6a5 5 0 0 1 5-5h18c2 0 3 .8 4.2 2.2L37 8h36a5 5 0 0 1 5 5v44a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5z" fill={`url(#fb-${id})`} />
      <rect x="6" y="15" width="72" height="47" rx="5" fill={`url(#ff-${id})`} />
      <rect x="6" y="15" width="72" height="1.2" fill="#fff" opacity=".55" />
    </svg>
  )
}

// Proyecto: hoja con esquina doblada y una lista de pendientes palomeados, del
// mismo alto que la carpeta. Dibujada sobre una cuadrícula de 1086×1448 y
// reducida al cuadro de 84×66 de los íconos de Finder.
export function MacDocument({ size = 84 }: { size?: number }) {
  const borde = `doc-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const contorno = `url(#${borde})`
  const caja = (y: number, color: string) => (
    <g key={y}>
      <rect x="253" y={y} width="151" height="146" rx="30" fill={color} />
      <path d={`M292 ${y + 70}l25 25 52-54`} fill="none" stroke="#FFFFFF" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  )
  return (
    <svg width={size} height={(size * 66) / 84} viewBox="0 0 84 66" aria-hidden>
      <defs>
        <linearGradient id={borde} gradientUnits="userSpaceOnUse" x1="97" y1="221" x2="560" y2="1320">
          <stop offset="0" stopColor="#A9A9AC" />
          <stop offset=".32" stopColor="#5F6062" />
          <stop offset="1" stopColor="#2E2F31" />
        </linearGradient>
      </defs>
      <g transform="translate(11.966 -10.767) scale(.055505)">
        <path
          d="M204 247H672Q700 247 719 266L937 491Q956.5 511 956.5 539V1213.5A80 80 0 0 1 876.5 1293.5H204A80 80 0 0 1 124 1213.5V327A80 80 0 0 1 204 247Z"
          fill="#FFFFFF" stroke={contorno} strokeWidth="54" strokeLinejoin="round"
        />
        <path d="M700.5 262V440A50 50 0 0 0 750.5 490H940" fill="none" stroke={contorno} strokeWidth="52" strokeLinejoin="round" />
        {caja(656, "#545557")}
        {caja(841, "#808185")}
        {caja(1027, "#B1B1B4")}
        <rect x="443" y="703" width="394" height="52" rx="26" fill="#98989B" />
        <rect x="443" y="889" width="394" height="52" rx="26" fill="#9D9DA0" />
        <rect x="443" y="1079" width="394" height="47" rx="23.5" fill="#A3A3A6" />
      </g>
    </svg>
  )
}
