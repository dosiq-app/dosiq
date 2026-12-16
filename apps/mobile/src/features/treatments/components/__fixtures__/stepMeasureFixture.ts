// Fixture compartilhada dos testes do card e do gráfico por etapa (glicemia/pressão).
const stat = (n: number, median: number) => ({ n, min: median - 2, median, max: median + 2 })

const step = (index: number, dose: string, start: string, end: string | null, taken = 3, expected = 4) => ({
  index,
  dose,
  start,
  end,
  clipped: false,
  meanKg: null,
  count: 0,
  taken,
  expected,
  current: end === null,
})

export const STEPS = [
  step(1, '2,5 mg', '2026-09-01', '2026-10-01'),
  step(2, '5 mg', '2026-10-01', '2026-11-01'),
  step(3, '7,5 mg', '2026-11-01', null, 1, 2),
]

export const seriesOf = () => ({ points: [], steps: STEPS, firstDay: null, lastDay: null })

const reading = (day: string, value: number, secondary: number | null, context: string | null) => ({
  day,
  at: `${day}T08:00:00-03:00`,
  value,
  secondary,
  context,
  contextLabel: context === 'jejum' ? 'Jejum' : context === 'pos_refeicao' ? 'Depois de comer' : null,
})

export const PA_READINGS = {
  points: [
    reading('2026-09-05', 140, 90, 'em_repouso'),
    reading('2026-09-20', 136, 88, 'em_repouso'),
    reading('2026-10-10', 130, null, 'em_repouso'),
  ],
  steps: [
    { index: 1, stat: stat(2, 138), mean: 138, secondary: stat(2, 89), byContext: [] },
    { index: 2, stat: stat(1, 130), mean: 130, secondary: null, byContext: [] },
    { index: 3, stat: null, mean: null, secondary: null, byContext: [] },
  ],
}

export const GLY_READINGS = {
  points: [
    reading('2026-09-05', 110, null, 'jejum'),
    reading('2026-09-06', 150, null, 'pos_refeicao'),
    reading('2026-10-10', 105, null, 'jejum'),
  ],
  steps: [
    {
      index: 1,
      stat: stat(2, 130),
      mean: 130,
      secondary: null,
      byContext: [
        { context: 'jejum', label: 'Jejum', stat: stat(1, 110), secondary: null },
        { context: 'pos_refeicao', label: 'Depois de comer', stat: stat(1, 150), secondary: null },
      ],
    },
    { index: 2, stat: stat(1, 105), mean: 105, secondary: null, byContext: [{ context: 'jejum', label: 'Jejum', stat: stat(1, 105), secondary: null }] },
    { index: 3, stat: null, mean: null, secondary: null, byContext: [] },
  ],
}
