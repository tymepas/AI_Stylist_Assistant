import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { decisionReport, runAnalysis } from './support/journey'
import { completeScenario } from './support/scenarios'

/**
 * D. Verdict report: what the report shows for each kind of result, in both
 * its available and its unavailable states, and for older result formats.
 *
 * Each test runs one full analysis with a fixture and then reads the report
 * section by section. The steps name the section, so a failure says where.
 */

const RATING_LABELS = ['Occasion fit', 'Formality', 'Style preference match', 'Color harmony', 'Seasonality', 'Style consistency']

function section(page: Page, heading: string): Locator {
  return decisionReport(page).getByRole('region', { name: heading, exact: true })
}

/** The row of one rating in "The six ratings". */
function ratingRow(page: Page, label: string): Locator {
  return section(page, 'The six ratings').getByRole('listitem').filter({ has: page.getByRole('heading', { name: label, exact: true }) })
}

/** Opens "Why this rating" on a row and returns the row. */
async function openEvidence(page: Page, label: string): Promise<Locator> {
  const row = ratingRow(page, label)
  await row.getByText('Why this rating').click()
  return row
}

const consistencyFlags = (page: Page) => decisionReport(page).getByRole('note').filter({ hasText: 'Check this explanation.' })

test('a complete analysis-output/4 result shows every section', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-full'))
  const report = decisionReport(page)

  await test.step('verdict', async () => {
    await expect(report.getByText('Your verdict for Corporate Interview')).toBeVisible()
    await expect(report.getByRole('heading', { level: 2, name: 'Highly Recommended' })).toBeVisible()
    // The one garment photo has a lighting limit, so the positive verdict is qualified (Stage 3B-2).
    await expect(report.getByTestId('verdict-text').locator('p')).toHaveText('The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing.')
    await expect(report.getByRole('img', { name: 'Calculated score 4.9 out of 5, in the Highly Recommended band' })).toBeVisible()
    await expect(report.getByText('Calculated by Verdict from the six ratings below. The AI rates each dimension; it never sets the verdict.')).toBeVisible()
    // Every weighted rating was evaluated with at least medium confidence: no caveat next to the verdict.
    await expect(report.getByRole('note').filter({ hasText: 'Limited evidence' })).toHaveCount(0)
  })

  await test.step('occasion context', async () => {
    const context = section(page, 'Corporate Interview')
    await expect(context).toContainText('Occasion context')
    await expect(context).toContainText('Usually business formal; job interview at a company. What tends to suit: conservative, tidy pieces.')
    await expect(context).toContainText('Expectations vary: Some expect a suit, some less.')
    await expect(context).toContainText('Occasion fit: Excellent')
    await expect(context).toContainText('A general guide to the occasion, not a rule. Your own event may differ.')
  })

  await test.step('observations', async () => {
    const observed = section(page, 'What Verdict AI observed')
    await expect(observed).toContainText('What is visible in your garment photo.')
    const card = observed.getByRole('listitem').filter({ hasText: 'Your garment' })
    await expect(card).toContainText('Blazer')
    await expect(card).toContainText('Suiting')
    await expect(card).toContainText('navy')
    await expect(card).toContainText('white (accent)')
    await expect(card).toContainText('Colour uncertain')
    await expect(card).toContainText('Solid')
    await expect(card.getByText('notched lapel')).toBeVisible()
    await expect(card.getByText('two front buttons')).toBeVisible()
    await expect(card.getByText('structured shoulders')).toBeVisible()
    await expect(card.getByRole('list', { name: 'Photo limitations' }).getByRole('listitem')).toHaveText(['Lighting may affect the colours'])
  })

  await test.step('limitations', async () => {
    const limits = section(page, 'What limited this assessment')
    await expect(limits.getByRole('listitem')).toHaveText(['Lighting may change how colours look in the garment photo.'])
  })

  await test.step('six ratings with explanations and confidence', async () => {
    const ratings = section(page, 'The six ratings')
    await expect(ratings.getByRole('heading', { level: 4 })).toHaveText(RATING_LABELS)

    const occasion = ratingRow(page, 'Occasion fit')
    await expect(occasion).toContainText('30% of the verdict')
    await expect(occasion).toContainText('Excellent')
    await expect(occasion.getByRole('img', { name: 'High confidence' })).toBeVisible()
    await expect(occasion).toContainText('The structured blazer fits what a corporate interview usually expects.')

    await expect(ratingRow(page, 'Formality')).toContainText('25% of the verdict')
    await expect(ratingRow(page, 'Style preference match')).toContainText('20% of the verdict')
    await expect(ratingRow(page, 'Color harmony')).toContainText('15% of the verdict')
    await expect(ratingRow(page, 'Color harmony').getByRole('img', { name: 'Medium confidence' })).toBeVisible()
    await expect(ratingRow(page, 'Seasonality')).toContainText('10% of the verdict')
    await expect(ratingRow(page, 'Seasonality')).toContainText('Good')
    await expect(ratingRow(page, 'Style consistency')).toContainText('Shown for context, not part of the verdict')
    await expect(report.getByText('Conflicts with your stated preference')).toHaveCount(0)
  })

  await test.step('evidence behind a rating', async () => {
    const occasion = await openEvidence(page, 'Occasion fit')
    await expect(occasion.getByText('Enough visible evidence')).toBeVisible()
    await expect(occasion.getByText('blazer', { exact: true })).toBeVisible()
    await expect(occasion.getByText('notched lapel', { exact: true })).toBeVisible()
    await expect(occasion.getByText('Based on: Garment photos, Occasion')).toBeVisible()

    const colour = await openEvidence(page, 'Color harmony')
    await expect(colour.getByText('Partial evidence')).toBeVisible()
    await expect(colour.getByText('colour navy, white (uncertain)')).toBeVisible()
    await expect(colour.getByText('Based on: Your photo, Garment photos')).toBeVisible()
    await expect(colour.getByText('Limited by: lighting may affect the colours (the garment photo)')).toBeVisible()
    await expect(colour.getByText('Missing or unclear: Lighting leaves the exact tone uncertain')).toBeVisible()

    const preference = await openEvidence(page, 'Style preference match')
    await expect(preference.getByText('Based on: Garment photos, Your style preferences, Your Style DNA')).toBeVisible()
  })

  await test.step('one advisory flag (Stage 3B-4a), no outfit notes', async () => {
    // Colour harmony is Excellent while the only photo reports lighting that may affect the colours.
    await expect(consistencyFlags(page)).toHaveCount(1)
    await expect(ratingRow(page, 'Color harmony').getByRole('note')).toHaveText(
      'Check this explanation. It is rated Excellent although the garment photo is limited (lighting may affect the colours), so the details that decide it may not be fully visible. This is a possible evidence limitation, not a correction of the rating. The rating itself is shown as given.'
    )
    await expect(ratingRow(page, 'Color harmony')).toContainText('Excellent')
    await expect(report.getByRole('heading', { name: 'The pieces of the outfit' })).toHaveCount(0)
  })

  await test.step('considerations and basis', async () => {
    await expect(section(page, 'Things to consider').getByRole('listitem')).toHaveText([
      'The garment photo limits this assessment: lighting may affect the colours. Ratings limited by this: color harmony. A clearer, more complete photo would give a firmer answer.',
    ])
    const basis = section(page, 'What this is based on')
    await expect(basis.getByRole('listitem')).toHaveText(['photo', 'garment', 'occasion', 'style preference', 'price', 'material quality', 'brand', 'durability', 'comfort'])
    await expect(basis).toContainText('Verdict cannot see price, material quality, brand, durability or comfort in a photo, so it does not judge them.')
  })
})

