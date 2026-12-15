export interface Notice {
    message: string;
    action?: { label: string; run: () => void };
}

const VISIBLE_MS = 4_000;
/** Long enough to read it and decide to undo. */
const VISIBLE_WITH_ACTION_MS = 9_000;

/**
 * One short message at a time. Never for errors, which stay beside what caused them, unless the
 * learner has left that screen.
 */
class NoticeState {
    current = $state.raw<Notice | null>(null);
    private timer = 0;
    private shownAt = 0;

    show(notice: Notice) {
        this.current = notice;
        this.shownAt = Date.now();
        this.resume();
    }

    dismiss = () => {
        this.pause();
        this.current = null;
    };

    /** A plain message belongs to its page, unless it was shown by the action that left it. */
    leavePage() {
        if (!this.current?.action && Date.now() - this.shownAt > 500) this.dismiss();
    }

    pause = () => window.clearTimeout(this.timer);

    resume = () => {
        this.pause();
        const ms = this.current?.action ? VISIBLE_WITH_ACTION_MS : VISIBLE_MS;
        this.timer = window.setTimeout(this.dismiss, ms);
    };
}

export const notices = new NoticeState();
