import type { Lesson } from '@lp/contracts';
import type { Knowledge } from '@lp/engine';

/**
 * Building a lesson and practising it need the same data, and reading all of it is the slow part.
 * What a lesson was built from is handed over to the screen that opens it, once.
 */
export function createLessonSource(read: () => Promise<Knowledge>) {
    let prepared: { lessonId: string; knowledge: Knowledge } | null = null;
    return {
        read,
        prepare(lesson: Lesson, k: Knowledge) {
            const knowledge = { ...k, lessons: [...k.lessons, lesson] };
            prepared = { lessonId: lesson.id, knowledge };
        },
        async open(lessonId: string): Promise<Knowledge> {
            const found = prepared?.lessonId === lessonId ? prepared.knowledge : null;
            prepared = null;
            return found ?? (await read());
        },
    };
}