test('limited evidence, photo limits and consistency flags are stated next to what they affect', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('single-garment-limited-flagged'))
  const report = decisionReport(page)

  await test.step('verdict with a caveat', async () => {
    await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
    await expect(report.getByRole('img', { name: 'Calculated score 3.9 out of 5, in the Recommended band' })).toBeVisible()
    const caveat = report.getByRole('note').filter({ hasText: 'Limited evidence' })
    await expect(caveat).toContainText('This verdict rests on 3 of 5 weighted dimensions (70% of the weight). Not evaluated: style preference match and seasonality.')
    await expect(caveat).toContainText('Low confidence on color harmony: treat that rating as tentative.')
  })

  await test.step('occasion context', async () => {
    const context = section(page, 'Wedding Guest')
    await expect(context).toContainText('Usually business formal to formal; wedding ceremony. What tends to suit: celebratory, polished pieces.')
    await expect(context).toContainText('Expectations vary: Dress codes, timing, traditions differ.')
    await expect(context).toContainText('Occasion fit: Fair')
  })

  await test.step('uncertain observations', async () => {
    const card = section(page, 'What Verdict AI observed').getByRole('listitem').filter({ hasText: 'Your garment' })
    await expect(card).toContainText('Identification uncertain')
    await expect(card).toContainText('Colour uncertain')
    await expect(card).toContainText('Unclear')
    await expect(card.getByRole('list', { name: 'Photo limitations' }).getByRole('listitem')).toHaveText(['Strong shadows', 'Partly out of frame', 'Blurred'])
  })

  await test.step('limitations', async () => {
    await expect(section(page, 'What limited this assessment').getByRole('listitem')).toHaveText([
      'Strong shadows hide part of the garment photo.',
      'The garment photo cuts off part of the garment.',
      'The garment photo is blurred.',
      'The colour in the garment photo is uncertain.',
      'The pattern in the garment photo is not clearly visible.',
    ])
  })

  await test.step('ratings that could not be evaluated', async () => {
    const seasonality = ratingRow(page, 'Seasonality')
    await expect(seasonality).toContainText('Unable to Evaluate')
    await expect(seasonality.getByRole('img', { name: 'Low confidence' })).toBeVisible()
    await expect(seasonality).toContainText('The photo does not show enough of the garment to judge the season.')

    await openEvidence(page, 'Seasonality')
    await expect(seasonality.getByText('Not enough evidence')).toBeVisible()
    await expect(seasonality.getByText('Missing or unclear: Too little of the garment is visible')).toBeVisible()
  })

  await test.step('evidence missing for one rating only', async () => {
    const preference = ratingRow(page, 'Style preference match')
    await expect(preference.getByText('The evidence behind this rating is not available.')).toBeVisible()
    await expect(preference.getByText('Why this rating')).toHaveCount(0)
    // The other five ratings still have theirs.
    await expect(section(page, 'The six ratings').getByText('Why this rating')).toHaveCount(5)

    const formality = await openEvidence(page, 'Formality')
    await expect(formality.getByText('Limited by: partly out of frame (the garment photo)')).toBeVisible()
  })

  await test.step('consistency flags', async () => {
    await expect(consistencyFlags(page)).toHaveCount(3)
    await expect(ratingRow(page, 'Color harmony').getByRole('note')).toHaveText(
      'Check this explanation. It mentions gold, green, which was not among the colours observed in your photos. The rating itself is shown as given.'
    )
    await expect(ratingRow(page, 'Occasion fit').getByRole('note')).toHaveText(
      'Check this explanation. It refers to interview, not the occasion you chose. The rating itself is shown as given.'
    )
    await expect(ratingRow(page, 'Formality').getByRole('note')).toHaveText(
      'Check this explanation. It is rated with high confidence, although its evidence is only partial. It is rated Excellent although the garment photo is limited (blurred; partly out of frame), so the details that decide it may not be fully visible. This is a possible evidence limitation, not a correction of the rating. The rating itself is shown as given.'
    )
    // A flag never changes the rating it sits next to.
    await expect(ratingRow(page, 'Formality')).toContainText('Excellent')
  })
})

