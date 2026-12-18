// @dosiq/core services — orquestração (geração + persistência) reusável web/mobile/server.
export {
  WINDOW_DAYS,
  RENEWAL_THRESHOLD_DAYS,
  computeWindowEnd,
  planWindow,
  ensureInstancesUpTo,
  resyncProtocolWindow,
  renewProtocolWindow,
} from './doseInstancePlanner'

// Orçamento de alarmes críticos locais por plataforma (spec 134 B).
export {
  ALARM_BUDGET,
  ALARM_FLOOR_HOURS,
  ALARM_HORIZON_DAYS,
  SPARSE_PRIORITY_COUNT,
  alarmBudgetFor,
  selectAlarmProofs,
  selectAlarmBudget,
  type AlarmBudgetItem,
  type AlarmBudgetOptions,
} from './alarmBudget'

// Resolução de tz do dono (write-path + cron) — F4.3f.1
export { resolveUserTz, resolveUserTzMap } from './resolveUserTz'

// Regeneração em massa ao mudar o fuso do perfil ("Me mudei") — F4.3f.2
export { hasFuturePendingDoses, regenActiveProtocolsForTz } from './timezoneRegen'

// Timeline read + adapter dose_instances→eventos (Fase 4 — FP-3 / ADR-050)
export {
  doseInstancesToEvents,
  biomarkersToEvents,
  createTimelineService,
} from './timelineService'

export { createDoseLogService } from './doseLogService'
export type { RecentApplication, ApplicationCursor } from './doseLogService'

// Caminho canônico do skip (spec 067 Slice B / ADR-092) — a guarda de janela vive na RPC
export {
  skipDose,
  isOutOfWindowError,
  extractOutOfWindowScheduledAt,
  OUT_OF_WINDOW_MESSAGE_PREFIX,
} from './skipDoseService'

// Núcleo on-demand da base ANVISA (CON-027) — web (Cache Storage) + mobile (AsyncStorage)
export {
  createAnvisaDatabase,
  normalizeText,
  matchesPrefix,
  fetchJson,
  shouldRefreshCache,
  resolveDataUrl,
} from './anvisaDatabase'

// Reativação do controle de estoque (spec 044 — FR-012, gap lazy sem cron)
export {
  STOCK_RESUME_RECONCILE_DAYS,
  LEGACY_UNRECOVERABLE_REASON,
  computeStockPauseGapDays,
  createStockResumeService,
} from './stockResumeService'
export type { StockResumeAssessment, StockResumeService } from './stockResumeService'

// Ativação do controle de estoque pelo saldo inicial (spec 044 — FR-007, sem retro-consumo)
export { INITIAL_BALANCE_REASON, createStockActivationService } from './stockActivationService'
export type {
  InitialBalanceEntry,
  StockActivationResult,
  StockActivationService,
} from './stockActivationService'

// Elegibilidade do upsell de estoque (spec 044 — FR-008, derivado client-side)
export {
  UPSELL_MIN_DOSES,
  UPSELL_MIN_STREAK_DAYS,
  computeDoseStreakDays,
  evaluateStockUpsell,
} from './stockUpsell'
export type { StockUpsellCriteria, StockUpsellEvaluation } from './stockUpsell'

// Coletor do bundle de export LGPD (spec 008 — inventário único web↔mobile)
export { createExportService, FULL_EXPORT_SCOPE } from './exportService'
export type { BuildExportInput, ExportFile, ExportFormat } from './exportService'

// Serviço de auditoria de dose crítica (spec 042 — CON-031, fail-open)
export { createCriticalAuditService } from './criticalAuditService'
export type { CriticalAuditEvent } from './criticalAuditService'

// Trilha de consentimento LGPD (spec 046 — grant/revoke são RPC, nunca INSERT)
export { createConsentService, clearConsentReadCache, CONSENT_READ_TIMEOUT_MS } from './consentService'
export type { ConsentService, ConsentIntent } from './consentService'

