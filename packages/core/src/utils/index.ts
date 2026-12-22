/**
 * Utilitarios Puros Compartilhados - Dosiq
 *
 * Este modulo exporta funcoes utilitarias puras que nao dependem de APIs do navegador,
 * variaveis de ambiente ou estado global. Seguro para uso em qualquer contexto:
 * web, mobile, Node.js, Tauri, etc.
 */

// Date utilities
export {
  parseLocalDate,
  formatLocalDate,
  getTodayLocal,
  getYesterdayLocal,
  addDays,
  daysDifference,
  getPeriodFromTime,
  getNow,
  getRawNow,
  getServerTimestamp,
  instantToIso,
  parseISO,
  parseISOOrNull,
  getSaoPauloTime,
  getUserTime,
  getStartOfDayISO,
  getEndOfDayISO,
  getTimezoneOffsetMinutes,
  addMonths,
  mondayOf,
  cloneDate,
  getLastDayOfMonth,
  parseLocalDatetime,
  parseTimestamp,
  // Verifica APENAS validade de período (start_date/end_date). NÃO checa
  // frequency/weekdays — use isProtocolActiveOnDate (adherenceLogic) para
  // contexto de schedule/adesão. Exportado com nome explícito para
  // diferenciar do strict adherence-aware.
  isProtocolActiveOnDate as isProtocolInPeriod,
} from './dateUtils'

// Fusos IANA: validação, fuso da agenda, divergência aparelho × agenda, nome de cidade (spec 139)
export { isValidIanaTimezone, getScheduleTimezone, timezonesDiverge, timezoneCityLabel, timezoneOptionsWithCurrent } from './timezoneUtils'
export type { TimezoneOption } from './timezoneUtils'

// Adherence logic and calculations
export {
  calculateExpectedDoses,
  isProtocolFollowed,
  isDoseInToleranceWindow,
  getNextDoseTime,
  getNextDoseWindowEnd,
  isInToleranceWindow,
  calculateDailyIntake,
  calculateDaysRemaining,
  // 064: predicado canônico de vigência (active !== false + start/end_date)
  isProtocolVigentOn,
  frequencyDailyFactor,
  calculateDosesByDate,
  evaluateDoseTimelineState,
  isProtocolActiveOnDate,
  isKnownFrequency,
  getIntervalDays,
  getNextOccurrence,
  describeNextOccurrence,
  listUpcomingDoseDates,
  listUpcomingOccurrences,
  getProtocolDays,
  getDailyDoseRate,
  // Leitura de adesão a partir de dose_instances (Fase 3 — ADR-048/050/052)
  computeAdherenceFromInstances,
  computeStreakFromInstances,
  computeLongestStreakFromInstances,
  ADHERENCE_MODE,
  INSTANCE_STATUS,
} from './adherenceLogic'
export type { AdherenceProtocol, NextOccurrence, UpcomingDoseDates } from './adherenceLogic'

// Dose instance generation engine (ADR-048, Fase 2)
export {
  generateInstances,
  generateTodayPastInstances,
} from './doseInstanceGenerator'

// Form utilities
export {
  getFieldDescribedBy,
  coerceDecimal,
  cleanFloat,
} from './formUtils'

// String utilities
export {
  toSentenceCase,
  toTitleCase,
  formatDaysLabel,
} from './stringUtils'

// Titration utilities
// Adapter N2 (titration_steps, spec 029) + motor de avanço. PUROS: quem busca as etapas é o
// chamador (cron/generator/UI). O legado N1 (jsonb em `protocols`) morreu no F6 com o DROP
// das colunas — não há mais "fonte N1" a adaptar.
export { attachFullLadders } from './titrationLadder'
// 105 (INV-1): predicado do alerta de estoque + data de compra — servidor e apps consomem daqui.
export {
  isStockRunwayAlertExpected,
  isSparseProtocol,
  computeSupplyDate,
  nextStepSwitchMedicineId,
  nextStepStockCovers,
  SPARSE_INTERVAL_DAYS_MIN,
  PURCHASE_OFFSETS,
  MONTHLY_HEADS_UP_DAYS,
  PURCHASE_CTA_LEAD_DAYS,
  calendarDaysUntil,
  purchaseUrgency,
  addCalendarDays,
  localDateOfInstant,
  type PurchaseUrgency,
} from './stockRunway'
// 117 Fatia B (FR-005): classificação única da aba Estoque (Em uso → Programado → Sem tratamentos).
export {
  classifyStockMedicines,
  type StockSection,
  type StockClassification,
  type ScheduledInfo,
  type ClassifiableMedicine,
  type ClassifiableProtocol,
} from './stockClassification'
export type {
  RunwayProtocol,
  RunwayStep,
  RunwayInstance,
  RunwayStock,
  SupplyDateResult,
  SupplyReason,
} from './stockRunway'
export type {
  LadderStepRow,
  ProtocolWithLadder,
  AttachFullLaddersResult,
} from './titrationLadder'
export {
  calculateTitrationData,
  resolveTitrationStageAt,
  resolveTitrationAdvance,
  getEvolutionBadge,
  resolvePendingSwitch,
  resolveManualNextStep,
  resolveCurrentStep,
} from './titrationUtils'
export type {
  TitrationStepLike,
  TitrationStepEngineLike,
  TitrationStepPendingLike,
  PendingSwitchInfo,
  ManualNextStepInfo,
  TitrationAdvancePlan,
  TitrationStepTarget,
  TitrationStepClosure,
  EvolutionBadge,
  EvolutionBadgeKey,
} from './titrationUtils'

