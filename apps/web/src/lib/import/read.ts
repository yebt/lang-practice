import { IMPORT_FORMAT, IMPORT_VERSION, readPartOfSpeech, type Sense } from '@lp/contracts';

/** A long course fits many times; beyond this a paste would only freeze a phone. */
export const MAX_IMPORT_CHARS = 400_000;
const MAX_LINES = 2_000;
const MAX_TOPICS = 20;

export interface Rejected {
    /** Enough of the item to recognise it. */
    text: string;
    reason: string;
}
/** A topic as it was written: nothing inside the lists has been checked yet. */
export interface RawTopic {
    name: string | null;
    concepts: unknown[];
    words: unknown[];
    lessons: unknown[];
    /** Lines of a plain list that could not be understood. */
    rejected: Rejected[];
    notes: string[];
}
export type ReadProblem =
    'empty' | 'too_large' | 'cut_off' | 'not_json' | 'no_content' | 'newer_version';
export type ReadResult =
    { ok: true; source: Sense['source']; topics: RawTopic[] } | { ok: false; problem: ReadProblem };

const fail = (problem: ReadProblem): ReadResult => ({ ok: false, problem });

/**
 * Understands the template's JSON, however a chat model wrapped it, or a plain list of words.
 * `fallbackTopic` names the content that does not say which topic it belongs to.
 */
export function readImport(text: string, fallbackTopic = ''): ReadResult {
    if (text.length > MAX_IMPORT_CHARS) return fail('too_large');
    const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
    if (!clean) return fail('empty');
    const topicName = fallbackTopic.trim() || null;
    return clean.includes('{') ? readJson(clean, topicName) : readList(clean, topicName);
}

