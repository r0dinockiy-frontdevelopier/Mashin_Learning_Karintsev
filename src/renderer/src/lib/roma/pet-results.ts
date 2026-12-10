import type { PetMatchRow } from '../../../../shared/pet-matching'

export type PetResultFilter = 'all' | PetMatchRow['status']

export function getPetResultPage(
  rows: PetMatchRow[],
  filter: PetResultFilter,
  query: string,
  requestedPage: number,
  pageSize = 20
) {
  const search = query.trim().toLocaleLowerCase()
  const filtered = rows.filter((row) => {
    const matchesStatus =
      filter === 'all' ||
      row.status === filter ||
      (filter === 'match' && row.status === 'accepted') ||
      (filter === 'unmatched' && row.status === 'rejected')
    return (
      matchesStatus &&
      `${row.leftTitle} ${row.rightTitle} ${row.leftId} ${row.rightId}`
        .toLocaleLowerCase()
        .includes(search)
    )
  })
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.max(1, Math.min(requestedPage, pages))
  const offset = (page - 1) * pageSize
  return {
    rows: filtered.slice(offset, offset + pageSize),
    total: filtered.length,
    page,
    pages,
    start: filtered.length ? offset + 1 : 0,
    end: Math.min(offset + pageSize, filtered.length)
  }
}
