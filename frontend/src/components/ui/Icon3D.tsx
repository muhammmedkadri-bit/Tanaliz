import type { CSSProperties, ComponentType, ReactNode } from 'react'

export type IconTone =
  | 'brand'
  | 'rose'
  | 'orange'
  | 'amber'
  | 'emerald'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'slate'

type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

interface TonePalette {
  from: string
  to: string
  glow: string
  softFrom: string
  softTo: string
  ring: string
}

const TONES: Record<IconTone, TonePalette> = {
  brand: { from: '#ff4d4d', to: '#d40000', glow: 'rgb(230 0 0 / 0.45)', softFrom: '#fff5f5', softTo: '#ffe3e3', ring: 'rgb(230 0 0 / 0.16)' },
  rose: { from: '#fb7193', to: '#be1d4f', glow: 'rgb(225 29 72 / 0.5)', softFrom: '#fff1f3', softTo: '#ffe0e6', ring: 'rgb(225 29 72 / 0.16)' },
  orange: { from: '#fdab5e', to: '#e35d12', glow: 'rgb(234 88 12 / 0.5)', softFrom: '#fff8f0', softTo: '#ffead5', ring: 'rgb(234 88 12 / 0.16)' },
  amber: { from: '#fcd060', to: '#d98a06', glow: 'rgb(217 119 6 / 0.5)', softFrom: '#fffbeb', softTo: '#fef0c7', ring: 'rgb(217 119 6 / 0.18)' },
  emerald: { from: '#4fd6a2', to: '#05875c', glow: 'rgb(5 150 105 / 0.5)', softFrom: '#effcf6', softTo: '#d3f8e6', ring: 'rgb(5 150 105 / 0.16)' },
  teal: { from: '#4cd6c9', to: '#0b7f78', glow: 'rgb(13 148 136 / 0.5)', softFrom: '#effdfb', softTo: '#cdf7f1', ring: 'rgb(13 148 136 / 0.16)' },
  cyan: { from: '#5ad5f0', to: '#0a82a8', glow: 'rgb(8 145 178 / 0.5)', softFrom: '#effbfe', softTo: '#d0f2fb', ring: 'rgb(8 145 178 / 0.16)' },
  blue: { from: '#6aa8ff', to: '#1d5fe0', glow: 'rgb(37 99 235 / 0.5)', softFrom: '#f0f6ff', softTo: '#dbe9fe', ring: 'rgb(37 99 235 / 0.16)' },
  indigo: { from: '#8f95ff', to: '#4338ca', glow: 'rgb(79 70 229 / 0.5)', softFrom: '#f2f3ff', softTo: '#e0e3ff', ring: 'rgb(79 70 229 / 0.16)' },
  violet: { from: '#b69aff', to: '#6d32d9', glow: 'rgb(124 58 237 / 0.5)', softFrom: '#f6f3ff', softTo: '#ebe4ff', ring: 'rgb(124 58 237 / 0.16)' },
  slate: { from: '#8b97ab', to: '#3b4659', glow: 'rgb(52 64 84 / 0.45)', softFrom: '#f7f8fa', softTo: '#eaecf0', ring: 'rgb(52 64 84 / 0.14)' },
}

const SIZES: Record<IconSize, { box: string; icon: string }> = {
  xs: { box: 'w-6 h-6 rounded-md', icon: 'w-3.5 h-3.5' },
  sm: { box: 'w-8 h-8 rounded-[9px]', icon: 'w-4 h-4' },
  md: { box: 'w-10 h-10 rounded-xl', icon: 'w-5 h-5' },
  lg: { box: 'w-12 h-12 rounded-[14px]', icon: 'w-6 h-6' },
  xl: { box: 'w-14 h-14 rounded-2xl', icon: 'w-7 h-7' },
}

