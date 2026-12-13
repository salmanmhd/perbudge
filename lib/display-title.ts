/**
 * What a transaction is called on screen. Bank text ("UPIOUT/6031../x@ybl/..")
 * says little, so the name stands in for it. Nothing stored changes, and words
 * the user typed are always shown as they are.
 */
const BANK_TEXT = /^(upi\s*(in|out)?|imps|neft|rtgs|ach|nach|pos|atm)\b\s*[/:-]|^[^\s/]*(\/[^/]*){3,}/i;

export const isBankText = (text: string) => BANK_TEXT.test(text.trim());

export function displayTitle(description: string | undefined, counterparty: string | undefined): string {
  const text = description?.trim() ?? "";
  const name = counterparty?.trim() ?? "";
  return name && (!text || isBankText(text)) ? name : text;
}
