import {
    DIFFICULTIES,
    type Concept,
    type Coverage,
    type Difficulty,
    type GenerationKind,
    type LevelCoverage,
} from '@lp/contracts';
import { live, liveSenses } from './live-rows';
import type { Knowledge } from './types';

const COVERED_RATIO = 0.9;

function countByConcept(kind: GenerationKind, k: Knowledge): Map<string, number> {
    const rows =
        kind === 'words'
            ? liveSenses(k).map(({ sense }) => sense)
            : live(k.exercises).filter((row) => kind === 'lesson' || row.isVariation);
    const counts = new Map<string, number>();
    for (const id of rows.flatMap((row) => [...new Set(row.conceptIds)])) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
}

function coverLevel(
    difficulty: Difficulty,
    concepts: Concept[],
    targetOf: (concept: Concept) => number,
    counts: Map<string, number>,
): LevelCoverage {
    const level = concepts.filter((concept) => concept.difficulty === difficulty);
    const existingOf = (concept: Concept) =>
        Math.min(counts.get(concept.id) ?? 0, targetOf(concept));
    const sum = (valueOf: (concept: Concept) => number) =>
        level.reduce((total, concept) => total + valueOf(concept), 0);

    const target = sum(targetOf);
    const isApplicable = target > 0 || concepts.length === 0;
    // With nothing to learn it counts as covered, so it is never recommended.
    const ratio = isApplicable ? sum(existingOf) / (target || 1) : 1;
    return {
        difficulty,
        ratio,
        isCovered: ratio >= COVERED_RATIO,
        isApplicable,
        missingConceptIds: level
            .filter((concept) => existingOf(concept) < targetOf(concept))
            .map((concept) => concept.id),
    };
}

/** How much of the topic's syllabus already exists for `kind`, per difficulty. */
export function computeCoverage(topicId: string, kind: GenerationKind, k: Knowledge): Coverage {
    const concepts = live(k.concepts).filter((concept) => concept.topicId === topicId);
    const counts = countByConcept(kind, k);
    const targetOf = (concept: Concept) =>
        kind === 'words' ? concept.targetWords : concept.targetExercises;
    const levels = DIFFICULTIES.map((difficulty) =>
        coverLevel(difficulty, concepts, targetOf, counts),
    );
    const recommended = levels.find((level) => !level.isCovered)?.difficulty ?? null;
    return { kind, levels, recommended };
}