// Notification utilities
export {
  getNotificationIcon,
  formatRelativeTime,
} from './notificationIconMapper'

// Dose unit presentation (Fase 2)
export {
  pluralizeDoseUnit,
  formatDoseUnit,
  formatDose,
  formatNumberPtBR,
  roundForDisplay,
  formatIntakeDose,
  applicationCountText,
  formatDoseItem,
  formatDoseHint,
  formatConcentration,
  formatStrength,
  labelAmount,
  formatMedicineConcentration,
  formatMedicineFullName,
  formatActiveIngredientHint,
  formatActiveIngredientFormula,
  formatActiveIngredientShort,
  activeIngredientParts,
  isLiquidMedicine,
  isLiquidDosageUnit,
  stockUnitLabel,
  formatStockCount,
  formatStockQuantity,
  formatConcentrationLabel,
  formatStockApplications,
  formatStockDoses,
  densityFor,
  doseToMl,
} from './doseUnit'
export type { DoseParts, PenDevice, FormatIntakeDoseOptions } from './doseUnit'
export type { GeneratedInstance } from './doseInstanceGenerator'

// Cartão de emergência — montador único do texto do QR (spec 074)
export {
  formatEmergencyMedLine,
  buildEmergencyQrText,
  normalizeQrText,
  encodeEmergencyQrFragment,
  decodeEmergencyQrFragment,
  EMERGENCY_QR_BASE_URL,
  EMERGENCY_QR_DATA_BITS,
  EMERGENCY_QR_MAX_MODULES,
} from './emergencyQrText'
export type {
  EmergencyMedication,
  EmergencyMedLine,
  EmergencyContact,
  EmergencyQrInput,
  EmergencyQrText,
} from './emergencyQrText'

// Date presentation PT-BR (Fase 2)
export {
  formatDatePtBR,
  formatDateShortPtBR,
  formatWeekdayDayMonthPtBR,
  formatDayMonthPtBR,
  WEEKDAYS_SHORT_PT_BR,
  formatEndDate,
  formatTimePtBR,
  formatDateTimePtBR,
  formatDateTimeShortPtBR,
} from './dateFormat'

// Treatment status resolver (Fase 2.5 — paridade web↔mobile)
export {
  TREATMENT_STATUS,
  resolveTreatmentStatus,
  isTreatmentActive,
  isTreatmentScheduled,
  isTreatmentSchedulableOn,
} from './treatmentStatus'

// Persona de analytics por volume de tratamentos vigentes, pausados inclusive (092)
export {
  countTreatmentsInPeriod,
  resolveTreatmentCountBucket,
  type TreatmentCountBucket,
} from './treatmentCountBucket'

// Prescription vigência status resolver (038 Slice C — paridade web↔mobile)
export {
  PRESCRIPTION_STATUS,
  PRESCRIPTION_EXPIRY_WARNING_DAYS,
  derivePrescriptionStatus,
} from './prescriptionStatus'

// Stock helpers (Fase 3 — paridade web↔mobile)
// REUSA calculateDailyIntake + calculateDaysRemaining de adherenceLogic.js
// (exportados acima) — não duplicar derivações de consumo/dias-restantes.
export {
  STOCK_STATUS,
  STOCK_THRESHOLDS,
  resolveStockStatus,
  stockDoseMetrics,
  computeAverageUnitPrice,
  computeExpiryDays,
  isBiologicallyExpired,
  biologicalExpiryDaysLeft,
  formatBRL,
} from './stock'