function toneStyle(tone: IconTone): CSSProperties {
  const t = TONES[tone]
  return {
    '--i3-from': t.from,
    '--i3-to': t.to,
    '--i3-glow': t.glow,
    '--i3-soft-from': t.softFrom,
    '--i3-soft-to': t.softTo,
    '--i3-ring': t.ring,
  } as CSSProperties
}

interface Icon3DProps {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>
  tone?: IconTone
  size?: IconSize
  /** 'solid' = parlak 3B karo, 'soft' = açık tonlu 2B karo */
  variant?: 'solid' | 'soft'
  className?: string
}

/** Gradyanlı, cam parlamalı ve gölgeli 3B ikon karosu. */
export function Icon3D({ icon: Icon, tone = 'brand', size = 'md', variant = 'solid', className = '' }: Icon3DProps) {
  const s = SIZES[size]
  return (
    <span
      aria-hidden="true"
      style={toneStyle(tone)}
      className={`${variant === 'solid' ? 'icon3d' : 'icon3d-soft'} ${s.box} ${className}`}
    >
      <Icon className={s.icon} strokeWidth={variant === 'solid' ? 2.1 : 2} />
    </span>
  )
}

/** Risk sınıfına göre ikon tonu. */
export function gradeTone(grade: string): IconTone {
  switch (grade) {
    case 'A':
      return 'emerald'
    case 'B':
      return 'teal'
    case 'C':
      return 'amber'
    case 'D':
      return 'orange'
    default:
      return 'brand'
  }
}

interface PageHeaderProps {
  icon: Icon3DProps['icon']
  tone?: IconTone
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}

/** Tüm sayfalarda ortak başlık: 3B ikon + başlık + açıklama + sağda aksiyonlar. */
export function PageHeader({ icon, tone = 'brand', title, description, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
        <Icon3D icon={icon} tone={tone} size="md" className="sm:hidden" />
        <Icon3D icon={icon} tone={tone} size="lg" className="hidden sm:inline-flex" />
        <div className="min-w-0">
          <h1 className="text-[19px] sm:text-[22px] leading-tight font-semibold tracking-tight text-neutral-900">
            {title}
          </h1>
          {description && (
            <p className="text-[12.5px] sm:text-[13px] text-neutral-500 mt-1 max-w-3xl leading-relaxed">{description}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

interface StatCardProps {
  icon: Icon3DProps['icon']
  tone: IconTone
  label: string
  value: ReactNode
  hint?: ReactNode
  onClick?: () => void
}

/** KPI kartı. */
export function StatCard({ icon, tone, label, value, hint, onClick }: StatCardProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11.5px] sm:text-[12px] font-medium text-neutral-500 leading-snug">{label}</span>
        <Icon3D icon={icon} tone={tone} size="sm" className="sm:hidden" />
        <Icon3D icon={icon} tone={tone} size="md" className="hidden sm:inline-flex" />
      </div>
      <div className="mt-2 text-[17px] sm:text-[26px] leading-tight sm:leading-none font-semibold tracking-tight text-neutral-900 tabular-nums break-words">
        {value}
      </div>
      {hint && <div className="mt-1.5 sm:mt-2.5 text-[11px] sm:text-[12px] text-neutral-500 tabular-nums leading-snug">{hint}</div>}
    </>
  )
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="surface surface-hover p-3.5 sm:p-5 text-left cursor-pointer"
      >
        {body}
      </button>
    )
  }
  return <div className="surface p-3.5 sm:p-5">{body}</div>
}

/** Tanaliz marka işareti (3B karo içinde "T"). */
export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const box =
    size === 'lg'
      ? 'w-12 h-12 rounded-[14px] text-xl'
      : size === 'sm'
        ? 'w-8 h-8 rounded-[9px] text-sm'
        : 'w-10 h-10 rounded-xl text-[17px]'
  return (
    <span aria-hidden="true" style={toneStyle('brand')} className={`icon3d ${box} font-bold tracking-tight`}>
      <span className="drop-shadow-[0_1px_1px_rgb(0_0_0/0.25)]">T</span>
    </span>
  )
}
