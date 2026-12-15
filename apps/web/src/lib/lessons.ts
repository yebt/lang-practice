import { newId, type Lesson, type LessonMode } from '@lp/contracts';
import { buildLesson } from '@lp/engine';
import { createLessonSource } from './lesson-source';
import { href } from './route';
import { knowledge, loadKnowledge } from './state/knowledge.svelte';
import { router } from './state/router.svelte';

const LESSON_SIZE = 10;

export const lessonSource = createLessonSource(loadKnowledge);

/** Opens a new lesson. Returns false, and goes nowhere, when there is nothing to ask. */
export async function startLesson(
    mode: LessonMode,
    title: string,
    topicId: string | null = null,
): Promise<boolean> {
    const now = Date.now();
    const k = await lessonSource.read();
    const items = buildLesson({ mode, topicId, size: LESSON_SIZE, now, random: Math.random }, k);
    if (items.length === 0) return false;
    const lesson: Lesson = {
        id: newId(),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        title,
        mode,
        topicId,
        items,
        completedAt: null,
    };
    await knowledge.save({ lessons: [lesson] });
    lessonSource.prepare(lesson, k);
    router.go(href.practice(lesson.id));
    return true;
}
