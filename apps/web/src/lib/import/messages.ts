import { list, plural } from '../labels';
import type { ImportPlan } from './plan';
import type { ReadProblem } from './read';

/** What is wrong and what to do about it. */
export const READ_PROBLEMS: Record<ReadProblem, string> = {
    empty: 'Pega la respuesta de la otra IA o elige un archivo.',
    too_large:
        'El texto es demasiado largo para leerlo de una vez. Pide menos contenido o impórtalo por partes.',
    cut_off:
        'La respuesta está cortada: termina antes de cerrar el JSON. Pide a la otra IA que la repita con menos contenido, o en varias partes, e importa cada parte por separado.',
    not_json:
        'El JSON tiene un error y no se puede leer. Pide a la otra IA que lo repita y que responda solo con JSON válido.',
    no_content:
        'No hay palabras ni lecciones en este texto. Usa el texto del paso 1, o escribe una palabra por línea: apple = manzana.',
    newer_version:
        'Este contenido usa una versión más nueva de la plantilla. Actualiza la aplicación y vuelve a intentarlo.',
};

/** "12 significados, 2 lecciones y 1 tema"; null when there is nothing to add. */
export function describeCounts({ senses, exercises, lessons, topics }: ImportPlan['counts']) {
    const parts = [
        [senses, 'significado', 'significados'],
        [exercises, 'ejercicio', 'ejercicios'],
        [lessons, 'lección', 'lecciones'],
        [topics, 'tema', 'temas'],
    ] as const;
    const named = parts
        .filter(([count]) => count > 0)
        .map(([count, one, many]) => plural(count, one, many));
    return named.length > 0 ? list.format(named) : null;
}
