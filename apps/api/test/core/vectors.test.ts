import { expect, test } from 'bun:test';
import { changes, createStore, topic } from './helpers';

const vec = (...values: number[]) => new Float32Array(values);
const item = (userId: string, id: string, vector: Float32Array) => ({
    userId,
    type: 'topic' as const,
    id,
    text: `Topic ${id}`,
    vector,
});

function seeded(ids: string[], userId = 'a') {
    const context = createStore();
    context.store.apply(userId, changes({ topics: ids.map((id) => topic(id)) }));
    return context;
}

test('returns nothing before the first embedding or for another dimension', () => {
    const { vectors } = seeded(['x']);
    expect(vectors.nearest('a', 'topic', vec(1, 0), 5)).toEqual([]);
    vectors.save('m', [item('a', 'x', vec(1, 0))]);
    expect(vectors.nearest('a', 'topic', vec(1, 0, 0), 5)).toEqual([]);
    expect(vectors.nearest('a', 'topic', vec(1, 0), 0)).toEqual([]);
});

test('orders by cosine similarity, best first', () => {
    const { vectors } = seeded(['x', 'y', 'z']);
    vectors.save('m', [
        item('a', 'x', vec(0, 2)),
        item('a', 'y', vec(3, 0)),
        item('a', 'z', vec(1, 1)),
    ]);
    const found = vectors.nearest('a', 'topic', vec(1, 0), 2);
    expect(found.map((f) => f.id)).toEqual(['y', 'z']);
    expect(found[0]!.similarity).toBeCloseTo(1);
    expect(found[1]!.similarity).toBeCloseTo(Math.SQRT1_2);
});

test('k is not consumed by other users, other types or deleted rows', () => {
    const { store, vectors } = seeded(['far', 'gone1', 'gone2']);
    store.apply('b', changes({ topics: [topic('b1'), topic('b2')] }));
    vectors.save('m', [
        item('a', 'gone1', vec(1, 0)),
        item('a', 'gone2', vec(1, 0)),
        item('a', 'far', vec(0, 1)),
        item('b', 'b1', vec(1, 0)),
        item('b', 'b2', vec(1, 0)),
    ]);
    const dead = (id: string) => topic(id, { updatedAt: 2, deletedAt: 2 });
    store.apply('a', changes({ topics: [dead('gone1'), dead('gone2')] }));
    expect(vectors.nearest('a', 'topic', vec(1, 0), 1).map((f) => f.id)).toEqual(['far']);
    expect(vectors.nearest('a', 'sense', vec(1, 0), 5)).toEqual([]);
});

test('saving again replaces the vector', () => {
    const { vectors } = seeded(['x']);
    vectors.save('m', [item('a', 'x', vec(1, 0))]);
    vectors.save('m', [item('a', 'x', vec(0, 1))]);
    const found = vectors.nearest('a', 'topic', vec(0, 1), 5);
    expect(found).toHaveLength(1);
    expect(found[0]!.similarity).toBeCloseTo(1);
});

test('does not store a vector computed from outdated or deleted text', () => {
    const { vectors } = seeded(['x']);
    vectors.save('m', [{ ...item('a', 'x', vec(1, 0)), text: 'Old name' }]);
    vectors.save('m', [item('a', 'never-existed', vec(1, 0))]);
    expect(vectors.nearest('a', 'topic', vec(1, 0), 5)).toEqual([]);
    expect(vectors.pending().map((p) => p.id)).toEqual(['x']);
});

test.each([
    ['model', 'm2', vec(0, 1)],
    ['dimension', 'm', vec(0, 1, 0)],
])('a different %s rebuilds the index', (_name, model, vector) => {
    const { vectors } = seeded(['x', 'y']);
    vectors.save('m', [item('a', 'x', vec(1, 0)), item('a', 'y', vec(1, 0))]);
    expect(vectors.pending()).toEqual([]);
    vectors.save(model, [item('a', 'x', vector)]);
    expect(vectors.nearest('a', 'topic', vector, 5).map((f) => f.id)).toEqual(['x']);
    expect(vectors.pending().map((p) => p.id)).toEqual(['y']);
});
