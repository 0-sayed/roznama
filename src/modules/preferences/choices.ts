import { z } from 'zod';
import { consultationSectors, gazetteCategories } from '../sources/taxonomy';

export const eventTypes = ['publish', 'effect', 'open', 'close'] as const;
export const effectLeadTimes = [30, 14, 7, 1] as const;
export const closeLeadTimes = [7, 3, 1] as const;

function unique(values: readonly unknown[]) {
  return new Set(values).size === values.length;
}

function sourceGroup<Id extends string | number>(id: z.ZodType<Id>) {
  return z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('all'), ids: z.tuple([]) }),
    z.strictObject({
      mode: z.literal('selected'),
      ids: z.array(id).refine(unique),
    }),
  ]);
}

export const editableChoicesSchema = z.strictObject({
  gazette: sourceGroup(z.literal(gazetteCategories.map(({ id }) => id))),
  consultation: sourceGroup(z.literal(consultationSectors.map(({ id }) => id))),
  events: z.array(z.enum(eventTypes)).refine(unique),
  effect: z.array(z.literal(effectLeadTimes)).refine(unique),
  close: z.array(z.literal(closeLeadTimes)).refine(unique),
});

export type Choices = z.infer<typeof editableChoicesSchema>;
export type SourceGroup<Id> =
  { mode: 'all'; ids: [] } | { mode: 'selected'; ids: Id[] };

export function canContinueBuilder({ gazette, consultation, events }: Choices) {
  return (
    events.length > 0 &&
    [gazette, consultation].some(
      ({ mode, ids }) => mode === 'all' || ids.length > 0,
    )
  );
}

export const choicesSchema = editableChoicesSchema.refine(canContinueBuilder);

export function defaultChoices(): Choices {
  return {
    gazette: {
      mode: 'selected',
      ids: ['rules-and-regulations', 'council-of-ministers-decisions'],
    },
    consultation: { mode: 'selected', ids: [1, 15] },
    events: [...eventTypes],
    effect: [7],
    close: [3],
  };
}

export function toggleAll<Id>(group: SourceGroup<Id>): SourceGroup<Id> {
  return group.mode === 'all'
    ? { mode: 'selected', ids: [] }
    : { mode: 'all', ids: [] };
}

export function toggleChoice<Id>(
  group: SourceGroup<Id>,
  id: NoInfer<Id>,
): SourceGroup<Id> {
  const ids = group.ids as Id[];
  return {
    mode: 'selected',
    ids: ids.includes(id)
      ? ids.filter((choice) => choice !== id)
      : [...ids, id],
  };
}