function readJson(text: string, topicName: string | null): ReadResult {
    const fenced = /```[\w-]*\s*([\s\S]*?)(?:```|$)/.exec(text)?.[1];
    const around = fenced?.includes('{') ? fenced : text;
    const body = withStraightQuotes(around.slice(around.search(/\[\s*\{|\{/)));
    const end = findEnd(body);
    if (end === -1) return fail('cut_off');
    const json = body.slice(0, end + 1);
    const root = parse(json) ?? parse(withoutTrailingCommas(json));
    if (root === undefined) return fail('not_json');
    return fromRoot(root, topicName);
}

function parse(json: string): unknown {
    try {
        return JSON.parse(json);
    } catch {
        return undefined;
    }
}

/** Only when no straight quote exists: then the typographic ones can only be the delimiters. */
const withStraightQuotes = (json: string): string =>
    json.includes('"') ? json : json.replace(/[“”]/g, '"');

/** Calls `visit` for every character that is not inside a JSON string. */
function walkOutsideStrings(json: string, visit: (char: string, index: number) => boolean): void {
    let isInString = false;
    for (let i = 0; i < json.length; i++) {
        const char = json[i]!;
        if (isInString) {
            if (char === '\\') i++;
            else if (char === '"') isInString = false;
        } else if (char === '"') isInString = true;
        else if (!visit(char, i)) return;
    }
}

/** Index where the first value closes; -1 when the text ends before that. */
function findEnd(json: string): number {
    let depth = 0;
    let end = -1;
    walkOutsideStrings(json, (char, index) => {
        if (char === '{' || char === '[') depth++;
        else if (char === '}' || char === ']') depth--;
        if (depth === 0) end = index;
        return depth > 0;
    });
    return end;
}

function withoutTrailingCommas(json: string): string {
    const dropped = new Set<number>();
    let lastComma = -1;
    walkOutsideStrings(json, (char, index) => {
        if (char === ',') lastComma = index;
        else if ((char === '}' || char === ']') && lastComma !== -1) dropped.add(lastComma);
        if (!/[\s,]/.test(char)) lastComma = -1;
        return true;
    });
    return [...json].filter((_, index) => !dropped.has(index)).join('');
}

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const CONTENT_FIELDS = ['concepts', 'words', 'lessons'] as const;
const isTopicLike = (value: unknown): value is Fields =>
    isObject(value) && CONTENT_FIELDS.some((field) => Array.isArray(value[field]));

/** Models often answer with one topic, or a list of them, without the envelope. */
function fromRoot(root: unknown, topicName: string | null): ReadResult {
    if (isObject(root) && root['format'] === IMPORT_FORMAT) {
        const { version } = root;
        if (typeof version === 'number' && version > IMPORT_VERSION) return fail('newer_version');
    }
    const listed = isObject(root) && Array.isArray(root['topics']) ? root['topics'] : root;
    const topics = (Array.isArray(listed) ? listed : [listed]).filter(isTopicLike);
    if (topics.length === 0) return fail('no_content');
    const kept = topics.slice(0, MAX_TOPICS).map((fields): RawTopic => {
        const { name } = fields;
        return {
            name: (typeof name === 'string' && name.trim()) || topicName,
            concepts: listOf(fields['concepts']),
            words: listOf(fields['words']),
            lessons: listOf(fields['lessons']),
            rejected: [],
            notes: [],
        };
    });
    if (topics.length > MAX_TOPICS) {
        kept[0]!.notes.push(`Solo se leyeron los primeros ${MAX_TOPICS} temas.`);
    }
    return { ok: true, source: 'ai', topics: kept };
}

const LIST_MARK = /^\s*(?:[-*•]\s+|\d+[.)]\s+)/;
const PART_OF_SPEECH_AT_END = /\s*[([]([^()[\]]{1,30})[)\]]\s*$/;
const HOW_TO_WRITE_A_LINE = 'Escribe la línea así: inglés = español.';

/** English and Spanish sides; null when the line has no separator or it is not clear which. */
function splitLine(line: string): [string, string] | null {
    const cut = (at: number, size: number): [string, string] => [
        line.slice(0, at),
        line.slice(at + size),
    ];
    if (line.includes('=')) return line.split('=').length === 2 ? cut(line.indexOf('='), 1) : null;
    for (const first of ['\t', ';']) {
        if (line.includes(first)) return cut(line.indexOf(first), 1);
    }
    for (const only of [' - ', ' – ', ' — ', ': ']) {
        if (line.split(only).length === 2) return cut(line.indexOf(only), only.length);
    }
    return null;
}

function readLine(line: string): { word: unknown } | { reason: string } {
    const sides = splitLine(line);
    if (!sides) return { reason: `No se sabe dónde termina el inglés. ${HOW_TO_WRITE_A_LINE}` };
    const named = PART_OF_SPEECH_AT_END.exec(sides[1])?.[1] ?? /\t([^\t]+)$/.exec(sides[1])?.[1];
    const partOfSpeech = named ? readPartOfSpeech(named) : null;
    const spanish = partOfSpeech ? sides[1].slice(0, sides[1].lastIndexOf(named!) - 1) : sides[1];
    const written = sides[0].replace(/^[\s*_`"']+|[\s*_`"']+$/g, '');
    // "to run" is how a dictionary writes a verb.
    const isInfinitive = /^to\s+\S/i.test(written) && (!partOfSpeech || partOfSpeech === 'verb');
    const translations = spanish.split(/[,;/\t]/).filter((item) => item.trim());
    if (!written || translations.length === 0) {
        return { reason: `Falta el inglés o la traducción. ${HOW_TO_WRITE_A_LINE}` };
    }
    return {
        word: {
            english: written,
            senses: [{ partOfSpeech: isInfinitive ? 'verb' : partOfSpeech, translations }],
        },
    };
}

function readList(text: string, topicName: string | null): ReadResult {
    const lines = text
        .split('\n')
        .map((line) => line.replace(LIST_MARK, '').trim())
        .filter((line) => line && !line.startsWith('```'));
    const topic: RawTopic = {
        name: topicName,
        concepts: [],
        words: [],
        lessons: [],
        rejected: [],
        notes:
            lines.length > MAX_LINES ? [`Solo se leyeron las primeras ${MAX_LINES} líneas.`] : [],
    };
    for (const line of lines.slice(0, MAX_LINES)) {
        const read = readLine(line);
        if ('word' in read) topic.words.push(read.word);
        else topic.rejected.push({ text: line, reason: read.reason });
    }
    return topic.words.length > 0
        ? { ok: true, source: 'manual', topics: [topic] }
        : fail('no_content');
}
