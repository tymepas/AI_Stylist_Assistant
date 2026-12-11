/**
 * The text size of an analysis request, measured the same way at runtime and in
 * the budget tests (tests/helpers/promptBudget.ts).
 *
 * The spend reservation assumes at most `maxTextInputTokens` text tokens per
 * call. A token covers at least one UTF-8 byte, so the byte length of the text
 * the request carries bounds its text tokens. Images are not text: each one has
 * its own bound (`maxImageInputTokens`), so an image part, and its base64 data,
 * is never counted here.
 */

import { utf8ByteLength } from '@/lib/services/requestLimits'
import type { InputContentPart } from './responsesClient'

/** Bytes kept free for message framing and anything else the measurement does not see. */
export const PROMPT_FRAMING_ALLOWANCE_BYTES = 200

/** Instructions, every text part of the user message, and the framing allowance, in UTF-8 bytes. */
export function analysisTextBytes(instructions: string, content: readonly InputContentPart[]): number {
  let bytes = utf8ByteLength(instructions) + PROMPT_FRAMING_ALLOWANCE_BYTES
  for (const part of content) {
    if (part.type === 'input_text') bytes += utf8ByteLength(part.text)
  }
  return bytes
}

/** True when the request text fits the bound the reservation was computed from. Equal to the bound fits. */
export function fitsTextBound(instructions: string, content: readonly InputContentPart[], maxTextInputTokens: number): boolean {
  return analysisTextBytes(instructions, content) <= maxTextInputTokens
}