// Previsão de estoque CANÔNICA (072 / ADR-126): consumo, dias, gravidade e regime num lugar só.
// Superfície nova de estoque consome esta saída — o gate `lint:stock-forecast` barra conta própria.
export {
  deriveStockForecast,
  STOCK_LOW_DAYS,
  STOCK_URGENT_DAYS,
  type StockForecast,
  type StockForecastInput,
  type StockForecastProtocol,
  type StockRegime,
} from './stockForecast'

// Ícone de identificação do medicamento (012 Fase A — fonte única, binding por plataforma)
export {
  getMedicineIconName,
  MEDICINE_ICON_BY_PRESENTATION,
  SUPPLEMENT_ICON,
} from './medicineIcon'

export { calculateAge, getInitials } from './profile'

// Timeline event-model + builder puro (Fase 4 — FP-3 / ADR-050)
export {
  TIMELINE_EVENT_TYPES,
  TIMELINE_ORDER,
  buildTimeline,
  groupByLocalDay,
  deriveLocalDay,
} from './timeline'

// Zonas de dose — classificação temporal + DoseItems de dose_instances
// (Fase 4 / F4.3a — CON-024, compartilhado web↔mobile)
export {
  DEFAULT_TZ,
  classifyDose,
  buildDoseItemsFromInstances,
  splitDayTimeline,
  daysAgoLabel,
} from './doseZones'

// Identidade do medicamento de uma ocorrência — fonte ÚNICA de leitura (spec 052 Slice B).
// Consome o snapshot `dose_instances.medicine_id` em vez do join `protocol_id → protocols`,
// que reescrevia o passado quando o medicamento do tratamento evoluía.
export {
  resolveInstanceMedicine,
  resolveInstanceMedicineId,
  buildMedicineIndex,
} from './instanceMedicine'

// Máquina de estados de dose — superfícies contínuas iOS/Android (Spec 039 / F1)
// Derivador + seletor de prioridade; aditivo a CON-024, novo CON candidato
export {
  DOSE_ACTIVITY_STATES,
  deriveDoseActivityState,
  selectActiveDoseActivity,
  doseActivityBoundaryTimes,
  classifySurfaceTransition,
  SNOOZE_RETURN_LEAD_MS,
} from './doseActivityState'
export type { SurfaceTransition } from './doseActivityState'

// Sítios de injeção — locais corporais de aplicação + rotação (031, ADR-072)
export {
  INJECTION_SITES,
  INJECTION_SITE_VALUES,
  getInjectionSiteLabel,
  getKnownInjectionSiteLabel,
  getInjectionSiteAbsorption,
  isInjectable,
} from './injectionSites'

// Verbo da dose pela apresentação (120, D-9) — push do servidor e prévia no app
export { doseVerb } from './doseVerb'
export type { DoseVerb } from './doseVerb'
export { DOSE_DETAIL_SEP, formatDoseAmount, formatDoseListItem } from './doseAmountLabel'
export type { DoseAmountItem } from './doseAmountLabel'

// Mapa corporal de sítios — geometria pura compartilhada web↔mobile (071, ADR-096)
export {
  BODY_MAP_FACES,
  BODY_MAP_SIDE_LETTERS,
  BODY_MAP_SILHOUETTE,
  INJECTION_BODY_MAP,
  INJECTION_BODY_MAP_VIEWBOX,
  getBodyMapRegion,
  getBodyMapRegionsByFace,
  findBodyMapParityGaps,
  buildBodyMapMarkers,
} from './injectionBodyMap'
export type { BodyMapFace, BodyMapRegion, BodyMapPoint, BodyMapBounds, BodyMapMarker } from './injectionBodyMap'

// Semana do tratamento — L1 Dose (121 B) e registro adiantado (ADR-130)
export {
  summarizeWeeklyDose,
  summarizeDailyWindow,
  resolveEarlyAnchorInstance,
  resolveNextOpenDay,
  normalizeIntervalDays,
} from './weeklyDoseSummary'
export type {
  WeeklyApplication,
  WeeklyDoseState,
  WeeklyDoseSummary,
  WeeklyDoseLast,
  WeeklyDoseNext,
  AnchorCandidate,
  DailyWindowDay,
  DailyDayState,
  DailyWindowSummary,
} from './weeklyDoseSummary'

// Cadência de dose (121 C; no core desde a 124 A — RC3 E-10)
export { doseCadence, weeklyCadenceDays } from './doseCadence'
export { isMissedDue, localDateKey, resolveTimeZone, MISSED_DEFAULT_TIME_ZONE } from './missedDue'
export type { MissedDueInput } from './missedDue'
export type { DoseCadence } from './doseCadence'

