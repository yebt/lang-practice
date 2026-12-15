import { DIFFICULTIES, type Concept } from '@lp/contracts';

/** Storage returns rows by id, which is random. */
export const orderConcepts = (concepts: Concept[]): Concept[] =>
    concepts.toSorted(
        (a, b) =>
            DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty) ||
            a.createdAt - b.createdAt ||
            a.label.localeCompare(b.label, 'es'),
    );
