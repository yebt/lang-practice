import type { Exercise } from '@lp/contracts';
import type { Knowledge, Question } from '@lp/engine';

type Language = 'en' | 'es' | null;

interface Languages {
    prompt: Language;
    answer: Language;
}

function exerciseLanguages({ type, prompt }: Exercise): Languages {
    switch (type) {
        case 'translate_to_en':
            return { prompt: 'es', answer: 'en' };
        case 'translate_to_es':
            return { prompt: 'en', answer: 'es' };
        case 'fill_blank':
            return { prompt: 'en', answer: 'en' };
        case 'multiple_choice':
            // Either an English sentence with a gap or a question in Spanish about anything.
            return prompt.includes('___')
                ? { prompt: 'en', answer: 'en' }
                : { prompt: 'es', answer: null };
    }
}

/** Decides `lang`, typeface and keyboard help; null when the content does not say. */
export function questionLanguages({ ref }: Pick<Question, 'ref'>, k: Knowledge): Languages {
    if (ref.direction === 'en_es') return { prompt: 'en', answer: 'es' };
    if (ref.direction === 'es_en') return { prompt: 'es', answer: 'en' };
    const exercise = k.exercises.find((row) => row.id === ref.itemId);
    return exercise ? exerciseLanguages(exercise) : { prompt: null, answer: null };
}
