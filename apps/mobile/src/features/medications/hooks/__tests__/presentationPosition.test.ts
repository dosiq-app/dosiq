import { presentationPosition } from '@medications/hooks/useMedicineSearchFlow'

// Spec 135 G1: posição da concentração escolhida — #3 escolheu a última de 6.
describe('presentationPosition', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })
  const options = [10, 20, 30, 40, 50, 60].map((rowIdx) => ({ rowIdx, laboratories: [] as Array<{ rowIdx: number }> }))
  it('linha representativa ⇒ índice dela', () => {
    expect(presentationPosition(options, 60)).toBe(5)
  })
  it('linha de laboratório dentro da concentração ⇒ índice da concentração', () => {
    const withLabs = [{ rowIdx: 1, laboratories: [{ rowIdx: 1 }, { rowIdx: 7 }] }, { rowIdx: 2, laboratories: [] }]
    expect(presentationPosition(withLabs, 7)).toBe(0)
  })
  it('fora da lista ⇒ null', () => {
    expect(presentationPosition(options, 99)).toBeNull()
  })
})
