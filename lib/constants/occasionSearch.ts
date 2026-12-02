import { OCCASION_GROUPS, OCCASION_OPTIONS, type OccasionGroup } from '@/lib/constants/options'

/**
 * Search help for the occasion picker. USER INTERFACE ONLY.
 *
 * The 32 canonical occasion labels in lib/constants/options.ts are what the
 * API accepts and what each occasion profile is written for. Nothing here adds
 * an occasion, renames one or changes what is sent: a search term only helps a
 * person find an existing label.
 *
 * A term is listed for a label only when it names the SAME occasion in other
 * words (for example "shaadi" for a wedding a guest attends). Culturally
 * distinct events with their own dress expectations, such as a sangeet, a
 * haldi or Diwali, are deliberately NOT mapped onto a nearby label: Verdict
 * has no profile for them, so the picker says that plainly instead of
 * pretending the analysis understands them. Adding them is a separate change
 * to the occasion catalogue: new profiles, schema and prompt-budget review.
 */

export const OCCASION_SEARCH_TERMS: Readonly<Record<string, readonly string[]>> = {
  'Office Work': ['office', 'work', 'workplace', 'job', 'daily office', 'workday'],
  'Client Meeting': ['client', 'meeting'],
  'Client Presentation': ['presentation', 'pitch', 'client'],
  'Corporate Interview': ['interview', 'job interview', 'placement interview', 'campus placement'],
  'Startup Interview': ['interview', 'job interview', 'startup'],
  'Networking Event': ['networking', 'meetup', 'mixer'],
  'Business Lunch': ['lunch', 'work lunch', 'team lunch'],
  'Business Casual': ['smart casual', 'office casual', 'friday'],
  Conference: ['seminar', 'summit', 'convention'],
  'Coffee Date': ['coffee', 'cafe', 'date'],
  'Dinner Date': ['dinner', 'date', 'restaurant'],
  'First Date': ['date', 'first meeting'],
  'Birthday Party': ['birthday', 'bday'],
  'Night Out': ['club', 'clubbing', 'bar', 'night'],
  'House Party': ['party', 'get together', 'get-together'],
  'Cocktail Party': ['cocktail', 'party'],
  'Wedding Guest': ['wedding', 'shaadi', 'marriage', 'wedding ceremony', 'vivah', 'nikah', 'church wedding'],
  'Wedding Reception': ['reception', 'wedding', 'shaadi reception', 'marriage reception'],
  'Formal Dinner': ['formal', 'dinner', 'gala dinner'],
  'Black Tie Event': ['black tie', 'gala', 'tuxedo'],
  'Award Ceremony': ['award', 'awards', 'ceremony', 'convocation', 'graduation'],
  'Casual Outing': ['outing', 'hangout', 'day out', 'mall'],
  Shopping: ['shopping', 'market', 'errands'],
  College: ['college', 'university', 'campus', 'class', 'lecture', 'uni'],
  Weekend: ['weekend', 'sunday', 'saturday', 'brunch'],
  Travel: ['travel', 'trip', 'flight', 'train', 'airport', 'journey'],
  Vacation: ['vacation', 'holiday', 'getaway'],
  'Outdoor Event': ['outdoor', 'picnic', 'festival', 'fair', 'garden'],
  'Summer Event': ['summer', 'hot weather'],
  'Winter Event': ['winter', 'cold weather'],
  Beach: ['beach', 'seaside', 'coast', 'pool'],
  'Rainy Day': ['rain', 'rainy', 'monsoon'],
}

/**
 * Quick choices shown beside the picker: common occasions, including the ones
 * people in India most often search for. They are ordinary canonical labels.
 */
export const QUICK_OCCASIONS: readonly string[] = ['Office Work', 'College', 'Wedding Guest', 'Wedding Reception', 'Corporate Interview', 'Dinner Date']

/**
 * Events people may search for that have no occasion profile yet. A match is
 * explained, never silently mapped. Spread across regions, religions and
 * traditions on purpose; this is a list of honest "not yet" answers, not a
 * catalogue.
 */
export const NOT_YET_SUPPORTED: ReadonlyArray<{ name: string; terms: readonly string[] }> = [
  { name: 'Sangeet', terms: ['sangeet'] },
  { name: 'Mehendi', terms: ['mehendi', 'mehndi', 'henna'] },
  { name: 'Haldi', terms: ['haldi'] },
  { name: 'Engagement', terms: ['engagement', 'roka', 'sagai', 'ring ceremony'] },
  { name: 'Diwali', terms: ['diwali', 'deepavali'] },
  { name: 'Holi', terms: ['holi'] },
  { name: 'Navratri or Garba', terms: ['navratri', 'garba', 'dandiya'] },
  { name: 'Durga Puja', terms: ['durga puja', 'pujo'] },
  { name: 'Puja or religious ceremony', terms: ['puja', 'pooja', 'havan', 'temple', 'gurdwara', 'church service', 'mosque'] },
  { name: 'Eid', terms: ['eid'] },
  { name: 'Christmas', terms: ['christmas', 'xmas'] },
  { name: 'Onam', terms: ['onam'] },
  { name: 'Pongal', terms: ['pongal', 'sankranti'] },
  { name: 'Lohri', terms: ['lohri'] },
  { name: 'Baby shower', terms: ['baby shower', 'godh bharai', 'seemantham'] },
  { name: 'Funeral or memorial', terms: ['funeral', 'memorial', 'prayer meet'] },
]

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Whether a canonical label matches a search. Every word of the search must
 * start a word of the label or of one of its search terms, so "wed gu" finds
 * "Wedding Guest" and "int" finds both interviews. No fuzzy matching: a
 * search for an unsupported event must not land on a random label.
 */
export function occasionMatches(label: string, search: string): boolean {
  const query = normalizeSearch(search)
  if (!query) return true
  const haystacks = [label, ...(OCCASION_SEARCH_TERMS[label] ?? [])].map(normalizeSearch)
  const queryWords = query.split(' ')
  // The whole query as a phrase inside the label or a term.
  if (haystacks.some((text) => text.includes(query))) return true
  const words = new Set(haystacks.flatMap((text) => text.split(' ')))
  return queryWords.every((word) => [...words].some((candidate) => candidate.startsWith(word)))
}

/** The groups and labels that match a search, in catalogue order. Groups with no match are left out. */
export function filterOccasionGroups(search: string, groups: readonly OccasionGroup[] = OCCASION_GROUPS): OccasionGroup[] {
  return groups
    .map((group) => ({ label: group.label, options: group.options.filter((option) => occasionMatches(option, search)) }))
    .filter((group) => group.options.length > 0)
}

/**
 * The unsupported event a search names, if any, so the picker can say it is
 * not available yet. The picker shows it only when no canonical occasion
 * matches: "church" finds Wedding Guest (church wedding) and needs no note.
 */
export function unsupportedOccasionFor(search: string): string | null {
  const query = normalizeSearch(search)
  if (query.length < 3) return null
  const queryWords = ` ${query} `
  // Whole words only, so "holiday" never reads as "holi"; a prefix of four letters or more counts while a term is still being typed.
  const hit = NOT_YET_SUPPORTED.find((entry) =>
    entry.terms.some((term) => {
      const normalized = normalizeSearch(term)
      return queryWords.includes(` ${normalized} `) || (query.length >= 4 && normalized.startsWith(query))
    })
  )
  return hit ? hit.name : null
}

export function isCanonicalOccasion(value: string): boolean {
  return OCCASION_OPTIONS.includes(value)
}

export function groupOfOccasion(value: string): string | null {
  return OCCASION_GROUPS.find((group) => group.options.includes(value))?.label ?? null
}
