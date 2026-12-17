import {
    DIFFICULTIES,
    generationKindSchema,
    type ContentOrderRequest,
    type ContentTaskKind,
    type Difficulty,
} from '@lp/contracts';

export interface PlannedTask {
    kind: ContentTaskKind;
    difficulty: Difficulty | null;
}

/** Words come first so that lessons can use them; each kind goes from easy to hard. */
const KIND_ORDER = generationKindSchema.options;

export function planTasks(
    { kinds, difficulties }: Pick<ContentOrderRequest, 'kinds' | 'difficulties'>,
    needsSyllabus: boolean,
): PlannedTask[] {
    const levels = DIFFICULTIES.filter((difficulty) => difficulties.includes(difficulty));
    const content = KIND_ORDER.filter((kind) => kinds.includes(kind)).flatMap((kind) =>
        levels.map((difficulty) => ({ kind, difficulty })),
    );
    return needsSyllabus ? [{ kind: 'syllabus', difficulty: null }, ...content] : content;
}
