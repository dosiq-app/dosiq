import { registerTakenToday } from '../takenTodayService'

const mockUpsertMany = jest.fn()
const mockFind = jest.fn()
const mockDeletePending = jest.fn()
const mockRegisterDose = jest.fn()
const mockRegisterPastDose = jest.fn()

// Só a fronteira de I/O (o repositório) é trocada; o resto do core segue real.
jest.mock('@dosiq/core', () => ({
  ...jest.requireActual('@dosiq/core'),
  createDoseInstanceRepository: () => ({ upsertMany: mockUpsertMany, findByProtocolAt: mockFind, deletePendingByIds: mockDeletePending }),
}))
jest.mock('@platform/supabase/nativeSupabaseClient', () => ({ supabase: {} }))
jest.mock('@dose/services/doseService', () => ({
  registerDose: (...a: unknown[]) => mockRegisterDose(...a),
  registerPastDose: (...a: unknown[]) => mockRegisterPastDose(...a),
}))

const inst = (hh: string) => ({
  protocol_id: 'p1', medicine_id: 'm1', scheduled_for: `2026-12-16T${hh}:00:00.000Z`, expected_dose: 1, status: 'pending' as const, tolerance_minutes: 60, early_window_minutes: 60, critical_alarm: false,
})
const consume = (entryPoint: string) => ({ entryPoint, stockMode: 'consume' as const })
const preStock = (entryPoint: string) => ({ entryPoint, stockMode: 'pre_stock' as const })

describe('registerTakenToday', () => {
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers() })

  it('lista vazia ⇒ nada gravado', async () => {
    expect(await registerTakenToday([], preStock('onboarding'))).toEqual({ registered: 0, failed: 0 })
    expect(mockUpsertMany).not.toHaveBeenCalled()
  })

  it('consume: insere, registra pelo caminho de tomada com instanceId, dose e remédio da linha', async () => {
    mockUpsertMany.mockResolvedValue([{ id: 'i1', scheduled_for: '2026-12-16T11:00:00+00:00', medicine_id: 'm-snap', expected_dose: 2 }])
    mockRegisterDose.mockResolvedValue({ success: true })
    const out = await registerTakenToday([inst('11')], consume('treatment_form'))
    expect(out).toEqual({ registered: 1, failed: 0 })
    expect(mockFind).not.toHaveBeenCalled()
    expect(mockRegisterPastDose).not.toHaveBeenCalled()
    expect(mockRegisterDose).toHaveBeenCalledWith(
      { protocol_id: 'p1', medicine_id: 'm-snap', taken_at: '2026-12-16T11:00:00.000Z', quantity_taken: 2 },
      { instanceId: 'i1', surface: 'mobile', entryPoint: 'treatment_form' },
    )
  })

  it('pre_stock: registra pela RPC sem estoque, só com a ocorrência', async () => {
    mockUpsertMany.mockResolvedValue([{ id: 'i1', scheduled_for: '2026-12-16T11:00:00+00:00', medicine_id: 'm1', expected_dose: 1 }])
    mockRegisterPastDose.mockResolvedValue({ success: true })
    expect(await registerTakenToday([inst('11')], preStock('onboarding'))).toEqual({ registered: 1, failed: 0 })
    expect(mockRegisterDose).not.toHaveBeenCalled()
    expect(mockRegisterPastDose).toHaveBeenCalledWith('i1', { surface: 'mobile', entryPoint: 'onboarding' })
    expect(mockDeletePending).not.toHaveBeenCalled()
  })

  it('ocorrência já existente (upsert ignora) vem pela busca', async () => {
    mockUpsertMany.mockResolvedValue([])
    mockFind.mockResolvedValue([{ id: 'old', scheduled_for: '2026-12-16T11:00:00+00:00', medicine_id: 'm1', expected_dose: 1 }])
    mockRegisterDose.mockResolvedValue({ success: true })
    expect(await registerTakenToday([inst('11')], consume('onboarding'))).toEqual({ registered: 1, failed: 0 })
    expect(mockFind).toHaveBeenCalledWith('p1', ['2026-12-16T11:00:00.000Z'])
    expect(mockRegisterDose.mock.calls[0][1].instanceId).toBe('old')
  })

  it('registro recusado: desfaz SÓ a ocorrência que esta chamada criou; a preexistente fica', async () => {
    mockUpsertMany.mockResolvedValue([{ id: 'new', scheduled_for: '2026-12-16T20:00:00Z', medicine_id: 'm1', expected_dose: 1 }])
    mockFind.mockResolvedValue([{ id: 'old', scheduled_for: '2026-12-16T11:00:00Z', medicine_id: 'm1', expected_dose: 1, status: 'pending' }])
    mockRegisterDose.mockResolvedValue({ success: false })
    expect(await registerTakenToday([inst('11'), inst('20')], consume('treatment_form'))).toEqual({ registered: 0, failed: 2 })
    expect(mockDeletePending).toHaveBeenCalledWith(['new'])
  })

  it('linha não encontrada conta como falha e segue as demais', async () => {
    mockUpsertMany.mockResolvedValue([{ id: 'i2', scheduled_for: '2026-12-16T20:00:00Z', medicine_id: 'm1', expected_dose: 1 }])
    mockFind.mockResolvedValue([])
    mockRegisterDose.mockResolvedValue({ success: true })
    expect(await registerTakenToday([inst('11'), inst('20')], consume('onboarding'))).toEqual({ registered: 1, failed: 1 })
    expect(mockRegisterDose).toHaveBeenCalledTimes(1)
  })

  it('erro no meio: desfaz as criadas e propaga', async () => {
    mockUpsertMany.mockResolvedValue([{ id: 'new', scheduled_for: '2026-12-16T11:00:00Z', medicine_id: 'm1', expected_dose: 1 }])
    mockRegisterPastDose.mockRejectedValue(new Error('rede'))
    await expect(registerTakenToday([inst('11')], preStock('onboarding'))).rejects.toThrow('rede')
    expect(mockDeletePending).toHaveBeenCalledWith(['new'])
  })

  it('busca da preexistente falha: desfaz as que esta chamada criou e propaga', async () => {
    mockUpsertMany.mockResolvedValue([{ id: 'i-new', scheduled_for: '2026-12-16T11:00:00+00:00', medicine_id: 'm1', expected_dose: 1 }])
    mockFind.mockRejectedValue(new Error('rede'))
    await expect(registerTakenToday([inst('11'), inst('20')], consume('treatment_form'))).rejects.toThrow('rede')
    expect(mockDeletePending).toHaveBeenCalledWith(['i-new'])
    expect(mockRegisterDose).not.toHaveBeenCalled()
  })

  it('ocorrência já resolvida: tomada conta como feita, perdida conta como falha, sem novo registro', async () => {
    mockUpsertMany.mockResolvedValue([])
    mockFind.mockResolvedValue([
      { id: 'a', scheduled_for: '2026-12-16T11:00:00+00:00', medicine_id: 'm1', expected_dose: 1, status: 'taken' },
      { id: 'b', scheduled_for: '2026-12-16T20:00:00+00:00', medicine_id: 'm1', expected_dose: 1, status: 'missed' },
    ])
    expect(await registerTakenToday([inst('11'), inst('20')], consume('onboarding'))).toEqual({ registered: 1, failed: 1 })
    expect(mockRegisterDose).not.toHaveBeenCalled()
    expect(mockDeletePending).not.toHaveBeenCalled()
  })
})
