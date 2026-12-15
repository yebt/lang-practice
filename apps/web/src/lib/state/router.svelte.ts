import { parseRoute, type Route } from '../route';

class Router {
    current = $state.raw<Route>(parseRoute(location.hash));

    start() {
        window.addEventListener('hashchange', () => {
            this.current = parseRoute(location.hash);
        });
    }

    go(href: string, { isReplace = false } = {}) {
        if (!isReplace) {
            location.hash = href;
            return;
        }
        history.replaceState(history.state, '', href);
        this.current = parseRoute(href);
    }
}

export const router = new Router();
