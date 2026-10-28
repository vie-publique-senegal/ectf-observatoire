// Mise en forme française des nombres et des dates (espaces fines insécables comme séparateur).
const fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const fmt1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

export const nb = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? '—' : fmt.format(v))
export const nb1 = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? '—' : fmt1.format(v))
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${fmt1.format(v)} %`)
export const fcfa = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${fmt.format(v)} F`)
/** 1 234 567 890 -> « 1,2 Md F » ; 12 345 678 -> « 12,3 M F » */
export const fcfaCourt = (v: number | null | undefined) => {
  if (v === null || v === undefined) return '—'
  const a = Math.abs(v)
  if (a >= 1e9) return `${fmt1.format(v / 1e9)} Md F`
  if (a >= 1e6) return `${fmt1.format(v / 1e6)} M F`
  return `${fmt.format(v)} F`
}
export const dateFr = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'
export const dateHeure = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

/** Valeur d'un indicateur selon son unité. */
export function valeurIndicateur(v: number | null, unite: string | null, modalite?: string | null, categories?: { value: string, label: string }[] | null) {
  if (modalite) return categories?.find((c) => c.value === modalite)?.label ?? modalite
  if (v === null) return '—'
  if (unite === '%') return pct(v)
  if (unite === 'FCFA') return fcfaCourt(v)
  if (unite === 'FCFA/hab') return `${nb(v)} F/hab.`
  return unite ? `${nb1(v)} ${unite}` : nb1(v)
}

/** Recherche tolérante aux accents et à la casse. */
export const normaliser = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Fichier CSV (séparateur point-virgule, lisible par Excel en français), téléchargé dans le navigateur. */
export function telechargerCsv(nom: string, lignes: (string | number | null | undefined)[][]) {
  const cellule = (c: string | number | null | undefined) => {
    const s = c === null || c === undefined ? '' : String(c)
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const contenu = '﻿' + lignes.map((l) => l.map(cellule).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nom
  a.click()
  URL.revokeObjectURL(url)
}
