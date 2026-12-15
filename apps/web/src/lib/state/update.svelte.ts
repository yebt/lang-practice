/** A new version waits until the learner accepts it, so it never interrupts a lesson. */
class AppUpdate {
    apply = $state.raw<(() => void) | null>(null);

    offer(apply: () => void) {
        this.apply = apply;
    }

    dismiss = () => {
        this.apply = null;
    };
}

export const appUpdate = new AppUpdate();
