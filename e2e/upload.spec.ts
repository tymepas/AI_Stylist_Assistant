import { expect, test } from './support/test'
import {
  DAMAGED_JPEG,
  EMPTY_FILE,
  GARMENT_PHOTOS,
  GIF_IMAGE,
  HEIC_IMAGE,
  PERSON_PHOTO,
  TEXT_FILE,
  TEXT_NAMED_AS_PNG,
  oversizedPhoto,
  type InMemoryFile,
} from './support/files'
import {
  PERSONAL_PHOTO_LABEL,
  STEP_HEADING,
  addPhoto,
  chooseGarmentMode,
  continueTo,
  garmentModeOption,
  openAnalysis,
  photoSlot,
  uploadError,
} from './support/journey'
import type { Page } from '@playwright/test'
import type { GarmentMode } from '@/lib/constants/garmentModes'

/**
 * B. Image upload: choosing, previewing, refusing, replacing and removing
 * photos. Everything here happens in the browser. Photos are prepared on the
 * device and nothing is sent, so no test in this file registers an API mock;
 * if a request were made, the network policy would fail the test.
 */

const GARMENT_STEP: Record<GarmentMode, string> = {
  single: 'Add the garment',
  same_garment_views: 'Add views of the garment',
  outfit_items: 'Add the outfit items',
}

/** Opens the page, adds a personal photo and moves to the garment step in the given mode. */
async function openGarmentStep(page: Page, mode: GarmentMode): Promise<void> {
  await openAnalysis(page)
  await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
  await continueTo(page, STEP_HEADING.mode)
  await chooseGarmentMode(page, mode)
  await continueTo(page, GARMENT_STEP[mode])
}

