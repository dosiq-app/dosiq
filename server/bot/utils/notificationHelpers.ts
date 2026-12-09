/**
 * Helpers compartilhados para construção de mensagens de notificação.
 * Centraliza lógica de saudação e incentivos (Nudges) para uso em Layers 1 e 2.
 */
import { DOSAGE_UNIT_LABELS, INTAKE_UNIT_LABELS } from '@dosiq/core';

/**
 * Retorna uma saudação baseada na hora do dia
 * @param {number} hour - Hora local (0-23)
 * @returns {string}
 */
export function getGreeting(hour) {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/**
 * Retorna saudação contextual por horário para títulos de notificação
 * @param {number} hour - Hora local (0-23)
 * @returns {string}
 */
export function getTimeOfDayGreeting(hour) {
  if (hour >= 5 && hour < 11) return 'Remédios da manhã';
  if (hour >= 11 && hour < 14) return 'Remédios do almoço';
  if (hour >= 14 && hour < 18) return 'Remédios da tarde';
  if (hour >= 18 && hour < 24) return 'Remédios da noite';
  return 'Hora dos remédios';
}

/**
 * Formata o nome do medicamento com sua dosagem (concentração)
 * Ex: "Omega 3" -> "Omega 3 1200 mg"
 *
 * @param {string} name - Nome do medicamento
 * @param {number} strength - Concentração (dosage_per_pill)
 * @param {string} unit - Unidade da concentração (mg, ml, etc)
 * @returns {string}
 */
export function formatMedicineWithStrength(name: string, strength: number | string | null | undefined, unit: string | null | undefined): string {
  if (!strength) return name;
  const normalizedUnit = unit?.toLowerCase();
  const unitLabel = (normalizedUnit && ((DOSAGE_UNIT_LABELS as Record<string, string>)[normalizedUnit] || (INTAKE_UNIT_LABELS as Record<string, string>)[normalizedUnit])) || unit || '';
  return `${name} ${strength}${unitLabel ? ` ${unitLabel}` : ''}`;
}

/**
 * Formata a quantidade de tomada (intake) com a unidade apropriada.
 * Diferencia entre unidades de peso (sólidos -> cp) e volume/forma (líquidos -> ml/gotas).
 * 
 * @param {number} quantity - Quantidade a ser tomada
 * @param {string} medicineUnit - Unidade da concentração do medicamento (de DOSAGE_UNITS)
 * @returns {string}
 */
export function formatIntakeQuantity(quantity: number | string, medicineUnit: string | null | undefined): string {
  const normalizedUnit = medicineUnit?.toLowerCase() ?? '';

  // Unidades de peso indicam que a "peça" da tomada é um comprimido/cápsula
  const weightUnits = ['mg', 'mcg', 'g'];

  if (weightUnits.includes(normalizedUnit)) {
    return `${quantity} cp`;
  }

  // Unidades de volume ou contagem direta são mantidas — grafia canônica via
  // mapas do core (053), nunca casing ad-hoc local (senão diverge do formatador central).
  const keepUnits = ['ml', 'gotas', 'un', 'ui'];
  if (keepUnits.includes(normalizedUnit)) {
    const displayUnit = (DOSAGE_UNIT_LABELS as Record<string, string>)[normalizedUnit] || (INTAKE_UNIT_LABELS as Record<string, string>)[normalizedUnit] || normalizedUnit;
    return `${quantity} ${displayUnit}`;
  }

  // Fallback para unidades desconhecidas ou genéricas
  return `${quantity} ${medicineUnit || 'dose'}`;
}

/**
 * Emoji de saudação por horário do dia.
 * @param {number} hour - Hora local (0–23)
 * @returns {string}
 */
export function getTimeOfDayEmoji(hour) {
  if (hour >= 5 && hour < 11) return '🌅';
  if (hour >= 11 && hour < 14) return '🍽️';
  if (hour >= 14 && hour < 18) return '🌆';
  if (hour >= 18 && hour < 23) return '🌃';
  return '🌙';
}
