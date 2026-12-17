import { expect, test } from 'bun:test';
import type { LevelCoverage } from '@lp/contracts';
import { topic } from './fixtures';
import {
    activeSummary,
    attentionCount,
    doneMessage,
    findSimilarTopic,
    orderSummary,
    prepareLevelNote,
    taskLabel,
    taskLine,
} from '../src/lib/queue/view';
import { order, task } from './queue-fixtures';

test('tasks are named by what they prepare and their level', () => {
    expect(taskLabel(task({ kind: 'syllabus', difficulty: null }))).toBe('Plan del tema');
    expect(taskLabel(task({ kind: 'words', difficulty: 'easy' }))).toBe('Palabras · Fácil');
    expect(taskLabel(task({ kind: 'lesson', difficulty: 'medium' }))).toBe('Lecciones · Medio');
    expect(taskLabel(task({ kind: 'variations', difficulty: 'hard' }))).toBe(
        'Variaciones · Difícil',
    );
});

test('each task state has its own mark and words, never colour alone', () => {
    const now = 1_000_000;
    expect(taskLine(task(), now)).toEqual({ mark: 'queued', text: 'En cola' });
    expect(taskLine(task({ retryAt: now + 50_000 }), now)).toEqual({
        mark: 'queued',
        text: 'Falló un momento; lo intentará de nuevo en menos de 1 min',
    });
    expect(taskLine(task({ kind: 'words', state: 'done', items: 6 }), now)).toEqual({
        mark: 'done',
        text: '6 palabras nuevas',
    });
    expect(taskLine(task({ state: 'done', items: 10, lessonIds: ['l1'] }), now).text).toBe(
        '1 lección nueva',
    );
    expect(taskLine(task({ kind: 'syllabus', state: 'done' }), now).text).toBe('Plan listo');
    expect(taskLine(task({ state: 'done' }), now).text).toBe('Nada nuevo: ya lo tenías');
    expect(
        taskLine(
            task({ state: 'failed', error: { code: 'ai_rejected', message: 'Sin saldo.' } }),
            now,
        ),
    ).toEqual({ mark: 'failed', text: 'Sin saldo.' });
    expect(taskLine(task({ state: 'skipped', note: 'El plan no tiene puntos.' }), now)).toEqual({
        mark: 'skipped',
        text: 'El plan no tiene puntos.',
    });
    expect(taskLine(task({ state: 'cancelled' }), now)).toEqual({
        mark: 'cancelled',
        text: 'Cancelado',
    });
});

test('a finished order says what the topic gained', () => {
    const done = order({
        state: 'done',
        tasks: [
            task({ kind: 'words', state: 'done', items: 6 }),
            task({ state: 'done', items: 20, lessonIds: ['l1', 'l2'] }),
        ],
    });
    expect(doneMessage(done)).toBe('Listo: Comida tiene 6 palabras y 2 lecciones nuevas.');
    expect(doneMessage(order({ state: 'done', tasks: [task({ state: 'done' })] }))).toBe(
        'Listo: el pedido de Comida terminó sin nada nuevo.',
    );
    expect(doneMessage(order({ state: 'failed', tasks: [task({ state: 'failed' })] }))).toBe(
        'No se pudo preparar todo lo de Comida.',
    );
});

test('the badge counts what needs a look: work in progress, unseen results and failures', () => {
    const orders = [
        order({ id: 'running', state: 'running' }),
        order({ id: 'queued', state: 'queued' }),
        order({ id: 'new', state: 'done' }),
        order({ id: 'seen', state: 'done' }),
        order({ id: 'failed', state: 'failed' }),
        order({ id: 'cancelled', state: 'cancelled' }),
    ];
    expect(attentionCount(orders, 1, new Set(['seen']))).toBe(5);
    expect(attentionCount(orders, 0, new Set(['seen', 'new', 'failed']))).toBe(2);
});

test('the topic view says what is being prepared', () => {
    const pending = order({
        state: 'running',
        tasks: [
            task({ kind: 'words', state: 'done' }),
            task({ kind: 'words', state: 'running' }),
            task({ kind: 'lesson', state: 'queued' }),
            task({ kind: 'lesson', state: 'queued' }),
        ],
    });
    expect(activeSummary([pending])).toBe('Preparando palabras y 2 lecciones…');
    expect(activeSummary([order({ tasks: [task({ kind: 'syllabus' })] })])).toBe(
        'Preparando el plan del tema…',
    );
    expect(activeSummary([])).toBeNull();
});

test('the recap counts the tasks the order becomes', () => {
    expect(
        orderSummary({ kinds: ['lesson'], difficulties: ['easy', 'medium'], needsSyllabus: false }),
    ).toBe('Vas a pedir 2 lecciones en 2 niveles (2 tareas).');
    expect(
        orderSummary({ kinds: ['words', 'lesson'], difficulties: ['easy'], needsSyllabus: true }),
    ).toBe('Vas a pedir palabras y 1 lección en 1 nivel (3 tareas, con el plan del tema).');
});

const level = (over: Partial<LevelCoverage> = {}): LevelCoverage => ({
    difficulty: 'easy',
    ratio: 0,
    isCovered: false,
    isApplicable: true,
    missingConceptIds: ['a', 'b'],
    ...over,
});

test('each level says what is missing for the chosen kinds', () => {
    expect(prepareLevelNote([level()], false)).toBe('Faltan 2 puntos');
    expect(prepareLevelNote([level({ missingConceptIds: ['a'] })], false)).toBe('Falta 1 punto');
    expect(
        prepareLevelNote([level({ isCovered: true, missingConceptIds: [] }), level()], false),
    ).toBe('Faltan 2 puntos');
    expect(prepareLevelNote([level({ isCovered: true, missingConceptIds: [] })], false)).toBe(
        'Cubierto',
    );
    expect(prepareLevelNote([level({ isApplicable: false })], false)).toBe('Sin puntos en el plan');
    expect(prepareLevelNote([], true)).toBe('Se prepara primero el plan.');
});

test('a typed topic finds the same topic or a very close one', () => {
    const topics = [topic('t1', 'Comidas'), topic('t2', 'Verbo to be', 'verbo-to-be')];
    expect(findSimilarTopic('verbo TO be', topics)).toEqual({ topic: topics[1]!, isExact: true });
    expect(findSimilarTopic('comida', topics)).toEqual({ topic: topics[0]!, isExact: false });
    expect(findSimilarTopic('cocina', topics)).toBeNull();
    expect(findSimilarTopic('  ', topics)).toBeNull();
});
