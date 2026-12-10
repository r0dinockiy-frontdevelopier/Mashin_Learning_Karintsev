export type PetProduct = {
  id: string
  title: string
  text: string
  brand: string
  category: string
  animal: string
  flavor: string
  amount: number | null
  unit: string
  pack: number
  size: string
  color: string
  variant: string
  gtin: string
  price: number | null
  url: string
}
export type PetCatalog = { name: string; products: PetProduct[]; warnings: string[] }
export type PetCandidate = { rightId: string; rightTitle: string; score: number; price: number | null; reasons: string[] }
export type PetMatchRow = {
  leftId: string
  leftTitle: string
  leftPrice: number | null
  rightId: string
  rightTitle: string
  rightPrice: number | null
  score: number
  status: 'match' | 'review' | 'unmatched' | 'accepted' | 'rejected'
  reasons: string[]
  candidates: PetCandidate[]
}
export type PetMatchResult = {
  rows: PetMatchRow[]
  summary: { match: number; review: number; unmatched: number }
  modelVersion: string
  threshold: number
}
export type PetSession = { version: 1; left: PetCatalog | null; right: PetCatalog | null; result: PetMatchResult | null }
