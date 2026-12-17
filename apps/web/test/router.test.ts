import { expect, test } from 'bun:test';
import { parseRoute } from '../src/lib/route';

test('reads screen, id and query from the hash', () => {
    expect(parseRoute('')).toEqual({ screen: 'home' });
    expect(parseRoute('#/')).toEqual({ screen: 'home' });
    expect(parseRoute('#/vocabulario?tema=t1')).toEqual({ screen: 'vocabulary', topicId: 't1' });
    expect(parseRoute('#/vocabulario')).toEqual({ screen: 'vocabulary', topicId: null });
    expect(parseRoute('#/vocabulario/nueva')).toEqual({ screen: 'entry', entryId: null });
    expect(parseRoute('#/vocabulario/e1')).toEqual({ screen: 'entry', entryId: 'e1' });
    expect(parseRoute('#/practica/l1')).toEqual({ screen: 'practice', lessonId: 'l1' });
    expect(parseRoute('#/temas')).toEqual({ screen: 'topics' });
    expect(parseRoute('#/temas/t1')).toEqual({ screen: 'topic', topicId: 't1' });
    // Old addresses carried the kind to generate; they still open the topic.
    expect(parseRoute('#/temas/t1?tipo=words')).toEqual({ screen: 'topic', topicId: 't1' });
    expect(parseRoute('#/preparar')).toEqual({ screen: 'prepare', topicId: null });
    expect(parseRoute('#/preparar?tema=t1')).toEqual({ screen: 'prepare', topicId: 't1' });
    expect(parseRoute('#/pedidos')).toEqual({ screen: 'orders', orderId: null });
    expect(parseRoute('#/pedidos?pedido=o1')).toEqual({ screen: 'orders', orderId: 'o1' });
    expect(parseRoute('#/importar')).toEqual({ screen: 'import' });
    expect(parseRoute('#/errores')).toEqual({ screen: 'mistakes' });
    expect(parseRoute('#/ajustes')).toEqual({ screen: 'settings' });
});

test('an unknown or malformed address falls back to home', () => {
    expect(parseRoute('#/nada')).toEqual({ screen: 'home' });
    expect(parseRoute('#/practica')).toEqual({ screen: 'home' });
    expect(parseRoute('#/temas/%E0%A4%A')).toEqual({ screen: 'home' });
});