// SemVer utilities (026 — Nudges In-App)
export { compareSemver, satisfiesSemver } from './semver'
export { suggestEmailDomain, KNOWN_EMAIL_DOMAINS, EMAIL_DOMAIN_CORRECTIONS } from './emailDomainSuggestion'

// Canais Android do push remoto — fonte única servidor↔app (062 F3)
export {
  ANDROID_PUSH_CHANNEL,
  MIN_APP_VERSION_FOR_CRITICAL_PUSH_CHANNEL,
  resolveAndroidPushChannel,
} from './androidPushChannels'
export type { AndroidPushChannelId } from './androidPushChannels'

// Nudge scheduler — lógica pura de seleção/filtragem (026)
export {
  dismissKey,
  buildNudgeList,
} from './nudgeScheduler'
export {
  NUDGE_DESTINATIONS,
  NUDGE_TABS,
  resolveNudgeDestination,
  buildNudgeNavigatePayload,
} from './nudgeDestinations'
export type { NudgeDestination, NudgeTab, NudgeNavigatePayload } from './nudgeDestinations'

// Formatação de biomarcador — valor composto (PA "S por D") + label de contexto (032)
export {
  formatBiomarkerDisplay,
  formatBiomarkerContext,
  biomarkerCardLabel,
  glucoseMarkerKind,
  GLUCOSE_MARKER_LEGEND,
} from './biomarkerDisplay'
export type { GlucoseMarkerKind } from './biomarkerDisplay'

// Erro de carga: erro de servidor não pode se disfarçar de "cache expirado" (AP-314)
export { isServerError, describeLoadFailure } from './loadFailure'

// Frota instalada em campo — união notification_devices ∪ device_activity, dedupe por
// (user_id, platform). Fonte ÚNICA: consumida pelo handler do kill switch E por
// scripts/fleet-versions.sh (RC3-2 F3 — duas contagens divergentes = recusa falsa em emergência).
export {
  FLEET_WINDOW_DAYS,
  dedupeFleetInstalls,
  summarizeFleetVersions,
  countAffectedInstalls,
  fleetWindowStart,
} from './fleet'
export type {
  FleetInstall,
  FleetSourceRow,
  FleetVersionBucket,
  FleetSummary,
} from './fleet'

// Kill switch de versão mínima — resolver puro (051-A / ADR-091 / CON-033).
export { resolveVersionGate } from './versionGate'
export type { VersionGateRow, VersionGateDecision } from './versionGate'

// 085 C1 (H-1): trava de rollout POR USUÁRIA da cadência `intervalo_dias`.
export {
  INTERVAL_CADENCE_MIN_MOBILE_VERSION,
  isIntervalCadenceAvailable,
  fetchIntervalCadenceAvailability,
} from './cadenceRollout'
export type { CadenceInstallRow } from './cadenceRollout'
// 086: presets de horário (derivados, nunca persistidos).
export { SCHEDULE_PRESETS, DEFAULT_ANCHORS, DAY_START, EARLY_MORNING_START, EARLY_MORNING_END, computePresetSchedule, deriveSchedulePreset, deriveAnchor, findEarlyMorningDose } from './schedulePresets'
export type { SchedulePresetKey, SchedulePresetValue } from './schedulePresets'
export { getDoseCycle, cycleDoseAmount, scheduleTimesPerDay } from './doseCycle'
export type { DoseCycle } from './doseCycle'
// 107 FR-015: e-mails da fila de exclusão (HTML + texto, envio manual por privacidade@dosiq.app).
export { PRUNE_EMAIL_LINKS, PRUNE_EMAIL_CONTROLLER, pruneEmailVariant, buildPruneEmail } from './pruneEmail'
export type { PruneEmailVariant } from './pruneEmail'

// 117 Fatia A: próximas doses com horário e dose da etapa (mesmo walk do gerador, CON-036).
export { listUpcomingDoses } from './upcomingDoses'
export type { UpcomingDose, UpcomingDoseProtocol } from './upcomingDoses'

// 144: recuperação de senha pendente (amr + marcador por user_id) e redação de token em URL.
export {
  RECOVERY_MARKER_KEY,
  amrFromAccessToken,
  isRecoveryPending,
  serializeRecoveryMarker,
  parseRecoveryMarker,
} from './passwordRecovery'
export type { AmrLike, RecoveryMarker } from './passwordRecovery'
export { redactAuthUrl, REDACTED_VALUE } from './authUrlRedaction'
