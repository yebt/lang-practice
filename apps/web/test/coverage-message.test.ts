import { expect, test } from 'bun:test';
import { DIFFICULTIES, type Coverage, type Difficulty } from '@lp/contracts';
import { coverageMessage } from '../src/lib/labels';

const coverage = (covered: Difficulty[]): Coverage => ({
    kind: 'lesson',
    levels: DIFFICULTIES.map((difficulty) => ({
        difficulty,
        ratio: covered.includes(difficulty) ? 1 : 0,
        isCovered: covered.includes(difficulty),
        missingConceptIds: [],
    })),
    recommended: DIFFICULTIES.find((difficulty) => !covered.includes(difficulty)) ?? null,
});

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