test('views of one garment: each view is described and their differences are stated', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('garment-views-differences'))
  const report = decisionReport(page)

  await expect(report.getByText('Your verdict for Dinner Date · Views of one garment')).toBeVisible()
  const observed = section(page, 'What Verdict AI observed')
  await expect(observed).toContainText('Each view is described on its own, as evidence about one garment.')

  await test.step('how the views differ', async () => {
    const agreement = observed.getByRole('note')
    await expect(agreement).toContainText('It is unclear whether these views show the same garment.')
    await expect(agreement).toContainText('Some details show in one view only.')
    await expect(agreement).toContainText('Colours differ between views, likely because of lighting.')
    await expect(agreement).toContainText('The back view looks darker than the front')
  })

  await test.step('one card per view', async () => {
    const first = observed.getByRole('listitem').filter({ hasText: 'View 1' })
    await expect(first).toContainText('Dress')
    await expect(first.getByText('v neckline')).toBeVisible()
    await expect(first.getByRole('list', { name: 'Photo limitations' })).toHaveCount(0)

    const second = observed.getByRole('listitem').filter({ hasText: 'View 2' })
    await expect(second.getByText('back zip')).toBeVisible()
    await expect(second).toContainText('Colour uncertain')
    await expect(second.getByRole('list', { name: 'Photo limitations' }).getByRole('listitem')).toHaveText(['Lighting may affect the colours', 'Unusual angle'])
  })

  await test.step('limitations name the view', async () => {
    await expect(section(page, 'What limited this assessment').getByRole('listitem')).toHaveText([
      'Lighting may change how colours look in view 2.',
      'View 2 is taken at an unusual angle.',
      'The views may not all show the same garment.',
    ])
  })

  await test.step('evidence names the view it comes from', async () => {
    const colour = await openEvidence(page, 'Color harmony')
    await expect(colour.getByText('View 1: colour red', { exact: true })).toBeVisible()
    await expect(colour.getByText('View 2: colour red (uncertain)', { exact: true })).toBeVisible()
    await expect(colour.getByText('Limited by: lighting may affect the colours (view 2)')).toBeVisible()
    await expect(colour.getByText('Missing or unclear: The two views differ in colour')).toBeVisible()
  })

  // Views are evidence about one garment: there are no per-item outfit notes.
  await expect(report.getByRole('heading', { name: 'The pieces of the outfit' })).toHaveCount(0)
})

