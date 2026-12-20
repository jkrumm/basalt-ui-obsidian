/** What to show for a rejected host call. */
export function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
