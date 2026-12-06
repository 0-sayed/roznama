export type SourceId = 'uqn' | 'istitlaa';
export type RunMode = 'normal' | 'silent';
export type FetchIntent = 'scheduled' | 'backfill' | 'claim-only';
export type Day = string;

interface PortalValidators {
  etag?: string;
  lastModified?: string;
}

export type PortalGet = (
  url: URL,
  validators?: PortalValidators,
) => Promise<
  | { status: 200; text: string; validators: PortalValidators }
  | { status: 304; text: null; validators: PortalValidators }
>;

export type SourceIssue =
  | 'invalid_url'
  | 'http_error'
  | 'forbidden'
  | 'rate_limited'
  | 'timeout'
  | 'upstream_error'
  | 'body_limit'
  | 'request_limit'
  | 'malformed'
  | 'partial'
  | 'empty'
  | 'invalid_date';

export type SourceWarning =
  | 'unknown_taxonomy'
  | 'unknown_effect'
  | 'invalid_date'
  | 'stale_detail_skipped';

export interface SourceCoverage {
  rssIds?: string[];
  widgetCount?: number;
  auditCursor?: string;
  staleRepairCursor?: string;
}

export interface EffectEvidence {
  state: 'verified' | 'unknown';
  date: Day | null;
  clause: string | null;
  portalDateRaw: string | null;
  reason: 'missing' | 'ambiguous' | 'disagreement' | null;
}

interface Observation {
  externalId: string;
  title: string;
  officialUrl: string;
  taxonomyId: string | null;
  entity: string | null;
}

export interface UqnObservation extends Observation {
  source: 'uqn';
  publication: Day;
  publicationRaw: {
    rss: string | null;
    gregorian: string | null;
    hijri: string | null;
    published: string | null;
    modified: string | null;
    widget: string | null;
    widgetHijri: string | null;
  };
  detailParserVersion: number;
  detailValidators: PortalValidators;
  detailTaxonomy?: string | null;
  rssTaxonomy?: string | null;
  multipleClauses: boolean;
  effect: EffectEvidence;
}

export interface ConsultationObservation extends Observation {
  source: 'istitlaa';
  opening: Day;
  closing: Day;
  state: 'active' | 'closed';
  portalStatus: string;
  allowComment: boolean;
  hasResults: boolean;
  datesRaw: {
    modified?: string | null;
    startAr: string;
    endAr: string;
    startEn: string | null;
    endEn: string | null;
  };
}

export type SourceObservation = UqnObservation | ConsultationObservation;

type CommonObservationField =
  'externalId' | 'title' | 'officialUrl' | 'taxonomyId' | 'entity';
export type SourceEvidence =
  | Omit<UqnObservation, CommonObservationField>
  | Omit<ConsultationObservation, CommonObservationField>;
export type EventType =
  'publication' | 'effective' | 'consultation_open' | 'consultation_close';
export type SourceChangeKind =
  | 'publication_new'
  | 'consultation_new'
  | 'date_changed'
  | 'effective_verified'
  | 'effective_withdrawn'
  | 'closing_changed'
  | 'closed_early'
  | 'closed'
  | 'reopened'
  | 'evidence_changed';

export interface CompleteSnapshot {
  complete: true;
  items: SourceObservation[];
  warnings: SourceWarning[];
  coverage: SourceCoverage;
  closedObservedDays?: ReadonlyMap<string, Day>;
}

export interface IncompleteSnapshot {
  complete: false;
  reason: SourceIssue;
  warnings: SourceWarning[];
  retryAt?: Date;
}

export type SnapshotResult = CompleteSnapshot | IncompleteSnapshot;
