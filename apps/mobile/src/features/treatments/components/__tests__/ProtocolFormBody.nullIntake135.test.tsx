// Spec 135 A6 (PO-135-5): edição de tratamento sem unidade de dose não pré-marca nenhuma unidade.

import React from 'react'
import { render } from '@testing-library/react-native'
import { protocolCreateSchema } from '@dosiq/core'
import ProtocolFormBody from '../ProtocolFormBody'

function makeForm(values = {}) {
  return {
    values: { name: '', dosage_per_intake: 1, intake_unit: null, time_schedule: ['08:00'], frequency: 'semanal', weekdays: ['terça'], start_date: '2026-11-18', ...values },
    errors: {},
    touched: {},
    setValue: jest.fn(),
    setFieldValue: jest.fn(),
    handleChange: jest.fn(),
    handleBlur: jest.fn(),
  }
}

const baseProps = {
  medicine: { id: 'm1', name: 'Ozempic', dosage_per_pill: '1.34', dosage_unit: 'mg/ml', presentation: 'injetavel' },
  onOpenMedicineSheet: jest.fn(),
  onOpenTitration: jest.fn(),
  isEditMode: false,
  plans: [],
  planField: { mode: 'select', planId: null, inline: null },
  onPlanFieldChange: jest.fn(),
  onDoseChange: jest.fn(),
  onStartDateChange: jest.fn(),
  onEndDateChange: jest.fn(),
  titrationStepCount: 0,
  titrationSteps: [],
}

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

describe('ProtocolFormBody — unidade nula (135 A6)', () => {
  it('edição: nada marcado e nenhuma unidade gravada por efeito', () => {
    const form = makeForm()
    const { getByText } = render(<ProtocolFormBody {...baseProps} isEditMode form={form} />)
    expect(getByText('Escolha a unidade')).toBeTruthy()
    expect(form.handleChange).not.toHaveBeenCalledWith('intake_unit', expect.anything())
  })
  it('criação: segue o default por catálogo', () => {
    const form = makeForm()
    render(<ProtocolFormBody {...baseProps} form={form} />)
    expect(form.handleChange).toHaveBeenCalledWith('intake_unit', expect.any(String))
  })
  it('salvar sem unidade é bloqueado pelo schema (líquido exige unidade)', () => {
    const r = protocolCreateSchema.safeParse({ medicine_id: '00000000-0000-4000-8000-000000000001', name: 'x', dosage_per_intake: 1, intake_unit: null, frequency: 'semanal', weekdays: ['terça'], time_schedule: ['08:00'], start_date: '2026-11-18', _medicineIsLiquid: true })
    expect(r.success).toBe(false)
    expect(r.success === false && r.error.issues.some((i) => i.path.includes('intake_unit'))).toBe(true)
  })
})
