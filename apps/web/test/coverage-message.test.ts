import { expect, test } from 'bun:test';
import {
    DIFFICULTIES,
    type Coverage,
    type Difficulty,
    type GenerationKind,
    type LevelCoverage,
} from '@lp/contracts';
import { coverageMessage, levelNote } from '../src/lib/labels';

const level = (over: Partial<LevelCoverage> = {}): LevelCoverage => ({
    difficulty: 'easy',
    ratio: 0,
    isCovered: false,
    isApplicable: true,
    missingConceptIds: [],
    ...over,
});
/** Levels outside `applicable` count as covered, as the engine reports them. */
const coverage = (
    covered: Difficulty[],
    applicable: readonly Difficulty[] = DIFFICULTIES,
    kind: GenerationKind = 'lesson',
): Coverage => {
    const isCovered = (difficulty: Difficulty) =>
        covered.includes(difficulty) || !applicable.includes(difficulty);
    return {
        kind,
        levels: DIFFICULTIES.map((difficulty) =>
            level({
                difficulty,
                ratio: isCovered(difficulty) ? 1 : 0,
                isCovered: isCovered(difficulty),
                isApplicable: applicable.includes(difficulty),
            }),
        ),
        recommended: DIFFICULTIES.find((difficulty) => !isCovered(difficulty)) ?? null,
    };
};

test('says plainly which levels are covered and what comes next', () => {
    expect(coverageMessage(coverage([]))).toBe(
        'Todavía no hay ningún nivel cubierto. ¿Generamos casos fáciles?',
    );
    expect(coverageMessage(coverage(['easy']))).toBe(
        'Fácil ya está cubierto. ¿Generamos casos de nivel medio?',
    );
    expect(coverageMessage(coverage(['easy', 'medium']))).toBe(
        'Fácil y medio ya están cubiertos. ¿Generamos casos difíciles?',
    );
    expect(coverageMessage(coverage(['easy', 'medium', 'hard']))).toBe(
        'Los tres niveles ya están cubiertos. Puedes generar más si quieres seguir.',
    );
});

test('leaves out the levels with nothing to learn', () => {
    expect(coverageMessage(coverage([], ['easy', 'medium']))).toBe(
        'Todavía no hay ningún nivel cubierto. ¿Generamos casos fáciles?',
    );
    expect(coverageMessage(coverage(['easy'], ['easy', 'medium']))).toBe(
        'Fácil ya está cubierto. ¿Generamos casos de nivel medio?',
    );
    expect(coverageMessage(coverage(['easy', 'medium'], ['easy', 'medium']))).toBe(
        'Fácil y medio ya están cubiertos. Puedes generar más si quieres seguir.',
    );
    expect(coverageMessage(coverage(['medium'], ['medium']))).toBe(
        'Medio ya está cubierto. Puedes generar más si quieres seguir.',
    );
});

test('a plan that asks for nothing of that kind is not called covered', () => {
    expect(coverageMessage(coverage([], [], 'words'))).toBe(
        'El plan de este tema no incluye palabras. Puedes generarlas de todos modos.',
    );
    expect(coverageMessage(coverage([], [], 'variations'))).toBe(
        'El plan de este tema no incluye ejercicios. Puedes generarlos de todos modos.',
    );
});

test('each level shows its state', () => {
    expect(levelNote(level({ ratio: 0.4 }))).toBe('40\u00a0%');
    expect(levelNote(level({ ratio: 0.95, isCovered: true }))).toBe('Cubierto');
    expect(levelNote(level({ ratio: 1, isCovered: true, isApplicable: false }))).toBe('No aplica');
});