test.describe('a valid photo', () => {
  test('personal photo chosen with the gallery button is prepared and previewed', async ({ page }) => {
    await openAnalysis(page)
    const slot = photoSlot(page, PERSONAL_PHOTO_LABEL)
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()

    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose from gallery' }).click()
    await (await chooser).setFiles(PERSON_PHOTO)

    await expect(slot.preview).toBeVisible()
    // The preview is a real, decoded image, not a broken placeholder.
    await expect.poll(() => slot.preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await expect(page.getByText('person.jpg', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
  })

  test('garment photos are accepted as PNG, WEBP and JPEG, and each is re-encoded as a JPEG', async ({ page }) => {
    await openGarmentStep(page, 'outfit_items')

    await addPhoto(page, 'Outfit item 1', GARMENT_PHOTOS[0])
    await addPhoto(page, 'Outfit item 2', GARMENT_PHOTOS[1])
    await addPhoto(page, 'Outfit item 3', GARMENT_PHOTOS[2])

    // The prepared file keeps the base name and always ends in .jpg.
    await expect(page.getByText('garment-jacket.jpg', { exact: true })).toBeVisible()
    await expect(page.getByText('garment-shirt.jpg', { exact: true })).toBeVisible()
    await expect(page.getByText('garment-trousers.jpg', { exact: true })).toBeVisible()
    await expect(page.getByText('3 of 3 photos added')).toBeVisible()
  })

  test('the camera button is offered only on touch devices', async ({ page }) => {
    await openAnalysis(page)
    // A desktop pointer gets the file picker and drag and drop. See mobile.spec.ts for the phone.
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeHidden()
    await expect(page.getByText('or drag and drop a photo here')).toBeVisible()
    await expect(photoSlot(page, PERSONAL_PHOTO_LABEL).cameraInput).toHaveAttribute('capture', 'user')
  })
})

test.describe('a file that cannot be used', () => {
  const REFUSED: Array<{ title: string; file: string | InMemoryFile; message: string }> = [
    { title: 'a text file', file: TEXT_FILE, message: 'Please choose a JPEG, PNG or WEBP photo.' },
    { title: 'text with an image name and type', file: TEXT_NAMED_AS_PNG, message: 'Please choose a JPEG, PNG or WEBP photo.' },
    { title: 'a GIF', file: GIF_IMAGE, message: 'Please choose a JPEG, PNG or WEBP photo.' },
    { title: 'a HEIC photo', file: HEIC_IMAGE, message: 'HEIC and HEIF photos are not supported yet. Please choose a JPEG, PNG or WEBP photo, or take a new one with the camera button.' },
    { title: 'a damaged JPEG', file: DAMAGED_JPEG, message: 'This photo could not be read. It may be damaged or in an unsupported format. Please choose a different photo.' },
    { title: 'an empty file', file: EMPTY_FILE, message: 'That file appears to be empty. Please choose a different photo.' },
  ]

  for (const { title, file, message } of REFUSED) {
    test(`${title} is refused with a reason and nothing is kept`, async ({ page }) => {
      await openAnalysis(page)
      const slot = photoSlot(page, PERSONAL_PHOTO_LABEL)

      await slot.galleryInput.setInputFiles(file)

      await expect(uploadError(page, message)).toBeVisible()
      await expect(slot.preview).toBeHidden()
      await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
    })
  }

  test('a photo over 25 MB is refused, and a smaller one is then accepted', async ({ page }) => {
    await openAnalysis(page)
    const slot = photoSlot(page, PERSONAL_PHOTO_LABEL)
    const tooLarge = 'That photo is too large to prepare on this device. Please choose one under 25MB.'

    await slot.galleryInput.setInputFiles(oversizedPhoto())
    await expect(uploadError(page, tooLarge)).toBeVisible()
    await expect(slot.preview).toBeHidden()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()

    await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
    await expect(uploadError(page, tooLarge)).toBeHidden()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
  })

  test('a refused replacement in a multi-photo slot keeps the photo that was there', async ({ page }) => {
    await openGarmentStep(page, 'same_garment_views')
    await addPhoto(page, 'Garment view 1', GARMENT_PHOTOS[0])

    await photoSlot(page, 'Garment view 1').galleryInput.setInputFiles(TEXT_FILE)

    await expect(uploadError(page, 'Please choose a JPEG, PNG or WEBP photo. Your current photo was kept.')).toBeVisible()
    await expect(photoSlot(page, 'Garment view 1').preview).toBeVisible()
    await expect(page.getByText('1 of 3 photos added')).toBeVisible()
  })
})

test.describe('how many garment photos', () => {
  test('one garment photo: exactly one slot', async ({ page }) => {
    await openGarmentStep(page, 'single')

    await expect(page.getByLabel(/^Choose a photo for/)).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()

    await addPhoto(page, 'Clothing Image', GARMENT_PHOTOS[0])
    await expect(page.getByLabel(/^Choose a photo for/)).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
  })

  test('several photos: at least two are needed and at most three are offered', async ({ page }) => {
    await openGarmentStep(page, 'same_garment_views')
    const continueButton = page.getByRole('button', { name: 'Continue' })
    const tooFew = page.getByRole('status').filter({ hasText: 'Add at least two views of the garment, or switch to a single garment photo.' })

    await expect(page.getByText('0 of 3 photos added')).toBeVisible()
    await expect(tooFew).toBeVisible()
    await expect(continueButton).toBeDisabled()

    await addPhoto(page, 'Garment view 1', GARMENT_PHOTOS[0])
    await expect(page.getByText('1 of 3 photos added')).toBeVisible()
    await expect(tooFew).toBeVisible()
    await expect(continueButton).toBeDisabled()

    await addPhoto(page, 'Garment view 2', GARMENT_PHOTOS[1])
    await expect(page.getByText('2 of 3 photos added')).toBeVisible()
    await expect(tooFew).toBeHidden()
    await expect(continueButton).toBeEnabled()

    await addPhoto(page, 'Garment view 3', GARMENT_PHOTOS[2])
    await expect(page.getByText('3 of 3 photos added')).toBeVisible()
    await expect(continueButton).toBeEnabled()
    // Three is the limit: no fourth slot is offered.
    await expect(page.getByLabel(/^Choose a photo for/)).toHaveCount(3)
    await expect(page.getByLabel('Choose a photo for Garment view 4')).toHaveCount(0)
  })

  test('the same photo cannot be added twice', async ({ page }) => {
    await openGarmentStep(page, 'outfit_items')
    await addPhoto(page, 'Outfit item 1', GARMENT_PHOTOS[0])

    await photoSlot(page, 'Outfit item 2').galleryInput.setInputFiles(GARMENT_PHOTOS[0])

    await expect(uploadError(page, 'This is the same photo as outfit item 1. Please choose a different photo.')).toBeVisible()
    await expect(photoSlot(page, 'Outfit item 2').preview).toBeHidden()
    await expect(page.getByText('1 of 3 photos added')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  test('switching to one garment photo asks before removing the others', async ({ page }) => {
    await openGarmentStep(page, 'outfit_items')
    await addPhoto(page, 'Outfit item 1', GARMENT_PHOTOS[0])
    await addPhoto(page, 'Outfit item 2', GARMENT_PHOTOS[1])

    await page.getByRole('button', { name: 'Change' }).click()
    await expect(page.getByRole('heading', { name: STEP_HEADING.mode })).toBeVisible()
    await garmentModeOption(page, 'single').click()

    const confirmation = page.getByRole('alertdialog', { name: 'Remove garment photos' })
    await expect(confirmation).toContainText('You have 2 garment photos. One garment photo keeps only the first one and removes the other 1.')
    // Nothing changes until the user confirms.
    await expect(garmentModeOption(page, 'outfit_items')).toBeChecked()

    await confirmation.getByRole('button', { name: 'Switch and remove 1' }).click()
    await expect(garmentModeOption(page, 'single')).toBeChecked()
    await continueTo(page, GARMENT_STEP.single)
    await expect(photoSlot(page, 'Clothing Image').preview).toBeVisible()
    await expect(page.getByText('garment-jacket.jpg', { exact: true })).toBeVisible()
  })
})

test.describe('removing and replacing', () => {
  test('a personal photo can be removed', async ({ page }) => {
    await openAnalysis(page)
    const slot = photoSlot(page, PERSONAL_PHOTO_LABEL)
    await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)

    await slot.removeButton.click()

    await expect(slot.preview).toBeHidden()
    await expect(page.getByRole('button', { name: 'Choose from gallery' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  test('a photo can be replaced with "Choose another"', async ({ page }) => {
    await openAnalysis(page)
    await addPhoto(page, PERSONAL_PHOTO_LABEL, PERSON_PHOTO)
    await expect(page.getByText('person.jpg', { exact: true })).toBeVisible()

    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose another' }).click()
    await (await chooser).setFiles(GARMENT_PHOTOS[2])

    await expect(page.getByText('garment-trousers.jpg', { exact: true })).toBeVisible()
    await expect(page.getByText('person.jpg', { exact: true })).toBeHidden()
    await expect(photoSlot(page, PERSONAL_PHOTO_LABEL).preview).toBeVisible()
  })

  test('removing one of several garment photos keeps the others and frees a slot', async ({ page }) => {
    await openGarmentStep(page, 'same_garment_views')
    await addPhoto(page, 'Garment view 1', GARMENT_PHOTOS[0])
    await addPhoto(page, 'Garment view 2', GARMENT_PHOTOS[1])
    await addPhoto(page, 'Garment view 3', GARMENT_PHOTOS[2])

    await photoSlot(page, 'Garment view 1').removeButton.click()

    await expect(page.getByText('2 of 3 photos added')).toBeVisible()
    await expect(page.getByText('garment-jacket.jpg', { exact: true })).toBeHidden()
    await expect(page.getByText('garment-shirt.jpg', { exact: true })).toBeVisible()
    await expect(page.getByText('garment-trousers.jpg', { exact: true })).toBeVisible()
    // The third slot is empty again and can take another photo.
    await expect(photoSlot(page, 'Garment view 3').preview).toBeHidden()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
  })

  test('garment photos can be reordered', async ({ page }) => {
    await openGarmentStep(page, 'outfit_items')
    await addPhoto(page, 'Outfit item 1', GARMENT_PHOTOS[0])
    await addPhoto(page, 'Outfit item 2', GARMENT_PHOTOS[1])
    // The slots carry test ids; the file name under a preview has no other handle that says which slot it is in.
    await expect(page.getByTestId('garment-slot-1')).toContainText('garment-jacket.jpg')
    await expect(page.getByTestId('garment-slot-2')).toContainText('garment-shirt.jpg')
    await expect(page.getByRole('button', { name: 'Move Outfit item 1 earlier' })).toBeDisabled()

    await page.getByRole('button', { name: 'Move Outfit item 2 earlier' }).click()

    await expect(page.getByTestId('garment-slot-1')).toContainText('garment-shirt.jpg')
    await expect(page.getByTestId('garment-slot-2')).toContainText('garment-jacket.jpg')
  })
})
