import type { PartOfSpeech } from '@lp/contracts';

/** Outlives the screen, so returning from a word finds the list as it was. */
class VocabularyView {
    search = $state('');
    partOfSpeech = $state<PartOfSpeech | ''>('');
    private scrollY = 0;

    saveScroll = () => {
        this.scrollY = window.scrollY;
    };

    takeScroll(): number {
        const y = this.scrollY;
        this.scrollY = 0;
        return y;
    }
}

export const vocabularyView = new VocabularyView();