test('items of one outfit: each item has a note and says how it affects the ratings', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('outfit-items-contributions'))
  const report = decisionReport(page)

  await expect(report.getByText('Your verdict for Office Work · Items of one outfit')).toBeVisible()
  await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()

  await test.step('one observation card per item', async () => {
    const observed = section(page, 'What Verdict AI observed')
    await expect(observed).toContainText('Each item is described on its own. The verdict is for the outfit as a whole.')
    await expect(observed.getByRole('listitem').filter({ hasText: 'Item 1' })).toContainText('Jacket')
    await expect(observed.getByRole('listitem').filter({ hasText: 'Item 2' })).toContainText('Polo shirt')
    await expect(observed.getByRole('listitem').filter({ hasText: 'Item 3' })).toContainText('Trousers')
  })

  await test.step('outfit item contributions', async () => {
    const pieces = section(page, 'The pieces of the outfit')
    await expect(pieces).toContainText('They are advisory: the verdict above is for the outfit as a whole and is not changed by them.')
    const items = pieces.getByRole('list').first().locator('> li')
    await expect(items).toHaveCount(3)

    const jacket = items.nth(0)
    await expect(jacket).toContainText('Item 1 · Outerwear')
    await expect(jacket).toContainText('Works well')
    await expect(jacket).toContainText('The jacket sets the tone and carries the formality of the outfit.')
    await expect(jacket.getByRole('term')).toHaveText(['Helps', 'Seen'])
    await expect(jacket.getByRole('definition')).toHaveText(['occasion fit, formality', 'jacket; colour navy'])

    const shirt = items.nth(1)
    await expect(shirt).toContainText('Item 2 · Top')
    await expect(shirt).toContainText('Needs attention')
    await expect(shirt.getByRole('term')).toHaveText(['Helps', 'Works against', 'Seen'])
    await expect(shirt.getByRole('definition')).toHaveText(['seasonality', 'style consistency, formality', 'polo shirt; short sleeves'])

    // The third item stated no contribution: that is said, not left blank.
    const trousers = items.nth(2)
    await expect(trousers).toContainText('Item 3 · Bottom')
    await expect(trousers).toContainText('The trousers are a neutral base for the other two items.')
    await expect(trousers.getByText('How this item affects each rating is not available.')).toBeVisible()
    await expect(trousers.getByRole('term')).toHaveCount(0)
  })

  await test.step('the ratings stay those of the whole outfit', async () => {
    await expect(section(page, 'The six ratings').getByRole('heading', { level: 4 })).toHaveText(RATING_LABELS)
    await expect(section(page, 'Things to consider').getByRole('listitem')).toHaveText(['Style consistency: The sporty shirt is at odds with the tailored jacket and trousers.'])
  })
})

