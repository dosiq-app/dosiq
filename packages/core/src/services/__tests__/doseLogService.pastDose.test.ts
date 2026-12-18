import { describe, it, expect, afterEach, vi } from 'vitest'

vi.mock('../../repositories/createDoseInstanceRepository.js', () => ({
  createDoseInstanceRepository: () => ({ findAnchorInstance: vi.fn(), getById: vi.fn() }),
}))

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@dosiq/shared-data'
import { createDoseLogService } from '../doseLogService'

const asClient = (c: unknown) => c as SupabaseClient<Database>
const getUserId = async () => 'user-123'

afterEach(() => vi.clearAllMocks())

describe('registerPastDose — RPC sem estoque, só dono + ocorrência', () => {
  it('chama register_past_dose_atomic e devolve o log', async () => {
    const client = { rpc: vi.fn(async () => ({ data: { id: 'log-1' }, error: null })) }
    const service = createDoseLogService({ client: asClient(client), getUserId })
    expect(await service.registerPastDose('inst-1')).toEqual({ id: 'log-1' })
    expect(client.rpc).toHaveBeenCalledWith('register_past_dose_atomic', { p_user_id: 'user-123', p_dose_instance_id: 'inst-1' })
  })

  it('propaga o erro do banco', async () => {
    const client = { rpc: vi.fn(async () => ({ data: null, error: { code: 'P0001', message: 'Ocorrência já registrada ou indisponível' } })) }
    const service = createDoseLogService({ client: asClient(client), getUserId })
    await expect(service.registerPastDose('inst-1')).rejects.toMatchObject({ code: 'P0001' })
  })

  it('sem ocorrência não chama o banco', async () => {
    const client = { rpc: vi.fn() }
    const service = createDoseLogService({ client: asClient(client), getUserId })
    await expect(service.registerPastDose('')).rejects.toThrow('ocorrência obrigatória')
    expect(client.rpc).not.toHaveBeenCalled()
  })
})
