import { logEvent } from '@platform/analytics/productAnalytics'
import { EVENTS, SURFACES, type TimezoneChoice, type TimezoneEntryPoint } from '@platform/analytics/analyticsEvents'

/** `timezone_choice_made` — só a escolha e onde; nunca fuso nem cidade (quase localização). */
export function logTimezoneChoice(choice: TimezoneChoice, entryPoint: TimezoneEntryPoint): void {
  void logEvent(EVENTS.TIMEZONE_CHOICE_MADE, { surface: SURFACES.MOBILE, choice, entry_point: entryPoint })
}