// Gate de consentimento (spec 046 Slice B — decisão pura, web e mobile compartilham)
export {
  resolveConsentGate,
  isConsentAllowedRoute,
  isNewConsentSession,
  CONSENT_PROMPT_FREE_SESSIONS,
  CONSENT_SESSION_GAP_MS,
  CONSENT_ALLOWED_WEB_VIEWS,
  CONSENT_ALLOWED_MOBILE_ROUTES,
} from './consentGate'
export type { ConsentGateMode, ConsentGateDecision } from './consentGate'

// Relatório clínico (spec 097 A1 — coletor + montador; template no A2)
// Relatório clínico (097): fora do barrel de propósito — só por `@dosiq/core/services/report`,
// para o template não entrar no grafo estático de quem importa o barrel (SC-003).

// Variação de peso no período (121 FR-012 · ADR-125)
export { weightChange } from './weightChange'
export type { WeightChange } from './weightChange'

// Setup do tratamento: defaults por forma, plausibilidade e frase de conferência (spec 125, INV-6)
export {
  setupDefaults,
  toSetupPresentation,
  checkDosePlausibility,
  injectionVolumeText,
  denominatorLooksLikePackage,
  describeTreatment,
  nextDoseDate,
  anchorFromApplication,
  derivePenDose,
  dialDosesFromText,
  classifyCoherence,
  penDeviceOf,
  coherenceKey,
  pickSetupCard,
  SETUP_WINDOW_DAYS,
  diffCatalogBox,
  strengthClassChanged,
  doseCountKey,
  doseCountChanged,
  convertCountDoseOnFormChange,
  classCodeOrigin,
  entriesHaveDose,
  describeBoxChange,
  formMismatch,
  injectableUseFromUnit,
  INJECTABLE_USE_UNITS,
} from './treatmentSetup'
export type {
  SetupPresentation,
  SetupFrequencyChoice,
  SetupDefaults,
  DosePlausibilityKind,
  DosePlausibilityWarning,
  DosePlausibilityInput,
  DescribeTreatmentInput,
  TreatmentDescription,
  ApplicationAnchorInput,
  PenDoseInput,
  PenDose,
  CoherenceVerdict,
  CoherenceBox,
  CoherenceReason,
  CoherenceTreatmentInput,
  CoherenceMedicineInput,
  SetupCardPick,
  PickSetupCardInput,
  LinkMedicineInput,
  LinkBoxInput,
  BoxChange,
  CatalogBoxDiff,
  FormMismatch,
  InjectableUse,
  SetupDefaultsOptions,
  DoseCountKey,
  DoseCountMedicineLike,
} from './treatmentSetup'

// Medida × etapa do tratamento (contrato 069 FR-010/FR-012; criado pela 097 DS-7)
export {
  buildStepReadings,
  buildTreatmentMeasureSeries,
  pickMeasureSeriesState,
} from './treatmentMeasureSeries'
export type {
  BuildTreatmentMeasureSeriesArgs,
  DoseDayCount,
  MeasureInput,
  MeasureSeriesState,
  MeasureSeriesStep,
  MeasureReading,
  MeasureStepInput,
  StepMeasureStats,
  StepReadings,
  TreatmentMeasureSeries,
} from './treatmentMeasureSeries'

// Medida acompanhada por tratamento (spec 100 · ADR-121) — matriz só no form; runtime via effectiveMeasure
export {
  MEASURE_CLASS_MATRIX,
  WEDGE_CLASS_PREFIXES,
  GROWTH_COHORTS,
  SMALL_SAMPLE_THRESHOLD,
  classifyWedge,
  summarizeWedgeProfile,
  summarizeTrackedProfile,
  trackableCadence,
  isLongCadenceProfile,
  normalizeClassCode,
  inferMeasure,
  effectiveMeasure,
} from './trackedMeasure'
export type { Measure, EffectiveMeasure, WedgeBucket, GrowthCohortKey, WedgeProfile, WedgeProfileProtocol, WedgeProfileSummary, TrackedProfileProtocol, TrackedProfileSummary, TrackedEligible } from './trackedMeasure'

