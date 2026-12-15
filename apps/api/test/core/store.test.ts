import { expect, test } from 'bun:test';
import { changes, createStore, topic } from './helpers';

test('users never see or overwrite each other, even with equal ids', () => {
    const { store } = createStore();
    store.apply('a', changes({ topics: [topic('t1', { name: 'A', updatedAt: 9 })] }));
    store.apply('b', changes({ topics: [topic('t1', { name: 'B' })] }));
    expect(store.snapshot('a').topics.map((t) => t.name)).toEqual(['A']);
    expect(store.snapshot('b').topics.map((t) => t.name)).toEqual(['B']);
    expect(store.changesSince('b', 0, 10).changes.topics.map((t) => t.name)).toEqual(['B']);
});

test('a failure in the middle of apply stores nothing', () => {
    const { db, store } = createStore();
    db.run(`create trigger fail before insert on rows when new.id = 'bad'
            begin select raise(abort, 'boom'); end`);
    expect(() => store.apply('a', changes({ topics: [topic('ok'), topic('bad')] }))).toThrow();
    expect(store.snapshot('a').topics).toEqual([]);
});

test('reports writes only when something embeddable changed', () => {
    const { db, vectors } = createStore();
    let calls = 0;
    const { RowStore } =
        require('../../src/db/row-store') as typeof import('../../src/db/row-store');
    const store = new RowStore(db, { vectors, onTextChange: () => calls++ });
    store.apply('a', changes({ topics: [topic('t1')] }));
    store.apply('a', changes({ topics: [topic('t1')] }));
    store.apply('a', changes({}));
    expect(calls).toBe(1);
});
