import type { Person } from '@juben/contract'

export const Avatar = ({ person }: { person: Pick<Person, 'name' | 'color'> }) => (
  <span
    title={person.name}
    style={{ background: person.color }}
    className="grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold text-white"
  >
    {person.name.slice(0, 1)}
  </span>
)
