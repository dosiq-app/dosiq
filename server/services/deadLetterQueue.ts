// server/services/deadLetterQueue.ts
// A DLQ tem escritor único em `server/notifications/repositories/dlqRepository.ts` e política em
// `server/notifications/dlq/dlqPolicy.ts` (ADR-136). Este módulo só reexporta as constantes.
export { DLQStatus, ErrorCategories } from '../notifications/dlq/dlqPolicy.js';
