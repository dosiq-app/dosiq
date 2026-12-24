import { describe, it, expect } from 'vitest'
import { buildStaticSystemRules } from '../staticRules'

describe('buildStaticSystemRules', () => {
  it('leva as regras absolutas', () => {
    const rules = buildStaticSystemRules()
    expect(rules).toContain('REGRAS ABSOLUTAS')
    expect(rules).toContain('NUNCA')
  })
})