test('when every optional block is unavailable, the verdict and ratings still stand and each gap is stated', async ({ page, api }) => {
  await runAnalysis(page, api, completeScenario('outfit-items-optional-blocks-unavailable'))
  const report = decisionReport(page)

  await test.step('verdict and ratings', async () => {
    await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
    await expect(report.getByRole('img', { name: 'Calculated score 3.8 out of 5, in the Recommended band' })).toBeVisible()
    await expect(section(page, 'The six ratings').getByRole('heading', { level: 4 })).toHaveText(RATING_LABELS)
    await expect(ratingRow(page, 'Occasion fit')).toContainText('Relaxed pieces like these suit an unplanned day out.')
    await expect(section(page, 'Casual Outing')).toContainText('Usually casual; everyday, relaxed. What tends to suit: easy, relaxed pieces.')
  })

  await test.step('observations and evidence unavailable', async () => {
    await expect(section(page, 'What Verdict AI observed')).toContainText(
      'A description of what is visible in your garment photos is not available for this analysis. The verdict and the six ratings do not depend on it. The evidence behind each rating is not available either.'
    )
    await expect(report.getByText('Why this rating')).toHaveCount(0)
    await expect(report.getByRole('heading', { name: 'What limited this assessment' })).toHaveCount(0)
    await expect(consistencyFlags(page)).toHaveCount(0)
  })

  await test.step('outfit notes unavailable', async () => {
    await expect(section(page, 'The pieces of the outfit')).toContainText(
      'Notes on the individual items are not available for this analysis. The verdict and the six ratings above cover the outfit as a whole and do not depend on them.'
    )
  })
})

test.describe('older result formats still render', () => {
  test('analysis-output/3: observations and evidence, without occasion context or consistency flags', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('legacy-analysis-output-3'))
    const report = decisionReport(page)

    // The header falls back to the occasion the user chose.
    await expect(report.getByText('Your verdict for Coffee Date')).toBeVisible()
    await expect(report.getByRole('heading', { level: 2, name: 'Recommended', exact: true })).toBeVisible()
    await expect(report.getByRole('img', { name: 'Calculated score 4.0 out of 5, in the Recommended band' })).toBeVisible()

    await expect(section(page, 'What Verdict AI observed').getByRole('listitem').filter({ hasText: 'Your garment' })).toContainText('Jumper')
    await expect(section(page, 'The six ratings').getByText('Why this rating')).toHaveCount(6)

    await expect(report.getByText('Occasion context')).toHaveCount(0)
    await expect(report.getByRole('heading', { name: 'What limited this assessment' })).toHaveCount(0)
    await expect(consistencyFlags(page)).toHaveCount(0)
  })

  test('analysis-output/1: ratings, verdict and Shopping Advisor only', async ({ page, api }) => {
    await runAnalysis(page, api, completeScenario('legacy-analysis-output-1'))
    const report = decisionReport(page)

    await expect(report.getByText('Your verdict for Wedding Guest')).toBeVisible()
    await expect(report.getByRole('heading', { level: 2, name: 'Not Recommended' })).toBeVisible()
    await expect(report.getByText('Consider choosing a different garment for this occasion.')).toBeVisible()
    await expect(report.getByRole('img', { name: 'Calculated score 2.1 out of 5, in the Not Recommended band' })).toBeVisible()

    await expect(section(page, 'The six ratings').getByRole('heading', { level: 4 })).toHaveText(RATING_LABELS)
    await expect(ratingRow(page, 'Formality')).toContainText('This reads as casual streetwear, well below what the occasion calls for.')
    await expect(ratingRow(page, 'Style preference match').getByText('Conflicts with your stated preference')).toBeVisible()
    await expect(section(page, 'Things to consider').getByRole('listitem')).toHaveCount(6)

    // Sections that did not exist yet are left out entirely: no empty headings, no "unavailable" notes.
    await expect(report.getByRole('heading', { name: 'What Verdict AI observed' })).toHaveCount(0)
    await expect(report.getByText('Occasion context')).toHaveCount(0)
    await expect(report.getByText('Why this rating')).toHaveCount(0)
    await expect(report.getByText('The evidence behind this rating is not available.')).toHaveCount(0)
    await expect(report.getByRole('heading', { name: 'The pieces of the outfit' })).toHaveCount(0)

    await expect(section(page, 'Shopping Advisor').getByRole('heading', { level: 4, name: 'Tailored evening blazer' })).toBeVisible()
  })
})