// Aritmética de dia local (YYYY-MM-DD) da série — o card da 069-B precisa das mesmas contas da ponte.
export { shiftDay, daysBetween } from './report/reportFormat'

// Ponte tratamento/escada → série (069 Ba), compartilhada pelo relatório e pelo card do tratamento
export {
  buildProtocolMeasureSeries,
  isMeasureSeriesEligible,
  ladderStepDays,
  protocolMeasureWindowStart,
  splitDayWindow,
  DOSE_DAYS_MAX_WINDOW,
} from './protocolMeasureSeries'
export type {
  BuildProtocolMeasureSeriesArgs,
  LadderStepDays,
  MeasureBridgeDoseDay,
  MeasureBridgeMedicine,
  MeasureBridgeProtocol,
  MeasureBridgeStepRow,
  ProtocolMeasureSeries,
} from './protocolMeasureSeries'

// Índice CMED (spec 066 · CON-038) — núcleo puro: decode colunar, EAN → linhas, 2C, rascunho, candidatos
export {
  CMED_INDEX_VERSION,
  decodeCmedIndex,
  isValidEan13,
  buildEanLookup,
  getEanLookup,
  resolveEan,
  searchCmedByName,
  findRowsByProductName,
  rowsForAnvisaItem,
  groupForPicker,
  groupByConcentration,
  countConcentrationChoices,
} from './cmed/cmedIndex'
export type {
  CmedRow,
  CmedIndex,
  CmedDecodeResult,
  EanLookup,
  EanResolution,
  PickerStrength,
  PickerQuantity,
  PickerLab,
  AnvisaItemRef,
  PickerConcentration,
  PickerLabChoice,
} from './cmed/cmedIndex'
export { medicineDraftFromRow, strengthChoicesFromDs, dialDosesForChoice } from './cmed/cmedMedicine'
export {
  CMED_STRENGTHS_VERSION,
  decodeCmedStrengths,
  isStrengthsAligned,
  indexByRegistration,
  strengthEntriesFor,
  strengthEntriesAtPosition,
} from './cmed/cmedStrengths'
export type { CmedStrengths, CmedStrengthsDecodeResult, StrengthEntry } from './cmed/cmedStrengths'
export { packageFromText, presentationFromRow } from './cmed/cmedPackage'
export type { CmedPackage, InjectionContainer } from './cmed/cmedPackage'
export { defaultIntakeUnitFor, intakeUnitFromPresentation } from './cmed/cmedIntakeUnit'
export type { CmedMedicineDraft, CmedStrengthChoice } from './cmed/cmedMedicine'
export { brandDiffers, classifySameMedicine, findMedicineCandidates } from './cmed/medicineCandidates'
export {
  MATCH_KEY_MAX,
  MATCH_TOKEN_MIN,
  MATCH_FUZZY_MIN,
  matchKey,
  matchTokens,
  fuzzyThreshold,
  levenshtein,
  buildClassTokenMap,
  matchClassCodes,
  isProbableWedge,
  SUGGEST_MIN_CHARS,
  buildNameSuggestionIndex,
  suggestByName,
  activeIngredientFuzzyThreshold,
  buildActiveIngredientIndex,
  suggestActiveIngredients,
} from './cmed/nameMatch'
export type {
  ClassTokenMap,
  ClassMatch,
  MatchLayer,
  NameSuggestionSource,
  NameSuggestionIndex,
  NameSuggestions,
  ActiveIngredientIndex,
} from './cmed/nameMatch'
export type {
  CandidateMedicineLike,
  CandidateDraftLike,
  CandidateMatch,
  MedicineCandidate,
  SameMedicineMatch,
} from './cmed/medicineCandidates'

// Relatórios de adesão: janelas locais, elegibilidade, detectores e copy
export * from './adherenceReports/index'
export { needsDoseUnitQuestion, moleculeOf, frequencyContradiction } from './treatmentQuestions'
export type { GlpMolecule, FrequencyContradiction, QuestionProtocolInput, QuestionMedicineInput } from './treatmentQuestions'
