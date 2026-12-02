/**
 * Tailwind only generates classes it finds written out in the files it scans.
 * The verdict tones (lib/constants/verdictTones.ts) compose class names such as
 * `bg-verdict-high` in lib/, so lib/ must be scanned. Without it, meters and
 * score bars silently lose their colour whenever no component happens to spell
 * the same class literally.
 */

import path from 'node:path'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const config = require(path.join(__dirname, '..', '..', 'tailwind.config.js')) as { content: string[] }

describe('Tailwind content', () => {
  it('scans lib/, where the verdict tone classes are composed', () => {
    expect(config.content).toEqual(expect.arrayContaining(['./lib/**/*.{js,jsx,ts,tsx}']))
  })
})
