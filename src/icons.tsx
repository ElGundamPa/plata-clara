// Iconos de la app (Lucide, licencia ISC). Cada categoría tiene su icono y su color.
import type { LucideIcon } from 'lucide-react'
import {
  ArrowLeftRight,
  Beer,
  BriefcaseBusiness,
  Clapperboard,
  CircleHelp,
  CirclePlus,
  CreditCard,
  Gamepad2,
  Gift,
  Globe,
  HandCoins,
  HeartPulse,
  House,
  Landmark,
  LifeBuoy,
  Lightbulb,
  Megaphone,
  Motorbike,
  Package,
  Phone,
  PhoneCall,
  PiggyBank,
  Repeat,
  Scissors,
  Shirt,
  ShoppingCart,
  Siren,
  Smartphone,
  Target,
  TrendingUp,
  TriangleAlert,
  Trophy,
  UtensilsCrossed,
  Wallet,
  Wifi,
} from 'lucide-react'

type Look = { icon: LucideIcon; color: string }

export const CATEGORY_LOOK: Record<string, Look> = {
  arriendo: { icon: House, color: '#a78bfa' },
  servicios: { icon: Lightbulb, color: '#fbbf24' },
  internet: { icon: Wifi, color: '#38bdf8' },
  celular: { icon: Smartphone, color: '#60a5fa' },
  mercado: { icon: ShoppingCart, color: '#34d399' },
  aseo: { icon: Scissors, color: '#f0abfc' },
  transporte: { icon: Motorbike, color: '#fb923c' },
  salud: { icon: HeartPulse, color: '#f87171' },
  comida: { icon: UtensilsCrossed, color: '#f97316' },
  salidas: { icon: Beer, color: '#facc15' },
  videojuegos: { icon: Gamepad2, color: '#818cf8' },
  donaciones: { icon: Clapperboard, color: '#c084fc' },
  suscripciones: { icon: Repeat, color: '#22d3ee' },
  ropa: { icon: Shirt, color: '#f472b6' },
  regalos: { icon: Gift, color: '#fb7185' },
  deudas: { icon: CreditCard, color: '#ef4444' },
  imprevistos: { icon: TriangleAlert, color: '#fbbf24' },
  otros: { icon: Package, color: '#94a3b8' },
  gmf: { icon: Landmark, color: '#94a3b8' },
  neg_ads: { icon: Megaphone, color: '#2dd4bf' },
  neg_voip: { icon: Phone, color: '#2dd4bf' },
  neg_otros: { icon: BriefcaseBusiness, color: '#2dd4bf' },
  ing_salario: { icon: Wallet, color: '#22c55e' },
  ing_porcentaje: { icon: TrendingUp, color: '#22c55e' },
  ing_web: { icon: Globe, color: '#22c55e' },
  ing_trafficker: { icon: Target, color: '#22c55e' },
  ing_minutos: { icon: PhoneCall, color: '#22c55e' },
  ing_otros: { icon: CirclePlus, color: '#22c55e' },
}

export const BUCKET_LOOK: Record<string, Look> = {
  arriendo: { icon: House, color: '#a78bfa' },
  servicios: { icon: Lightbulb, color: '#fbbf24' },
  internet: { icon: Wifi, color: '#38bdf8' },
  colchon: { icon: LifeBuoy, color: '#22c55e' },
  emergencia: { icon: Siren, color: '#f43f5e' },
  metas: { icon: Target, color: '#818cf8' },
  premios: { icon: Trophy, color: '#facc15' },
}

const TYPE_LOOK: Record<string, Look> = {
  propio: { icon: ArrowLeftRight, color: '#94a3b8' },
  ahorro: { icon: PiggyBank, color: '#22c55e' },
  prestamo_dado: { icon: HandCoins, color: '#fb7185' },
  prestamo_recibido: { icon: HandCoins, color: '#22c55e' },
  pago_deuda: { icon: CreditCard, color: '#ef4444' },
  cobro_prestamo: { icon: HandCoins, color: '#22c55e' },
}

const UNKNOWN: Look = { icon: CircleHelp, color: '#f59e0b' }

/** Cuadrado redondeado de color con el icono, como en las filas de una app bancaria. */
export function IconTile({ look, size = 40, label }: { look: Look; size?: number; label?: string }) {
  const I = look.icon
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-2xl"
      style={{ width: size, height: size, background: `${look.color}26`, color: look.color }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <I size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  )
}

export function CatIcon({ id, type, size }: { id?: string | null; type?: string; size?: number }) {
  const look = (id && CATEGORY_LOOK[id]) || (type && TYPE_LOOK[type]) || UNKNOWN
  return <IconTile look={look} size={size} />
}

export function BucketIcon({ id, size }: { id: string; size?: number }) {
  return <IconTile look={BUCKET_LOOK[id] ?? { icon: PiggyBank, color: '#a78bfa' }} size={size} />
}

export const catColor = (id: string | null | undefined) => (id && CATEGORY_LOOK[id]?.color) || '#94a3b8'
