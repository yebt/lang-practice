const PRONOUNS = new Set(
    (
        'i you he she it we they that this there here what who where when how why ' +
        'everyone everybody everything someone somebody something nobody nothing'
    ).split(' '),
);
const AUXILIARIES_WITH_NOT =
    'do does did is are was were has have had would could should must need'.split(' ');

/** Common contractions typed without the apostrophe, except those that spell another word. */
const WITHOUT_APOSTROPHE = new Map([
    ...AUXILIARIES_WITH_NOT.map((word) => [`${word}nt`, `${word}n't`] as const),
    ...(
        "can't won't i'm i've you're you've we've they're they've they'll you'll it'll " +
        "he's she's that's there's what's where's"
    )
        .split(' ')
        .map((word) => [word.replace("'", ''), word] as const),
]);
const IRREGULAR = new Map([
    ["can't", 'can not'],
    ['cannot', 'can not'],
    ["won't", 'will not'],
    ["shan't", 'shall not'],
    ["let's", 'let us'],
]);
const SIMPLE_ENDINGS = new Map([
    ['m', 'am'],
    ['re', 'are'],
    ['ve', 'have'],
    ['ll', 'will'],
]);

/** Skipped when looking for the verb form that tells `is` from `has` and `would` from `had`. */
const ADVERBS = new Set('not never always already just ever also still only really'.split(' '));
const ONLY_AFTER_HAVE = new Set(['been', 'got', 'had']);
const SAME_AS_BASE_FORM = new Set('become come cost cut hit hurt let put read run set'.split(' '));
const PARTICIPLES = new Set(
    (
        'begun bitten blown bought broken brought built caught chosen done drawn driven drunk ' +
        'eaten fallen felt flown forgotten found given gone grown heard held hidden kept known ' +
        'left lent lost made meant met paid ridden risen said seen sent shown slept sold spent ' +
        'spoken stolen swum taken taught thought told understood woken won worn written'
    ).split(' '),
);
const ED_ADJECTIVES = new Set('bored excited interested married scared tired worried'.split(' '));

const isParticiple = (word: string) =>
    ONLY_AFTER_HAVE.has(word) ||
    PARTICIPLES.has(word) ||
    (/..ed$/.test(word) && !ED_ADJECTIVES.has(word));

function readS(subject: string, verb: string): string[] {
    const possessive = PRONOUNS.has(subject) ? [] : [`${subject}s`];
    if (ONLY_AFTER_HAVE.has(verb)) return [...possessive, `${subject} has`];
    const canBeHas = isParticiple(verb) || SAME_AS_BASE_FORM.has(verb);
    return [...possessive, `${subject} is`, ...(canBeHas ? [`${subject} has`] : [])];
}

function readD(subject: string, verb: string): string[] {
    if (verb === 'better' || isParticiple(verb)) return [`${subject} had`];
    if (SAME_AS_BASE_FORM.has(verb)) return [`${subject} would`, `${subject} had`];
    return [`${subject} would`];
}

/**
 * Every full form a word may stand for, the likeliest first. `'s` and `'d` are ambiguous, so the
 * following words decide between `is`, `has` and the possessive, or between `would` and `had`.
 */
export function expandContraction(typed: string, sentence: string[], position: number): string[] {
    const word = WITHOUT_APOSTROPHE.get(typed) ?? typed;
    const irregular = IRREGULAR.get(word);
    if (irregular) return [irregular];
    if (word.endsWith("n't")) return [`${word.slice(0, -3)} not`];

    const apostrophe = word.lastIndexOf("'");
    if (apostrophe < 0) return [word];
    const subject = word.slice(0, apostrophe).replaceAll("'", '');
    const ending = word.slice(apostrophe + 1);
    const verb = sentence.slice(position + 1).find((next) => !ADVERBS.has(next)) ?? '';
    if (ending === 's') return readS(subject, verb);
    if (ending === 'd') return readD(subject, verb);
    const simple = SIMPLE_ENDINGS.get(ending);
    return [simple ? `${subject} ${simple}` : subject + ending];
}
