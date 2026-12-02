import { trackPickerDetail } from '@dashboard/utils/trackPickerDetail'

// Spec 135 A3 (PO-135-6): Contrave em 2 tratamentos.
const a = { id: 'a', medicine_id: 'm', name: 'Contrave', medicine: { name: 'Contrave' }, time_schedule: ['20:00', '08:00'] }
const b = { id: 'b', medicine_id: 'm', name: 'Contrave manhã', medicine: { name: 'Contrave' }, time_schedule: ['07:00'] }
const other = { id: 'c', medicine_id: 'x', name: 'Mounjaro', medicine: { name: 'Mounjaro' }, time_schedule: ['09:00'] }

describe('trackPickerDetail', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })
  it('nome do tratamento diferente do remédio ⇒ o nome', () => {
    expect(trackPickerDetail(b, [a, b])).toBe('Contrave manhã')
  })
  it('nome igual ao remédio ⇒ horários em ordem', () => {
    expect(trackPickerDetail(a, [a, b])).toBe('às 08:00, 20:00')
  })
  it('remédio sem repetição ⇒ null', () => {
    expect(trackPickerDetail(other, [a, b, other])).toBeNull()
  })
})
