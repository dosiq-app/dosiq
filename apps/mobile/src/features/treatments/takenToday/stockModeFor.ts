// Como registrar o "já tomei hoje" diante do estoque.
import { stockService } from '@stock/services/stockService'
import type { StockMode } from '@treatments/services/takenTodayService'
import type { AskTakenTodayArgs } from './takenTodayContext'

/**
 * Como registrar: saldo lançado DEPOIS da dose (onboarding; remédio novo sem saldo) → sem consumir.
 * Saldo já em uso → consome; tratamento existente sem saldo → nem pergunta (o registro falharia).
 */
export async function stockModeFor(args: AskTakenTodayArgs, stockTracking: boolean): Promise<StockMode | null> {
  if (args.entryPoint === 'onboarding') return 'pre_stock'
  if (!stockTracking) return 'consume'
  const medicineId = args.protocol?.medicine_id
  let balance = 0
  try {
    balance = medicineId ? Number((await stockService.getStockSummary(medicineId))?.total_quantity ?? 0) : 0
  } catch {
    return null
  }
  if (balance > 0) return 'consume'
  return args.newTreatment ? 'pre_stock' : null
}
