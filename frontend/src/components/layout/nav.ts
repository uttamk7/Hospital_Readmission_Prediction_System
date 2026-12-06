import {
  BarChart3, BookOpen, Database, FileStack, History, LayoutDashboard, ListTree, Scale, Settings, Stethoscope, Users,
  type LucideIcon,
} from 'lucide-react'
import type { Role } from '@/lib/types'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  roles?: Role[]
  description: string
  keywords?: string
  /** Second key of the "g <key>" navigation shortcut. */
  key?: string
}

export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Care',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, description: 'Activity, KPIs and the follow-up worklist', key: 'd' },
      { to: '/assess', label: 'Assess patient', icon: Stethoscope, roles: ['admin', 'clinician'], description: 'Score one encounter with explanations', keywords: 'predict risk new', key: 'a' },
      { to: '/batch', label: 'Batch scoring', icon: FileStack, roles: ['admin', 'clinician'], description: 'Score a CSV of discharges', keywords: 'csv upload', key: 'b' },
      { to: '/history', label: 'History', icon: History, description: 'Every stored prediction', keywords: 'predictions log', key: 'h' },
      { to: '/patients', label: 'Patients', icon: Users, description: 'Patients and risk over time', key: 'p' },
    ],
  },
  {
    title: 'Model',
    items: [
      { to: '/models', label: 'Models', icon: BarChart3, description: 'Compare LR, RF and GB; threshold explorer', keywords: 'roc auc compare performance', key: 'm' },
      { to: '/explainability', label: 'Explainability', icon: ListTree, description: 'Global SHAP importance and odds ratios', keywords: 'shap features', key: 'e' },
      { to: '/fairness', label: 'Fairness', icon: Scale, description: 'Subgroup performance audit', keywords: 'bias equity', key: 'f' },
      { to: '/data', label: 'Data', icon: Database, description: 'Exploratory analysis of the training data', keywords: 'eda dataset explorer', key: 'x' },
    ],
  },
  {
    title: 'System',
    items: [
      { to: '/about', label: 'Method', icon: BookOpen, description: 'Dataset, methodology and limitations', keywords: 'about', key: 'i' },
      { to: '/admin', label: 'Admin', icon: Settings, roles: ['admin'], description: 'Users, audit log and system', keywords: 'users audit', key: 's' },
    ],
  },
]

export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })))

/** Breadcrumb trail and document title for a path. */
export function routeMeta(pathname: string): { trail: { label: string; to?: string }[]; title: string } {
  if (pathname.startsWith('/patients/')) {
    const ref = decodeURIComponent(pathname.split('/')[2] ?? '')
    return { trail: [{ label: 'Care' }, { label: 'Patients', to: '/patients' }, { label: ref }], title: `${ref} · Patients · Thirty` }
  }
  const item = ALL_NAV.find((n) => n.to === pathname)
  if (!item) return { trail: [{ label: 'Not found' }], title: 'Not found · Thirty' }
  return { trail: [{ label: item.group }, { label: item.label }], title: `${item.label} · Thirty` }
}
